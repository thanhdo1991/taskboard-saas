# Incremental PRD — P1 Quick-Win Batch (FR-26, FR-33, FR-32, FR-34)

| Field | Value |
|---|---|
| Project name | `team_task_board` |
| Document | Incremental PRD (implementation-ready) — supplements `docs/PRD.md` (P0) |
| Author | Xu (Product Manager) |
| Status | Draft for architecture review |
| Baseline | P0 (FR-01..FR-21) 100% shipped and verified (`docs/IMPLEMENTATION_STATUS.md`); all four roles enforced server-side |
| Language / stack | English (US) UI copy in `en.json` (NFR-06); Vite + React + MUI + Tailwind, TanStack Query, Fastify + Prisma |
| Approved order | 1. FR-26 Activity feed → 2. FR-33 Comment edit/delete → 3. FR-32 Board polling → 4. FR-34 Profile settings |

---

## 1. Scope & Goals

### In scope — only these four requirements

| Order | FR | Feature | Summary | Priority |
|---:|---|---|---|---|
| 1 | FR-26 | Activity feed | Human-readable sentences per task (S10 drawer) and per project, newest first | P1 |
| 2 | FR-33 | Comment edit/delete | Author edits/deletes own comment; Owner/Admin delete any; soft delete shows "comment deleted" placeholder | P1 |
| 3 | FR-32 | Board auto-refresh | Poll board ≤ 30 s so teammates' changes appear without reload; no flicker; paused when tab hidden | P1 |
| 4 | FR-34 | Workspace & profile settings | Display name, avatar initials/color, timezone; timezone drives due-date status | P1 |

Everything not listed above stays deferred (see §5). P0 behavior, gates, and permissions must not regress (NFR-02, NFR-03, NFR-05).

### Goals (measurable)

| ID | Goal | Measure |
|---|---|---|
| PG1 | Trusted, readable history | 100% of `activity_logs` rows for a task/project render as a grammatical sentence (0 raw UUIDs, 0 comment bodies shown); newest-first order verified |
| PG2 | Clean discussion hygiene | Author edit/delete and Owner/Admin delete pass 100% of 4-role permission cases; deleted body text is never returned by the API |
| PG3 | Live board without disruption | Teammates' committed changes appear within **≤ 30 s** (default target **15 s**) with **0** skeleton flashes, **0** scroll resets, **0** interrupted drags; **0** poll requests while `document.hidden` |
| PG4 | Personal identity & time accuracy | Profile changes reflect in TopBar and board within 1 s of save; overdue/due-today chips compute in the saved timezone immediately |

### Role rules added by this batch (extends `docs/PRD.md` §3 US-22)

| Capability | Owner | Admin | Member | Viewer | Non-member / cross-workspace |
|---|:--:|:--:|:--:|:--:|:--:|
| View task & project activity feed | ✅ | ✅ | ✅ | ✅ | 404 `NOT_FOUND` |
| Edit a comment | Author only | Author only | Author only | — | 404 |
| Delete a comment | Any | Any | Own only | — | 404 |
| Profile settings (own display name, color, timezone) | ✅ | ✅ | ✅ | ✅ | 401 if unauthenticated |

Enforcement is server-side on every endpoint; UI hides/disables disallowed controls and keeps the P0 "Read-only" banner for Viewers.

---

## 2. Functional Specifications

### 2.1 FR-26 — Activity feed (task drawer & project)

**User stories**
- As a Member, I want a chronological history of changes on a task inside its drawer so I can catch up on what changed and who changed it.
- As a PM, I want a project-level activity feed so I can review recent board activity without opening every card.
- As a Viewer, I want read-only access to both feeds so I can audit progress.

**Acceptance criteria (testable)**
1. Opening a task drawer in S10 shows an **Activity** section listing `activity_logs` rows for that `task_id` ordered by `created_at DESC, id DESC` (newest first), paginated with cursor + "Load more" (page size 30; 50 max).
2. Each entry renders one human-readable English sentence built from `actor` display name, `verb`, and `changes` (e.g. *"Linh moved GEN-12 from In Progress to In Review"*, *"Marco changed priority from Low to High"*), plus an actor avatar, a relative timestamp, and an absolute timestamp tooltip formatted in the viewer's timezone.
3. Sentence text comes from externalized i18n strings in `en.json` (NFR-06), never hard-coded in components. Where `changes` stores IDs (assignee, labels), names are resolved via project/member/label data; unresolved IDs render a generic field phrase (e.g. *"updated labels"*), never a raw UUID.
4. `activity_logs.summary` is currently `NULL` on existing rows (no P0 writer sets it): the feed MUST format sentences read-side from `verb` + `changes` and require **no schema migration and no backfill**. Rows with a non-null `summary` may use it as a fallback string.
5. A project activity view lists entries scoped to that `project_id` (project edits/archive/restore, task create/update/move/delete/restore, comment created) newest first, excluding workspace/member/invite events where `project_id IS NULL`. For task events it includes the task key (e.g. `GEN-12`); clicking a row whose task is not deleted opens that task in the S10 drawer.
6. `comment.created` entries say *"X commented on GEN-12"* and never include comment body text (`changes` already excludes it; NFR-07). Comment edits/deletions from FR-33 do not add new activity verbs in this batch.
7. Entry states: loading shows skeleton rows (not an empty message); empty shows *"No activity yet"*; initial load error shows an inline retry panel; "Load more" failure toasts and keeps already-loaded items. `actor_id IS NULL` renders as *"Former member"*.
8. Both feeds are readable by all four roles including Viewer, and non-members receive 404. Response data exposes only display name/avatar summary of actors, never emails of non-members or deleted payloads beyond what P0 already shows.

**UI / screen changes**
- **S10 Task detail drawer:** add an **Activity** section below the comment thread (divider + heading "Activity" + compact vertical timeline list with bounded height and its own scroll/load-more so long comment threads stay usable).
- **S9 Board view:** add an **"Activity"** button in the board header (next to filters/search) that opens a **project activity drawer/panel** (new shared `ActivityFeed` component reused in S10 and S9 panel; not a new route). No new full page screen.
- New components: `ActivityFeed` (props: scope `task` | `project`, id), `ActivityItem` (sentence + avatar + timestamp). New endpoints required (min role VIEWER): `GET /tasks/:taskId/activity` and `GET /projects/:projectId/activity` (cursor `?cursor=&limit=`).

**Edge cases & P0 dependencies**
- Task soft-deleted (`deleted_at` set): events remain in project feed; task is not clickable to open drawer (shows plain key text).
- Task hard-deleted after 30-day retention: `task_id` becomes `NULL` (`ON DELETE SET NULL`) while `changes.key` / project `activity_project_idx` may still reference it; sentence falls back to *"a deleted task"* (or `changes.title` / key if stored) and is non-clickable.
- Multi-field `task.updated` in one save: summarize all changed fields in one sentence or joined clause (e.g. *"changed assignee to Marco and priority to High"*), capped to avoid overflow with a "+N more fields" suffix.
- P0 dependencies: `activity_logs` written transactionally by `activityService.record()` (`apps/api/src/services/activityService.ts`); existing 18 `ACTIVITY_VERBS` in `packages/shared/src/constants/enums.ts`; `changes` jsonb `{field: {from, to}}`; indexes `activity_task_idx (task_id, created_at)` and `activity_project_idx (project_id, created_at)`; guards `withTask('VIEWER')` and `withProject('VIEWER')` (non-member → 404).

### 2.2 FR-33 — Comment edit & delete

**User stories**
- As a Member who commented, I want to edit or delete my own comment so I can fix typos or remove mistakes.
- As an Owner/Admin, I want to delete any comment so I can moderate spam or inappropriate content.
- As any workspace member, I want deleted comments to leave a clear placeholder so the thread still makes sense.

**Acceptance criteria (testable)**
1. Each non-deleted comment in S10 shows a relative timestamp, plus *"(edited)"* whenever `edited_at IS NOT NULL`. An overflow menu on a comment offers **Edit** only when `author.id === currentUser.id` and role ≠ Viewer, and **Delete** when (author and role ≠ Viewer) or role ∈ {Owner, Admin}.
2. **Edit** opens an inline multiline editor pre-filled with the current body, with Save and Cancel. Body is trimmed, required (1–5,000 chars, `COMMENT_MAX`), plain text (line breaks preserved, no markdown rendering). Empty/whitespace-only or >5,000 chars shows an inline error and blocks Save. Save and Cancel keyboard access (`Esc` cancels, focus returns to the menu trigger).
3. Editing is optimistic: the new body replaces the old immediately with a saving indicator; on success `editedAt` is set and *"(edited)"* appears; on failure the previous body is restored (or editor stays open with the draft and error toast — default: revert display and reopen/keep draft in inline editor so no typed text is lost) and a toast shows the error.
4. **Delete** opens `ConfirmDialog` ("Delete this comment? A 'Comment deleted' placeholder will remain."). Confirming soft-deletes (`deleted_at` set) atomically, never removes the row, and updates the thread without a full page reload.
5. Deleted comments remain in their original chronological position and render a muted italic placeholder **"Comment deleted"** with no body, no edit button, and no delete button. Server responses for deleted comments MUST redact `body` (return `''`, never the stored text) and include `deletedAt` (ISO timestamp or null).
6. Soft-deleting a comment decrements `tasks.comment_count` in the same transaction (so the S9 card comment badge matches visible non-deleted comments). The updated count is returned to the client (or client refetches task/board) and reflected on the S9 card and open drawer. Comment creation behavior (`commentCount` increment) is unchanged.
7. Comment list pagination (`GET /tasks/:taskId/comments`) includes soft-deleted rows in their original order (cursor pagination stays stable); `CommentDto` adds `deletedAt: string | null`. Already-deleted comments cannot be edited or deleted again: API returns 404 `NOT_FOUND`. No user-facing restore of deleted comments.
8. Permissions enforced server-side (via `withTask` + resource-level check): Viewer attempting edit or delete → 403 `FORBIDDEN_ROLE` (even on their own prior comment); Member editing someone else's comment → 403; Member deleting someone else's comment → 403; Owner/Admin deleting anyone's comment → 200/204. Non-member or cross-workspace comment ID → 404 `NOT_FOUND`. Archived-project behavior matches P0 comment creation (same `withTask('MEMBER')` guard chain as `POST /tasks/:taskId/comments`, so edit/delete are allowed exactly where posting a comment is allowed).
9. New endpoints: `PATCH /comments/:commentId` (`{body}`) and `DELETE /comments/:commentId` — or nested `/tasks/:taskId/comments/:commentId` if preferred (Architect's choice). Note for routing: P0 `withTask()` reads `:taskId` from path params, so flat `/comments/:commentId` routes must resolve comment → `taskId` before role/resource checks (or use nested paths to reuse `withTask` directly). Client cache updates keep `['task', taskId, 'comments']`, `['task', taskId]`, and `['board', …]` consistent on success and invalidate them on error. Editing or deleting a comment does not write `comment.created` or new activity rows.

**UI / screen changes**
- **S10 Comment thread (`CommentThread`, `CommentComposer`):** add per-comment overflow `IconButton` ("Comment actions"), inline edit `TextField` + Save/Cancel, `(edited)` caption, placeholder row style, and `ConfirmDialog` for delete. Reuse P0 `Avatar`, `ConfirmDialog`, toast queue. No new screens or routes.

**Edge cases & P0 dependencies**
- Author later demoted to Viewer: sees placeholder thread, composer disabled, and no Edit/Delete controls on own old comments; server also rejects with 403.
- Concurrent edit vs delete: tab A submits edit after tab B deleted → server returns 404; client toasts "Comment was deleted", refreshes thread and removes edit state.
- Two editors on same comment: last write wins; `editedAt` reflects latest save. Author changes display name/color later: thread shows current `author` summary from join.
- Comment list is not auto-polled by FR-32 (board only); open thread refreshes on mount, window refocus, and own mutations. Stale deletions by others appear on next thread fetch/refocus.
- P0 dependencies: `comments.edited_at` and `comments.deleted_at` columns already exist; `tasks.comment_count` maintained in tx; `CommentDto` and `toCommentDto` in `commentService.ts` (currently `list()` filters `deletedAt: null` — must change); `useComments` / `useAddComment` cache key `['task', taskId, 'comments']` (`InfiniteData<Paginated<CommentDto>>`); `withTask('VIEWER')` vs `withTask('MEMBER')` guards; `COMMENT_MAX` schema validation.

### 2.3 FR-32 — Board auto-refresh via polling

**User stories**
- As a Member working on the board, I want teammates' new cards, moves, edits, and deletions to appear automatically without refreshing my browser.
- As a board user, I want polling to stay invisible and never interrupt my dragging or editing.
- As a user on a laptop, I want background tabs to stop polling so they don't waste battery or API quota.

**Acceptance criteria (testable)**
1. While S9 board is mounted, the tab is visible (`document.hidden === false`), and the browser is online, the board query refreshes automatically every **15 s** (configurable constant `BOARD_POLL_INTERVAL_MS`; hard ceiling ≤ 30,000 ms).
2. Polling pauses when `document.hidden === true` (TanStack Query `refetchIntervalInBackground: false` plus explicit visibility handling) and while offline. When the tab becomes visible again, a refresh runs promptly (within ~1 s) and the 15 s interval resumes; no burst of queued requests fires on return.
3. Background refreshes cause **no visible flicker**: existing cards stay mounted (`placeholderData: keepPreviousData` already in use), no column skeletons render on refetch, horizontal/vertical scroll positions do not reset, and unchanged cards do not flash or remount.
4. **Loaded-more pages preserved:** `GET /projects/:projectId/board` returns only the first page (≤ 50 cards) per column. A poll refresh MUST merge the fresh page-1 data with already-loaded extra pages in cache (deduplicated by task `id`, ordered by `(status, rank)`), so cards loaded via "Load more" do not vanish and column `count` / `nextCursor` remain consistent with no duplicate cards.
5. **Local optimistic work is never clobbered:** polling does not overwrite cache while a drag overlay is active (`useBoardDnd` dragging) or while a local task/label/comment-count mutation is pending (`isMutating` for board mutations); a tick during such activity is skipped and the next scheduled tick runs normally. All optimistic `onMutate` handlers must cancel in-flight board queries (`queryClient.cancelQueries({ queryKey: ['board', projectId] })`) before snapshotting so a stale poll response cannot overwrite an optimistic move — if cancelled by a poll, the mutation re-syncs from server on settle.
6. Teammates' creates, edits, moves, soft deletes, and comment-count changes on a 200-task seeded board appear in an open S9 session within **≤ 30 s** (default 15 s + request time) without manual reload. Active board filters and URL filter params are respected (poll uses the current `boardFilterKey`).
7. Transient poll failures (network error / 5xx) are silent: the last-good board remains on screen with no toast per failed tick and no error panel replacing the board; TanStack Query normal retry and subsequent ticks continue. If the user loses access (401 → existing session-expired sign-in redirect; 403/404 on project → existing board error/not-found state), existing P0 handling applies.
8. Scope: polling refreshes only the S9 board data (and keeps open-drawer board cache consistent on drawer close); it does **not** poll comment threads, activity feeds, member lists, or project lists, and adds **no server-side code**.

**UI / screen changes**
- **S9 Board view / `BoardScreen` / `useBoard` hook:** no layout change. Optional subtle non-intrusive status text or icon (`aria-live="polite"` off — must not announce every poll to screen readers, NFR-03) only if desired; default is zero chrome change. Reuses existing error panel only for non-recoverable access loss.

**Edge cases & P0 dependencies**
- Rapid filter changes: changing filters creates a new `['board', projectId, filterKey]` query via `keepPreviousData`; poll targets only the active query key and never caches results under another filter key.
- Board with active local inline create: quick-add provisional card is not duplicated by a poll response (dedupe by real id on settle, and pause/skip during pending create).
- P0 dependencies: `GET /projects/:projectId/board` (min role VIEWER; measured p95 38 ms); TanStack Query v5 `useQuery`; actual query key is **`['board', projectId, boardFilterKey(filters)]`** (see `boardQueryKey` in `useBoard.ts`; `['board', projectId]` is the shared prefix patched by mutations), `appendColumnPage` for "Load more", `patchTaskInBoard` in `useTaskMutations`, `TaskCard`/`BoardColumn` `React.memo` wrappers and memoized dnd sensors from the NFR-02 fix.

### 2.4 FR-34 — Workspace & profile settings

**Current baseline:** P0 T-38 already shipped S14 (`/settings/profile`) with display name (trimmed, 1–80 chars), avatar color (`PALETTE` swatches), and a 16-item `COMMON_TIMEZONES` select via `PATCH /auth/me`, and S13 (`/w/:slug/settings/general`) with Owner rename/delete and workspace description. S13 needs **no permission change** in this batch. FR-34 closes the remaining FR-34 gaps.

**User stories**
- As a signed-in user (any role), I want to set my display name and avatar color with a live initials preview so teammates recognize me.
- As a user working across time zones, I want to pick my IANA timezone easily so overdue and due-today indicators match my local day.
- As a workspace Owner, I want workspace rename/description/delete to remain governed by the P0 Owner-only rules.

**Acceptance criteria (testable)**
1. S14 shows Display name (1–80 chars after trim; whitespace-only rejected inline), Avatar color (all 8 `PALETTE` tokens with accessible labels and `aria-pressed`), Timezone selector, and a live **Avatar preview** showing `initialsOf(displayName)` on the selected `avatarColor`. Initials are derived from display name — no new `avatar_initials` column and no image upload (per `docs/PRD.md` §8).
2. Timezone selector offers a searchable list of full IANA zones via `Intl.supportedValuesOf('timeZone')` (falling back to the existing curated list if unsupported), includes the current saved zone even if not listed, shows UTC offset or region label to disambiguate (optional enhancement), and offers a one-click "Use browser timezone" helper (`Intl.DateTimeFormat().resolvedOptions().timeZone`) without auto-saving until Save is clicked. Server rejects non-IANA zones with 400 (`updateProfileSchema` already validates via `Intl.DateTimeFormat`).
3. Save is disabled while a request is pending or when the form has no dirty changes; submitting a pristine form never sends an empty `{}` (which `updateProfileSchema` rejects). On success, a polite `role="status"` "Saved" indicator appears (auto-clears after ~3 s), `['me']` refreshes, and TopBar avatar/initials, profile form, and own avatar chips update immediately.
4. On save success, cached board/task/member queries containing user summaries are invalidated or patched (`['board']`, `['task']`, workspace members) so changed display name/color on assigned cards and comment authors appear without manual page reload.
5. Timezone drives due-date display: after saving a new timezone, `DueDateChip` (`isOverdue` / `isDueToday` using `user.timezone`, already in `Chips.tsx`) recomputes red overdue / amber due-today states on S9 cards, S10 drawer, and search results immediately without reload, using the boundary `todayInTimezone(user.timezone)`. Activity and comment absolute timestamps/tooltips also render in the saved timezone.
6. `dueDate` semantics remain date-only (`YYYY-MM-DD`): the printed calendar date label (`formatDateOnly`) does not shift by ±1 day across timezones; timezone affects **today/overdue classification and weekday label** only. Existing UTC fallback applies only if timezone is absent.
7. Validation and errors: invalid display name, color, or timezone show inline field messages (400 `VALIDATION_FAILED`); server/network failure toasts an error and keeps the user's entered (unsaved) form values intact rather than resetting to stale `user` values. Any role including Viewer can edit their own profile. All strings in `en.json` (NFR-06), labeled inputs and 4.5:1 contrast preserved (NFR-03).

**UI / screen changes**
- **S14 Profile settings (`/settings/profile`, `ProfileSettings.tsx`):** add live Avatar preview beside/above the form; upgrade the timezone `TextField select` to a searchable MUI `Autocomplete` (with fallback behavior if `Intl.supportedValuesOf` is missing) plus "Use browser timezone" text button. Keep existing Save, Saved status, and Sign out.
- **S13 Workspace settings → General:** unchanged from P0 (Owner-only rename/delete with typed-name confirmation; Admin/Member/Viewer cannot see edit controls or get 403 from API).

**Edge cases & P0 dependencies**
- User in an unusual timezone (e.g. `Asia/Ho_Chi_Minh`, `Pacific/Kiritimati`): must be selectable and must validate server-side (UTC+14/+13 boundary test recommended for overdue logic).
- `['me']` refresh failure right after a successful `PATCH /auth/me`: optimistic update or retry keeps TopBar consistent; show toast only if save itself failed.
- P0 dependencies: `users.display_name`, `users.avatar_color`, `users.timezone`; `PATCH /auth/me` (`updateProfileSchema`, `DISPLAY_NAME_MAX = 80`, `PALETTE`); `UserDto.timezone`; `useProfile.ts` (`useUpdateProfile` calling `useAuth().refresh()`); `Chips.tsx` `DueDateChip` and `dates.ts` (`todayInTimezone`, `isOverdue`, `isDueToday`, `formatDateOnly`); `initialsOf` and `Avatar` component.

---

## 3. Cross-Feature P0 Dependencies Summary

| Structure / key | Used by | Required action |
|---|---|---|
| `activityService.record()` / `activity_logs` (append-only, `project_id`, `task_id`, `changes`, `summary`) | FR-26 | Read-only GET endpoints; read-side sentence formatting from `verb` + `changes` (no backfill, no schema migration) |
| `comments.edited_at` / `deleted_at`, `tasks.comment_count` | FR-33 | Edit/delete transactions, redact body on deleted rows, adjust `comment_count` on soft delete; update `commentService.list` and `CommentDto` |
| `users.display_name` / `avatar_color` / `timezone`, `PATCH /auth/me` | FR-34 | Already wired; extend UI + cache invalidation on save |
| TanStack keys: `['board', projectId, filterKey]` (prefix `['board', projectId]`), `['task', taskId]`, `['task', taskId, 'comments']`, `['me']` | All four | Cancel board queries before optimistic writes (FR-32); merge pages on poll; patch/invalidate on comment/profile mutations |

---

## 4. Non-Functional & Accessibility Constraints

- **NFR-03 a11y:** all new menus/dialogs/autocomplete trap focus and restore it on close; keyboard-only edit/delete/comment actions work; activity feed updates are not announced as disruptive live-region chatter; placeholder text meets contrast rules.
- **NFR-05 data integrity:** comment `comment_count` changes and soft delete happen in one DB transaction; concurrent optimistic failures roll back cleanly and toast.
- **NFR-07 security/logging:** deleted comment bodies are never returned to clients, never written to `activity_logs.changes` or `summary`, and never logged server-side.
- **Performance:** FR-26 list endpoints follow NFR-02 list budget (< 300 ms p95 on indexed `task_id`/`project_id` queries); FR-32 polling adds at most 1 board request per 15 s per visible tab.

---

## 5. Out of Scope for This Batch (Deferred)

- **Deferred P1 items (not in the approved group):** FR-22 password reset, FR-23 email verification, FR-24 notification center (S15), FR-25 @mentions, FR-27 task attachments, FR-28 WIP limits, FR-29 swimlanes, FR-30 keyboard shortcuts (`N`/`/`/`?`), FR-31 task list/table view (S11). Screen S3 stays unbuilt.
- **Deferred P2 items:** FR-35 WebSocket/SSE live presence & push sync (polling remains the sync mechanism), FR-36 automation rules, FR-37 public share links, FR-38 Slack/webhook/ICS integrations, FR-39 multi-assignee/subtasks/custom columns, FR-40 export/account deletion.
- **Explicitly excluded within this batch:**
  - Comment restore/undelete UI, comment threading/replies, markdown/rich text in comments, editing comment history.
  - New activity verbs for `comment.updated` / `comment.deleted`, activity filtering by actor/verb, workspace-level global activity feed page, and backfilling `activity_logs.summary`.
  - Polling of comment threads, activity feeds, notifications, or project/member lists; SSE/WebSockets.
  - Image/avatar file uploads (`users` has no initials override column and avatars remain initials+color), email change, password change (FR-22), workspace role/permission changes, or changes to S13 Owner-only workspace settings beyond what P0 already shipped.

---

## 6. Open Questions / Decisions (Recommended Defaults)

| # | Question | Recommended default (proceed unless overruled by team-lead / Architect) |
|---|---|---|
| PQ1 | Where does project activity live — new route or overlay? | **Overlay/panel from S9 header button** ("Activity") reusing a shared `ActivityFeed` component, not a new route (matches S6 overlay pattern and keeps URL routes stable). Task feed lives inline at bottom of S10 drawer. |
| PQ2 | Should sentences come from `summary` or formatted client/server-side? | **Structured API DTO + client i18n formatting:** API returns `{id, verb, changes, actor, taskId, taskKey, entityType, createdAt, summary}`; web renders sentences via `en.json` keyed by `verb` (keeps NFR-06 i18n on client, works for existing NULL `summary` rows, zero backfill). |
| PQ3 | Does soft-deleting a comment reduce the card's comment count? | **Yes** — decrement `tasks.comment_count` in the same transaction so card badge equals non-deleted comments. Placeholder rows stay in the thread but do not count toward the badge. |
| PQ4 | What do already-deleted comment mutations return? | **404 `NOT_FOUND`** for both PATCH and DELETE when `deleted_at IS NOT NULL` (uniform with P0 "not found" error envelope; never leaks deleted content). |
| PQ5 | Should FR-33 log `comment.updated` / `comment.deleted` activity rows? | **No** in this batch — avoids expanding `ACTIVITY_VERBS` and risking body capture; feed shows `comment.created` events only. |
| PQ6 | Polling interval and behavior during local drag/mutation? | **15 s interval** (well within ≤ 30 s), `refetchIntervalInBackground: false`, immediate refetch on visibility return; **skip tick while dragging or local board mutations are pending**. Merge page-1 with already-loaded extra pages. |
| PQ7 | Are avatar initials editable as free text separate from name? | **No** — derive initials from `displayName` via existing `initialsOf()` (no DB column for initials in §3.2); user controls initials by changing display name and controls color via the 8-token `PALETTE`. |
| PQ8 | Does timezone shift the displayed `YYYY-MM-DD` due date? | **No date shift** — `due_date` is a calendar date (`date`), not a UTC instant. Timezone changes "today"/overdue classification and formatted day-of-week labels, consistent with `Chips.tsx` and §10.8. |
