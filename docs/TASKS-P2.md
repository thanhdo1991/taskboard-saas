# P2 Implementation Tasks (PT2-01 … PT2-35)

Companion to `docs/ARCHITECTURE-P2.md` (authoritative contracts, DTOs, sequences and code-level rules). Read §1 (decisions D1–D22) and §5 (backend design) before starting; every task below references the sections it implements.

**Non-negotiables:** zero regression of P0/P1 behaviour, permissions, NFR-02 (< 100 ms optimistic UI p95) and existing tests. The only permitted P0 changes are the two reviewed allowances — **A1** the board SQL budget 12→13 (`apps/api/tests/board.int.test.ts`) and **A2** `page.total` on the cross-project list page.

---

## Execution & Shared-File Notes for the Engineer

**Build order**
- After any edit under `packages/shared/src/`, run `npm run build -w packages/shared` before API typecheck/tests (`npm run typecheck` at root already builds shared first). Web resolves `@ttb/shared` from source; the API resolves `packages/shared/dist`.
- `npm run db:migrate` is `prisma migrate deploy`. Apply `0002` to **both** `ttb` (dev) and `ttb_test` (tests). `npm run test:int` also re-applies `0001_init` + `0002` through `runMigrations()`, which is idempotent.
- After `schema.prisma` changes run `npm run db:generate` before any typecheck.

**Files touched by more than one task — run these in the listed order**
| File | Tasks | Rule |
|---|---|---|
| `packages/shared/src/{enums,limits,errors,types/api}.ts` | PT2-01 | single owner |
| `packages/shared/src/{schemas,utils,index}` | PT2-02 | single owner (PT2-01 must land first — schemas import the new constants) |
| `apps/api/src/services/authService.ts`, `routes/auth.routes.ts` | PT2-06 → PT2-07 | PT2-06 adds forgot/reset; PT2-07 adds verify/resend + `signUp` token. Do not reorder. |
| `apps/api/src/services/commentService.ts` | PT2-10 → PT2-11 | PT2-10 adds `COMMENT_ON_MY_TASK`; PT2-11 adds mentions + `MENTIONED` + `position`. |
| `apps/api/src/services/boardService.ts` | PT2-20 → PT2-21 | PT2-20 adds `wipLimit`; PT2-21 adds `listTasksPage`. |
| `apps/api/src/routes/index.ts` | PT2-12 → PT2-20 → PT2-30 | each adds one `await scope.register(...)` line; merge all three |
| `apps/api/src/jobs/purgeSoftDeleted.ts` | PT2-12 → PT2-31 | PT2-12 adds notification retention; PT2-31 adds the blob sweep |
| `apps/web/src/components/board/BoardColumn.tsx` | PT2-23 → PT2-25 | PT2-23 adds lane props; PT2-25 adds the WIP chip + menu |
| `apps/web/src/components/board/BoardView.tsx` | PT2-23 | single owner |
| `apps/web/src/screens/BoardScreen.tsx` | PT2-24 → PT2-26 → PT2-27 | view toggle (PT2-24), list branch (PT2-26), `ttb:new-task` listener (PT2-27) |
| `apps/web/src/components/layout/TopBar.tsx` | PT2-17 → PT2-27 | bell (PT2-17), "Keyboard shortcuts" item (PT2-27) |
| `apps/web/src/components/layout/AppShell.tsx` | PT2-15 → PT2-27 | banner (PT2-15), `useGlobalShortcuts` + dialog (PT2-27) |
| `apps/web/src/components/task/TaskDrawer.tsx` | PT2-33 | single owner |
| `apps/web/src/components/task/CommentThread.tsx` | PT2-18 | single owner (mentions only; the P1 edit/delete logic must not change) |
| `apps/web/src/hooks/useComments.ts` | PT2-18 | single owner (`mentions: []` on the optimistic literals) |
| `apps/web/src/hooks/useBoardFilters.ts` | PT2-24 | single owner (`view`, `group`, `sort`, `dir`) |
| `apps/web/src/api/tasks.api.ts` | PT2-26 | single owner |
| `apps/web/src/i18n/en.json` | PT2-14, 15, 17, 18, 25, 27, 33 | **disjoint top-level sub-objects** under `component.*` / `screen.*`; never overwrite another task's sub-object — merge them all. `error.*` gets 5 new keys in PT2-14. |
| `apps/web/src/test/fixtures.ts`, `apps/web/src/test/msw/handlers.ts` | **PT2-14 only** | one owner for the baseline mocks; later test tasks override locally with `server.use(...)` |

**Lint / formatting**
- `npm run lint` must stay **0 errors / 0 warnings**: no unused imports or vars (prefix intentionally-unused destructured values with `_`), `prefer-const` everywhere, no `any` leaks (the API uses `unknown` + narrow casts, as in the P0/P1 code).
- Prettier: 2 spaces, single quotes, trailing commas, 100 columns (`.prettierrc.json`). Run `npm run format` if unsure.
- **No hard-coded UI copy** — every string goes through `t('…')` and lives in `en.json` (NFR-06). Interpolate with i18next `{{var}}`; use `_one` / `_other` for counts.
- Never log a token, a password, a comment body or attachment bytes (NFR-07).

**Test infra**
- Integration tests need PostgreSQL: `docker compose up -d db`, then `npm run test:int` (`DATABASE_URL_TEST` defaults to `postgresql://ttb:ttb@localhost:5432/ttb_test`). Follow the existing harness: `createTestContext()`, `signUpUser`, `createWorkspaceFor`, `createTaskFor`, `addMember`, `beforeEach(truncateAll)`, `beforeAll(runMigrations)`.
- Web tests use `renderWithProviders` (`src/test/utils/renderWithProviders.tsx`) and MSW `server.use(...)`.
- `truncateAll()` clears `rate_limit_counters`, so the new rate limits do not leak between integration tests. E2E does **not** truncate — that is why `RATE_LIMIT_RESET_IP_PER_15MIN` is raised in `e2e/playwright.config.ts` (PT2-34).

**Estimated total effort:** ~86 h (production code ≈ 52 h, tests ≈ 26 h, E2E + gate ≈ 8 h).

---

## Batch 1 — Shared Contracts, Migration, API Infrastructure

### PT2-01 — Shared enums, limits, error codes and DTO types
- **FR:** all (cross-cutting) — FR-22, 23, 24, 25, 27, 28, 31
- **Depends on:** —
- **Files:** M `packages/shared/src/constants/enums.ts` · M `packages/shared/src/constants/limits.ts` · M `packages/shared/src/constants/errors.ts` · M `packages/shared/src/types/api.ts`
- **Implementation**
  - `enums.ts`: add `EMAIL_TOKEN_PURPOSES`/`EmailTokenPurpose`, `NOTIFICATION_TYPES`/`NotificationType`, `BOARD_GROUP_VALUES`/`BoardGroup`, `TASK_SORTS`/`TaskSort`, `SORT_DIRS`/`SortDir` exactly as ARCHITECTURE-P2 §3.2 (frozen arrays, `as const`, exported types). Append `'attachment.added'`, `'attachment.removed'` to `ACTIVITY_VERBS` and `'attachment'` to `ACTIVITY_ENTITY_TYPES`. Do **not** reorder any existing array — `TASK_STATUSES` *is* the board column order and the SQL `ORDER BY status` relies on the enum declaration order (D21).
  - `limits.ts`: append the block from §3.1 verbatim (values must match the PRD: 30 min, 24 h, 3/hour, 20/50, 90 days, 30 000 ms, 50, 10, 10 MB, 10, 255, 1..999).
  - `errors.ts`: append the five codes from §3.3 at the **end** of `ERROR_CODES` and add their `DEFAULT_ERROR_MESSAGES` entries (the record is exhaustive — a missing key is a type error).
  - `types/api.ts`: add `emailVerifiedAt: IsoDate | null` to `UserDto`, `wipLimit: number | null` to `BoardColumnDto`, `mentions: UserSummary[]` to `CommentDto`; add `ForgotPasswordResponse`, `EmailVerifyResponse`, `NotificationDto`, `UnreadCountDto`, `AttachmentDto`, `AttachmentUploadResponse`, `AttachmentDeleteResponse`, `WipLimitsDto = Record<TaskStatus, number | null>`, `TaskListPageInfo`, `TaskListPage` with the doc comments from §3.4 (`NotificationDto.taskId` non-null only when the task is live; `actor` never carries an email).
- **Acceptance**
  - `npm run build -w packages/shared` passes.
  - `grep` confirms no existing array order changed.
  - Typecheck of `apps/api` and `apps/web` will fail until later tasks — that is expected and transient within this batch; the shared package itself must compile cleanly.

### PT2-02 — Shared Zod schemas, mention scanner and shared unit tests
- **FR:** FR-22, 23, 24, 25, 28, 31
- **Depends on:** PT2-01
- **Files:** M `packages/shared/src/schemas/auth.ts` · N `packages/shared/src/schemas/notification.ts` · M `packages/shared/src/schemas/project.ts` · M `packages/shared/src/schemas/task.ts` · N `packages/shared/src/utils/mentions.ts` · M `packages/shared/src/index.ts` · N `packages/shared/src/utils/mentions.test.ts` · N `packages/shared/src/schemas/notification.test.ts` · M `packages/shared/src/schemas/task.test.ts`
- **Implementation**
  - `schemas/auth.ts`: `forgotPasswordSchema = z.object({ email: emailSchema })`, `resetPasswordSchema = z.object({ token: z.string().trim().min(16).max(256), password: passwordSchema })`, `verifyEmailSchema = z.object({ token: … })` + their `z.infer` types. Reuse the existing `emailSchema`/`passwordSchema` — do not redefine the policy.
  - `schemas/notification.ts` (new): `notificationListQuerySchema` per §3.5 (`cursor` preprocessed, `limit` default 20 / max 50 inside the `z.preprocess`, matching `activityListQuerySchema`).
  - `schemas/project.ts`: `wipLimitsSchema` per §3.5 — each of the four statuses is `number().int().min(1).max(999).nullable().optional()`, plus `.refine(v => Object.keys(v).length > 0)`. `0`, negatives, floats and non-numbers must fail with a readable message.
  - `schemas/task.ts`: extend `listColumnQuerySchema` **in place** — `status` becomes `z.preprocess(emptyToUndefined, z.enum(TASK_STATUSES).optional())`, add `sort`/`dir` with the whitelists, raise `cursor` max to 512. Keep `boardFiltersSchema` untouched.
  - `utils/mentions.ts` (new): `foldMentionText`, `resolveMentions`, `splitMentionSegments` per §3.6 and the algorithm in §5.3. Implement with plain index/length comparison — **never build a `RegExp` from a display name**. Word boundary = `/[\p{L}\p{N}_]/u`. Advance `i = end` after a match. Cap at `options.limit ?? MENTIONS_PER_COMMENT`. `splitMentionSegments` returns `{ text }` / `{ text, userId }` segments covering the whole input (so newlines and unresolved text are preserved verbatim).
  - `index.ts`: `export * from './schemas/notification';` and `export * from './utils/mentions';`.
  - Tests: cover every edge case listed in §9.1 (`utils/mentions.test.ts`, `schemas/notification.test.ts`, and new cases in `schemas/task.test.ts` for optional `status`, `sort`/`dir` validation, the 512 cursor, and `wipLimitsSchema` rejections).
- **Acceptance**
  - `npm run build -w packages/shared && npm run test -w packages/shared` pass.
  - The mention tests assert: `resolveMentions('@Linh Nguyen hi', [{Linh},{Linh Nguyen}])` yields **one** match for `Linh Nguyen`; `'@Linh hi'` yields `Linh`; `'a@Linh.com'` yields none; `'@Linh,'` yields `Linh`; `'@Linhx'` yields none; self is excluded; 12 distinct mentions yield 10; `splitMentionSegments` round-trips the input string exactly.

### PT2-03 — Prisma schema, `0002` migration, seed and test-DB helper
- **FR:** FR-22, 23, 24, 25, 27, 28
- **Depends on:** PT2-01
- **Files:** M `apps/api/prisma/schema.prisma` · N `apps/api/prisma/migrations/0002_p2_account_notifications_attachments/migration.sql` · M `apps/api/prisma/seed.ts` · M `apps/api/tests/helpers/db.ts`
- **Implementation**
  - `schema.prisma`: add the five models from §2.1 verbatim (`snake_case @@map`, `gen_random_uuid()`, `@db.Timestamptz(6)`, the listed indexes) and the additive back-relations (`User.emailTokens/notifications/notifiedBy/mentions/attachments`, `Workspace.notifications`, `Task.notifications/attachments`, `Comment.mentions`, `Project.wipLimits`). `ProjectWipLimit.status` is the existing `TaskStatus` enum; `limit` is `Int`. `CommentMention` has `position Int @default(0)`. Do not touch any existing column.
  - `migration.sql`: `CREATE TABLE` × 5 with the exact column names/types/FKs (`email_tokens.user_id` → users CASCADE; `notifications.workspace_id` → workspaces CASCADE, `user_id` → users CASCADE, `actor_id` → users SET NULL, `task_id` → tasks SET NULL; `comment_mentions` → comments CASCADE + users; `task_attachments.task_id` → tasks CASCADE; `project_wip_limits.project_id` → projects CASCADE), then the `CREATE INDEX` statements matching the Prisma `@@index` maps, then the five hand-written statements from §2.2 (3 CHECKs, the partial unique index, the `users.email_verified_at` backfill). No `;` inside string literals, `--` comments only.
  - `seed.ts`: add the five `deleteMany()` calls to `truncateEverything()` (notifications, commentMentions, taskAttachments, projectWipLimits, emailTokens — before the tables they reference); set `emailVerifiedAt: new Date()` on every seeded user; after the `General` project is created insert `IN_PROGRESS → 5` and `IN_REVIEW → 5` WIP rows; extend the console summary line.
  - `tests/helpers/db.ts`: prepend the five tables to `TABLES`; change `runMigrations()` to loop over `['0001_init', '0002_p2_account_notifications_attachments']` keeping the existing read/split/`isAlreadyExistsError` logic.
- **Acceptance**
  - `npm run db:generate` succeeds.
  - `npm run db:migrate` applies cleanly to `ttb` **and** to `ttb_test` (run it with `DATABASE_URL` pointing at each).
  - `npm run test:int` still passes with **no** test changes beyond `db.ts` (proves the migration and truncate helper are complete).
  - `npm run db:seed` completes and prints the new summary line; `psql -c "select count(*) from users where email_verified_at is null"` returns 0.

### PT2-04 — API infrastructure: env, multipart, config, redaction, content-type exemption
- **FR:** FR-22, 23, 27 (cross-cutting)
- **Depends on:** PT2-01
- **Files:** M `apps/api/src/env.ts` · M `apps/api/src/server.ts` · M `apps/api/src/plugins/security.ts` · M `apps/api/src/types/fastify.d.ts` · M `apps/api/src/main.ts` · M `apps/api/.env.example` · M `.gitignore`
- **Implementation**
  - `env.ts`: add `EXPOSE_EMAIL_LINKS: z.enum(['true','false']).optional()`, `UPLOADS_DIR: z.string().min(1).default(resolve(__dirname, '..', 'var', 'uploads'))`, `RATE_LIMIT_RESET_IP_PER_15MIN: z.coerce.number().int().min(1).default(10)`. After `safeParse` succeeds, resolve `EXPOSE_EMAIL_LINKS` to `parsed.data.EXPOSE_EMAIL_LINKS === undefined ? parsed.data.NODE_ENV !== 'production' : parsed.data.EXPOSE_EMAIL_LINKS === 'true'`; if `NODE_ENV === 'production'` and it resolves true, **throw** a readable error in `parseEnv()` (same style as the existing issues list). Export `EXPOSE_EMAIL_LINKS` (boolean), `UPLOADS_DIR`.
  - `server.ts`: add `exposeEmailLinks?: boolean` to `BuildServerOptions`; resolve `options.exposeEmailLinks ?? EXPOSE_EMAIL_LINKS`; `app.decorate('ttbConfig', { exposeEmailLinks })`. Register `@fastify/multipart` (add `"@fastify/multipart": "^9.0.3"` to `apps/api/package.json` dependencies) right after `securityPlugin` with `{ limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, parts: 2 } }`. Add `'*.devResetUrl'` and `'req.query.token'` to the pino `redact.paths` (`'*.token'` is already there).
  - `plugins/security.ts`: add `MULTIPART_ROUTES = [{ method: 'POST', pattern: /^\/api\/v1\/tasks\/[0-9a-fA-F-]{36}\/attachments$/ }]` and `export function isMultipartRoute(method, url)` (strip the query string first, same shape as `isPublicRoute`); at the top of `requireJsonContentType`, after the `BODY_METHODS` check, `if (isMultipartRoute(req.method, req.url)) return;`. Nothing else changes — every other route with a form body still gets 415.
  - `types/fastify.d.ts`: add `ttbConfig: { exposeEmailLinks: boolean }` to `FastifyInstance`.
  - `main.ts`: call `await storage.ensureRoot()` after env validation (import from `services/storage`; if PT2-29 has not landed yet, add the call in PT2-29 instead — keep exactly one of the two).
  - `.env.example`: document the three new variables with comments (including "must be false in production"). `.gitignore`: add `apps/api/var/`.
- **Acceptance**
  - `npm run typecheck` passes for `apps/api` (the `storage` import may temporarily be the only unresolved one — resolve it by doing this task's `main.ts` edit together with PT2-29, or by landing the `ensureRoot()` call there).
  - `EXPOSE_EMAIL_LINKS=true NODE_ENV=production node -e "require('./apps/api/dist/env')"` (after a build) throws a readable boot error.
  - A request with `Content-Type: multipart/form-data` to any route **other than** the upload route still returns 415 `VALIDATION_FAILED` (existing `auth.int.test.ts` CSRF/content-type tests stay green).

---

## Batch 2 — Backend FR-22 / FR-23 (Account)

### PT2-05 — `emailTokenService` + `EmailService` extensions + public route allow-list
- **FR:** FR-22 (AC3, AC8), FR-23 (AC2)
- **Depends on:** PT2-02, PT2-03
- **Files:** N `apps/api/src/services/emailTokenService.ts` · M `apps/api/src/services/email.ts` · M `apps/api/src/middleware/authenticate.ts`
- **Implementation**
  - `emailTokenService.ts`: `issueToken(tx, { userId, purpose, ttlMs })` and `consumeToken(tx, { tokenHash, purpose, now? })` exactly as §5.1. `issueToken` first runs `tx.emailToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } })` (supersede), then `randomToken(32)` + `sha256Hex` + `create`. `consumeToken` returns `{ ok: false, reason }` for `NOT_FOUND | USED | EXPIRED` and uses the conditional `updateMany({ where: { id, usedAt: null } })` with `count === 0 ⇒ USED` for the concurrent double-submit. **Never return or log the raw token from `consumeToken`.**
  - `email.ts`: extend the `EmailService` interface with `sendPasswordReset` and `sendEmailVerification`; implement both on `ConsoleEmailSender` (print `[email:console] to=… subject="…"` + the text), `SmtpEmailSender` (returns `{ sent: false, reason: 'smtp transport is not configured in P0' }`) and `NoopEmailSender` (`{ sent: false, reason: 'email transport disabled' }`). Add `buildPasswordResetEmail({ to, resetUrl, ttlMinutes })` and `buildEmailVerificationEmail({ to, verifyUrl, ttlHours })` with the exact subject lines and body copy from §5.1 (single-use + expiry + "ignore this email if you did not ask"). The never-throw contract is unchanged.
  - `authenticate.ts`: add the three `PUBLIC_ROUTES` entries from §5.1 (`POST /api/v1/auth/password/forgot`, `/password/reset`, `/email/verify`). `POST /auth/email/resend` stays authenticated.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - No `console.log`/`req.log` call anywhere contains a raw token (grep).
  - `EmailService` implementations all satisfy the interface (typecheck) and none of them can reject (each body is inside `try/catch` or returns a literal).

### PT2-06 — `authService` forgot/reset + the two public routes
- **FR:** FR-22 (AC2–AC7), NFR-01, NFR-07
- **Depends on:** PT2-05
- **Files:** M `apps/api/src/services/authService.ts` · M `apps/api/src/routes/auth.routes.ts`
- **Implementation**
  - `authService`: add `resetAccountKey(email)` → `` `reset:acct:${sha256Hex(email.toLowerCase())}` ``; `requestPasswordReset(prisma, { email })` → look up the lowercased email, `{ rawToken: null }` when unknown, otherwise `withTransaction` → `issueToken(…, 'PASSWORD_RESET', PASSWORD_RESET_TTL_MIN * 60_000)` → `{ rawToken }`. `resetPassword(prisma, { token, password })` → `withTransaction`: `consumeToken(sha256Hex(token))`; `!ok ⇒ throw new AppError('RESET_TOKEN_INVALID', 400)`; `hashPassword(password)`; `tx.user.update({ passwordHash })`; `tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })`. No `record()`, no cookie, no logging of the token or password.
  - `auth.routes.ts`: `POST /auth/password/forgot` with `preHandler: [ipLimit, resetIpLimit, resetAccountLimit]` (windowSec 900 / limit `env.RATE_LIMIT_RESET_IP_PER_15MIN`, and windowSec 3600 / limit `RESET_ACCOUNT_LIMIT_PER_HOUR`, key from `req.body.email` guarded with `typeof === 'string'`). Handler: `parseWith(forgotPasswordSchema, req.body)` → `requestPasswordReset` → if `rawToken`, build `resetUrl = ${env.WEB_ORIGIN}/reset-password?token=${rawToken}` and `try { await emailService.sendPasswordReset(...) } catch { /* ignore */ }` → `reply.status(202).send({ data: { ok: true, ...(devResetUrl ? { devResetUrl } : {}) } })` where `devResetUrl = rawToken && app.ttbConfig.exposeEmailLinks ? resetUrl : undefined`. **The body must not branch on account existence.**
  - `POST /auth/password/reset` with `preHandler: [ipLimit, resetIpLimit]`: `parseWith(resetPasswordSchema, req.body)` (a policy failure throws 400 `VALIDATION_FAILED` **before** the service runs, so the token is untouched) → `resetPassword` → `return { data: { ok: true } }` (200, no `setAuthCookies`).
- **Acceptance**
  - `npm run typecheck -w apps/api` passes; `npm run lint` clean.
  - Manual/`inject` check: unknown email → 202 `{ data: { ok: true } }`; known email with `exposeEmailLinks` off → identical body, no `devResetUrl`; with it on → `devResetUrl` present and the raw token is nowhere in `email_tokens` (only `token_hash`).

### PT2-07 — `authService` verify/resend + signup token + `UserDto.emailVerifiedAt`
- **FR:** FR-23 (AC1–AC3, AC7), FR-22 (AC5 cookie behaviour)
- **Depends on:** PT2-06
- **Files:** M `apps/api/src/services/authService.ts` · M `apps/api/src/routes/auth.routes.ts`
- **Implementation**
  - `toUserDto`: add `emailVerifiedAt: user.emailVerifiedAt ? toIsoUtc(user.emailVerifiedAt) : null`.
  - `signUp`: inside the existing `withTransaction`, after `tx.user.create` and before `createSession`, `const issued = await issueToken(tx, { userId: user.id, purpose: 'EMAIL_VERIFICATION', ttlMs: EMAIL_VERIFICATION_TTL_H * 3_600_000 })`; return `{ user, ...bundle, verificationToken: issued.rawToken }`. The response shape stays `{ data: { user } }` (201 + cookies).
  - `verifyEmail(prisma, { token })`: `withTransaction` → `consumeToken(sha256Hex(token), 'EMAIL_VERIFICATION')` → `!ok ⇒ throw new AppError('VERIFICATION_TOKEN_INVALID', 400)`; read the user; `emailVerifiedAt === null` → `update({ emailVerifiedAt: new Date() })`; return `toUserDto(updated)`. The token is consumed even when the account is already verified.
  - `resendVerificationEmail(prisma, { userId })`: read the user; `emailVerifiedAt !== null` → `{ sent: false }`; otherwise `withTransaction` → `issueToken(…, 'EMAIL_VERIFICATION', 24 h)` → `{ sent: true, rawToken }`.
  - `auth.routes.ts`: `POST /auth/email/verify` (public) → `parseWith(verifyEmailSchema, req.body)` → `{ data: { verified: true, user } }`. `POST /auth/email/resend` with `preHandler: [resendLimit]` (key `verify:user:${requireAuth(req).userId}`, windowSec 3600, limit `VERIFY_RESEND_PER_HOUR`) → `reply.status(202).send({ data: { ok: true } })`. Send the signup verification email from the `POST /auth/signup` handler **after** `signUp` resolves, inside `try { await emailService.sendEmailVerification(...) } catch { /* ignore */ }` so a transport result can never change the 201; same for the resend handler when `sent` is true.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - Signup response contains `user.emailVerifiedAt: null`; `GET /auth/me` after a verify returns a non-null ISO string; a second verify with the same token is 400 `VERIFICATION_TOKEN_INVALID`.
  - Resend for an already-verified account is a 202 no-op and issues no token row.

### PT2-08 — Integration tests: FR-22 and FR-23
- **FR:** FR-22 (AC1–AC8, PG1), FR-23 (AC1–AC9, PG2 partial)
- **Depends on:** PT2-06, PT2-07
- **Files:** N `apps/api/tests/auth.password.int.test.ts` · M `apps/api/tests/auth.int.test.ts`
- **Implementation** — follow `auth.int.test.ts`'s harness (`beforeAll(runMigrations)`, `beforeEach(truncateAll)`). Cases:
  - forgot: unknown email → 202 `{ data: { ok: true } }` with **no** `devResetUrl`; known email with `buildServer({ exposeEmailLinks: false })` → byte-identical body and no `devResetUrl` key (assert `'devResetUrl' in data === false`); known email with the flag on → `devResetUrl` present and `new URL(devResetUrl).searchParams.get('token')` is a non-empty raw token; the `email_tokens` row stores `sha256Hex(raw)` and **not** the raw token (assert the raw token is not a substring of any column and not in the response of the *other* cases); a transport that returns `sent:false` still yields the same 202; 4 forgot calls for the same email → the 4th is 429 with `retryAfterSec`/`Retry-After`; unknown emails are counted too (the limit does not leak existence — 4 calls with an unknown address also hit 429).
  - reset: valid token → 200, no `Set-Cookie` header, the new password signs in, the old one is 401; **all** sessions of that user are revoked (a second `TestClient` holding an older session gets 401 on its next request); the token is single-use (second call → 400 `RESET_TOKEN_INVALID`); expired (`UPDATE email_tokens SET expires_at = now() - interval '1 minute'`) → 400; unknown → 400; issuing a second token invalidates the first; a password of 7 chars → 400 `VALIDATION_FAILED` **and** the same token still resets successfully afterwards.
  - concurrency: `Promise.all` of 3 resets with the same valid token → exactly one 200, the others 400.
  - verify: signup creates one `EMAIL_VERIFICATION` row; `POST /auth/email/verify` → 200 with `user.emailVerifiedAt` set; reuse → 400; already verified + a fresh valid token → 200 idempotent with the original timestamp preserved; resend 4× → 429.
  - `auth.int.test.ts`: assert `emailVerifiedAt` is `null` right after signup and non-null after verifying; `/auth/me` returns it.
- **Acceptance**
  - `npm run test:int` passes for the whole suite (all 190 existing tests plus the new ones).
  - No test asserts on a raw token being present anywhere it should not be (grep the file for `console`).

---

## Batch 3 — Backend FR-24 / FR-25 (Notifications & Mentions)

### PT2-09 — `notificationService` (writer, lazy due-soon, reads, mark-read)
- **FR:** FR-24 (AC1, AC3–AC6, AC12), NFR-05
- **Depends on:** PT2-03
- **Files:** N `apps/api/src/services/notificationService.ts`
- **Implementation** — implement §5.2 verbatim: `notify(tx, event)` (self-suppression first, then `tx.notification.create`), private `ensureDueSoon(prisma, { workspaceId, userId, timezone })` (`todayInTimezone` + `addDaysToDateOnly`, `task.findMany` with `assigneeId`, `deletedAt: null`, `status: { not: 'DONE' }`, `dueDate: { in: [today, tomorrow] }`, `take: DUE_SOON_MAX_PER_CALL`, then one `notification.createMany({ data, skipDuplicates: true })` with `dedupeKey = \`due_soon:${taskId}:${toDateOnly(dueDate)}\`` and `actorId: null`), `list(...)` (call `ensureDueSoon` first; `where` with `OR: [{ taskId: null }, { task: { deletedAt: null } }]`; `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`; `take: limit + 1`; `cursor: { id }, skip: 1`; `include` actor + task(+project name); DTO mapping with `taskId` non-null only when the task is live), `unreadCount(...)` (same `where` + `readAt: null`), `markRead(...)` (404 for a foreign/unknown id, idempotent when already read), `markAllRead(...)`.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - By inspection: `list` and `unreadCount` both call `ensureDueSoon`; `notify` returns early when `recipientUserId === actorUserId`; no `select` anywhere includes `email`.

### PT2-10 — Fan-out wiring in `taskService` and `commentService`
- **FR:** FR-24 (AC2, AC3, AC4), FR-25 (AC7 precedence)
- **Depends on:** PT2-09
- **Files:** M `apps/api/src/services/taskService.ts` · M `apps/api/src/services/commentService.ts`
- **Implementation**
  - `taskService.create`: after `tx.task.create`, `if (task.assigneeId) await notify(tx, { workspaceId: project.workspaceId, recipientUserId: task.assigneeId, actorUserId: actorId, type: 'ASSIGNED', taskId: task.id, projectId: project.id })`.
  - `taskService.update`: inside the existing `if (input.assigneeId !== undefined && input.assigneeId !== current.assigneeId)` branch, after `data.assigneeId = input.assigneeId`, add `if (input.assigneeId) await notify(tx, { … type: 'ASSIGNED' … })`. Unassigning (`input.assigneeId === null`) creates nothing. Do not notify on any other field change, and do not notify from `move`.
  - `commentService.create`: after the `comment.create` and before `record()`, add the `COMMENT_ON_MY_TASK` block — `if (task.assigneeId) await notify(tx, { workspaceId: task.workspaceId, recipientUserId: task.assigneeId, actorUserId: actorId, type: 'COMMENT_ON_MY_TASK', taskId: task.id, commentId: comment.id, projectId: task.projectId })`. PT2-11 will add the mention precedence; keep this block isolated on its own lines so PT2-11 can wrap it in `!mentionedIds.has(...)`.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes; `npm run test:int` still green (no existing test asserts notification counts).
  - A failed mutation leaves no notification (the `notify` calls are inside the same `withTransaction`).

### PT2-11 — Mention resolution in `commentService` (create / update / list / remove)
- **FR:** FR-25 (AC3–AC10), FR-24 (AC2, AC4)
- **Depends on:** PT2-10
- **Files:** M `apps/api/src/services/commentService.ts`
- **Implementation**
  - `toCommentDto`: accept `mentions?: Array<{ mentionedUserId: string; user: { id; displayName; avatarColor } }>` and emit `mentions: deleted ? [] : (comment.mentions ?? []).map(m => toUserSummary(m.user))`. This is the single choke point — a soft-deleted comment always returns `[]`.
  - `list`: add `mentions: { include: { user: { select: { id: true, displayName: true, avatarColor: true } } }, orderBy: { position: 'asc' } }` to the `include`.
  - `create` (inside the existing tx): `members = await tx.membership.findMany({ where: { workspaceId: task.workspaceId }, select: { userId: true, user: { select: { displayName: true } } } })`; `matches = resolveMentions(body, members.map(m => ({ userId: m.userId, displayName: m.user.displayName })), { limit: MENTIONS_PER_COMMENT, excludeUserId: actorId })`; `if (matches.length) await tx.commentMention.createMany({ data: matches.map((m, index) => ({ commentId: comment.id, mentionedUserId: m.userId, position: index })), skipDuplicates: true })`; then `notify(tx, { type: 'MENTIONED', … commentId: comment.id })` for each match; then wrap the PT2-10 assignee block in `const mentionedIds = new Set(matches.map(m => m.userId)); if (task.assigneeId && !mentionedIds.has(task.assigneeId)) { … }` (AC7 precedence); finally build the returned DTO from the in-memory matches (no extra query).
  - `update` (inside the existing tx, after the conditional `updateMany`): read the existing rows; recompute `matches` from the new body; `added = matches.filter(m => !existingIds.has(m.userId))` → notify **only** those; if the set changed, `deleteMany({ where: { commentId } })` then `createMany` with fresh `position` values; if it did not change, write nothing and notify nobody. Re-read with `include: { author, mentions }` and return `{ comment: toCommentDto(fresh) }`.
  - `remove`: unchanged except that the DTO now returns `mentions: []`; mention rows are kept and no notification is retracted.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - Manual check via `inject`: `@Display Name` in a comment produces one `comment_mentions` row, one `MENTIONED` notification, and no `COMMENT_ON_MY_TASK` for an assignee who was also mentioned.

### PT2-12 — Notification routes, registration and 90-day retention
- **FR:** FR-24 (AC6, AC12, AC13)
- **Depends on:** PT2-09
- **Files:** N `apps/api/src/routes/notifications.routes.ts` · M `apps/api/src/routes/index.ts` · M `apps/api/src/jobs/purgeSoftDeleted.ts`
- **Implementation**
  - `notifications.routes.ts`: four routes per §4.1 — `GET /workspaces/:workspaceId/notifications` (`withWorkspace('VIEWER')`, `parseWith(notificationListQuerySchema, queryOf(req))`, `requireWorkspaceId(req)`, the caller's timezone via `app.prisma.user.findUnique({ select: { timezone: true } })` + `timezoneOf`, return `{ data: items, page: { nextCursor, limit } }`), `GET …/unread-count` → `{ data: { unreadCount } }`, `PATCH …/:notificationId/read` → `reply.status(204).send()`, `POST …/read-all` → `reply.status(204).send()`. All four use `requireAuth(req).userId`.
  - `routes/index.ts`: `await scope.register(notificationsRoutes);` next to `activityRoutes`.
  - `jobs/purgeSoftDeleted.ts`: `const notifications = await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000) } } })`; add `notifications: number` to `PurgeResult` and to the CLI log line (counts only).
- **Acceptance**
  - `npm run typecheck -w apps/api` passes; `npm run lint` clean.
  - `GET /workspaces/<foreign>/notifications` → 404; the four routes appear in the matrix in PT2-13.

### PT2-13 — Integration tests: FR-24 and FR-25
- **FR:** FR-24 (AC2–AC13), FR-25 (AC3–AC11)
- **Depends on:** PT2-11, PT2-12
- **Files:** N `apps/api/tests/notifications.int.test.ts` · M `apps/api/tests/comments.int.test.ts` · M `apps/api/tests/permissions.matrix.int.test.ts`
- **Implementation**
  - `notifications.int.test.ts`: every case in §9.2 for FR-24 — `ASSIGNED` on create and on reassignment; unassign creates nothing; `COMMENT_ON_MY_TASK` only with an assignee; `MENTIONED` supersedes it (exactly one row per recipient); self-suppression for all four types; **no row when the mutation fails** (trigger a 403/409 and assert the count is unchanged); due-soon for today and tomorrow in `Asia/Ho_Chi_Minh` vs `UTC` boundaries; two consecutive reads insert only once (dedupe); a moved due date produces a second row; a DONE or soft-deleted task produces none; 60 due tasks insert at most 50; list excludes a soft-deleted task's rows while the rows still exist; `unread-count` matches the filtered set; mark-read idempotent 204; foreign / other-workspace / unknown id → 404; read-all zeroes it; a removed member gets 404; `purgeSoftDeleted(prisma, new Date(Date.now() + 91*86400000))` deletes only the old rows.
  - `comments.int.test.ts`: add a mentions `describe` — `mentions` present and ordered by first appearance on list/create/update; `[]` on a soft-deleted comment; a non-member `@text` resolves to nothing and the text stays; 11 mentions → 10 rows and no error; an edit adding one mention notifies only that user; an unchanged set notifies nobody; removing a mention does not retract the notification; a Viewer mentioned receives `MENTIONED` but a forged `POST /tasks/:id/comments` is still 403.
  - `permissions.matrix.int.test.ts`: add `Fixture` fields needed for the new rows (`notificationId` created for the member, `attachmentId` uploaded by the member) inside `buildFixture()`, and add the CASES listed in §9.2. The multipart upload row needs the `TestClient.postMultipart` helper — if PT2-31 has not landed yet, add the helper here and let PT2-31 reuse it (single owner: whoever lands first).
- **Acceptance**
  - `npm run test:int` passes for the whole suite; every new matrix row passes for all four roles and the stranger-404 path.

---

## Batch 4 — Web FR-22 / FR-23 (Account)

### PT2-14 — Web auth API, S3 forgot/reset screens, sign-in link, base test mocks
- **FR:** FR-22 (AC1, AC4, AC6, AC9)
- **Depends on:** PT2-02
- **Files:** M `apps/web/src/api/auth.api.ts` · N `apps/web/src/screens/ForgotPasswordScreen.tsx` · N `apps/web/src/screens/ResetPasswordScreen.tsx` · M `apps/web/src/screens/SignInScreen.tsx` · M `apps/web/src/routes.tsx` · M `apps/web/src/i18n/en.json` · M `apps/web/src/test/fixtures.ts` · M `apps/web/src/test/msw/handlers.ts`
- **Implementation**
  - `auth.api.ts`: `forgotPassword(email): Promise<ForgotPasswordResponse>` → `POST /auth/password/forgot`; `resetPassword(token, password): Promise<{ ok: true }>` → `POST /auth/password/reset`.
  - `ForgotPasswordScreen.tsx` (S3): `react-hook-form` + `zodResolver(forgotPasswordSchema)`; labeled `type="email" autoComplete="email"` field with `aria-describedby` error wiring; submit disabled while empty or pending; on success render the sent state plus, when `devResetUrl` is present, a `role="note"` block titled with `screen.forgotPassword.devNote` and a copyable link (`<a href={devResetUrl}>` + a Copy button); 429 shows `screen.forgotPassword.tooMany` with `Math.max(1, Math.ceil(retryAfterSec / 60))` minutes; back-to-sign-in link. Focus the email field on mount.
  - `ResetPasswordScreen.tsx`: read `token` from `useSearchParams()`; missing → invalid state (`screen.resetPassword.invalidTitle` / `invalidBody`) with a link to `/forgot-password`; otherwise password + confirm with the same strength hint the sign-up screen uses, client-side match validation, submit disabled while empty/pending/mismatched; `RESET_TOKEN_INVALID` → the invalid state; `VALIDATION_FAILED` → field errors from `error.issues`; success → `navigate('/signin?reset=1', { replace: true })`.
  - `SignInScreen.tsx`: add the "Forgot password?" link under the form (`screen.signIn.forgotPassword`) and, when `searchParams.get('reset') === '1'`, a success banner (`screen.signIn.resetSuccess`).
  - `routes.tsx`: add `/forgot-password` and `/reset-password` wrapped in `RequireAnonymous` (PT2-15 adds `/verify-email`).
  - `en.json`: add `screen.forgotPassword.*`, `screen.resetPassword.*`, `screen.signIn.forgotPassword`, `screen.signIn.resetSuccess` and the five `error.*` keys. Do **not** touch any existing key.
  - `fixtures.ts` (**single owner for the batch**): add `emailVerifiedAt: '2025-01-01T09:00:00.000Z'` to `userFixture`; `wipLimit: null` to all four `boardFixture` columns; `mentions: []` to `commentsFixture`; add `notificationsFixture: NotificationDto[]` and `attachmentsFixture: AttachmentDto[]` for later tasks.
  - `handlers.ts` (single owner): defaults for `POST /auth/password/forgot` (`{ data: { ok: true } }`), `POST /auth/password/reset` (`{ data: { ok: true } }`), `POST /auth/email/verify`, `POST /auth/email/resend`, `GET /workspaces/:id/notifications` (empty page), `GET …/unread-count` (`{ data: { unreadCount: 0 } }`), `PATCH …/:id/read` (204), `POST …/read-all` (204), `GET/PUT /projects/:id/wip-limits`, `GET/POST /tasks/:id/attachments` (empty list / echo), `DELETE /attachments/:id`, `GET /attachments/:id/download` (a tiny binary response), and `GET /projects/:id/tasks` (cross-column page with `page.total`).
- **Acceptance**
  - `npm run typecheck -w apps/web` passes and the existing web tests still pass (the fixture fields are required by the new DTO types).
  - The five `error.*` keys exist and every new screen string resolves through `t()` (no literal copy in the JSX).

### PT2-15 — Web FR-23: verification screen, banner, profile row
- **FR:** FR-23 (AC4–AC8, AC10)
- **Depends on:** PT2-14
- **Files:** M `apps/web/src/api/auth.api.ts` · N `apps/web/src/screens/VerifyEmailScreen.tsx` · N `apps/web/src/components/layout/VerifyEmailBanner.tsx` · N `apps/web/src/hooks/useVerification.ts` · M `apps/web/src/components/layout/AppShell.tsx` · M `apps/web/src/components/settings/ProfileSettings.tsx` · M `apps/web/src/screens/ProfileScreen.tsx` · M `apps/web/src/routes.tsx` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `auth.api.ts`: `verifyEmail(token): Promise<EmailVerifyResponse>`, `resendVerification(): Promise<{ ok: true }>`.
  - `VerifyEmailScreen.tsx`: public route (no guard, so it works on another device). Reads `token`; missing → invalid state. On mount call `verifyEmail` once (guard against a double call with a ref — React 18 StrictMode double-invokes effects). Success → "Email verified" + CTA (`goToWorkspace` when `useAuth().isAuthenticated`, `signIn` otherwise). When the verified user is the current user, `queryClient.invalidateQueries({ queryKey: ['me'] })` so the banner disappears. Failure → the invalid state pointing at the resend path.
  - `VerifyEmailBanner.tsx`: renders nothing when `user.emailVerifiedAt !== null`, when the route is `/verify-email`, or when dismissed. Otherwise a slim `role="status"` row under the TopBar with the message (`component.verifyBanner.message`, interpolating the email), a Resend button and a Dismiss button (both with accessible names). Dismissal is stored in `sessionStorage` under `ttb:verify-banner-dismissed` and is cleared on sign-out (so it reappears after a full sign-out/sign-in) — read `useAuth()`'s sign-out path or clear it in `signOut`.
  - `useVerification.ts`: `useResendVerification()` mutation with `mutationKey: BOARD_MUTATION_KEY`; on 429 exposes `retryAfterSec`; toasts on other errors.
  - `AppShell.tsx`: render `<VerifyEmailBanner />` between `<TopBar />` and the offline banner. It is a flex child, so `h-screen`/`overflow-hidden` layout is unaffected.
  - `ProfileSettings.tsx`: add an "Email" row — the read-only address, a status chip (`Verified` / `Not verified`), and the "Resend verification email" button (hidden when verified, disabled while pending or throttled with the remaining minutes). `ProfileScreen.tsx` wires the handler.
  - `routes.tsx`: add `/verify-email` **without** a guard.
  - `en.json`: `screen.verifyEmail.*`, `component.verifyBanner.*`, `component.profileSettings.email*`.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - A user with `emailVerifiedAt: null` sees the banner on `/w/:slug/projects`; dismissing it hides it for the session; `/verify-email?token=x` renders without a session.
  - Nothing in the codebase gates a route, button or API call on `emailVerifiedAt` (grep).

### PT2-16 — Web tests: FR-22 and FR-23
- **FR:** FR-22 (AC1, AC4, AC6), FR-23 (AC4–AC8, AC10)
- **Depends on:** PT2-15
- **Files:** N `apps/web/src/test/ForgotPasswordScreen.test.tsx` · N `apps/web/src/test/ResetPasswordScreen.test.tsx` · N `apps/web/src/test/VerifyEmailBanner.test.tsx`
- **Implementation** — the cases listed in §9.3 for these three suites. Use `renderWithProviders` with `router={{ initialEntries: [...] }}`; override endpoints with `server.use(...)`; seed the role via the `role` option.
- **Acceptance**
  - `npm run test -w apps/web -- ForgotPasswordScreen ResetPasswordScreen VerifyEmailBanner` passes deterministically (real timers; no `userEvent` timer hangs).

---

## Batch 5 — Web FR-24 / FR-25 (Notifications & Mentions)

### PT2-17 — Notification bell, panel and TopBar wiring
- **FR:** FR-24 (AC7–AC11, AC13)
- **Depends on:** PT2-14
- **Files:** N `apps/web/src/api/notifications.api.ts` · N `apps/web/src/hooks/useNotifications.ts` · N `apps/web/src/components/notifications/NotificationBell.tsx` · N `apps/web/src/components/notifications/NotificationPanel.tsx` · N `apps/web/src/components/notifications/NotificationRow.tsx` · M `apps/web/src/components/layout/TopBar.tsx` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `notifications.api.ts`: `listNotifications(workspaceId, { cursor, limit })` → `apiFetchPage<NotificationDto>`; `getUnreadCount(workspaceId)` → `apiFetch<UnreadCountDto>`; `markNotificationRead(workspaceId, id)` → `apiFetchVoid` PATCH; `markAllNotificationsRead(workspaceId)` → `apiFetchVoid` POST.
  - `useNotifications.ts`: `notificationsQueryKey(workspaceId)` = `['workspace', workspaceId, 'notifications']`, `unreadCountQueryKey(workspaceId)` = `[...notificationsQueryKey, 'unread-count']`; `useNotifications` (`useInfiniteQuery`, `initialPageParam: undefined`, `getNextPageParam: (last) => last.page.nextCursor ?? undefined`, `enabled: Boolean(workspaceId)`); `useUnreadCount` (`refetchInterval: NOTIFICATION_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false`, `enabled: Boolean(workspaceId) && !document.hidden && navigator.onLine !== false`, plus `visibilitychange`/`focus`/`online` listeners that refetch — copy `useBoard`'s listener pattern, do **not** reuse `shouldSkipBoardPoll` because a pending board mutation must not suppress the badge); `useMarkRead` / `useMarkAllRead` with `mutationKey: BOARD_MUTATION_KEY` and optimistic updates (decrement the unread count, flip the row's `readAt` in the infinite pages, restore both snapshots in `onError` + toast).
  - `NotificationBell.tsx`: MUI `Badge` (`badgeContent={count}`, `max={99}`, `invisible={count === 0}`) on an `IconButton` with `aria-label={t('component.notifications.bellWithCount', { count })}` — the visible count must be inside the accessible name (axe `label-content-name-mismatch`).
  - `NotificationPanel.tsx`: right `Drawer` 420 px (`PaperProps={{ style: { width: 420, maxWidth: '100%' } }}`), header `Notifications` + "Mark all as read", day-grouped list (Today / Yesterday / date via `formatInstantInTimezone`), skeleton rows while loading (never the empty message), `"You're all caught up"` when empty, inline `ErrorPanel` on an initial error, "Load more" that toasts on failure and keeps loaded rows. Row click marks read and navigates to `/w/${slug}/projects/${projectId}/board?task=${taskId}` when `taskId` is non-null (closing the panel first). A row for a notification with `taskId === null` renders the sentence without a link.
  - `NotificationRow.tsx`: avatar (or nothing when `actor` is null), one i18n sentence per type (`component.notifications.types.*`, with `{{actor}}`/`{{task}}`/`{{when}}`), a relative timestamp, an unread dot, and an always-visible "Mark as read" button (not hover-only).
  - `TopBar.tsx`: the bell immediately **left** of the account avatar; it owns the panel's `open` state (or receives it from `AppShell` — keep it local to `TopBar`, the panel is rendered as a sibling of the `Menu`). `useWorkspace().workspaceId` supplies the id; outside a workspace route (e.g. `/settings/profile`) render the bell only when a workspace id exists.
  - `en.json`: `component.notifications.*` (see §6.10).
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - The badge poll and the board poll are independent query keys; `useUnreadCount` never has `refetchIntervalInBackground: true`.

### PT2-18 — Mention picker, mention rendering and composer/thread integration
- **FR:** FR-25 (AC1, AC2, AC6, AC12)
- **Depends on:** PT2-14
- **Files:** N `apps/web/src/components/task/MentionPicker.tsx` · N `apps/web/src/components/task/MentionText.tsx` · M `apps/web/src/components/task/CommentComposer.tsx` · M `apps/web/src/components/task/CommentThread.tsx` · M `apps/web/src/hooks/useComments.ts` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `MentionText.tsx`: `{ body, mentions }` → `splitMentionSegments(body, mentions)` from `@ttb/shared`; resolved segments become `<span className="rounded bg-brand-tint px-0.5 font-medium text-brand-dark">` (not a link); plain segments keep the surrounding text. The wrapper keeps `whitespace-pre-wrap break-words`.
  - `MentionPicker.tsx`: ARIA combobox (`role="combobox"`, `aria-expanded`, `aria-activedescendant`, `aria-controls`, `role="listbox"` + `role="option"` rows with avatar + display name + role). Props per §6.3. Cap 8 visible with scrolling, `↑`/`↓`/`Enter`/`Tab`/`Esc` per §6.8; zero matches renders `component.comments.mentionNoResults` and inserts nothing.
  - `CommentComposer.tsx`: track the caret (`onSelect`/`onKeyUp`) and detect an active `@query` before it; when active render `MentionPicker` anchored under the field and set `aria-expanded`/`aria-activedescendant` on the input; picking a member replaces the `@query` fragment with `@Display Name ` and restores the caret after the inserted text. Exclude the current user (`useAuth().user.id`) from the candidate list from `useMembers(workspaceId)`. Announce the match count through the existing polite live region.
  - `CommentThread.tsx`: (a) render each comment body through `MentionText` instead of the plain `<p>`; (b) give the inline editor the same picker (extract the caret/query logic into a small hook or duplicate the minimal wiring — do **not** touch the existing edit/delete/Esc/focus logic).
  - `useComments.ts`: add `mentions: []` to both optimistic `CommentDto` literals (the `useAddComment` temp comment and the `useDeleteComment` placeholder).
  - `en.json`: `component.comments.mentionHint`, `mentionNoResults`, `mentionListLabel`, `mentionOption`, `mentionAnnounced_one` / `mentionAnnounced_other`.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes and the existing `CommentThread.test.tsx` still passes (it must not need new assertions to go green).
  - Keyboard-only: typing `@`, arrowing and pressing Enter inserts the mention without a mouse.

### PT2-19 — Web tests: FR-24 and FR-25
- **FR:** FR-24 (AC8–AC11), FR-25 (AC2, AC6, AC12)
- **Depends on:** PT2-17, PT2-18
- **Files:** N `apps/web/src/test/NotificationPanel.test.tsx` · N `apps/web/src/test/useNotifications.test.tsx` · N `apps/web/src/test/MentionPicker.test.tsx` · M `apps/web/src/test/CommentThread.test.tsx`
- **Implementation** — the cases in §9.3. For the polling suite use `vi.useFakeTimers()` and assert zero MSW requests while `document.hidden` (override `Object.defineProperty(document, 'hidden', { value: true, configurable: true })` and restore it in `afterEach`).
- **Acceptance**
  - `npm run test -w apps/web` passes; no existing assertion in `CommentThread.test.tsx` is weakened.

---

## Batch 6 — Backend FR-28 / FR-31 (Board Productivity)

### PT2-20 — WIP limits backend + `BoardColumnDto.wipLimit` + budget allowance
- **FR:** FR-28 (AC1–AC4), FR-27 n/a
- **Depends on:** PT2-03
- **Files:** N `apps/api/src/services/wipLimitService.ts` · N `apps/api/src/routes/wipLimits.routes.ts` · M `apps/api/src/services/boardService.ts` · M `apps/api/src/routes/index.ts` · M `apps/api/tests/board.int.test.ts`
- **Implementation**
  - `wipLimitService.ts`: `getLimits(prisma, projectId)` (one `findMany`, folded over a `{ TODO: null, IN_PROGRESS: null, IN_REVIEW: null, DONE: null }` base) and `setLimits(prisma, { project, input })` (`assertNotArchived(project)` then, in one `withTransaction`, `deleteMany` for `null` values and `upsert` for numbers keyed on the composite `projectId_status`, then return `getLimits`).
  - `wipLimits.routes.ts`: `GET /projects/:projectId/wip-limits` (`withProject('VIEWER')`) → `{ data: await getLimits(...) }`; `PUT` (`withProject('ADMIN')`) with `parseWith(wipLimitsSchema, req.body)` → `{ data }`. Register in `routes/index.ts`.
  - `boardService.getBoard`: add the single `projectWipLimit.findMany({ where: { projectId }, select: { status: true, limit: true } })` and set `wipLimit: wipByStatus.get(status) ?? null` on each pushed column. Nothing else in `getBoard` changes; `count` stays the filtered, non-deleted total.
  - `board.int.test.ts`: update the comment block (lines 189–194), the test title (195), the seeding loop bound (196) and the assertion (223) from 12 to 13, with a comment naming the extra `SELECT` (**allowance A1**). **Change nothing else in this file.**
- **Acceptance**
  - `npm run typecheck -w apps/api` passes; `npm run test:int -- board` passes with the 13 budget.
  - `GET /board` returns `wipLimit: null` for every column on a project with no limits and the configured numbers otherwise.

### PT2-21 — Task list backend: sort, keyset cursor, total
- **FR:** FR-31 (AC3–AC5)
- **Depends on:** PT2-20
- **Files:** M `apps/api/src/services/boardService.ts` · M `apps/api/src/routes/board.routes.ts`
- **Implementation**
  - `boardService.listTasksPage(prisma, params)` per §5.6: reuse `buildTaskWhere`; the per-sort `orderBy` + keyset predicate table; `statusesAfter(s)` / `prioritiesAfter(v, dir)` built from `TASK_STATUSES` / `TASK_PRIORITIES` (no `gt` on enums); cursor = `base64url(JSON.stringify({ s, d, … }))`; decode and **reject with `ValidationError` when `s`/`d` do not match the request or the payload is malformed**; `take: limit + 1`; `total = await prisma.task.count({ where })`.
  - `routes/board.routes.ts`: keep the `listColumnPage` branch for `status` present with no `sort`/`sort === 'board'`, otherwise call `listTasksPage`; return `page.total` **only** in the second case (allowance A2). Keep the existing timezone lookup.
  - Leave `listColumnPage` byte-identical.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - `GET /projects/:id/tasks?status=TODO` returns a body with **no** `total` key; `GET /projects/:id/tasks?sort=due&dir=asc` returns one with `total`.
  - `GET /projects/:id/tasks?sort=bogus` → 400 `VALIDATION_FAILED`.

### PT2-22 — Integration tests: FR-28 and FR-31
- **FR:** FR-28 (AC1–AC4, AC7), FR-31 (AC3–AC5)
- **Depends on:** PT2-21
- **Files:** N `apps/api/tests/wipLimits.int.test.ts` · N `apps/api/tests/taskList.int.test.ts`
- **Implementation** — the cases in §9.2. For `taskList.int.test.ts` seed a mix: due dates on both sides of `null`, all five priorities, titles differing only by case, keys `GEN-2` / `GEN-10` (to prove the numeric key sort), and > 50 tasks for the pagination walk.
- **Acceptance**
  - `npm run test:int` passes; the cursor walk for every sort collects every task exactly once with no gaps.

---

## Batch 7 — Web FR-29 / FR-28 / FR-31 / FR-30

### PT2-23 — Swimlane model and lane-scoped rendering
- **FR:** FR-29 (AC2, AC3, AC4, AC9, AC10, AC11)
- **Depends on:** PT2-14
- **Files:** N `apps/web/src/lib/boardLanes.ts` · N `apps/web/src/components/board/Swimlane.tsx` · M `apps/web/src/components/board/BoardView.tsx` · M `apps/web/src/components/board/BoardColumn.tsx`
- **Implementation**
  - `boardLanes.ts`: `laneKeyOfTask(task, group)` → `task.assignees[0]?.id ?? 'unassigned'` for assignee, `task.priority` for priority; `buildLanes(board, group)` → `null` when `group` is null, otherwise one lane per non-empty group with the four columns filtered to that lane's tasks and the lane's own `count`; **each column keeps the server's `count`, `nextCursor`, `wipLimit`** (D19). Assignee lanes sorted by folded `displayName` with `Unassigned` last; priority lanes in the fixed `URGENT, HIGH, MEDIUM, LOW, NONE` order. Lane label: the member's display name, `component.boardColumn`… no — use `screen.board.laneUnassigned` for the unassigned lane and `common.priority.*` for priority lanes.
  - `Swimlane.tsx`: `<section aria-labelledby>` with an `<h2>`/`<h3>` heading carrying the label and the lane count (`screen.board.laneCount_one` / `_other`), and the four columns inside a `board-scroll` row that scrolls horizontally with the lane header pinned.
  - `BoardColumn.tsx`: add the three optional props `droppableId?: string`, `droppableData?: Record<string, unknown>`, `testIdSuffix?: string`; use them for `useDroppable({ id: droppableId ?? column.status, data: droppableData ?? { type: 'column', status: column.status } })`, the `SortableContext id`, and `data-testid={`board-column-${testIdSuffix ?? ''}${column.status}`}`. Defaults must reproduce today's ids exactly.
  - `BoardView.tsx`: build the lane model with `useMemo(() => buildLanes(board, group), [board, group])`; accept a new optional `group?: BoardGroup | null` prop (default `null`). When the model is `null` render exactly as today (the `board.columns.map(...)` block unchanged). When it is non-null, render one `<Swimlane>` per lane, each mapping its four columns to `<BoardColumn>` with the lane-scoped `droppableId`/`droppableData`/`testIdSuffix`. The `totalCount === 0 && hasFilters` empty-state branch stays first and unchanged. `openSignal` (quick-add focus) goes to the **first lane's first column**.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes; with `group` omitted the DOM and test ids are identical to today (existing `BoardColumn.test.tsx` passes untouched).
  - Lane order, empty-lane removal and the "no tasks match" empty state behave per AC2.

### PT2-24 — Drag guard, URL state (`view`/`group`/`sort`/`dir`) and board controls
- **FR:** FR-29 (AC1, AC5–AC9), FR-31 (AC1)
- **Depends on:** PT2-23
- **Files:** M `apps/web/src/components/board/useBoardDnd.ts` · M `apps/web/src/hooks/useBoardFilters.ts` · N `apps/web/src/components/board/BoardViewControls.tsx` · M `apps/web/src/screens/BoardScreen.tsx` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `useBoardFilters.ts`: parse `view` (`'list'` when `?view=list`, else `'board'`), `group` (`BOARD_GROUP_VALUES`, absent/unknown ⇒ `null`), `sort` (`TASK_SORTS`), `dir` (`SORT_DIRS`); expose them plus `setView`, `setGroup`, `setSort(column)` (toggles `dir` when the same column is re-selected), `setDir`. Every setter keeps copying `URLSearchParams` and touching only its own key, so `task`, filters, `view`, `group`, `sort`, `dir` survive. `clearAll` keeps deleting only `FILTER_PARAMS`.
  - `useBoardDnd.ts`: add an optional `group?: BoardGroup | null` option and an `activeLaneRef = useRef<string>('')`. In `onDragStart` set `activeLaneRef.current = group ? laneKeyOfTask(position.task, group) : ''` (read the task from the board before snapshotting). In `onDragOver` read `const overLane = (over.data.current as { laneKey?: string } | undefined)?.laneKey; if (overLane && activeLaneRef.current && overLane !== activeLaneRef.current) return;` **before** the cache patch. In `onDragEnd`, if the target lane differs, restore the snapshot, `activeLaneRef.current = ''`, `announce(t('screen.board.announce.laneLocked'))`, and return **without** calling `moveTaskMutate`. Clear the ref in `onDragCancel` too. When `group` is null both checks are inert, so the P0 drag path is unchanged.
  - `BoardViewControls.tsx`: a MUI `ToggleButtonGroup` (Board / List, `aria-pressed` via `value`) plus a labeled `TextField select` for "Group by" (None / Assignee / Priority) — the group select is hidden in list view.
  - `BoardScreen.tsx`: render `BoardViewControls` in the header actions row; pass `group` to `BoardView` and `useBoardDnd`; add `screen.board.viewBoard`, `viewList`, `groupBy`, `groupNone`, `groupAssignee`, `groupPriority`, `groupLabel`, `laneUnassigned`, `laneCount_one/_other`, `announce.laneLocked` to `en.json`.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - With `?group=assignee`, a drop into another lane issues **no** network request and the card returns to its origin; within a lane the move persists exactly as before.
  - Switching view/group/sort preserves `task` and every filter param (unit-check the setters).

### PT2-25 — WIP chip, column menu, limit dialog
- **FR:** FR-28 (AC2, AC5–AC10)
- **Depends on:** PT2-24
- **Files:** N `apps/web/src/hooks/useWipLimits.ts` · N `apps/web/src/lib/wip.ts` · N `apps/web/src/components/board/WipChip.tsx` · N `apps/web/src/components/board/BoardColumnMenu.tsx` · N `apps/web/src/components/board/WipLimitDialog.tsx` · M `apps/web/src/components/board/BoardColumn.tsx` · M `apps/web/src/hooks/useBoard.ts` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `lib/wip.ts`: `wipState(count, limit)` and `wipAccessibleLabel(state, columnName, count, limit, filtered)` per §6.4 (the labels must be exactly `"<Column>: <count> of <limit> (at WIP limit)"` / `"(over WIP limit)"` plus a `filtered` suffix).
  - `WipChip.tsx`: renders nothing when `limit === null`; neutral / amber (`WarningAmber`) / red (`ErrorOutline`) chip showing `count / limit`; **not** a live region; `aria-label` from `wipAccessibleLabel`. The "filtered" marker is a visible `·` and part of the label when `filtered` is true.
  - `BoardColumnMenu.tsx`: an overflow `IconButton` in the column header, rendered only when `canEdit` (`permissions.can('project:update')` and the project is not archived), with menu items "Set WIP limit…" and "Remove limit" (the second only when a limit exists).
  - `WipLimitDialog.tsx`: a number input (`1..999`), Save and Remove limit; a validation message for out-of-range/empty; keeps the entered value and stays open on failure; closes on success.
  - `BoardColumn.tsx`: render `<WipChip count={column.count} limit={column.wipLimit} columnName={column.name} filtered={hasFilters} />` in the header next to the count, plus the `BoardColumnMenu`; add a 2 px accent on the header when the state is `over`. Extend the header's accessible name with the WIP state. New props: `hasFilters?: boolean`, `canEditWip?: boolean`, `onSetWipLimit?: (status) => void`, `onRemoveWipLimit?: (status) => void` (all optional so the existing tests keep compiling).
  - `useWipLimits.ts`: `useSetWipLimits(projectId)` — `useMutation` calling `PUT /projects/:projectId/wip-limits`, `onSuccess` invalidates `['board', projectId]` and toasts, `onError` toasts the mapped code.
  - `useBoard.ts`: `mergePolledBoard` must carry `wipLimit` from the fresh column (`{ ...col, tasks, count, nextCursor, wipLimit: freshCol.wipLimit }`) and include it in the `unchanged` comparison so a limit change triggers a re-render.
  - `en.json`: `component.boardColumn.wip*` keys from §6.10.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - A column with `count === wipLimit` shows the amber state and `count > wipLimit` the red state with the exact accessible labels; no limit ⇒ no chip; a filtered board appends the suffix.
  - A move into an over-limit column still persists and the chip updates from the optimistic count.

### PT2-26 — Task list view
- **FR:** FR-31 (AC1, AC2, AC5–AC11)
- **Depends on:** PT2-24
- **Files:** M `apps/web/src/api/tasks.api.ts` · N `apps/web/src/hooks/useProjectTasks.ts` · N `apps/web/src/components/tasklist/TaskListView.tsx` · M `apps/web/src/screens/BoardScreen.tsx` · M `apps/web/src/hooks/useTaskMutations.ts` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `tasks.api.ts`: `listProjectTasks(projectId, { filters, sort, dir, cursor, limit })` → `apiFetchPage`-shaped call returning `TaskListPage` (keeps `page.total`). Reuse `filterQuery`.
  - `useProjectTasks.ts`: `projectTasksQueryKey(projectId, filters, sort, dir)` = `['project-tasks', projectId, boardFilterKey(filters), sort, dir]`; `useInfiniteQuery` with `refetchInterval: BOARD_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false`, a `queryFn` that honours `shouldSkipBoardPoll(queryClient)` (same predicate, no drag ref), `placeholderData: keepPreviousData`, `getNextPageParam: (last) => last.page.nextCursor ?? undefined`; returns `{ rows, total, isLoading, isError, hasMore, isLoadingMore, loadMore, refetch }`.
  - `TaskListView.tsx`: the table from §6.6 — `<caption class="sr-only">`, `<th scope="col">` with a `<button>` for the sortable columns (Due, Priority, Title, Key) carrying `aria-sort` on the `<th>`, a direction indicator, the seven columns, cells per §6.6 (assignee avatar+name or "Unassigned", priority chip, `DueDateChip`, max 2 label chips + `+N`, status chip), one `<button>` in the title cell named `"Open GEN-12: <title>"`, row click → `onOpenTask`, skeleton rows, the two empty states with "Clear filters", the retry panel, and "Load more". Horizontal scroll inside the content area at narrow widths.
  - `BoardScreen.tsx`: when `view === 'list'` render `<FilterBar resultCount={total} />` + `<TaskListView …/>` instead of `<BoardView …/>` (the header, read-only banner and `TaskDrawer` stay); pass `sort`/`dir` and `onSort`.
  - `useTaskMutations.ts`: alongside every `invalidateQueries({ queryKey: ['board', projectId] })`, also invalidate `{ queryKey: ['project-tasks', projectId] }`; in `patchField`/`moveTask`/`deleteTask` also patch the cached `['project-tasks', projectId]` pages where the task appears (a `mapPages` helper), keeping the synchronous patch-before-`await cancelQueries` ordering.
  - `en.json`: `screen.taskList.*`.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - Sorting a column toggles `dir` and re-issues the query with a fresh cursor; the FilterBar shows `total`; a drawer edit is visible in the list without a reload.

### PT2-27 — Keyboard shortcuts
- **FR:** FR-30 (AC1–AC9)
- **Depends on:** PT2-24
- **Files:** N `apps/web/src/lib/keyboard.ts` · N `apps/web/src/hooks/useGlobalShortcuts.ts` · N `apps/web/src/components/shortcuts/ShortcutHelpDialog.tsx` · M `apps/web/src/components/layout/AppShell.tsx` · M `apps/web/src/components/layout/TopBar.tsx` · M `apps/web/src/screens/BoardScreen.tsx` · M `apps/web/src/i18n/en.json`
- **Implementation**
  - `lib/keyboard.ts`: `resolveShortcut`, `isTypingTarget`, `hasOpenModalSurface` exactly per §6.7 (guard order matters: `defaultPrevented` → modifiers → typing target → card target → modal → key match). No `event.code` matching.
  - `useGlobalShortcuts.ts`: one `keydown` listener on `document` (capture) inside `useEffect` with a stable handler; derives `screen` from `useLocation()` + `useSearchParams()` (`'list'` when `?view=list` on a `/board` path, `'board'` when the path ends with `/board`, else `'other'`); `canCreateTask` from `usePermissions().can('task:create')`; `modalOpen` from `hasOpenModalSurface()`. `'focus-search'` → `preventDefault()` + `document.getElementById('board-search')` focus + `select()`; `'new-task'` → `window.dispatchEvent(new CustomEvent('ttb:new-task'))`; `'shortcut-help'` → `setHelpOpen(true)`. Returns `{ helpOpen, closeHelp }`.
  - `AppShell.tsx`: call the hook once, render `<ShortcutHelpDialog open={helpOpen} onClose={closeHelp} />`, and pass `onOpenShortcuts={() => setHelpOpen(true)}` to `TopBar`.
  - `TopBar.tsx`: add a "Keyboard shortcuts" `MenuItem` to the account menu (`component.shortcuts.openFromMenu`).
  - `BoardScreen.tsx`: add a `useEffect` listening for `ttb:new-task` that calls `setNewTaskSignal(v => v + 1)` only when `view === 'board' && canCreate` (a no-op for a Viewer, an archived project, or the list view).
  - `ShortcutHelpDialog.tsx`: MUI `Dialog` (focus trap, Esc closes, MUI restores focus), a two-column table/description list with headers, listing `N`, `/`, `?`, `Alt+←`/`Alt+→`, `Space`/`Enter`, `Esc` from `component.shortcuts.*`.
  - `en.json`: `component.shortcuts.*`.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - `?` inside the comment composer types a literal `?`; `n` inside the quick-add types `n`; `/` inside the composer types `/`; with the TaskDrawer or the notification panel open none of the three fire.
  - `N` opens the Todo quick-add on the board and does nothing in the list view; `Alt+←/→` and `Space`/`Enter` on a card still work.

### PT2-28 — Web tests: FR-28 / FR-29 / FR-31 / FR-30
- **FR:** FR-28 (AC5–AC10), FR-29 (AC2–AC9), FR-31 (AC2–AC10), FR-30 (AC1–AC9)
- **Depends on:** PT2-25, PT2-26, PT2-27
- **Files:** N `apps/web/src/test/boardLanes.test.ts` · N `apps/web/src/test/WipChip.test.tsx` · N `apps/web/src/test/TaskListView.test.tsx` · N `apps/web/src/test/keyboard.test.ts` · N `apps/web/src/test/useGlobalShortcuts.test.tsx` · M `apps/web/src/test/useBoardPolling.test.tsx` · M `apps/web/src/test/useTaskMutations.test.ts`
- **Implementation** — the cases in §9.3. `boardLanes.test.ts` asserts referential stability (`expect(buildLanes(board, 'assignee')).toEqual(...)` twice against the same board object) and that each lane column carries the server `count`/`nextCursor`/`wipLimit`. `keyboard.test.ts` is a pure table test over synthetic `KeyboardEvent`-like objects.
- **Acceptance**
  - `npm run test -w apps/web` passes; the existing polling and mutation suites keep their NFR-02 assertions and gain only the new ones.

---

## Batch 8 — FR-27 Backend (Attachments)

### PT2-29 — Storage abstraction and attachment validation
- **FR:** FR-27 (AC5, AC6), NFR-01, NFR-07
- **Depends on:** PT2-04
- **Files:** N `apps/api/src/services/storage.ts` · N `apps/api/src/lib/attachments.ts` · M `apps/api/src/main.ts`
- **Implementation**
  - `storage.ts`: the `StorageService` interface, `LocalDiskStorage` (with the private `resolve(key)` containment assertion: reject empty/absolute keys, any `..` or `\`, and require the resolved path to start with `root + path.sep`), `createStorage(rootDir)`, and the exported `storage` singleton built from `env.UPLOADS_DIR`. `put` accepts a `Buffer` or a stream, returns `{ sizeBytes, sha256 }`; `createReadStream`, `remove` (ignore `ENOENT`), `exists`, `listKeys(prefix?)` (recursive `readdir` with `withFileTypes`, relative `/`-separated keys), `ensureRoot()`.
  - `lib/attachments.ts`: `ATTACHMENT_TYPES`, `sniffFamily`, `validateAttachment`, `sanitizeFileName`, `contentDisposition` per §5.4. Magic bytes: png `89 50 4E 47 0D 0A 1A 0A`; jpeg `FF D8 FF`; gif `GIF8`; webp `RIFF` + `WEBP` at offset 8; pdf `%PDF-`; zip/ooxml `50 4B 03 04`; text = no `0x00` in the first 4 KB. `sanitizeFileName` strips control chars and `/ \`, trims, caps at 255, returns `'attachment'` when empty. `contentDisposition(fileName, inline)` emits `inline; filename*=UTF-8''…` or `attachment; filename*=UTF-8''…` with `encodeURIComponent`.
  - `main.ts`: `await storage.ensureRoot()` after env validation (if PT2-04 already added it, do nothing here).
- **Acceptance**
  - `npm run typecheck -w apps/api` passes.
  - `LocalDiskStorage.resolve('../x')` and `resolve('/etc/passwd')` throw; `put`/`createReadStream`/`remove` round-trip a temp file under `apps/api/var/uploads`.
  - `validateAttachment` rejects `report.pdf` whose head is `<html>`, accepts a real `%PDF-` head, and rejects `.svg`/`.html`/`.js`.

### PT2-30 — Attachment service and routes
- **FR:** FR-27 (AC1–AC4, AC7–AC11)
- **Depends on:** PT2-29
- **Files:** N `apps/api/src/services/attachmentService.ts` · N `apps/api/src/routes/attachments.routes.ts` · M `apps/api/src/routes/index.ts`
- **Implementation**
  - `attachmentService.ts`: `upload`, `list`, `openForDownload`, `remove` exactly per §5.4 — including the blob-first ordering with the `catch` unlink, the `SELECT … FOR UPDATE` on the task row before the count check, `assertNotArchived`, `assertWorkspaceRole`, the uploader/Owner/Admin delete rule, the two `record()` calls with `changes: { fileName, sizeBytes }` only, and `storage.remove` **after** commit.
  - `attachments.routes.ts`: the four routes from §4.1. The upload route declares `{ preHandler: [withTask('MEMBER')], bodyLimit: ATTACHMENT_MAX_BYTES + 64 * 1024 }`, consumes `await req.file()` → `await file.toBuffer()` inside a `try/catch` that maps `FST_REQ_FILE_TOO_LARGE` / `statusCode === 413` to `new AppError('ATTACHMENT_TOO_LARGE', 413)` and rethrows anything else; returns `201 { data }`. The download route streams with `content-type`, `content-length`, `content-disposition`, `x-content-type-options: nosniff`, `cache-control: private, no-store`. `DELETE` returns `{ data: { attachmentCount } }`.
  - `routes/index.ts`: register `attachmentsRoutes`.
- **Acceptance**
  - `npm run typecheck -w apps/api` passes; `npm run lint` clean.
  - A Viewer gets 403 `FORBIDDEN_ROLE` on upload; a non-member gets 404 on every route; no route response contains file bytes as base64.

### PT2-31 — Attachments integration tests + purge blob sweep
- **FR:** FR-27 (AC2–AC4, AC7–AC13, PG4), NFR-07
- **Depends on:** PT2-30
- **Files:** N `apps/api/tests/attachments.int.test.ts` · M `apps/api/tests/helpers/app.ts` · M `apps/api/src/jobs/purgeSoftDeleted.ts`
- **Implementation**
  - `helpers/app.ts`: add `TestClient.postMultipart(url, { fileName, mimeType, content: Buffer, csrf? })` that builds the multipart body by hand (`--${boundary}`, `Content-Disposition: form-data; name="file"; filename="…"`, `Content-Type: …`, the bytes, `--${boundary}--`) and injects it with `content-type: multipart/form-data; boundary=${boundary}` and the CSRF header. `app.inject` accepts a `Buffer` payload.
  - `attachments.int.test.ts`: every case in §9.2 for FR-27 — including the **2 MB** upload (proves the global 1 MB `bodyLimit` does not reject multipart), 10 MB + 1 byte → 413, the 11th file → 409, the concurrent 10th/11th serialisation, the `report.pdf`-containing-HTML → 415, `.svg`/`.html`/`.js`/`.exe` → 415, download headers, an unauthenticated and a non-member download → 401/404 with no bytes, delete rules, blob removal, the failed-insert-leaves-no-blob case, and a scan asserting no response body contains `data:` or a long base64 run.
  - `jobs/purgeSoftDeleted.ts`: add the blob sweep from §5.4 after the existing deletes (`listKeys('attachments')` minus the live `storage_key` set → `storage.remove`), add `attachmentBlobs: number` to `PurgeResult` and to the CLI log line. Point `storage` at a temp directory in tests (or assert only the counts) so the suite never touches a developer's `apps/api/var/uploads`.
- **Acceptance**
  - `npm run test:int` passes for the whole suite; the 2 MB upload is green.
  - After deleting a task's attachments through the API and running `purgeSoftDeleted`, no file remains under the test uploads root.

---

## Batch 9 — FR-27 Web

### PT2-32 — Upload transport and attachment data layer
- **FR:** FR-27 (AC9, AC13)
- **Depends on:** PT2-14
- **Files:** M `apps/web/src/api/client.ts` · N `apps/web/src/api/attachments.api.ts` · N `apps/web/src/hooks/useAttachments.ts`
- **Implementation**
  - `client.ts`: `uploadFile<T>(path, formData, { signal, onProgress })` implemented with `XMLHttpRequest` per §6.9 — `withCredentials = true`, `Accept: application/json`, `X-CSRF-Token` from the `ttb_csrf` cookie, **no** `Content-Type` header, `xhr.upload.onprogress` → `percent`, the same `{data}` / `{error}` envelope handling as `request()` (so `ApiError`, `code`, `status`, `retryAfterSec` and the 401 `unauthorizedHandler` all behave identically), `onerror` → `ApiError{ code: 'NETWORK', status: 0 }`, abort support. Do not change `request()`.
  - `attachments.api.ts`: `listAttachments(taskId)`, `uploadAttachment(taskId, file, { onProgress })` (builds the `FormData` with the single field name `file`), `deleteAttachment(attachmentId)`, `downloadAttachment(attachment)` (fetch + `credentials: 'include'` → `res.blob()` → object URL → `URL.revokeObjectURL`, surfacing 401/404 as a thrown `ApiError`).
  - `useAttachments.ts`: `attachmentsQueryKey(taskId)` = `['task', taskId, 'attachments']`; `useAttachments(taskId)`; `useUploadAttachment(taskId)` and `useDeleteAttachment(taskId)` with `mutationKey: BOARD_MUTATION_KEY`, optimistic `attachmentCount` patch with rollback on error, and `onSettled` invalidating the query key.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes.
  - A 415/413/409 response surfaces as an `ApiError` with the server's `code` (assert in the component test in PT2-33).

### PT2-33 — Attachments UI, activity verbs and web tests
- **FR:** FR-27 (AC1, AC2, AC11, AC13), FR-26 (feed rendering of the new verbs)
- **Depends on:** PT2-32
- **Files:** N `apps/web/src/components/task/AttachmentsSection.tsx` · N `apps/web/src/components/task/AttachmentItem.tsx` · M `apps/web/src/components/task/TaskDrawer.tsx` · M `apps/web/src/lib/activitySentence.ts` · M `apps/web/src/i18n/en.json` · N `apps/web/src/test/AttachmentsSection.test.tsx` · M `apps/web/src/test/activitySentence.test.ts`
- **Implementation**
  - `AttachmentsSection.tsx`: header `"Attachments (3/10)"`, the row list, an `<input type="file">` behind the "Add attachment" button (hidden for Viewers and archived projects; disabled at 10 with the tooltip "Attachment limit reached"), a determinate `role="progressbar"` during upload, client-side pre-checks of size and extension before sending (inline error, **no request**), server rejections toasting `error.<CODE>` and leaving the list unchanged, the optimistic count with revert on failure, and the three states (skeleton, "No attachments yet", inline retry).
  - `AttachmentItem.tsx`: type icon, file name, human-readable size (`Intl.NumberFormat` with a unit), uploader + `relativeTime`, a download button, and an overflow menu with Delete (gated by the uploader/Admin rule from `usePermissions().isAdmin` — `isAdmin` includes Owner).
  - `TaskDrawer.tsx`: insert `<AttachmentsSection taskId={task.id} canUpload={canUpload} />` **between** `<TaskLabelsField …/>` and `<CommentThread …/>`, where `canUpload = permissions.can('task:update') && !archived` (read the archived flag from the project detail the drawer already receives, or pass it down from `BoardScreen` — do not add a new query).
  - `activitySentence.ts`: add `case 'attachment.added'` and `case 'attachment.removed'` using `component.activity.verbs.attachment.added` / `.removed` with `{ actor, task: taskRef, fileName }`; `fileName` is interpolated only when it is a non-empty string ≤ 255 chars with no UUID substring, otherwise `t('component.activity.attachment.unnamed')`; **never** interpolate `sizeBytes`.
  - `en.json`: `component.attachments.*`, `component.activity.verbs.attachment.*`, `component.activity.attachment.unnamed`.
  - `AttachmentsSection.test.tsx`: the cases in §9.3. `activitySentence.test.ts`: the two new verbs, the `"a file"` fallback, and the assertion that the sentence never contains a byte count.
- **Acceptance**
  - `npm run typecheck -w apps/web` passes; `npm run test -w apps/web` passes.
  - The activity feed renders "Marco attached report.pdf to GEN-12" and "Marco removed report.pdf from GEN-12" with no other feed change.

---

## Batch 10 — E2E, Accessibility, Final Gate

### PT2-34 — E2E flows and seeds
- **FR:** FR-22, 24, 25, 27, 28, 29, 30, 31 (cross-role)
- **Depends on:** PT2-08, PT2-13, PT2-16, PT2-19, PT2-22, PT2-28, PT2-33
- **Files:** N `e2e/tests/flow5-p2-account.spec.ts` · N `e2e/tests/flow6-p2-board.spec.ts` · N `e2e/tests/flow7-p2-attachments.spec.ts` · M `e2e/fixtures/seed.ts` · M `e2e/playwright.config.ts`
- **Implementation**
  - `playwright.config.ts`: add `RATE_LIMIT_RESET_IP_PER_15MIN: '100'` to the API `webServer.env` next to `RATE_LIMIT_AUTH_PER_MIN` (one API process, one IP).
  - `fixtures/seed.ts`: keep the existing fixtures; add a `seedSecondMember(api, seeded, role)` helper (invite + sign-up + accept through the real API) for the multi-user FR-24/FR-25 assertions, and return the invitee's cookies so a second `BrowserContext` can be created. Existing exported names and shapes must stay compatible.
  - `flow5-p2-account.spec.ts`: the FR-22 flow end-to-end (forgot → 202 → the dev note link → reset → `/signin?reset=1` banner → sign in with the new password), plus the FR-23 banner (visible for a fresh user, Resend → 202, Dismiss hides it), plus two `page.request` role spot-checks.
  - `flow6-p2-board.spec.ts`: the notification badge reaching 1 within one poll (use `page.clock.install()` before navigation and advance 30 000 ms, or fall back to a real wait with a 30 s timeout — pick one and keep it deterministic), opening the panel, clicking a row → S10 opens; setting a WIP limit to 1 and dragging a card in → the move persists and the chip is over; `?view=list` → sort by Due → `aria-sort` toggles; `?group=assignee` → lanes render and a cross-lane drop leaves the card in place; `?` opens the help dialog; `n` inside the comment composer types text and does not open the quick-add.
  - `flow7-p2-attachments.spec.ts`: upload a small PNG through the file input → the row appears with the count 1/10 → download → delete → count back to 0; a `.svg` upload shows the mapped toast; a Viewer sees no "Add attachment".
- **Acceptance**
  - `npm run test:e2e` passes (1 worker), each new spec deterministic across 3 consecutive runs.
  - No existing spec needed a change to pass with the verification banner present; if one does, fix the banner placement instead and record it.

### PT2-35 — Accessibility scans, full gate, NFR-02 re-measurement and status
- **FR:** all — NFR-02, NFR-03, NFR-05, NFR-06, NFR-07
- **Depends on:** PT2-34
- **Files:** M `e2e/tests/a11y.spec.ts` · M `docs/IMPLEMENTATION_STATUS.md`
- **Implementation**
  - `a11y.spec.ts`: extend the existing `expectNoSeriousViolations` coverage to the surfaces in §9.4 (S3 forgot with the dev note, S3 reset invalid state, `/verify-email` invalid, S9 with the notification panel open, S9 with lanes + WIP chip, S11 list view, S10 with the Attachments section and the mention listbox open, the shortcut help dialog). Do not lower any existing threshold.
  - Run the full gate from §9.6 in order and record every result.
  - Re-measure on the 200-task seed with `?group=assignee` and the WIP chips active: optimistic Alt+→ p95 **< 100 ms**, `GET /projects/:id/board` p95 **< 300 ms**, `GET /projects/:id/tasks?sort=due&dir=asc&limit=50` p95 **< 300 ms**, and an idle 15 s poll producing **0** card re-renders. Record the numbers, the seed state and the date.
  - `docs/IMPLEMENTATION_STATUS.md`: add a "P2 Batch" section — task table PT2-01..PT2-35, the final gate table, the two reviewed allowances (A1, A2), the migration summary, the new dependency, the deviations from `docs/ARCHITECTURE-P2.md` if any, and the measurements.
- **Acceptance**
  - `npm run typecheck` (+ `-w e2e`), `npm run lint` (0/0), `npm run build`, `npm test`, `npm run test:int`, `npm run test:e2e` all pass.
  - axe serious/critical = **0** on every scanned surface.
  - NFR-02 numbers recorded and below target.

---

## Critical Path & Parallelisation

**Longest chain:**
`PT2-01` (shared types) → `PT2-02` (shared schemas + mention scanner) → `PT2-05` (token service + email) → `PT2-06` (authService forgot/reset) → `PT2-07` (verify/resend) → `PT2-08` (auth int tests) → `PT2-16` (auth web tests) → `PT2-34` (E2E) → `PT2-35` (gate).
Alongside it, the longest *board* chain is:
`PT2-01` → `PT2-03` (migration) → `PT2-20` (WIP backend) → `PT2-21` (list backend) → `PT2-22` (int tests) → `PT2-24` (URL state + drag guard) → `PT2-26` (list view) → `PT2-28` (web tests) → `PT2-34` → `PT2-35`.

**Recommended execution order for one Engineer (no branch merges needed):**
1. **Batch 1** — `PT2-01 → PT2-02 → PT2-03 → PT2-04`. Gate: `npm run build -w packages/shared`, `npm run db:generate`, `npm run db:migrate` on both DBs, `npm run test:int` still green.
2. **Batch 2** — `PT2-05 → PT2-06 → PT2-07 → PT2-08`. Gate: auth integration tests green.
3. **Batch 3** — `PT2-09 → PT2-10 → PT2-11 → PT2-12 → PT2-13`. Gate: notification/comment integration tests green.
4. **Batch 4** — `PT2-14 → PT2-15 → PT2-16`.
5. **Batch 5** — `PT2-17 → PT2-18 → PT2-19` (17 and 18 are independent once PT2-14 lands).
6. **Batch 6** — `PT2-20 → PT2-21 → PT2-22`.
7. **Batch 7** — `PT2-23 → PT2-24 → PT2-25 → PT2-26 → PT2-27 → PT2-28`.
8. **Batch 8** — `PT2-29 → PT2-30 → PT2-31`.
9. **Batch 9** — `PT2-32 → PT2-33`.
10. **Batch 10** — `PT2-34 → PT2-35`.

Two Engineers can split cleanly at every batch boundary: **API track** = Batches 1/2/3/6/8, **web track** = Batches 4/5/7/9, with Batches 1 and 2 as the shared prerequisite.

## FR → Task Traceability Matrix

| Requirement | Primary tasks | Verification tasks | Key deliverables |
|---|---|---|---|
| **FR-22** password reset | PT2-05, PT2-06, PT2-14 | PT2-08, PT2-16, PT2-34, PT2-35 | `email_tokens` table, `emailTokenService`, `authService.requestPasswordReset`/`resetPassword`, 2 public routes, S3 screens, `devResetUrl` gated by `exposeEmailLinks` |
| PQ1 (dev link flag) | PT2-04, PT2-06 | PT2-08 (`exposeEmailLinks: false`), PT2-16 | `env.ts` production guard, `app.ttbConfig`, `role="note"` block |
| PQ2 (revoke sessions, no cookie) | PT2-06 | PT2-08 (second client 401), PT2-34 | bulk `sessions.revokedAt`, `/signin?reset=1` |
| PQ3 (token storage/TTL/reuse) | PT2-05 | PT2-08 | `issueToken` supersede, `consumeToken` single-use, one error code |
| **FR-23** email verification | PT2-05, PT2-07, PT2-15 | PT2-08, PT2-16, PT2-34 | `signUp` token, `verify`/`resend` routes, `UserDto.emailVerifiedAt`, banner, S14 row |
| PQ4 (backfill) | PT2-03 | PT2-03 (`db:seed` + SQL check) | `UPDATE users SET email_verified_at = created_at` |
| PQ5 (prompt, never block) | PT2-15 | PT2-16, PT2-13 (unverified Member permission test) | `role="status"` banner, no gating anywhere |
| **FR-24** notification centre | PT2-09, PT2-10, PT2-12, PT2-17 | PT2-13, PT2-19, PT2-34 | `notifications` table, `notificationService`, 4 routes, bell + panel |
| PQ6 (lazy due-soon) | PT2-09 | PT2-13 (dedupe, TZ boundaries, cap 50) | `ensureDueSoon` + `createMany(skipDuplicates)` |
| PQ7 (30 s badge poll) | PT2-17 | PT2-19 (fake timers), PT2-34 | `useUnreadCount` with `refetchIntervalInBackground: false` |
| PQ8 (types, self-suppression, precedence) | PT2-09, PT2-10, PT2-11 | PT2-13 | `notify` self-check, `mentionedIds` guard |
| PQ9 (90-day retention) | PT2-12 | PT2-13 | `purgeSoftDeleted` notification delete |
| **FR-25** @mentions | PT2-02 (scanner), PT2-11, PT2-18 | PT2-13, PT2-19, PT2-34 | `resolveMentions`, `comment_mentions` + `position`, picker, `MentionText` |
| PQ10 (literal `@Display Name`, server-side) | PT2-02, PT2-11 | PT2-02 (shared unit), PT2-13 | one shared scanner used by API and web |
| PQ11 (edit notifies only newly added) | PT2-11 | PT2-13 | diff + notify `added` |
| **FR-27** attachments | PT2-29, PT2-30, PT2-32, PT2-33 | PT2-31, PT2-33, PT2-34 | `StorageService`/`LocalDiskStorage`, `lib/attachments`, 4 routes, `AttachmentsSection` |
| PQ12 (transport, storage seam, limits) | PT2-04 (multipart + exemption), PT2-29, PT2-30, PT2-32 | PT2-31 (2 MB upload, 10 MB + 1 → 413), PT2-04 (415 elsewhere) | path-scoped `MULTIPART_ROUTES`, route `bodyLimit`, XHR upload helper |
| PQ13 (type allow-list, no AV) | PT2-29 | PT2-31 | `ATTACHMENT_TYPES` + hand-rolled `sniffFamily` |
| PQ14 (delete rule, verbs, cleanup) | PT2-30, PT2-31, PT2-33 | PT2-31, PT2-33 | uploader/Admin rule, 2 verbs, purge sweep |
| **FR-28** WIP limits | PT2-20, PT2-25 | PT2-22, PT2-28, PT2-34 | `project_wip_limits`, `wipLimit` on `BoardColumnDto`, `WipChip`, dialog |
| PQ15 (soft, Owner/Admin, budget 13) | PT2-20 | PT2-22 (`board.int.test.ts` A1), PT2-28 | no WIP error code anywhere; `wipLimitService` |
| **FR-29** swimlanes | PT2-23, PT2-24 | PT2-28, PT2-34, PT2-35 (NFR-02) | `buildLanes`, `Swimlane`, lane-scoped droppables, cross-lane refusal |
| PQ16 (URL param, non-empty lanes, no cross-lane drag) | PT2-24 | PT2-28 (`boardLanes.test.ts`), PT2-34 | `activeLaneRef` guard, zero API calls on refusal |
| **FR-30** keyboard shortcuts | PT2-27 | PT2-28 (`keyboard.test.ts`), PT2-34 | `resolveShortcut`, `useGlobalShortcuts`, help dialog |
| PQ17 (exact list, scope, guard) | PT2-27 | PT2-28, PT2-34 (typing `n` in the composer) | guard order per §6.7 |
| **FR-31** task list view | PT2-21, PT2-26 | PT2-22, PT2-28, PT2-34, PT2-35 | `listTasksPage`, `?view=list`, `TaskListView` |
| PQ18 (endpoint, sort, cursor, total) | PT2-21 | PT2-22 (every sort walk), PT2-28 | keyset cursors, `page.total` only cross-column (A2) |
| Zero P0/P1 regression | all | PT2-35 (full gate) | only A1 + A2; every other assertion untouched |

## File Count Summary

| Group | New | Modified | Total |
|---|---:|---:|---:|
| `packages/shared` | 4 | 9 | **13** |
| `apps/api` (src, prisma, tests, config) | 17 | 22 | **39** |
| `apps/web` (src + tests) | 40 | 29 | **69** |
| `e2e` | 3 | 3 | **6** |
| `docs` | 2 | 1 | **3** |
| **Total** | **66** | **64** | **130** |

New runtime dependency: **one** — `@fastify/multipart@^9.0.3` (API only). No new web dependency (`FormData`, `XMLHttpRequest`, `Blob`, `URL.createObjectURL`, MUI `Badge`/`ToggleButtonGroup`/`Autocomplete`/`Drawer`/`Dialog`, `@dnd-kit/*` and `@mui/icons-material` are already installed).
