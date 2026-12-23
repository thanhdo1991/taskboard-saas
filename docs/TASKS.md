# TASKS — Team Task Board SaaS (P0 implementation plan)

Companion to `docs/ARCHITECTURE.md`. Every path below refers to the file tree in ARCHITECTURE §2.

| Field | Value |
|---|---|
| Author | Gao (Architect) |
| Scope | P0 only — FR-01 … FR-21. No P1/P2 work is included. |
| Tasks | **44** (T-01 … T-44) across 6 phases |
| Files to create | 194 (ARCHITECTURE §2 lists 195 including the pre-existing `docs/PRD.md`) |
| Critical path | T-01 → T-02 → T-04 → T-05 → T-07 → T-08 → T-09 → T-10 → T-13 → T-14 → T-16 → T-35 → T-36 → T-39 → T-40 → T-41 → T-42 → T-44 (18 tasks) |

## How to read this

- Each task is **one focused sitting** for one engineer. `S` < 30 min, `M` 0.5–2 h, `L` half a day.
- **Depends on** is authoritative. The graph below is the *transitive reduction* of that relation (an edge is dropped when the dependency is already reachable through another dependency), so it is acyclic and consistent with the fields by construction.
- **Files** lists exact paths from ARCHITECTURE §2. A task may list a path as `modify` when an earlier task created it.
- **Done when** is the acceptance test — usually a named test file plus the command that runs it. A task is not done if its test is red.
- Phases are ordering hints, not gates: tasks in the same phase with no edge between them are parallelizable across engineers.

## Dependency graph

```mermaid
flowchart TD
    subgraph P0["Phase 0 — Foundation"]
        T01["T-01"]
        T02["T-02"]
        T03["T-03"]
        T04["T-04"]
        T05["T-05"]
        T06["T-06"]
    end
    subgraph P1["Phase 1 — API core"]
        T07["T-07"]
        T08["T-08"]
        T09["T-09"]
        T10["T-10"]
        T11["T-11"]
        T12["T-12"]
        T13["T-13"]
    end
    subgraph P2["Phase 2 — API features"]
        T14["T-14"]
        T15["T-15"]
        T16["T-16"]
        T17["T-17"]
        T18["T-18"]
        T19["T-19"]
        T20["T-20"]
        T21["T-21"]
    end
    subgraph P3["Phase 3 — Web foundation"]
        T22["T-22"]
        T23["T-23"]
        T24["T-24"]
        T25["T-25"]
        T26["T-26"]
        T27["T-27"]
    end
    subgraph P4["Phase 4 — Web features"]
        T28["T-28"]
        T29["T-29"]
        T30["T-30"]
        T31["T-31"]
        T32["T-32"]
        T33["T-33"]
        T34["T-34"]
        T35["T-35"]
        T36["T-36"]
        T37["T-37"]
        T38["T-38"]
    end
    subgraph P5["Phase 5 — QA and integration"]
        T39["T-39"]
        T40["T-40"]
        T41["T-41"]
        T42["T-42"]
        T43["T-43"]
        T44["T-44"]
    end
    T01 --> T02
    T02 --> T03
    T02 --> T04
    T04 --> T05
    T04 --> T06
    T05 --> T07
    T06 --> T07
    T07 --> T08
    T08 --> T09
    T09 --> T10
    T10 --> T11
    T10 --> T12
    T10 --> T13
    T13 --> T14
    T14 --> T15
    T14 --> T16
    T14 --> T17
    T15 --> T18
    T14 --> T19
    T14 --> T20
    T16 --> T21
    T17 --> T21
    T18 --> T21
    T19 --> T21
    T20 --> T21
    T02 --> T22
    T22 --> T23
    T03 --> T23
    T23 --> T24
    T24 --> T25
    T25 --> T26
    T22 --> T27
    T24 --> T28
    T27 --> T28
    T28 --> T29
    T29 --> T30
    T29 --> T31
    T11 --> T31
    T31 --> T32
    T18 --> T32
    T31 --> T33
    T19 --> T33
    T29 --> T34
    T20 --> T34
    T29 --> T35
    T16 --> T35
    T35 --> T36
    T24 --> T37
    T12 --> T37
    T24 --> T38
    T10 --> T38
    T36 --> T39
    T39 --> T40
    T31 --> T40
    T34 --> T40
    T37 --> T40
    T40 --> T41
    T33 --> T41
    T41 --> T42
    T41 --> T43
    T42 --> T44
    T43 --> T44
```

## Phases

| Phase | Tasks | Theme | Parallelizable |
|---|---|---|---|
| 0 | T-01 … T-06 | Monorepo, shared contract, API skeleton, database | T-03 ∥ T-04; T-05 ∥ T-06 |
| 1 | T-07 … T-13 | Auth, sessions, workspaces, members, invites, projects | T-11 ∥ T-12 ∥ T-13 (all three only need T-10) |
| 2 | T-14 … T-21 | Tasks, ordering, board, labels, comments, search, guards | T-15 ∥ T-16 ∥ T-17 ∥ T-19 ∥ T-20; T-18 after T-15 |
| 3 | T-22 … T-27 | Web scaffold, API client, routing, shell, auth screens | T-25 ∥ T-26 ∥ T-27 |
| 4 | T-28 … T-38 | Board, drawer, labels, comments, filters, drag, keyboard, admin UI | T-32 ∥ T-33 ∥ T-34 ∥ T-37 ∥ T-38 after T-31/T-29 |
| 5 | T-39 … T-44 | Component tests, E2E, accessibility, final gate | T-42 ∥ T-43 |

Phases 3 and 4 can start as soon as the contract (T-03) exists — the frontend is not blocked on the whole API, only on the endpoints each screen calls.

---

## Task list

### T-01 · Root workspace and tooling
- **Phase** 0 · **Depends on** — · **Estimate** S · **Priority** P0
- **Files**: `package.json`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.editorconfig`, `.gitignore`, `.nvmrc`, `docker-compose.yml`, `README.md`
- **Build**: npm workspaces root (`packages/*`, `apps/*`, `e2e`) with scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:int`, `test:e2e`, `db:migrate`, `db:seed`, `job:purge` · `tsconfig.base.json` strict + `@ttb/shared` path alias · ESLint 9 flat config shared by all workspaces · `docker-compose.yml` runs `postgres:16` and creates the `ttb` and `ttb_test` databases · README quickstart (§7.12 seed accounts).
- **Done when**: `npm install` links all four workspaces, `docker compose up -d` reports healthy, `npm run lint` and `npm run typecheck` pass on the empty tree.
- **Traces to**: infra for FR-01…FR-21

### T-02 · Shared package: enums, limits, error codes, theme tokens, DTO types
- **Phase** 0 · **Depends on** T-01 · **Estimate** M · **Priority** P0
- **Files**: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`, `packages/shared/src/constants/enums.ts`, `packages/shared/src/constants/limits.ts`, `packages/shared/src/constants/errors.ts`, `packages/shared/src/theme/tokens.ts`, `packages/shared/src/types/api.ts`
- **Build**: `TASK_STATUSES` (ordered array = column order) + `TASK_PRIORITIES` + `ROLES` + `INVITE_STATUSES` + `PALETTE` as frozen constants · limits (`TITLE_MAX` 140, `COMMENT_MAX` 5000, `LABELS_PER_TASK` 5, `BOARD_PAGE` 50, `INVITE_TTL_DAYS` 7, `SEARCH_MIN` 2) · `ERROR_CODES` union + default messages (§10.5) · `THEME_TOKENS` (palette, spacing, radius, type scale) — the single token source for both MUI and Tailwind · DTOs: `TaskDto` (with `assignees: UserSummary[]`), `BoardColumnDto`, `ProjectDto`, `MemberDto`, `InviteDto`, `LabelDto`, `CommentDto`, `SearchResultDto`, `ApiError`, `Paginated<T>`.
- **Done when**: `npm run typecheck -w packages/shared` passes; no file in the package imports anything outside `zod`; `enums.ts` exports only frozen arrays.
- **Traces to**: FR-11, FR-20, NFR-06

### T-03 · Shared zod schemas, utilities and their unit tests
- **Phase** 0 · **Depends on** T-02 · **Estimate** L · **Priority** P0
- **Files**: `packages/shared/src/schemas/auth.ts`, `…/workspace.ts`, `…/invite.ts`, `…/member.ts`, `…/project.ts`, `…/task.ts`, `…/label.ts`, `…/comment.ts`, `packages/shared/src/utils/taskKey.ts`, `…/dates.ts`, `…/rank.ts`, `…/permissions.ts`, `packages/shared/src/utils/permissions.test.ts`, `…/rank.test.ts`, `packages/shared/src/schemas/task.test.ts`, modify `packages/shared/src/index.ts`
- **Build**: one schema per request shape in ARCHITECTURE §4.2, including `boardFiltersSchema` (coerces `priority`, comma-split `labelIds`, `due: overdue|today|week|none`) and `moveTaskSchema` (`beforeTaskId`/`afterTaskId`, no rank) · `labelIds` ≤ 5 refinement · `formatTaskKey`/`parseTaskKey` · `isOverdue(dateOnly, timezone)` and `toIsoUtc` · `rankBetween/rankAfter/rankBefore/rebalanceRanks` on base-62 keys · `ROLE_RANK`, `hasRole`, `CAPABILITIES` (the FR-20 matrix as data).
- **Done when**: `npm test -w packages/shared` green — `rank.test.ts` (1 000 sequential appends stay strictly ordered; `a < rankBetween(a,b) < b`; rebalance yields strictly increasing keys), `permissions.test.ts` (every row of the FR-20 table), `task.test.ts` (6th label rejected, bad enum rejected, whitespace title trimmed).
- **Traces to**: FR-11, FR-14, FR-15, FR-17, FR-20

### T-04 · API scaffold: env, server, error taxonomy
- **Phase** 0 · **Depends on** T-01, T-02 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/vitest.config.ts`, `apps/api/.env.example`, `apps/api/src/env.ts`, `apps/api/src/main.ts`, `apps/api/src/server.ts`, `apps/api/src/types/fastify.d.ts`, `apps/api/src/lib/errors.ts`
- **Build**: `env.ts` zod-parses every variable in §7.11 and throws at boot on a missing one · `buildServer()` registers plugins in order and calls `registerRoutes(app)` under `/api/v1`, plus an inline `GET /api/v1/health` · `main.ts` listens and shuts down gracefully on SIGTERM · `lib/errors.ts` = `AppError` + 8 subclasses with `code`/`httpStatus`/`details` · `fastify.d.ts` augments `req.auth`, `req.membership`, `req.workspaceId`.
- **Done when**: `npm run dev -w apps/api` boots and `curl /api/v1/health` returns `{data:{ok:true}}`; booting with `DATABASE_URL` unset exits with a readable env error; `vitest.config.ts` resolves the test database.
- **Traces to**: NFR-07, FR-20

### T-05 · API plugins: prisma, request context, error handler, transaction helper
- **Phase** 0 · **Depends on** T-04 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/plugins/prisma.ts`, `apps/api/src/plugins/requestContext.ts`, `apps/api/src/plugins/errorHandler.ts`, `apps/api/src/lib/transaction.ts`
- **Build**: prisma plugin decorates `app.prisma`, disconnects on close · requestContext sets `req.id` from `x-request-id` or a UUID, echoes it back, creates a pino child logger with the redact list from §7.10 · errorHandler maps `AppError`, `ZodError` → 400 `VALIDATION_FAILED`, Prisma `P2002` → 409, `P2025` → 404, everything else → 500 `INTERNAL_ERROR` with a logged stack · `withTransaction(fn, { retryOn: ['P2002'] })` retries exactly once.
- **Done when**: a deliberately thrown error on a temp route returns the `{error:{code,message}}` envelope with a matching `x-request-id` header and a log line that contains no request body; `npm run typecheck -w apps/api` passes.
- **Traces to**: NFR-07, FR-21

### T-06 · Prisma schema, hand-tuned migration, seed, test DB helper
- **Phase** 0 · **Depends on** T-04 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/0001_init/migration.sql`, `apps/api/prisma/seed.ts`, `apps/api/tests/helpers/db.ts`
- **Build**: 12 models + 3 enums exactly as ARCHITECTURE §3.2 · migration SQL edited by hand for the partial unique indexes (`tasks_rank_uq`, `tasks_board_idx`, `labels_ws_name_uq`), `tasks.rank … COLLATE "C"`, `CREATE EXTENSION pg_trgm` + the two GIN indexes, the cascade rules of §3.3 · seed per §7.12 (6 users, 2 workspaces, 3 projects, ~200 tasks, 8 labels, comments, 2 invites) · `helpers/db.ts` = `runMigrations()`, `truncateAll()`, `seedBaseline()`.
- **Done when**: `npm run db:migrate && npm run db:seed` on a fresh database; `SELECT indexname FROM pg_indexes WHERE tablename='tasks'` lists all nine indexes from §3.2; `truncateAll()` leaves zero rows everywhere.
- **Traces to**: FR-19, FR-21, NFR-02, NFR-05

### T-07 · Security plugin: cookies, CSRF, CORS, helmet + crypto and password helpers
- **Phase** 1 · **Depends on** T-05, T-06 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/plugins/security.ts`, `apps/api/src/lib/crypto.ts`, `apps/api/src/lib/password.ts`, `apps/api/src/lib/password.test.ts`
- **Build**: `@fastify/cookie`, `@fastify/cors` (origin `WEB_ORIGIN`, credentials true), `@fastify/helmet` · `csrfGuard` preHandler comparing `X-CSRF-Token` to `req.auth.session.csrfToken` in constant time, with the signup/signin allow-list · `requireJsonContentType` hook → 415 · `crypto.ts`: `randomToken`, `sha256Hex`, `slugify`, `keyPrefixFrom` · `password.ts`: argon2id with env params, `verifyPassword`, `needsRehash`.
- **Done when**: `npm test -w apps/api` → `password.test.ts` green (hash ≠ plaintext, verify true/false, tampered hash fails, `needsRehash` false at current params).
- **Traces to**: FR-01, NFR-01

### T-08 · Rate limiting: DB-backed counters
- **Phase** 1 · **Depends on** T-05, T-07 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/services/rateLimitService.ts`, `apps/api/src/plugins/rateLimit.ts`
- **Build**: `hit(key, windowSec, limit)` / `peek(key, windowSec, limit)` / `pruneWindows(olderThan)` using the single atomic upsert of §7.4 · plugin factory `rateLimit({ key: (req) => string, windowSec, limit })` returning a preHandler that throws `RateLimitError` with `Retry-After` · the three limits of §7.4 wired where they belong.
- **Done when**: `auth.int.test.ts` (T-09) proves the 11th signup from one IP is 429 `RATE_LIMITED` with `Retry-After`, and the 6th failed sign-in is 429 `AUTH_LOCKED`.
- **Traces to**: FR-01, NFR-01, NFR-09

### T-09 · Auth: session middleware, authService, routes, test harness, integration test
- **Phase** 1 · **Depends on** T-07, T-08 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/src/middleware/authenticate.ts`, `apps/api/src/services/authService.ts`, `apps/api/src/routes/auth.routes.ts`, `apps/api/src/routes/index.ts`, `apps/api/tests/helpers/app.ts`, `apps/api/tests/auth.int.test.ts`
- **Build**: `authenticate` = cookie → `sha256` → session row (`revoked_at IS NULL AND expires_at > now()`) → `req.auth`, with the sliding-expiry touch of §7.1 · `authService`: `signUp`, `signIn` (lockout counters, session rotation), `signOut`, `getMe` (user + memberships + lastWorkspaceId), `buildSessionPayload` · routes per §4.2 · `tests/helpers/app.ts`: `buildTestApp()` with a cookie jar, `csrf` helper, and `createUser` / `createWorkspace` factories.
- **Done when**: `npm run test:int -w apps/api -- auth` green — cookie flags (`httpOnly`, `SameSite=Lax`), `GET /auth/me` 200 then 401 after sign-out (replayed token rejected), session id changes on sign-in, 5 failures → 429, wrong credentials → one generic message.
- **Traces to**: FR-01, FR-02, FR-06

### T-10 · Guards + workspace service and routes
- **Phase** 1 · **Depends on** T-09 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/src/middleware/guards.ts`, `apps/api/src/services/workspaceService.ts`, `apps/api/src/routes/workspaces.routes.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `withWorkspace(minRole)`, `withProject(minRole)`, `withTask(minRole)` exactly as §4.3 — non-member is **404**, insufficient role is 403 `FORBIDDEN_ROLE` · `workspaceService.createWorkspace` in one transaction: workspace (slug from `slugify` + suffix) + `OWNER` membership + `General` project (`key_prefix` from `keyPrefixFrom`, counter 0) + activity `workspace.created` · `listForUser`, `update`, `delete` (typed-name confirmation).
- **Done when**: `projects.int.test.ts` (T-13) asserts that `POST /workspaces` yields workspace + Owner membership + `General` project with prefix `GEN`; a request carrying a `workspaceId` the caller does not belong to returns 404 for every route that uses the guard.
- **Traces to**: FR-03, FR-06, FR-20

### T-11 · Members: role management with last-Owner protection
- **Phase** 1 · **Depends on** T-10 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/services/membershipService.ts`, `apps/api/src/routes/members.routes.ts`, `apps/api/tests/members.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `list` (any member — also feeds the assignee picker) · `changeRole` (Admin+, Admin may not touch an Owner, Owner may promote to `OWNER`) · `removeMember` (unassigns that user's tasks across the workspace in the same tx, then deletes the membership) · `countOwners` with `FOR UPDATE` → 409 `LAST_OWNER` · activity `member.role_changed` / `member.removed`.
- **Done when**: `members.int.test.ts` green — last Owner demote/remove → 409, two Owners both succeed, Admin acting on an Owner → 422, removal leaves tasks present and unassigned, Viewer → 403.
- **Traces to**: FR-07, FR-20, FR-21

### T-12 · Invites: single-use hashed tokens, 7-day expiry, revoke, accept
- **Phase** 1 · **Depends on** T-10 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/src/services/email.ts`, `apps/api/src/services/inviteService.ts`, `apps/api/src/routes/invites.routes.ts`, `apps/api/tests/invite.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `EmailService` interface + `ConsoleEmailSender` that never throws (returns `{sent, reason}`) so email failure cannot block an invite · `create` (random token, SHA-256 stored, `expires_at = now + 7d`, `inviteUrl = WEB_ORIGIN + /invites/ + token`) · `listPending` with derived state · `revoke` · `resolveByToken` → `VALID|EXPIRED|USED|REVOKED` · `accept` (`FOR UPDATE`, email match, membership upsert, activity `invite.accepted`).
- **Done when**: `invite.int.test.ts` green — raw token appears nowhere in the DB, expired → 410 `INVITE_EXPIRED`, reuse → 410 `INVITE_USED`, revoked → 410 `INVITE_REVOKED`, wrong-email account → 409, already-member → 409.
- **Traces to**: FR-04, FR-05

### T-13 · Projects: create with key prefix, list with counts, edit, archive, restore
- **Phase** 1 · **Depends on** T-10 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/services/projectService.ts`, `apps/api/src/routes/projects.routes.ts`, `apps/api/tests/projects.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `create` (prefix allocation + collision retry per §3.5) · `listWithCounts` (`taskCount` / `doneCount` from a grouped count, soft-deleted excluded) · `get`, `update`, `archive`, `restore`, `assertNotArchived` · activity `project.*`.
- **Done when**: `projects.int.test.ts` green — a second project named "General" gets a different prefix, counts match, archived project returns 409 `PROJECT_ARCHIVED` on PATCH, restore clears it, Viewer POST → 403.
- **Traces to**: FR-08, FR-03

### T-14 · Task core: activity writer, create (key allocation), read
- **Phase** 2 · **Depends on** T-13, T-09 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/src/services/activityService.ts`, `apps/api/src/services/taskService.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/tests/tasks.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `activityService.record(tx, {workspaceId, projectId, taskId, actorId, verb, entityType, entityId, changes})` — the only writer, always inside the caller's transaction · `taskService.create` (tx: `projects.task_counter` increment, key, rank append, label attach with the ≤5 guard, activity `task.created`) · `taskService.get` + `mapTask` → `TaskDto` with `assignees` array · routes `POST /projects/:projectId/tasks`, `GET /tasks/:taskId`.
- **Done when**: `tasks.int.test.ts` green — keys `GEN-1`, `GEN-2`; `Promise.all` of 10 creates yields 10 distinct keys; 6 labels → 409 `LABEL_LIMIT_REACHED`; Viewer POST → 403; assignee from another workspace → 422 `INVALID_ASSIGNEE`.
- **Traces to**: FR-09, FR-21

### T-15 · Task update (inline fields), soft delete, restore
- **Phase** 2 · **Depends on** T-14 · **Estimate** M · **Priority** P0
- **Files**: modify `apps/api/src/services/taskService.ts`, `apps/api/src/routes/tasks.routes.ts`, `apps/api/tests/tasks.int.test.ts`
- **Build**: `update` (tx: `SELECT … FOR UPDATE`, `assertNotArchived`, field diff → activity `task.updated`, label diff, assignee validation) · `softDelete` (`deleted_at` / `deleted_by_id` + activity `task.deleted`) · `restore` (Admin+, 410 `RETENTION_EXPIRED` past 30 days) · a status change through PATCH appends to the end of the target column.
- **Done when**: tests assert one activity row with `changes.title`, that deleted tasks vanish from board/counts/search, that restore brings one back, Viewer PATCH → 403, PATCH on an archived project → 409.
- **Traces to**: FR-10, FR-19, FR-21

### T-16 · Move: rank computation, cross-column, concurrency convergence
- **Phase** 2 · **Depends on** T-14, T-09 · **Estimate** L · **Priority** P0
- **Files**: modify `apps/api/src/services/taskService.ts`, `apps/api/src/routes/tasks.routes.ts`; create `apps/api/tests/concurrency.reorder.int.test.ts`
- **Build**: `move(taskId, {status, beforeTaskId, afterTaskId}, actorId)` implementing §3.4 steps 1–7 — project row lock, neighbour re-resolution with fallback to the nearest live neighbour, `rankBetween`, rebalance fallback, activity `task.moved` · route `POST /tasks/:taskId/move` · one retry on `P2002` from `withTransaction`.
- **Done when**: `concurrency.reorder.int.test.ts` green — 20 interleaved moves from two clients produce no duplicate rank, an unchanged task count, and a total order under `ORDER BY rank`; a single move lands strictly between its neighbours; deleting a neighbour mid-flight still lands the move.
- **Traces to**: FR-13, FR-18, NFR-05

### T-17 · Board query: columns, counts, pagination, filters
- **Phase** 2 · **Depends on** T-14 · **Estimate** L · **Priority** P0
- **Files**: `apps/api/src/services/boardService.ts`, `apps/api/src/routes/board.routes.ts`, `apps/api/tests/board.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `getBoard(projectId, filters, limit=50)` → four columns in `TASK_STATUSES` order with `count`, first page ordered by `rank`, `nextCursor` · `listColumnPage` (cursor = last rank) · one shared filter builder: `assigneeId`, `priority`, `labelIds` (EXISTS, OR within), `due` (overdue/today/week/none in the viewer's timezone), AND across types.
- **Done when**: `board.int.test.ts` green — 55 tasks → 50 + cursor then 5; every single filter and every combination returns the expected count; the whole board request issues ≤ 8 SQL statements (counted with Prisma `$on('query')`).
- **Traces to**: FR-12, FR-17, FR-11, NFR-02

### T-18 · Labels: workspace CRUD, ≤5 per task, detach on delete
- **Phase** 2 · **Depends on** T-15 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/services/labelService.ts`, `apps/api/src/routes/labels.routes.ts`, modify `apps/api/src/routes/index.ts`, `apps/api/tests/tasks.int.test.ts`
- **Build**: `list` with `usageCount`, `create` (409 `LABEL_EXISTS`), `update`, `softDelete` + hard delete of `task_labels` in the same transaction, `attach`/`detach` used by `taskService` with the ≤5 guard.
- **Done when**: `tasks.int.test.ts` gains label cases — 5 labels ok, 6th → 409, deleting a label removes it from task DTOs and from board filter results, duplicate name → 409, Member create → 403.
- **Traces to**: FR-15

### T-19 · Comments
- **Phase** 2 · **Depends on** T-14 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/src/services/commentService.ts`, `apps/api/src/routes/comments.routes.ts`, `apps/api/tests/comments.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `list` (chronological, cursor on `created_at`) · `create` (tx: insert + `tasks.comment_count` increment + activity `comment.created` with **no body** in `changes`) · Viewer may read but not write (`withTask('member')` on POST).
- **Done when**: `comments.int.test.ts` green — count bumps, ordering holds, 5 001 chars → 400, whitespace-only → 400, Viewer POST → 403 / GET → 200.
- **Traces to**: FR-16, FR-12

### T-20 · Workspace task search
- **Phase** 2 · **Depends on** T-14 · **Estimate** S · **Priority** P0
- **Files**: `apps/api/src/services/searchService.ts`, `apps/api/src/routes/search.routes.ts`, `apps/api/tests/search.int.test.ts`, modify `apps/api/src/routes/index.ts`
- **Build**: `ILIKE '%q%'` over `title` and `description`, workspace-scoped, soft-deleted excluded, `q` shorter than 2 → 400 `QUERY_TOO_SHORT`, default limit 20, newest-updated first, returns `projectName`, `status`, `assignees`.
- **Done when**: `search.int.test.ts` green — case-insensitive substring on both fields, no cross-workspace leak, deleted tasks absent, tasks in archived projects still found.
- **Traces to**: FR-18

### T-21 · Permission matrix test and the retention job
- **Phase** 2 · **Depends on** T-16, T-17, T-18, T-19, T-20 · **Estimate** M · **Priority** P0
- **Files**: `apps/api/tests/permissions.matrix.int.test.ts`, `apps/api/src/jobs/purgeSoftDeleted.ts`
- **Build**: table-driven test over 4 roles × every mutating and reading endpoint: allowed → 2xx, insufficient → 403 `FORBIDDEN_ROLE`, foreign workspace → **404** for every one of them · `purgeSoftDeleted()` hard-deletes tasks past `RETENTION_DAYS` (cascading comments and task_labels), prunes expired sessions and rate-limit windows, exposed as `npm run job:purge`.
- **Done when**: matrix test green and readable as a table of expectations; a seeded task soft-deleted 31 days ago disappears after `npm run job:purge` while its `activity_logs` row survives.
- **Traces to**: FR-20, FR-19, FR-21, NFR-05

### T-22 · Web scaffold: Vite, Tailwind, MUI theme, i18n
- **Phase** 3 · **Depends on** T-01, T-02 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/tailwind.config.ts`, `apps/web/postcss.config.js`, `apps/web/index.html`, `apps/web/.env.example`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/src/theme.ts`, `apps/web/src/styles/globals.css`, `apps/web/src/i18n/index.ts`, `apps/web/src/i18n/en.json`
- **Build**: Vite react plugin + `/api` proxy to `:3001` · `tailwind.config.ts` with `corePlugins.preflight: false` and colours imported from `THEME_TOKENS` · `theme.ts` builds the MUI theme from the same tokens, `<CssBaseline/>` in `App.tsx` · i18next init (en-US) with the key namespaces of §10.7 · `globals.css` with the board scroll utilities.
- **Done when**: `npm run dev -w apps/web` renders an MUI Typography inside a Tailwind flex row with no console warnings; `npm run build -w apps/web` succeeds; `tailwind.config.ts` contains `preflight: false`.
- **Traces to**: NFR-06, NFR-03

### T-23 · API client, query client, auth/workspace/toast contexts, permissions hook
- **Phase** 3 · **Depends on** T-22, T-03 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/api/client.ts`, `apps/web/src/api/queryClient.ts`, `apps/web/src/api/auth.api.ts`, `apps/web/src/contexts/AuthContext.tsx`, `apps/web/src/contexts/WorkspaceContext.tsx`, `apps/web/src/contexts/ToastContext.tsx`, `apps/web/src/hooks/usePermissions.ts`
- **Build**: `apiFetch` (credentials `include`, `X-CSRF-Token` from the `ttb_csrf` cookie, JSON only, envelope unwrapping, `ApiError` on `!ok`, 401 hook) · queryClient defaults (`staleTime` 30 s, `retry` 1, `refetchOnWindowFocus` false) · `AuthContext` bootstraps `['me']`, exposes `signIn`/`signOut`, and on 401 redirects to `/signin?next=…` · `WorkspaceContext` resolves `:workspaceSlug` → membership + `can()` · `ToastContext` = single snackbar queue · `usePermissions` over `CAPABILITIES`.
- **Done when**: `npm run typecheck -w apps/web` passes; the provider stack mounts cleanly in the T-39 harness; `apiFetch` surfaces `error.code` for a 404 (asserted in T-39).
- **Traces to**: FR-20, FR-02, NFR-03

### T-24 · Routing, route guards, app shell
- **Phase** 3 · **Depends on** T-23 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/routes.tsx`, `apps/web/src/components/layout/AppShell.tsx`, `…/SideRail.tsx`, `…/TopBar.tsx`, `…/WorkspaceSwitcher.tsx`, `…/RouteGuards.tsx`, `apps/web/src/screens/NotFoundScreen.tsx`
- **Build**: `createBrowserRouter` with the table in §5.1 · `RequireAuth`, `RequireAnonymous`, `RequireWorkspace(minRole)`, `RequireNoWorkspace` · `AppShell` with `<nav>`/`<main>` landmarks, skip-to-content first in tab order, offline banner · `SideRail` project list, `TopBar` breadcrumb + user menu, `WorkspaceSwitcher` MUI Menu with role chips and "Create workspace".
- **Done when**: `/w/<unknown-slug>/projects` as a non-member renders `NotFoundScreen` (never a 403 page); the first Tab stop is the skip link; the switcher lists only memberships returned by `/auth/me`.
- **Traces to**: FR-06, FR-20, NFR-03, NFR-04

### T-25 · Sign-in and sign-up screens
- **Phase** 3 · **Depends on** T-24 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/screens/SignInScreen.tsx`, `apps/web/src/screens/SignUpScreen.tsx`, modify `apps/web/src/routes.tsx`
- **Build**: react-hook-form + `zodResolver` on the shared `signInSchema` / `signUpSchema` · per-field errors from `details.issues` · one generic banner for `INVALID_CREDENTIALS`, a lockout notice for `AUTH_LOCKED` with the remaining minutes · pending submit state · sign-up success → `/onboarding/workspace`.
- **Done when**: manual run shows one generic message for a wrong password and the lockout notice on the 6th attempt; `npm run typecheck -w apps/web` passes.
- **Traces to**: FR-01, FR-02

### T-26 · Workspace onboarding and project list
- **Phase** 3 · **Depends on** T-25 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/api/workspaces.api.ts`, `apps/web/src/api/projects.api.ts`, `apps/web/src/hooks/useProjects.ts`, `apps/web/src/components/projects/ProjectCard.tsx`, `…/ProjectDialog.tsx`, `…/ProjectGrid.tsx`, `apps/web/src/screens/WorkspaceOnboardingScreen.tsx`, `apps/web/src/screens/ProjectListScreen.tsx`
- **Build**: project list/create/update/archive/restore API + `useProjects` with optimistic archive · `ProjectDialog` (name ≤ 80, description, colour swatches) · `ProjectGrid` responsive, archived toggle, skeleton and empty states · onboarding single-field form → `POST /workspaces` → navigate to the `General` board.
- **Done when**: creating a workspace lands on its General board; cards show taskCount/doneCount; the archived toggle filters; the empty-state CTA opens the dialog.
- **Traces to**: FR-03, FR-08

### T-27 · Common components
- **Phase** 3 · **Depends on** T-22 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/components/common/Avatar.tsx`, `…/Chips.tsx`, `…/ConfirmDialog.tsx`, `…/EmptyState.tsx`, `…/Skeletons.tsx`, `…/LiveRegion.tsx`, `…/ErrorPanel.tsx`
- **Build**: `Avatar` (initials + deterministic colour) · `Chips` exporting `PriorityChip`, `RoleChip`, `LabelChip`, `DueDateChip` (overdue/today states from `utils/dates`) · `ConfirmDialog` (MUI Dialog, Cancel focused, focus restored) · `EmptyState`, `Skeletons` (column/card/drawer), `ErrorPanel` · `LiveRegion` = one `aria-live="polite"` + one `assertive` region via portal.
- **Done when**: every chip renders text (never colour-only), the dialog returns focus to its trigger, and the skeletons match the final layout height (no layout shift on load).
- **Traces to**: NFR-03, FR-12

### T-28 · Board data: API, hook, screen, board grid
- **Phase** 4 · **Depends on** T-24, T-27 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/api/tasks.api.ts`, `apps/web/src/hooks/useBoard.ts`, `apps/web/src/screens/BoardScreen.tsx`, `apps/web/src/components/board/BoardView.tsx`
- **Build**: `getBoard` / `listColumnPage` API functions · `useBoard(projectId, filters)` + `loadMoreColumn(status)` · `BoardScreen` header (project name, view toggle placeholder, "New task", FilterBar slot) and drawer slot driven by `?task=` · `BoardView` renders the four columns from the server response with loading skeletons, `ErrorPanel` retry and the "No tasks match" state.
- **Done when**: the board renders whatever columns the API returns (no hard-coded list of four), shows skeletons while loading, and keeps the last-good cache on error.
- **Traces to**: FR-12, FR-11

### T-29 · Board column and task card
- **Phase** 4 · **Depends on** T-28, T-27 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/components/board/BoardColumn.tsx`, `apps/web/src/components/board/TaskCard.tsx`
- **Build**: `BoardColumn` — `role="region"` + `aria-labelledby` the header, count inside the header text, card list, "Load more" when `nextCursor`, per-column empty CTA, quick-add slot · `TaskCard` — focusable `article`, `aria-roledescription="draggable card"`, `aria-label` = key + title + status, label chips, priority chip, avatar, due chip, comment count, menu slot.
- **Done when**: 55 tasks render 50 cards plus a load-more control; an empty column shows its CTA; the accessible name reads "GEN-12 — … , In Progress" (asserted in T-39).
- **Traces to**: FR-12, NFR-03

### T-30 · Quick add: create a task from a column
- **Phase** 4 · **Depends on** T-29 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/components/board/QuickAddCard.tsx`, `apps/web/src/hooks/useTaskMutations.ts`, modify `apps/web/src/components/board/BoardColumn.tsx`
- **Build**: `QuickAddCard` textarea (Enter submits, Shift+Enter newline, Esc cancels, pending spinner) · `useTaskMutations.createTask` with an optimistic temp card at the end of the target column · server response replaces the temp card with the real key · failure removes the temp card and toasts.
- **Done when**: the card appears instantly with a placeholder key, then shows `GEN-n`; a forced failure removes it and shows the error toast with no ghost card left behind.
- **Traces to**: FR-09, FR-12

### T-31 · Task drawer with inline edit and optimistic save
- **Phase** 4 · **Depends on** T-29, T-11 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/components/task/TaskDrawer.tsx`, `…/InlineTextField.tsx`, `…/TaskMetaFields.tsx`, `…/DeleteTaskDialog.tsx`, `apps/web/src/hooks/useTask.ts`, modify `apps/web/src/hooks/useTaskMutations.ts`, `apps/web/src/api/tasks.api.ts`, `apps/web/src/screens/BoardScreen.tsx`
- **Build**: `useTask` query with prefetch on card hover/focus · `TaskDrawer` (MUI Drawer, focus trap and restore, Esc closes, syncs `?task=`) · `InlineTextField` blur-to-save with a "Saved" indicator, `aria-busy` while saving, revert + toast on error · `TaskMetaFields` (status / assignee / priority / due) · `DeleteTaskDialog` on top of `ConfirmDialog` · `patchField` mutation with snapshot/rollback (§5.4).
- **Done when**: editing the title then blurring sends exactly one PATCH; a forced 500 reverts the value and toasts; a Viewer sees disabled fields and no delete action.
- **Traces to**: FR-10, FR-13, FR-14

### T-32 · Labels UI
- **Phase** 4 · **Depends on** T-31, T-18 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/api/labels.api.ts`, `apps/web/src/hooks/useLabels.ts`, `apps/web/src/components/labels/LabelManager.tsx`, `apps/web/src/components/task/TaskLabelsField.tsx`
- **Build**: label CRUD API + `useLabels` invalidating `['workspace', id, 'labels']` and `['board', …]` · `LabelManager` dialog (create / rename / recolour / delete with confirm) · `TaskLabelsField` multi-select capped at 5 with inline creation and removable chips.
- **Done when**: the 6th label is blocked in the UI and by the API; deleting a label removes its chips from the open drawer and from the board filters after invalidation.
- **Traces to**: FR-15

### T-33 · Comments UI
- **Phase** 4 · **Depends on** T-31, T-19 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/api/comments.api.ts`, `apps/web/src/hooks/useComments.ts`, `apps/web/src/components/task/CommentThread.tsx`, `…/CommentComposer.tsx`, modify `apps/web/src/components/task/TaskDrawer.tsx`
- **Build**: list/create API + hook with optimistic append (temp id) · relative timestamps via `date-fns` · 5 000-character counter and disabled submit when empty · Viewer sees a disabled composer with an explanation · empty state "No comments yet".
- **Done when**: a posted comment appears instantly and the card's comment count increments; a failed post removes the temp comment and toasts.
- **Traces to**: FR-16, FR-12

### T-34 · Board filters and workspace search UI
- **Phase** 4 · **Depends on** T-29, T-20 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/hooks/useBoardFilters.ts`, `apps/web/src/components/board/FilterBar.tsx`, `…/FilterChips.tsx`, `…/BoardSearchField.tsx`, `apps/web/src/api/search.api.ts`, `apps/web/src/screens/SearchScreen.tsx`
- **Build**: filter state ⇄ `URLSearchParams` (`assignee`, `priority`, `labels`, `due`; defaults omitted) · `FilterBar` with MUI Select/Autocomplete, a result count, and "Clear all" · `FilterChips` with `aria-label="Remove filter: …"` · `BoardSearchField` debounced 300 ms → `/w/:slug/search?q=` · `SearchScreen` rows (key, title, project, status) that open the drawer in context.
- **Done when**: changing a filter updates the URL and the query key; a refresh preserves filters; "Clear all" removes every parameter; the result count equals the sum of column counts.
- **Traces to**: FR-17, FR-18

### T-35 · Drag and drop with optimistic persist and rollback
- **Phase** 4 · **Depends on** T-29, T-16 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/components/board/useBoardDnd.ts`, `…/DragOverlayCard.tsx`, modify `apps/web/src/components/board/TaskCard.tsx`, `…/BoardColumn.tsx`, `…/BoardView.tsx`, `apps/web/src/hooks/useTaskMutations.ts`, `apps/web/src/api/tasks.api.ts`
- **Build**: `DndContext` with `PointerSensor` (distance 8), `TouchSensor`, `KeyboardSensor` + `sortableKeyboardCoordinates`, `closestCorners`, one `SortableContext` per column, `<DragOverlay>` · `onDragOver` local cross-column preview · `onDragEnd` computes `{status, beforeTaskId, afterTaskId}` (never a rank) and calls the move mutation with snapshot → patch → rollback → invalidate · provisional rank from `@ttb/shared` `utils/rank`.
- **Done when**: a drag within a column reorders and persists; a drag across columns changes status and persists; a 500 response restores the card and shows "Couldn't move task — restored" with no duplicate card (asserted in T-42).
- **Traces to**: FR-13, NFR-02, NFR-05

### T-36 · Keyboard move and screen-reader announcements
- **Phase** 4 · **Depends on** T-35, T-27 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/components/board/TaskCardMenu.tsx`, `apps/web/src/hooks/useAnnouncer.ts`, modify `apps/web/src/components/board/TaskCard.tsx`, `…/useBoardDnd.ts`, `…/BoardView.tsx`
- **Build**: `TaskCardMenu` MUI Menu ("Move to…" × 4, Open, Delete) opened with Enter/Space · `Alt+←` / `Alt+→` on a focused card moves to the previous/next status · `useAnnouncer` writing into the `LiveRegion` · announcement on success ("Moved GEN-12 to In Progress") **and** on rollback · the card references the live region via `aria-describedby`.
- **Done when**: keyboard only — focus a card, open the menu, choose In Progress → the card changes column and the live region text is asserted in T-42's spec.
- **Traces to**: FR-14, NFR-03

### T-37 · Members and invites UI
- **Phase** 4 · **Depends on** T-24, T-12 · **Estimate** L · **Priority** P0
- **Files**: `apps/web/src/api/members.api.ts`, `apps/web/src/components/members/MemberTable.tsx`, `…/PendingInvites.tsx`, `…/InviteDialog.tsx`, `apps/web/src/screens/MembersScreen.tsx`, `apps/web/src/screens/AcceptInviteScreen.tsx`
- **Build**: member + invite API functions · `MemberTable` with a role Select disabled for the last Owner and for an Admin acting on an Owner, plus remove with confirmation · `PendingInvites` (email, role, expiry, Copy link, Revoke) · `InviteDialog` returning a copyable URL · `AcceptInviteScreen` rendering the four states with inline sign-in/sign-up.
- **Done when**: the invite flow works end to end manually; the last Owner's select is disabled with a tooltip; an expired link shows "invite no longer valid" with a CTA back to the dashboard.
- **Traces to**: FR-04, FR-05, FR-07

### T-38 · Workspace settings and profile screens
- **Phase** 4 · **Depends on** T-24, T-10 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/components/settings/WorkspaceGeneral.tsx`, `…/ProfileSettings.tsx`, `apps/web/src/screens/WorkspaceGeneralScreen.tsx`, `apps/web/src/screens/ProfileScreen.tsx`
- **Build**: workspace name/description form (Owner only) + danger zone with typed-name confirmation → `DELETE /workspaces/:id` · profile form (display name, avatar colour, timezone) + sign out · saved indicators.
- **Done when**: an Owner can rename and delete with the confirmation enforced; a non-Owner cannot reach the route (guard) and gets 403 if the request is forced.
- **Traces to**: FR-03, FR-02

### T-39 · Web test harness + board component tests
- **Phase** 5 · **Depends on** T-36, T-29 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/test/setup.ts`, `apps/web/src/test/utils/renderWithProviders.tsx`, `apps/web/src/test/TaskCard.test.tsx`, `apps/web/src/test/BoardColumn.test.tsx`
- **Build**: jsdom + jest-dom + MSW server (handlers for `/auth/me` and the board) + `matchMedia` / `ResizeObserver` stubs · `renderWithProviders` (query client, theme, toast, router) · `TaskCard.test` (accessible name, chips, menu items, `aria-roledescription`) · `BoardColumn.test` (count, empty CTA, load more, 50-card cap).
- **Done when**: `npm test -w apps/web` green with these two files.
- **Traces to**: FR-12, NFR-03

### T-40 · Component tests: drawer, filters, invite dialog, workspace switcher
- **Phase** 5 · **Depends on** T-39, T-31, T-34, T-37 · **Estimate** M · **Priority** P0
- **Files**: `apps/web/src/test/TaskDrawer.test.tsx`, `apps/web/src/test/FilterBar.test.tsx`, `apps/web/src/test/InviteDialog.test.tsx`, `apps/web/src/test/WorkspaceSwitcher.test.tsx`
- **Build**: per-test MSW handlers · drawer: inline edit fires one PATCH, a 500 reverts and toasts, Viewer is read-only · FilterBar: writes URL params, shows the count, clears all · InviteDialog: creates an invite and shows the copyable link · WorkspaceSwitcher: lists memberships with roles and highlights the last used.
- **Done when**: four files green; at least one test asserts the optimistic-then-revert path.
- **Traces to**: FR-10, FR-17, FR-04, FR-06

### T-41 · E2E setup plus PRD flow 1 and flow 2
- **Phase** 5 · **Depends on** T-40, T-33 · **Estimate** L · **Priority** P0
- **Files**: `e2e/playwright.config.ts`, `e2e/fixtures/seed.ts`, `e2e/tests/flow1-happy-path.spec.ts`, `e2e/tests/flow2-invite.spec.ts`
- **Build**: Playwright config with a `webServer` for api + web, one worker (shared DB), `baseURL`, trace on retry · fixture that creates a user/workspace/project through the API and returns the storage state · flow 1 (sign-up → workspace → General board → quick add → drawer edits → drag → comment) · flow 2 (invite → copy link → accept as a new user → assign a task → Viewer sees the read-only banner).
- **Done when**: `npm run test:e2e` green for both specs against a freshly seeded database.
- **Traces to**: FR-01…FR-16, FR-20

### T-42 · E2E: drag failure rollback and keyboard move
- **Phase** 5 · **Depends on** T-41, T-35 · **Estimate** M · **Priority** P0
- **Files**: `e2e/tests/flow3-drag-failure.spec.ts`, `e2e/tests/keyboard-move.spec.ts`
- **Build**: intercept `**/tasks/*/move` and return 500, assert the card returns to In Review, the snackbar text, and an unchanged card count (no ghost, no duplicate) · keyboard spec: focus a card → open the menu → "Move to In Progress" → assert the column change **and** the `aria-live` text; a second case for `Alt+→`.
- **Done when**: both specs green, and the failure spec fails if the optimistic rollback is removed (verified by temporarily disabling it).
- **Traces to**: FR-13, FR-14, NFR-05

### T-43 · Accessibility pass with axe
- **Phase** 5 · **Depends on** T-41 · **Estimate** M · **Priority** P0
- **Files**: `e2e/tests/a11y.spec.ts`
- **Build**: axe scans on S1, S2, S7, S9, S10 and S12 with a zero serious/critical threshold; fix the violations found in the affected components (focus visibility, labels, contrast, landmarks, dialog focus restore).
- **Done when**: axe reports 0 serious/critical on all six screens; a documented manual keyboard run-through (tab order, dialog trap and restore, card move) passes and is linked in the PR.
- **Traces to**: NFR-03, FR-14

### T-44 · Final gate and documentation
- **Phase** 5 · **Depends on** T-42, T-43 · **Estimate** S · **Priority** P0
- **Files**: `README.md`, `docs/ARCHITECTURE.md`, `docs/TASKS.md` (and `docs/PRD.md` as the read-only reference)
- **Build**: run the full gate (`lint`, `typecheck`, `test`, `test:int`, `test:e2e`); update the README with the seeded accounts and the NFR-02 measurement procedure; record the measured board FMP and mutation p95 on the 200-task seed; reconcile any file or endpoint that drifted from ARCHITECTURE §2/§4.
- **Done when**: all five commands green on a clean clone; the README quickstart gets a new engineer from clone to a working board in under 10 minutes.
- **Traces to**: all P0, NFR-02

---

## Traceability matrix

| FR | Requirement (short) | Tasks |
|---|---|---|
| FR-01 | Sign-up / sign-in, 7-day idle session | T-07, T-08, T-09, T-25, T-41 |
| FR-02 | Sign-out invalidates server-side | T-09, T-23, T-25, T-38 |
| FR-03 | Create workspace, Owner, unique slug | T-10, T-13, T-26, T-38 |
| FR-04 | Invite: single-use, 7-day, hashed, revocable, Pending list | T-12, T-37, T-40 |
| FR-05 | Accept invite with the assigned role | T-12, T-37, T-41 |
| FR-06 | Workspace switcher, remembers last | T-10, T-24, T-40 |
| FR-07 | Members + roles, last Owner protected | T-11, T-37 |
| FR-08 | Projects: create, list with counts, edit, archive, restore | T-13, T-26 |
| FR-09 | Create task, auto key, optional fields | T-14, T-30 |
| FR-10 | Task drawer inline edit, optimistic + revert | T-15, T-31, T-40 |
| FR-11 | Fixed four ordered statuses | T-02, T-14, T-17, T-28 |
| FR-12 | Board: cards, counts, quick add, load more | T-17, T-29, T-30, T-33, T-39 |
| FR-13 | Drag across/within columns, optimistic, rollback, toast | T-16, T-35, T-42 |
| FR-14 | Keyboard move + screen-reader announcement | T-03, T-36, T-42, T-43 |
| FR-15 | Workspace labels, ≤5 per task, detach on delete | T-18, T-32 |
| FR-16 | Comments, chronological, Viewer cannot comment | T-19, T-33 |
| FR-17 | Board filters (assignee/priority/label/due) | T-17, T-34, T-40 |
| FR-18 | Workspace search on title + description | T-20, T-34 |
| FR-19 | Soft delete + 30-day retention | T-06, T-15, T-21 |
| FR-20 | Role model enforced server-side, cross-workspace 404 | T-10, T-21, T-23, T-24 |
| FR-21 | Audit fields + append-only activity events | T-05, T-11, T-14, T-15, T-21 |

Every FR-01…FR-21 appears at least twice (design + enforcement or UI). Every one of the 194 files in ARCHITECTURE §2 is listed by at least one task.

## Explicitly NOT in this plan

- **All P1/P2 requirements** — FR-22 … FR-40. No password reset, email verification, notifications, mentions, activity feed UI, attachments, WIP limits, swimlanes, keyboard shortcuts (`N`/`/`/`?`), list view, polling, comment edit/delete, profile timezone UI beyond the settings form, presence/WebSocket, automation rules, share links, integrations, multi-assignee, subtasks, custom statuses, export, account deletion. ARCHITECTURE §11 states where each one slots in.
- **Billing, plans, seats** (PRD Q4).
- **Project-level permissions** — access stays workspace-wide (PRD Q3).
- **A dedicated "transfer ownership" endpoint** — an Owner promoting another member to `OWNER` is the transfer (ARCHITECTURE §12 item 3).
- **Project hard delete** — archive/restore only (ARCHITECTURE §12 item 4).
- **A real email provider** — `EMAIL_TRANSPORT=console`; invite links are always copyable (PRD Q6).
- **Dark mode, avatar uploads, rich-text comments, mobile apps, SSO/2FA** (PRD §8).
- **Any application code in this planning deliverable** — only `docs/ARCHITECTURE.md` and `docs/TASKS.md` were written.
