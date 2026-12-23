# P1 Quick-Win Implementation Tasks (PT-01 … PT-14)

Companion to `docs/ARCHITECTURE-P1.md` (authoritative contracts, DTOs, sequences and code-level rules). Do **not** change `prisma/schema.prisma` or add SQL migrations; do **not** add `ACTIVITY_VERBS`, `ERROR_CODES` or `CAPABILITIES`.

## Execution & Shared-File Notes for the Engineer

- **Shared rebuild:** after any edit under `packages/shared/src/`, run `npm run build -w packages/shared` before API typecheck/tests (`npm run typecheck` at root already builds shared first). Web resolves `@ttb/shared` from source; API resolves `packages/shared/dist`.
- **Batches:** tasks are ordered so Batch 1 → Batch 2 → Batch 3 → Batch 4 works cleanly. Within Batch 2/3 (backend pair; frontend pair) tasks can run in parallel with these **shared-file merge rules**:
  - `apps/web/src/i18n/en.json`: tasks touch **disjoint top-level object keys** under `component` (`comments` in PT-06, `activity` in PT-09, `profileSettings` in PT-13). Never overwrite another sub-object — merge them all.
  - `apps/web/src/test/msw/handlers.ts` and `apps/web/src/test/fixtures.ts`: **only PT-05** edits these files. Later test tasks override endpoints locally inside their test files via `server.use(...)`.
  - `apps/web/src/screens/BoardScreen.tsx`: edited by PT-09 (Activity button + panel Drawer) and PT-11 (`dragActiveRef` creation + pass to `useBoard` and `BoardView`). Run PT-11 **after** PT-09 (dependency listed), touching only hook call / prop lines.
  - `apps/web/src/components/task/TaskDrawer.tsx`: only PT-09 edits it (comment thread component interface `CommentThread` props `{ taskId, canComment }` stays unchanged so PT-06 needs zero TaskDrawer edits).
- **Test infra:** backend integration tests require PostgreSQL (`docker compose up -d db` and `npm run test:int`, `DATABASE_URL_TEST` default `postgresql://ttb:ttb@localhost:5432/ttb_test`); `comments.int.test.ts` and `permissions.matrix.int.test.ts` use `runMigrations()` from `0001_init` (no new migration files). Web tests use `renderWithProviders` (`src/test/utils/renderWithProviders.tsx`) and MSW `server.use(...)` (`src/test/msw/server.ts`).

---

## Batch 1 — Shared Contracts

### PT-01 — Shared P1 contracts (types, limits, Zod schemas)
- **FR traceability:** FR-26 (PQ2), FR-33, FR-32 (interval constant), cross-cutting
- **Dependencies:** none
- **Estimate:** 1.5 h
- **Files:**
  - M `packages/shared/src/constants/limits.ts`
  - M `packages/shared/src/types/api.ts`
  - M `packages/shared/src/schemas/comment.ts`
  - N `packages/shared/src/schemas/activity.ts`
  - M `packages/shared/src/index.ts`
  - N `packages/shared/src/schemas/activity.test.ts`
- **Implementation summary:**
  - `limits.ts`: add `ACTIVITY_PAGE_DEFAULT = 30`, `ACTIVITY_PAGE_MAX = 50`, `BOARD_POLL_INTERVAL_MS = 15_000` (document ≤ 30 000 ms PRD ceiling).
  - `types/api.ts`: add `deletedAt: IsoDate | null` to `CommentDto`; add `CommentUpdateResponse { comment: CommentDto }`, `CommentDeleteResponse { comment: CommentDto; commentCount: number }`, `ActivityChange { from: unknown; to: unknown }`, and `ActivityDto` (`id`, `verb: ActivityVerb`, `entityType: ActivityEntityType`, `actor: UserSummary | null`, `taskId: Id | null`, `taskKey: string | null`, `changes: Record<string, ActivityChange> | null`, `summary: string | null`, `createdAt: IsoDate`) importing `ActivityVerb`/`ActivityEntityType` from `../constants/enums`. Exact doc comments for `taskId` (non-null only when live & clickable) and `actor` (null = Former member; never email).
  - `schemas/comment.ts`: add `updateCommentSchema = z.object({ body: commentBodySchema })` (reuses trim + 1..`COMMENT_MAX` validation) and `UpdateCommentInput` type. Keep `commentListQuerySchema` unchanged (`max(100)` for comments).
  - `schemas/activity.ts`: implement `activityListQuerySchema` exactly per ARCHITECTURE-P1 §3.2 — `cursor` preprocessed `''/null` → `undefined`, string 1..256; `limit` preprocessed `emptyToUndefined`, `z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT)`. Export from `packages/shared/src/index.ts`.
- **Done when:**
  - `npm run build -w packages/shared` and `npm run test -w packages/shared` pass.
  - New schema unit tests pass: omitted `limit` → `30`, `limit=50` ok, `limit=51`/`0` rejected with 400-parse failure, `cursor=''` → `undefined`; `updateCommentSchema` trims and rejects `''`/whitespace/5 001 chars while accepting 5 000 and preserving internal `\n`.
  - Existing `CommentDto` consumers on server fail typecheck ONLY until PT-03 / PT-05 (expected transient within batch; check shared package itself compiles cleanly).

---

## Batch 2 — Backend (FR-26 & FR-33) and Backend Tests

### PT-02 — FR-26 backend activity read queries & routes
- **FR traceability:** FR-26 (AC1–AC8, PG1, PG2 non-goal of new verbs)
- **Dependencies:** PT-01
- **Estimate:** 3 h
- **Files:**
  - M `apps/api/src/services/activityService.ts`
  - N `apps/api/src/routes/activity.routes.ts`
  - M `apps/api/src/routes/index.ts`
- **Implementation summary:**
  - Leave `record(tx, event)` completely untouched. Add exported `listForTask(prisma, taskId, opts)` and `listForProject(prisma, projectId, opts)` delegating to an internal `queryActivityPage(prisma, where, opts)` (return `{ items: ActivityDto[]; nextCursor: string | null; limit: number }`), and add both to the `activityService` export object. Keep table append-only (no update/delete anywhere).
  - `queryActivityPage`: `where` = `{ taskId }` (task feed) or `{ projectId }` (project feed — equality excludes `project_id IS NULL` automatically). `limit` clamped 1..`ACTIVITY_PAGE_MAX` with default `ACTIVITY_PAGE_DEFAULT`. Query `activityLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) })`.
  - Batch enrichment (≤ 3 queries total per page, skip `findMany` when id list empty): one `user.findMany` (`select: { id, displayName, avatarColor }` — **never `email`**) for distinct `actorId`s → `UserSummary` map (`null` fallback when missing); one `task.findMany` (`select: { id, key, deletedAt }`, **no `deletedAt` filter** so soft-deleted tasks still yield their key) for distinct `taskId`s.
  - DTO mapping: `taskId` non-null **only** if `taskInfo && taskInfo.deletedAt === null`; `taskKey` = `taskInfo?.key` else `changes.key.to` when string matching `TASK_KEY_REGEX`, else `null`. `toSafeChanges` returns `null` or a fresh object of `{ from, to }` entries skipping keys `'body'`, `'password'`, `'token'`, `'email'`. `createdAt` via `toIsoUtc`.
  - `activity.routes.ts`: `GET /tasks/:taskId/activity` (`preHandler: [withTask('VIEWER')]`, `requireTask(req)`), `GET /projects/:projectId/activity` (`preHandler: [withProject('VIEWER')]`, `requireProject(req)`), `parseWith(activityListQuerySchema, queryOf(req))`, return `{ data: result.items, page: { nextCursor: result.nextCursor, limit: result.limit } }` (200 default). Register in `routes/index.ts` inside the authenticated scope.
- **Done when:**
  - API typecheck passes (`npm run typecheck`); `GET` routes require session, Viewer allowed, non-member/cross-workspace 404 via existing guards.
  - Service reads run ≤ 3 queries per page regardless of page size; project query never returns `project_id IS NULL` rows; deleted tasks never expose non-null `taskId` in DTO; response envelope matches `{ data, page: { nextCursor, limit } }`.

### PT-03 — FR-33 backend comment edit/delete service & nested routes
- **FR traceability:** FR-33 (AC4–AC9, PQ3, PQ4, PQ5), NFR-05, NFR-07
- **Dependencies:** PT-01
- **Estimate:** 3 h
- **Files:**
  - M `apps/api/src/services/commentService.ts`
  - M `apps/api/src/routes/comments.routes.ts`
- **Implementation summary:**
  - `toCommentDto`: accept `deletedAt: Date | null`; always emit `body: deleted ? '' : comment.body` and `deletedAt` ISO or `null`. Single redaction choke point.
  - `list`: change `where` to `{ taskId }` (drop `deletedAt: null`); keep `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, `take: limit + 1`, `cursor: { id }, skip: 1`, `COMMENT_PAGE` 50 unchanged so deleted rows keep their original slots and cursors.
  - `update(prisma, { task, commentId, actorId, role, body })`: inside `withTransaction`, fetch `tx.comment.findFirst({ where: { id: commentId, taskId: task.id, workspaceId: task.workspaceId } })`; missing or `deletedAt` non-null → `throw new NotFoundError()`. `authorId !== actorId` → `throw new ForbiddenError('FORBIDDEN_ROLE')` (Author only for ALL roles). Conditional `tx.comment.updateMany({ where: { id, deletedAt: null }, data: { body, editedAt: new Date() } })` — if `count === 0` throw `NotFoundError` (concurrent delete → 404 rollback). Re-fetch with `author` select and return `{ comment: toCommentDto(fresh) }`. Do **not** call `record()` or log `body`.
  - `remove(prisma, { task, commentId, actorId, role })`: inside `withTransaction`, same fetch & 404 check; permission `authorId !== actorId && role !== 'OWNER' && role !== 'ADMIN'` → `ForbiddenError('FORBIDDEN_ROLE')`. Conditional `updateMany({ where: { id, deletedAt: null }, data: { deletedAt: now } })` (`count === 0` → `NotFoundError`), then `tx.task.update({ where: { id: task.id }, data: { commentCount: { decrement: 1 } }, select: { commentCount: true } })` **in the same tx**. Return `{ comment: toCommentDto({ ...existing, deletedAt: now }), commentCount }`.
  - `comments.routes.ts`: add `PATCH` and `DELETE` at `/tasks/:taskId/comments/:commentId` with `{ preHandler: [withTask('MEMBER')] }` — **no** `assertNotArchived` (parity with P0 POST comments per verified code). Parse `updateCommentSchema` on PATCH; pass `task = requireTask(req)`, `actorId = requireAuth(req).userId`, `role = requireMembership(req).role`. PATCH returns `200 { data: { comment } }`; DELETE returns `200 { data: { comment, commentCount } }`.
- **Done when:**
  - API typecheck passes; Viewer blocked by guard (403 `FORBIDDEN_ROLE`), non-member/cross-workspace/wrong-task/deleted comment returns 404 `NOT_FOUND`, deleted bodies always serialized as `''`, `comment_count` decremented atomically with soft delete, zero `activity_logs` written.

### PT-04 — Backend integration tests for FR-26 and FR-33
- **FR traceability:** FR-26 AC1/AC4/AC5/AC7/AC8, FR-33 AC4–AC8, PG2, NFR-05/07, role matrix
- **Dependencies:** PT-02, PT-03
- **Estimate:** 4 h
- **Files:**
  - N `apps/api/tests/activity.int.test.ts`
  - M `apps/api/tests/comments.int.test.ts`
  - M `apps/api/tests/permissions.matrix.int.test.ts`
- **Implementation summary:**
  - Follow P0 `comments.int.test.ts` / `tasks.int.test.ts` harness (`createTestContext`, `signUpUser`, `createWorkspaceFor`, `addMember`, `createTaskFor`, `truncateAll`, `runMigrations`, CSRF handled by `user.client`). Check `tests/helpers/app.ts` exports before using any helper.
  - `permissions.matrix.int.test.ts`: add `memberCommentId: string` to `Fixture` and create one comment authored by `member` on `fixture.taskId` inside `buildFixture()` (post via `member.client.post(...)` and read `.data.comment.id`). Add CASES:
    - `GET` task & project activity (`allowed: ALL`).
    - `PATCH` `${API}/tasks/${fixture.taskId}/comments/${fixture.memberCommentId}` body `{ body: 'edited in matrix' }` (`allowed: ['MEMBER']`).
    - `DELETE` same URL (`allowed: ['OWNER', 'ADMIN', 'MEMBER']`).
    - Matrix runner builds a fresh fixture per role and auto-verifies foreign-workspace → 404.
  - `comments.int.test.ts` — add FR-33 describe block covering: author edit sets `editedAt` & trimmed body; Owner/Admin editing other's comment → 403 `FORBIDDEN_ROLE`; non-author Member edit/delete → 403; Owner & Admin deleting other's comment → 200 with `comment.body === ''` and decremented `commentCount`; Viewer edit/delete of own prior comment → 403 `FORBIDDEN_ROLE`; double delete and edit-after-delete → 404 `NOT_FOUND`; valid `commentId` under wrong `taskId` → 404; cross-workspace comment URL → 404. Seed 52 comments + delete middle ones → `GET` pages via `limit`/`cursor` return them in original positions with stable cursors and no non-deleted comment lost; `body` of deleted secret never appears as substring anywhere in `res.body`. Concurrent test: `Promise.all` of 5 DELETE calls on the same comment by Owner/author → exactly one 200, others 404, final `tasks.comment_count` decreased by exactly 1 and equals non-deleted `comments` count in DB. Assert `activity_logs` count does not change on edit/delete. Assert archived-project edit/delete status matches `POST` comment status for the same project.
  - `activity.int.test.ts` (new): create events via real endpoints (`POST /tasks`, `PATCH /tasks/:id` multi-field, `POST /move`, `POST /comments`, project `PATCH`/`archive`/`restore`) plus direct Prisma inserts for edge rows (`actorId: null`, `createdAt` identical tie timestamps to verify `id DESC` tie-break, `projectId: null` membership row excluded from project feed). Verify default `limit` 30, `limit=50` max (`51` → 400 `VALIDATION_FAILED`), full cursor walk collects all rows exactly once newest-first, project feed excludes `project_id IS NULL` and includes `taskKey` (`key` prefix + `-N`) on task & `comment.created` rows, `actor: null` when `actor_id` null and no `email` property on `actor`, soft-deleted task rows yield `taskId: null` + `taskKey` non-null, hard-deleting a task in DB (`prisma.task.delete`) sets `activity.task_id` null while feed still returns rows with `taskId: null`, and all 4 roles get 200 while a user in another workspace gets 404 on both endpoints. If test harness supports Prisma query counting (check `board.int.test.ts`), assert `listForTask`/`listForProject` service calls execute ≤ 3 SQL queries per page; else verify batching via code review / `Promise` spy.
- **Done when:** `npm run test:int` passes for the whole suite (including existing P0 tests) with all new cases green, and `permissions.matrix.int.test.ts` passes for every new row across all 4 roles and strangers.

---

## Batch 3 — Web Data Foundation & Frontend Features

### PT-05 — Web shared query tag, datetime helper, comment API/hooks & base test mocks
- **FR traceability:** FR-33 (client cache contracts), FR-32 (`BOARD_MUTATION_KEY`, cross-FR shared infra), FR-26 (`formatInstantInTimezone` helper), FR-34 (MSW baseline only)
- **Dependencies:** PT-01
- **Estimate:** 3 h
- **Files:**
  - M `apps/web/src/api/queryClient.ts`
  - N `apps/web/src/lib/datetime.ts`
  - M `apps/web/src/api/comments.api.ts`
  - M `apps/web/src/hooks/useComments.ts`
  - M `apps/web/src/test/fixtures.ts`
  - M `apps/web/src/test/msw/handlers.ts`
- **Implementation summary:**
  - `queryClient.ts`: export `BOARD_MUTATION_KEY = ['board-mutation'] as const` (comment explaining it tags all board-affecting local mutations so FR-32 polling can skip via `queryClient.isMutating`).
  - `datetime.ts`: export `formatInstantInTimezone(iso: string, timezone: string | undefined): string` — `Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC', dateStyle: 'medium', timeStyle: 'short' })`, try/catch fallback to `'UTC'`, return `''` for invalid `Date`.
  - `comments.api.ts`: add `updateComment(taskId, commentId, body)` → `PATCH /tasks/:taskId/comments/:commentId` returning `Promise<CommentUpdateResponse>` and `deleteComment(taskId, commentId)` → `DELETE` (no body; `apiFetch` handles CSRF and JSON headers like P0 DELETEs) returning `Promise<CommentDeleteResponse>`.
  - `useComments.ts`:
    - Import `BOARD_MUTATION_KEY` from `@/api/queryClient`. Add `mutationKey: BOARD_MUTATION_KEY` to `useAddComment` and add `deletedAt: null` to its optimistic `CommentDto` literal (otherwise `CommentDto` type breaks typecheck).
    - Export pure `mapCommentsInPages(old, commentId, mapFn)` (maps matching id across **all** pages preserving `pageParams` and `nextCursor`) and `patchTaskCommentCount(queryClient, taskId, commentCount)` (sets `taskQueryKey(taskId)` `commentCount` and `patchTaskInBoard` across `['board']`).
    - `useEditComment(taskId)`: `mutationKey: BOARD_MUTATION_KEY`; `onMutate` cancels `commentsQueryKey(taskId)`, snapshots `previous`, optimistically patches `{ body, editedAt: new Date().toISOString() }`; `onSuccess` replaces with server `comment`; `onError` restores `previous` and toasts `t(errorMessageKey(error))`; `onSettled` invalidates `commentsQueryKey(taskId)` (safe: editor draft is local component state, not cache).
    - `useDeleteComment(taskId)`: `mutationKey: BOARD_MUTATION_KEY`; optimistic in `onMutate` optional or skip — **decided rule: do NOT optimistically decrement `commentCount`**; either leave row unchanged until `onSuccess` (or optimistically set placeholder `body: ''`, `deletedAt` ISO with snapshot rollback on error — simple & consistent: do placeholder in `onMutate` with `previous` rollback in `onError`). In `onSuccess` replace comment with redacted server `comment` via `mapCommentsInPages` and call `patchTaskCommentCount(queryClient, taskId, response.commentCount)` (never refetch whole board). On `onError` rollback `previous` + toast. `onSettled` invalidates `commentsQueryKey(taskId)` and, only on error (`_data === undefined && error`), also invalidates `taskQueryKey(taskId)` / `['board']` if optimistic count wasn't touched (not needed when count only patched on success).
  - `fixtures.ts`: add `deletedAt: null` to `commentsFixture` items. Optionally add `activityFixture: ActivityDto[]` export (useful for Activity tests; if added, include representative `task.moved` and `comment.created` rows with `taskKey`).
  - `handlers.ts` (**single task owner** for this file): add default MSW handlers so all later component tests inherit working defaults and override with `server.use` as needed:
    - `http.get('${API}/tasks/:taskId/activity', ...)` → `{ data: [], page: { nextCursor: null, limit: 30 } }`.
    - `http.get('${API}/projects/:projectId/activity', ...)` → same empty page (pass fixture items for non-empty default if preferred).
    - `http.patch('${API}/tasks/:taskId/comments/:commentId', ...)` → read `{ body }` JSON, find comment in `commentsFixture` (or construct DTO), return `{ data: { comment: { ...base, body, editedAt: new Date().toISOString(), deletedAt: null } } }`.
    - `http.delete('${API}/tasks/:taskId/comments/:commentId', ...)` → return `{ data: { comment: { ...base, body: '', deletedAt: new Date().toISOString() }, commentCount: <non-negative fixture count> } }`.
    - `http.patch('${API}/auth/me', ...)` → merge JSON body onto `userFixture` and return `{ data: { user: merged } }`.
    - Verify existing `GET /tasks/:taskId/comments` and (if missing) `POST /tasks/:taskId/comments` defaults exist; add default POST handler if absent so `TaskDrawer.test.tsx` and new tests work out of the box.
- **Done when:**
  - `npm run typecheck` and existing `npm run test -w apps/web` pass (all existing fixtures typed, no broken MSW routes).
  - `useComments` exposes `useEditComment` / `useDeleteComment` with `mutationKey: BOARD_MUTATION_KEY` and pure page-mapping helpers.

### PT-06 — FR-33 comment thread UI (menu, inline edit, placeholder, dialog)
- **FR traceability:** FR-33 (AC1–AC5, AC7, AC8 UI), FR-34 AC5 (comment timestamp absolute tooltip), NFR-03, NFR-06
- **Dependencies:** PT-05
- **Estimate:** 4 h
- **Files:**
  - M `apps/web/src/components/task/CommentThread.tsx`
  - M `apps/web/src/i18n/en.json` (only `component.comments` sub-object additions)
- **Implementation summary:**
  - Keep `CommentThreadProps { taskId: string; canComment: boolean }` unchanged. Use `useAuth().user`, `usePermissions()`, `useEditComment(taskId)`, `useDeleteComment(taskId)`, and `useToast()` for deleted-conflict notice if desired (hook already toasts generic code).
  - Local state: `editingId`, `draft`, `editError: string | null`, `menuState: { anchor: HTMLElement; commentId: string } | null`, `deletingId: string | null`, and `triggerRefs = useRef(new Map<string, HTMLButtonElement>())` for focus return on Esc/Cancel. Keep a single controlled `ConfirmDialog` for `deletingId`.
  - Non-deleted comment rendering:
    - Author header: keep author name and relative time wrapped in `<time dateTime={comment.createdAt} title={formatInstantInTimezone(comment.createdAt, user?.timezone)}>`; render `<span data-testid="comment-edited">` `t('component.comments.edited')` (`"(edited)"`) when `comment.editedAt` non-null. Preserve `whitespace-pre-wrap break-words` on body.
    - Overflow `IconButton` (`aria-label={t('component.comments.actionsLabel')}` = `"Comment actions"`, `ref` stored in `triggerRefs`, `data-testid={`comment-actions-${comment.id}`}`) rendered only when `!comment.id.startsWith('temp-')` and `(canEditThis || canDeleteThis)`:
      - `isAuthor = comment.author.id === user?.id`
      - `canEditThis = canComment && isAuthor`
      - `canDeleteThis = canComment && (isAuthor || permissions.isAdmin)` (add code comment: `isAdmin` uses `hasRole(role, 'ADMIN')` so includes Owner).
    - MUI `<Menu anchorEl open onClose>` with `<MenuItem>` Edit (when `canEditThis`) and Delete (when `canDeleteThis`), closing menu on select. Clicking Edit sets `editingId = comment.id`, `draft = comment.body`, `editError = null`.
    - Inline editor replaces body `<p>` when editing: multiline `<TextField value={draft}>` (no `maxLength` hard cap so >5 000 paste shows inline validation error per AC2), inline `<TextField>` validation via `draft.trim().length >= 1 && draft.length <= COMMENT_MAX` / `commentBodySchema.safeParse` showing localized `component.comments.invalidBody` message, counter or helper text, Save (`disabled={!valid || editMutation.isPending}`) and Cancel buttons.
      - Save: `try { await editComment.mutateAsync({ commentId: comment.id, body: draft.trim() }); closeEditor(); } catch (err) { if (isApiError(err) && err.status === 404) closeEditor(); else setEditError(t('component.comments.saveError')); }` — local `draft` state is never cleared on error, so typed text is preserved while hook rolls back display cache and toasts.
      - `closeEditor()` sets `editingId = null`, `editError = null` and restores focus to `triggerRefs.current.get(comment.id)?.focus()` via `requestAnimationFrame` (or synchronous focus call — verify focus lands on button).
      - `<TextField onKeyDown>` `Escape`: call `e.stopPropagation()` (critical: do not close S10 MUI Drawer) and `closeEditor()`.
  - Deleted comment row (`comment.deletedAt !== null`): `<li data-testid="comment-deleted">` with muted italic `<p className="m-0 text-sm italic text-ink-subtle">{t('component.comments.deletedPlaceholder')}</p>` (`"Comment deleted"`) — no body, no overflow button, no edit/delete controls.
  - `ConfirmDialog`: `open={Boolean(deletingId)}`, `title` (`"Delete this comment?"`), `description` (`"A 'Comment deleted' placeholder will remain."`), `confirmLabel={t('common.delete')}`, `destructive`, `pending={deleteComment.isPending}`, `onClose` (cleared when not pending), `onConfirm` → `deleteComment.mutate({ commentId }, { onSuccess: () => setDeletingId(null) })` (keep dialog open with pending spinner on error; toast comes from hook).
  - `en.json` under `component.comments` add keys: `edited`, `actionsLabel`, `editLabel`, `editedSaving` (saving indicator copy e.g. `"Saving…"` — AC3 asks for a saving indicator: render small `CircularProgress size={14}` or `t('common.saving')` caption next to editing/updating comment), `invalidBody` (mention 1–5 000 chars), `saveError`, `deleteTitle`, `deleteBody` with all strings in `en.json` (use exact PRD strings where specified).
- **Done when:**
  - Typecheck passes; manual/component behavior matches permission matrix for menu visibility (Viewer none; Member own only; Owner/Admin Delete on others but Edit hidden; soft-deleted none).
  - Esc cancels edit, restores focus to overflow trigger, and never closes the parent task drawer. All visible strings come from `en.json`.

### PT-07 — FR-33 component tests
- **FR traceability:** FR-33 AC1–AC5, AC8, PG2; FR-34 AC5 tooltip check
- **Dependencies:** PT-06
- **Estimate:** 2.5 h
- **Files:**
  - N `apps/web/src/test/CommentThread.test.tsx`
- **Implementation summary:**
  - Use `renderWithProviders(<CommentThread taskId={TASK_ID} canComment={...} />)` with `role` override (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) and `server.use` for comment list / PATCH / DELETE scenarios (fixtures from `fixtures.ts`; `userFixture` from session fixture is the current user id — check `userFixture.id` vs `commentsFixture` author to craft own vs other comments).
  - Cases: (1) Viewer sees no `"Comment actions"` buttons and placeholder row renders muted `"Comment deleted"`; (2) Member sees menu on own non-deleted comment, not on another member's, not on deleted; (3) Owner/Admin sees Delete but not Edit on another author's comment; (4) `(edited)` shown only when `editedAt` non-null; (5) keyboard flow — open menu via keyboard, choose Edit, type into input, press Escape → editor closes, comment body unchanged, focus returns to trigger button, task drawer (if rendered inside `TaskDrawer` wrapper or parent with onClose spy) not closed; (6) validation — whitespace-only and 5 001 chars block Save & show inline error; (7) optimistic edit success → Save replaces body and sets `(edited)`; (8) PATCH 500 → old body displayed in non-edit view after revert while editor stays open retaining typed draft (assert input value equals typed draft and toast message appears); (9) PATCH 404 → editor closes and thread refetches; (10) ConfirmDialog delete → confirm calls DELETE, row becomes `"Comment deleted"` with no menu, and `queryClient.getQueryData` for `['board', ...]` task `commentCount` drops to server `commentCount` (seed query cache via `queryClient.setQueryData(boardQueryKey(...), boardFixture)`); (11) `<time>` `title` contains formatted instant in `user.timezone` (set `ME_QUERY_KEY` timezone e.g. `'Asia/Ho_Chi_Minh'` and verify formatted hour differs from UTC by expected amount or matches `Intl.DateTimeFormat` string).
- **Done when:** `npm run test -w apps/web -- CommentThread` passes deterministically (no `userEvent` timer hangs — use `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })` only if fake timers enabled; prefer real timers for these cases).

### PT-08 — FR-26 web activity data hooks, pure sentence formatter & unit tests
- **FR traceability:** FR-26 AC2, AC3, AC4, AC5, AC6, AC7 (formatter inputs), PG1, NFR-06
- **Dependencies:** PT-01
- **Estimate:** 4 h
- **Files:**
  - N `apps/web/src/api/activity.api.ts`
  - N `apps/web/src/hooks/useActivity.ts`
  - N `apps/web/src/lib/activitySentence.ts`
  - N `apps/web/src/test/activitySentence.test.ts`
  - M `apps/web/src/i18n/en.json` (adds the complete `component.activity` namespace — PT-09 reuses these keys and does not need to edit `en.json`)
- **Implementation summary:**
  - `activity.api.ts`: `listTaskActivity(taskId, params = {})` and `listProjectActivity(projectId, params = {})` via `apiFetchPage<ActivityDto>` passing `{ cursor: params.cursor, limit: params.limit }`.
  - `useActivity.ts`: `activityQueryKey(scope, id)` → `['activity', scope, id] as const`; `useActivity(scope, id)` using `useInfiniteQuery` (`initialPageParam: undefined`, `getNextPageParam: (last) => last.page.nextCursor ?? undefined`, `enabled: Boolean(id)`), returning `{ items, isLoading, isError, error, hasMore, isLoadingMore, loadMore, refetch }` mirroring `useComments` (`refetch` returns promise so UI can `void refetch()`). **No `refetchInterval`.**
  - `activitySentence.ts`: export `UUID_RE`, `ActivityLookups { memberNames, labelNames }`, and `formatActivitySentence(entry: ActivityDto, t: TFunction, lookups: ActivityLookups): string` implementing the exact verb/clause table in ARCHITECTURE-P1 §6.2 (do not hard-code English strings in the function — every sentence, clause, joiner and label phrase is a `t(...)` call).
    - `actor` null → `t('component.activity.formerMember')`; `taskRef` = `entry.taskKey ?? t('component.activity.deletedTask')`.
    - Status/priority/role values validated against `TASK_STATUSES`/`TASK_PRIORITIES`/`ROLES` before `t('common.status.' + v)` etc. Priority `NONE` → `t('common.none')`. `dueDate` validated with `/^\d{4}-\d{2}-\d{2}$/` and formatted via `formatDateOnly` (PQ8 — no `Date` shifting). Never interpolate `rank`, `deletedAt` change values, `userId`, `email`, free-text `description`/`title`, or unresolved IDs matching `UUID_RE`.
    - `task.updated`: fixed clause order `['status', 'assigneeId', 'priority', 'dueDate', 'labelIds', 'title', 'description']`, cap 3 clauses joined via `component.activity.joinComma`/`joinAnd` plus `t('component.activity.moreFields', { count: rest })` when > 3; zero clauses → `verbs.task.updatedGeneric`.
    - `task.moved`: `status` with valid from/to → `verbs.task.moved`; else (rank-only reorder) → `verbs.task.reordered`.
    - `member.role_changed` → role-labeled variant only when `isRole(to)` else generic; `project.created` → `createdWithName` when safe `name` string; unknown verb → use `entry.summary` only if non-null, ≤ 120 chars and not matching `UUID_RE` (optionally wrap or return summary directly), else `t('component.activity.fallback', { actor })`.
    - Final safety net: unit-test asserts output never contains a UUID pattern and never contains `rank` values like `'a0V'`.
  - `en.json` (`component.activity` block — authored here in PT-08 so formatter tests run against real keys): include `title` (`"Activity"`), `openButton` (`"Activity"`), `empty` (`"No activity yet"`), `loadMore` (or reuse `common.loadMore`), `formerMember` (`"Former member"`), `deletedTask` (`"a deleted task"`), `joinComma` (`", "`), `joinAnd` (`" and "`), `listSeparator` (`", "`), `moreFields_one`/`moreFields_other`, `moreLabels_one`/`moreLabels_other`, `fallback` (`"{{actor}} made a change"`), all `fields.*` clause keys from ARCHITECTURE-P1 §6.2, and nested `verbs.<domain>.<action>` keys for **all 18 verbs** plus special variants `task.updatedGeneric`, `task.reordered`, `member.roleChangedGeneric`, `project.createdWithName` — verb dots map to nested JSON levels (`verbs.task.moved`), never literal dotted keys (i18next `keySeparator` is `.`).
  - `activitySentence.test.ts`: initialize i18n (`import i18n from '@/i18n'`) and use `i18n.t` so tests check REAL `en.json` keys — catches missing keys immediately. Cover all 18 `ACTIVITY_VERBS` explicitly (loop over `ACTIVITY_VERBS` and assert non-empty result, no raw key fallback string like `'component.activity.'` appearing in output, and no `UUID_RE` match), plus specific cases: `task.moved` status vs rank-only; multi-field `task.updated` (1, 2, 4+ fields for plural `moreFields`); unresolved assignee UUID & partially unresolved `labelIds` → generic phrase without UUID; `labelIds` `to: []` → cleared labels; `dueDate` cross-timezone date-only string unchanged; `comment.created` ignores any stray text; `actor: null` → `"Former member"`; unknown verb with clean `summary` vs UUID-containing `summary` (never leaks); also unit-test `formatInstantInTimezone` from `@/lib/datetime` (valid zone vs invalid zone UTC fallback vs invalid ISO `''`).
- **Done when:**
  - `npm run test -w apps/web -- activitySentence` passes with all 18 verbs and edge cases green, zero missing-i18n-key output, and zero UUID leaks.
  - `formatActivitySentence` is a pure exported function with no React dependency; `component.activity` in `en.json` contains every key `ActivityItem`/`ActivityFeed` will use in PT-09.

### PT-09 — FR-26 ActivityFeed/ActivityItem UI & S9/S10 integration
- **FR traceability:** FR-26 AC1–AC3, AC5 (click-to-open), AC7 (states), AC8 (Viewer readable), PQ1 (panel, no new route), NFR-03
- **Dependencies:** PT-08
- **Estimate:** 4 h
- **Files:**
  - N `apps/web/src/components/activity/ActivityItem.tsx`
  - N `apps/web/src/components/activity/ActivityFeed.tsx`
  - M `apps/web/src/components/task/TaskDrawer.tsx`
  - M `apps/web/src/screens/BoardScreen.tsx` (Activity button + Drawer only; PT-11 later adds `dragActiveRef` wiring)
- **Implementation summary:**
  - `ActivityItem.tsx`: props `{ entry: ActivityDto; lookups: ActivityLookups; onOpenTask?: (taskId: string) => void }`; compute `sentence = useMemo(() => formatActivitySentence(entry, t, lookups), [entry, t, lookups])`. Render `<li data-testid="activity-item" data-verb={entry.verb}>` with `<Avatar>` (`entry.actor?.displayName` or `"Former member"` initials, `color={entry.actor?.avatarColor ?? 'slate'}`, `size="sm"`), content (button with `onClick={() => onOpenTask(entry.taskId)}` only when `onOpenTask && entry.taskId` — else plain `<span>`/`<p>`), and `<time dateTime={entry.createdAt} title={formatInstantInTimezone(entry.createdAt, user?.timezone)}>` with `relativeTime(entry.createdAt)` (import `relativeTime` from `@ttb/shared`, `useAuth` for timezone). No `aria-live` on item or list.
  - `ActivityFeed.tsx`: props `{ scope: 'task' | 'project'; id: string; onOpenTask?: (taskId: string) => void }`.
    - `useWorkspaceOptional()?.workspaceId ?? ''` → `useMembers(workspaceId)` (`data ?? []` → `Map(m.userId → m.displayName)`) and `useWorkspaceLabels(workspaceId)` (`Map(l.id → l.name)`), memoized `lookups` object (`useMemo` on `members` and `labels` arrays).
    - Wrap in `<section aria-labelledby={headingId}>` with `const headingId = useId()` (unique when task drawer and project panel both mounted) and `<h3 id={headingId}>` `t('component.activity.title')` (`"Activity"`). Note S10 PRD wants divider + heading `"Activity"` — place `<Divider sx={{ my: 1 }} />` + `<ActivityFeed scope="task" id={task.id} />` in `TaskDrawer` (if divider inside `ActivityFeed` when `scope === 'task'` that's fine too; keep `<Divider />` in `TaskDrawer` next to `<CommentThread>` for explicit layout match).
    - States per ARCHITECTURE-P1 §6.3: initial `isLoading` → 3–4 MUI `<Skeleton>` rows inside `<div aria-busy="true">` (NOT `"No activity yet"`); initial `isError` (`isError && items.length === 0`) → `<ErrorPanel compact onRetry={() => void refetch()} />`; `items.length === 0 && !isLoading && !isError` → `<p data-testid="activity-empty">` `t('component.activity.empty')` (`"No activity yet"`).
    - List `<ul data-testid="activity-list">`; bound height for task scope: wrap `<ul>` in `<div className={scope === 'task' ? 'max-h-72 overflow-y-auto column-scroll pr-1' : ''}>` so S10 activity box scrolls independently without making long comment threads unusable.
    - Load more button when `hasMore`: `const result = await loadMore(); if (result.isError) enqueue({ severity: 'error', message: t(errorMessageKey(result.error)) })` — never clears already-loaded items on failure. Keep button enabled after failure so user can retry.
  - `TaskDrawer.tsx`: render `<Divider />` and `<ActivityFeed scope="task" id={task.id} />` directly below `<CommentThread taskId={task.id} canComment={canComment} />` inside `task` truthy block (all roles incl. Viewer; no `canEdit` condition).
  - `BoardScreen.tsx`: import `HistoryIcon` from `@mui/icons-material/History`, `Drawer`, `IconButton`, `CloseIcon` (pattern from `TaskDrawer.tsx`). Add `activityOpen` state; header right action group `<div className="flex items-center gap-2">` containing outlined `"Activity"` button (`data-testid="board-activity-button"`, visible for **all** roles including Viewer and archived projects) next to existing `"New task"` button (unchanged `data-testid="board-new-task"`). Render right-anchored MUI `<Drawer open={activityOpen} onClose={...} PaperProps={{ style: { width: 420, maxWidth: '100%' } }}>` with header `<h2>` + close `IconButton` (`aria-label={t('common.close')}`) and `<ActivityFeed scope="project" id={projectId} onOpenTask={handleOpenActivityTask} />`. `handleOpenActivityTask` calls `setActivityOpen(false)` **then** `openTask(taskId)` (reuses existing URL-param callback).
- **Done when:**
  - S10 drawer shows Activity below comments for Viewer too; S9 header Activity button opens panel drawer with focus trap/Esc/restore via MUI Drawer; no new React Router routes added (`routes.tsx` untouched).
  - Clicking a live-task row in project feed closes panel and opens S10 task drawer for that task; soft-deleted task entries show key text but are not buttons.

### PT-10 — FR-26 component & feed tests
- **FR traceability:** FR-26 AC3 (name resolution), AC5 (row click), AC7 (loading/empty/error/load-more states), AC8 (Viewer access), NFR-03
- **Dependencies:** PT-09
- **Estimate:** 2.5 h
- **Files:**
  - N `apps/web/src/test/ActivityFeed.test.tsx`
- **Implementation summary:**
  - Render via `renderWithProviders` inside `WorkspaceProvider` (already in helper) and `useAuth` session. Use `server.use(http.get(...))` overrides in this test file only (do not edit `msw/handlers.ts`).
  - Provide member & label fixtures containing known userIds/labelIds referenced in `changes` (e.g. `assigneeId.to = member2.userId` → name resolved in sentence; unknown label UUID → `"updated the labels"` with zero UUID text in DOM).
  - Cases: loading state renders `aria-busy` skeleton and not empty text; empty 200 renders `"No activity yet"`; initial 500 renders retry `ErrorPanel` and clicking Retry after swapping MSW to 200 renders items; `"Load more"` appends page 2, and when page 2 returns 500 toasts error and **keeps all page-1 items**; `actor: null` renders `"Former member"`; `scope="project"` with `onOpenTask` spy calls spy with `taskId` on Enter/click for row with live `taskId`, while row with `taskId: null` (soft-deleted/hard-deleted) and `project.updated` row (`taskId: null`) renders non-button text (assert `queryByRole('button', { name: /.../ })` is null for them); Viewer role renders both scopes with 200 data. Also test `TaskDrawer` integration briefly (or extend `TaskDrawer.test.tsx`? Keep inside `ActivityFeed.test.tsx` by rendering `<TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={() => {}} />` with default task MSW handler — verifies Activity heading appears below comments and project button on BoardScreen optional). Verify comment body string is absent even when an API entry contains unexpected text in `changes` (assert not in `document.body.textContent`).
- **Done when:** `npm run test -w apps/web -- ActivityFeed` passes with zero console errors and zero hard-coded text queries broken by i18n.

### PT-11 — FR-32 board polling, pure page-1 merge & NFR-02-safe optimistic alignment
- **FR traceability:** FR-32 AC1–AC7, PQ6, NFR-02 (<100 ms optimistic UI), PG3
- **Dependencies:** PT-05 (`BOARD_MUTATION_KEY`), PT-09 (`BoardScreen.tsx` already modified — sequential after PT-09)
- **Estimate:** 4 h
- **Files:**
  - M `apps/web/src/api/tasks.api.ts`
  - M `apps/web/src/hooks/useTaskMutations.ts`
  - M `apps/web/src/hooks/useLabels.ts`
  - M `apps/web/src/hooks/useBoard.ts`
  - M `apps/web/src/components/board/useBoardDnd.ts`
  - M `apps/web/src/components/board/BoardView.tsx`
  - M `apps/web/src/screens/BoardScreen.tsx` (only `dragActiveRef` lines — non-overlapping with PT-09 header/Drawer code)
- **Implementation summary:**
  - `tasks.api.ts`: `getBoard(projectId, filters, options: { signal?: AbortSignal } = {})` passes `signal: options.signal` to `apiFetch` (`RequestOptions` already supports `signal`).
  - `useTaskMutations.ts`:
    - Import `BOARD_MUTATION_KEY` from `@/api/queryClient`; set `mutationKey: BOARD_MUTATION_KEY` on `moveTask`, `createTask`, `patchField`, `deleteTask`.
    - Keep `moveTask.onMutate` synchronous `previous = variables.snapshot ?? snapshotBoards()` + synchronous patch **before** `await queryClient.cancelQueries({ queryKey: boardPrefix })` (exact order from commit `155c42d` — do not revert to awaiting cancel first).
    - Reorder `createTask`, `patchField`, `deleteTask` `onMutate` to the same pattern: synchronous `snapshot...` → synchronous `setQueryData`/`patchBoards`/`removeQueries` patch → `await queryClient.cancelQueries({ queryKey: boardPrefix })` (for `patchField` also cancel `['task', variables.taskId]` via `await Promise.all([...])` after patches) → return context. Preserve all existing `onError`/`onSuccess`/`onSettled` behavior unchanged.
  - `useLabels.ts`: add `mutationKey: BOARD_MUTATION_KEY` to `createLabel`, `updateLabel`, `deleteLabel` mutations (import from `@/api/queryClient`).
  - `useBoardDnd.ts`: add optional `dragActiveRef?: MutableRefObject<string | null>` to `UseBoardDndOptions`; `const activeRef = options.dragActiveRef ?? internalFallbackRef` (keep existing `useRef` instance rule stable — call `useRef` unconditionally then choose `const activeRef = dragActiveRef ?? fallbackRef`). Set `activeRef.current = String(event.active.id)` in `onDragStart` (inside `canMove` check) and `activeRef.current = null` in `onDragEnd` and `onDragCancel` right where `setActiveTaskId(null)` is called. Add `activeRef` (or `dragActiveRef`) to `useCallback` deps arrays to satisfy `react-hooks/exhaustive-deps` lint.
  - `BoardView.tsx`: add optional `dragActiveRef?: MutableRefObject<string | null>` prop and pass to `useBoardDnd`.
  - `BoardScreen.tsx`: `const dragActiveRef = useRef<string | null>(null);` pass `{ dragActiveRef }` as 3rd arg to `useBoard` and `dragActiveRef={dragActiveRef}` to `<BoardView />`.
  - `useBoard.ts`:
    - Export pure `mergePolledBoard(current: BoardDto | undefined, fresh: BoardDto): BoardDto` and `shouldSkipBoardPoll(qc: QueryClient, dragActiveRef?: MutableRefObject<string | null>): boolean` and (internal or exported for tests) `sameTask(a: TaskDto, b: TaskDto)` implementing **every rule** in ARCHITECTURE-P1 §8.4–8.5:
      - C-order rank comparator using `<`/`>` (`a.rank < b.rank ? -1 : ...` never `localeCompare`), tie-break `id`.
      - `extras` only when `freshCol.nextCursor !== null`: cached cards not in `freshIds`, not in `freshOwnerByTaskId` (any fresh column), and with `rank > maxFreshRank`.
      - Reuse cached task object references when `sameTask` true; dedupe by id across merged map; column `count` from `freshCol.count`; `nextCursor` = `freshCol.nextCursor === null ? null : (col.nextCursor ?? freshCol.nextCursor)`.
      - Column reference returned unchanged if tasks array items/count/cursor unchanged; board reference `current` returned when nothing changed.
    - `queryFn: async ({ signal }) => ...` per §8.4: pre-check `shouldSkipBoardPoll` → if skipping and cache exists return cached unchanged (0 HTTP); else `getBoard(projectId, filters, { signal })` → post-await re-check `shouldSkipBoardPoll` → return latest cache or `mergePolledBoard(queryClient.getQueryData<BoardDto>(queryKey), fresh)`. Always use `queryClient` from `useQueryClient()` inside this hook (already used in file) — never module singleton.
    - Add `refetchInterval: BOARD_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false` (keep `placeholderData: keepPreviousData` and `enabled`).
    - Add `useEffect` with cleanup attaching `document.addEventListener('visibilitychange', ...)` and `window.addEventListener('online', ...)` calling `query.refetch({ cancelRefetch: false })` when becoming visible / online and `!shouldSkipBoardPoll(...)`. Depend on `[queryClient, query.refetch, dragActiveRef]` — NOT whole `query` object or `query.data` (avoid re-subscribing every poll).
    - Change returned `isError` to `(query.isError && !query.data) || (query.isError && isApiError(query.error) && (query.error.status === 403 || query.error.status === 404))` so transient 5xx/network poll failures are silent (import `isApiError` from `@/api/client`). Keep `isLoading: query.isLoading` unchanged (initial only). Do not poll any other query keys.
- **Done when:**
  - Typecheck & lint pass; no new `useTaskMutations` re-renders introduced to `useBoardDnd` (memoized `moveTaskMutate` unchanged).
  - Polling touches only `['board', projectId, boardFilterKey(filters)]`; drag ref updates never trigger renders; all four task `onMutate` patch cache synchronously before their first `await`.

### PT-12 — FR-32 merge & polling behavior unit tests + NFR-02 regression assertions
- **FR traceability:** FR-32 AC1–AC7 (unit/component), NFR-02 sync-patch guarantee (AC5 reconciliation)
- **Dependencies:** PT-11
- **Estimate:** 3 h
- **Files:**
  - N `apps/web/src/test/useBoardPolling.test.tsx`
  - M `apps/web/src/test/useTaskMutations.test.ts`
- **Implementation summary:**
  - `useBoardPolling.test.tsx` — `describe('mergePolledBoard')` (pure function tests, no React needed):
    - Fresh page 1 + loaded-more extras merged, sorted by `rank` C-order (`'Z'` before `'a'`), no duplicates.
    - Card moved from cached extras into another column's fresh page 1 appears **only** in its new column (global `freshOwnerByTaskId` dedupe).
    - `freshCol.nextCursor === null` drops all stale extras (teammate deleted or moved out cards; merged tasks equal fresh page-1 tasks); `count` equals `freshCol.count` even when `tasks.length` is larger due to extras; `nextCursor` preserved from `current` when server still has pages and reset to `null` when `freshCol.nextCursor === null`.
    - Unchanged poll returns `expect(merged).toBe(current)` (identical board reference) and changed poll preserves unchanged column and unchanged task object identities (`expect(next.columns[1]).toBe(current.columns[1])`, unchanged task `toBe`) to protect `React.memo`.
    - `sameTask` ignores label/assignee object spread differences when values equal and detects real changes (`title`, `commentCount`, `rank`, `assignees` name, `labels`).
  - `useBoardPolling.test.tsx` — `describe('board polling')` with MSW + `renderWithProviders` on a tiny probe component calling `useBoard(projectId, filters, { dragActiveRef })` (or render `BoardScreen` via router if preferred, probe component is lighter and avoids dnd layout noise):
    - Use fake timers carefully with async fetch (`vi.useFakeTimers({ shouldAdvanceTime: false })` + manual flush `await vi.advanceTimersByTimeAsync(...)` and MSW `onUnhandledRequest: 'error'` — check `src/test/msw/server.ts` & `setup.ts` so fake timers work with MSW v2; if MSW + fake timers stalls, mock `@/api/tasks.api` `getBoard` with `vi.mock` or `vi.spyOn` for timer tests — mocking `tasks.api` `getBoard` in this one timer suite is clean and deterministic).
    - Count `getBoard` calls: over 60 s while `document.hidden = false` (spyOn `document.hidden` getter) → ticks fire at ~15 s intervals; set `document.hidden = true` and advance 60 s → **0** new `getBoard` calls (AC2 `0` poll requests while hidden); switch back to visible and dispatch `document` `'visibilitychange'` event → immediate refetch within 1 s and only 1 concurrent call (`cancelRefetch: false`).
    - Set `dragActiveRef.current = 'task-1'` → advance 60 s → 0 calls; reset `null` → next tick fetches.
    - Simulate pending mutation via `queryClient` (`queryClient.getMutationCache().build(...)` or real `useMutation` with deferred promise and `mutationKey: BOARD_MUTATION_KEY`) → poll skipped while `isPending`; resolve mutation → subsequent tick fetches again.
    - Skip returns current cached board (with pre-existing extra loaded-more card) — after merge, extras preserved in rendered data.
    - Poll `getBoard` rejects with 500 `ApiError` / `NETWORK` → hook `isError` remains `false` (no error panel), previous board reference stays rendered, and later tick succeeds. Poll rejects with 404 `ApiError` → `isError` becomes `true` (access loss handling).
  - `useTaskMutations.test.ts` (extend existing file, keep all current tests green):
    - Add test: mount `useTaskMutations` with a renderHook (`renderHook` from `@testing-library/react` with QueryClientProvider) or directly invoke `onMutate` — assert calling `mutate` patches `queryClient.getQueryData(boardQueryKey(...))` **synchronously before awaiting** (`const promise = queryClient...` / inside component hook `mutate(...)` without `await` then immediate `expect` — for `mutate` `onMutate` runs async microtask before `mutationFn`? Note in TanStack Query v5 `mutate()` calls `mutation.execute` which awaits `onMutate` — `execute` runs synchronously until the first `await` inside `onMutate`? Verify with test: if `onMutate` is an `async` function, its body runs synchronously until its first `await`, which in our implementation is `await queryClient.cancelQueries` — and `mutate()` calls `execute()` synchronously. So `mutate(vars)` runs the synchronous snapshot+patch block **during the `mutate()` call itself**! Write test asserting cache is patched immediately after `mutate(vars)` returns without advancing timers/microtasks, while `cancelQueries` promise is still pending). If `mutate` schedules `execute` in a microtask in current TanStack version, assert by calling `onMutate` directly (unit) OR flushing only 1 microtask `await Promise.resolve()` while a mocked `cancelQueries` remains unresolved — measure and document which holds so the test genuinely fails if someone puts `await cancelQueries` BEFORE the patch (put a controllable never-resolving `cancelQueries` spy on `queryClient.cancelQueries` in the test: with broken ordering cache stays unpatched; with patch-first cache is already patched!). That's a rock-solid regression test — use a spy `vi.spyOn(queryClient, 'cancelQueries').mockImplementation(() => new Promise(() => {}))` (never resolves) and assert cache updated synchronously!
- **Done when:**
  - All merge & timer/skip tests pass deterministically without real 15 s waits.
  - Never-resolving `cancelQueries` test passes (proves patch happens before awaiting cancellation), and full existing `useTaskMutations.test.ts` still passes.

### PT-13 — FR-34 profile settings UI, cache propagation & component tests
- **FR traceability:** FR-34 AC1–AC7 (except S13 unchanged check), PQ7, PQ8, NFR-03, NFR-06
- **Dependencies:** PT-01 (shared contracts only — independent of other frontend tasks except `en.json` merge note)
- **Estimate:** 4 h
- **Files:**
  - M `apps/web/src/hooks/useProfile.ts`
  - M `apps/web/src/components/settings/ProfileSettings.tsx`
  - M `apps/web/src/screens/ProfileScreen.tsx`
  - M `apps/web/src/i18n/en.json` (only `component.profileSettings` additions)
  - N `apps/web/src/test/ProfileSettings.test.tsx`
- **Implementation summary:**
  - `useProfile.ts`: import `ME_QUERY_KEY` from `@/contexts/AuthContext` (already imported `useAuth` — avoid circular import? `AuthContext` imports `@/api/auth.api` and `client`, does **not** import `useProfile`, so importing `ME_QUERY_KEY` is safe) and `type SessionPayload` from `@ttb/shared`. Update `onSuccess` exactly per ARCHITECTURE-P1 §9.1: synchronous `queryClient.setQueryData<SessionPayload | null>(ME_QUERY_KEY, old => old ? { ...old, user: response.user } : old)`, then invalidate `['board']`, `['task']` (covers comments thread), `['search']`, predicate `q.queryKey[0] === 'workspace' && q.queryKey[2] === 'members'`, non-blocking `try { await refresh(); } catch {}`, and `invalidateQueries(['me'])`. Keep `onError` toast only (no cache reset).
  - `ProfileSettings.tsx`:
    - Export pure helpers `getTimezoneOptions(currentTimezone: string): string[]` (`Intl.supportedValuesOf('timeZone')` if function else `COMMON_TIMEZONES`, deduped via `Set`, ensuring `currentTimezone` and `'UTC'` included; wrap `Intl.supportedValuesOf` call in try/catch → fallback `COMMON_TIMEZONES`) and optional `timezoneOffsetLabel(zone: string): string` (`shortOffset` via `formatToParts` guarded by try/catch).
    - Add `watch`, `setError` and `isDirty` from `useForm` (`formState: { errors, isDirty }`); add optional prop `serverError?: unknown`.
    - Live `Avatar` preview block (`data-testid="profile-avatar-preview"`): `<Avatar name={watchedName ?? user.displayName} color={watchedColor ?? user.avatarColor} id={user.id} size="lg" />` (`Avatar` uses `initialsOf` internally — do not write separate initials logic). Also test initials directly via `initialsOf` or rendered text (note `Avatar` renders `initialsOf(name)` text inside MUI Avatar — `getByText(initialsOf(name))` finds it inside preview container).
    - Timezone `Controller` renders MUI `<Autocomplete<string>>` (NOT `<TextField select>`): `options={timezoneOptions}`, `value={field.value ?? 'UTC'}`, `onChange={(_, v) => field.onChange(v ?? 'UTC')}`, `getOptionLabel={(option) => option}`, `isOptionEqualToValue={(a, b) => a === b}`, `renderOption` with `{zone} ({offset})` when offset non-empty and `key={option}`, `renderInput` `<TextField {...params} label={t('component.profileSettings.timezone')} error={Boolean(errors.timezone)} helperText={errors.timezone?.message ?? t('component.profileSettings.timezoneHint')} />` and `"Use browser timezone"` `<Button type="button" variant="text" size="small" data-testid="profile-use-browser-tz">` setting `field.onChange(browserTz)` (no auto-save). Ensure `noValidate` on form stays.
    - Save button `disabled={pending || !isDirty}` (`data-testid="profile-save"` unchanged); `submit` builds partial `UpdateProfileInput` with only fields differing from `user` (never `{}` — skip `onSave` if `Object.keys(payload).length === 0`). Remove or keep `errors` inline display — keep.
    - `useEffect` for `serverError`: if `isApiError(serverError) && serverError.status === 400`, map `serverError.issues` whose `path` is one of `displayName`/`avatarColor`/`timezone` via `setError(path, { type: 'server', message: issue.message || t('error.VALIDATION_FAILED') })`. Keep existing `reset` `useEffect` depending ONLY on `[user.displayName, user.avatarColor, user.timezone, reset]` so failed save never wipes form values.
  - `ProfileScreen.tsx`: `saved` timer 3000 ms + `useEffect` cleanup on unmount; add `saveError` state passed as `serverError={saveError}`, cleared at start of `handleSave` and set in mutation `onError`. Keep `role="status"` span and `data-testid="profile-saved"`.
  - `en.json` under `component.profileSettings` add: `previewLabel` (`"Preview"`), `useBrowserTimezone` (`"Use browser timezone"`), `timezoneLabel` / `timezoneSearchPlaceholder` if needed, `invalidTimezone` (fallback inline text). Keep existing keys (`avatarColor`, `timezoneHint`, etc.) — note existing `avatarColor` label says `"Avatar colour"` in P0 `en.json` while PRD AC1 says "Avatar color (all 8 PALETTE tokens with accessible labels...)": keep or align to `"Avatar color"` (US English per PRD §Language `en-US` — changing `"Avatar colour"` → `"Avatar color"` is a safe P1 consistency polish as long as no existing test asserts exact `"Avatar colour"` — grep tests before changing; if a test matches it, update test or keep label).
  - `ProfileSettings.test.tsx` (new): render `<ProfileSettings>` directly (unit, fast) AND `<ProfileScreen>` with `renderWithProviders` (`router={{ initialEntries: ['/settings/profile'] }}`) for integration cases:
    - Pure helper test for `getTimezoneOptions('Pacific/Kiritimati')` includes `'UTC'` and `'Pacific/Kiritimati'`, and fallback path works by temporarily stubbing `Intl.supportedValuesOf` to `undefined` (restore after).
    - Live preview updates initials & `aria-pressed` swatch selection immediately on typing name/clicking color BEFORE save (all 8 `PALETTE` buttons have accessible labels & `aria-pressed`).
    - Save disabled initially (`!isDirty`), enabled after edit, disabled while `pending`. Browser-tz button updates field without calling MSW PATCH handler until Save clicked.
    - Whitespace-only name shows inline error and never sends request; pristine submit never sends `{}`.
    - Timezone search: type `"Kiritimati"` into Autocomplete, select option → Save sends `{ timezone: 'Pacific/Kiritimati', ... }`; server success updates `ME_QUERY_KEY` user + TopBar initials (render `<TopBar />` or read `queryClient.getQueryData(ME_QUERY_KEY)` and render `<DueDateChip dueDate={...} />` asserting chip color flips for a date chosen around `Pacific/Kiritimati` vs UTC midnight boundary — use deterministic date relative to `todayInTimezone` or mock `Date.now` via `vi.setSystemTime`). Also assert `queryClient.isInvalidated` (via `getQueryState(...).isInvalidated`) true for seeded `['board']`, `['task', TASK_ID, 'comments']`, and `['workspace', WORKSPACE_ID, 'members']` queries (invalidateQueries marks them stale — check `query.state.isInvalidated` right after `onSuccess` while avoiding unmounted observers refetching).
    - Server 400 `{ error: { code: 'VALIDATION_FAILED', message: '...', details: { issues: [{ path: 'timezone', message: 'Unknown timezone' }] } } }` → inline field message shown; server/network 500 → toast error and form inputs keep user's unsaved `draft` values (not reset to stale `user`). Viewer role (`role: 'VIEWER'` or S14 without workspace) can edit own profile (S14 has no role gate — render ProfileScreen normally).
    - Also assert existing `Chips.tsx` PQ8 behavior is covered (either quick unit test of `isOverdue`/`formatDateOnly` with `Pacific/Kiritimati` vs `Pacific/Midway` or rely on existing shared tests — check existing tests first, add only if gap).
- **Done when:**
  - `npm run test -w apps/web -- ProfileSettings` and `npm run test -w apps/web` all pass; `Chips.tsx` and S13 untouched; form never submits `{}` and preserves values on failure.

---

## Batch 4 — End-to-End, Accessibility & Final Gate

### PT-14 — E2E flows, axe scans & full verification gate
- **FR traceability:** FR-26, FR-33, FR-32, FR-34 cross-role E2E; NFR-02 regression check, NFR-03 (`axe` serious/critical = 0), NFR-05, NFR-06/07
- **Dependencies:** PT-04, PT-07, PT-10, PT-12, PT-13 (all implementation & unit suites complete)
- **Estimate:** 4.5 h
- **Files:**
  - N `e2e/tests/flow4-p1-quickwins.spec.ts`
  - M `e2e/tests/a11y.spec.ts`
- **Implementation summary:**
  - Follow `keyboard-move.spec.ts` and `a11y.spec.ts` fixtures: `import { expect, test } from '../fixtures/seed'`, `appPage: page, seeded` fixtures, `API_ORIGIN` from `playwright.config`, direct API calls via `page.request.post` with `headers: { 'X-CSRF-Token': seeded.csrfToken }` for fast deterministic setup (create extra tasks/comments without slow UI typing). Read `e2e/fixtures/seed.ts` first for other seeded users/roles (`viewer@...`, `member@...`) and how multi-user contexts are created if available (otherwise use `browser.newContext()` with sign-in via UI or API sign-in to obtain cookies — check `playwright.config.ts` `baseURL` & cookie domain).
  - `flow4-p1-quickwins.spec.ts` tests (keep spec count focused, 3–4 tests so runtime stays reasonable):
    1. **FR-33 edit & delete + card count + activity:** create a task via API → open S10 drawer via `?task=<id>` → post comment `"First draft comment"` via UI composer → hover/open `"Comment actions"` menu on own comment → Edit → change to `"Edited comment text"` → Save → assert body updated, `"(edited)"` visible, card comment count badge on underlying board shows `1` → reopen comment menu → Delete → `ConfirmDialog` confirm → assert `"Comment deleted"` placeholder visible, body text gone from DOM, Edit/Delete buttons absent on placeholder, and S9 card comment badge updated to `0` without page reload. Also verify server role enforcement via API: Viewer session (or sign-in `viewer` context) calling PATCH own comment gets 403, non-author Member deleting other's gets 403, Owner deleting Member's via API or UI succeeds (pick 2–3 API assertions via `request` to keep E2E fast — heavy role matrix already covered in `test:int`).
    2. **FR-26 task & project feeds + click row opens drawer:** create a task (key `GEN-…`), move it to In Review (via API move endpoint) and post a comment → open its S10 drawer → assert `"Activity"` section below comments lists sentences (e.g. contains actor name and `GEN-…` or field text, zero raw UUIDs matching regex `/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i` in `activity-list` text, and comment body text **not** in activity sentence) → close drawer → click header `"Activity"` button → project activity drawer visible with task entry → click entry for live task → assert project drawer closes and S10 task drawer opens for that task URL.
    3. **FR-32 board polling without reload:** in session A on S9 board, install `page.clock` **before** page navigation (`await page.clock.install()` — supported in Playwright ^1.48; if `page.clock` interferes with `fetch` timers in practice, skip clock and use real polling tick with timeout `30_000` — verify locally and keep deterministic) → via a second API context or `page.request.post` (note `page.request` cookies are the same session — a **teammate** change can be simulated via direct `page.request.post` creating a task by Owner while local tab didn't mutate its own cache — the browser tab cache only refreshes via poll so it still proves auto-refresh!) create a new task `"Polled teammate task"` → advance clock `15_500 ms` (or wait real poll) → assert task card appears on S9 board without reload and no skeleton flash occurred. Also assert while tab hidden (`Object.defineProperty(document, 'hidden', ...)` via `page.addInitScript` or CDP `Emulation.setFocusEmulationEnabled` — if simulating `document.hidden` is brittle in Chromium headless, assert `refetchIntervalInBackground: false` behavior via unit tests already in PT-12 and only verify visible polling E2E). Avoid flaky visibility emulation in E2E.
    4. **FR-34 profile settings live save & timezone due chip:** create a task with `dueDate` chosen so it is overdue in `UTC` but not in a UTC-12 zone or vice versa (compute in test relative to `todayInTimezone` — pick `todayInTimezone('Pacific/Kiritimati')` so a task due on UTC yesterday is already past in UTC+14, then switch profile to `'UTC'` to compare) → go to `/settings/profile` → assert Save disabled initially → type new display name and click palette swatch → live preview initials/color change before Save → choose timezone via Autocomplete (`"Pacific/Kiritimati"`) → click Save → assert `role="status"` Saved indicator visible and TopBar avatar initials updated → navigate back to board / open drawer → assert due-date chip state reflects new timezone and printed date label did not shift.
  - `a11y.spec.ts`: extend existing file using existing `expectNoSeriousViolations` helper (zero serious/critical violations threshold — do NOT relax existing checks). Add tests or extend S10 test to also scan:
    - S10 drawer with `"Comment actions"` menu open, and again with inline comment editor open (create a comment first via API `POST /tasks/:taskId/comments` so menu exists; log in as `member`/`appPage` matching comment author).
    - S9 board with project Activity panel drawer open (open via `"Activity"` button, wait for feed heading/list).
    - S14 `/settings/profile` initial form, and again with timezone Autocomplete listbox open (`await page.getByLabel('Timezone').click()` or press ArrowDown after focus — check accessible label text `'Timezone'`).
    - Assert keyboard reachability sanity along the way (focus lands inside open menu/popup/dialog; Esc closes editor/menu cleanly).
  - Run full verification gate and fix any regressions caused by P1:
    1. `npm run typecheck` and `npm run lint`
    2. `npm run test`
    3. `npm run test:int` (with Postgres test DB running)
    4. `npm run test:e2e` (per `README.md` / `e2e` config — note 1 worker for DB seed isolation)
    5. Record NFR-02 manual/browser check on 200-task seed per `README.md` procedure (optimistic move p95 `< 100 ms`) with polling active and summarize numbers in PR/task notes (update `docs/IMPLEMENTATION_STATUS.md` only if team-lead asks — not part of this batch's scope by default).
- **Done when:**
  - Full gate commands green; all new E2E flows deterministic across 3 consecutive runs (no flakes); axe serious/critical = 0 on all newly scanned surfaces (project activity drawer, comment menu & inline editor, S14 profile form & autocomplete); no P0 route/permission/NFR-02 regressions.

---

## Critical Path & Parallelization Plan

**Longest dependency chain (critical path):**
`PT-01` (shared contracts, 1.5 h)
→ `PT-05` (web shared query tag + comment hooks + mocks, 3 h)
→ `PT-11` (board polling + mutation alignment, 4 h — also depends on `PT-09` for `BoardScreen.tsx` sequencing: `PT-01 → PT-08 → PT-09 → PT-11` is `1.5 + 4 + 4 + 4 = 13.5 h`, longer than `PT-05` branch!)
→ `PT-12` (polling tests + NFR-02 regression, 3 h)
→ `PT-14` (E2E + axe + full gate, 4.5 h).

Exact longest chain: **PT-01 → PT-08 → PT-09 → PT-11 → PT-12 → PT-14 ≈ 21 h** (sequential effort), alongside nearly equally long backend chain **PT-01 → PT-03 → PT-04 (and PT-02) ≈ 12 h** and comment UI chain **PT-05 → PT-06 → PT-07 ≈ 9 h** that can be done between the critical-path tasks.

**Recommended batch execution (single Engineer sequential order, no branch merges needed):**
1. **Batch A (Shared + Backend):** `PT-01` → `PT-02` → `PT-03` → `PT-04` (parallelizable pair PT-02 ∥ PT-03 once PT-01 lands). Gate: backend integration tests green.
2. **Batch B (Frontend foundations + FR-33 & FR-26):** `PT-05` → `PT-06` → `PT-07` and `PT-08` → `PT-09` → `PT-10` (PT-08 needs only PT-01, so PT-08 can run immediately after PT-05 while PT-06 runs). Recommended serial order: `PT-05 → PT-06 → PT-07 → PT-08 → PT-09 → PT-10`.
3. **Batch C (FR-32 + FR-34):** `PT-11` → `PT-12` and `PT-13` (FR-34 is independent — can run any time after PT-05). Serial order: `PT-11 → PT-12 → PT-13`.
4. **Batch D (E2E & gate):** `PT-14`.

Total estimated effort (sum of task estimates): **47 h** (~26 h production code/hooks/UI across PT-01/02/03/05/06/08/09/11/13, ~16.5 h dedicated test tasks PT-04/07/10/12, and 4.5 h E2E + full gate in PT-14). Suitable for one focused Engineer pass across shared + API + web + E2E, or ~4 working days for 2 Engineers splitting backend and frontend tracks.

## FR → Task Traceability Matrix

| Requirement / Default | Primary tasks | Verification tasks | Key deliverables |
|---|---|---|---|
| **FR-26 Activity feed** (task drawer + S9 project panel) | PT-01, PT-02, PT-08, PT-09 | PT-04, PT-10, PT-14 | `ActivityDto`, `activityService.listForTask/listForProject`, `activity.routes.ts`, `useActivity`, `formatActivitySentence`, `ActivityFeed`/`ActivityItem`, S10 section + S9 header Drawer |
| PQ1 (overlay/panel, no route) | PT-09 | PT-10, PT-14 | MUI Drawer in `BoardScreen.tsx`; `routes.tsx` untouched |
| PQ2 (structured DTO + client i18n sentences, NULL `summary` OK) | PT-01, PT-08 | PT-04, `activitySentence.test.ts` (PT-08) | `ActivityDto` with `verb/changes/actor/taskId/taskKey/entityType/createdAt/summary`; all 18 verbs in `en.json` |
| **FR-33 Comment edit/delete** (nested routes, redaction, count tx) | PT-01, PT-03, PT-05, PT-06 | PT-04, PT-07, PT-14 | `PATCH`/`DELETE /tasks/:taskId/comments/:commentId`, `toCommentDto` redaction, soft-delete `commentCount` tx, `useEditComment`/`useDeleteComment`, `CommentThread` UI |
| PQ3 (decrement `comment_count` on soft delete) | PT-03, PT-05 | PT-04 (concurrency test), PT-07, PT-14 | Same-tx conditional `updateMany` + `commentCount` decrement; server count patched into board/task caches |
| PQ4 (already-deleted → 404 `NOT_FOUND`) | PT-03 | PT-04, PT-07 | Service 404 on `deletedAt !== null` and `updateMany` `count === 0` |
| PQ5 (no new activity verbs on comment edit/delete) | PT-03 | PT-04 (`activity_logs` count unchanged assertion) | Zero `record()` calls in `commentService.update/remove` |
| **FR-32 Board polling** (15 s, hidden pause, preserve pages, no clobber) | PT-01 (`BOARD_POLL_INTERVAL_MS`), PT-05 (`BOARD_MUTATION_KEY`), PT-11 | PT-12, PT-14 | `mergePolledBoard`, `queryFn` merge, `shouldSkipBoardPoll`, `dragActiveRef`, visibility/online refetch, access-only `isError`, `signal` abort |
| PQ6 (15 s interval + skip while drag/mutation pending) | PT-01, PT-11 | PT-12 | `refetchInterval: 15_000`, `refetchIntervalInBackground: false`, pre/post-flight skip checks |
| **NFR-02 (<100 ms optimistic UI)** preservation | PT-11 (`useTaskMutations` order + `dragActiveRef` + memo ref stability) | PT-12 (never-resolving `cancelQueries` regression test), PT-14 (browser measurement) | Sync snapshot+patch before first `await`; memoised sensors/cards untouched; referential merge |
| **FR-34 Profile settings** (live initials, IANA search, cache & tz) | PT-13 | PT-13 (`ProfileSettings.test.tsx`), PT-14, PT-10/06 tooltips | `Avatar` preview, `Autocomplete` over `Intl.supportedValuesOf` + browser-tz helper, `isDirty` partial save, `ME_QUERY_KEY` seed + cache invalidation |
| PQ7 (`initialsOf` derivation only) | PT-13 (and `Avatar` existing) | PT-13 test | No new DB column, no initials input |
| PQ8 (date-only due date, no ±1 day shift) | PT-13 (`DueDateChip` verified existing) | PT-13 test, PT-14 E2E | `dueDate` formatted via `formatDateOnly`/`formatDateOnlyShort`; `todayInTimezone` classification |
| Zero DB migration / no backfill | All | PT-04 (`runMigrations` uses only `0001_init`), PT-14 gate | `prisma/schema.prisma` & `migrations/` untouched |

## File Count Summary (Exact Distinct File Totals)

- **Production / shared source files:** **32 files** = **8 new** (`schemas/activity.ts`, `routes/activity.routes.ts`, `api/activity.api.ts`, `hooks/useActivity.ts`, `lib/datetime.ts`, `lib/activitySentence.ts`, `ActivityItem.tsx`, `ActivityFeed.tsx`) + **24 modified** (4 shared barrel/types/schema/limits, 4 API service/route registrations, 16 web files including `en.json`; many are tiny edits such as adding a `mutationKey` line or `deletedAt: null`).
- **Test / fixture / mock files:** **14 files** = **8 new suites** (1 shared unit, 1 API int, 5 web unit/component, 1 Playwright E2E) + **6 modified** (`comments.int.test.ts`, `permissions.matrix.int.test.ts`, `fixtures.ts`, `msw/handlers.ts`, `useTaskMutations.test.ts`, `a11y.spec.ts`).
- No router files added, no new npm dependencies (all libraries already installed: MUI Autocomplete/Skeleton/Menu/Drawer, TanStack Query v5, Zod, i18next, Playwright clock), and zero migration files.
