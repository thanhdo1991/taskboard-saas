# Graph Report - 2026-12-23-20-44-56  (2026-12-23)

## Corpus Check
- 170 files · ~85,700 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 3, .example 2, .toml 1)

## Summary
- 1334 nodes · 3575 edges · 70 communities (64 shown, 6 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 124 edges (avg confidence: 0.84)
- Token cost: 157,514 input · 0 output

## Community Hubs (Navigation)
- API Integration Tests
- System Architecture and Design Docs
- API Package Dependencies
- Board UI and Task Data Flow
- Root Tooling and ESLint Config
- Projects, Invites and Activity Services
- Shared Rank Keys and Seed Data
- Workspace Context and Permissions
- API Route Validation Guards
- Board Cards and Drag-Drop UI
- Task Drawer and Dialog Components
- API Error Classes and Role Guards
- Shared Error Codes and Enums
- Kanban Board Columns and Views
- Labels Management API and UI
- Auth Routing and Workspace Onboarding
- Authentication Session Flow
- Task Validation Schemas and Limits
- Web API HTTP Client
- Members and Invites API
- Web App Dependencies
- Web TypeScript Config
- Auth Routes and Session Security
- Board Filter Bar and Chips
- Docker Compose Postgres Service
- Password and Auth Limits
- Board Query and Column Pagination Service
- Comments API and Toast Notifications
- App Shell and Board Search UI
- Environment Config and Security Helpers
- Task Lifecycle Service and Routes
- Web Dev Dependencies
- Projects API and Project Grid UI
- Transactions and Label Service
- Activity Log Enums and Events
- Fastify Main, Prisma and Plugin Setup
- Comments and Task Search Service
- Avatars, Theme and Project Dialog
- Base TypeScript Config
- Purge Job and Rate Limiting
- Workspaces API and Hooks
- E2E Playwright Dependencies
- Invite and Member Schemas
- Email Service and Invites
- Planning Memory and Web Entry Page
- Web Build and Test Tooling
- API TypeScript Config
- API Build TypeScript Config
- Invite Acceptance and Query Client
- Workspace Validation Schemas
- Project Validation Schemas
- Shared Package TypeScript Config
- Shared Package Build Config
- Password Hashing Utilities
- Screen Reader Announcer
- Toast Notification Context
- Prettier Config
- API Error Handler and Validation
- Label Validation Schemas
- Comment Validation Schemas
- i18n Setup and Translations
- Web Package Scripts
- Tailwind Configuration
- Task Key Parsing
- Task Search API
- Emotion Styled Dependency
- MSW Mocking Dependency
- PRD Product Goals
- PRD Target Users and Personas

## God Nodes (most connected - your core abstractions)
1. `react-i18next` - 43 edges
2. `react` - 37 edges
3. `@mui/material` - 35 edges
4. `NotFoundError` - 32 edges
5. `withTransaction()` - 31 edges
6. `useAuth()` - 29 edges
7. `TaskStatus` - 29 edges
8. `apiFetch()` - 28 edges
9. `Role` - 27 edges
10. `@prisma/client` - 24 edges

## Surprising Connections (you probably didn't know these)
- `Frontend Stack: Vite + React + MUI + Tailwind (preflight: false)` --semantically_similar_to--> `Module Script /src/main.tsx`  [INFERRED] [semantically similar]
  .workbuddy-ai/memory/2026-12-23.md → apps/web/index.html
- `BoardParams` --references--> `BoardFilters`  [EXTRACTED]
  apps/api/src/services/boardService.ts → packages/shared/src/types/api.ts
- `ColumnPageParams` --references--> `BoardFilters`  [EXTRACTED]
  apps/api/src/services/boardService.ts → packages/shared/src/types/api.ts
- `ColumnPage` --references--> `TaskDto`  [EXTRACTED]
  apps/api/src/services/boardService.ts → packages/shared/src/types/api.ts
- `UpdateTaskParams` --references--> `UpdateTaskInput`  [EXTRACTED]
  apps/api/src/services/taskService.ts → packages/shared/src/schemas/task.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Task ordering, drag-drop and optimistic rollback flow** — docs_architecture_lexicographic_rank_keys, docs_architecture_optimistic_update_rollback, docs_architecture_dnd_kit, docs_architecture_board_pagination_filters, docs_prd_key_user_flows [INFERRED 0.85]
- **Shared contract package consumed by API and web** — docs_architecture_packages_shared, docs_architecture_apps_api, docs_architecture_apps_web, docs_architecture_zod_shared_contracts, docs_architecture_mui_tailwind_integration [INFERRED 0.85]
- **Session auth, CSRF, rate limiting and per-object guard chain** — docs_architecture_server_session_auth, docs_architecture_csrf_double_submit, docs_architecture_guard_chain, docs_architecture_permission_matrix, docs_architecture_rate_limit_postgres [INFERRED 0.90]

## Communities (70 total, 6 thin omitted)

### Community 0 - "API Integration Tests"
Cohesion: 0.09
Nodes (33): addMember(), API, createProjectFor(), createTaskFor(), createTestContext(), createWorkspaceFor(), HttpMethod, RequestOptions (+25 more)

### Community 1 - "System Architecture and Design Docs"
Cohesion: 0.09
Nodes (55): ARCHITECTURE - Team Task Board SaaS (v1 / P0), Accessibility Checklist WCAG 2.1 AA (NFR-03), Append-only activity_logs (activityService.record in the same transaction), apps/api - Fastify JSON API, apps/web - Vite/React SPA, argon2id Password KDF (m=19456 KiB, t=2, p=1, OWASP 2024 baseline), Board Query: columns, cursor pagination (BOARD_PAGE=50), shared filter builder, Cascade & Delete Rules (workspace/task/label/member removal) (+47 more)

### Community 2 - "API Package Dependencies"
Cohesion: 0.05
Nodes (46): dependencies, argon2@^0.41.1, fastify@^5.1.0, @fastify/cookie@^10.0.1, @fastify/cors@^10.0.1, @fastify/helmet@^12.0.1, @prisma/client@^6.1.0, @ttb/shared@* (+38 more)

### Community 3 - "Board UI and Task Data Flow"
Cohesion: 0.09
Nodes (40): MoveTaskParams, ColumnPageParams, createTask(), deleteTask(), filterQuery(), getBoard(), listColumnPage(), moveTask() (+32 more)

### Community 4 - "Root Tooling and ESLint Config"
Cohesion: 0.05
Nodes (44): browserGlobals, js, nodeGlobals, reactHooks, tseslint, description, devDependencies, eslint@^9.14.0 (+36 more)

### Community 5 - "Projects, Invites and Activity Services"
Cohesion: 0.14
Nodes (41): keyPrefixFrom(), randomHex(), sha256Hex(), slugify(), slugSuffix(), ConflictError, withTransaction(), projectsRoutes() (+33 more)

### Community 6 - "Shared Rank Keys and Seed Data"
Cohesion: 0.07
Nodes (40): LABELS, main(), makeRandom(), SeedUser, TITLE_PREFIXES, TITLE_SUBJECTS, truncateEverything(), USERS (+32 more)

### Community 7 - "Workspace Context and Permissions"
Cohesion: 0.12
Nodes (26): CreateInviteParams, ChangeRoleParams, RemoveMemberParams, AuthContext, fastify, FastifyInstance, FastifyRequest, MembershipContext (+18 more)

### Community 8 - "API Route Validation Guards"
Cohesion: 0.27
Nodes (20): parseOptionalBody(), parseWith(), queryOf(), routeParam(), timezoneOf(), createAuthenticateHook(), requireAuth(), requireMembership() (+12 more)

### Community 9 - "Board Cards and Drag-Drop UI"
Cohesion: 0.13
Nodes (24): BoardColumnProps, DragOverlayCardProps, TaskCard(), TaskCardContent(), TaskCardContentProps, TaskCardProps, TaskCardMenu(), TaskCardMenuProps (+16 more)

### Community 10 - "Task Drawer and Dialog Components"
Cohesion: 0.13
Nodes (17): ConfirmDialog(), ConfirmDialogProps, ErrorPanel(), ErrorPanelProps, DrawerSkeleton(), CommentComposer(), CommentComposerProps, CommentThread() (+9 more)

### Community 11 - "API Error Classes and Role Guards"
Cohesion: 0.16
Nodes (19): AppError, ForbiddenError, NotFoundError, UnauthenticatedError, UnprocessableError, assertWorkspaceRole(), pathParam(), requireWorkspaceId() (+11 more)

### Community 12 - "Shared Error Codes and Enums"
Cohesion: 0.08
Nodes (23): LabelChipProps, InviteState, DEFAULT_ERROR_MESSAGES, ERROR_CODES, ErrorCode, ApiError, ApiErrorPayload, ApiSuccess (+15 more)

### Community 13 - "Kanban Board Columns and Views"
Cohesion: 0.15
Nodes (17): BoardColumn(), BoardView(), DragOverlayCard(), QuickAddCard(), QuickAddCardProps, EmptyState(), EmptyStateProps, BoardSkeleton() (+9 more)

### Community 14 - "Labels Management API and UI"
Cohesion: 0.17
Nodes (19): apiFetchVoid(), createLabel(), deleteLabel(), listLabels(), updateLabel(), LabelManager(), LabelManagerProps, LabelOption (+11 more)

### Community 15 - "Auth Routing and Workspace Onboarding"
Cohesion: 0.26
Nodes (18): errorMessageKey(), RequireAnonymous(), RequireAuth(), RequireNoWorkspace(), RequireWorkspace(), useAuth(), WorkspaceProvider(), useCreateWorkspace() (+10 more)

### Community 16 - "Authentication Session Flow"
Cohesion: 0.16
Nodes (21): SignInResult, fetchCsrf(), fetchMe(), signIn(), signOut(), signUp(), updateProfile(), setUnauthorizedHandler() (+13 more)

### Community 17 - "Task Validation Schemas and Limits"
Cohesion: 0.12
Nodes (18): CreateTaskParams, BOARD_PAGE_MAX, DESC_MAX, LABELS_PER_TASK, TITLE_MAX, BoardFiltersInput, boardFiltersSchema, CreateTaskInput (+10 more)

### Community 18 - "Web API HTTP Client"
Cohesion: 0.12
Nodes (20): API_BASE_URL, ApiError, ApiErrorInit, buildQueryString(), ClientErrorCode, CSRF_COOKIE_NAME, HttpMethod, isAbortError() (+12 more)

### Community 19 - "Members and Invites API"
Cohesion: 0.20
Nodes (20): apiFetch(), acceptInvite(), createInvite(), listInvites(), listMembers(), removeMember(), resolveInvite(), revokeInvite() (+12 more)

### Community 20 - "Web App Dependencies"
Cohesion: 0.09
Nodes (22): dependencies, clsx@^2.1.1, date-fns@^3.6.0, @dnd-kit/core@^6.1.0, @dnd-kit/sortable@^8.0.0, @emotion/react@^11.13.3, @hookform/resolvers@^3.9.1, @mui/icons-material@^5.16.7 (+14 more)

### Community 21 - "Web TypeScript Config"
Cohesion: 0.09
Nodes (21): compilerOptions, allowSyntheticDefaultImports, baseUrl, esModuleInterop, forceConsistentCasingInFileNames, isolatedModules, jsx, lib (+13 more)

### Community 22 - "Auth Routes and Session Security"
Cohesion: 0.19
Nodes (19): randomToken(), clientIp(), clearAuthCookies(), setAuthCookies(), authRoutes(), headerString(), authIpKey(), authService (+11 more)

### Community 23 - "Board Filter Bar and Chips"
Cohesion: 0.17
Nodes (17): DUE_OPTIONS, FilterBar(), FilterBarProps, FilterChipItem, FilterChips(), BoardFiltersApi, BoardFilterState, DUE_FILTERS (+9 more)

### Community 24 - "Docker Compose Postgres Service"
Cohesion: 0.10
Nodes (20): container_name, environment, healthcheck, image, ports, restart, volumes, PGTZ (+12 more)

### Community 25 - "Password and Auth Limits"
Cohesion: 0.11
Nodes (18): DEFAULT_PROJECT_COLOR, DEFAULT_PROJECT_NAME, DEFAULT_TIMEZONE, DISPLAY_NAME_MAX, EMAIL_MAX, INVITE_TTL_DAYS, KEY_PREFIX_MAX, KEY_PREFIX_MIN (+10 more)

### Community 26 - "Board Query and Column Pagination Service"
Cohesion: 0.16
Nodes (18): BoardParams, boardService, buildTaskWhere(), ColumnPage, ColumnPageParams, getBoard(), listColumnPage(), mapTask() (+10 more)

### Community 27 - "Comments API and Toast Notifications"
Cohesion: 0.19
Nodes (17): apiFetchPage(), CommentPageParams, createComment(), listComments(), getTask(), useToast(), CommentsData, commentsQueryKey() (+9 more)

### Community 28 - "App Shell and Board Search UI"
Cohesion: 0.22
Nodes (12): BoardSearchField(), SEARCH_DEBOUNCE_MS, LIVE_REGION_IDS, LiveRegion(), AppShell(), SideRail(), crumbKey(), TopBar() (+4 more)

### Community 29 - "Environment Config and Security Helpers"
Cohesion: 0.14
Nodes (15): booleanish, envSchema, isProduction, isTest, loadDotEnvFile(), parseEnv(), SESSION_IDLE_MS, SESSION_TOUCH_MS (+7 more)

### Community 30 - "Task Lifecycle Service and Routes"
Cohesion: 0.23
Nodes (16): GoneError, tasksRoutes(), replaceTaskLabels(), assertNotArchived(), allocateKeyNumber(), assertAssignee(), create(), getById() (+8 more)

### Community 31 - "Web Dev Dependencies"
Cohesion: 0.11
Nodes (19): devDependencies, autoprefixer@^10.4.20, jsdom@^25.0.1, postcss@^8.4.47, @testing-library/react@^16.0.1, @testing-library/user-event@^14.5.2, @types/react@^18.3.12, @types/react-dom@^18.3.1 (+11 more)

### Community 32 - "Projects API and Project Grid UI"
Cohesion: 0.21
Nodes (17): archiveProject(), createProject(), getProject(), listProjects(), restoreProject(), updateProject(), ProjectCardProps, ProjectDialogProps (+9 more)

### Community 33 - "Transactions and Label Service"
Cohesion: 0.21
Nodes (13): TransactionOptions, Tx, labelsRoutes(), activityService, assertNameFree(), create(), labelService, list() (+5 more)

### Community 34 - "Activity Log Enums and Events"
Cohesion: 0.12
Nodes (13): ActivityEvent, ACTIVITY_ENTITY_TYPES, ACTIVITY_VERBS, ActivityEntityType, ActivityVerb, INVITE_RESOLUTION_STATES, INVITE_STATES, INVITE_STATUSES (+5 more)

### Community 35 - "Fastify Main, Prisma and Plugin Setup"
Cohesion: 0.17
Nodes (10): fastify-plugin@^5.0.1, Env, main(), prismaPlugin(), PrismaPluginOptions, requestContextPlugin(), securityPlugin(), buildServer() (+2 more)

### Community 36 - "Comments and Task Search Service"
Cohesion: 0.18
Nodes (14): COMMENT_PAGE, CommentPage, commentService, create(), list(), toCommentDto(), toUserSummary(), searchService (+6 more)

### Community 37 - "Avatars, Theme and Project Dialog"
Cohesion: 0.17
Nodes (10): Avatar(), AvatarProps, colorFromId(), initialsOf(), SIZES, theme, ColorToken, PaletteTokenName (+2 more)

### Community 38 - "Base TypeScript Config"
Cohesion: 0.12
Nodes (16): compilerOptions, allowSyntheticDefaultImports, declaration, esModuleInterop, forceConsistentCasingInFileNames, lib, module, moduleResolution (+8 more)

### Community 39 - "Purge Job and Rate Limiting"
Cohesion: 0.19
Nodes (10): RETENTION_MS, PurgeResult, purgeSoftDeleted(), run(), RateLimitError, rateLimit(), RateLimitOptions, RateLimitResult (+2 more)

### Community 40 - "Workspaces API and Hooks"
Cohesion: 0.26
Nodes (13): createWorkspace(), deleteWorkspace(), getWorkspace(), listWorkspaces(), updateWorkspace(), useDeleteWorkspace(), useUpdateWorkspace(), useWorkspaceDetail() (+5 more)

### Community 41 - "E2E Playwright Dependencies"
Cohesion: 0.16
Nodes (14): description, devDependencies, @axe-core/playwright@^4.10.0, @playwright/test@^1.48.2, typescript@^5.6.3, typescript, name, private (+6 more)

### Community 42 - "Invite and Member Schemas"
Cohesion: 0.14
Nodes (12): ROLES, emailSchema, AcceptInviteInput, acceptInviteSchema, createInviteSchema, InviteListQuery, inviteListQuerySchema, inviteRoleSchema (+4 more)

### Community 43 - "Email Service and Invites"
Cohesion: 0.21
Nodes (9): env, ConsoleEmailSender, createEmailService(), EmailMessage, EmailResult, EmailService, emailService, NoopEmailSender (+1 more)

### Community 44 - "Planning Memory and Web Entry Page"
Cohesion: 0.19
Nodes (14): Module Script /src/main.tsx, #root Mount Element, Team Task Board HTML Entry Page (apps/web/index.html), Architecture Document (docs/ARCHITECTURE.md), Auth and Security: Opaque-Token Cookie Sessions, CSRF Double-Submit, Argon2id, Backend Stack: Node 22 + Fastify 5 + Prisma 6 + PostgreSQL 16, Frontend Stack: Vite + React + MUI + Tailwind (preflight: false), Partial SOP: PM -> Architect (no code/QA) (+6 more)

### Community 45 - "Web Build and Test Tooling"
Cohesion: 0.14
Nodes (13): @dnd-kit/utilities@^3.2.2, description, @testing-library/jest-dom@^6.6.3, @vitejs/plugin-react@^4.3.3, vitest@^2.1.4, vitest, name, private (+5 more)

### Community 46 - "API TypeScript Config"
Cohesion: 0.17
Nodes (11): compilerOptions, baseUrl, declaration, lib, module, moduleResolution, noEmit, paths (+3 more)

### Community 47 - "API Build TypeScript Config"
Cohesion: 0.17
Nodes (11): compilerOptions, declaration, lib, module, moduleResolution, outDir, rootDir, sourceMap (+3 more)

### Community 48 - "Invite Acceptance and Query Client"
Cohesion: 0.24
Nodes (10): errorCodeOf(), isApiError(), createQueryClient(), queryClient, RoleChip(), invitePreviewQueryKey(), useAcceptInvite(), useInvitePreview() (+2 more)

### Community 49 - "Workspace Validation Schemas"
Cohesion: 0.17
Nodes (11): WORKSPACE_DESC_MAX, WORKSPACE_NAME_MAX, WORKSPACE_SLUG_REGEX, createWorkspaceSchema, DeleteWorkspaceInput, deleteWorkspaceSchema, UpdateWorkspaceInput, updateWorkspaceSchema (+3 more)

### Community 50 - "Project Validation Schemas"
Cohesion: 0.20
Nodes (9): PROJECT_DESC_MAX, PROJECT_NAME_MAX, createProjectSchema, projectColorSchema, projectDescriptionSchema, ProjectListQuery, projectListQuerySchema, projectNameSchema (+1 more)

### Community 51 - "Shared Package TypeScript Config"
Cohesion: 0.20
Nodes (8): compilerOptions, lib, outDir, rootDir, types, extends, include, $schema

### Community 52 - "Shared Package Build Config"
Cohesion: 0.20
Nodes (9): compilerOptions, declaration, outDir, rootDir, sourceMap, types, exclude, extends (+1 more)

### Community 53 - "Password Hashing Utilities"
Cohesion: 0.44
Nodes (7): hashOptions(), hashPassword(), needsRehash(), ParsedHash, parseHashParams(), PasswordHashOptions, verifyPassword()

### Community 54 - "Screen Reader Announcer"
Cohesion: 0.28
Nodes (8): Announcer, channels, emitAnnouncement(), Listener, Politeness, subscribeToAnnouncements(), useAnnouncementChannel(), useAnnouncer()

### Community 55 - "Toast Notification Context"
Cohesion: 0.29
Nodes (6): QueuedToast, ToastAction, ToastContext, ToastContextValue, ToastOptions, ToastSeverity

### Community 56 - "Prettier Config"
Cohesion: 0.25
Nodes (7): arrowParens, endOfLine, printWidth, semi, singleQuote, tabWidth, trailingComma

### Community 57 - "API Error Handler and Validation"
Cohesion: 0.43
Nodes (5): ValidationError, toIssues(), errorHandlerPlugin(), HttpishError, defaultErrorMessage()

### Community 58 - "Label Validation Schemas"
Cohesion: 0.29
Nodes (6): PALETTE, createLabelSchema, labelColorSchema, labelNameSchema, updateLabelSchema, labelIdsSchema

### Community 59 - "Comment Validation Schemas"
Cohesion: 0.29
Nodes (6): COMMENT_MAX, commentBodySchema, CommentListQuery, commentListQuerySchema, CreateCommentInput, createCommentSchema

### Community 60 - "i18n Setup and Translations"
Cohesion: 0.33
Nodes (3): i18next@^23.16.4, DEFAULT_LOCALE, i18next

### Community 61 - "Web Package Scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, typecheck

### Community 62 - "Tailwind Configuration"
Cohesion: 0.40
Nodes (4): tailwindcss@^3.4.14, config, tokenColors, tailwindcss

### Community 63 - "Task Key Parsing"
Cohesion: 0.50
Nodes (4): TASK_KEY_REGEX, isValidTaskKey(), ParsedTaskKey, parseTaskKey()

## Knowledge Gaps
- **13 isolated node(s):** `Role Model Owner/Admin/Member/Viewer (ROLE_RANK 1-4)`, `P1 / P2 Extensibility Notes`, `Open Items / Risks (8 items) and PRD §9 assumptions Q1-Q6 adopted`, `Team Task Board SaaS (multi-tenant Kanban web app)`, `Product Goals G1-G5 (time-to-value, instant board, trustworthy record, board primary, WCAG 2.1 AA)` (+8 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 399 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `@prisma/client` connect `Transactions and Label Service` to `API Integration Tests`, `API Package Dependencies`, `Fastify Main, Prisma and Plugin Setup`, `Comments and Task Search Service`, `Projects, Invites and Activity Services`, `Shared Rank Keys and Seed Data`, `Purge Job and Rate Limiting`, `Workspace Context and Permissions`, `API Error Classes and Role Guards`, `Auth Routes and Session Security`, `API Error Handler and Validation`, `Board Query and Column Pagination Service`, `Task Lifecycle Service and Routes`?**
  _High betweenness centrality (0.065) - this node is a cross-community bridge._
- **What connects `Role Model Owner/Admin/Member/Viewer (ROLE_RANK 1-4)`, `P1 / P2 Extensibility Notes`, `Open Items / Risks (8 items) and PRD §9 assumptions Q1-Q6 adopted` to the rest of the system?**
  _13 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `API Integration Tests` be split into smaller, more focused modules?**
  _Cohesion score 0.09094368340943683 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Labels Management API and UI` to `Projects API and Project Grid UI`, `Board UI and Task Data Flow`, `Avatars, Theme and Project Dialog`, `Workspace Context and Permissions`, `Board Cards and Drag-Drop UI`, `Task Drawer and Dialog Components`, `Kanban Board Columns and Views`, `Web Build and Test Tooling`, `Auth Routing and Workspace Onboarding`, `Authentication Session Flow`, `Invite Acceptance and Query Client`, `Members and Invites API`, `Web App Dependencies`, `Toast Notification Context`, `Screen Reader Announcer`, `Board Filter Bar and Chips`, `Comments API and Toast Notifications`, `App Shell and Board Search UI`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Should `System Architecture and Design Docs` be split into smaller, more focused modules?**
  _Cohesion score 0.08686868686868687 - nodes in this community are weakly interconnected._
- **Why does `react-i18next` connect `Task Drawer and Dialog Components` to `Projects API and Project Grid UI`, `Board UI and Task Data Flow`, `Avatars, Theme and Project Dialog`, `Workspaces API and Hooks`, `Board Cards and Drag-Drop UI`, `Kanban Board Columns and Views`, `Web Build and Test Tooling`, `Labels Management API and UI`, `i18n Setup and Translations`, `Invite Acceptance and Query Client`, `Auth Routing and Workspace Onboarding`, `Members and Invites API`, `Web App Dependencies`, `Board Filter Bar and Chips`, `Comments API and Toast Notifications`, `App Shell and Board Search UI`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Should `API Package Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.05365402405180388 - nodes in this community are weakly interconnected._