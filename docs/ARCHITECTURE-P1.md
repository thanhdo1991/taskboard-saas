# Incremental Architecture — P1 Quick-Win Batch (FR-26, FR-33, FR-32, FR-34)

| Field | Value |
|---|---|
| Project | `team_task_board` |
| Document | Incremental system architecture — supplements `docs/ARCHITECTURE.md` (P0) |
| Author | Gao (Architect) |
| Inputs | `docs/PRD-P1.md` (approved), `docs/ARCHITECTURE.md`, `docs/PRD.md` (role matrix §US-22), `docs/IMPLEMENTATION_STATUS.md` |
| Baseline verified against code | P0 HEAD `155c42d` (`perf(board): stabilise dnd-kit sensors to meet NFR-02 optimistic UI <100ms`) |
| Approved defaults | PQ1–PQ8 all approved by team-lead (treated as decided requirements) |
| DB schema change | **ZERO Prisma schema or SQL migration, zero backfill, zero new `ACTIVITY_VERBS`** (proof in §2) |

> Build note: `@ttb/shared` compiles to `dist/` (`main: dist/index.js`) for the API while Vite/tsconfig resolve `@/` sources for web. After editing any `packages/shared/src/*` file, run `npm run build -w packages/shared` (already the first step of root `npm run typecheck`) before API typechecks/tests.

---

## 1. Decisions & Resolved Open Points

| # | Decision | Rationale |
|---|---|---|
| D1 | **FR-33 uses nested routes** `PATCH /tasks/:taskId/comments/:commentId` and `DELETE /tasks/:taskId/comments/:commentId` (no flat `/comments/:commentId` routes, no pre-resolver middleware). | `withTask('MEMBER')` reads `:taskId` directly and reuses P0's exact task → project → workspace → membership chain unchanged (non-member/cross-workspace/soft-deleted task → 404; Viewer → 403 `FORBIDDEN_ROLE`). Service additionally scopes comment lookup by `taskId` so a valid comment id from another task under the wrong URL returns 404. |
| D2 | **Archived-project parity for FR-33:** `PATCH`/`DELETE` comments use `withTask('MEMBER')` with **no extra `assertNotArchived` check**, exactly like P0 `POST /tasks/:taskId/comments`. | Verified in `apps/api/src/routes/comments.routes.ts` and `commentService.create()`: P0 comment creation does **not** call `assertNotArchived` (unlike `taskService.update`). PRD AC8 explicitly requires edit/delete to be allowed exactly where posting a comment is allowed. `TaskDrawer` already passes `canComment = permissions.can('comment:create')` (true on archived projects for Member+) — UI menu visibility keys off this same flag, so UI and API never disagree. |
| D3 | **FR-33 response envelopes:** `PATCH` → `200 { data: { comment } }`; `DELETE` → `200 { data: { comment, commentCount } }` (204 deliberately not used so the redacted comment and authoritative post-decrement count arrive in one round trip). | PRD AC8 allows 200/204; AC6 asks for updated count returned or refetched. Returning both avoids a board/detail refetch waterfall. |
| D4 | **FR-26 routes live in a new `apps/api/src/routes/activity.routes.ts`** registered once in `routes/index.ts` (avoids editing `tasks.routes.ts` / `projects.routes.ts`). Read methods added to existing `activityService.ts`. | Minimal route wiring diff; keeps all `activity_logs` logic (the only writer `record` + new read-only queries) in one service module. No update/delete methods are added, preserving append-only. |
| D5 | **FR-26 `taskId` nullability encodes clickability**; `taskKey` is still populated when known. | `ActivityDto.taskId` is non-null **only** when the referenced task row exists and `deletedAt IS NULL` (safe to open in S10 drawer). For soft-deleted tasks `taskId: null` but `taskKey` (e.g. `"GEN-12"`) is resolved from a batched task lookup (which intentionally does not filter `deletedAt`); for hard-deleted tasks (`task_id` FK already `SET NULL`) `taskKey` falls back to `changes.key.to` if it matches `TASK_KEY_REGEX`, else `null`. |
| D6 | **FR-26 sentences formatted client-side via `lib/activitySentence.ts`** using nested `en.json` keys (`component.activity.verbs.task.moved`, etc.) — never flat keys containing literal dots. | i18next default `keySeparator` is `.`; literal keys like `"task.moved"` in JSON would not resolve. Nested JSON objects let `t(\`component.activity.verbs.${verb}\`)` resolve all 18 verbs cleanly. |
| D7 | **FR-32 merge location: `queryFn` wrapper**, NOT `structuralSharing`. | `structuralSharing` in TanStack Query v5 also runs on `setQueryData` — which would corrupt optimistic move/delete/create patches. Wrapping `queryFn` runs **only on network fetches** (poll, manual refetch, visibility-return refetch), never on optimistic cache writes. |
| D8 | **FR-32 NFR-02 vs PRD AC5 (`cancelQueries` before snapshot):** keep synchronous `snapshotBoards()` + synchronous optimistic `setQueryData` **before the first `await`**, then `await queryClient.cancelQueries({ queryKey: boardPrefix })` **after** the patch and before `mutationFn` starts. Pass `AbortSignal` to `getBoard` so cancellation aborts the HTTP request. | `snapshotBoards()` + `setQueryData()` are synchronous and atomic on the JS thread. A snapshot taken immediately before calling (not awaiting) `cancelQueries` is bit-for-bit identical to the cache at cancellation time. Awaiting `cancelQueries` *after* the synchronous patch keeps first-paint in the same tick (preserving commit `155c42d` NFR-02 p95 < 100 ms) while still guaranteeing in-flight fetches cannot write before the request fires. |
| D9 | **FR-32 drag/poll coordination uses a shared `dragActiveRef` (`useRef<string \| null>`), NOT React state lifting.** | `BoardScreen` creates one ref passed to `useBoard` and (through `BoardView`) to `useBoardDnd`. `useBoardDnd` updates `ref.current` alongside its existing `setActiveTaskId` calls. Writing a ref never triggers a render, so `TaskCard`/`BoardColumn` memoization and dnd sensor referential stability from `155c42d` are untouched. |
| D10 | **Single shared mutation key `BOARD_MUTATION_KEY = ['board-mutation'] as const`** defined in `apps/web/src/api/queryClient.ts`. | Exported from the query infrastructure module so `useTaskMutations`, `useComments`, `useLabels`, and `useBoard` all import it with **zero circular imports**. `useComments` only knows `taskId`, so a project-scoped mutation key would fail there; one app-wide board-mutation tag is sufficient (only one board is mounted at a time) and lets `queryClient.isMutating({ mutationKey: BOARD_MUTATION_KEY })` check all board-affecting writes in one O(n) call. |
| D11 | **FR-34 needs no server or `Chips.tsx` logic changes.** Extend `useProfile.ts`, `ProfileSettings.tsx`, `ProfileScreen.tsx` only. | Verified: `DueDateChip` (`Chips.tsx`) already calls `isOverdue(dueDate, user.timezone)` and `isDueToday(dueDate, user.timezone)` from `dates.ts`, and `Avatar` already computes `initialsOf(name)` and uses `color` prop. `PATCH /auth/me` + `updateProfileSchema` already validate IANA timezones via `Intl.DateTimeFormat` and reject `{}` via `.refine`. |

---

## 2. Zero DB Migration Confirmation (Explicit)

**Confirmed: 0 new migrations, 0 altered columns, 0 backfills, 0 seed changes.** Verified against `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/0001_init/migration.sql`:

| Requirement | Existing DB support (verified) | Sufficient? |
|---|---|---|
| FR-26 task feed filter + newest-first | `activity_logs.task_id` + `@@index([taskId, createdAt], map: "activity_task_idx")`; `id` is PK for tie-break. Index `(task_id, created_at)` prefix-scans all matching rows; fetching `limit+1 ≤ 51` rows in `ORDER BY created_at DESC, id DESC` is a backward index scan + in-memory top-N of ≤ 51 tuples. | Yes — NFR-02 `< 300 ms` p95 easily met on seeded data (queries per page capped at ≤ 3 total). |
| FR-26 project feed filter + newest-first | `activity_logs.project_id` + `@@index([projectId, createdAt], map: "activity_project_idx")`. Equality `projectId = X` automatically excludes `project_id IS NULL` workspace/member/invite rows. | Yes — same index prefix scan. No schema/index change needed. |
| FR-26 actor & task key display | `actor_id` (nullable FK, `SET NULL` on hard delete — never dangling in practice) and `task_id` (nullable FK, `SET NULL` on task hard delete). Batched `user.findMany({ id: { in } })` and `task.findMany({ id: { in } })` resolve display name, avatar color and key with **no FK relation declared on `ActivityLog` needed**. | Yes — `ActivityLog` has no Prisma `@relation` fields, which is why we use explicit batched `findMany` instead of `include` (would fail typecheck). |
| FR-33 edit & soft delete | `comments.edited_at TIMESTAMPTZ(6)` (line 178 of `0001_init/migration.sql`) and `comments.deleted_at TIMESTAMPTZ(6)` (line 179) already exist. `comments_task_idx (task_id, created_at)` already exists for thread cursor pages. | Yes — existing composite index handles `WHERE task_id = $1 ORDER BY created_at, id` including soft-deleted rows. |
| FR-33 card count | `tasks.comment_count` already maintained in tx by `create()`. | Yes — decremented in the same tx as soft delete. |
| FR-32 polling | Client-only `GET /projects/:projectId/board` + `GET /projects/:projectId/tasks` (unchanged server endpoints). | Yes — no server code. |
| FR-34 profile | `users.display_name`, `avatar_color`, `timezone` + `PATCH /auth/me` all shipped in P0 T-38. | Yes — no server code. |

---

## 3. Data Contracts (`@ttb/shared`)

### 3.1 Constants (`packages/shared/src/constants/limits.ts` — append)

```ts
export const ACTIVITY_PAGE_DEFAULT = 30;
export const ACTIVITY_PAGE_MAX = 50;
export const BOARD_POLL_INTERVAL_MS = 15_000; // 15 s default; hard PRD ceiling ≤ 30 000 ms
```

No new `ERROR_CODES`, no new `ACTIVITY_VERBS`, no `CAPABILITIES` changes (reuse `'comment:create'` for UI gating and `'task:view'` semantics for feeds).

### 3.2 Zod Schemas

`packages/shared/src/schemas/comment.ts` — append (reuses existing `commentBodySchema` which is `.string().trim().min(1).max(COMMENT_MAX)`):

```ts
export const updateCommentSchema = z.object({
  body: commentBodySchema,
});
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;
```

`packages/shared/src/schemas/activity.ts` — **new file**:

```ts
import { z } from 'zod';
import { ACTIVITY_PAGE_DEFAULT, ACTIVITY_PAGE_MAX } from '../constants/limits';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === null || value === undefined ? undefined : value;

export const activityListQuerySchema = z.object({
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(256).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT),
  ),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>; // { cursor?: string; limit: number }
```

Note: `.default(ACTIVITY_PAGE_DEFAULT)` sits inside `z.preprocess` so an omitted/empty `?limit=` yields `30` (not P0's 50), and `?limit=51` is rejected with `400 VALIDATION_FAILED` (never silently clamped at the boundary, matching `listColumnQuerySchema` behaviour). Add `export * from './schemas/activity';` to `packages/shared/src/index.ts`.

### 3.3 TypeScript DTOs (`packages/shared/src/types/api.ts`)

Import `ActivityEntityType`, `ActivityVerb` from `'../constants/enums'`. Modify `CommentDto` and append the rest:

```ts
export interface CommentDto {
  id: Id;
  body: string;             // ALWAYS '' when deletedAt !== null (server-enforced redaction)
  author: UserSummary;
  createdAt: IsoDate;
  editedAt: IsoDate | null;
  deletedAt: IsoDate | null; // NEW — soft-delete placeholder marker
}

export interface CommentUpdateResponse {
  comment: CommentDto;
}

export interface CommentDeleteResponse {
  comment: CommentDto;      // redacted: body === '', deletedAt set
  commentCount: number;     // authoritative tasks.comment_count after decrement
}

export interface ActivityChange {
  from: unknown;
  to: unknown;
}

export interface ActivityDto {
  id: Id;
  verb: ActivityVerb;                    // cast from stored text (only the 18 P0 verbs are written)
  entityType: ActivityEntityType;
  actor: UserSummary | null;             // null ⇒ render "Former member"; NEVER includes email
  taskId: Id | null;                     // non-null ONLY if task row exists AND deletedAt IS NULL (clickable)
  taskKey: string | null;                // e.g. "GEN-12"; from task lookup or changes.key.to fallback
  changes: Record<string, ActivityChange> | null;
  summary: string | null;                // NULL on all P0 rows; fallback for unknown verbs only
  createdAt: IsoDate;
}
```

Existing `Paginated<T>` / `PageInfo` (`{ data: T[]; page: { nextCursor: string | null; limit: number } }`) and `ApiErrorBody` are reused unchanged.

---

## 4. Endpoint Specifications (all under `/api/v1`)

Global chain from `routes/index.ts` applies first: `authenticate` (`onRequest`, cookie → session) → `requireJsonContentType` (`onRequest`, 415 on form content types) → `csrfGuard` (`preHandler` on all non-GET). Unauthenticated → `401 UNAUTHENTICATED`.

| Method | Path | Guard (`preHandler`) | Role rule | Request | Success response | Error codes |
|---|---|---|---|---|---|---|
| GET | `/tasks/:taskId/activity` | `withTask('VIEWER')` | All 4 roles incl. Viewer; non-member/cross-workspace → 404; soft-deleted task → 404 | Query `activityListQuerySchema` (`cursor?`, `limit=30`, max 50) | `200` `{ data: ActivityDto[], page: { nextCursor: string\|null, limit: number } }` ordered `createdAt DESC, id DESC` | 400 `VALIDATION_FAILED`, 401 `UNAUTHENTICATED`, 404 `NOT_FOUND` |
| GET | `/projects/:projectId/activity` | `withProject('VIEWER')` | All 4 roles incl. Viewer; non-member/cross-workspace → 404; unknown project → 404. Filter `where: { projectId }` excludes `project_id IS NULL` rows. | Query `activityListQuerySchema` | `200` `{ data: ActivityDto[], page: { nextCursor, limit } }` | 400 `VALIDATION_FAILED`, 401 `UNAUTHENTICATED`, 404 `NOT_FOUND` |
| PATCH | `/tasks/:taskId/comments/:commentId` | `withTask('MEMBER')` | Viewer → 403 by guard (even on own prior comment). Owner/Admin/Member **author only** → allowed; non-author (incl. Owner/Admin editing someone else's comment) → 403. | JSON `{ body: string }` (trimmed 1–5 000 chars) | `200` `{ data: { comment: CommentDto } }` with `editedAt` set and new `body` | 400 `VALIDATION_FAILED` (empty/whitespace or >5000, 415 if non-JSON), 401, 403 `FORBIDDEN_ROLE` (Viewer or non-author), 404 `NOT_FOUND` (non-member, cross-workspace, soft-deleted task, missing comment, comment of another task, already-deleted comment) |
| DELETE | `/tasks/:taskId/comments/:commentId` | `withTask('MEMBER')` | Viewer → 403 by guard. Author (Member/Admin/Owner) → allowed. Owner/Admin → delete **any** comment. Member deleting someone else's → 403. | No body required (send `{}` or omit — `requireJsonContentType` only checks when body present; `apiFetchVoid`/fetch without body sends no `Content-Type`, verify `plugins/security.ts` exempts bodyless DELETE — see §10 note) | `200` `{ data: { comment: CommentDto, commentCount: number } }` with `comment.body === ''`, `comment.deletedAt` ISO string | Same as PATCH except 403 only for Viewer or non-author Member; 404 for already-deleted |

> **Bodyless DELETE check:** P0 already calls `apiFetchVoid('/tasks/:id', { method: 'DELETE' })` and `DELETE /labels/:id` successfully with CSRF header and no `Content-Type` (`request()` in `client.ts` only sets `Content-Type` when `options.body !== undefined`). So `deleteComment` calls `apiFetch<{...}>(url, { method: 'DELETE' })` (no body) and passes the P0 security plugin unchanged. Verify in component tests via MSW.

Error envelope is unchanged: `{ "error": { "code": "...", "message": "...", "details": { "issues": [...] } } }`. Client renders `error.<CODE>` from `en.json` — no new `en.json` `error.*` entries needed.

---

## 5. Backend Design Details

### 5.1 FR-33 `commentService.ts` changes

1. **`toCommentDto`** — widen parameter type with `deletedAt: Date | null` and redact centrally (single choke point so no future read path can leak a deleted body):
   ```ts
   const deleted = comment.deletedAt !== null;
   return {
     id: comment.id,
     body: deleted ? '' : comment.body,
     author: toUserSummary(comment.author),
     createdAt: toIsoUtc(comment.createdAt),
     editedAt: comment.editedAt ? toIsoUtc(comment.editedAt) : null,
     deletedAt: deleted ? toIsoUtc(comment.deletedAt as Date) : null,
   };
   ```
2. **`list`** — change `where: { taskId, deletedAt: null }` → `where: { taskId }`. Keep `orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]`, `take: limit + 1`, and `cursor: { id: options.cursor }, skip: 1` unchanged. Deleted rows occupy their original slots and cursor positions, so cursors remain stable. `COMMENT_PAGE` stays 50.
3. **`update(prisma, params: { task: Task; commentId: string; actorId: string; role: Role; body: string }): Promise<CommentUpdateResponse>`**
   - Inside `withTransaction(prisma, async (tx) => { ... })`:
     - `existing = await tx.comment.findFirst({ where: { id: commentId, taskId: task.id, workspaceId: task.workspaceId } })`.
     - `if (!existing || existing.deletedAt) throw new NotFoundError();`
     - `if (existing.authorId !== actorId) throw new ForbiddenError('FORBIDDEN_ROLE');` (Author only for ALL roles — Owner cannot edit another user's comment.)
     - Race-safe conditional write: `const res = await tx.comment.updateMany({ where: { id: existing.id, deletedAt: null }, data: { body, editedAt: new Date() } });` — `if (res.count === 0) throw new NotFoundError();` (if a concurrent delete committed between read and update, tx rolls back to 404 instead of editing a deleted row).
     - `const fresh = await tx.comment.findUniqueOrThrow({ where: { id: existing.id }, include: { author: { select: { id: true, displayName: true, avatarColor: true } } } });`
     - `return { comment: toCommentDto(fresh) };`
   - **No `record()` call, no `console`/logger call with `body`.**
4. **`remove(prisma, params: { task: Task; commentId: string; actorId: string; role: Role }): Promise<CommentDeleteResponse>`**
   - Inside `withTransaction`:
     - Fetch `existing` (with `include: { author: ... }`) by `{ id: commentId, taskId: task.id, workspaceId: task.workspaceId }`.
     - `if (!existing || existing.deletedAt) throw new NotFoundError();` (404 per PQ4).
     - `if (existing.authorId !== actorId && role !== 'OWNER' && role !== 'ADMIN') throw new ForbiddenError('FORBIDDEN_ROLE');` (`role` comes from `requireMembership(req).role` — server-resolved, never from client body).
     - `const now = new Date();`
     - `const res = await tx.comment.updateMany({ where: { id: existing.id, deletedAt: null }, data: { deletedAt: now } });` — `if (res.count === 0) throw new NotFoundError();`
     - `const updatedTask = await tx.task.update({ where: { id: task.id }, data: { commentCount: { decrement: 1 } }, select: { commentCount: true } });` — runs **in the same tx**; because only the transition `deletedAt: NULL → non-NULL` passes `updateMany`, concurrent double-deletes can never decrement twice (second gets `count === 0` → throws 404 → rolls back). Invariant `tasks.comment_count === count(comments WHERE task_id = X AND deleted_at IS NULL)` is preserved.
     - `return { comment: toCommentDto({ ...existing, deletedAt: now }), commentCount: updatedTask.commentCount };`
5. Export `update` and `remove` on the `commentService` namespace object as well (P0 exports both named functions and `commentService`).

### 5.2 FR-26 `activityService.ts` read methods + `activity.routes.ts`

Add read-only functions (leave `record(tx, event)` byte-for-byte unchanged; update object export to `{ record, listForTask, listForProject }`):

- `listForTask(prisma: PrismaClient, taskId: string, opts: { cursor?: string; limit?: number }): Promise<{ items: ActivityDto[]; nextCursor: string | null; limit: number }>` — delegates to shared internal `queryActivityPage(prisma, { taskId }, opts)`.
- `listForProject(prisma: PrismaClient, projectId: string, opts: ...)` — delegates to `queryActivityPage(prisma, { projectId }, opts)`. Equality on non-nullable `projectId` value guarantees `project_id IS NULL` rows never match.
- **`queryActivityPage` algorithm (≤ 3 DB queries per page, zero N+1):**
  1. `limit = Math.min(Math.max(opts.limit ?? ACTIVITY_PAGE_DEFAULT, 1), ACTIVITY_PAGE_MAX)`.
  2. `rows = await prisma.activityLog.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1, ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}) })` — same unique-id cursor pattern as P0 `commentService.list` (Prisma derives composite boundary predicate from the cursor row's `createdAt` + `id`).
  3. `hasMore = rows.length > limit`; `page = hasMore ? rows.slice(0, limit) : rows`; `nextCursor = hasMore && last ? last.id : null`.
  4. Collect `actorIds` = unique non-null `row.actorId`; if non-empty run one `prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, displayName: true, avatarColor: true } })` → `Map<id, UserSummary>`. **Never select `email`.** Missing/deleted actor maps to `actor: null`.
  5. Collect `taskIds` = unique non-null `row.taskId`; if non-empty run one `prisma.task.findMany({ where: { id: { in: taskIds } }, select: { id: true, key: true, deletedAt: true } })` → `Map<id, { key, deletedAt }>` (**do not** filter `deletedAt: null` here — we need the key for soft-deleted labels).
  6. Per row build `ActivityDto`:
     - `changes`: sanitize plain jsonb object via helper `toSafeChanges(value: Prisma.JsonValue | null)` — returns `null` if not a non-array object; otherwise for each entry whose value is a non-array object with `'from'`/`'to'` property builds `{ from: entry.from ?? null, to: entry.to ?? null }` **skipping keys `body`, `password`, `token`, `email`** (defense-in-depth for NFR-07 and AC8 — comment bodies, secrets and invitee emails can never leave the API even if a future writer mis-recorded them). Note skipping `email` in `changes` also protects invite payloads on the wire; cast the result to `Record<string, ActivityChange>`.
     - `taskInfo = row.taskId ? taskMap.get(row.taskId) : undefined`.
     - `taskId`: `taskInfo && taskInfo.deletedAt === null ? row.taskId : null` (live → clickable; soft-deleted/hard-deleted/project event → null).
     - `taskKey`: `taskInfo?.key ?? safeKeyFromChanges(changes)` where `safeKeyFromChanges` returns `changes.key.to` only if `typeof === 'string'` and matches `TASK_KEY_REGEX` (imported from `@ttb/shared`), else `null`. Note: `taskId` on `entityType === 'comment'` rows (`comment.created`) is the parent task id, so the lookup resolves `taskKey` (`GEN-12`) for `"X commented on GEN-12"` automatically.
     - `actor`: `row.actorId ? actorMap.get(row.actorId) ?? null : null` (`avatarColor` cast to `PaletteColor`, same as `commentService`).
     - `verb`: `row.verb as ActivityVerb`; `entityType`: `row.entityType as ActivityEntityType`; `createdAt`: `toIsoUtc(row.createdAt)`; `summary`: `row.summary` (raw `string | null`).
- **`activity.routes.ts`**: default Fastify plugin exporting two routes (identical structure to `comments.routes.ts`):
  - `app.get('/tasks/:taskId/activity', { preHandler: [withTask('VIEWER')] }, ...)` → uses `requireTask(req).id` → `reply` object `{ data: result.items, page: { nextCursor: result.nextCursor, limit: result.limit } }` (plain return, status defaults to 200).
  - `app.get('/projects/:projectId/activity', { preHandler: [withProject('VIEWER')] }, ...)` → uses `requireProject(req).id` → same envelope.
- Register `await scope.register(activityRoutes);` in `apps/api/src/routes/index.ts` alongside `commentsRoutes`.

---

## 6. FR-26 Frontend Design & Sentence Formatting

### 6.1 Data layer & hooks

- `apps/web/src/api/activity.api.ts` (new):
  - `listTaskActivity(taskId: string, params: { cursor?: string; limit?: number } = {}): Promise<Paginated<ActivityDto>>` → `apiFetchPage<ActivityDto>(\`/tasks/${taskId}/activity\`, { query: { cursor: params.cursor, limit: params.limit } })`.
  - `listProjectActivity(projectId: string, params = {}): Promise<Paginated<ActivityDto>>` → same on `/projects/${projectId}/activity`.
- `apps/web/src/hooks/useActivity.ts` (new):
  - `activityQueryKey(scope: 'task' | 'project', id: string)` → `['activity', scope, id] as const`.
  - `useActivity(scope: 'task' | 'project', id: string)` → `useInfiniteQuery<Paginated<ActivityDto>, unknown, InfiniteData<Paginated<ActivityDto>, string | undefined>, ReturnType<typeof activityQueryKey>, string | undefined>` with `initialPageParam: undefined`, `getNextPageParam: (last) => last.page.nextCursor ?? undefined`, `enabled: Boolean(id)`. Flatten `pages.flatMap(p => p.data)` and return `{ items, isLoading, isError, hasMore, isLoadingMore: query.isFetchingNextPage, loadMore: query.fetchNextPage, refetch: query.refetch }` (mirrors `useComments` return conventions).
  - **Never polled**: no `refetchInterval`. `refetchOnWindowFocus` stays global `false` for feeds (PRD AC8 scope says polling is board-only; P0 default keeps them stable).

### 6.2 Pure sentence formatter (`apps/web/src/lib/activitySentence.ts`, new)

Signature (pure, no React import — unit-testable with i18next `t`):

```ts
import type { TFunction } from 'i18next';
import type { ActivityDto } from '@ttb/shared';

export interface ActivityLookups {
  memberNames: ReadonlyMap<string, string>; // userId → displayName (from useMembers)
  labelNames: ReadonlyMap<string, string>;  // labelId → name (from useWorkspaceLabels)
}

export function formatActivitySentence(
  entry: ActivityDto,
  t: TFunction,
  lookups: ActivityLookups,
): string;
```

**Lookup sources (inside `ActivityFeed`):**
- `const workspace = useWorkspaceOptional();` → `workspaceId = workspace?.workspaceId ?? ''`.
- `const { data: members = [] } = useMembers(workspaceId);` and `const { data: labels = [] } = useWorkspaceLabels(workspaceId);` — both P0 hooks already cached at `['workspace', workspaceId, 'members']` and `['workspace', workspaceId, 'labels']` (enabled only when `workspaceId` non-empty), so opening feeds on a warm workspace makes **0 extra API calls** and adds **no new endpoints**. Memoize `Map` instances with `useMemo`.
- If lookups are still loading, unresolved IDs render the generic phrase (never a UUID); once member/label queries resolve, `Map` identities update → memoized `ActivityItem` re-renders with resolved names automatically.

**UUID & sensitive-value safety rules (mandatory in formatter):**
- Export `UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`.
- `safeLabel(value, fallback)` — never interpolate raw values from `changes` unless explicitly whitelisted by type/format below:
  - `status`: accept only if in `TASK_STATUSES` → `t(\`common.status.${v}\`)`; else `fallback` (generic field clause).
  - `priority`: accept only if in `TASK_PRIORITIES` → `v === 'NONE' ? t('common.none') : t(\`common.priority.${v}\`)`; else fallback.
  - `role`: accept only if in `ROLES` → `t(\`common.role.${v}\`)`; else fallback.
  - `dueDate`: accept `null` or `/^\d{4}-\d{2}-\d{2}$/` → `formatDateOnly(v)` (date-only formatter, PQ8 — never shifts day); else fallback. Never pass `dueDate` through `new Date()` ISO formatting.
  - `assigneeId`: if `to === null` → removed clause; if `typeof to === 'string'` and `lookups.memberNames.get(to)` returns a non-empty name (and `!UUID_RE.test(name)`? Member display names *could* theoretically be a UUID string a user typed — irrelevant, display name is user text, not an id; only reject raw `to`/`from` values matching `UUID_RE`) → use name; else generic assignee clause (never interpolate `to`).
  - `labelIds`: `to` must be an array of strings; resolve each via `lookups.labelNames.get(id)`; if every element resolves and `to.length > 0` → list up to 3 names joined with `t('component.activity.listSeparator')` (or `', '` key) plus optional `moreLabels` suffix; if `to.length === 0` → clear-labels clause; if **any** id unresolved → generic labels clause.
  - `name` (project name on `project.created`): interpolate `to` only if `typeof to === 'string' && to.length > 0 && to.length <= 80 && !UUID_RE.test(to)`.
  - **Never interpolate** `rank` (base-62 rank keys like `a0V` are internal), `deletedAt` timestamps from `changes`, `userId` from member verbs, `email` (also stripped server-side), or `description`/`title` free-text bodies (use static "updated the description" / "changed the title" clauses — keeps sentences short and avoids dumping 20 KB text).
  - Final guard: if `verb` is unknown and `summary` is used as fallback, check `!UUID_RE.test(summary)` and truncate to 120 chars; otherwise use the generic fallback template.

**Exact `en.json` strings (`component.activity`) and selection logic:**

`actorName = entry.actor?.displayName ?? t('component.activity.formerMember')` (`"Former member"`).
`taskRef = entry.taskKey ?? t('component.activity.deletedTask')` (`"a deleted task"`).

For `task.updated`:
- Build ordered clause list by checking `changes` keys in fixed priority order `['status', 'assigneeId', 'priority', 'dueDate', 'labelIds', 'title', 'description']` (only keys present with a non-null change entry are included):
  | `changes` key | Clause `en.json` path (`component.activity.fields.*`) | Interpolation |
  |---|---|---|
  | `status` (valid from & to) | `statusChanged`: `"changed status from {{from}} to {{to}}"` | `common.status.*` labels; if invalid → generic `fieldUpdated` clause `"updated the status"` |
  | `assigneeId` (`to` resolved non-null / `to === null` / unresolved) | `assigneeSet`: `"assigned to {{name}}"` / `assigneeCleared`: `"unassigned"` / `assigneeGeneric`: `"changed the assignee"` | `name` from `memberNames` |
  | `priority` (valid from & to) | `priorityChanged`: `"changed priority from {{from}} to {{to}}"` | `"None"` or `common.priority.*` label; else `"updated the priority"` |
  | `dueDate` (null from → `dueDateSet` `"set the due date to {{to}}"`; null to → `dueDateCleared` `"cleared the due date"`; both dates → `dueDateChanged` `"changed the due date from {{from}} to {{to}}"`; invalid → `"updated the due date"`) | as left | `formatDateOnly` |
  | `labelIds` | `labelsSet`: `"set labels to {{labels}}"` / `labelsCleared`: `"cleared the labels"` / `labelsGeneric`: `"updated the labels"` | resolved label names joined via `t('component.activity.joinComma')` + `moreLabels` |
  | `title` | `titleChanged`: `"changed the title"` | none |
  | `description` | `descriptionChanged`: `"updated the description"` | none |
- Take first 3 clauses; join first N with `t('component.activity.joinAnd')` (`" and "`) or `t('component.activity.joinComma')` (`", "`) — simplest deterministic grammar: join all selected clauses with `t('component.activity.joinComma')` except the last two joined with `t('component.activity.joinAnd')`; if `remaining = clauses.length - 3 > 0` append `t('component.activity.moreFields', { count: remaining })` (`moreFields_one`: `"and {{count}} more field"`, `moreFields_other`: `"and {{count}} more fields"`).
- If `clauses.length === 0` → fallback sentence `t('component.activity.verbs.task.updatedGeneric', { actor, task: taskRef })` = `"{{actor}} updated {{task}}"`.
- Else → `t('component.activity.verbs.task.updated', { actor, task: taskRef, details })` with template `"{{actor}} {{details}} on {{task}}"`.
  - Result examples: `"Marco changed priority from Low to High on GEN-12"`; `"Linh changed assignee to Marco and priority to High on GEN-12"`. (If preferred to match PRD's example word order without `on` on single-field, either form satisfies AC2/AC3 — one deterministic outer template is specified so tests are exact.)

Full `verbs` mapping (nested under `component.activity.verbs.<group>.<name>` because verb strings contain `.`):

| Verb | `en.json` key under `component.activity.verbs` | Template | Notes / branch |
|---|---|---|---|
| `workspace.created` | `workspace.created` | `"{{actor}} created the workspace"` | |
| `workspace.updated` | `workspace.updated` | `"{{actor}} updated workspace settings"` | |
| `member.added` | `member.added` | `"{{actor}} added a member"` | Never interpolate `userId` from `changes`. |
| `member.role_changed` | `member.role_changed` / `member.roleChangedGeneric` | `"{{actor}} changed a member's role to {{role}}"` / `"{{actor}} changed a member's role"` | `role` only if `isRole(changes.role?.to)`; else generic. Never show `userId`. |
| `member.removed` | `member.removed` | `"{{actor}} removed a member"` | Never show `userId`. |
| `invite.created` | `invite.created` | `"{{actor}} created an invite"` | Never show invitee `email`. |
| `invite.revoked` | `invite.revoked` | `"{{actor}} revoked an invite"` | |
| `invite.accepted` | `invite.accepted` | `"{{actor}} accepted an invite"` | Never show `email`. |
| `project.created` | `project.created` / `project.createdWithName` | `"{{actor}} created the project"` / `"{{actor}} created project {{name}}"` | Use WithName when `changes.name.to` safe string, else plain. |
| `project.updated` | `project.updated` | `"{{actor}} updated the project details"` | |
| `project.archived` | `project.archived` | `"{{actor}} archived the project"` | |
| `project.restored` | `project.restored` | `"{{actor}} restored the project"` | |
| `task.created` | `task.created` | `"{{actor}} created {{task}}"` | `task` = `taskKey` or `"a deleted task"`. |
| `task.updated` | `task.updated` / `task.updatedGeneric` | `"{{actor}} {{details}} on {{task}}"` / `"{{actor}} updated {{task}}"` | Clause logic above. |
| `task.moved` | `task.moved` / `task.reordered` | `"{{actor}} moved {{task}} from {{from}} to {{to}}"` / `"{{actor}} reordered {{task}}"` | `changes.status` has both valid statuses → `moved`; rank-only same-column move (`changes` has only `rank`, or `status` missing) → `reordered`. Never interpolate `rank`. |
| `task.deleted` | `task.deleted` | `"{{actor}} deleted {{task}}"` | Ignore `changes.deletedAt`. |
| `task.restored` | `task.restored` | `"{{actor}} restored {{task}}"` | |
| `comment.created` | `comment.created` | `"{{actor}} commented on {{task}}"` | `changes` null; never any body. |
| *(unknown / non-matching verb)* | `fallback` (with `summary` fallback if safe) | `"{{actor}} made a change"` | Uses `summary` only if non-null and no UUID match. |

All copy (including `formerMember`, `deletedTask`, `joinComma`, `joinAnd`, `moreFields`, `moreLabels`, `empty`, `loadError`, `title`, `loadMore`, `openTask` a11y label, and the `fields.*` clauses) lives in `en.json` under `component.activity.*`.

### 6.3 `ActivityItem.tsx` and `ActivityFeed.tsx` UI contracts

`components/activity/ActivityItem.tsx` (new):
- Props: `{ entry: ActivityDto; sentence: string; onOpenTask?: (taskId: string) => void }` (sentence pre-computed via `formatActivitySentence` in parent or memoized per item — compute inside `ActivityItem` with `useMemo` passing `lookups` prop for cleanliness; choose: `ActivityItem` receives `{ entry, lookups, onOpenTask }` and computes sentence with `useMemo`).
- Renders `<li data-testid="activity-item" data-verb={entry.verb}>`:
  - `<Avatar name={entry.actor?.displayName ?? ''} color={entry.actor?.avatarColor ?? 'slate'} id={entry.actor?.id} size="sm" />` (when `actor` null, `Avatar` with `name="Former member"` → initials `FM`, color `slate`).
  - Body: `<span>{sentence}</span>` — if `onOpenTask && entry.taskId` (live task only!), wrap the task ref or make a single accessible row button: to keep HTML simple and avoid nested interactive text issues, render `<button type="button" className="... text-left focus-ring" onClick={() => onOpenTask(entry.taskId)}>` containing the sentence when clickable; otherwise plain `<span>`/`<p>`. Button text IS the full grammatical sentence (e.g. `"Linh moved GEN-12 from Todo to Done"`), which is an excellent accessible name and keyboard-native (Enter/Space).
  - Timestamp: `<time dateTime={entry.createdAt} title={formatInstantInTimezone(entry.createdAt, user?.timezone)} className="text-xs text-ink-subtle">{relativeTime(entry.createdAt)}</time>` — `title` uses helper `formatInstantInTimezone(iso: string, timezone: string | undefined): string` from the small shared web util **`apps/web/src/lib/datetime.ts`** (created early in PT-05 so FR-33 `CommentThread` and FR-26 `ActivityItem` both import the same function without cross-task coupling). Implementation: try `new Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))` with fallback to `'UTC'` on invalid timezone and `''` on invalid date.

`components/activity/ActivityFeed.tsx` (new):
- Props:
  ```ts
  export interface ActivityFeedProps {
    scope: 'task' | 'project';
    id: string;                                  // taskId or projectId
    onOpenTask?: (taskId: string) => void;       // supplied by project panel; omitted in task drawer (rows non-interactive there, or omitted → span)
  }
  ```
- States (PRD AC7):
  - `isLoading` (initial, no items) → skeleton rows (`<div aria-busy="true">` with 3–4 `<Skeleton variant="text" />` rows from `@mui/material` — NOT an empty message).
  - `isError && items.length === 0` → inline `<ErrorPanel compact onRetry={() => void refetch()} />` (reuse P0 `ErrorPanel`).
  - `!isLoading && !isError && items.length === 0` → `<p data-testid="activity-empty">{t('component.activity.empty')}</p>` (`"No activity yet"`).
  - List: `<ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="activity-list">` — **no `aria-live`** on the list (NFR-03: never announce feed updates as live-region chatter).
  - "Load more": when `hasMore`, `<Button size="small" onClick={() => void handleLoadMore()} disabled={isLoadingMore}>` calling `loadMore().catch(...)` — `useInfiniteQuery.fetchNextPage()` resolves a result rather than throwing by default; check `result.isError` (or catch) and on failure call `enqueue({ severity: 'error', message: t(errorMessageKey(...)) })` while keeping already-loaded items untouched (TanStack `fetchNextPage` never drops earlier pages on error). Also render compact retry text via existing `loadMore` button remaining enabled on error.

Integration points:
- **S10 `TaskDrawer.tsx`**: directly below `<CommentThread ... />` inside the main content stack (before `canDelete` footer), render a `<Divider />` and `<ActivityFeed scope="task" id={task.id} />` (optionally wrapped in `<section aria-label={t('component.activity.title')}>` — put `<section>` and `<h3>` heading `"Activity"` inside `ActivityFeed` itself so both scopes get consistent accessible section headings; pass `compact?: boolean` or default heading level `h3` for both — use `<section aria-labelledby>` with a unique `useId()` per instance to avoid duplicate heading ids when S9 project panel and S10 task drawer are both mounted!). Bound task feed height: wrap the `<ul>` + load-more region in `<div className="max-h-72 overflow-y-auto column-scroll">` (bounded ~18rem scroll box with its own Load more so long comment threads stay usable — PRD UI spec). Ensure `TaskDrawer` task feed renders whenever `task` is present (all 4 roles — Viewer sees it too; `ActivityFeed` never checks `canEdit`).
- **S9 `BoardScreen.tsx` project activity panel (PQ1)**:
  - Add `const [activityOpen, setActivityOpen] = useState(false);`.
  - In header actions row (currently the `{canCreate ? <Button ... data-testid="board-new-task">` block on the right): wrap right side in a `<div className="flex items-center gap-2">` and add an outlined `<Button variant="outlined" startIcon={<HistoryIcon />} onClick={() => setActivityOpen(true)} data-testid="board-activity-button">{t('component.activity.openButton')}</Button>` (`HistoryIcon` from `@mui/icons-material/History` — already dependency `@mui/icons-material`) visible to **all** roles including Viewer and archived projects. Keep New task button unchanged.
  - Render `<Drawer anchor="right" open={activityOpen} onClose={() => setActivityOpen(false)} PaperProps={{ style: { width: 420, maxWidth: '100%' } }}>` (close MUI `Drawer` — native focus trap & Esc restore) with header `<h2>` + close `IconButton` and `<ActivityFeed scope="project" id={projectId} onOpenTask={handleOpenActivityTask} />`.
  - `handleOpenActivityTask(taskId)` callback: `setActivityOpen(false); openTask(taskId);` — closes the project panel **before** setting `?task=<uuid>` so two MUI modal drawers never fight over focus trap / `aria-hidden` / body scroll lock, and S10 `TaskDrawer` opens from existing URL param. Because `ActivityFeed` only passes rows with non-null `taskId` as clickable, soft-deleted/hard-deleted tasks render plain text and cannot be clicked.

---

## 7. FR-33 Frontend Design (`useComments.ts` + `CommentThread.tsx`)

### 7.1 `comments.api.ts` additions
```ts
export function updateComment(taskId: string, commentId: string, body: string): Promise<CommentUpdateResponse> {
  return apiFetch<CommentUpdateResponse>(`/tasks/${taskId}/comments/${commentId}`, {
    method: 'PATCH',
    body: { body },
  });
}

export function deleteComment(taskId: string, commentId: string): Promise<CommentDeleteResponse> {
  return apiFetch<CommentDeleteResponse>(`/tasks/${taskId}/comments/${commentId}`, {
    method: 'DELETE',
  });
}
```
Export `editComment` naming choice: use `updateComment` / `deleteComment` in API and `useEditComment` / `useDeleteComment` hook names (matches PRD naming `useAddComment` → `useEditComment`/`useDeleteComment`).

### 7.2 `useComments.ts` additions & cache helpers

Types: `type CommentsData = InfiniteData<Paginated<CommentDto>, string | undefined>` (already declared).

Pure exported helpers (unit-testable, mirror P0 pure-transform style):
- `mapCommentsInPages(old: CommentsData | undefined, commentId: string, mapFn: (c: CommentDto) => CommentDto): CommentsData | undefined` — maps across **all** pages (`page.data.map(c => c.id === commentId ? mapFn(c) : c)`), preserving page count, `pageParams`, and `nextCursor`. (Never delete a row from the array on delete — deleted comments stay as placeholders in their original chronological slot!)
- `patchTaskCommentCount(queryClient: QueryClient, taskId: string, commentCount: number): void`:
  - `queryClient.setQueryData<TaskDto>(taskQueryKey(taskId), old => old ? { ...old, commentCount } : old);`
  - `queryClient.setQueriesData<BoardDto>({ queryKey: ['board'] }, old => old ? patchTaskInBoard(old, taskId, { commentCount }) : old);` (patches every cached filter combination so S9 card badge and open drawer badge update instantly).

`useAddComment` small updates:
- Optimistic `CommentDto` literal adds `deletedAt: null`.
- Add `mutationKey: BOARD_MUTATION_KEY` (from `@/api/queryClient`).

`useEditComment(taskId: string)`:
- `useMutation<CommentUpdateResponse, unknown, { commentId: string; body: string }, { previous: CommentsData | undefined }>` with `mutationKey: BOARD_MUTATION_KEY`.
- `onMutate: async ({ commentId, body }) => {`
  - `await queryClient.cancelQueries({ queryKey: commentsQueryKey(taskId) });`
  - `const previous = queryClient.getQueryData<CommentsData>(commentsQueryKey(taskId));`
  - Optimistically set `body` (keep `editedAt` as `new Date().toISOString()` or previous — use `new Date().toISOString()` so `(edited)` appears immediately per AC3; server value replaces on success).
  - `return { previous };` `}`
- `onSuccess: ({ comment }) =>` replace by `comment.id` in cache with server `comment` (authoritative `editedAt` & `body`).
- `onError: (error, _vars, ctx) =>` restore `ctx?.previous` (rolls back display body) and toast `t(errorMessageKey(error))` (`enqueue({ severity: 'error', message: ... })`). Do **not** close editor here — editor draft lives in `CommentThread` local state (see §7.3).
- `onSettled` → do **not** unconditional `invalidateQueries` on every keystroke-save if unnecessary, but P0 `useAddComment` already invalidates on settled; do `void queryClient.invalidateQueries({ queryKey: commentsQueryKey(taskId) })` on settled EXCEPT when open editor draft must be kept? Careful: if `onSettled` invalidates and refetches while `onError` already reverted to `previous`, a refetch returns the OLD body from server (which is also `previous` — consistent!) — editor keeps its local `draft` string state (component `draft` is separate from comment cache `body`), so typed text is never lost. Safe. Also if error is `404 NOT_FOUND` (comment deleted by someone else while editing), `onError` additionally invalidates `commentsQueryKey(taskId)` and caller closes edit mode (detect `isApiError(error) && error.status === 404`).

`useDeleteComment(taskId: string)`:
- `useMutation<CommentDeleteResponse, unknown, { commentId: string }, { previous: CommentsData | undefined }>` with `mutationKey: BOARD_MUTATION_KEY`.
- Optional optimistic placeholder update in `onMutate` (set `body: ''`, `deletedAt: new Date().toISOString()` locally after `cancelQueries` + snapshot) → immediate UI feedback; `onError` rolls back `previous` + toast; `onSuccess` replaces comment with server redacted `comment` AND calls `patchTaskCommentCount(queryClient, taskId, response.commentCount)` (authoritative count on `['task', taskId]` and all `['board']` caches); `onSettled` invalidates `commentsQueryKey(taskId)` (not `['board']` — count already patched, avoiding extra board fetch; optionally also invalidate `['task', taskId]` if count patch absent, not needed). If `onError` occurs, also invalidate `taskQueryKey(taskId)` to ensure any optimistic count rollback stays exact (or snapshot/patch count optimistically and restore in `onError` — since server `commentCount` only comes in `onSuccess`, **do not optimistically decrement `commentCount` in cache on delete**: apply count patch ONLY in `onSuccess` from server response. Then there is never a board/drawer count rollback needed and badge converges in one round trip with zero flicker!). That's simpler and cleaner — specify that explicitly.

### 7.3 `CommentThread.tsx` UI

Props: keep `{ taskId: string; canComment: boolean }` unchanged (TaskDrawer call site unchanged). Inside use `useAuth().user`, `usePermissions()` (`role`), `useEditComment(taskId)`, `useDeleteComment(taskId)`.

Local state:
- `editingId: string | null`, `draft: string`, `editError: string | null` (inline validation message string or null), `menuAnchor: { el: HTMLElement; commentId: string } | null` (or `Menu` anchor per item with `openMenuId` + anchor element), `deletingComment: CommentDto | null` (target for `ConfirmDialog`), `triggerRefs` via anchor element restore on close (`onClose` of inline editor restores focus to the comment's overflow `IconButton` via a ref map `useRef<Map<string, HTMLButtonElement | null>>(new Map())`).

Per non-deleted comment item:
- Header row: existing author `<span>` + relative time wrapped in `<time dateTime={comment.createdAt} title={formatInstantInTimezone(comment.createdAt, user?.timezone)}>` + when `comment.editedAt` non-null `<span data-testid="comment-edited">{t('component.comments.edited')}</span>` (`"(edited)"`).
- Overflow `IconButton` (`aria-label={t('component.comments.actionsLabel')}` = `"Comment actions"`, `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`) rendered only when `!comment.id.startsWith('temp-')` AND (`canEditThis || canDeleteThis`) where:
  - `isAuthor = comment.author.id === currentUser?.id`
  - `canEditThis = canComment && isAuthor` (`canComment` is `false` for Viewer via `CAPABILITIES['comment:create'] = 'MEMBER'`)
  - `canDeleteThis = canComment && (isAuthor || permissions.isAdmin)` (note `permissions.isAdmin` from `buildPermissions` is `hasRole(role, 'ADMIN')` → true for both `ADMIN` and `OWNER` — mention in code comment so nobody mistakes it for `role === 'ADMIN'`).
- MUI `<Menu>` → `<MenuItem>` Edit (`t('common.edit')`) and/or Delete (`t('common.delete')`). Only mount menu items the user is permitted to see. Clicking menu item focuses/triggers edit or opens `ConfirmDialog`.
- Inline editor (when `editingId === comment.id`): multiline `<TextField value={draft} onChange=... error={Boolean(inlineError)} helperText={inlineError} inputProps={{ 'aria-label': t('component.comments.editLabel'), 'data-testid': \`comment-edit-input-\${comment.id}\` }} />` + Save `<Button data-testid={...}>` + Cancel `<Button>`.
  - Validate `commentBodySchema.safeParse(draft)` from `@ttb/shared` — on failure set inline `editError` to `t('component.comments.validationError')` (or localized message via key) and block Save (`disabled={!valid || editMutation.isPending}` — compute `valid = draft.trim().length > 0 && draft.trim().length <= COMMENT_MAX` for button disable + `safeParse` for message). Note P0 `CommentComposer` uses `maxLength` attr and counter; here AC2 says `>5,000` shows inline error — don't hard-cap paste via `maxLength` on edit field (or keep `maxLength` off so user sees inline error on paste of >5000 chars — AC2 explicitly wants inline error on >5000; omit `maxLength` or set none, show counter).
  - Save handler: `const body = draft.trim();` call `try { await editMutation.mutateAsync({ commentId: comment.id, body }); closeEditorAndRestoreFocus(); } catch (err) { if (isApiError(err) && err.status === 404) { setEditingId(null); restoreFocus(); /* thread refetch via onSettled */ } else { setEditError(t('component.comments.saveError')) } }` — on generic failure cache is reverted by hook `onError` while `editingId` and local `draft` state remain intact → user loses **no typed text** (AC3).
  - `Esc` on `<TextField onKeyDown>`: `if (e.key === 'Escape') { e.stopPropagation(); closeEditorAndRestoreFocus(); }` — `stopPropagation()` prevents Esc from bubbling to MUI `Drawer` and closing the entire task drawer (critical UX/a11y detail!). Cancel button calls same handler.

Deleted row rendering (`comment.deletedAt !== null`):
- `<li data-testid="comment-deleted" className="flex gap-2">` with muted italic `<p className="m-0 text-sm italic text-ink-subtle">{t('component.comments.deletedPlaceholder')}</p>` (`"Comment deleted"`) — NO `body`, NO menu button, NO Edit/Delete buttons, NO author body text. May include small `<time>` for context, or minimal row; keep contrast of `text-ink-subtle` (already contrast-verified in P0).

Delete `ConfirmDialog`:
- Reuse `@/components/common/ConfirmDialog` with `open={Boolean(deletingComment)}`, `title={t('component.comments.deleteTitle')}` (`"Delete this comment?"`), `description={t('component.comments.deleteBody')}` (`"A 'Comment deleted' placeholder will remain."`), `confirmLabel={t('common.delete')}`, `destructive`, `pending={deleteMutation.isPending}`, `onClose={() => setDeletingComment(null)}`, `onConfirm` calling `deleteMutation.mutate({ commentId: deletingComment.id }, { onSuccess: () => setDeletingComment(null) })`. MUI Dialog restores focus to the menu trigger automatically; if trigger disappeared (still present as placeholder without menu), focus falls back safely — acceptable, verify no focus lost to `<body>` by focusing list container if needed.

---

## 8. FR-32 Board Polling & Optimistic Merge (Critical Section)

### 8.1 Shared mutation keys (`useTaskMutations.ts`, `useComments.ts`, `useLabels.ts`)

In `apps/web/src/api/queryClient.ts`:
```ts
export const BOARD_MUTATION_KEY = ['board-mutation'] as const;
```
Add `mutationKey: BOARD_MUTATION_KEY` to:
- All 4 `useMutation` calls in `useTaskMutations` (`moveTask`, `createTask`, `patchField`, `deleteTask`).
- `useAddComment`, `useEditComment`, `useDeleteComment` (FR-33/16 comment-count writes).
- The 3 `useMutation` calls in `useLabelMutations` (`createLabel`, `updateLabel`, `deleteLabel` — label renames/deletions affect card label chips after invalidation).

### 8.2 Aligning all four task `onMutate` handlers with NFR-02 + AC5

Keep `moveTask.onMutate` semantics from commit `155c42d` exactly as the template, and apply the same order to `createTask`, `patchField`, `deleteTask` so **every** board-affecting task mutation snapshots and patches synchronously before its first `await`:

```ts
onMutate: async (variables) => {
  // 1. Synchronous rollback snapshot (before any await).
  const previous = variables.snapshot ?? snapshotBoards();
  // 2. Synchronous optimistic cache patch (same tick as input — NFR-02 < 100 ms).
  if (!variables.snapshot) {
    for (const [key, board] of queryClient.getQueriesData<BoardDto>({ queryKey: boardPrefix })) {
      if (!board) continue;
      const index = resolveTargetIndex(board, variables);
      queryClient.setQueryData(key, applyMove(board, { taskId: variables.taskId, status: variables.status, index }));
    }
  }
  // 3. Cancel in-flight queries (incl. any in-flight poll) BEFORE the network mutation fires.
  await queryClient.cancelQueries({ queryKey: boardPrefix });
  return { previous };
}
```
Apply equivalent snapshot→patch→`await cancelQueries` order to `createTask` (snapshot → insert temp → `await cancelQueries({ queryKey: boardPrefix })`), `patchField` (snapshot both board & task → patch task cache & boards → `await Promise.all([cancelQueries({ queryKey: boardPrefix }), cancelQueries({ queryKey: ['task', variables.taskId] })])`), and `deleteTask` (snapshot → remove → `await cancelQueries`).

Why AC5's "stale poll cannot overwrite an optimistic move" still holds 100%:
1. Snapshot is identical whether taken 0 µs before or after `cancelQueries` begins, because no JS executes between the synchronous `snapshotBoards()` and the synchronous `cancelQueries(...)` call except our own `setQueryData`.
2. `cancelQueries` (TanStack Query v5 default `cancelRefetch: true`) marks the in-flight query's fetch as cancelled and **aborts its `AbortSignal`** — `getBoard` must pass this `signal` down to `fetch` (`getBoard(projectId, filters, options?: { signal?: AbortSignal })` → `apiFetch('/projects/.../board', { query: filterQuery(filters), signal: options?.signal })`) so an aborted fetch cannot resolve into cache. TanStack also guards `setData` against dispatching a cancelled fetch's result.
3. `queryFn` post-await guard re-checks `isMutating` before merging (§8.4), adding a second layer.

`useTaskMutations.test.ts` must gain an explicit regression test asserting that calling `moveTask.onMutate(vars)` (and create/patch/delete equivalents) mutates the cache **synchronously before the returned promise resolves** (`expect(cacheAfterCallWithoutAwait).toEqual(...)`), guarding NFR-02 against future regressions.

### 8.3 Drag ref plumbing (no React re-render)

- `BoardScreen.tsx`:
  - `const dragActiveRef = useRef<string | null>(null);`
  - Pass `dragActiveRef` as 3rd options argument to `useBoard(projectId, filtersApi.filters, { dragActiveRef })` and as prop `dragActiveRef={dragActiveRef}` to `<BoardView ... />`.
- `BoardView.tsx`:
  - Add optional prop `dragActiveRef?: MutableRefObject<string | null>`; pass through to `useBoardDnd({ projectId, filters, board, canMove, dragActiveRef })`.
- `useBoardDnd.ts`:
  - Add `dragActiveRef?: MutableRefObject<string | null>` to `UseBoardDndOptions`; `const internalRef = useRef<string | null>(null); const activeRef = dragActiveRef ?? internalRef;`
  - In `onDragStart` (only when `canMove` true): `activeRef.current = String(event.active.id);` alongside `setActiveTaskId(...)`.
  - In `onDragEnd` and `onDragCancel`: `activeRef.current = null;` alongside `setActiveTaskId(null)` (do this **before** early returns in `onDragEnd`, right where `setActiveTaskId(null)` is called today).
  - Note `onDragEnd` triggers `moveTaskMutate` right after clearing drag ref — `isMutating` becomes > 0 synchronously inside `mutate` before `onMutate` returns, so coverage hand-offs seamlessly from drag ref → `isMutating` with **zero polling gap window**.

### 8.4 `useBoard.ts` changes

Options signature: `useBoard(projectId: string, filters: BoardFilters, options: { dragActiveRef?: MutableRefObject<string | null> } = {}): UseBoardResult` (backwards-compatible default `{}`).

Skip predicate (exported pure-ish helper for unit tests):
```ts
export function shouldSkipBoardPoll(
  qc: QueryClient,
  dragActiveRef?: MutableRefObject<string | null>,
): boolean {
  if (typeof document !== 'undefined' && document.hidden) return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (dragActiveRef?.current != null) return true;
  if (qc.isMutating({ mutationKey: BOARD_MUTATION_KEY }) > 0) return true;
  return false;
}
```

`useQuery` config in `useBoard`:
```ts
const queryClient = useQueryClient(); // context client — NEVER import singleton for cache reads
const query = useQuery<BoardDto>({
  queryKey, // ['board', projectId, boardFilterKey(filters)] — memoized as today
  queryFn: async ({ signal }) => {
    if (shouldSkipBoardPoll(queryClient, options.dragActiveRef)) {
      const cached = queryClient.getQueryData<BoardDto>(queryKey);
      if (cached) return cached; // skip HTTP entirely; return current cache reference (no re-render of columns)
      // First-ever load must still fetch once below so initial mount never gets stuck empty:
    }
    const fresh = await getBoard(projectId, filters, { signal });
    if (shouldSkipBoardPoll(queryClient, options.dragActiveRef)) {
      return queryClient.getQueryData<BoardDto>(queryKey) ?? fresh; // never clobber in-flight drag/mutation started mid-poll
    }
    return mergePolledBoard(queryClient.getQueryData<BoardDto>(queryKey), fresh);
  },
  enabled: Boolean(projectId),
  placeholderData: keepPreviousData,
  refetchInterval: BOARD_POLL_INTERVAL_MS,     // 15 000 — steady timer; skip handled inside queryFn
  refetchIntervalInBackground: false,          // TanStack pauses interval ticks when tab loses focus
});
```
Important nuance: when `refetchIntervalInBackground: false` and tab is hidden, TanStack does not tick — and even if a tick fires at the exact visibility transition, `shouldSkipBoardPoll` checks `document.hidden` so **0 poll requests are sent while hidden** (PG3 measure). Skipping returns `cached` unchanged, which resolves as a successful no-op query result (does not update `data` reference, does not trigger `isError`, and TanStack still resets its normal interval timer so the **next** scheduled tick runs normally ~15 s later — AC5 "a tick during such activity is skipped and the next scheduled tick runs normally" satisfied without interval teardown).

Visibility-return & reconnect prompt refresh (in `useBoard` `useEffect` with cleanup on unmount):
```ts
useEffect(() => {
  const onVisibility = () => {
    if (!document.hidden && !shouldSkipBoardPoll(queryClient, dragActiveRef)) {
      void query.refetch({ cancelRefetch: false }); // no cancellation burst; dedupes if already fetching
    }
  };
  const onOnline = () => {
    if (!shouldSkipBoardPoll(queryClient, dragActiveRef)) {
      void query.refetch({ cancelRefetch: false });
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', onOnline);
  };
}, [queryClient, queryKey, query.refetch, dragActiveRef]); // keep stable callback refs
```
Note: keep `query.refetch` destructured or depend on stable `queryClient` + `queryKey` (`query.refetch` is referentially stable in TanStack v5, but depending on `queryClient` and `queryKey` avoids re-subscribing listeners on every render). Returning to tab triggers refresh within milliseconds (< 1 s AC2), at most **1** request (`cancelRefetch: false` prevents overlapping cancellation/restart loops), and the 15 s interval continues. Global `refetchOnWindowFocus` remains `false` so nothing double-fetches on window focus. Also keep board-only scope: nothing here touches `['task', id, 'comments']`, `['activity']`, `['workspace', id, 'members']`, or project lists.

Error exposure for AC7 (`useBoard` return):
- `boardData = query.data` (with `placeholderData: keepPreviousData` present data remains defined during background refetches).
- `const isAccessError = query.isError && isApiError(query.error) && (query.error.status === 403 || query.error.status === 404);`
  - `401` never reaches here as a silent state because `apiFetch` invokes `unauthorizedHandler` → session cleared & redirect to `/signin?next=...` (P0 behavior preserved).
- Return `isError: (query.isError && !boardData) || isAccessError` instead of raw `query.isError`. Then `BoardView` never renders even its compact `<ErrorPanel>` on transient network/5xx poll failures (silent; last-good board + scroll position stay put; TanStack `retry` default retries once then next tick continues). `isLoading` stays `query.isLoading` (initial load only — background refetches have `isLoading === false`, so `BoardSkeleton` never flashes).

### 8.5 Pure merge function `mergePolledBoard` (exported from `useBoard.ts`)

Exact specification (write unit tests for every rule):

```ts
function compareRankThenId(a: TaskDto, b: TaskDto): number {
  // Base-62 ranks are ASCII; JS '<' matches Postgres COLLATE "C" byte order (never localeCompare).
  return a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function mergePolledBoard(current: BoardDto | undefined, fresh: BoardDto): BoardDto;
```
Steps:
1. If `!current` → return `fresh`.
2. Build `freshOwnerByTaskId: Map<string, TaskStatus>` across **all** `fresh.columns` tasks (for global cross-column dedupe).
3. For each `col` of `current.columns` (find matching `freshCol` by `col.status`; if missing, return `col` unchanged):
   - `freshTasks` = `freshCol.tasks` (authoritative page 1, already `(status, rank)` ordered from server).
   - `freshIds` = `Set(freshTasks.map(t => t.id))`.
   - `maxFreshRank` = maximum `t.rank` in `freshTasks` using `>` string comparison (or `null` if empty). Because `tasks_rank_uq` enforces unique ranks per `(project_id, status)` among live rows and page size is 50, any live matching task with `rank <= maxFreshRank` is guaranteed to be in `freshTasks`.
   - Build `extras`: **only** if `freshCol.nextCursor !== null` (server actually has more than page 1), include cached `t` of `col.tasks` where:
     - `!freshIds.has(t.id)` (fresh page-1 copy wins over cached copy), AND
     - `!freshOwnerByTaskId.has(t.id)` (task did not move into another column's fresh page 1 — no duplicate across columns), AND
     - `maxFreshRank === null || t.rank > maxFreshRank` (only cards beyond page-1 rank horizon are treated as loaded-more cards; cached cards missing from page 1 inside the horizon were deleted or moved out and are dropped).
     When `freshCol.nextCursor === null` the server has no page 2+ at all → `extras = []` (merged tasks become exactly `freshTasks`, eliminating ghost cards).
   - Build merged task list: start with `freshTasks` mapped to `reuseCachedTaskIfEqual(cached, freshTask)` — if a cached task with the same `id` exists in `col.tasks` and passes `sameTask(a, b)` (shallow equality on all `TaskDto` scalar fields + element-wise comparison of `assignees` `{id, displayName, avatarColor}` and `labels` `{id, name, color}`), reuse the **cached object reference**; otherwise use `freshTask`. Append `extras` (deduped by `id` against already-inserted ids). Sort with `compareRankThenId`.
   - Column `count` = `freshCol.count` (authoritative total count from server — never `tasks.length`, which can differ when loaded-more pages exist or items were moved/deleted remotely).
   - Column `nextCursor` = `freshCol.nextCursor === null ? null : (col.nextCursor ?? freshCol.nextCursor)`. Preserving `col.nextCursor` keeps the cursor after the furthest already-loaded page (so "Load more" doesn't rewind the user to page 2 just because page 1 was polled); `appendColumnPage`'s id-dedupe protects overlap in the rare case where ranks shifted. If server has no more pages (`freshCol.nextCursor === null`) cursor becomes `null`.
   - Column reference stability: if `nextCursor === col.nextCursor && count === col.count && tasks.length === col.tasks.length && tasks.every((t, i) => t === col.tasks[i])` return `col` unchanged; else return `{ ...col, tasks, count, nextCursor }`.
4. If every column is referentially identical to `current.columns` and `projectName === current.projectName` and `projectId === current.projectId`, return `current` itself; otherwise return `{ ...fresh, columns }` (using `columns` in `current.columns` order).

Guarantees this delivers:
- Loaded-more extra pages survive polls (AC4); dedupe by id both within and across columns; ordered by `(status, rank)` (each column grouped by its own status, sorted by rank).
- No-op polls produce the **exact same `board` object reference** → `BoardView`, `BoardColumn`, and memoized `TaskCard` do not re-render from new object identities (AC3 zero flicker; NFR-02 memoization from `155c42d` preserved).
- Poll uses active `boardQueryKey(projectId, filters)` so URL filter params are respected and results never write under another filter key (AC6, edge case 1).
- Works together with `loadMoreColumn` (which writes via `appendColumnPage` directly to cache — `queryFn` is not involved in `loadMoreColumn`, so merging only on fetch never conflicts with load-more pagination).

---

## 9. FR-34 Profile Settings Design (Minimal Delta)

### 9.1 `useProfile.ts` (`useUpdateProfile`)

Current `onSuccess` only awaits `refresh()` and invalidates `['me']` — cached boards/drawers keep stale display names & avatar colors on other users' views of cards. Replace with:
```ts
onSuccess: async (response) => {
  const updatedUser = response.user;
  // 1. Synchronous seed of session cache so TopBar/Avatar/DueDateChip update in < 1 ms and stay
  //    updated even if a follow-up GET /auth/me fails (PRD edge case).
  queryClient.setQueryData<SessionPayload | null>(ME_QUERY_KEY, (old) =>
    old ? { ...old, user: updatedUser } : old,
  );
  // 2. Propagate to cached queries carrying UserSummary snapshots / timezone-sensitive UI.
  void queryClient.invalidateQueries({ queryKey: ['board'] });
  void queryClient.invalidateQueries({ queryKey: ['task'] }); // also matches ['task', taskId, 'comments']
  void queryClient.invalidateQueries({ queryKey: ['search'] });
  void queryClient.invalidateQueries({
    predicate: (q) =>
      q.queryKey[0] === 'workspace' && q.queryKey[2] === 'members', // ['workspace', wsId, 'members']
  });
  // 3. Non-blocking session refresh from server for memberships/other fields; never let a
  //    refresh failure mask a successful save.
  try {
    await refresh();
  } catch {
    /* session cache already seeded from PATCH response */
  }
  void queryClient.invalidateQueries({ queryKey: ['me'] });
},
```
Note: `invalidateQueries({ queryKey: ['task'] })` prefix-matches both `['task', taskId]` (drawer `TaskDto` with `createdBy`/`updatedBy`/`assignees`) and `['task', taskId, 'comments']` (comment authors) — confirmed TanStack v5 partial deep-equal prefix matching. Active board queries refetch (showing new names/colors immediately); inactive board/task queries refetch on next mount. On error (`onError`) keep existing toast (`t(errorMessageKey(error))`) and **do not touch cache or form state**.

### 9.2 `ProfileSettings.tsx` changes

Props: extend with optional `serverError?: unknown` (`{ serverError?: ApiError | unknown }`) — keep existing `user`, `pending`, `saved`, `onSave`, `onSignOut` signatures compatible.

- `useForm<UpdateProfileInput>` — add `watch`, `setError` and `formState: { errors, isDirty }` to destructuring. Keep `zodResolver(updateProfileSchema)`.
- **Live Avatar preview** above Display name (or beside form header): read `const watchedName = watch('displayName'); const watchedColor = watch('avatarColor');` and render:
  ```tsx
  <div className="flex items-center gap-3" data-testid="profile-avatar-preview">
    <Avatar name={watchedName ?? user.displayName} color={watchedColor ?? user.avatarColor} id={user.id} size="lg" />
    <span className="text-sm text-ink-subtle">{t('component.profileSettings.previewLabel')}</span>
  </div>
  ```
  `Avatar` internally uses `initialsOf(name)` and explicit `color` — exact PQ7 behavior with zero extra derivation code.
- **Timezone Autocomplete** replacing `<TextField select>` inside existing `<Controller name="timezone">`:
  - Export pure helpers for unit tests (either from `ProfileSettings.tsx` or inline non-component exports):
    - `getTimezoneOptions(currentTimezone: string): string[]` — base list `typeof Intl.supportedValuesOf === 'function' ? [...Intl.supportedValuesOf('timeZone')] : [...COMMON_TIMEZONES]`; if `currentTimezone` not included, prepend it; also ensure `'UTC'` present. Sort or keep `Intl` order (already alphabetical) with `COMMON_TIMEZONES` fallback order when fallback active.
    - `timezoneOffsetLabel(zone: string): string` (optional disambiguation enhancement per PRD AC2) — try `new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find(p => p.type === 'timeZoneName')?.value ?? ''` in try/catch returning `''`; render option label `offset ? \`${zone} (${offset})\` : zone`. Note: `getOptionLabel` must return just `zone` (or a plain string) while `renderOption` shows `zone + offset` — set `getOptionLabel={(option) => option}` so input text stays clean `America/New_York`.
  - `<Autocomplete<string> options={timezoneOptions} value={field.value ?? 'UTC'} onChange={(_, value) => field.onChange(value ?? 'UTC')} isOptionEqualToValue={(option, value) => option === value} getOptionLabel={(option) => option} renderOption={(props, option) => <li {...props} key={option}>{option}{timezoneOffsetLabel(option) ? ` (${timezoneOffsetLabel(option)})` : ''}</li>} renderInput={(params) => <TextField {...params} label={t('component.profileSettings.timezone')} error={Boolean(errors.timezone)} helperText={errors.timezone?.message ?? t('component.profileSettings.timezoneHint')} />} />`
  - "Use browser timezone" `<Button type="button" variant="text" size="small" onClick={() => field.onChange(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')} data-testid="profile-use-browser-tz">{t('component.profileSettings.useBrowserTimezone')}</Button>` placed directly under the Autocomplete. Only updates form field (marks dirty, enables Save) — never auto-saves.
- **Dirty-only submit (never `{}`)**:
  - Save button `disabled={pending || !isDirty}` (`data-testid="profile-save"` kept).
  - `submit = handleSubmit((values) => { const payload: UpdateProfileInput = {}; if (values.displayName !== undefined && values.displayName !== user.displayName) payload.displayName = values.displayName; if (values.avatarColor && values.avatarColor !== user.avatarColor) payload.avatarColor = values.avatarColor; if (values.timezone && values.timezone !== user.timezone) payload.timezone = values.timezone; if (Object.keys(payload).length > 0) onSave(payload); })`.
  - Note: `zodResolver(updateProfileSchema)` validates full form values `{ displayName, avatarColor, timezone }` — `updateProfileSchema` requires ≥1 key which is satisfied; `displayName` is trimmed by `displayNameSchema` in parsed `values` (Zod `.trim()` transforms output). Whitespace-only display name fails `.min(1)` inline and blocks submit. One nuance: `isDirty` from react-hook-form uses deep equality against `defaultValues` (raw string before trim), so typing trailing space then reverting correctly restores `isDirty === false`.
- **Error preservation + server field errors**:
  - Existing `useEffect` resetting form depends ONLY on `[user.displayName, user.avatarColor, user.timezone]` — on failed save `user` does not change → form values are **never** reset on failure (AC7 preserved).
  - `useEffect` on `[serverError, setError, t]`: if `isApiError(serverError) && serverError.status === 400`, iterate `serverError.issues` and for `issue.path` in `['displayName', 'avatarColor', 'timezone']` call `setError(issue.path as ..., { type: 'server', message: issue.message || t('error.VALIDATION_FAILED') })` (shared Zod schemas already carry English validation messages used directly in P0 `errors.displayName?.message`). Clear stale server errors on next submit via `handleSubmit` (react-hook-form clears on submit by default).
- Display name `TextField` add `error={Boolean(errors.displayName)}` (already present) and `inputProps`/`autoComplete` unchanged.

### 9.3 `ProfileScreen.tsx` changes

- Store `const [saveError, setSaveError] = useState<unknown>(null);` pass `serverError={saveError}` to `ProfileSettings`.
- `handleSave`: clear `setSaveError(null)` and `updateProfile.mutate(values, { onSuccess: () => { setSaved(true); ... timer 3_000 ms ... }, onError: (err) => setSaveError(err) })` (`useUpdateProfile` already toasts on error — screen just records for inline field errors).
- Saved timer duration: change `1500` → `3000` (PRD AC3 "~3 s"), and add `useEffect` cleanup `return () => { if (savedTimer.current !== null) window.clearTimeout(savedTimer.current); }` so unmount doesn't set state later. `role="status"` span (`data-testid="profile-saved"`) already polite (`role="status"` implies `aria-live="polite"`) — keep empty string when `!saved` so nothing is announced spuriously.

### 9.4 Due-date semantics & absolute timestamps (verified, minimal edit)

- `DueDateChip` in `Chips.tsx` and `dates.ts` (`todayInTimezone`, `isOverdue`, `isDueToday`, `formatDateOnly`, `formatDateOnlyShort`) already implement PQ8: `dueDate` `YYYY-MM-DD` string label never shifts; only `todayInTimezone(user.timezone)` classification changes. Because `DueDateChip` reads `user` from `useAuth()` (backed by `ME_QUERY_KEY` which we update synchronously in `useUpdateProfile.onSuccess`), all chips on S9 cards, S10 drawer and search results recompute immediately on save — **0 edits to `Chips.tsx` or `dates.ts`**.
- Add viewer-timezone absolute tooltip to existing comment relative timestamp via `<time title={formatInstantInTimezone(comment.createdAt, user?.timezone)}>` in `CommentThread.tsx` (part of FR-33 `CommentThread` edit — cross-reference so PT-06 includes it once, avoiding double edits).

---

## 10. Complete File List (New vs Modified, Grouped per FR)

### Shared contracts (all FRs)
- M `packages/shared/src/constants/limits.ts` — add `ACTIVITY_PAGE_DEFAULT`, `ACTIVITY_PAGE_MAX`, `BOARD_POLL_INTERVAL_MS`.
- M `packages/shared/src/types/api.ts` — `CommentDto.deletedAt`, `CommentUpdateResponse`, `CommentDeleteResponse`, `ActivityChange`, `ActivityDto`.
- M `packages/shared/src/schemas/comment.ts` — `updateCommentSchema`, `UpdateCommentInput`.
- N `packages/shared/src/schemas/activity.ts` — `activityListQuerySchema`, `ActivityListQuery`.
- M `packages/shared/src/index.ts` — export `./schemas/activity`.
- N `packages/shared/src/schemas/activity.test.ts` — unit tests for activity & comment update schemas.

### FR-26 Activity feed
Backend:
- M `apps/api/src/services/activityService.ts` — `listForTask`, `listForProject`, `toSafeChanges` helpers (record untouched).
- N `apps/api/src/routes/activity.routes.ts` — two GET routes.
- M `apps/api/src/routes/index.ts` — register `activityRoutes`.
Frontend:
- N `apps/web/src/api/activity.api.ts` — `listTaskActivity`, `listProjectActivity`.
- N `apps/web/src/hooks/useActivity.ts` — `useActivity`, `activityQueryKey`.
- N `apps/web/src/lib/datetime.ts` — `formatInstantInTimezone` (shared by ActivityItem & CommentThread tooltips).
- N `apps/web/src/lib/activitySentence.ts` — `formatActivitySentence`, `UUID_RE`.
- N `apps/web/src/components/activity/ActivityItem.tsx` — row/entry renderer.
- N `apps/web/src/components/activity/ActivityFeed.tsx` — section list, states, Load more.
- M `apps/web/src/components/task/TaskDrawer.tsx` — Activity section below `CommentThread` with `<Divider />` and bounded-height list wrapper (put `max-h-72 overflow-y-auto` on wrapper via a prop or inline in `ActivityFeed` when `scope === 'task'` — put bounding class inside `ActivityFeed` keyed off `scope === 'task' ? 'max-h-72 overflow-y-auto' : ''` so TaskDrawer diff is just `<Divider />` + `<ActivityFeed scope="task" id={task.id} />`).
- M `apps/web/src/screens/BoardScreen.tsx` — Activity header button + right Drawer + `handleOpenActivityTask` (also receives FR-32 `dragActiveRef` wiring from PT-11 — non-overlapping lines, run sequentially).

### FR-33 Comment edit & delete
Backend:
- M `apps/api/src/services/commentService.ts` — `toCommentDto` redaction/`deletedAt`, `list` includes soft-deleted, `update`, `remove` txs.
- M `apps/api/src/routes/comments.routes.ts` — nested `PATCH`/`DELETE` with `withTask('MEMBER')`.
Frontend:
- M `apps/web/src/api/comments.api.ts` — `updateComment`, `deleteComment`.
- M `apps/web/src/hooks/useComments.ts` — `deletedAt: null` on optimistic add, `mutationKey` on create/edit/delete, pure page mappers, `useEditComment`, `useDeleteComment`.
- M `apps/web/src/components/task/CommentThread.tsx` — author/overflow menu, inline edit + Esc/Cancel focus restore, `ConfirmDialog`, placeholder row, `(edited)`, `<time title>` tooltip (also serves FR-34 AC5).

### FR-32 Board auto-refresh (client-only)
- M `apps/web/src/api/queryClient.ts` — export `BOARD_MUTATION_KEY`.
- M `apps/web/src/api/tasks.api.ts` — `getBoard(projectId, filters, options?: { signal?: AbortSignal })`.
- M `apps/web/src/hooks/useTaskMutations.ts` — `mutationKey` on 4 mutations; sync snapshot+patch before `await cancelQueries` in create/patch/delete (moveTask already sync — keep).
- M `apps/web/src/hooks/useLabels.ts` — `mutationKey: BOARD_MUTATION_KEY` on label create/update/delete mutations.
- M `apps/web/src/hooks/useBoard.ts` — `mergePolledBoard`, `shouldSkipBoardPoll`, `queryFn` wrapper, `refetchInterval` / `refetchIntervalInBackground: false`, visibility & online listeners, access-only `isError`.
- M `apps/web/src/components/board/useBoardDnd.ts` — optional `dragActiveRef` option synced in start/end/cancel.
- M `apps/web/src/components/board/BoardView.tsx` — forward optional `dragActiveRef` prop to `useBoardDnd`.
- M `apps/web/src/screens/BoardScreen.tsx` — create `dragActiveRef` and pass to `useBoard` and `BoardView` (shared file with FR-26 — see above).

### FR-34 Profile settings
- M `apps/web/src/hooks/useProfile.ts` — seed `ME_QUERY_KEY` with `response.user`, invalidate board/task/comments/search/members, safe non-fatal `refresh()`.
- M `apps/web/src/components/settings/ProfileSettings.tsx` — live `Avatar` preview, timezone `Autocomplete` + helpers + browser-tz button, `isDirty` + partial payload submit, `serverError` inline issues.
- M `apps/web/src/screens/ProfileScreen.tsx` — pass `serverError`, 3 s Saved timer + unmount cleanup.

### Cross-cutting i18n & tests
- M `apps/web/src/i18n/en.json` — add `component.activity.*`, extend `component.comments.*` and `component.profileSettings.*` (no hard-coded copy; all interpolated strings from `en.json`).
- Tests (new/modified):
  - N `apps/api/tests/activity.int.test.ts`
  - M `apps/api/tests/comments.int.test.ts`
  - M `apps/api/tests/permissions.matrix.int.test.ts`
  - M `apps/web/src/test/fixtures.ts` — `commentsFixture` add `deletedAt: null` (plus optional activity fixture export if convenient, or local fixture in test).
  - M `apps/web/src/test/msw/handlers.ts` — default handlers for comment create (if needed), comment PATCH/DELETE, activity task/project GET, and `PATCH /auth/me`.
  - N `apps/web/src/test/CommentThread.test.tsx`
  - N `apps/web/src/test/ActivityFeed.test.tsx`
  - N `apps/web/src/test/activitySentence.test.ts`
  - N `apps/web/src/test/useBoardPolling.test.tsx`
  - M `apps/web/src/test/useTaskMutations.test.ts` — sync-patch-before-await regression assertions.
  - N `apps/web/src/test/ProfileSettings.test.tsx`
  - N `e2e/tests/flow4-p1-quickwins.spec.ts`
  - M `e2e/tests/a11y.spec.ts`

---

## 11. Key Sequence Diagrams

### 11.1 FR-33 Comment edit / delete (guard + transactional service + client cache)

```mermaid
sequenceDiagram
  autonumber
  actor U as User (Member/Owner/Admin/Viewer)
  participant RT as CommentThread / hooks
  participant RQ as TanStack Query cache
  participant API as Fastify routes
  participant G as withTask('MEMBER')
  participant CS as commentService
  participant DB as PostgreSQL (tx)

  U->>RT: Edit Save (draft) or Delete Confirm
  alt Edit (optimistic)
    RT->>RQ: cancelQueries(['task', taskId, 'comments']) + snapshot + optimistic body/editedAt
    RT->>API: PATCH /tasks/:taskId/comments/:commentId {body}
  else Delete
    RT->>API: DELETE /tasks/:taskId/comments/:commentId
  end
  API->>G: preHandler
  alt Non-member / cross-workspace / soft-deleted task
    G-->>RT: 404 { error: { code: NOT_FOUND } }
  else Viewer
    G-->>RT: 403 { error: { code: FORBIDDEN_ROLE } }
  else Role allowed
    G->>CS: update / remove (task, commentId, actorId, membership.role, body?)
    CS->>DB: BEGIN
    CS->>DB: SELECT comment WHERE id AND task_id AND workspace_id
    alt Missing or deleted_at NOT NULL
      CS->>DB: ROLLBACK
      CS-->>RT: 404 NOT_FOUND
    else Non-author edit OR non-author Member delete
      CS->>DB: ROLLBACK
      CS-->>RT: 403 FORBIDDEN_ROLE
    else Permitted
      CS->>DB: UPDATE comments (body, edited_at | deleted_at) WHERE deleted_at IS NULL
      alt DELETE
        CS->>DB: UPDATE tasks SET comment_count = comment_count - 1 (same tx)
      end
      CS->>DB: COMMIT (no activity_logs row written)
      CS-->>RT: 200 { data: { comment (body='' if deleted), commentCount? } }
      alt Edit success
        RT->>RQ: Replace comment in InfiniteData pages with server DTO
      else Delete success
        RT->>RQ: Replace with redacted comment + patch commentCount on ['task',taskId] and ['board']
      end
    end
  end
  opt Edit failed (non-404)
    RQ->>RQ: onError rolls back previous cache body
    RT->>RT: Keep editor open with local draft state + error toast
  end
```

### 11.2 FR-32 Poll tick, skip, merge vs concurrent optimistic move

```mermaid
sequenceDiagram
  autonumber
  participant Timer as TanStack refetchInterval (15s)
  participant QB as useBoard queryFn
  participant QC as QueryClient cache
  participant API as GET /board (with AbortSignal)
  participant User as User drag/drop (useTaskMutations)

  Timer->>QB: tick (refetchIntervalInBackground=false)
  QB->>QB: shouldSkipBoardPoll (document.hidden, offline, dragRef, isMutating BOARD_MUTATION_KEY)
  alt Hidden / offline / dragging / mutating
    QB->>QC: return current cached BoardDto reference (0 HTTP requests)
    Timer->>Timer: next tick stays scheduled normally (15s later)
  else Idle, visible, online
    QB->>API: getBoard(projectId, filters, { signal })
    Note over User,QC: Teammate changes committed on server
    opt User starts drag / mutation mid-flight
      User->>QC: SYNCHRONOUS snapshot + optimistic setQueryData (same tick, NFR-02)
      User->>API: await cancelQueries(['board', projectId]) → aborts in-flight poll signal
      User->>API: mutation POST move (after onMutate resolves)
    end
    API-->>QB: fresh BoardDto (or AbortError if cancelled — discarded by TanStack)
    QB->>QB: re-check shouldSkipBoardPoll (if now busy → return latest cache unchanged)
    QB->>QC: mergePolledBoard(latestCache, fresh): page-1 fresh + valid extras, dedupe, rank sort, fresh count/cursor
    QC->>QC: unchanged columns/cards keep identical object references → React.memo skips re-render
  end
```

### 11.3 FR-26 Project activity load → sentence → open live task

```mermaid
sequenceDiagram
  autonumber
  actor V as Viewer/Member
  participant BS as BoardScreen
  participant AF as ActivityFeed (scope=project)
  participant H as useActivity (useInfiniteQuery)
  participant API as Fastify activity routes
  participant AS as activityService.queryActivityPage
  participant DB as PostgreSQL

  V->>BS: Click "Activity" header button
  BS->>AF: Render project Drawer (open=true)
  AF->>H: useActivity('project', projectId)
  H->>API: GET /projects/:projectId/activity?limit=30
  API->>API: withProject('VIEWER') guard (non-member → 404; Viewer OK)
  API->>AS: listForProject(prisma, projectId, {limit:30})
  AS->>DB: activity_logs WHERE project_id=$1 ORDER BY created_at DESC, id DESC LIMIT 31
  AS->>DB: users.findMany(actorIds) & tasks.findMany(taskIds) (batched, ≤2 queries)
  AS-->>API: ActivityDto[] (taskId non-null only if live; no emails; changes sanitized)
  API-->>H: 200 { data, page: { nextCursor, limit } }
  H-->>AF: items
  AF->>AF: useMembers + useWorkspaceLabels maps → formatActivitySentence per item
  alt V clicks live task row button (entry.taskId non-null)
    V->>BS: onOpenTask(entry.taskId)
    BS->>BS: setActivityOpen(false) then setSearchParams(?task=taskId)
    BS->>BS: S10 TaskDrawer opens via URL param (focus restored cleanly)
  end
```

---

## 12. Testing Strategy

| Layer | New / updated suites | Key assertions |
|---|---|---|
| Shared unit (`vitest` node) | `packages/shared/src/schemas/activity.test.ts` | `limit` default 30, max 50 (51 → fail, 0 → fail), empty string coerced to undefined/default, cursor length; `updateCommentSchema` trims, rejects whitespace-only and 5 001 chars, accepts 5 000 and preserves inner `\n`. |
| API integration (`vitest.int`, real Postgres `ttb_test`, `fastify.inject`) | `apps/api/tests/activity.int.test.ts` (new), `comments.int.test.ts`, `permissions.matrix.int.test.ts` | **FR-33:** author edit sets `editedAt` & trimmed body; Owner/Admin edit others' → 403; Member edit others' → 403; Viewer edit/delete (incl. own) → 403 `FORBIDDEN_ROLE`; non-author Member delete → 403; Owner/Admin delete any → 200; cross-workspace & other-workspace taskId → 404; wrong taskId parent for valid commentId → 404; double delete / edit-after-delete → 404 `NOT_FOUND`; `list()` returns deleted row with `body === ''`, `deletedAt` ISO, original position & stable cursors across 50+1 seeded comments; `tasks.comment_count` decremented once under `Promise.all` of 5 concurrent DELETEs (`commentCount` ends exact and `≥ 0`); deleted body string never appears anywhere in serialized HTTP JSON; FR-33 creates zero new `activity_logs` rows; archived-project parity matches POST comment behavior. Add the new routes to `permissions.matrix.int.test.ts` using its verified mechanics: `it.each(CASES)` calls `buildFixture()` fresh for each role, so extend `Fixture` with `memberCommentId` (a comment authored by `member` on `fixture.taskId`) in `buildFixture()`, then add CASES: `GET` activity task/project (`allowed: ALL`); `PATCH` comment edit on `memberCommentId` (`allowed: ['MEMBER']` — Owner/Admin non-author → 403, Viewer → 403); `DELETE` comment on `memberCommentId` (`allowed: ['OWNER','ADMIN','MEMBER']` — Viewer → 403, Owner/Admin moderate any → 200). The matrix runner also asserts cross-workspace stranger → 404 automatically. Additional non-author Member-vs-Member delete/edit and already-deleted 404 cases live in `comments.int.test.ts`. **FR-26:** task feed newest-first with equal-`createdAt` tie broken by `id DESC`, default limit 30 & max 50, cursor walk without duplicates/gaps; project feed excludes `project_id IS NULL` (seed a `member.added` event) and includes project/task/comment events; `taskKey` present (`GEN-12`) on task & `comment.created` events; soft-deleted task → `taskId: null`, `taskKey` still `"GEN-…"`; hard-deleted task (`DELETE FROM tasks`) → `activity.task_id` null → `taskId: null`, sentence fallback data intact; `actor_id` null → `actor: null` and no `email` key anywhere in `actor`; all 4 roles 200, non-member 404, Viewer 200. Query-count check via Prisma `$on('query')` counter (if configured like `board.int.test.ts` — otherwise count service mocks) asserting ≤ 3 queries per page (guard `withProject`/`withTask` queries measured separately at service level). |
| Pure client unit (`vitest`) | `apps/web/src/test/activitySentence.test.ts`, `useBoardPolling.test.tsx` (`mergePolledBoard` describe block) | All 18 `ACTIVITY_VERBS` produce non-empty grammatical strings with `en.json` loaded and **zero** substring matching `UUID_RE` even when `changes` contains raw UUIDs, unknown label IDs, invite emails or malformed `from/to` objects. `task.moved` rank-only → `reordered` (no rank text); multi-field cap → 3 clauses + pluralized `+N more` (`_one`/`_other`); unknown verb → safe `summary` fallback or generic; `actor: null` → `"Former member"`; soft-deleted task → key text, non-clickable. **Merge:** preserves extras, drops stale extras when `nextCursor === null`, global cross-column dedupe (moved card not in both), C-order rank sort (`'Z' < 'a'`), `count` from fresh not array length, `nextCursor` rules, **referential equality** (`expect(mergePolledBoard(b, b)).toBe(b)`) on no-op poll. |
| Web hook/component (`vitest` + jsdom + MSW + Testing Library) | `CommentThread.test.tsx`, `ActivityFeed.test.tsx`, `useBoardPolling.test.tsx` (timer tests), `useTaskMutations.test.ts`, `ProfileSettings.test.tsx` | **Comment:** Viewer sees no menu; Member sees menu on own comment only; Owner sees Delete (not Edit) on others'; `(edited)` renders when `editedAt`; Esc in editor closes editor but leaves task drawer open & restores focus to menu button; 500 on PATCH reverts body but keeps typed draft in input + toast; 404 on PATCH shows deleted notice & exits editor; ConfirmDialog delete updates placeholder & board card `commentCount`. **ActivityFeed:** loading skeleton not empty state; empty `"No activity yet"`; initial 500 → ErrorPanel with working Retry; Load more 500 → toast & existing items retained; project row click calls `onOpenTask` only for live `taskId`. **Polling (fake timers `vi.useFakeTimers`):** `refetchInterval` 15 000; `document.hidden = true` → 0 MSW board requests over 60 s; visible return triggers prompt refetch (1 request, no burst); `dragActiveRef.current` set → skipped; pending mutation with `mutationKey: BOARD_MUTATION_KEY` → skipped; 5xx poll failure → no ErrorPanel & no toast, board stays. **NFR-02 sync patch:** invoking `onMutate` without awaiting immediately reflects optimistic move in `queryClient.getQueryData` before `cancelQueries` promise settles. **Profile:** preview initials/color update live before Save; Save disabled pristine & pending; browser-tz button updates field without calling PATCH; valid Autocomplete zone (`Pacific/Kiritimati`) saves; 400 field issues render inline; 500 keeps unsaved form values; save updates TopBar avatar & `DueDateChip` overdue color immediately via `ME_QUERY_KEY` seed; all 8 `PALETTE` swatches keep `aria-pressed`. |
| E2E (`Playwright` chromium) + axe | `e2e/tests/flow4-p1-quickwins.spec.ts` (new), `e2e/tests/a11y.spec.ts` (extend) | Flow A (FR-33 + FR-26): Member posts comment, edits it (sees `(edited)`), soft-deletes → placeholder visible, card badge count drops by 1; open Activity header button → project feed shows `"X created/commented"` sentences and clicking task row opens S10 drawer with Activity section showing entries. Role spot-check: Owner deletes Member's comment via API (`page.request` or UI) succeeds. Flow B (FR-32, real 15 s tick OR accelerated via CDP virtual time — prefer deterministic real 15 s wait once in E2E or use `page.clock` install before load to advance 15 000 ms instantly; verify Playwright version supports `page.clock` — v1.48 does support `page.clock`): session B (second user context) creates a task via `request.post` → session A's board shows card after advancing clock / ≤ 30 s without reload. Flow C (FR-34): `/settings/profile` change display name + timezone to `Pacific/Kiritimati` (UTC+14) → TopBar initials update immediately, overdue chip state updates without reload. Extend `a11y.spec.ts` `expectNoSeriousViolations` to run on: S9 with project Activity drawer open, S10 drawer with comment overflow menu open AND inline edit open, and S14 `/settings/profile` with timezone Autocomplete popup open — axe serious/critical = 0. |

**Verification commands (run from repo root):**
1. `npm run build -w packages/shared` (required after shared edits for API dist imports).
2. `npm run typecheck` (builds shared + typechecks api & web).
3. `npm run lint`.
4. `npm run test` (shared + api unit + web unit/component).
5. `docker compose up -d db` then `npm run test:int` (`DATABASE_URL_TEST` default `postgresql://ttb:ttb@localhost:5432/ttb_test`).
6. Seeded E2E + a11y per `e2e/playwright.config.ts` / `README.md` (`npm run test:e2e`).
7. Manual NFR-02 spot-check on the 200-task seed per `README.md` procedure (confirm optimistic move p95 still `< 100 ms` with polling enabled — use a temporary short interval or normal 15 s ticks during drag script to exercise overlap).

---

## 13. Non-Goals & Guardrails (Unchanged)

- Zero schema migration / backfill; zero new `ACTIVITY_VERBS` (`comment.updated`/`comment.deleted` intentionally NOT logged — PQ5).
- No comment restore/undelete, no threading/replies, no markdown rendering (plain text with `whitespace-pre-wrap`).
- No polling of comment threads, activity feeds, member lists, or project lists; no WebSockets/SSE.
- No avatar image upload or custom initials field (`initialsOf` + `PALETTE` only — PQ7); no email/password change; S13 workspace settings untouched.
- `permissions.matrix` P0 rows untouched except adding new P1 endpoint rows; `CAPABILITIES` and `ROLE_RANK` unchanged.

---

## 14. Ambiguities / Assumptions Made (Explicit)

1. **Bodyless DELETE & CSRF:** verified `client.ts` sends `X-CSRF-Token` on all non-GET and `Content-Type: application/json` only when a body is passed, and P0 DELETE endpoints already succeed bodyless through the same hooks — our DELETE follows that exact P0 path.
2. **`count` semantics on board merge:** `BoardColumnDto.count` is the server's total matching count for the column (`totalCount` in header sums it). We set `count = freshCol.count` (server truth) even when fewer/more cards are currently materialised locally via loaded-more pages. PRD AC4's "consistent" is satisfied because count always equals server's live total for that filter.
3. **Relative timestamps on ActivityItem reuse P0 `relativeTime` from `@ttb/shared`** (same formatter P0 comments already use — keeps UI consistent). NFR-06 requirement is enforced for all sentences, labels, buttons, and error copy. Absolute timestamps/tooltips use `Intl.DateTimeFormat` in the viewer's saved timezone.
4. **`permissions.isAdmin` includes Owner:** `buildPermissions` defines `isAdmin: role ? hasRole(role, 'ADMIN') : false`. Code comments must note this so reviewers don't accidentally gate Owner out of Delete.
