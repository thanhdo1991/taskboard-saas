# Incremental PRD — P2 Batch (FR-22, FR-23, FR-24, FR-25, FR-27, FR-28, FR-29, FR-30, FR-31)

| Field | Value |
|---|---|
| Project name | `team_task_board` |
| Document | Incremental PRD (implementation-ready) — supplements `docs/PRD.md` (P0) and `docs/PRD-P1.md` (quick-win batch) |
| Author | Xu (Product Manager) |
| Status | Draft for architecture review |
| Baseline | P0 (FR-01..FR-21) + P1 quick-win batch (FR-26, FR-33, FR-32, FR-34) shipped and verified — 167 unit/component + 190 integration + 15 E2E tests green, axe 0 serious/critical (`docs/IMPLEMENTATION_STATUS.md`) |
| Language / stack | English (US) UI copy in `apps/web/src/i18n/en.json` (NFR-06); Vite + React + MUI + Tailwind, TanStack Query v5, Fastify 5 + Prisma 6 + PostgreSQL 16, npm workspaces |
| Recommended order | **Batch A** FR-22 → FR-23 → FR-24 → FR-25 · **Batch B** FR-29 → FR-28 → FR-31 → FR-30 · **Batch C** FR-27 |
| Migration surface | FR-22, FR-23, FR-24, FR-25, FR-27, FR-28 need a Prisma migration. FR-29, FR-30, FR-31 are **zero-migration** |
| Screens touched | S3 (new: forgot / reset password), S9 board, S10 task drawer, S11 task list (new), S14 profile, S15 notifications (new), S16 search (shortcut target) |

---

## 1. Scope & Goals

### In scope — exactly these nine requirements

| Batch | Order | FR | Feature | Summary | Priority | Migration |
|---|---:|---|---|---|---|---|
| **A** Account & Notifications | 1 | FR-22 | Password reset via email link | Single-use token, 30-min expiry, generic response regardless of email existence | P1 | Yes (`email_tokens`) |
| **A** | 2 | FR-23 | Email verification on sign-up | Unverified users prompted but never blocked; resend available | P1 | Yes (same table + backfill) |
| **A** | 3 | FR-24 | In-app notification center | Assigned to me, commented on my task, mentioned, due soon; unread badge; mark-as-read | P1 | Yes (`notifications`) |
| **A** | 4 | FR-25 | @mention in comments | Workspace members only → notification; picker filters workspace members | P1 | Yes (`comment_mentions`) |
| **B** Board Productivity | 5 | FR-29 | Board swimlanes | Group by assignee or priority; combines with filters | P1 | **No** |
| **B** | 6 | FR-28 | WIP limits per column | Soft limit with visual warning when exceeded | P1 | Yes (`project_wip_limits`) |
| **B** | 7 | FR-31 | Task list (table) view | Alternative to the board; same filters; sortable by due date/priority | P1 | **No** |
| **B** | 8 | FR-30 | Keyboard shortcuts | `N` new task, `/` search, `?` shortcut help; disabled while typing | P1 | **No** |
| **C** Attachments | 9 | FR-27 | Task attachments | Images/PDF/common docs, ≤ 10 MB/file, ≤ 10/task, stored outside DB, auth-gated download | P1 | Yes (`task_attachments`) |

Everything not listed above stays deferred (see §5). P0/P1 behaviour, gates, permissions and measurements must not regress (NFR-02, NFR-03, NFR-05, PG1..PG5).

### Why this order

- **Batch A first — account recovery is the only remaining hole in a shippable auth story, and it has no dependency on anything else.** FR-22 introduces the `email_tokens` table and the `EmailService` extension that FR-23 reuses; FR-24 introduces the notification table/service that FR-25 writes into. Within the batch, FR-22 → FR-23 share one table and one transport; FR-24 → FR-25 share one writer. Doing FR-25 before FR-24 would mean building the mention parser with nowhere to deliver the result.
- **Batch B next — it is pure board surface work and (except FR-28) needs no schema change, so it can start as soon as Batch A's migration lands and can be parallelised across two developers.** FR-29 comes before FR-28 because swimlanes restructure the board into lanes × columns; the WIP chip belongs in the single column header, so building it before lanes would mean building it twice. FR-31 is independent of both (new endpoint + new screen) and may be developed in parallel. FR-30 goes last because `N` targets the board's new-task path, `/` targets the TopBar search, and `?` documents everything else — it can only be finished once the other surfaces are stable.
- **Batch C last — FR-27 is the largest single item (multipart upload, storage abstraction, new error codes, retention-job coupling) and touches an area of the stack that does not exist yet (binary transport, `bodyLimit`, `requireJsonContentType`).** Nothing else in this batch depends on it, so it is the safest thing to defer to the end of the batch.

### Goals (measurable)

| ID | Goal | Measure |
|---|---|---|
| PG1 | Account recovery works without a real email provider | Forgot → reset completes in **2 requests**; identical 202 body for known/unknown/failed-send emails (**0** existence leaks in 3 API tests); **0** plaintext tokens in the DB or in request logs; a used, expired, or superseded token is refused 100% of the time |
| PG2 | Notifications are timely, non-duplicating and never self-inflicted | **100%** of ASSIGNED / COMMENT_ON_MY_TASK / MENTIONED events are visible on the next badge poll (**≤ 30 s**); **0** notifications where actor = recipient; **0** duplicate rows per (recipient, event); **0** notifications for non-members |
| PG3 | Board productivity without a performance regression | WIP warning renders for **100%** of at/over-limit columns and blocks **0** moves (API accepts every move, create, status change); optimistic UI stays **< 100 ms p95** and `GET /projects/:id/board` **< 300 ms p95** with swimlanes + WIP chips on the 90-card `General` board; **0** re-renders on an idle 15 s poll |
| PG4 | Attachments are bounded and safe | **100%** of oversize/type/count rejections return the documented code (413/415/409); **0** successful unauthenticated or non-member downloads; **0** file bytes in the database or in logs; path traversal impossible by construction (storage key never derived from user input) |
| PG5 | Keyboard access that never fights the keyboard | `N`, `/`, `?` fire **100%** of the time from a board with page focus and **0%** of the time while focus is in an input/textarea/select/contenteditable or while any modal surface is open |

### Role rules added by this batch (extends `docs/PRD.md` §3 US-22)

| Capability | Owner | Admin | Member | Viewer | Non-member / cross-workspace |
|---|:--:|:--:|:--:|:--:|:--:|
| Request password reset / submit a new password | Public (any visitor, token-authenticated) | — | — | — | — |
| Verify an email address | Public (token-authenticated) | — | — | — | — |
| Resend own verification email | ✅ | ✅ | ✅ | ✅ | 401 |
| Read own notification center (list, unread count, mark read) | ✅ own only | ✅ own only | ✅ own only | ✅ own only | 404 `NOT_FOUND` (foreign notification id → 404) |
| Receive notifications (recipient) | ✅ | ✅ | ✅ | ✅ (read-only info) | — |
| Create a comment with @mentions | ✅ | ✅ | ✅ | — (403 `FORBIDDEN_ROLE`) | 404 |
| Be mentioned | ✅ | ✅ | ✅ | ✅ | — (non-member `@text` is inert, never notifies) |
| View WIP warnings | ✅ | ✅ | ✅ | ✅ | 404 |
| Set / clear WIP limits | ✅ | ✅ | — (403) | — (403) | 404 |
| Switch swimlane grouping / board–list view | ✅ | ✅ | ✅ | ✅ (view preference, not a mutation) | 404 |
| Upload an attachment | ✅ | ✅ | ✅ | — (403) | 404 |
| Download an attachment | ✅ | ✅ | ✅ | ✅ | 404 |
| Delete an attachment | Any | Any | Own upload only | — | 404 |
| `N` new task | ✅ | ✅ | ✅ | — (no-op, no control) | — |
| `/` search, `?` shortcut help | ✅ | ✅ | ✅ | ✅ | — (workspace routes only) |

Enforcement is server-side on every endpoint; the UI additionally hides or disables disallowed controls and keeps the P0 "Read-only" banner for Viewers.

---

## 2. Functional Specifications

### 2.1 FR-22 — Password reset via email link

**User stories**
- As a user who forgot my password, I want to request a reset link by email so I can get back into my workspace.
- As a security-minded user, I want the link to work once, expire quickly, and kill any other open sessions.
- As a developer running the app with the console email transport, I want the link surfaced so I can finish the flow without an SMTP server.

**Acceptance criteria (testable)**
1. **S1 Sign in** gains a "Forgot password?" link below the form → **S3** route `/forgot-password` (public, `RequireAnonymous`): one email field (`type="email"`, `autoComplete="email"`, labeled), a "Send reset link" button disabled while empty or pending, and a back-to-sign-in link.
2. `POST /auth/password/forgot {email}` (public, rate-limited, CSRF-exempt because `req.auth` is null) returns **202** with the **identical** body `{ data: { ok: true } }` and no extra fields for all four cases: unknown email, known email sent, known email with a failing transport, and known email throttled per-account (429 is the one documented exception, AC7). The response body and status never branch on account existence.
3. For a known email one row is written to `email_tokens`: `purpose = 'PASSWORD_RESET'`, `tokenHash = sha256(rawToken)` (raw token = `randomToken(32)`), `expiresAt = now + 30 min` (`PASSWORD_RESET_TTL_MIN = 30`), `usedAt = NULL`. The raw token appears **only** in the email body — never in the database, never in a response except AC4, never in a log. Issuing a new reset token marks any earlier unused `PASSWORD_RESET` token of that user as used, so only the newest link works.
4. **Dev surfacing.** New env flag `EXPOSE_EMAIL_LINKS` (booleanish; resolved default = `NODE_ENV !== 'production'`; `env.ts` fails fast at boot when `NODE_ENV === 'production'` and the flag resolves true). When the flag is true, the 202 body additionally carries `data.devResetUrl = ${WEB_ORIGIN}/reset-password?token=<raw>` and S3 renders it as a copyable link inside a `role="note"` block labelled "Development only — email transport is console". When the flag is false the field is **absent** from the payload (asserted by an API test that builds the server with the flag off). `ConsoleEmailSender` also prints the link to the server console (it *is* the delivery channel in dev); production request logs never contain it — pino `redact` gains `*.token`, `*.devResetUrl`, `req.query.token`.
5. `POST /auth/password/reset {token, password}` (public, rate-limited):
   - **Valid** (exists, `usedAt IS NULL`, `expiresAt > now`) → in one transaction: password re-hashed with the existing argon2id settings from the signup schema (`PASSWORD_MIN` 8 .. `PASSWORD_MAX` 200), token `usedAt = now`, **every** `sessions` row of that user gets `revokedAt = now`; returns 200 `{ data: { ok: true } }` and sets **no** cookie (the user must sign in again).
   - **Unknown / expired / already used** → 400 `RESET_TOKEN_INVALID` (one new error code for all three, no distinction — no enumeration).
   - **Password fails policy** → 400 `VALIDATION_FAILED` with field `issues`; the token is **not** consumed (the user may retry with a valid password).
6. **S3 `/reset-password?token=`** (public): reads the token from the query string. Missing token → "This reset link is invalid" state with a link to `/forgot-password`. Otherwise a new-password form (password + confirm, the same strength hint and match validation as S2). Success → navigate to `/signin?reset=1`, where S1 shows a success banner "Password updated. Sign in with your new password." Any other browser still holding an old session gets 401 on its next request and the existing session-expired redirect (`setUnauthorizedHandler`).
7. **Rate limits** (existing `rateLimit()` helper + `rate_limit_counters`): `POST /auth/password/forgot` — 3/hour per submitted email (`reset:acct:<sha256(email)>`, incremented for unknown emails too, so the limit itself leaks nothing) **and** 10/15 min per IP; `POST /auth/password/reset` — 10/15 min per IP. Exceeding → 429 `RATE_LIMITED` with `retryAfterSec`; S3 shows "Too many attempts. Try again in N minutes." The existing `auth:ip` 10/min limiter still applies to the scope.
8. Email: `buildPasswordResetEmail()` in `apps/api/src/services/email.ts` — subject "Reset your Team Task Board password", plain text, contains the link, says it is single-use and expires in 30 minutes, and tells the recipient to ignore the mail if they did not ask. `EmailService` gains `sendPasswordReset(message)` (Console / Smtp / Noop all implement it; `SmtpEmailSender` still returns `sent:false` in this batch, which must not change the 202).
9. i18n + a11y: every string in `en.json` (`screen.forgotPassword.*`, `screen.resetPassword.*`, `error.RESET_TOKEN_INVALID`); labeled inputs with `aria-describedby` error wiring, focus moves to the first field on mount, submit reachable by keyboard, axe 0 serious/critical on both S3 states.

**Migration:** required — new `email_tokens` table (shared with FR-23): `id uuid pk`, `user_id uuid not null fk→users on delete cascade`, `purpose text not null` (`PASSWORD_RESET` | `EMAIL_VERIFICATION`), `token_hash text not null unique`, `expires_at timestamptz not null`, `used_at timestamptz null`, `created_at timestamptz not null default now()`, index `(user_id, purpose, created_at desc)`.

**Edge cases & existing-system dependencies**
- Two reset requests in quick succession: the first link stops working as soon as the second is issued (AC3) — no "both links work" window.
- A reset submitted twice with the same token (double-click / two tabs): the second call sees `usedAt` set → 400 `RESET_TOKEN_INVALID`; the UI shows the invalid state and a link to request a new one.
- Reset while the user is signed in elsewhere: that session is revoked; the open tab's next request gets 401 and redirects to `/signin?next=<path>`.
- P0 dependencies: `emailService` seam (`apps/api/src/services/email.ts`), `randomToken`/`sha256Hex` (`lib/crypto.ts`), `hashPassword` (`lib/password.ts`), `PUBLIC_ROUTES` allow-list in `middleware/authenticate.ts` (add `POST /api/v1/auth/password/forgot` and `/password/reset`), `rateLimit` + `rateLimitService`, `error.ts` `ERROR_CODES`/messages, `setUnauthorizedHandler` 401 path, `RequireAnonymous` guard, S1 `SignInScreen`.

---

### 2.2 FR-23 — Email verification on sign-up

**User stories**
- As a new user, I want a verification email so my address is confirmed and teammates trust my account.
- As a new user who has not verified yet, I want to be reminded without being locked out of my own workspace.
- As a user whose link expired, I want to resend it without contacting support.

**Acceptance criteria (testable)**
1. Sign-up is unchanged in shape (201 + session cookies) and additionally returns `user.emailVerifiedAt` (null for a new account). `UserDto` gains `emailVerifiedAt: string | null`; `toUserDto()` maps it. No new column — `users.email_verified_at` already exists.
2. Inside the signup transaction an `email_tokens` row is created (`purpose = 'EMAIL_VERIFICATION'`, hash-only, `expiresAt = now + 24 h` — `EMAIL_VERIFICATION_TTL_H = 24`). The email is sent **after** the transaction commits, best-effort: a `sent:false` result is ignored and never delays or fails the 201. Issuing a new verification token invalidates older unused ones for that user.
3. `POST /auth/email/verify {token}` (public): valid → `users.email_verified_at = now`, token `usedAt = now`, 200 `{ data: { verified: true, user: UserDto } }`; already-verified user presenting a valid token → 200 idempotent; unknown / expired / used token → 400 `VERIFICATION_TOKEN_INVALID` (new code). Verification never creates a session.
4. SPA route `/verify-email?token=` (public, no auth required — the link may be opened on another device): pending → success "Email verified" with a CTA ("Go to your workspace" when signed in, "Sign in" otherwise), or the invalid state explaining the link expired and pointing at the resend path. Missing token → invalid state.
5. **Unverified prompt.** `AppShell` renders a slim banner under the TopBar whenever `user.emailVerifiedAt === null` and the route is not `/verify-email`: "Verify your email — we sent a link to {email}." with a **Resend email** button and a **Dismiss** button. It is dismissible for the current browser session (`sessionStorage`), reappears after a full sign-out/sign-in, and uses `role="status"` (not `alert`).
6. **Nothing is gated on verification.** An unverified user keeps every permission their role grants: creating a workspace, inviting, being assigned, commenting, and editing all work exactly as before. An API permission test asserts an unverified Member can create a task, comment, and move a card.
7. `POST /auth/email/resend` (authenticated, any role, own account only): 202 `{ data: { ok: true } }`; a no-op 202 when the address is already verified. Rate limit 3/hour per user (`verify:user:<userId>`) → 429 `RATE_LIMITED` with `retryAfterSec`; the banner then shows "Try again in N minutes" and disables the button. A successful resend replaces the previous token (AC2).
8. **S14 Profile settings** gains an "Email" row: the address (read-only — email change is out of scope), a status chip "Verified" / "Not verified", and the "Resend verification email" button (hidden when verified, disabled while pending or throttled). Available to all four roles for their own account.
9. **Backfill.** The migration marks every existing account verified (`UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL`) so the P0/P1 seeded accounts and E2E fixtures are never prompted. Only accounts created after the migration start unverified.
10. i18n + a11y: all strings in `en.json` (`component.verifyBanner.*`, `screen.verifyEmail.*`, `component.profileSettings.email*`, `error.VERIFICATION_TOKEN_INVALID`); the banner's dismiss and resend buttons have accessible names; axe 0 serious/critical on the banner, the S3 verify route, and S14.

**Migration:** required — the `email_tokens` table from FR-22 plus the one-time `users.email_verified_at` backfill described in AC9.

**Edge cases & existing-system dependencies**
- Verification link opened while signed in as a *different* user: the token identifies the account, so the correct user is verified; the banner disappears only after `['me']` is refetched (the verify response returns the user, and the client invalidates `['me']` when the verified user is the current one).
- A user who never verifies: the banner stays (unless dismissed for the session) and nothing else changes — this is the deliberate product position (PRD FR-23: "prompted but not blocked").
- Two resend clicks inside the rate window: the second is 429 and the first link still works (only a *successful* resend invalidates the previous token).
- P0 dependencies: `authService.signUp` transaction, `users.email_verified_at`, `UserDto`/`toUserDto`, `auth.routes.ts`, `PUBLIC_ROUTES` (add `POST /api/v1/auth/email/verify`), `AppShell`, `ProfileSettings`/`useProfile`, `useAuth().refresh()`.

---

### 2.3 FR-24 — In-app notification center

**User stories**
- As a Member, I want to know when someone assigns me a task or comments on my task without refreshing the board.
- As a mentioned teammate, I want the mention to land in one place I can check.
- As a PM, I want a due-soon nudge for tasks assigned to me before they are late.
- As any user, I want to clear the badge in one click and never be notified about my own actions.

**Acceptance criteria (testable)**
1. New table `notifications` and new shared constants `NOTIFICATION_TYPES = ['ASSIGNED','COMMENT_ON_MY_TASK','MENTIONED','DUE_SOON']`, `NOTIFICATION_PAGE_DEFAULT = 20`, `NOTIFICATION_PAGE_MAX = 50`, `NOTIFICATION_RETENTION_DAYS = 90`, `NOTIFICATION_POLL_INTERVAL_MS = 30_000`.
2. **Triggers**, each written inside the existing mutation transaction (a rolled-back mutation leaves no notification):
   - `ASSIGNED` — `taskService.create` with an assignee, or `taskService.update` where `assigneeId` changes to a different user → one row for the new assignee. Unassigning creates nothing.
   - `COMMENT_ON_MY_TASK` — `commentService.create` on a task with an `assigneeId` → one row for the assignee, unless superseded by `MENTIONED` (AC10).
   - `MENTIONED` — FR-25.
   - `DUE_SOON` — lazily created on read (AC5), not at write time.
3. **Self-suppression:** no notification is ever created when `recipientUserId === actorUserId` (assigning yourself, commenting on a task you are assigned, mentioning yourself). Asserted for all four types.
4. **Dedupe:** `notifications.dedupe_key text NULL` with a partial unique index `(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL`. Only `DUE_SOON` uses it (`due_soon:<taskId>:<dueDate>`); the other three types have exactly one write path inside a transaction, so duplicates are impossible without a key.
5. **Due-soon evaluation (lazy, no scheduler):** before selecting, `GET /workspaces/:workspaceId/notifications` and `GET /workspaces/:workspaceId/notifications/unread-count` upsert due-soon rows for the caller: tasks in that workspace with `assignee_id = me`, `deleted_at IS NULL`, `status <> 'DONE'`, `due_date` ∈ {today, today + 1} computed in the caller's timezone (`todayInTimezone` + `addDaysToDateOnly`), and no existing row with `dedupe_key = due_soon:<taskId>:<dueDate>` (`INSERT … ON CONFLICT DO NOTHING`, capped at 50 rows per call). Consequences: a task whose due date moves gets a fresh notification on the next read; a task completed or deleted before the next read never gets one; no cron, no background worker.
6. **Endpoints** (all `withWorkspace('VIEWER')` — a non-member gets 404):
   - `GET /workspaces/:workspaceId/notifications?cursor=&limit=` → `{ data: NotificationDto[], page: { nextCursor, limit } }`, ordered `created_at DESC, id DESC`, cursor = last row id. Rows whose task is soft-deleted are excluded; rows whose comment was soft-deleted are kept (they are historical facts).
   - `GET /workspaces/:workspaceId/notifications/unread-count` → `{ data: { unreadCount: number } }`, counting the same filtered set with `read_at IS NULL`.
   - `PATCH /workspaces/:workspaceId/notifications/:notificationId/read` → 204, idempotent. A notification belonging to another user, another workspace, or an unknown id → 404.
   - `POST /workspaces/:workspaceId/notifications/read-all` → 204, marks every unread row of the caller in that workspace.
7. `NotificationDto = { id, type, actor: UserSummary | null, taskId, taskKey, taskTitle, projectId, projectName, commentId, readAt, createdAt }`. Actor/task/project are joined at read time; when the task row is gone (hard-deleted after the 30-day retention) the task fields are null and the client renders the sentence without a link.
8. **UI (S15).** The TopBar gains a bell `IconButton` immediately left of the account avatar with an MUI `Badge` (hidden at 0, capped display "99+") and an accessible name that includes the visible count ("Notifications — 3 unread") so axe's label-content-name-mismatch rule passes. Clicking it opens the **S15 panel**: a right-side `Drawer` (420 px, same pattern as the board Activity panel) titled "Notifications", a "Mark all as read" button in the header, and a day-grouped list (Today / Yesterday / date). No new route.
9. **Badge refresh:** the unread-count query uses `refetchInterval: NOTIFICATION_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false`, and is skipped while `document.hidden` or `navigator.onLine === false`; it refetches on window focus and on visibility return, mirroring FR-32's philosophy. The board poll and the notification poll are independent queries. No WebSocket/SSE (FR-35 stays deferred).
10. **Row rendering:** one i18n sentence per type — `ASSIGNED` "Marco assigned you GEN-12", `COMMENT_ON_MY_TASK` "Linh commented on GEN-12", `MENTIONED` "Linh mentioned you on GEN-12", `DUE_SOON` "GEN-12 is due tomorrow" — plus the actor avatar, a relative timestamp, and an unread dot. A row's click target marks it read and, when `taskId` resolves, opens the S10 drawer in context (`/w/:slug/projects/:projectId/board?task=:taskId`), navigating from another screen first. Rows also expose an explicit "Mark as read" control (not hover-only).
11. **States:** loading shows skeleton rows (not an empty message); empty shows "You're all caught up"; an initial load error shows an inline retry panel; "Load more" failure toasts and keeps loaded rows. Mark-as-read is optimistic — the badge drops immediately, and a failure restores both the row's unread state and the badge count and toasts.
12. **Retention:** rows older than `NOTIFICATION_RETENTION_DAYS` (90) are deleted by the existing `purgeSoftDeleted` job (extended, same run, logs a count). There is no user-facing delete.
13. **Permissions:** the center is read-only for every role including Viewer. A Viewer can receive `MENTIONED` and `ASSIGNED` (they are a workspace member) and can open the referenced task read-only. A user removed from the workspace can no longer read that workspace's notifications (404, the standard non-member rule).

**Migration:** required — `notifications`: `id uuid pk`, `workspace_id uuid not null`, `user_id uuid not null` (recipient), `actor_id uuid null`, `type text not null`, `task_id uuid null`, `comment_id uuid null`, `project_id uuid null`, `dedupe_key text null`, `read_at timestamptz null`, `created_at timestamptz not null default now()`, indexes `(user_id, read_at, created_at desc)`, `(user_id, created_at desc)`, partial unique `(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL`.

**Edge cases & existing-system dependencies**
- A user who is both assignee and mentioned in one comment gets exactly one notification (`MENTIONED`, AC10 / FR-25 AC7).
- Comment on a task with no assignee: no `COMMENT_ON_MY_TASK` row for anyone (mentions still notify).
- Task reassigned from A to B: A keeps their old `ASSIGNED` row (historical), B gets a new one.
- P0 dependencies: `activityService`-style transactional writes, `withWorkspace('VIEWER')` guard, `taskService.create/update` diff logic, `commentService.create`, `purgeSoftDeleted` job, `TopBar`, `AppShell`, `Drawer` pattern from `BoardScreen`'s activity panel, `relativeTime` (`lib/datetime.ts`), `todayInTimezone`/`addDaysToDateOnly` (`@ttb/shared`), `useMembers` for name resolution is **not** needed (server joins).

---

### 2.4 FR-25 — @mention in comments

**User stories**
- As a Member writing a comment, I want to @mention a teammate so the right person is pulled in without leaving the task.
- As a mentioned teammate, I want the mention to highlight in the comment and notify me.
- As a workspace admin, I want mentions restricted to actual workspace members so no one can ping outsiders.

**Acceptance criteria (testable)**
1. **Syntax.** The composer's mention picker inserts the literal text `@` + the member's current `displayName` + one space at the caret, replacing the typed `@query` fragment. There is no other mention syntax (no `@id`, no markdown). A hand-typed `@Display Name` that resolves to a member is treated identically — server-side parsing is the source of truth.
2. **Picker.** Typing `@` in the S10 comment composer or the inline comment editor opens a listbox anchored to the caret listing workspace members whose display name contains the text after `@` (case-insensitive), from `useMembers(workspaceId)`, **excluding the current user**, each row showing avatar + display name + role. `@` with nothing after it lists all members alphabetically, capped at 8 visible (scrollable). `↑`/`↓` move the active option, `Enter`/`Tab` inserts, `Esc` closes and leaves the typed text, `←`/`→` and Backspace close the list when the caret leaves the mention. Zero matches shows "No members found" (and never inserts anything).
3. **Parsing and storage.** On comment create and update the server resolves mentions from the body against the **current members of the task's workspace**: longest display name first, case-insensitive, must start at a word boundary (start of string, whitespace, or punctuation) and end at a word boundary. Resolved pairs are written to `comment_mentions (comment_id, mentioned_user_id)` with a composite primary key and `ON DELETE CASCADE` from the comment. Text that matches no member (`@nobody`, an email address, a cross-workspace name) is ignored silently — no row, no error, the literal text stays.
4. `CommentDto` gains `mentions: UserSummary[]` ordered by first appearance; `commentService.list`, `create`, and `update` return it; a soft-deleted comment returns `mentions: []`.
5. **Cap:** `MENTIONS_PER_COMMENT = 10`. Mentions past the 10th are kept as text only (no row, no notification) and produce no error.
6. **Rendering:** the comment body stays plain text with line breaks preserved (no markdown). Each resolved mention substring renders highlighted (a styled `<span>`, not a link) by matching `@` + the display names in the DTO's `mentions` array, longest first; unresolved `@text` renders as ordinary text. A mention of a user who has since left the workspace still renders (the DTO carries the user summary).
7. **Notification:** for every mentioned user except the author, one `MENTIONED` notification is created in the comment transaction with `commentId` set. At most one per (comment, user). **Precedence:** if the mentioned user is also the task's assignee, only `MENTIONED` is created for them — no duplicate `COMMENT_ON_MY_TASK`.
8. **Self-mention** creates no row and no notification; the text stays.
9. **Editing:** a comment edit recomputes the mention set (diff against the existing rows) and notifies only the **newly** added users. Removing a mention does not retract an already-sent notification. An edit that does not change the mention set creates nothing.
10. Mentioning a **Viewer** is allowed (they can read the comment): they receive a `MENTIONED` notification but cannot reply (composer disabled, unchanged).
11. **Permissions:** mentions can only be created by a user who can comment — the existing `withTask('MEMBER')` + `comment:create` guard; a Viewer's forged `POST /tasks/:taskId/comments` is still 403. The resolver reads only memberships of the task's workspace, so a name from another workspace can never resolve.
12. i18n + a11y: the picker is an ARIA combobox/listbox (`role="combobox"`, `aria-expanded`, `aria-activedescendant`, `role="listbox"`/`role="option"`), announces the match count through the existing polite live region, and is fully keyboard operable with no mouse. All strings in `en.json` (`component.comments.mention*`).

**Migration:** required — `comment_mentions`: `comment_id uuid not null fk→comments on delete cascade`, `mentioned_user_id uuid not null fk→users`, `created_at timestamptz not null default now()`, PK `(comment_id, mentioned_user_id)`, index `(mentioned_user_id)`.

**Edge cases & existing-system dependencies**
- Display names containing spaces and punctuation (`Marco "M" Silva`, `Linh Nguyễn`) — the picker inserts them verbatim and the longest-first resolver matches them; a trailing comma or period after the name is not part of the match.
- Two members whose display names share a prefix (`Linh` and `Linh Nguyen`): longest-first means `@Linh Nguyen` resolves to the longer name, `@Linh` to the shorter one. When both exist and the text is `@Linh Nguyen` the resolver must not also match `@Linh`.
- A user renames after being mentioned: the stored row keeps the mention (notification already delivered); the old `@Old Name` text no longer highlights (resolution is by current display name) — acceptable, documented.
- A comment that is soft-deleted (FR-33): mention rows stay (FK is on the comment row, which is soft-deleted, not removed) but the DTO returns `mentions: []` and no notification is retracted.
- P0/P1 dependencies: `CommentComposer` (currently a plain multiline `TextField`), `CommentThread` inline editor, `commentService.create/update`, `CommentDto`/`toCommentDto`, `useMembers`, `comment_mentions` written inside the same `withTransaction` as the comment + `commentCount` + `comment.created` activity row.

---

### 2.5 FR-27 — Task attachments

**User stories**
- As a Member, I want to attach a screenshot, a PDF, or a spec document to a task so the work has its evidence in one place.
- As a Viewer, I want to download an attachment but never upload one.
- As a workspace owner, I want file types and sizes bounded and downloads gated on authentication.

**Acceptance criteria (testable)**
1. **S10 drawer** gains an **Attachments** section between Labels and Comments: header "Attachments (3/10)", a row list (type icon, file name, human-readable size, uploader + relative time, download button, overflow menu with Delete), and an "Add attachment" button (hidden for Viewers and on archived projects).
2. **Limits:** `ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024` per file; `ATTACHMENTS_PER_TASK = 10` per task (soft-deleted rows excluded). At 10 the header reads "10/10" and "Add attachment" is disabled with the tooltip "Attachment limit reached".
3. **Type allow-list** — extension and declared MIME must both be listed, and the sniffed magic bytes must match the declared family: `png`, `jpeg`/`jpg`, `gif`, `webp` (images); `pdf`; `docx`, `xlsx`, `pptx`; `txt`, `csv`, `md`; `zip`. Everything else — including legacy `doc`/`xls`/`ppt`, `svg`/`image/svg+xml`, `html`/`htm`, `js`/`mjs`, and any executable — is rejected with 415 `ATTACHMENT_TYPE_NOT_ALLOWED`.
4. **Upload:** `POST /tasks/:taskId/attachments` (`withTask('MEMBER')`, `multipart/form-data`, single file field `file`), route-scoped `bodyLimit` of 10 MB + 64 KB and `@fastify/multipart` limits `{ files: 1, fileSize: ATTACHMENT_MAX_BYTES }`. The global `requireJsonContentType` hook must allow `multipart/form-data` **on this route only**; CSRF still applies (`X-CSRF-Token` header on the multipart request). Errors: oversize → 413 `ATTACHMENT_TOO_LARGE`; bad type → 415 `ATTACHMENT_TYPE_NOT_ALLOWED`; 11th file → 409 `ATTACHMENT_LIMIT_REACHED`; archived project → 409 `PROJECT_ARCHIVED`; Viewer → 403 `FORBIDDEN_ROLE`; non-member or foreign task → 404.
5. **Storage abstraction.** `StorageService` interface (`put(key, stream) → { sizeBytes, sha256 }`, `createReadStream(key)`, `remove(key)`) with `LocalDiskStorage` writing under `UPLOADS_DIR` (new env, default `<repo>/apps/api/var/uploads`, created on boot if missing). `storageKey = attachments/<workspaceId>/<uuid>` — generated, never derived from the file name — and every read/write/delete asserts the resolved absolute path stays inside `UPLOADS_DIR`. The original `fileName` is stored for display only, sanitized (control characters and path separators stripped, 255 chars max) and never used in a filesystem path.
6. **No file bytes, base64 blobs, or data URLs ever pass through the database or the JSON API.** The `task_attachments` row holds metadata only.
7. **Read:** `GET /tasks/:taskId/attachments` (`withTask('VIEWER')`) → `{ data: AttachmentDto[] }` newest first, excluding soft-deleted rows. `AttachmentDto = { id, taskId, fileName, mimeType, sizeBytes, uploadedBy: UserSummary, createdAt }`.
8. **Download:** `GET /attachments/:attachmentId/download` requires an authenticated session and at least VIEWER in the attachment's workspace (resolved attachment → task → project → workspace → membership via `assertWorkspaceRole`; non-members and unknown ids both → 404). Response: `Content-Type` from the stored MIME, `Content-Length`, `Content-Disposition: attachment; filename*=UTF-8''<encoded>` for every non-image type, `Content-Disposition: inline` for `png/jpeg/webp/gif` so the drawer can show a thumbnail, plus `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`. A soft-deleted attachment → 404.
9. **Client download** uses `fetch` with `credentials: 'include'` → `blob` → temporary object URL → `URL.revokeObjectURL`, so 401/404 surface as a toast instead of navigating the SPA away; the file name comes from the DTO.
10. **Delete:** `DELETE /attachments/:attachmentId` — the uploader or an Owner/Admin (same rule shape as FR-33 comment delete: a Viewer is 403, another Member is 403, Owner/Admin any). Soft-deletes the row (`deletedAt = now`) in a transaction, unlinks the blob best-effort after commit, and returns the new `attachmentCount`. Archived projects → 409 `PROJECT_ARCHIVED`. No restore UI.
11. **Activity feed:** two new verbs appended to `ACTIVITY_VERBS` — `attachment.added`, `attachment.removed` (the column is `text`, so no migration for the verb list) — with `changes = { fileName, sizeBytes }` only. `activitySentence.ts` and `en.json` gain the sentences ("Marco attached report.pdf to GEN-12", "Marco removed report.pdf from GEN-12"); the existing FR-26 feed renders them with no other change.
12. **Cleanup:** hard-deleting a task (30-day purge) cascades `task_attachments` rows (`ON DELETE CASCADE`) and the purge job also unlinks each blob; deleting a project or workspace cascades the same way through tasks, and the job unlinks the orphaned blobs. The job logs counts only, never file names or contents.
13. **UI states:** section loading skeleton; empty "No attachments yet"; upload progress with `role="progressbar"` and a determinate value; client-side pre-checks of size and extension before sending (inline error, no request); server rejections toast the mapped `error.<CODE>` and leave the list unchanged; the header count updates optimistically and reverts on failure.
14. **NFR-07:** file bytes are never logged; request logs carry the attachment id and size only; the `Content-Disposition` file name is percent-encoded.

**Migration:** required — `task_attachments`: `id uuid pk`, `task_id uuid not null fk→tasks on delete cascade`, `workspace_id uuid not null`, `uploaded_by_id uuid not null`, `file_name text not null`, `mime_type text not null`, `size_bytes int not null`, `storage_key text not null unique`, `created_at timestamptz not null default now()`, `deleted_at timestamptz null`, index `(task_id, created_at)`; plus env `UPLOADS_DIR` and error codes `ATTACHMENT_TOO_LARGE`, `ATTACHMENT_TYPE_NOT_ALLOWED`, `ATTACHMENT_LIMIT_REACHED`.

**Edge cases & existing-system dependencies**
- Two tabs uploading the 10th and 11th file concurrently: the count check and insert run in one transaction with the task row locked (`SELECT … FOR UPDATE` on `tasks`), so the 11th gets 409 rather than both succeeding.
- A blob write that succeeds but whose row insert fails: the handler unlinks the blob in a `catch` so no orphan remains; a row insert that succeeds but whose blob write failed rolls the transaction back.
- A file with the right extension and a lying MIME (`report.pdf` containing an HTML page) is rejected by the magic-byte check.
- The purge job runs without the API: it unlinks blobs for the rows it is about to cascade-delete, then deletes the tasks in the same transaction ordering as today.
- P0 dependencies: `requireJsonContentType` (`plugins/security.ts`), Fastify `bodyLimit: 1 MB` (`server.ts`) → route-scoped override, `withTask('MEMBER')`/`withTask('VIEWER')`, `assertWorkspaceRole`, `PROJECT_ARCHIVED` check used by task edits, `activityService.record()`, `purgeSoftDeleted.ts`, `TaskDrawer` section order, `api/client.ts` `request()` is JSON-only → a separate `uploadAttachment()` FormData helper that still sends `X-CSRF-Token`.

---

### 2.6 FR-28 — WIP limits per column

**User stories**
- As a PM, I want to cap how many cards sit in a column so the team sees overload before it happens.
- As a team member, I want the board to warn me when a column is full but never stop me moving a card.
- As an Owner/Admin, I want to set or clear a limit per column per project.

**Acceptance criteria (testable)**
1. New table `project_wip_limits (project_id, status, limit)` with primary key `(project_id, status)` and a CHECK `limit BETWEEN 1 AND 999`. A missing row means "no limit".
2. **Configuration is Owner/Admin only** (`project:update` capability). The S9 column header overflow menu gains "Set WIP limit…" (rendered only when `permissions.can('project:update')` and the project is not archived), opening a small dialog with a number input (1–999), **Save**, and **Remove limit**. `PUT /projects/:projectId/wip-limits` (`withProject('ADMIN')`) accepts `{ TODO?, IN_PROGRESS?, IN_REVIEW?, DONE? }` where each value is a number or `null` (remove); `0`, negatives, and non-integers → 400 `VALIDATION_FAILED`. It returns the full limits map.
3. `BoardColumnDto` gains `wipLimit: number | null`, read in the same board request (one extra `SELECT` of the project's limits). `board.int.test.ts`'s statement-budget assertion is raised from ≤ 12 to ≤ 13 with a comment — the only accepted P0 budget change in this batch.
4. **Soft limit — nothing is blocked.** Drag-and-drop, quick add, `POST /projects/:projectId/tasks`, `POST /tasks/:taskId/move`, and a status change via `PATCH /tasks/:taskId` all succeed when the target column is at or over its limit. No WIP error code exists.
5. **Visual states**, computed from the column `count` and `wipLimit`: `limit === null` → no chip; `count < limit` → neutral chip `count / limit`; `count === limit` → amber warning chip `count / limit` with the accessible label "In Progress: 5 of 5 (at WIP limit)"; `count > limit` → red error chip `count / limit` plus a 2 px accent on the column header, with the accessible label "In Progress: 7 of 5 (over WIP limit)". States are never conveyed by colour alone (text + icon + label).
6. The count used is the column `count` returned by the board (the filtered, non-deleted total), so an active filter can bring a column under its limit; when filters are active the chip carries a "filtered" suffix in its label so the number is not misread as the project total.
7. With swimlanes (FR-29) the chip appears **once per column header** and counts the whole column across all lanes — never per lane.
8. After a move, create, or delete that changes a column's count, the chip updates optimistically with the card through the existing cache-patch path (< 100 ms, NFR-02) and reconciles on settle.
9. Saving or removing a limit refreshes the board immediately without a reload (`['board', projectId]` prefix invalidation), toasts on success, and on failure keeps the dialog open with the entered value plus an error toast.
10. i18n + a11y: strings in `en.json` (`component.boardColumn.wip*`); the chip is **not** a live region (an announcement on every 15 s poll would be chatter); the warning text is part of the column header's accessible name.

**Migration:** required — `project_wip_limits` table (plus the shared constants `WIP_LIMIT_MIN = 1`, `WIP_LIMIT_MAX = 999`).

**Edge cases & existing-system dependencies**
- Lowering a limit below the current count: allowed; the column immediately renders the over state; nothing is moved or blocked.
- A card dragged into an over-limit column: the move persists, the card stays, the chip shows the new count (and the over state) — this is the core "warn, don't block" assertion.
- Filtering to one assignee drops the count under the limit: the chip shows the filtered count with the "filtered" suffix (AC6).
- P0/P1 dependencies: `boardService.getBoard` + `BoardColumnDto` (`packages/shared`), `board.int.test.ts` statement budget, `BoardColumn` header, `useBoard` cache patch, `ProjectDialog` is **not** used for this (the column menu is the entry point), `usePermissions().can('project:update')`.

---

### 2.7 FR-29 — Board swimlanes grouped by assignee or priority

**User stories**
- As a PM, I want the board grouped by assignee so I can see who is overloaded in one glance.
- As a team member, I want to group by priority so the urgent work stands out across all four columns.
- As any user, I want the grouping to survive a refresh and to combine with my filters.

**Acceptance criteria (testable)**
1. A "Group by" control in the S9 header (labeled select, options **None / Assignee / Priority**, default None). The choice lives in the URL as `?group=assignee` or `?group=priority`; absent or unrecognised = none. Every existing setter preserves `task`, the filter params, `view`, and `group`.
2. **Rendering:** with grouping on, the board renders a lane header row (lane label + task count) above each lane's four columns, and each column inside a lane is a droppable area scoped to `(lane, status)`. Lane order: assignee — sorted by display name (case-insensitive) with "Unassigned" last; priority — fixed descending `URGENT, HIGH, MEDIUM, LOW, NONE`. **Only lanes containing at least one task in the current board render**; when a filter yields zero tasks the existing "No tasks match" empty state replaces the lanes entirely (no empty lane frames, no "Unassigned" lane without tasks).
3. Lanes are derived **client-side** from the already-fetched `BoardDto` — no new endpoint, no server change, zero migration. Filters are applied server-side before lanes are computed, so filters and lanes always combine (with `?assignee=<id>` the only assignee lane is that person).
4. Column "Load more" loads the next page of the **whole column** (not per lane); the newly appended cards join their computed lane, and the column `count` / `nextCursor` stay the server's values.
5. **Drag within a lane:** a card can be dropped into another status column of the *same* lane (status change + rank), exactly as today. A drop outside its lane is not accepted: the card returns to its origin, **no API call is made**, and a polite live-region message says "Cards can't change group by dragging — open the task to change the assignee or priority". Reordering within a column inside a lane keeps the existing rank semantics.
6. `POST /tasks/:taskId/move` payloads are unchanged (`status`, neighbour ids) — no lane field is ever sent.
7. **FR-32 polling still works:** `mergePolledBoard` is unchanged and operates on columns; the lane view recomputes from the merged board. A poll must not collapse/expand lanes, reset lane scroll positions, or remount cards (the identity-preserving merge keeps `React.memo` cards stable).
8. WIP chips (FR-28) and the Viewer read-only banner are unaffected; a Viewer can switch grouping (it is a view preference, not a mutation) and can still use the keyboard "Move to…" menu inside a lane.
9. **NFR-02:** the lane model is built with `useMemo` keyed on the board object and the group value; cards stay keyed by task id; the optimistic-UI measurement (Alt+→ on the 90-card `General` board, **< 100 ms p95**) is re-run with `?group=assignee` and recorded, and an idle 15 s poll must still produce **0** card re-renders.
10. a11y: each lane is a `<section>` with an `aria-labelledby` heading; the four columns keep their existing headings and landmarks; the keyboard move path (`Alt+←/→`, "Move to…") works identically inside a lane and never changes the lane.
11. Responsive: at ≥ 768 px the four columns per lane lay out as today; below that the board scrolls horizontally inside the content area with no page-level overflow, and lane headers stay visible while scrolling horizontally.

**Migration:** none. (Shared constant `BOARD_GROUP_VALUES = ['assignee','priority']` only.)

**Edge cases & existing-system dependencies**
- A card whose assignee is removed from the workspace: P0 already unassigns on member removal, so the card lands in the "Unassigned" lane on the next board fetch.
- A lane whose only card is dragged to another column within the lane: the lane keeps existing (the card is still in the lane, different status). If a lane loses its last card (e.g. deleted), it disappears on the next board update.
- Filters + grouping + polling + WIP all active simultaneously: lanes recompute from the merged board, chips come from the server's counts, and nothing re-mounts.
- P0/P1 dependencies: `BoardView`, `BoardColumn`, `useBoardDnd` (sensor options must stay memoised — the NFR-02 fix), `TaskCard` (`memo`), `useBoardFilters` (URL param pattern to copy), `shouldSkipBoardPoll`, `mergePolledBoard`, `boardFilterKey`.

---

### 2.8 FR-30 — Keyboard shortcuts

**User stories**
- As a keyboard user, I want to create a task, jump to search, and discover shortcuts without reaching for the mouse.
- As anyone typing a comment or a task title, I want shortcuts to stay out of my way.
- As a new user, I want a shortcut cheat-sheet I can open and read.

**Acceptance criteria (testable)**
1. **`N`** (no modifiers) on the S9 board when `permissions.can('task:create')` and the project is not archived: triggers the same path as the header "New task" button (increments `newTaskSignal`), so the Todo column's quick-add input opens and receives focus. On the list view (FR-31) `N` does nothing; on any other screen `N` does nothing.
2. **`/`** (no modifiers) on any workspace screen: focuses the TopBar search field (`#board-search`) and selects its existing text; `preventDefault()` is called so Firefox's quick-find never opens. On S16 it focuses the same field.
3. **`?`** (Shift+/) on any workspace screen: opens the **Keyboard shortcuts** dialog listing every shortcut with a description — `N` New task, `/` Search, `?` Shortcut help, `Alt+←`/`Alt+→` Move card between columns, `Space`/`Enter` Lift a card, `Esc` Close — as a MUI `Dialog` with a focus trap; `Esc` closes it and focus returns to the element that had focus before.
4. **Guard — a shortcut never fires when**
   (a) the event target (or an ancestor) is an `input`, `textarea`, `select`, an element with `contenteditable`, or an element with `role="textbox" | "searchbox" | "combobox"`;
   (b) a modal surface is open — any MUI Dialog, Drawer, Menu, or Popover is in the DOM (S10 task drawer, board activity panel, notifications panel, confirm dialogs, shortcut help, filter menus);
   (c) `event.ctrlKey || event.metaKey || event.altKey` is true;
   (d) `event.defaultPrevented` is already true.
   Concretely: `?` inside a text field types a literal `?`; `N` inside the quick-add types `n`; `/` inside the comment composer types `/`.
5. **No conflict with existing shortcuts:** the card-level `Alt+←/→` move and `Space`/`Enter` lift (which only act when the card itself is the event target, per the P0 fix) are untouched; the global handler ignores events whose target is a task card or inside one.
6. **Implementation seam:** one `useGlobalShortcuts()` hook mounted once in `AppShell` (workspace routes only, so `/signin`, `/signup`, `/invites/:token`, `/forgot-password`, `/reset-password`, `/verify-email` are unaffected), backed by a pure, unit-testable `resolveShortcut(event, context)` in `apps/web/src/lib/keyboard.ts`.
7. **Discoverability:** the TopBar account menu gains a "Keyboard shortcuts" item that opens the same dialog, so mouse and screen-reader users can reach the help without the key.
8. i18n: dialog title, the two column headers, and every description live in `en.json` (`component.shortcuts.*`); the dialog uses a description list or table with proper headers.
9. **Tests:** unit tests for the guard (typing targets, modifier keys, open modal, card target), component tests for `N`, `/`, and `?` on the board, and an E2E assertion that typing `n` in the comment composer inserts text and does not open the quick-add.

**Migration:** none.

**Edge cases & existing-system dependencies**
- Focus on the page body (nothing focused) → all three work. Focus inside the TaskDrawer (a modal) → none fire.
- `N` on an archived project or as a Viewer: nothing happens and nothing is announced (there is no control to mirror).
- A non-Latin keyboard layout: the shortcuts match `event.key` (`'n'`, `'/'`, `'?'`) case-insensitively for `n`/`N`; no `event.code` matching, so a layout that cannot produce those characters simply has no shortcut (documented).
- P0/P1 dependencies: `AppShell`, `TopBar` (`BoardSearchField` `#board-search`), `BoardScreen` (`newTaskSignal`), `TaskCard.handleKeyDown` (`event.target !== event.currentTarget` guard), `useAnnouncer`/`LiveRegion`, MUI `Dialog`.

---

### 2.9 FR-31 — Task list (table) view per project

**User stories**
- As a PM, I want a table of every task in the project sorted by due date so I can plan the week.
- As a team member, I want the same filters I use on the board to work in the list.
- As a Viewer, I want to read the list without any edit affordances.

**Acceptance criteria (testable)**
1. The S9 header gains a view toggle (MUI `ToggleButtonGroup`, **Board** / **List**, `aria-pressed`), and the choice is persisted in the URL as `?view=list` on the **same route** (`/w/:slug/projects/:id/board?view=list`); absent = board. Toggling preserves `task`, the filter params, `group`, and `sort`/`dir`. Available to every role including Viewer and on archived projects.
2. The list view renders **S11** inside the same page frame (project title, read-only banner, the unchanged `FilterBar` above it) with the columns **Key · Title · Assignee · Priority · Due · Labels · Status**. Cells: key text; title; assignee avatar + display name (or "Unassigned"); priority chip; `DueDateChip` (overdue / due-today from FR-34's timezone logic); label chips (max 2 + "+N"); status chip.
3. **Sorting:** clicking a column header sorts by that column and toggles asc/desc. Sortable columns: **Due date**, **Priority**, **Title**, **Key**. State lives in the URL (`?sort=due&dir=asc`), is exposed with `aria-sort` on the `<th>`, and shows a direction indicator. With no `sort` the default is **board order** (`status` in board column order, then `rank`) so switching views does not reshuffle the list. Priority sorts by severity (URGENT highest); due-date sorts with `NULLS LAST` in both directions; ties break on `keyNumber`.
4. **Data:** `GET /projects/:projectId/tasks` is extended backward-compatibly — `status` becomes optional, and new `sort=board|due|priority|title|key` and `dir=asc|desc` params are added (invalid values → 400 `VALIDATION_FAILED`). When `status` is absent the endpoint returns a cross-column page; the filter params (`boardFiltersSchema`) are unchanged and apply identically. With `status` present and no `sort` the response is **identical to today's** (existing P0 tests untouched). The cursor stays opaque: for the `board` sort it remains the last card's `rank`; for the other sorts it is a base64 keyset of `(sortValue, id)`. Page size default `BOARD_PAGE` (50), max `BOARD_PAGE_MAX` (100).
5. **Pagination:** the table shows the first 50 rows with a "Load more" button below; the response carries `page.total` (a COUNT with the same filters) and the list view uses it for the FilterBar's `resultCount`.
6. **Interaction:** clicking a row, or its title button, opens the S10 TaskDrawer by setting `task=<id>` in the URL (same as the board). The row itself is not focusable; the title cell contains a real `<button>` with the accessible name "Open GEN-12: <title>", so keyboard and AT users get exactly one control per row. A Viewer gets the same read-only drawer.
7. **States mirror the board:** loading shows skeleton rows (never an empty table); empty shows "No tasks in this project yet" or "No tasks match" with "Clear filters"; error shows the retry panel; the archived and Viewer banners are unchanged.
8. **Live refresh:** the list query uses the same 15 s interval, `refetchIntervalInBackground: false`, and the same skip predicate as the board (`shouldSkipBoardPoll` — hidden / offline / dragging / mutating), with query key `['project-tasks', projectId, filterKey, sort, dir]`. `useTaskMutations` patches/invalidates the `['project-tasks', projectId]` prefix alongside `['board', projectId]`, so an edit made in the drawer shows in the list without a reload.
9. Same permission rules as the board: no inline editing, no drag, no bulk actions; the only write affordance is opening the drawer.
10. a11y: a real `<table>` with an accessible caption, `<th scope="col">` headers, sortable headers implemented as buttons inside the `<th>` (never a clickable `<th>` alone), 4.5:1 contrast, and horizontal scrolling inside the content area at 375–767 px with no page-level overflow. axe 0 serious/critical on S11.
11. i18n: headers, sort labels, and states in `en.json` (`screen.taskList.*`).

**Migration:** none. (Shared constants `TASK_SORTS = ['board','due','priority','title','key']`, `SORT_DIRS = ['asc','desc']`.)

**Edge cases & existing-system dependencies**
- Filters + sort + "Load more" together: the keyset cursor encodes the active sort, so a cursor taken under `sort=due` is rejected (400) if replayed under `sort=priority` — the client resets the cursor whenever `sort`/`dir`/filters change (new query key ⇒ fresh page 1).
- A task whose due date is cleared while the list is sorted by due date: it moves to the end (`NULLS LAST`) on the next refresh.
- 200-task project: the list view must not fetch all 200 rows at once (50 per page) and the board query must not be duplicated — the list view uses only the list query, the board view only the board query.
- P0/P1 dependencies: `listColumnQuerySchema` + `GET /projects/:projectId/tasks` (`board.routes.ts`), `boardService.listColumnPage`, `boardFiltersSchema`, `useBoardFilters`, `FilterBar`, `Chips.tsx` (`DueDateChip`, priority/status chips), `useTaskMutations` invalidation set, `shouldSkipBoardPoll`, `BoardScreen` header, `useBoard` `refetchInterval` pattern.

---

## 3. Cross-Feature & Existing-System Dependencies

| Structure / key | Used by | Required action |
|---|---|---|
| `EmailService` (`apps/api/src/services/email.ts`, `EMAIL_TRANSPORT=console|smtp|none`) | FR-22, FR-23 | Add `sendPasswordReset()` and `sendEmailVerification()`; keep the never-throw contract; `ConsoleEmailSender` prints the link; `SmtpEmailSender` still returns `sent:false` and must never change a 202/201 |
| `PUBLIC_ROUTES` allow-list (`middleware/authenticate.ts`) | FR-22, FR-23 | Add `POST /api/v1/auth/password/forgot`, `POST /api/v1/auth/password/reset`, `POST /api/v1/auth/email/verify`. CSRF is skipped automatically because `req.auth` is null |
| `requireJsonContentType` (`plugins/security.ts`) + Fastify `bodyLimit: 1 MB` (`server.ts`) | FR-27 | Multipart exception **on the upload route only**, plus a route-scoped `bodyLimit` of 10 MB + 64 KB |
| `env.ts` zod schema (fails fast at boot) | FR-22, FR-23, FR-27 | `EXPOSE_EMAIL_LINKS` (default = non-production; boot error if production + true), `PASSWORD_RESET_TTL_MIN = 30`, `EMAIL_VERIFICATION_TTL_H = 24`, `UPLOADS_DIR` |
| `users.email_verified_at` (existing column) | FR-23 | No new column; add `emailVerifiedAt` to `UserDto`/`toUserDto`; backfill existing rows in the migration |
| `sessions` + the 401 → `/signin?next=` handler | FR-22 | Bulk `revokedAt = now` inside the reset transaction; no new client code |
| `activityService.record()` + `ACTIVITY_VERBS` + `activitySentence.ts` + `en.json` | FR-27 | Two new verbs (`attachment.added`, `attachment.removed`); `verb` is `text`, so no schema change; the FR-26 feed renders them unchanged |
| `purgeSoftDeleted.ts` retention job | FR-24, FR-27 | Add a 90-day notification purge and blob unlinking for hard-deleted tasks/projects/workspaces |
| `commentService.create/update` + `CommentDto`/`toCommentDto` | FR-25 | Parse mentions, write `comment_mentions`, return `mentions[]`; keep `comment_count` and the `comment.created` activity row in the same transaction |
| `boardService.getBoard` + `BoardColumnDto` | FR-28 (data), FR-29/31 (client) | Add `wipLimit`; `board.int.test.ts` statement budget 12 → 13 (documented, the only accepted P0 budget change) |
| `listColumnQuerySchema` / `GET /projects/:projectId/tasks` | FR-31 | `status` optional + `sort`/`dir`; the `status`-only path must stay byte-identical |
| `useTaskMutations` (patches the `['board', projectId]` prefix) | FR-28, FR-29, FR-31 | Also patch/invalidate `['project-tasks', projectId]`; keep the synchronous patch-before-cancel ordering from the NFR-02 fix |
| `shouldSkipBoardPoll` / `mergePolledBoard` / `boardQueryKey` (`useBoard.ts`) | FR-29, FR-31 | Reused unchanged; the list view reuses the skip predicate; lanes recompute from the merged board |
| `TopBar` (account menu, `BoardSearchField` `#board-search`) | FR-24, FR-30 | Bell + badge, "Keyboard shortcuts" menu item, search field focus target |
| `AppShell` | FR-23, FR-30 | Verification banner, `useGlobalShortcuts()` mount point |
| `BoardScreen` / `BoardView` / `BoardColumn` / `useBoardDnd` / `TaskCard` | FR-28, FR-29, FR-31 | View toggle, group-by control, lane-scoped droppables, WIP chip in the column header; `TaskCard` `memo` + memoised dnd sensors from the NFR-02 fix must be preserved |
| `TaskDrawer` section order (Labels → **Attachments** → Comments → Activity) | FR-27 | New section; the existing optimistic field editing is untouched |
| `CommentComposer` / `CommentThread` inline editor | FR-25 | Mention picker (combobox) on both entry points |
| Query keys | all | New: `['project-tasks', projectId, filterKey, sort, dir]`, `['workspace', workspaceId, 'notifications']`, `['workspace', workspaceId, 'notifications', 'unread-count']`, `['task', taskId, 'attachments']`; existing `['board', …]`, `['task', …]`, `['workspace', …, 'members']`, `['me']` unchanged |
| Test suite (167 unit/component, 190 int, 15 E2E, axe 0) | all | New tests only; no P0/P1 assertion relaxed except the documented board SQL budget |

---

## 4. Non-Functional & Accessibility Constraints

- **NFR-06 i18n:** every new string (S3, S11, S15, the verification banner, WIP chips, mention picker, attachment section, shortcut dialog, four notification sentences, two attachment activity sentences, five new `error.*` keys) lives in `en.json` with no string concatenation; sentences are built with i18next interpolation and plural forms where counts appear.
- **NFR-07 security & logging:** password-reset and verification tokens are stored only as SHA-256 hashes and never appear in request logs (pino `redact` gains `*.token`, `*.devResetUrl`, `req.query.token`); comment bodies are never logged or copied into `activity_logs`; attachment bytes are never logged, and `Content-Disposition` file names are percent-encoded. The **only** place a raw token is ever emitted is the dev console transport and the `devResetUrl` field gated by `EXPOSE_EMAIL_LINKS` (boot-blocked in production).
- **NFR-03 / NFR-08 accessibility & browser support:** every new dialog, menu, drawer, and listbox traps focus and restores it on close; the mention picker is a proper combobox; the list view is a real table with `aria-sort`; the notification badge's accessible name includes the visible count; the shortcut dialog is reachable by mouse; no new shortcut fires while typing. Everything used (`FormData`, `fetch` + `Blob`, `<input type="file">`, `Intl`) is supported by the last-2-versions matrix and iOS Safari 16+; no polyfills.
- **NFR-02 performance:** `GET /projects/:id/board` < 300 ms p95 with the extra WIP `SELECT`; the new list endpoint < 300 ms p95 on the 200-task seed; optimistic UI < 100 ms p95 with swimlanes and WIP chips; the 15 s board poll and the 30 s badge poll produce **0** card re-renders and are paused when the tab is hidden; the upload request is off the board path entirely.
- **NFR-05 data integrity:** notification, mention, and attachment writes happen inside the existing mutation transactions; a failed blob write rolls back the attachment row and a failed row insert unlinks the blob; concurrent 10th/11th uploads serialise on the task row; mark-as-read and WIP-limit edits roll back cleanly on failure.
- **NFR-01 security:** server-side type/size/count validation, magic-byte sniffing, storage keys generated (never user-derived) with a resolved-path containment assertion, auth-gated downloads with 404 for non-members, rate limits on the new public auth endpoints, and no account-existence signal from forgot-password.

---

## 5. Out of Scope for This Batch (Deferred)

- **Deferred P2 requirements (unchanged):** FR-35 WebSocket/SSE live presence & push sync (polling remains the mechanism), FR-36 automation rules, FR-37 public share links, FR-38 Slack/webhook/ICS integrations, FR-39 multi-assignee / subtasks / custom columns, FR-40 data export & account deletion.
- **Account:** email address change, in-app password change from S14 (reset is email-only), 2FA, SSO/SAML, account deletion, session/device management UI.
- **Email:** real SMTP delivery (`SmtpEmailSender` stays `sent:false`), HTML templates, bounce/complaint handling, deliverability guarantees, reminder emails for unverified accounts, verification gates on any action.
- **Notifications:** web push / desktop notifications, per-type mute or notification preferences, per-task subscriptions, digest emails, real-time delivery, notification for label/due-date/priority changes beyond the four types, user-deletable notifications, cross-workspace inbox.
- **Mentions:** comment threading/replies, markdown or rich-text rendering, `@channel`/`@here`/`@everyone`, mentioning non-members by email, mention autocomplete in the task description or title, editing an existing mention's target.
- **Attachments:** virus scanning (no AV engine in this batch — compensating controls are the allow-list, magic-byte sniffing, `Content-Disposition`, `nosniff` and no inline rendering of documents), thumbnails/transcoding, PDF or Office previews, versioning, drag-and-drop upload zone, paste-from-clipboard, upload by URL, per-file comments, storage quotas beyond 10 files/task, S3/object storage (the `StorageService` seam is prepared for it).
- **WIP limits:** hard blocking, limits per lane or per assignee, WIP history/charts, alerts or notifications on breach, limits on a per-user basis.
- **Swimlanes:** grouping by label, status, or a custom field; server-side persistence of a preferred grouping; dragging a card to change its lane (assignee/priority); per-lane "Load more".
- **Keyboard shortcuts:** remapping/customisation, chord sequences, a shortcut hint overlay on the board, mobile gesture equivalents.
- **List view:** inline editing, bulk selection/actions, column chooser, CSV export, grouping in the list, custom page size, saved views.
- **General:** project-level permissions (all workspace members still see all projects), custom statuses/columns, cross-project list or dashboard.

---

## 6. Open Questions / Decisions (Recommended Defaults)

| # | Question | Recommended default (proceed unless overruled by team-lead / Architect) |
|---|---|---|
| PQ1 | How is a reset/verification link surfaced when the email transport is console-only? | `ConsoleEmailSender` prints the link (dev-only delivery channel) **and** the API returns `data.devResetUrl` only when `EXPOSE_EMAIL_LINKS` is true (resolved default = `NODE_ENV !== 'production'`; boot fails in production if true). S3 renders it in a "Development only" note. Field absent when the flag is false. |
| PQ2 | Does a password reset sign the user in or revoke sessions? | **Neither sign-in nor keep-alive: revoke every session of that user** (`revokedAt = now`) in the reset transaction, set no cookie, return `{ok:true}`, and send the user to `/signin?reset=1`. Other devices fall into the existing 401 redirect. |
| PQ3 | Token storage, TTL and reuse rules | One `email_tokens` table with `purpose`; SHA-256 hash only; single-use via `usedAt`; reset TTL **30 min**, verification TTL **24 h**; issuing a new token of the same purpose marks older unused ones used; unknown/expired/used all map to one error code (`RESET_TOKEN_INVALID` / `VERIFICATION_TOKEN_INVALID`) — no enumeration. |
| PQ4 | Are existing accounts unverified after the migration? | **No — backfill `email_verified_at = created_at`** for all existing rows so P0/P1 seeded accounts and E2E fixtures are never prompted. Only accounts created after the migration start unverified. |
| PQ5 | How is an unverified user prompted, and can they be blocked? | Slim `role="status"` banner in `AppShell` ("Verify your email…" + Resend + Dismiss, dismissible per browser session), plus an Email row with status and Resend on S14. **Never blocks** any route or action; resend limited to 3/hour/user. |
| PQ6 | How is "due soon" triggered? | **Lazily on read** — `GET /notifications` / `unread-count` upsert rows for the caller's assigned, not-done, non-deleted tasks whose due date is today or tomorrow in the caller's timezone, deduped by `due_soon:<taskId>:<dueDate>`, capped at 50 per call. No scheduler, no cron. |
| PQ7 | How are notifications delivered and where does the center live? | No push. Badge polls `unread-count` every **30 s** while visible and online (`refetchIntervalInBackground: false`), plus refetch on focus/visibility return. The center is an overlay `Drawer` from the TopBar bell — **no new route**. |
| PQ8 | Notification types, self-suppression and precedence | `ASSIGNED`, `COMMENT_ON_MY_TASK`, `MENTIONED`, `DUE_SOON`. `actor === recipient` never notifies. For one comment, `MENTIONED` supersedes `COMMENT_ON_MY_TASK` for the same recipient (one row, never two). Comment **edits** do not notify (only newly added mentions on edit, PQ11). |
| PQ9 | Notification retention and deleted tasks | Purge rows older than **90 days** in the existing `purgeSoftDeleted` job. Notifications whose task is soft-deleted are **filtered out of list/unread responses** (rows kept, so a task restore brings them back). No user-facing delete. |
| PQ10 | Mention syntax and how mentions are stored | Picker inserts the literal `@Display Name`; the **server parses at write time** (longest-name-first, case-insensitive, word-boundary) against the task workspace's current members and stores `comment_mentions` rows. `CommentDto.mentions` returns the resolved summaries for highlighting. Non-member `@text` is inert. Cap 10 mentions per comment (extras stay as text, no error). |
| PQ11 | Do mentions added by editing a comment notify? | **Yes, only the newly added users** (diff against the existing mention rows). Removed mentions do not retract an already-sent notification; an edit with an unchanged mention set notifies nobody. |
| PQ12 | Upload transport, storage seam and limits | `@fastify/multipart` on the upload route only (single `file` field, route `bodyLimit` 10 MB + 64 KB, `requireJsonContentType` exception for that route, CSRF header still required). `StorageService` + `LocalDiskStorage` under `UPLOADS_DIR` (default `apps/api/var/uploads`); `storageKey = attachments/<workspaceId>/<uuid>`, never user-derived, resolved-path containment asserted. 10 MB/file, 10 files/task. |
| PQ13 | File type policy and virus scanning | Strict allow-list of extension + MIME pairs (png/jpeg/gif/webp, pdf, docx/xlsx/pptx, txt/csv/md, zip) with magic-byte verification; svg/html/js/executables and legacy doc/xls/ppt rejected with 415. **No AV scanner in this batch**; compensating controls are the allow-list, sniffing, `Content-Disposition: attachment` for non-images, `nosniff`, and no inline rendering of documents. |
| PQ14 | Attachment delete rule, activity and cleanup | Uploader or Owner/Admin soft-deletes (row `deletedAt`, blob unlinked best-effort, download then 404s); two new activity verbs `attachment.added` / `attachment.removed` with `{fileName, sizeBytes}` only; task/project/workspace hard-delete cascades the rows and the purge job unlinks the blobs. |
| PQ15 | Where WIP limits live, who sets them, and do they block? | New `project_wip_limits (project_id, status, limit)` table, 1–999, missing row = unlimited; configured by **Owner/Admin** from the column header menu; `BoardColumnDto.wipLimit` read in the board request (SQL budget 12 → 13); **soft** — warns at and over the limit, never blocks a drag, create, move, or status change. Chip counts the whole column (never per lane) and shows a "filtered" suffix when filters are active. |
| PQ16 | Swimlane persistence, empty lanes, and cross-lane drag | Grouping is a URL param (`?group=assignee|priority`, absent = none), computed client-side from the filtered board. Only lanes with ≥ 1 task render ("Unassigned" only when it has tasks); no empty lane frames. Drag may change status **within** a lane; dropping outside the lane is refused locally (no API call) with a polite live-region message — the lane is grouping only, never a mutation target. |
| PQ17 | Exact shortcut list, scope and guard | `N` — S9 board only, with `task:create`, opens the Todo quick-add (same path as the "New task" button); `/` — any workspace screen, focuses the TopBar search; `?` — any workspace screen, opens the shortcut help dialog. All disabled while typing (input/textarea/select/contenteditable/textbox roles), while any modal surface is open, with any modifier key, or when `defaultPrevented`. No conflict with the existing `Alt+←/→` move and `Space`/`Enter` lift. |
| PQ18 | List view persistence, endpoint, default sort and pagination | `?view=list` on the same board route (no new route), sharing `FilterBar` and the URL filters. Extend `GET /projects/:projectId/tasks` backward-compatibly: `status` optional, `sort=board|due|priority|title|key`, `dir=asc|desc`, opaque keyset cursor, 50/page, `page.total` for the result count. Default sort = **board order** (`status`, `rank`); priority sorts by severity, due date with `NULLS LAST`; row click opens S10 via `?task=`; same 15 s poll cadence and skip predicate as the board. |
