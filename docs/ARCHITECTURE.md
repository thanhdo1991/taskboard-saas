# ARCHITECTURE — Team Task Board SaaS (v1 / P0)

| Field | Value |
|---|---|
| Document | Architecture & technical design (implementation-ready) |
| Author | Gao (Architect) |
| Input | `docs/PRD.md` (Xu, PM) — FR-01..FR-21 = P0 scope |
| Scope | Architecture + design only. **No application code in this document.** Task breakdown lives in `docs/TASKS.md`. |
| Target | P0 only. P1/P2 are *not* implemented but the design must not block them (§11). |

---

## 1. Solution Overview & Stack Decision

### 1.1 Shape of the system

A single-page React client and a JSON API on the same origin, backed by one relational database.

```
Browser (Vite/React SPA)
   │  HTTPS, cookie session + CSRF header
   ▼
apps/api  (Fastify, stateless, N instances behind a load balancer)
   │  Prisma
   ▼
PostgreSQL 16  (sessions, rate limits, all product data)
```

Design drivers taken from the PRD:

- **Security first (NFR-01, FR-20):** authorization is decided per object on the server; the client only *hides* UI. Every workspace-scoped route passes through one guard chain (§4.3).
- **Stateless app tier (NFR-09):** sessions, rate-limit counters and everything else live in Postgres. No sticky sessions, no in-memory cache that matters. The API can be scaled horizontally from day one.
- **Optimistic UI with a real rollback path (NFR-05, FR-13):** the only hard part of the product is ordering. It gets a dedicated algorithm (§3.4) and a dedicated concurrency test.
- **Boring, typed, shared contracts:** one Zod schema package (`packages/shared`) consumed by both the API boundary and the React forms, so "valid on the client" and "valid on the server" cannot drift.

### 1.2 Decision table

| Decision | Choice | Alternatives considered | Why |
|---|---|---|---|
| Repo layout | npm workspaces monorepo: `apps/web`, `apps/api`, `packages/shared`, `e2e` | separate repos; Nx/Turborepo | Two apps + one shared contract package does not need a build-graph tool. npm workspaces needs zero extra tooling and keeps one `npm install`. |
| API runtime | **Node 22 LTS + TypeScript 5**, **Fastify 5** | Express 4; NestJS; Go; Python/FastAPI | Fastify: built-in pino structured logging (NFR-07), `inject()` for HTTP-level integration tests without opening a socket, schema-agnostic validation hooks, 2–3× Express throughput. Express 4 lacks a request-scoped logger and needs extra deps for the same result. NestJS adds DI/ceremony the team does not need for ~40 endpoints. |
| Database | **PostgreSQL 16** (dev via `docker-compose`) | SQLite; MySQL | We need partial unique indexes (`WHERE deleted_at IS NULL`), native enums, `pg_trgm` GIN for substring search, and `SELECT … FOR UPDATE` row locks for the reorder algorithm. SQLite cannot do partial indexes with the same semantics or `FOR UPDATE`. **No SQLite dev path** — one engine everywhere avoids "works locally" drift. |
| ORM | **Prisma 6** + hand-edited SQL migrations | Drizzle; Kysely; raw `pg` | Prisma gives typed result shapes for ~25 models and a first-class migration history. Where Prisma's DSL falls short (partial indexes, trigram, `COLLATE "C"`) we author the migration SQL by hand (`migrate dev --create-only`) — supported, not a workaround. |
| Auth | **Server-side session**: opaque 32-byte token, SHA-256 hash in `sessions`, `httpOnly` cookie | JWT; cookie-signed stateless session | FR-02 requires *server-side* invalidation on sign-out, and NFR-09 forbids in-memory state → the session must be a DB row. A JWT would need a denylist table anyway, i.e. the same DB round-trip plus more moving parts. |
| CSRF | **Double-submit + session-bound token**: `sessions.csrf_token`, mirrored in a readable `ttb_csrf` cookie, echoed in `X-CSRF-Token` | `SameSite=Strict` only; Origin check only | `SameSite=Strict` breaks invite links from email (top-level navigation from another site). Origin check alone fails behind proxies. The bound token also survives sub-domain scenarios. |
| Password KDF | **argon2id** (`node-argon2`), m=19456 KiB, t=2, p=1 (OWASP 2024 baseline) | bcrypt cost 12; scrypt | NFR-01 says "memory-hard KDF". argon2id is the current recommendation; bcrypt is not memory-hard. Params are env-tunable so they can be raised without a code change. |
| Validation | **Zod 3** schemas in `packages/shared`, applied at the API boundary *and* via `@hookform/resolvers/zod` in the client | fastify JSON Schema; yup; valibot | One definition, two consumers. fastify's native JSON Schema would force us to maintain a second copy of every rule for the client. |
| Task ordering | **Lexicographic rank keys** (base-62 fractional indexing) in `tasks.rank`, scoped to `(project_id, status)` | spaced integers (`1024`, `2048`, …); full renumber | A single-card move is **one UPDATE** instead of an O(n) renumber, and there is no "ran out of space" state until ~10^6 inserts into the same gap. Spaced integers need periodic rebalancing writes that cause write amplification and lost-update races. |
| Rate limiting | **Postgres-backed fixed-window counters** (`rate_limit_counters`) via our own 30-line service | `@fastify/rate-limit` default memory store; Redis | Memory store breaks with >1 instance (NFR-09). Redis is another infra dependency for a 10 req/min limit. Postgres `INSERT … ON CONFLICT DO UPDATE` is atomic and free. |
| Email | `EmailService` interface, `ConsoleEmailSender` in dev, SMTP sender behind the same interface | real provider SDK now | PRD Q6: invite links are always copyable, so email failure must never block. The interface is the seam; a provider is a later, isolated change. |
| Frontend data | **TanStack Query 5** + optimistic mutations; ~zero global client state | Redux Toolkit; Zustand + fetch; SWR | Query owns server state, cache keys, rollback (`onError` → restore snapshot) and refetch-on-focus for free. Redux would duplicate all of it. |
| DnD | **dnd-kit** (`@dnd-kit/core` + `sortable`) with `PointerSensor` + `KeyboardSensor`, `DragOverlay` | react-beautiful-dnd; HTML5 native DnD | react-beautiful-dnd is unmaintained and its a11y story is weaker; native HTML5 DnD has no touch support (NFR-08) and no keyboard story at all. dnd-kit ships a keyboard sensor with coordinate getters and screen-reader announcements. |
| UI styling | **MUI 5** for interactive primitives (dialog, menu, select, autocomplete, snackbar, focus trap) + **Tailwind 3** for layout/spacing/board grid, `preflight: false`, one token source | Tailwind only; MUI only | PRD fixes both. MUI gives WCAG-grade focus management we would otherwise hand-roll; Tailwind makes the 4-column board grid trivial. `preflight: false` is mandatory to stop Tailwind's reset from fighting MUI's baseline (§5.6). |
| Testing | **Vitest** (unit + component, jsdom, MSW) · **`fastify.inject`** (API integration, no socket) · **Playwright** (E2E + axe) | Jest; supertest; Cypress | One runner for shared/web/api units; `inject` is faster and more deterministic than supertest against a listening server; Playwright gives us real drag + real keyboard for FR-13/FR-14. |
| Lint/format | ESLint 9 flat config + `typescript-eslint` + Prettier | Biome | Team familiarity; flat config is one file at the root shared by all workspaces. |

---

## 2. Repository & File Structure

Monorepo root is the project directory. **194 files** are listed below (195 entries including the pre-existing `docs/PRD.md`) — above the 90–140 guideline. The overage is deliberate and concentrated in two places: (a) 22 test files, which the PRD's security and concurrency requirements make non-optional, and (b) one-file-per-component under `board/` and `task/`, where drag, optimistic save and a11y logic live. Merging those would produce 400-line components that nobody can review.

Legend: `[later]` = P1/P2, **not created in this plan** — listed only to show where it slots in.

```
team_task_board/
├── package.json                      # npm workspaces root: dev/build/test/lint/typecheck scripts
├── tsconfig.base.json                # shared compiler options + path aliases (@ttb/shared, @/)
├── eslint.config.js                  # ESLint 9 flat config for all workspaces
├── .prettierrc.json                  # formatting rules (single source)
├── .editorconfig                     # editor defaults
├── .gitignore                        # node_modules, dist, .env, coverage, test-results
├── .nvmrc                            # 22
├── docker-compose.yml                # postgres:16 for local dev + test DB
├── README.md                         # quickstart: install, migrate, seed, dev, test
│
├── docs/
│   ├── PRD.md                        # (exists) product requirements
│   ├── ARCHITECTURE.md               # this document
│   └── TASKS.md                      # dependency-ordered task list
│
├── packages/shared/                  # contract package: types, enums, zod schemas, tokens
│   ├── package.json                  # name @ttb/shared, exports ./src/index.ts, deps: zod, fractional-indexing
│   ├── tsconfig.json                 # composite project, no emit
│   └── src/
│       ├── index.ts                  # barrel re-export of everything below
│       ├── constants/enums.ts        # TASK_STATUSES (ordered), TASK_PRIORITIES, ROLES, INVITE_STATUSES, PALETTE
│       ├── constants/limits.ts       # TITLE_MAX=140, DESC_MAX, COMMENT_MAX=5000, LABELS_PER_TASK=5, BOARD_PAGE=50, INVITE_TTL_DAYS=7
│       ├── constants/errors.ts       # ERROR_CODES union + default messages (single source for client + server)
│       ├── theme/tokens.ts           # THEME_TOKENS: color, spacing, radius, typography — consumed by MUI theme AND tailwind.config
│       ├── types/api.ts              # ApiError envelope, Paginated<T>, Cursor, Id, IsoDate, entity DTOs (TaskDto, BoardColumnDto…)
│       ├── schemas/auth.ts           # signUpSchema, signInSchema, credentials rules, password strength
│       ├── schemas/workspace.ts      # createWorkspaceSchema, updateWorkspaceSchema, workspaceSlug rules
│       ├── schemas/invite.ts         # createInviteSchema, acceptInviteSchema, inviteRole rules
│       ├── schemas/member.ts         # updateMemberRoleSchema, memberListQuery
│       ├── schemas/project.ts        # createProjectSchema, updateProjectSchema, projectListQuery
│       ├── schemas/task.ts           # createTaskSchema, updateTaskSchema, moveTaskSchema, boardFiltersSchema (assignee/priority/label/due)
│       ├── schemas/label.ts          # createLabelSchema, updateLabelSchema, labelIds (≤5) refinement
│       ├── schemas/comment.ts        # createCommentSchema (body ≤5000, non-empty after trim)
│       ├── utils/taskKey.ts          # formatTaskKey(prefix, n) → "GEN-12", parseTaskKey
│       ├── utils/dates.ts            # toIsoUtc, toDateOnly, isOverdue(dateOnly, tz), relativeTime helpers
│       ├── utils/rank.ts             # rankBetween/rankAfter/rankBefore/rebalanceRanks — base-62 lexicographic keys (shared by API write path and client optimistic preview)
│       ├── utils/permissions.ts      # ROLE_RANK, hasRole(role, min), CAPABILITIES matrix (shared by API guards and UI)
│       ├── utils/permissions.test.ts # unit: hierarchy + every capability row of the PRD matrix
│       ├── utils/rank.test.ts        # unit: ordering invariants, midpoint stability, 10k successive appends, rebalance
│       └── schemas/task.test.ts      # unit: label limit, status/priority enums, filter coercion, title trimming
│
├── apps/api/
│   ├── package.json                  # deps: fastify, @fastify/cookie, @fastify/cors, @fastify/helmet, @prisma/client, argon2, zod, @ttb/shared
│   ├── tsconfig.json                 # extends base, outDir dist, types node
│   ├── vitest.config.ts              # node env, setup file for test DB, sequential runs
│   ├── .env.example                  # every env var from §7.11 with dev defaults
│   ├── prisma/
│   │   ├── schema.prisma             # all 12 models + 3 enums (§3.1)
│   │   ├── migrations/0001_init/migration.sql   # hand-tuned SQL: partial unique indexes, COLLATE "C", pg_trgm GIN, CHECK constraints
│   │   └── seed.ts                   # 6 users (one per role) + 2 workspaces + 3 projects + ~200 tasks + labels + comments + invites
│   ├── src/
│   │   ├── main.ts                   # entrypoint: buildServer() → listen(PORT), graceful shutdown
│   │   ├── server.ts                 # buildServer(): registers plugins in order + registerRoutes(); returns FastifyInstance
│   │   ├── env.ts                    # zod-parsed process.env → typed `env` object, fails fast on boot
│   │   ├── types/fastify.d.ts        # module augmentation: req.auth, req.membership, req.workspaceId, req.requestId
│   │   ├── plugins/
│   │   │   ├── prisma.ts             # decorates app.prisma + app.withTransaction(fn)
│   │   │   ├── security.ts           # @fastify/cookie, @fastify/helmet, @fastify/cors(credentials), csrf double-submit preHandler
│   │   │   ├── requestContext.ts     # x-request-id / uuid → req.id, pino child logger with userId+workspaceId, redaction paths
│   │   │   ├── errorHandler.ts       # AppError|ZodError|Prisma error → { error: { code, message, details } }, 500 fallback + logging
│   │   │   └── rateLimit.ts          # onRequest hook applying per-route limits declared in route config
│   │   ├── lib/
│   │   │   ├── errors.ts             # AppError + Validation/Unauthenticated/Forbidden/NotFound/Conflict/RateLimit subclasses
│   │   │   ├── crypto.ts             # randomToken(32), sha256Hex, slugify(name), keyPrefixFrom(name)
│   │   │   ├── password.ts           # hashPassword/verifyPassword (argon2id, params from env), needsRehash
│   │   │   ├── password.test.ts      # unit: hash≠plaintext, verify true/false, tampered hash fails
│   │   │   └── transaction.ts        # withTransaction(fn) wrapper + retry-once on P2002 (rank / key races)
│   │   ├── middleware/
│   │   │   ├── authenticate.ts       # session cookie → session row (hash lookup) → req.auth; sliding-expiry touch; 401 otherwise
│   │   │   └── guards.ts             # withWorkspace(minRole), withProject(minRole), withTask(minRole), withWorkspaceFromBody — non-member → 404
│   │   ├── services/
│   │   │   ├── authService.ts        # signUp, signIn (lockout counters), signOut, getMe, rotateSession, buildSessionPayload
│   │   │   ├── rateLimitService.ts   # hit(key, windowSec, limit) → {allowed, remaining, resetAt}; atomic upsert; pruneWindows
│   │   │   ├── workspaceService.ts   # createWorkspace (+ owner membership + General project in one tx), listForUser, update, delete
│   │   │   ├── membershipService.ts  # list, changeRole, removeMember (+ unassign tasks), countOwners, last-owner guard
│   │   │   ├── inviteService.ts      # create (hash token, 7d), listPending, revoke, resolveByToken, accept
│   │   │   ├── email.ts              # EmailService interface + ConsoleEmailSender + SmtpEmailSender (disabled in P0)
│   │   │   ├── projectService.ts     # create (key prefix allocation), listWithCounts, get, update, archive, restore, assertNotArchived
│   │   │   ├── taskService.ts        # create (key counter), get, update (field diff → activity), move (rank), softDelete, restore, assertEditable
│   │   │   ├── boardService.ts       # getBoard (columns + first page + counts), listColumnPage (filters + cursor)
│   │   │   ├── labelService.ts       # list, create, update, softDelete (+detach), attach/detach with ≤5 guard
│   │   │   ├── commentService.ts     # list (cursor), create (+comment_count bump + activity)
│   │   │   ├── searchService.ts      # searchTasks (ILIKE on title/description, workspace-scoped, excludes deleted)
│   │   │   └── activityService.ts    # record(tx, event) — append-only writer used inside mutation transactions
│   │   ├── routes/
│   │   │   ├── index.ts              # registerRoutes(app): mounts every module under /api/v1
│   │   │   ├── auth.routes.ts        # POST /auth/signup|signin|signout, GET /auth/me, GET /auth/csrf
│   │   │   ├── workspaces.routes.ts  # POST/GET /workspaces, GET/PATCH/DELETE /workspaces/:workspaceId
│   │   │   ├── invites.routes.ts     # POST/GET workspace invites, POST revoke, GET /invites/:token, POST /invites/:token/accept
│   │   │   ├── members.routes.ts     # GET/PATCH/DELETE /workspaces/:workspaceId/members[/:userId]
│   │   │   ├── projects.routes.ts    # GET/POST workspace projects, GET/PATCH /projects/:projectId, archive, restore
│   │   │   ├── tasks.routes.ts       # POST project tasks, GET/PATCH/DELETE /tasks/:taskId, POST move, POST restore
│   │   │   ├── board.routes.ts       # GET /projects/:projectId/board, GET /projects/:projectId/tasks (filtered page)
│   │   │   ├── labels.routes.ts      # GET/POST workspace labels, PATCH/DELETE /labels/:labelId
│   │   │   ├── comments.routes.ts    # GET/POST /tasks/:taskId/comments
│   │   │   └── search.routes.ts      # GET /workspaces/:workspaceId/search/tasks
│   │   ├── jobs/purgeSoftDeleted.ts  # hard-deletes tasks/comments/labels past 30-day retention; prunes expired sessions + rate windows
│   ├── tests/
│   │   ├── helpers/app.ts            # buildTestApp(): inject-ready app + cookie jar + csrf helper + createUser/createWorkspace factories
│   │   ├── helpers/db.ts             # truncateAll(), runMigrations(), seedBaseline()
│   │   ├── auth.int.test.ts          # signup/signin/signout/me, cookie flags, rotation, lockout after 5 failures, 10/min IP limit, replay after logout → 401
│   │   ├── invite.int.test.ts        # create/list/revoke, hash-only storage, 7-day expiry, reuse → 410, email mismatch → 409
│   │   ├── members.int.test.ts       # role change, last-owner 409, removal unassigns tasks, non-admin 403
│   │   ├── projects.int.test.ts      # General auto-create, key prefix uniqueness, counts, archive read-only, restore
│   │   ├── tasks.int.test.ts         # create (key allocation under concurrency), patch diff → activity, soft delete excluded from board, ≤5 labels
│   │   ├── board.int.test.ts         # column order/counts, 50-card pagination cursor, every filter combination, AND/OR semantics
│   │   ├── comments.int.test.ts      # create/list, count bump, Viewer → 403, 5001 chars → 400
│   │   ├── search.int.test.ts        # substring on title+desc, case-insensitive, excludes deleted + other workspaces
│   │   ├── permissions.matrix.int.test.ts  # 4 roles × every mutating endpoint → 200/403 table-driven; cross-workspace → 404
│   │   └── concurrency.reorder.int.test.ts # 2 sessions, interleaved moves: no duplicate ranks, no lost tasks, order is a total order
│   └── (P1: routes/activity.routes.ts, services/notificationService.ts, routes/password.routes.ts) [later]
│
├── apps/web/
│   ├── package.json                  # deps: react, react-router-dom, @mui/material, @emotion/*, @tanstack/react-query, @dnd-kit/*, react-hook-form, i18next, tailwindcss
│   ├── tsconfig.json                 # jsx react-jsx, paths @/* → src/*
│   ├── vite.config.ts                # react plugin, dev proxy /api → :3001, vitest config block
│   ├── tailwind.config.ts            # preflight:false, colors from @ttb/shared THEME_TOKENS, content globs
│   ├── postcss.config.js             # tailwindcss + autoprefixer
│   ├── index.html                    # #root, lang="en", meta viewport
│   ├── .env.example                  # VITE_API_BASE_URL=/api/v1
│   └── src/
│       ├── main.tsx                  # React root: providers (Query, Theme, i18n, Auth, Toast) + RouterProvider
│       ├── App.tsx                   # provider composition + <CssBaseline/> + global ToastOutlet
│       ├── routes.tsx                # createBrowserRouter route table → S1..S16 + guards (§5.1)
│       ├── theme.ts                  # createTheme() built from THEME_TOKENS (MUI) — the only place tokens become MUI values
│       ├── styles/globals.css         # @tailwind directives + board scrollbar + .card-dragging utilities
│       ├── i18n/index.ts             # i18next init (en-US, namespaces, interpolation escaping)
│       ├── i18n/en.json              # all user-facing strings, keyed by screen/component (§10.7)
│       ├── api/
│       │   ├── client.ts             # apiFetch(): base url, credentials:'include', X-CSRF-Token, envelope parsing, ApiError throw
│       │   ├── queryClient.ts        # QueryClient defaults: retry 1, staleTime 30s, mutation error surface
│       │   ├── auth.api.ts           # signUp, signIn, signOut, fetchMe, fetchCsrf
│       │   ├── workspaces.api.ts     # listWorkspaces, createWorkspace, getWorkspace, updateWorkspace, deleteWorkspace
│       │   ├── members.api.ts        # listMembers, updateMemberRole, removeMember, listInvites, createInvite, revokeInvite, resolveInvite, acceptInvite
│       │   ├── projects.api.ts       # listProjects, createProject, getProject, updateProject, archiveProject, restoreProject
│       │   ├── tasks.api.ts          # createTask, getTask, updateTask, moveTask, deleteTask, restoreTask, getBoard, listColumnPage
│       │   ├── labels.api.ts         # listLabels, createLabel, updateLabel, deleteLabel
│       │   ├── comments.api.ts       # listComments, createComment
│       │   └── search.api.ts         # searchTasks
│       ├── contexts/
│       │   ├── AuthContext.tsx       # {user, memberships, lastWorkspaceId, signIn/out, isLoading} + useAuth()
│       │   ├── WorkspaceContext.tsx  # active workspace (from URL slug), role, can() helper + useWorkspace()
│       │   └── ToastContext.tsx      # single snackbar queue: enqueue({message, severity, action}) + useToast()
│       ├── hooks/
│       │   ├── useProjects.ts        # useProjectList(includeArchived) + create/update/archive/restore mutations
│       │   ├── useBoard.ts           # useBoard(projectId, filters) → BoardData; loadMoreColumn(status)
│       │   ├── useTask.ts            # useTask(taskId) — drawer data, prefetch on card hover/focus
│       │   ├── useTaskMutations.ts   # optimistic: create, patchField (revert on error), move (snapshot/rollback), delete
│       │   ├── useLabels.ts          # useWorkspaceLabels() + label CRUD mutations
│       │   ├── useComments.ts        # useComments(taskId) + addComment (optimistic append)
│       │   ├── useBoardFilters.ts    # filter state ⇄ URLSearchParams (assignee, priority, labels, due, q) + clearAll
│       │   ├── useAnnouncer.ts       # announce(msg) → writes to LiveRegion via context/ref, debounced
│       │   └── usePermissions.ts     # can(capability) from CAPABILITIES + active role (Viewer banner, hidden actions)
│       ├── components/
│       │   ├── layout/
│       │   │   ├── AppShell.tsx      # grid: SideRail + TopBar + <Outlet/>; offline banner; landmarks
│       │   │   ├── SideRail.tsx      # workspace switcher trigger, project list, settings links
│       │   │   ├── TopBar.tsx        # breadcrumb, global search field, user menu (profile, sign out)
│       │   │   ├── WorkspaceSwitcher.tsx # MUI Menu: memberships + role chips + "Create workspace"
│       │   │   └── RouteGuards.tsx   # RequireAuth, RequireWorkspace(role), RequireNoWorkspace (onboarding redirect)
│       │   ├── common/
│       │   │   ├── Avatar.tsx        # initials + deterministic color from user id
│       │   │   ├── Chips.tsx         # PriorityChip, RoleChip, LabelChip, DueDateChip (overdue/today states)
│       │   │   ├── ConfirmDialog.tsx # MUI Dialog with focus trap + restore, destructive variant
│       │   │   ├── EmptyState.tsx    # illustration-less empty state with CTA (per-column, project list, search)
│       │   │   ├── Skeletons.tsx     # column skeletons, card skeletons, drawer skeletons
│       │   │   ├── LiveRegion.tsx    # single aria-live="polite" region + assertive variant, portal to body
│       │   │   └── ErrorPanel.tsx    # retry panel for route-level query errors
│       │   ├── board/
│       │   │   ├── BoardView.tsx     # DndContext + DragOverlay + 4 BoardColumns; scroll container; empty/no-match states
│       │   │   ├── BoardColumn.tsx   # header (name, count), SortableContext, card list, load-more, QuickAddCard, empty CTA
│       │   │   ├── TaskCard.tsx      # useSortable card: key, title, chips, avatar, comment count, focusable, keyboard handlers
│       │   │   ├── TaskCardMenu.tsx  # overflow menu: "Move to…" (4 items), Open, Delete — keyboard reachable
│       │   │   ├── QuickAddCard.tsx  # inline "+ Add task": textarea, Enter saves / Esc cancels, pending state
│       │   │   ├── DragOverlayCard.tsx # static card render used inside <DragOverlay>
│       │   │   ├── useBoardDnd.ts    # sensors, collision detection, onDragStart/Over/End/Cancel, computes {status,beforeTaskId,afterTaskId}
│       │   │   ├── FilterBar.tsx     # assignee/priority/label/due controls (MUI Autocomplete/Select) + result count + Clear all
│       │   │   ├── FilterChips.tsx   # active filters as removable chips (aria-label "Remove filter …")
│       │   │   └── BoardSearchField.tsx # debounced workspace search input → navigates to /w/:slug/search?q=
│       │   ├── task/
│       │   │   ├── TaskDrawer.tsx    # MUI Drawer (right, 480px): loads task, fields, comments, delete, close restores focus
│       │   │   ├── InlineTextField.tsx # title/description: blur-to-save, optimistic, "Saved" indicator, revert + toast on error
│       │   │   ├── TaskMetaFields.tsx # status select, assignee picker, priority select, due date picker (all optimistic)
│       │   │   ├── TaskLabelsField.tsx # multi-select ≤5 with inline create, chips with remove
│       │   │   ├── CommentThread.tsx # chronological list, author + relative time, empty state
│       │   │   ├── CommentComposer.tsx # textarea + counter (5000) + submit, disabled for Viewer
│       │   │   └── DeleteTaskDialog.tsx # confirmation + optimistic removal from board
│       │   ├── projects/
│       │   │   ├── ProjectCard.tsx   # name, color dot, taskCount/doneCount, archived badge
│       │   │   ├── ProjectDialog.tsx # create/edit form (react-hook-form + zod), color swatch picker
│       │   │   └── ProjectGrid.tsx   # responsive grid + archived toggle + empty state
│       │   ├── members/
│       │   │   ├── MemberTable.tsx   # name, email, role select (disabled for last owner), joined, remove
│       │   │   ├── PendingInvites.tsx # email, role, expiry, Copy link, Revoke
│       │   │   └── InviteDialog.tsx  # email + role → returns inviteUrl with copy button
│       │   ├── labels/LabelManager.tsx # workspace label CRUD (dialog), color palette, delete confirm
│       │   └── settings/
│       │       ├── WorkspaceGeneral.tsx # name/description form + danger zone (Owner only)
│       │       └── ProfileSettings.tsx  # display name, avatar color, timezone, sign out
│       ├── screens/
│       │   ├── SignInScreen.tsx      # S1
│       │   ├── SignUpScreen.tsx      # S2
│       │   ├── AcceptInviteScreen.tsx # S4 (valid/expired/used/revoked states, inline sign-in/up)
│       │   ├── WorkspaceOnboardingScreen.tsx # S5
│       │   ├── ProjectListScreen.tsx # S7
│       │   ├── BoardScreen.tsx       # S9 (header, FilterBar, BoardView, TaskDrawer via ?task=)
│       │   ├── SearchScreen.tsx      # S16
│       │   ├── MembersScreen.tsx     # S12
│       │   ├── WorkspaceGeneralScreen.tsx # S13
│       │   ├── ProfileScreen.tsx     # S14
│       │   └── NotFoundScreen.tsx    # single 403/404 collapse page (§6 PRD global states)
│       └── test/
│           ├── setup.ts              # jsdom, jest-dom, MSW server lifecycle, matchMedia/ResizeObserver stubs
│           ├── utils/renderWithProviders.tsx # render with Query+Theme+Toast+Router, test queryClient
│           ├── TaskCard.test.tsx     # renders key/title/chips; menu opens "Move to…"; aria-label correct
│           ├── BoardColumn.test.tsx  # count, empty CTA, load-more affordance, sortable ids
│           ├── TaskDrawer.test.tsx   # inline edit fires PATCH; failure reverts + toast; Viewer read-only
│           ├── FilterBar.test.tsx    # writes URL params, result count, clear all
│           ├── InviteDialog.test.tsx # creates invite, shows copyable link, role select
│           └── WorkspaceSwitcher.test.tsx # lists memberships with roles, remembers last
│
└── e2e/
    ├── playwright.config.ts          # webServer: api + web, baseURL, 1 worker for DB safety, trace on retry
    ├── fixtures/seed.ts              # API-driven fixture: create user/workspace/project/tasks, returns ids + storage state
    └── tests/
        ├── flow1-happy-path.spec.ts  # PRD Flow 1: signup → workspace → General board → add task → inline edits → drag → comment
        ├── flow2-invite.spec.ts      # PRD Flow 2: invite → copy link → accept as new user → member assigned → Viewer read-only
        ├── flow3-drag-failure.spec.ts # PRD Flow 3: route PATCH move → 500, card animates back, toast, no duplicate card
        ├── keyboard-move.spec.ts     # focus card → "Move to…" → status changes, aria-live text asserted
        └── a11y.spec.ts              # axe on S1, S2, S7, S9, S10, S12 — zero serious/critical violations
```

**Where P1/P2 files slot in** (no new directories needed): activity feed → `apps/api/src/routes/activity.routes.ts` + `apps/web/src/components/task/ActivitySection.tsx`; notifications → `services/notificationService.ts` + `screens/NotificationsScreen.tsx`; list view → `apps/web/src/components/board/TaskTable.tsx`; attachments → `services/attachmentService.ts` + `components/task/AttachmentsField.tsx`; password reset → `routes/password.routes.ts` + `screens/ResetPasswordScreen.tsx`.

---

## 3. Data Model

### 3.1 ER diagram (P0)

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "opens"
    USERS ||--o{ MEMBERSHIPS : "joins"
    USERS ||--o{ COMMENTS : "writes"
    USERS ||--o{ TASKS : "is assigned"
    USERS ||--o{ ACTIVITY_LOGS : "acts in"
    WORKSPACES ||--o{ MEMBERSHIPS : "grants"
    WORKSPACES ||--o{ INVITES : "issues"
    WORKSPACES ||--o{ PROJECTS : "contains"
    WORKSPACES ||--o{ LABELS : "owns"
    WORKSPACES ||--o{ ACTIVITY_LOGS : "records"
    PROJECTS ||--o{ TASKS : "contains"
    TASKS ||--o{ COMMENTS : "has"
    TASKS ||--o{ TASK_LABELS : "tagged by"
    LABELS ||--o{ TASK_LABELS : "applied to"

    USERS {
        uuid id PK
        text email UK
        text password_hash
        text display_name
        text avatar_color
        text timezone
        timestamptz email_verified_at
        timestamptz last_seen_at
        timestamptz created_at
        timestamptz updated_at
    }
    SESSIONS {
        uuid id PK
        uuid user_id FK
        text token_hash UK
        text csrf_token
        timestamptz last_used_at
        timestamptz expires_at
        timestamptz revoked_at
    }
    WORKSPACES {
        uuid id PK
        text name
        text slug UK
        text description
        uuid created_by_id FK
        uuid updated_by_id FK
        timestamptz archived_at
        timestamptz created_at
        timestamptz updated_at
    }
    MEMBERSHIPS {
        uuid id PK
        uuid workspace_id FK
        uuid user_id FK
        enum role
        uuid invited_by_id FK
        timestamptz joined_at
    }
    INVITES {
        uuid id PK
        uuid workspace_id FK
        text email
        enum role
        text token_hash UK
        enum status
        timestamptz expires_at
        timestamptz accepted_at
        uuid invited_by_id FK
    }
    PROJECTS {
        uuid id PK
        uuid workspace_id FK
        text name
        text description
        text color
        text key_prefix
        int task_counter
        timestamptz archived_at
        uuid created_by_id FK
    }
    TASKS {
        uuid id PK
        uuid workspace_id FK
        uuid project_id FK
        int key_number
        text key
        text title
        text description
        enum status
        text rank
        enum priority
        date due_date
        uuid assignee_id FK
        int comment_count
        timestamptz deleted_at
        uuid created_by_id FK
        uuid updated_by_id FK
        timestamptz created_at
        timestamptz updated_at
    }
    LABELS {
        uuid id PK
        uuid workspace_id FK
        text name
        text color
        timestamptz deleted_at
    }
    TASK_LABELS {
        uuid task_id FK
        uuid label_id FK
        timestamptz created_at
    }
    COMMENTS {
        uuid id PK
        uuid task_id FK
        uuid workspace_id FK
        uuid author_id FK
        text body
        timestamptz edited_at
        timestamptz deleted_at
    }
    ACTIVITY_LOGS {
        uuid id PK
        uuid workspace_id FK
        uuid project_id FK
        uuid task_id FK
        uuid actor_id FK
        text verb
        text entity_type
        uuid entity_id
        jsonb changes
        timestamptz created_at
    }
    RATE_LIMIT_COUNTERS {
        text key PK
        timestamptz window_start PK
        int count
    }
```

> `RATE_LIMIT_COUNTERS` is infrastructure, not a domain entity — it has no relations and is declared outside the relationship graph above (Mermaid shows it standalone).

### 3.2 Tables

Conventions: every table uses `uuid` PKs (`gen_random_uuid()`), `timestamptz` for instants (stored UTC), `created_at`/`updated_at` default `now()`. Soft delete = `deleted_at timestamptz NULL`. Audit fields = `created_by_id`, `updated_by_id`, `created_at`, `updated_at` on **every user-facing record** (FR-21).

#### `users`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| email | text | no | — | stored lowercased; **UNIQUE** |
| password_hash | text | no | — | argon2id encoded hash |
| display_name | text | no | — | default = email local part at signup |
| avatar_color | text | no | `'slate'` | palette token (§10.6) |
| timezone | text | no | `'UTC'` | IANA name; drives due-date display |
| email_verified_at | timestamptz | yes | null | P1 (FR-23) — column exists, unused in P0 |
| last_seen_at | timestamptz | yes | null | updated at most once per 5 min |
| created_at / updated_at | timestamptz | no | `now()` | |

Indexes: `users_email_uq UNIQUE (email)`. **Never** logged: `password_hash`.

#### `sessions`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| user_id | uuid | no | — | FK → `users` **ON DELETE CASCADE** |
| token_hash | text | no | — | `sha256(token)`; raw token only ever in the cookie. **UNIQUE** |
| csrf_token | text | no | — | random 32-byte hex, bound to this session |
| created_at | timestamptz | no | `now()` | |
| last_used_at | timestamptz | no | `now()` | touched when older than `SESSION_TOUCH_THRESHOLD_MIN` (default 60) |
| expires_at | timestamptz | no | — | `last_used_at + 7 days` (idle expiry, FR-01) |
| revoked_at | timestamptz | yes | null | set on sign-out (FR-02) |
| ip / user_agent | text | yes | null | truncated to 64/255 chars, for support only |

Indexes: `sessions_token_uq UNIQUE (token_hash)`, `sessions_user_idx (user_id)`, `sessions_expires_idx (expires_at)` (purge job).
Valid session ⇔ `revoked_at IS NULL AND expires_at > now()`.

#### `workspaces`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| name | text | no | — | 1–80 chars |
| slug | text | no | — | URL-safe, from `slugify(name)` + 6-char suffix; **UNIQUE** |
| description | text | yes | null | ≤ 500 chars |
| created_by_id | uuid | no | — | FK → users, ON DELETE RESTRICT |
| updated_by_id | uuid | yes | null | FK → users |
| archived_at | timestamptz | yes | null | unused in P0 (kept for parity) |
| created_at / updated_at | timestamptz | no | `now()` | |

Indexes: `workspaces_slug_uq UNIQUE (slug)`.

#### `memberships`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces **ON DELETE CASCADE** |
| user_id | uuid | no | — | FK → users **ON DELETE CASCADE** |
| role | `Role` enum | no | `'MEMBER'` | `OWNER|ADMIN|MEMBER|VIEWER` |
| invited_by_id | uuid | yes | null | FK → users ON DELETE SET NULL |
| joined_at | timestamptz | no | `now()` | |
| created_at / updated_at | timestamptz | no | `now()` | |

Indexes: `memberships_ws_user_uq UNIQUE (workspace_id, user_id)`, `memberships_user_idx (user_id)` (switcher, FR-06), `memberships_ws_role_idx (workspace_id, role)` (last-owner count).

#### `invites`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces **ON DELETE CASCADE** |
| email | text | no | — | lowercased |
| role | `Role` enum | no | — | assigned on accept (FR-05) |
| token_hash | text | no | — | `sha256(rawToken)`; raw token only in the link. **UNIQUE** |
| status | `InviteStatus` | no | `'PENDING'` | `PENDING|ACCEPTED|REVOKED` |
| expires_at | timestamptz | no | — | `created_at + 7 days` |
| accepted_at | timestamptz | yes | null | |
| accepted_by_id | uuid | yes | null | FK → users |
| invited_by_id | uuid | no | — | FK → users |
| revoked_at / revoked_by_id | timestamptz / uuid | yes | null | |
| created_at / updated_at | timestamptz | no | `now()` | |

Indexes: `invites_token_uq UNIQUE (token_hash)`, `invites_ws_status_idx (workspace_id, status)`, `invites_email_idx (email)`.
**Expiry is computed, not stored**: a `PENDING` invite with `expires_at <= now()` is reported as `EXPIRED`. No background job is required to keep states correct; FR-04's "distinct message" is produced by `inviteService.resolveByToken` returning `{state: 'EXPIRED' | 'USED' | 'REVOKED' | 'VALID'}`.

#### `projects`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces **ON DELETE CASCADE** |
| name | text | no | — | ≤ 80 chars |
| description | text | yes | null | ≤ 500 |
| color | text | no | `'blue'` | palette token |
| key_prefix | text | no | — | 2–5 uppercase `[A-Z0-9]`, e.g. `GEN`; **UNIQUE per workspace** |
| task_counter | int | no | `0` | last allocated key number (never decremented) |
| archived_at | timestamptz | yes | null | archive = read-only (FR-08) |
| created_by_id | uuid | no | — | FK → users |
| updated_by_id | uuid | yes | null | |
| created_at / updated_at | timestamptz | no | `now()` | |

Indexes: `projects_ws_prefix_uq UNIQUE (workspace_id, key_prefix)`, `projects_ws_archived_idx (workspace_id, archived_at)`.

#### `tasks`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces CASCADE — denormalised for scoping + indexes |
| project_id | uuid | no | — | FK → projects CASCADE |
| key_number | int | no | — | per-project sequence |
| key | text | no | — | `GEN-12`; denormalised for search/list output |
| title | text | no | — | 1–140 chars, trimmed |
| description | text | no | `''` | plain text, `\n` preserved, ≤ 20 000 chars |
| status | `TaskStatus` enum | no | `'TODO'` | `TODO|IN_PROGRESS|IN_REVIEW|DONE` |
| rank | text (`COLLATE "C"`) | no | — | lexicographic rank within `(project_id, status)` — §3.4 |
| priority | `TaskPriority` enum | no | `'NONE'` | `NONE|LOW|MEDIUM|HIGH|URGENT` |
| due_date | date | yes | null | date-only, rendered in the viewer's timezone |
| assignee_id | uuid | yes | null | FK → users **ON DELETE SET NULL** ("Unassigned" is valid) |
| comment_count | int | no | `0` | maintained in the same tx as comment insert |
| created_by_id | uuid | no | — | FK → users |
| updated_by_id | uuid | yes | null | |
| created_at / updated_at | timestamptz | no | `now()` | |
| deleted_at | timestamptz | yes | null | soft delete (FR-19), 30-day retention |
| deleted_by_id | uuid | yes | null | FK → users |

Indexes — these are the ones the board depends on:

| Index | Definition | Serves |
|---|---|---|
| `tasks_project_key_uq` | `UNIQUE (project_id, key_number)` | race backstop for key allocation |
| `tasks_rank_uq` | `UNIQUE (project_id, status, rank) WHERE deleted_at IS NULL` | ordering integrity — makes duplicate ranks **impossible** |
| `tasks_board_idx` | `(project_id, status, rank) WHERE deleted_at IS NULL` | board column page: `WHERE project_id=$1 AND status=$2 ORDER BY rank LIMIT 50` |
| `tasks_ws_live_idx` | `(workspace_id, status) WHERE deleted_at IS NULL` | filtered column pages, counts |
| `tasks_assignee_idx` | `(assignee_id) WHERE deleted_at IS NULL` | assignee filter, "unassign on member removal" |
| `tasks_due_idx` | `(workspace_id, due_date) WHERE deleted_at IS NULL AND due_date IS NOT NULL` | due-date filter |
| `tasks_title_trgm` | `GIN (title gin_trgm_ops)` | FR-18 substring search |
| `tasks_desc_trgm` | `GIN (description gin_trgm_ops)` | FR-18 substring search |
| `tasks_deleted_idx` | `(deleted_at) WHERE deleted_at IS NOT NULL` | 30-day purge job |

#### `labels`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces CASCADE |
| name | text | no | — | 1–30 chars |
| color | text | no | `'slate'` | palette token |
| created_by_id / updated_by_id | uuid | no / yes | — | |
| created_at / updated_at | timestamptz | no | `now()` | |
| deleted_at | timestamptz | yes | null | soft delete; hard delete detaches |

Indexes: `labels_ws_name_uq UNIQUE (workspace_id, lower(name)) WHERE deleted_at IS NULL`, `labels_ws_idx (workspace_id)`.

#### `task_labels`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| task_id | uuid | no | — | FK → tasks CASCADE |
| label_id | uuid | no | — | FK → labels CASCADE |
| created_at | timestamptz | no | `now()` | |
| created_by_id | uuid | yes | null | |

PK `(task_id, label_id)`; index `task_labels_label_idx (label_id)` (label filter + detach on label delete). The **≤ 5 labels per task** rule is enforced in `labelService.attach` inside the task-update transaction (count check → 409 `LABEL_LIMIT_REACHED`).

#### `comments`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| task_id | uuid | no | — | FK → tasks CASCADE |
| workspace_id | uuid | no | — | denormalised for scoping |
| author_id | uuid | no | — | FK → users |
| body | text | no | — | plain text, 1–5000 chars |
| created_at / updated_at | timestamptz | no | `now()` | |
| edited_at | timestamptz | yes | null | P1 (FR-33) |
| deleted_at | timestamptz | yes | null | P1 (FR-33); column exists now |

Indexes: `comments_task_idx (task_id, created_at)`. **Body text is never logged** (NFR-07).

#### `activity_logs` (append-only)
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | uuid | no | `gen_random_uuid()` | PK |
| workspace_id | uuid | no | — | FK → workspaces CASCADE |
| project_id | uuid | yes | null | FK → projects **ON DELETE SET NULL** |
| task_id | uuid | yes | null | FK → tasks **ON DELETE SET NULL** — event survives hard delete (FR-21) |
| actor_id | uuid | yes | null | FK → users SET NULL (P2 anonymisation) |
| verb | text | no | — | fixed list, §7.6 |
| entity_type | text | no | — | `task|project|membership|invite|workspace|comment` |
| entity_id | uuid | no | — | id of the affected row |
| changes | jsonb | yes | null | `{field: {from, to}}`; **never** comment bodies or secrets |
| summary | text | yes | null | reserved for P1 human sentences (FR-26) |
| created_at | timestamptz | no | `now()` | |

Indexes: `activity_ws_created_idx (workspace_id, created_at DESC)`, `activity_task_idx (task_id, created_at)`, `activity_project_idx (project_id, created_at)`.
Append-only by construction: the only writer is `activityService.record(tx, event)`; no update/delete code path exists and the test suite asserts no service exposes one.

#### `rate_limit_counters`
| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| key | text | no | — | e.g. `auth:ip:203.0.113.7`, `login:acct:<sha256(email)>` |
| window_start | timestamptz | no | — | `floor(epoch / window) * window` |
| count | int | no | `0` | |

PK `(key, window_start)`; index `rate_limit_window_idx (window_start)` for pruning. Single atomic statement:

```sql
INSERT INTO rate_limit_counters (key, window_start, count) VALUES ($1, $2, 1)
ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_counters.count + 1
RETURNING count;
```

### 3.3 Cascade rules (summary)

| Delete | Effect |
|---|---|
| workspace (Owner, confirmed) | CASCADE → memberships, invites, projects → tasks → comments, task_labels; labels; activity_logs |
| project | no user-facing delete in P0 (archive only) |
| task (soft) | row kept; excluded from board/counts/search; `activity_logs` untouched |
| task (hard, 30-day job) | CASCADE → comments, task_labels; `activity_logs.task_id` → NULL, event retained |
| label | soft delete + hard detach from `task_labels` in the same tx |
| member removed | membership deleted; `tasks.assignee_id` → NULL for that user in that workspace's projects; activity `member.removed` |

### 3.4 Ordering strategy (US-18, NFR-05)

**Representation.** `tasks.rank` is a `text` column with `COLLATE "C"` (byte order) holding a base-62 lexicographic key, unique per `(project_id, status)` among live rows. `packages/shared/src/utils/rank.ts` exposes `rankBetween(a?, b?)`, `rankAfter(a)`, `rankBefore(b)`, `rebalanceRanks(n)`; the API write path and the client's optimistic preview call the *same* functions, so the provisional rank and the persisted rank agree. Keys are short (~2–6 chars) and grow only where inserts repeatedly land in the same gap.

**Insert at index (within a column).**
1. Client sends `{status, beforeTaskId, afterTaskId}` — **never a raw rank**.
2. Server opens a transaction and takes a row lock on the project: `SELECT id FROM projects WHERE id = $1 FOR UPDATE`. This serialises all ordering writes for one project.
3. Server re-reads the neighbours **inside the lock**: `afterTaskId` and `beforeTaskId` are validated to be live tasks in the same project and target status. If a neighbour no longer exists (deleted or moved concurrently), the server falls back to the nearest live neighbour by rank (`SELECT rank FROM tasks WHERE project_id=$1 AND status=$2 AND deleted_at IS NULL AND rank < $3 ORDER BY rank DESC LIMIT 1`). The move therefore always lands somewhere valid instead of failing.
4. `newRank = rankBetween(afterRank, beforeRank)`; `null` gap → `rebalanceRanks(count)` rewrites the column's ranks evenly (1 per 64 key units) inside the same transaction, then recompute.
5. `UPDATE tasks SET status, rank, updated_at, updated_by_id WHERE id = $1`.
6. Append `activity_logs` row (`task.moved`, `changes: {status: {from, to}}`).
7. Commit; return the task with its new `rank` + `status`.

**Move across columns** is the same call with a different `status`: the rank is recomputed in the *target* column's coordinate space. Nothing is renumbered in the source column, so a cross-column move is still one UPDATE.

**Concurrent reorder convergence.** Because (a) the write is serialised per project by the `FOR UPDATE` lock, (b) the rank is derived from the *current* database state at write time rather than from a client-supplied rank, and (c) `tasks_rank_uq` makes a duplicate rank physically impossible, two interleaved moves always converge to one total order with no duplicates, no ghosts and no lost tasks — last write wins, exactly as US-18 allows. A unique-violation can only happen if a client bypasses the API; the service catches `P2002` on `tasks_rank_uq` and retries once after re-reading neighbours.

**Rebalance trigger.** Only when `rankBetween` returns `null` (key length cap ~64 chars). For 200 tasks/board this is effectively never during normal use; the unit test suite still covers it (`rank.test.ts` appends 10 000 keys between the same two neighbours).

**Cost.** Insert/reorder = 1 lock + 2 reads + 1 write. No `UPDATE … SET rank = rank + 1` fan-out, so NFR-02's "task mutation p95 < 500 ms" is met at 200 tasks/board.

### 3.5 Task key allocation (FR-09, race-free)

`projects.task_counter` is the allocator. Creating a task runs, inside one transaction:

```sql
UPDATE projects SET task_counter = task_counter + 1 WHERE id = $1 RETURNING task_counter AS n;
INSERT INTO tasks (..., key_number, key, rank) VALUES (..., $n, $prefix || '-' || $n, $rank);
```

The `UPDATE` takes a row lock on the project, so two concurrent creates get `n` and `n+1` — no gaps, no duplicates, no separate sequence object. `tasks_project_key_uq (project_id, key_number)` is the backstop; a `P2002` there is retried once by the service. Keys are never reused after a soft delete (the counter only goes up), which is what makes `GEN-12` a stable reference in conversation.

**`key_prefix` allocation** on project creation: `keyPrefixFrom(name)` → uppercase A–Z/0–9, first 3 chars, pad to 3 (`"General"` → `GEN`), fallback `PRJ`. On collision with `projects_ws_prefix_uq`, append `2`, `3`, … until free (max 9 tries, then random 2 chars). The default `General` project created with a workspace therefore almost always gets `GEN` (FR-03 / US-04), and its first task is `GEN-1`.

### 3.6 Indexes that make the board fast

| Query | Plan target |
|---|---|
| `GET /projects/:id/board` (4 columns, 50 cards each) | 4× index scan on `tasks_board_idx` (`project_id, status, rank`) with `LIMIT 50` |
| column counts | `SELECT status, count(*) … GROUP BY status` → index-only scan on `tasks_board_idx` |
| load-more page | `WHERE project_id AND status AND rank > $cursor ORDER BY rank LIMIT 50` → same index |
| search | `tasks_title_trgm` / `tasks_desc_trgm` GIN, then filter by `workspace_id` + `deleted_at IS NULL` |
| label filter | `EXISTS (SELECT 1 FROM task_labels WHERE task_id = t.id AND label_id = ANY($1))` → `task_labels` PK |
| assignee filter | `tasks_assignee_idx` |

---

---

## 4. API Design

### 4.1 Conventions

- Base path: **`/api/v1`**. All routes are JSON; `Content-Type: application/json` is **required** on every POST/PATCH (415 otherwise) — this alone blocks HTML-form CSRF.
- **Success envelope.** Single resource: `{ "data": { … } }`. Collection: `{ "data": [ … ], "page": { "nextCursor": "string|null", "limit": 50 } }`.
- **Error envelope.** `{ "error": { "code": "UPPER_SNAKE", "message": "human readable", "details": { … } } }`. `details` carries `issues[]` for validation failures (`{path, message}`), or the offending field for conflicts. The client keys its copy off `code`, never off `message` (§10.5).
- **IDs** are UUID strings. **Timestamps** are ISO-8601 UTC (`2025-01-15T10:00:00.000Z`). **`dueDate`** is a date-only string (`2025-01-15`).
- **Pagination.** Cursor-based, never offset. `?limit=` (default 50, max 100) and `?cursor=` (opaque; for board columns it is the last card's `rank`). Response `page.nextCursor = null` means "no more".
- **Auth column legend.** `public` = no session needed · `session` = valid session cookie · `session+csrf` = valid session **and** `X-CSRF-Token` header matching `sessions.csrf_token`.
- **CSRF.** Enforced on every `POST/PATCH/PUT/DELETE` that carries a session cookie. Exempt: `POST /auth/signup`, `POST /auth/signin` (no session exists yet; protected by `SameSite=Lax` + JSON-only + Origin allow-list).
- **Role column** = minimum role required, per the FR-20 matrix. `member` = Owner/Admin/Member. Non-members get **404**, members with an insufficient role get **403**.

### 4.2 Endpoints

#### Auth
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| POST | `/auth/signup` | Create account + session (FR-01) | public | — | `{email, password}` | `201 {data:{user}}` + cookies | 400 `VALIDATION_FAILED`, 409 `EMAIL_TAKEN`, 429 `RATE_LIMITED` |
| POST | `/auth/signin` | Authenticate, rotate session (FR-01) | public | — | `{email, password}` | `200 {data:{user, memberships, lastWorkspaceId}}` + cookies | 400, 401 `INVALID_CREDENTIALS` (one generic message), 429 `AUTH_LOCKED` / `RATE_LIMITED` |
| POST | `/auth/signout` | Revoke session server-side (FR-02) | session+csrf | — | — | `204`, cookies cleared | 401 |
| GET | `/auth/me` | Bootstrap: user + memberships + last workspace (FR-06) | session | — | — | `200 {data:{user, memberships[], lastWorkspaceId}}` | 401 `UNAUTHENTICATED` |
| GET | `/auth/csrf` | Return CSRF token for the SPA (mirrors cookie) | session | — | — | `200 {data:{csrfToken}}` | 401 |

#### Workspaces
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| POST | `/workspaces` | Create workspace + Owner membership + `General` project in one tx (FR-03, US-04) | session+csrf | — | `{name, description?}` | `201 {data:{workspace, membership, project}}` | 400, 401 |
| GET | `/workspaces` | My memberships (switcher, FR-06) | session | — | — | `200 {data:[{id,name,slug,role,lastVisitedAt}]}` | 401 |
| GET | `/workspaces/:workspaceId` | Workspace detail | session | viewer | — | `200 {data:{workspace, role, memberCount, projectCount}}` | 404 `NOT_FOUND` |
| PATCH | `/workspaces/:workspaceId` | Rename / describe | session+csrf | owner | `{name?, description?}` | `200 {data:{workspace}}` | 400, 403 `FORBIDDEN_ROLE`, 404 |
| DELETE | `/workspaces/:workspaceId` | Delete workspace (typed confirmation in UI) | session+csrf | owner | `{confirmName}` | `204` | 400 `CONFIRMATION_MISMATCH`, 403, 404 |

#### Invites
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| POST | `/workspaces/:workspaceId/invites` | Create invite + link (FR-04) | session+csrf | admin | `{email, role}` | `201 {data:{invite, inviteUrl}}` | 400, 403, 404, 409 `ALREADY_MEMBER`, 409 `INVITE_EXISTS`, 422 `ROLE_NOT_ALLOWED` (Admin cannot invite an Owner) |
| GET | `/workspaces/:workspaceId/invites` | Pending invites list (FR-04) | session | admin | `?status=pending` | `200 {data:[{id,email,role,expiresAt,state,createdAt,invitedBy}]}` | 403, 404 |
| POST | `/workspaces/:workspaceId/invites/:inviteId/revoke` | Revoke (FR-04) | session+csrf | admin | — | `200 {data:{invite}}` | 404, 409 `INVITE_NOT_PENDING` |
| GET | `/invites/:token` | Public invite preview (S4) | public | — | — | `200 {data:{state:'VALID'|'EXPIRED'|'USED'|'REVOKED', workspaceName?, role?, inviterName?, email?, expiresAt?}}` | 404 `NOT_FOUND` |
| POST | `/invites/:token/accept` | Join workspace with the invite's role (FR-05) | session+csrf | — | — | `200 {data:{workspace, membership}}` | 401, 409 `INVITE_EMAIL_MISMATCH`, 410 `INVITE_EXPIRED` / `INVITE_USED` / `INVITE_REVOKED` |

#### Members
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/members` | Member list (also powers assignee picker) | session | viewer | — | `200 {data:[{userId,displayName,email,avatarColor,role,joinedAt}]}` | 404 |
| PATCH | `/workspaces/:workspaceId/members/:userId` | Change role (FR-07) | session+csrf | admin | `{role}` | `200 {data:{member}}` | 403 `FORBIDDEN_ROLE`, 404, 409 `LAST_OWNER`, 422 `ROLE_NOT_ALLOWED` (Admin cannot touch an Owner) |
| DELETE | `/workspaces/:workspaceId/members/:userId` | Remove member (FR-07) | session+csrf | admin | — | `204` | 403, 404, 409 `LAST_OWNER` |

#### Projects
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/projects` | List with counts (FR-08, US-09) | session | viewer | `?includeArchived=false` | `200 {data:[{id,name,description,color,keyPrefix,taskCount,doneCount,archivedAt}]}` | 404 |
| POST | `/workspaces/:workspaceId/projects` | Create project (FR-08) | session+csrf | member | `{name, description?, color?}` | `201 {data:{project}}` | 400, 403, 404 |
| GET | `/projects/:projectId` | Project detail | session | viewer | — | `200 {data:{project, columns}}` | 404 |
| PATCH | `/projects/:projectId` | Edit (FR-08) | session+csrf | admin | `{name?, description?, color?}` | `200 {data:{project}}` | 403, 404, 409 `PROJECT_ARCHIVED` |
| POST | `/projects/:projectId/archive` | Archive (read-only) | session+csrf | admin | — | `200 {data:{project}}` | 403, 404, 409 `PROJECT_ARCHIVED` |
| POST | `/projects/:projectId/restore` | Restore | session+csrf | admin | — | `200 {data:{project}}` | 403, 404 |

#### Board & tasks
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| GET | `/projects/:projectId/board` | Columns + first 50 cards + counts (FR-12) | session | viewer | `?assigneeId=&priority=&labelIds=&due=` | `200 {data:{columns:[{status,name,order,count,tasks[],nextCursor}]}}` | 404 |
| GET | `/projects/:projectId/tasks` | One filtered, paginated column (load more; P1 list view reuses it) | session | viewer | `?status=&assigneeId=&priority=&labelIds=&due=&cursor=&limit=` | `200 {data:[TaskDto], page:{nextCursor}}` | 400, 404 |
| POST | `/projects/:projectId/tasks` | Create task (FR-09, FR-11) | session+csrf | member | `{title, status?, description?, assigneeId?, priority?, dueDate?, labelIds?}` | `201 {data:{task}}` | 400, 403, 404, 409 `PROJECT_ARCHIVED`, 409 `LABEL_LIMIT_REACHED`, 422 `INVALID_ASSIGNEE` |
| GET | `/tasks/:taskId` | Task detail (drawer) | session | viewer | — | `200 {data:{task}}` | 404 |
| PATCH | `/tasks/:taskId` | Inline edit any field (FR-10) | session+csrf | member | `{title?, description?, status?, assigneeId?, priority?, dueDate?, labelIds?}` | `200 {data:{task}}` | 400, 403, 404, 409 `PROJECT_ARCHIVED`, 409 `LABEL_LIMIT_REACHED`, 422 `INVALID_ASSIGNEE` |
| POST | `/tasks/:taskId/move` | Reorder / restatus (FR-13, FR-14, FR-18) | session+csrf | member | `{status, beforeTaskId?, afterTaskId?}` | `200 {data:{task}}` | 400, 403, 404, 409 `PROJECT_ARCHIVED`, 422 `NEIGHBOUR_INVALID` (retried server-side; surfaced only if unrecoverable) |
| DELETE | `/tasks/:taskId` | Soft delete (FR-19) | session+csrf | member | — | `204` | 403, 404 |
| POST | `/tasks/:taskId/restore` | Undo soft delete (Admin, within 30 days) | session+csrf | admin | — | `200 {data:{task}}` | 403, 404, 410 `RETENTION_EXPIRED` |

`TaskDto` (response shape, note `assignees` is an **array of 0..1** — §11):

```json
{
  "id": "uuid", "key": "GEN-12", "projectId": "uuid", "projectName": "General",
  "title": "…", "description": "…", "status": "IN_PROGRESS", "rank": "a0V",
  "priority": "HIGH", "dueDate": "2025-02-01",
  "assignees": [{ "id": "uuid", "displayName": "Linh", "avatarColor": "teal" }],
  "labels": [{ "id": "uuid", "name": "design", "color": "violet" }],
  "commentCount": 3,
  "createdAt": "…", "updatedAt": "…", "createdBy": {…}, "updatedBy": {…}
}
```

#### Labels, comments, search
| Method | Path | Purpose | Auth | Min role | Request | Response | Errors |
|---|---|---|---|---|---|---|---|
| GET | `/workspaces/:workspaceId/labels` | Workspace labels (FR-15) | session | viewer | — | `200 {data:[{id,name,color,usageCount}]}` | 404 |
| POST | `/workspaces/:workspaceId/labels` | Create label | session+csrf | admin | `{name, color}` | `201 {data:{label}}` | 400, 403, 404, 409 `LABEL_EXISTS` |
| PATCH | `/labels/:labelId` | Rename / recolor | session+csrf | admin | `{name?, color?}` | `200 {data:{label}}` | 403, 404, 409 `LABEL_EXISTS` |
| DELETE | `/labels/:labelId` | Delete + detach from tasks (FR-15) | session+csrf | admin | — | `204` | 403, 404 |
| GET | `/tasks/:taskId/comments` | Chronological thread (FR-16) | session | viewer | `?cursor=` | `200 {data:[{id,body,author,createdAt}], page}` | 404 |
| POST | `/tasks/:taskId/comments` | Comment (FR-16) | session+csrf | member | `{body}` (1–5000) | `201 {data:{comment, commentCount}}` | 400, 403 (Viewer), 404 |
| GET | `/workspaces/:workspaceId/search/tasks` | Search title + description (FR-18) | session | viewer | `?q=&limit=20` | `200 {data:[{id,key,title,projectId,projectName,status,assignees,dueDate}]}` | 400 `QUERY_TOO_SHORT`, 404 |

No public activity endpoint in P0: FR-21 requires the events to be *written*, FR-26 (the feed) is P1. `activity_logs` is verified by integration tests.

### 4.3 Guard chain — how "non-member → 404" is enforced

One chain, applied by composition. `authenticate` runs as an `onRequest` hook on the whole `/api/v1` scope (with a public allow-list); the scope guard runs as the route's `preHandler`.

```ts
// middleware/authenticate.ts
// cookie → sha256 → sessions row (revoked_at IS NULL, expires_at > now())
// → req.auth = { userId, sessionId, csrfToken }
// → if now - last_used_at > TOUCH_THRESHOLD: extend last_used_at/expires_at (sliding 7d)
// → else 401 UNAUTHENTICATED

// middleware/guards.ts
withWorkspace(minRole)  // :workspaceId param
  1. membership = memberships.findUnique({ workspace_id, user_id: req.auth.userId })
  2. !membership                       → 404 NOT_FOUND   (never 403 — FR-20)
  3. ROLE_RANK[membership.role] < ROLE_RANK[minRole] → 403 FORBIDDEN_ROLE
  4. req.membership = membership; req.workspaceId = membership.workspaceId

withProject(minRole)    // :projectId param
  1. project = projects.findFirst({ id, deletedAt: null })     → !project → 404
  2. delegate to withWorkspace(minRole) using project.workspaceId
  3. req.project = project

withTask(minRole)       // :taskId param
  1. task = tasks.findFirst({ id, deletedAt: null })           → !task → 404
  2. project → withProject(minRole)
  3. req.task = task
```

Rules that fall out of this and are asserted by `permissions.matrix.int.test.ts`:

- A request for a resource in a workspace the caller does not belong to is **indistinguishable from a request for a resource that does not exist** (both 404 `NOT_FOUND`). No existence leak, no enumeration.
- `withTask` loads the task *first*, then resolves its workspace — the object is always loaded server-side and the role check is against **that object's** workspace, never a client-supplied id (NFR-01 "per-object, not per-route").
- **Last-Owner guard** lives in `membershipService`, not in a guard: inside the transaction it runs `SELECT count(*) FROM memberships WHERE workspace_id=$1 AND role='OWNER' FOR UPDATE` and returns 409 `LAST_OWNER` if the target is the only Owner. `withWorkspace('admin')` alone cannot express it because it depends on the target row.
- `Admin` may not modify or remove an `Owner` → 422 `ROLE_NOT_ALLOWED`. `Owner` may promote another member to `Owner` (this is how ownership transfer happens in P0 — no dedicated endpoint, §12).

---

## 5. Frontend Architecture

### 5.1 Routing map (`src/routes.tsx`)

| Route | Screen | Guard |
|---|---|---|
| `/signin` | S1 SignInScreen | `RequireAnonymous` (redirect to `/` if session) |
| `/signup` | S2 SignUpScreen | `RequireAnonymous` |
| `/invites/:token` | S4 AcceptInviteScreen | public (renders inline sign-in/up if unauthenticated) |
| `/onboarding/workspace` | S5 WorkspaceOnboardingScreen | `RequireAuth` + `RequireNoWorkspace` |
| `/` | — | `RequireAuth` → redirect to last workspace's project list, else `/onboarding/workspace` |
| `/w/:workspaceSlug/projects` | S7 ProjectListScreen | `RequireAuth` + `RequireWorkspace('viewer')` |
| `/w/:workspaceSlug/projects/:projectId/board` | S9 BoardScreen | `RequireWorkspace('viewer')`; `?task=:id` opens the drawer |
| `/w/:workspaceSlug/search` | S16 SearchScreen | `RequireWorkspace('viewer')`; `?q=` |
| `/w/:workspaceSlug/settings/members` | S12 MembersScreen | `RequireWorkspace('admin')` |
| `/w/:workspaceSlug/settings/general` | S13 WorkspaceGeneralScreen | `RequireWorkspace('owner')` |
| `/settings/profile` | S14 ProfileScreen | `RequireAuth` |
| `*` | NotFoundScreen | public — the single "not found" page that 403/404 from the API collapse into |

Board URL state (deep-linkable, shareable, back-button-safe):

```
/w/acme/projects/3f2…/board?assignee=<uuid>&priority=HIGH&labels=<uuid>,<uuid>&due=overdue&task=<uuid>
```

Filters live in the URL (`useBoardFilters`), not in React state — that gives refresh persistence, shareable links and correct back/forward behaviour for free. `due` accepts `overdue|today|week|none`.

### 5.2 Folder conventions

- `screens/` — one file per route, owns layout + data fetching, no business logic.
- `components/<domain>/` — presentational + local interaction; may use hooks; must not call `api/*` directly.
- `hooks/` — all server access (queries + mutations) and URL state. **Only hooks call `api/*`.**
- `api/` — thin typed functions over `apiFetch`; one file per resource; no React.
- `contexts/` — the only global client state: auth, active workspace, toasts.

### 5.3 State strategy

| Kind of state | Where | Why |
|---|---|---|
| Server data (projects, board, task, members, labels, comments) | **TanStack Query** cache | refetch, rollback, dedupe, stale-while-revalidate for free |
| Auth session + memberships | `AuthContext` (backed by `['me']` query) | needed by every route guard and the shell |
| Active workspace + role | `WorkspaceContext` (derived from the `:workspaceSlug` param + `['me']` memberships) | one source for `can()` |
| Board filters / open task | **URL search params** | deep links, back button, no state drift |
| Drag-in-flight visual state | `useBoardDnd` local refs | ephemeral, never persisted |
| Toasts | `ToastContext` queue | single snackbar outlet, one at a time |

Query keys (stable, serialisable):

```
['me'] ['workspaces'] ['workspace', wsId, 'members'] ['workspace', wsId, 'labels']
['projects', wsId, includeArchived] ['project', projectId]
['board', projectId, filterKey] ['task', taskId] ['task', taskId, 'comments']
['search', wsId, q]
```

`staleTime: 30_000`, `retry: 1`, `refetchOnWindowFocus: false` (the board is mutated by the user; P1 polling adds `refetchInterval`, §11).

### 5.4 Optimistic update + rollback pattern

One pattern, implemented in `useTaskMutations.ts`, used by drag, "Move to…", inline edits, delete and quick-add:

```ts
onMutate: async (input) => {
  await queryClient.cancelQueries({ queryKey: ['board', projectId, filterKey] });
  const snapshot = queryClient.getQueryData(boardKey);        // 1. snapshot
  queryClient.setQueryData(boardKey, (old) => applyMove(old, input)); // 2. patch (synchronous → < 100 ms, G2)
  return { snapshot };
},
onError: (err, input, ctx) => {                                // 3. rollback
  queryClient.setQueryData(boardKey, ctx.snapshot);
  toast.enqueue({ severity: 'error', message: t('error.' + err.code) }); // "Couldn't move task — restored"
},
onSettled: () => queryClient.invalidateQueries({ queryKey: ['board', projectId] }), // 4. reconcile with truth
```

`applyMove` is a pure function in `hooks/useTaskMutations.ts` (unit-testable): it removes the card from its source column, inserts it at the computed index in the target column, updates both `count`s, and stores a provisional `rank` from the same `rankBetween` logic (duplicated as a 30-line pure helper in `packages/shared/src/utils` so client and server agree). The server response replaces the provisional card on `onSettled`. **No optimistic update is ever left unreconciled**: every mutation has all four steps or none.

Inline field edits (`InlineTextField`, `TaskMetaFields`) use the same pattern against `['task', taskId]` plus a `['board', …]` patch, with a per-field `isPending` flag that renders the "Saved" indicator (a 1.5 s check mark) — FR-10.

### 5.5 Drag-and-drop (FR-13) and keyboard move (FR-14)

`useBoardDnd.ts`:

- **Sensors:** `PointerSensor` with `activationConstraint: { distance: 8 }` (so clicks and menu opens are not drags), `KeyboardSensor` with `coordinateGetter: sortableKeyboardCoordinates`, `TouchSensor` for NFR-08.
- **Collision:** `closestCorners` — reliable for variable-height cards in 4 columns.
- **Structure:** `<DndContext>` → one `<SortableContext items={column.taskIds} strategy={verticalListSortingStrategy}>` per column, `useSortable` on `TaskCard`, `<DragOverlay>` rendering `DragOverlayCard` (keeps the source card's space stable and avoids re-render jank).
- **`onDragOver`** moves the card between columns in the *local* board cache (visual only, no network) so the drop target is unambiguous; **`onDragEnd`** computes the payload and fires exactly one mutation: `{ status: targetStatus, beforeTaskId, afterTaskId }`. `onDragCancel` restores the pre-drag snapshot.
- **Drop target computation:** index within the target column → `afterTaskId = column[index-1]?.id ?? null`, `beforeTaskId = column[index]?.id ?? null`. The client never sends a rank, which is what makes concurrent reorders converge (§3.4).
- **Accessibility:** every card is a focusable `article` with `aria-roledescription="draggable card"`, `aria-label="GEN-12 — Fix login redirect, In Progress"`. Three keyboard paths, all ending in the same mutation:
  1. `Space`/`Enter` on a focused card lifts it (dnd-kit keyboard sensor); `↑/↓` reorder, `←/→` switch column, `Space` drops, `Esc` cancels.
  2. `TaskCardMenu` → **"Move to…"** → 4 status items (MUI `Menu`, focus trapped, `Esc` closes).
  3. `Alt+←` / `Alt+→` on a focused card moves it to the previous/next status immediately.
- **Announcements:** after every successful move (any path), `useAnnouncer.announce(t('board.announce.moved', { title, status }))` writes into the single `aria-live="polite"` region → "Moved GEN-12 to In Progress". Failures announce "Couldn't move task — restored" *and* show the snackbar, so screen-reader users get the rollback too.
- **Viewer:** `usePermissions().can('task:move')` is false → cards are not draggable (`disabled: true` on `useSortable`), the menu shows a disabled "Move to…", and a persistent `Read-only` banner renders above the board.

### 5.6 MUI + Tailwind integration rule

The two systems must not fight. Contract, enforced in review:

1. `tailwind.config.ts` sets `corePlugins: { preflight: false }` — Tailwind's reset is what breaks MUI (buttons, headings, `box-sizing`). `<CssBaseline/>` from MUI provides the reset instead.
2. **One token source**: `packages/shared/src/theme/tokens.ts` exports `THEME_TOKENS` (colors, spacing scale, radii, font sizes). `theme.ts` maps them into `createTheme()`, and `tailwind.config.ts` imports the same object for `theme.extend`. A designer changing a color changes one file.
3. **Division of labour, no overlap:** Tailwind utilities for *layout* (flex/grid, gap, padding, width, overflow, the 4-column board grid) and for board-specific visuals. MUI for *interactive primitives* (Dialog, Menu, Select, Autocomplete, Snackbar, Drawer, focus trap). No `sx` prop for anything Tailwind already does; no Tailwind classes on MUI internals (`.MuiXxx-root`).
4. `clsx` is the only class-joining helper (no `tailwind-merge`; the two systems do not overlap enough to need conflict resolution).
5. Dark mode is out of scope for P0; the token file is structured so it can gain a second palette later.

### 5.7 Forms and validation

`react-hook-form` + `zodResolver` with schemas imported from `@ttb/shared` — the same objects the API validates with, so a rule can never be stricter on one side. Field errors render through MUI `TextField`'s `error`/`helperText`. Server-side field errors (`details.issues[]`) are mapped back onto the form with `setError` in the mutation's `onError`. Optimistic inline fields do **not** use react-hook-form (they are single-value blur-to-save controls) — they use the §5.4 pattern with local validation from the same schema fragment (`titleSchema`, `commentBodySchema`, …).

### 5.8 Error and toast handling

- `apiFetch` throws `ApiError { code, message, details, status }`. `401` → `AuthContext` clears the session and redirects to `/signin?next=<current path>` (US-02: "preserving the intended destination"). `404` from any route-level query → `NotFoundScreen`. `429` → toast with `Retry-After` seconds.
- All optimistic failures go through `ToastContext` with copy keyed by `error.code` (`error.LABEL_LIMIT_REACHED`, `error.NETWORK`, …) so the message is i18n-ready and never a raw server string.
- Query-level errors render `<ErrorPanel onRetry>`; the board keeps its last-good cache (PRD S9 error state).
- A `navigator.onLine` listener drives the offline banner in `AppShell`.

### 5.9 Accessibility checklist (NFR-03) applied per component

| Component | Requirements |
|---|---|
| `AppShell` | `<nav>` rail + `<main>` landmark, skip-to-content link first in tab order |
| `BoardColumn` | `role="region"` + `aria-labelledby` pointing at the column header; count in the header text (not a separate badge) |
| `TaskCard` | focusable `article`, `aria-roledescription`, `aria-label` = key + title + status, `aria-describedby` for the due chip; focus ring visible on `:focus-visible` at 3:1 |
| `TaskCardMenu` | MUI Menu (focus trap, `Esc`), items labelled "Move to In Progress" etc. |
| `TaskDrawer` | `role="dialog"` `aria-modal`, focus moves to the title field, `Esc` closes, focus returns to the originating card |
| `InlineTextField` | `aria-busy` while saving, `aria-describedby` → "Saved" text, errors `role="alert"` |
| `FilterBar` | every control has a visible label; chips have `aria-label="Remove filter: assignee Linh"`; result count is `aria-live="polite"` |
| `ConfirmDialog` | MUI Dialog, destructive button is *not* autofocused (the Cancel is), focus restored on close |
| `LiveRegion` | one `aria-live="polite"` region for board moves, one `aria-live="assertive"` for errors |
| Global | text contrast ≥ 4.5:1 from the token palette; no color-only meaning (priority/due chips carry text); dialogs trap and restore focus |

---

## 6. Key Sequence Diagrams

### (a) Sign-up + session cookie issue

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (SignUpScreen)
    participant A as API auth.routes
    participant S as authService
    participant R as rateLimitService
    participant DB as Postgres
    B->>A: POST /api/v1/auth/signup {email, password}
    A->>R: hit("auth:ip:<ip>", 60s, 10)
    R->>DB: INSERT ... ON CONFLICT DO UPDATE RETURNING count
    DB-->>R: count
    R-->>A: {allowed: true}
    A->>S: signUp(email, password)
    S->>S: zod parse, normalize email lowercase
    S->>DB: SELECT 1 FROM users WHERE email = $1
    S->>S: hashPassword(argon2id, m=19456 t=2 p=1)
    S->>DB: BEGIN, INSERT users, INSERT sessions(token_hash, csrf_token, expires_at=now+7d), COMMIT
    DB-->>S: user, session
    S-->>A: {user, session, rawToken, csrfToken}
    A-->>B: 201 {data:{user}} + Set-Cookie ttb_session (httpOnly, SameSite=Lax, Secure) + ttb_csrf
    B->>A: GET /api/v1/auth/me (cookie)
    A->>DB: SELECT session WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now()
    A-->>B: 200 {data:{user, memberships: [], lastWorkspaceId: null}}
    B->>B: route to /onboarding/workspace
```

### (b) Sign-in with rate-limit / lockout path

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (SignInScreen)
    participant A as API auth.routes
    participant R as rateLimitService
    participant S as authService
    participant DB as Postgres
    B->>A: POST /auth/signin {email, password}
    A->>R: hit("auth:ip:<ip>", 60s, 10)
    alt IP limit exceeded
        R-->>A: {allowed: false, resetAt}
        A-->>B: 429 RATE_LIMITED + Retry-After
    else allowed
        A->>R: peek("login:acct:<sha256(email)>", 900s, 5)
        alt 5 failures already in window
            R-->>A: {allowed: false, resetAt}
            A-->>B: 429 AUTH_LOCKED + Retry-After
        else below threshold
            A->>S: signIn(email, password)
            S->>DB: SELECT user WHERE email=$1
            S->>S: verifyPassword(hash, password)
            alt password wrong or no user
                S->>DB: hit("login:acct:<sha256(email)>", 900s) +1
                S-->>A: throw UnauthenticatedError
                A-->>B: 401 INVALID_CREDENTIALS (single generic message)
            else password ok
                S->>DB: BEGIN, revoke previous session if cookie present, INSERT new session, UPDATE last_seen_at, COMMIT
                S-->>A: {user, session, memberships, lastWorkspaceId}
                A-->>B: 200 {data:{...}} + rotated Set-Cookie (session id + csrf)
                B->>B: navigate to lastWorkspaceId project list or /onboarding/workspace
            end
        end
    end
```

### (c) Create workspace (transaction)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (S5)
    participant A as workspaces.routes
    participant G as guards
    participant W as workspaceService
    participant DB as Postgres
    B->>A: POST /api/v1/workspaces {name} + X-CSRF-Token
    A->>G: authenticate (session cookie)
    G-->>A: req.auth.userId
    A->>A: csrf header == session.csrf_token
    A->>W: createWorkspace(userId, name)
    W->>W: slug = slugify(name) + "-" + randomSuffix(6)
    W->>DB: BEGIN
    W->>DB: INSERT workspaces (created_by_id, updated_by_id)
    W->>DB: INSERT memberships (role = OWNER, joined_at = now())
    W->>W: keyPrefixFrom("General") -> "GEN" (retry on projects_ws_prefix_uq)
    W->>DB: INSERT projects (name='General', key_prefix='GEN', task_counter=0)
    W->>DB: INSERT activity_logs (verb='workspace.created', entity=workspace)
    W->>DB: COMMIT
    DB-->>W: workspace, membership, project
    W-->>A: {workspace, membership, project}
    A-->>B: 201 {data:{workspace, membership, project}}
    B->>B: invalidate ['me'], ['workspaces'], navigate to /w/:slug/projects/:projectId/board
```

### (d) Invite create → accept

```mermaid
sequenceDiagram
    autonumber
    participant O as Owner (S12)
    participant A as API
    participant I as inviteService
    participant E as EmailService
    participant DB as Postgres
    participant N as Invitee (S4)
    O->>A: POST /workspaces/:wsId/invites {email, role=MEMBER}
    A->>A: withWorkspace('admin')
    A->>I: create(wsId, email, role, actorId)
    I->>DB: SELECT membership JOIN users WHERE email (ALREADY_MEMBER?)
    I->>I: raw = randomToken(32), hash = sha256(raw)
    I->>DB: INSERT invites (email, role, token_hash, status=PENDING, expires_at=now+7d)
    I->>DB: INSERT activity_logs (verb='invite.created')
    I->>E: sendInvite(email, inviteUrl)
    E-->>I: {sent:false, reason:'no transport'} (non-blocking)
    I-->>A: {invite, inviteUrl}
    A-->>O: 201 {data:{invite, inviteUrl}}  (copyable link, FR-04)
    N->>A: GET /invites/:token
    A->>I: resolveByToken(token)
    I->>DB: SELECT invite WHERE token_hash=sha256(token)
    I-->>A: {state: 'VALID', workspaceName, role, inviterName, email}
    A-->>N: 200 {data:{state:'VALID', ...}}
    N->>A: POST /invites/:token/accept (session of invitee)
    A->>I: accept(token, userId)
    I->>DB: BEGIN
    I->>DB: SELECT invite WHERE token_hash=$1 FOR UPDATE
    I->>I: guard: status PENDING, expires_at > now(), user.email == invite.email
    I->>DB: INSERT memberships (workspace_id, user_id, role=invite.role) ON CONFLICT DO NOTHING
    I->>DB: UPDATE invites SET status='ACCEPTED', accepted_at=now(), accepted_by_id=$userId
    I->>DB: INSERT activity_logs (verb='invite.accepted')
    I->>DB: COMMIT
    I-->>A: {workspace, membership}
    A-->>N: 200 {data:{workspace, membership}}
    N->>N: navigate to /w/:slug/projects
```

### (e) Drag-drop move persist with rollback path

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant D as useBoardDnd
    participant M as useTaskMutations
    participant Q as Query cache
    participant A as API /tasks/:id/move
    participant T as taskService
    participant DB as Postgres
    U->>D: drag GEN-12 to "In Progress" (or Alt+Right)
    D->>D: onDragOver: local column preview only
    D->>M: onDragEnd {status:'IN_PROGRESS', beforeTaskId, afterTaskId}
    M->>Q: cancelQueries(['board', projectId])
    M->>Q: snapshot = getQueryData(boardKey)
    M->>Q: setQueryData(applyMove(old, input))  (synchronous, < 100 ms)
    M->>A: POST /tasks/:id/move {status, beforeTaskId, afterTaskId} + CSRF
    A->>T: move(taskId, payload, actorId)
    T->>DB: BEGIN
    T->>DB: SELECT id FROM projects WHERE id=$1 FOR UPDATE
    T->>DB: SELECT rank FROM tasks WHERE id=$beforeTaskId (live, same status)
    T->>DB: SELECT rank FROM tasks WHERE id=$afterTaskId  (live, same status)
    T->>T: newRank = rankBetween(afterRank, beforeRank) (rebalance if null)
    T->>DB: UPDATE tasks SET status, rank, updated_at, updated_by_id WHERE id=$taskId
    T->>DB: INSERT activity_logs (verb='task.moved', changes={status:{from,to}})
    T->>DB: COMMIT
    alt persisted
        T-->>A: {task}
        A-->>M: 200 {data:{task}}
        M->>Q: replace provisional card with server task (rank from server)
        M->>Q: invalidateQueries(['board', projectId])  (reconcile counts)
        M->>D: announce("Moved GEN-12 to In Progress")
    else network error / 4xx / 5xx
        A-->>M: error {code, message}
        M->>Q: setQueryData(boardKey, snapshot)   (card animates back)
        M->>D: toast "Couldn't move task — restored" + announce same text
        M->>Q: invalidateQueries(['board', projectId])
    end
```

### (f) Inline field edit with optimistic save + revert

```mermaid
sequenceDiagram
    autonumber
    participant U as User (TaskDrawer)
    participant F as InlineTextField
    participant M as useTaskMutations
    participant Q as Query cache
    participant A as API PATCH /tasks/:id
    participant T as taskService
    participant DB as Postgres
    U->>F: type new title, blur
    F->>F: validate with titleSchema (shared zod)
    F->>M: patchField({title})
    M->>Q: snapshot ['task', id] + ['board', projectId]
    M->>Q: setQueryData (optimistic title)
    F->>F: isPending = true (aria-busy)
    M->>A: PATCH /tasks/:id {title} + CSRF
    A->>T: update(taskId, {title}, actorId)
    T->>DB: BEGIN
    T->>DB: SELECT task FOR UPDATE
    T->>T: assertNotArchived(project), diff = title from old to new
    T->>DB: UPDATE tasks SET title, updated_at, updated_by_id
    T->>DB: INSERT activity_logs (verb='task.updated', changes=diff)
    T->>DB: COMMIT
    alt saved
        T-->>A: {task}
        A-->>M: 200 {data:{task}}
        M->>Q: setQueryData(['task', id], task)
        F->>F: isPending = false, show "Saved" for 1.5 s
    else failed (400 / 409 / network)
        A-->>M: error {code}
        M->>Q: restore snapshots
        M->>F: revert input to previous value, show field error
        M->>M: toast(error.code)
    end
```

### (g) Board load with filters

```mermaid
sequenceDiagram
    autonumber
    participant B as BoardScreen
    participant F as useBoardFilters
    participant H as useBoard
    participant A as API GET /projects/:id/board
    participant G as guards
    participant BS as boardService
    participant DB as Postgres
    B->>F: read URLSearchParams (assignee, priority, labels, due)
    F-->>B: filters
    B->>H: useBoard(projectId, filters)
    H->>A: GET /projects/:id/board?assigneeId=&priority=&labelIds=&due=
    A->>G: withProject('viewer')
    G->>DB: SELECT project, then SELECT membership
    G-->>A: req.membership (role), req.project
    A->>BS: getBoard(projectId, filters, limit=50)
    BS->>DB: SELECT status, count(*) FROM tasks WHERE project_id=$1 AND deleted_at IS NULL AND <filters> GROUP BY status
    loop each of the 4 statuses in fixed order
        BS->>DB: SELECT ... WHERE project_id=$1 AND status=$2 AND deleted_at IS NULL AND <filters> ORDER BY rank LIMIT 50
    end
    BS->>BS: nextCursor per column = last rank when count > page
    BS-->>A: {columns: [{status, name, order, count, tasks, nextCursor}]}
    A-->>H: 200 {data}
    H-->>B: BoardData
    B->>B: render columns (skeletons on first load), result count = sum of counts
```

### (h) Authorization check path for any request

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant H as Fastify onRequest
    participant AU as authenticate
    participant G as guards (withTask/withProject/withWorkspace)
    participant DB as Postgres
    participant S as service
    C->>H: PATCH /api/v1/tasks/:taskId + cookie + X-CSRF-Token
    H->>AU: read ttb_session cookie
    AU->>AU: token_hash = sha256(cookie)
    AU->>DB: SELECT sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now()
    alt no valid session
        AU-->>C: 401 UNAUTHENTICATED
    else session valid
        AU->>AU: csrf header == sessions.csrf_token (else 403 CSRF_INVALID)
        AU->>DB: (if last_used_at older than threshold) UPDATE last_used_at, expires_at
        AU-->>H: req.auth = {userId, sessionId}
        H->>G: withTask('member')
        G->>DB: SELECT tasks WHERE id=$taskId AND deleted_at IS NULL
        alt task missing
            G-->>C: 404 NOT_FOUND
        else task found
            G->>DB: SELECT projects WHERE id=task.project_id
            G->>DB: SELECT memberships WHERE workspace_id=project.workspace_id AND user_id=req.auth.userId
            alt no membership (foreign workspace or never a member)
                G-->>C: 404 NOT_FOUND   (not 403 — FR-20)
            else member with insufficient role
                G-->>C: 403 FORBIDDEN_ROLE
            else authorized
                G-->>H: req.membership, req.workspaceId, req.task
                H->>S: updateTask(task, body, req.auth.userId)
                S-->>C: 200 {data:{task}}
            end
        end
    end
```

---

---

## 7. Cross-Cutting Concerns

### 7.1 Auth & session configuration

| Concern | Setting |
|---|---|
| Cookie name | `ttb_session` |
| Cookie flags | `httpOnly: true`, `sameSite: 'lax'`, `secure: env.COOKIE_SECURE` (true in prod), `path: '/'`, `maxAge: 7d` |
| Token | 32 random bytes (`crypto.randomBytes(32).toString('base64url')`); only `sha256(token)` is stored |
| Idle expiry | `expires_at = last_used_at + 7 days`. Sliding: on an authenticated request, if `now - last_used_at > 60 min`, update `last_used_at` and `expires_at`. This keeps the 7-day promise without a write per request. |
| Rotation | On sign-in a **new** session row is created and any session referenced by the presented cookie is revoked. Session id therefore changes on every login (fixation defence). |
| Invalidation | Sign-out sets `revoked_at = now()` and clears both cookies. Any later request with the old token gets 401 (FR-02). |
| Stateless-ness | No in-memory session store. Every instance reads `sessions` from Postgres (NFR-09). |
| Session lookup cost | One indexed query on `sessions_token_uq` per authenticated request — well inside the 300 ms p95 budget. |

### 7.2 CSRF

Double-submit **bound to the session**: `sessions.csrf_token` (32 random bytes, hex) is generated with the session, mirrored into the non-`httpOnly` `ttb_csrf` cookie so the SPA can read it, and required in the `X-CSRF-Token` header on every state-changing request. `plugins/security.ts` compares `header === session.csrf_token` (constant-time) → mismatch = 403 `CSRF_INVALID`. The SPA bootstraps from `GET /auth/csrf` when the cookie is missing. `SameSite=Lax` plus JSON-only bodies are the second and third layers.

### 7.3 Password hashing

`argon2id`, `memoryCost: 19456` KiB, `timeCost: 2`, `parallelism: 1` (all three from env, so they can be raised later). `verifyPassword` returns the hash's params and `needsRehash(hash)` flags a re-hash opportunity on next successful sign-in. `password_hash` is never selected by any list query, never serialised, never logged (pino `redact` list includes `password`, `passwordHash`, `password_hash`, `token`, `authorization`, `cookie`, `set-cookie`).

### 7.4 Rate limiting

`rateLimitService.hit(key, windowSec, limit)` — one atomic upsert on `rate_limit_counters`, returns `{allowed, remaining, resetAt}`. Applied via `plugins/rateLimit.ts` from route-level config, so the numbers live next to the route that owns them:

| Key | Window | Limit | On breach |
|---|---|---|---|
| `auth:ip:<ip>` (signup, signin) | 60 s | 10 | 429 `RATE_LIMITED` + `Retry-After` |
| `login:acct:<sha256(lower(email))>` | 900 s | 5 failed attempts | 429 `AUTH_LOCKED` + `Retry-After` |
| `search:user:<userId>` | 60 s | 60 | 429 `RATE_LIMITED` (protects the trigram scan) |

The account key hashes the email so the table holds no PII. Counters are pruned by the retention job. `peek()` reads without incrementing so a lockout check does not itself consume quota.

### 7.5 Validation strategy

Zod at every boundary, never inside the service (services receive parsed, typed input):

1. **Body/query/params** — the route calls `parseBody(createTaskSchema, req.body)`; on failure `ValidationError` → 400 `VALIDATION_FAILED` with `details.issues`.
2. **Env** — `env.ts` parses `process.env` with a Zod schema at boot; the process refuses to start if anything is missing (no silent `undefined` defaults in prod).
3. **Client** — the identical schemas via `zodResolver`, plus schema fragments (`titleSchema`) for optimistic inline fields.
4. **Coercion is explicit**: query params are strings; `boardFiltersSchema` coerces `priority` to the enum, `labelIds` to `string[]` (comma-split), `due` to the `overdue|today|week|none` union.
5. **Business rules** (label count, last owner, archived project) are *not* Zod's job — they live in services and return 409/422 with a code.

### 7.6 Authorization helpers

- `middleware/guards.ts`: `withWorkspace(minRole)`, `withProject(minRole)`, `withTask(minRole)` — §4.3. They attach `req.membership` and either throw `NotFoundError` (non-member) or `ForbiddenError` (role too low).
- `packages/shared/src/utils/permissions.ts`: `ROLE_RANK = { VIEWER: 1, MEMBER: 2, ADMIN: 3, OWNER: 4 }`, `hasRole(role, min)`, and `CAPABILITIES: Record<Capability, Role>` — the FR-20 matrix as data. The API guards and the UI's `usePermissions().can()` read the same table, so "the button is hidden" and "the endpoint refuses" cannot disagree.
- **Activity verbs** (fixed list, `verb` column): `workspace.created`, `workspace.updated`, `member.added`, `member.role_changed`, `member.removed`, `invite.created`, `invite.revoked`, `invite.accepted`, `project.created`, `project.updated`, `project.archived`, `project.restored`, `task.created`, `task.updated`, `task.moved`, `task.deleted`, `task.restored`, `comment.created`. Stored as `text` with a TypeScript union — adding a verb in P1 needs no migration.

### 7.7 Activity log write strategy

`activityService.record(tx, event)` is called **inside the same transaction as the mutation it describes**, so an event exists iff the mutation committed (no phantom events, no lost events). The service never swallows its own failure. `changes` holds a field-level diff `{ "priority": { "from": "LOW", "to": "HIGH" } }` built by `taskService`/`projectService`; **comment bodies are never copied into `changes`** (NFR-07). The table has no UPDATE/DELETE path in the codebase; `activity_logs` rows survive hard deletion of a task (`task_id` → `SET NULL`, FR-21).

### 7.8 Audit columns

`created_at`, `updated_at` on every table; `created_by_id` / `updated_by_id` on `workspaces`, `projects`, `tasks`, `labels`, `task_labels`, `comments` (author). Services always pass the acting `userId` from `req.auth` — never from the request body. `updated_at` is set explicitly in the UPDATE (Prisma `@updatedAt`) so the value the API returns is the value the DB holds.

### 7.9 Soft delete & 30-day retention

- `tasks.deleted_at` + `deleted_by_id`. Every read path filters `deleted_at IS NULL` — board, counts, search, filters, assignee lists. The partial indexes in §3.2 are built on that predicate, so filtering costs nothing.
- Soft delete is immediate for the user (FR-19) and reversible by an Admin via `POST /tasks/:taskId/restore` inside 30 days.
- `jobs/purgeSoftDeleted.ts` (run daily; exported as a callable function, invoked by the deployment's scheduler or `npm run job:purge`): `DELETE FROM tasks WHERE deleted_at < now() - 30 days`, then prune `comments.deleted_at`, expired sessions, and rate-limit windows older than 1 day. Cascades remove comments/task_labels; activity rows are retained.
- Labels use the same columns; deletion also hard-deletes the `task_labels` rows in the same transaction (FR-15 "detaches it from tasks").

### 7.10 Logging & correlation id

- Fastify's built-in pino logger, `LOG_LEVEL` from env, JSON in prod / `pino-pretty` in dev.
- `plugins/requestContext.ts` sets `req.id` from `x-request-id` or a UUID, echoes it back as a response header, and creates a child logger with `requestId`, and (once known) `userId`, `workspaceId`. Log line per request: `method, route, statusCode, durationMs, requestId`.
- `redact` list: `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`, `*.password`, `*.passwordHash`, `*.token`, `*.body` on comment routes. Bodies are never logged wholesale, so comment text and invite tokens cannot leak.
- Errors: 5xx logs `err.stack` + context; 4xx logs one line at `warn` without the body.

### 7.11 Error taxonomy & configuration

`lib/errors.ts`: `AppError { code, httpStatus, message, details }` with subclasses `ValidationError(400)`, `UnauthenticatedError(401)`, `ForbiddenError(403)`, `NotFoundError(404)`, `ConflictError(409)`, `GoneError(410)`, `UnprocessableError(422)`, `RateLimitError(429)`. `plugins/errorHandler.ts` maps: `AppError` → itself; `ZodError` → 400 `VALIDATION_FAILED`; Prisma `P2002` → 409 `CONFLICT`; Prisma `P2025` → 404; anything else → 500 `INTERNAL_ERROR` with a generic message and a logged stack. The full code list is in §10.5.

| Env var | Default (dev) | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | behaviour switches |
| `PORT` | `3001` | API port |
| `DATABASE_URL` | `postgresql://ttb:ttb@localhost:5432/ttb` | Postgres |
| `WEB_ORIGIN` | `http://localhost:5173` | CORS allow-list + invite link origin |
| `COOKIE_SECURE` | `false` | `Secure` flag (true in prod) |
| `SESSION_IDLE_DAYS` | `7` | FR-01 |
| `SESSION_TOUCH_THRESHOLD_MIN` | `60` | sliding-expiry write suppression |
| `ARGON2_MEMORY_KIB` / `_TIME_COST` / `_PARALLELISM` | `19456` / `2` / `1` | KDF params |
| `RATE_LIMIT_AUTH_PER_MIN` | `10` | NFR-01 |
| `LOGIN_FAIL_LIMIT` / `LOGIN_FAIL_WINDOW_MIN` | `5` / `15` | NFR-01 |
| `RETENTION_DAYS` | `30` | soft-delete retention |
| `EMAIL_TRANSPORT` | `console` | `console` \| `smtp` \| `none` |
| `LOG_LEVEL` | `debug` | pino level |
| `VITE_API_BASE_URL` (web) | `/api/v1` | client base path |

### 7.12 Seed script (`prisma/seed.ts`)

Deterministic, idempotent-by-truncation dataset used by E2E, perf checks and manual QA: 6 users (`owner@`, `admin@`, `member@`, `viewer@`, plus 2 spare) with the password `Passw0rd!`, workspace `Acme` (slug `acme`) and `Beta`, 3 projects in Acme (`General`, `Website`, `Mobile`) with distinct key prefixes, **~200 tasks** spread across the four statuses with ranks pre-generated, 8 labels, ~40 comments, 2 pending invites (one expired). It is also the dataset NFR-02 is measured on ("measured on seeded dataset, not empty DB").

---

## 8. Testing Strategy

Pyramid for P0 — fast and numerous at the bottom, few and slow at the top.

| Layer | Tool | What it covers | Files |
|---|---|---|---|
| **Unit** | Vitest (node) | rank algorithm invariants, argon2 wrapper, permission matrix, zod schemas, task-key formatting, date/overdue logic | `packages/shared/src/utils/rank.test.ts`, `utils/permissions.test.ts`, `schemas/task.test.ts`, `apps/api/src/lib/password.test.ts` |
| **API integration** | Vitest + `fastify.inject()` against a real Postgres test DB, migrations applied once, `truncateAll()` between tests | every endpoint: happy path, validation, 401/403/404 semantics, cookies/CSRF, rate limits, activity rows | `apps/api/tests/*.int.test.ts` (9 files) |
| **Component** | Vitest + jsdom + Testing Library + MSW | render, keyboard, optimistic-then-revert, Viewer read-only, URL filter state | `apps/web/src/test/*.test.tsx` (6 files) |
| **E2E** | Playwright (chromium, 1 worker) | the 3 PRD flows + keyboard move + axe | `e2e/tests/*.spec.ts` (5 files) |
| **A11y** | `@axe-core/playwright` + manual keyboard run-through | WCAG 2.1 AA on S1, S2, S7, S9, S10, S12 | `e2e/tests/a11y.spec.ts` |

Required coverage per PRD requirement:

- **All 4 roles × endpoints** — `permissions.matrix.int.test.ts` is table-driven over `[role, method, path, expectedStatus]`; it asserts 200/201/204 for allowed and **403 for insufficient role**, and **404 for every cross-workspace variant** of the same call.
- **Last-Owner** — `members.int.test.ts`: demote the only Owner → 409; remove the only Owner → 409; with two Owners both succeed; Admin acting on an Owner → 422.
- **Invite expiry / reuse / revoke** — `invite.int.test.ts`: token stored only as a hash (assert the raw token appears nowhere in the DB), `expires_at` in the past → 410 `INVITE_EXPIRED`, second accept → 410 `INVITE_USED`, revoked → 410 `INVITE_REVOKED`, wrong-email account → 409.
- **Concurrency** — `concurrency.reorder.int.test.ts`: two injected clients interleave `move` calls on the same column 20 times; assertions: `COUNT(*) = expected`, `COUNT(DISTINCT rank) = COUNT(*)`, `ORDER BY rank` is a total order, no task lost or duplicated (NFR-05).
- **Key allocation race** — `tasks.int.test.ts`: `Promise.all` of 10 creates → keys `N+1 … N+10`, no duplicates.
- **Optimistic rollback** — `TaskDrawer.test.tsx` (MSW returns 500 → value reverts, toast enqueued) and `flow3-drag-failure.spec.ts` (route-intercept `**/move` → 500 → card returns to the source column, snackbar text asserted, card count unchanged).
- **Keyboard move** — `keyboard-move.spec.ts`: focus card → open menu → "Move to In Progress" → assert column change **and** the text of the `aria-live` region.
- **Performance sanity** — `board.int.test.ts` asserts the board endpoint returns 4 columns × ≤50 cards with a single-digit number of queries (Prisma `$on('query')` counter, threshold ≤ 8) on the 200-task seed; FMP is verified manually in the browser against the seeded dataset (NFR-02).

Test DB: `docker compose up -d db`, `DATABASE_URL_TEST=postgresql://ttb:ttb@localhost:5432/ttb_test`; `vitest.config.ts` sets `pool: 'forks'`, `fileParallelism: false` so truncation between files is safe.

---

## 9. Dependency Packages

Root (`devDependencies`): `typescript@^5`, `eslint@^9`, `@eslint/js`, `typescript-eslint@^8`, `eslint-plugin-react-hooks@^5`, `prettier@^3`, `npm-run-all2@^7` (script orchestration).

**`packages/shared`**
- deps: `zod@^3`, `fractional-indexing@^3`
- dev: `typescript@^5`, `vitest@^2`
- Non-obvious: `fractional-indexing` (well-tested base-62 key generator behind `rankBetween`; avoids a home-grown base conversion bug). It lives in `shared` because both the API write path and the client's optimistic preview call the same rank functions (§5.4).

**`apps/api`**
- deps: `fastify@^5`, `@fastify/cookie@^10`, `@fastify/cors@^10`, `@fastify/helmet@^12`, `@prisma/client@^6`, `argon2@^0.41`, `zod@^3`, `@ttb/shared@*`
- dev: `typescript@^5`, `tsx@^4`, `vitest@^2`, `prisma@^6`, `@types/node@^22`, `pino-pretty@^11`
- Non-obvious: `argon2` (memory-hard KDF, NFR-01 — native build with prebuilt binaries for Node 22), `pino-pretty` (dev-only readable logs). No `@fastify/rate-limit` — our counters must be DB-backed (§7.4). No `supertest` — `fastify.inject` covers it.

**`apps/web`**
- deps: `react@^18`, `react-dom@^18`, `react-router-dom@^6`, `@mui/material@^5`, `@mui/icons-material@^5`, `@emotion/react@^11`, `@emotion/styled@^11`, `@tanstack/react-query@^5`, `@dnd-kit/core@^6`, `@dnd-kit/sortable@^8`, `@dnd-kit/utilities@^3`, `react-hook-form@^7`, `@hookform/resolvers@^3`, `zod@^3`, `date-fns@^3`, `i18next@^23`, `react-i18next@^14`, `clsx@^2`, `@ttb/shared@*`
- dev: `vite@^5`, `@vitejs/plugin-react@^4`, `typescript@^5`, `tailwindcss@^3`, `postcss@^8`, `autoprefixer@^10`, `vitest@^2`, `jsdom@^25`, `@testing-library/react@^16`, `@testing-library/user-event@^14`, `@testing-library/jest-dom@^6`, `msw@^2`, `@types/react@^18`, `@types/react-dom@^18`
- Non-obvious: `msw` (component tests must exercise the real `apiFetch`/query layer, not mocked hooks — that is where the rollback logic lives), `i18next` (NFR-06 "no hard-coded copy"), `date-fns` (relative time for comments + due-date chips), `@dnd-kit/utilities` (`CSS.Transform` helper).

**`e2e`**
- dev: `@playwright/test@^1`, `@axe-core/playwright@^4`, `typescript@^5`

---

## 10. Shared Knowledge / Conventions

**10.1 Naming.** Files `kebab-case.ts(x)` except React components `PascalCase.tsx`; hooks `useXxx.ts`. DB: `snake_case` tables/columns, plural table names, `_id` suffix for FKs, `_at` for timestamps. API JSON: `camelCase`. TypeScript types `PascalCase`, constants `UPPER_SNAKE`, Zod schemas `xxxSchema`.

**10.2 Enum values (wire format).** Status: `TODO | IN_PROGRESS | IN_REVIEW | DONE` (this order *is* the column order). Priority: `NONE | LOW | MEDIUM | HIGH | URGENT`. Role: `OWNER | ADMIN | MEMBER | VIEWER`. Invite status: `PENDING | ACCEPTED | REVOKED` (plus derived `EXPIRED` in API responses only). All uppercase snake in both DB and JSON — no mapping layer.

**10.3 Role hierarchy.** `VIEWER(1) < MEMBER(2) < ADMIN(3) < OWNER(4)`. "Min role" checks are `ROLE_RANK[role] >= ROLE_RANK[min]`. Special rules that hierarchy cannot express: Admin may not touch an Owner; last Owner cannot be demoted/removed; only Owner may invite as Owner.

**10.4 Task key format.** `^[A-Z][A-Z0-9]{1,4}-[1-9][0-9]*$` — e.g. `GEN-12`, `WEB-3`. Prefix unique per workspace, number unique per project, monotonic, never reused.

**10.5 Error codes.** `VALIDATION_FAILED`, `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `AUTH_LOCKED`, `RATE_LIMITED`, `CSRF_INVALID`, `FORBIDDEN_ROLE`, `ROLE_NOT_ALLOWED`, `NOT_FOUND`, `EMAIL_TAKEN`, `ALREADY_MEMBER`, `INVITE_EXISTS`, `INVITE_NOT_PENDING`, `INVITE_EXPIRED`, `INVITE_USED`, `INVITE_REVOKED`, `INVITE_EMAIL_MISMATCH`, `LAST_OWNER`, `PROJECT_ARCHIVED`, `LABEL_EXISTS`, `LABEL_LIMIT_REACHED`, `INVALID_ASSIGNEE`, `NEIGHBOUR_INVALID`, `RETENTION_EXPIRED`, `CONFIRMATION_MISMATCH`, `QUERY_TOO_SHORT`, `CONFLICT`, `INTERNAL_ERROR`. Defined once in `packages/shared/src/constants/errors.ts`; the client renders `error.<CODE>` from `i18n/en.json`.

**10.6 Color palette.** Token names only (never hex) in DB/API: `slate, red, amber, green, teal, blue, violet, pink`. `theme/tokens.ts` maps each to a 500-level hex with a 100-level tint for chip backgrounds; contrast is verified ≥ 4.5:1 for text on tint.

**10.7 i18n key namespace.** `screen.<screen>.…`, `component.<component>.…`, `error.<CODE>`, `common.…`, `a11y.…`. Interpolation only (`{{count}}`), never string concatenation; `en.json` is the single file for P0 (namespaces are a folder split when a second locale lands).

**10.8 Dates.** API: ISO-8601 UTC instants; `dueDate` is a date-only string. Display: `date-fns` with the user's `timezone`; relative time for comments ("just now", "2 h ago"). Overdue = `dueDate < today` in the **viewer's** timezone; "due today" = equality. Both computed by `utils/dates.ts`, unit-tested at tz boundaries.

**10.9 Import aliases.** `@ttb/shared` → `packages/shared/src/index.ts`; `@/` → `apps/web/src/` and `apps/api/src/` respectively. No deep relative chains (`../../..`) — if a path needs three levels, an alias is missing.

**10.10 Commit / PR conventions.** Conventional Commits (`feat(api): …`, `fix(web): …`, scope = workspace name). One PR per task ID or per small cluster; PR body references the task ID and the FR IDs. CI gate: `typecheck` + `lint` + `test` (unit + integration) must pass; E2E runs on PRs touching `apps/web` or `e2e`.

**10.11 Response shape reminders.** `{ data }` / `{ data, page }` / `{ error }`. Never return 200 with an error field. 204 has no body.

---

## 11. P1 / P2 Extensibility Notes

| Future item | How it slots in without migration pain |
|---|---|
| **FR-22 password reset** | Add `password_reset_tokens` (same shape as `invites`: `token_hash`, `expires_at`, `used_at`) + `routes/password.routes.ts`. `users` unchanged. `EmailService` already exists. |
| **FR-23 email verification** | `users.email_verified_at` already present. Add `email_verification_tokens` + a prompt banner. |
| **FR-24/25 notifications & @mentions** | New `notifications` table. `activityService.record()` is the single choke point for "something happened" — fan-out is a call added there, not a change to any existing service. `comments.body` is already plain text so mention parsing is a read-side concern. |
| **FR-26 activity feed** | `activity_logs` is already written in the same transaction with `project_id`/`task_id` indexes and a reserved `summary` column. P1 = one `GET` route + a sentence formatter; no schema change, no backfill. |
| **FR-27 attachments** | New `attachments(task_id, storage_key, mime, size, uploaded_by)`; bytes live outside the DB; download route goes through `withTask('viewer')`. |
| **FR-28/29 WIP limits & swimlanes** | `projects.settings jsonb` (additive column) or a `column_settings` table; board response already returns `columns[]` as data, so the client renders whatever the server describes. |
| **FR-31 list view** | Reuses `GET /projects/:projectId/tasks` with `sort=due|priority` added; no model change. |
| **FR-32 polling** | `refetchInterval` on the `['board', …]` key, paused when `document.hidden`. Nothing server-side. |
| **FR-33 comment edit/delete** | `comments.edited_at` / `deleted_at` already exist; two endpoints + a placeholder render. |
| **FR-34 profile settings** | `users.display_name/avatar_color/timezone` already exist; the settings screen is the only new code. |
| **FR-35 realtime** | The project row lock in `taskService.move` is the only serialisation point; a WS/SSE layer broadcasts after commit. Board payload shape does not change. |
| **FR-39 multi-assignee** | `TaskDto.assignees` is **already an array** (0..1 in P0) and the request takes `assigneeId`. P2 adds `task_assignees(task_id, user_id)`, backfills from `tasks.assignee_id`, switches the request to `assigneeIds`, drops the column. Client changes are limited to the picker (the card already renders a list). |
| **FR-39 custom statuses / columns** | `status` is an enum today, but **every read goes through `TASK_STATUSES` from `packages/shared`** and the board response returns `columns: [{status, name, order}]`. P2 introduces `project_statuses(id, project_id, name, order)` + `tasks.status_id`, and the client keeps rendering columns from server data — no client-side assumption that there are exactly four. `rank` is already scoped per `(project, status)`, which generalises to `(project, status_id)` unchanged. |
| **FR-39 subtasks** | `tasks.parent_task_id` nullable self-FK — purely additive; the board query filters `parent_task_id IS NULL` when the feature ships. |
| **FR-37 share links / FR-40 export** | `withTask`/`withProject` guards are the only place membership is checked, so a token-based read-only path is one alternative guard rather than a new permission system. |

---

## 12. Open Items / Risks

| # | Item | Risk if unresolved | Recommended default (proceed with this) |
|---|---|---|---|
| 1 | **Invite acceptance requires the invitee's email to match the invited email** (409 `INVITE_EMAIL_MISMATCH`). | A forwarded link could be blocked, or conversely could silently grant access to the wrong person. | **Require the match.** The invite is addressed to an email; the link is single-use but copyable. Re-inviting is one click. |
| 2 | **Who may manage workspace labels** (no row in the FR-20 matrix). | Members blocked from creating labels for their own tasks; or over-permissive config. | **Admin+ creates/edits/deletes labels; every member reads them.** Revisit if pilots complain. |
| 3 | **"Transfer ownership" appears in the matrix but has no FR.** | Dead UI or an extra endpoint nobody tests. | **No dedicated endpoint in P0.** Owner promoting another member to `OWNER` via `PATCH /members/:userId` *is* the transfer; the last-Owner guard still holds. |
| 4 | **"Delete project" appears in the matrix; FR-08 only requires archive.** | Unbounded delete semantics (cascade, recovery) enter P0 scope. | **Archive only in P0.** Archive is reversible and read-only, which covers the product need. |
| 5 | **Reorder serialises on a project-level row lock.** | A hot project (many simultaneous drags) could queue writes. | **Accept it.** 200 tasks/board and a small team make contention negligible; the lock is what buys NFR-05 convergence without retry storms. Revisit with FR-35. |
| 6 | **`pg_trgm` GIN indexes on `title`/`description`.** | Extra migration dependency (`CREATE EXTENSION pg_trgm`) and index write cost. | **Ship them.** FR-18's substring search on 200 tasks/workspace is fine with a seq scan today, but the index is the difference between "fine" and "still fine at 10×" (NFR-09). |
| 7 | **No email provider in P0** (`EMAIL_TRANSPORT=console`). | Invite emails never actually arrive in production until someone wires SMTP. | **Console transport, links always copyable** (PRD Q6). Invite flow is fully functional without email; a provider is a later, isolated change behind `EmailService`. |
| 8 | **File count (194) exceeds the 90–140 guideline.** | More files to review; higher chance of a thin wrapper file. | **Keep the split** where it protects a hard requirement (a11y, optimistic rollback, per-role tests). Where a file ends up with < 15 lines and one caller, merge it during review rather than pre-emptively. |

No conflicts found with PRD §9 assumptions Q1–Q6; all six are adopted as-is (Q1 single assignee → `assignee_id` + array-shaped DTO, Q2 fixed four statuses → enum + data-driven columns, Q3 workspace-wide access → `withWorkspace` guard, Q4 no billing, Q5 polling at P1, Q6 email behind an abstraction).


