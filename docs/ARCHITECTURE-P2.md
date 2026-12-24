# Incremental Architecture — P2 Batch (FR-22, FR-23, FR-24, FR-25, FR-27, FR-28, FR-29, FR-30, FR-31)

| Field | Value |
|---|---|
| Project | `team_task_board` |
| Document | Incremental system architecture — supplements `docs/ARCHITECTURE.md` (P0) and `docs/ARCHITECTURE-P1.md` |
| Author | Gao (Architect) |
| Inputs | `docs/PRD-P2.md` (approved, incl. PQ1..PQ18), `docs/PRD.md` §3 role matrix, `docs/ARCHITECTURE.md`, `docs/ARCHITECTURE-P1.md`, `docs/IMPLEMENTATION_STATUS.md` |
| Baseline verified against code | HEAD `f5a6c2f` — P0 + P1 quick-win batch (FR-26/33/32/34) shipped; 167 unit/component + 190 integration + 15 E2E green, axe 0 serious/critical |
| Approved defaults | PQ1–PQ18 all accepted (§1). Three PM-flagged risks resolved in D12, D15, D10 |
| DB schema change | **One migration** `0002_p2_account_notifications_attachments` — 5 new tables, 1 backfill, 3 CHECK constraints, 1 partial unique index. FR-29/30/31 remain zero-migration |
| New runtime dependencies | **1** — `@fastify/multipart@^9.0.3` (API only). Magic-byte sniffing is hand-rolled (no `file-type`) |
| Reviewed P0 allowances | 2 only — board SQL budget 12→13 (`board.int.test.ts:195/196/223`), additive `page.total` on the cross-column list page (§1 D15, §4) |

> Build note (unchanged from P1): `@ttb/shared` compiles to `dist/` for the API while Vite/tsconfig resolve `@/` sources for web. After editing any `packages/shared/src/*` file run `npm run build -w packages/shared` (already the first step of root `npm run typecheck`) before API typechecks/tests.

---

## 1. Decisions & Resolved Open Points

Every recommended default PQ1..PQ18 is **accepted**. The table records the decision, the exact mechanism, and — where the PRD left a gap — the resolution.

| # | Decision | Mechanism / rationale |
|---|---|---|
| **D1** (PQ1) | **Dev link surfacing accepted, but the flag is resolved once and carried on the Fastify instance**, not read ad hoc from `env`. `env.ts` gains `EXPOSE_EMAIL_LINKS` (optional `'true'|'false'`), resolved as `NODE_ENV !== 'production'` when unset, and `parseEnv()` **throws a readable boot error** when `NODE_ENV === 'production'` and the flag resolves true. `buildServer({ exposeEmailLinks })` defaults to the resolved env value and decorates `app.ttbConfig`. | `env` is parsed once at module load, so a test cannot flip it after import. Putting the resolved value on the instance lets the API test build a server with the flag **off** (`buildServer({ exposeEmailLinks: false })`) and assert `devResetUrl` is *absent from the payload* — no `vi.resetModules()` gymnastics, and no second code path. `ConsoleEmailSender` still prints the link (it is the delivery channel in dev). pino `redact` gains `*.token`, `*.devResetUrl`, `req.query.token`. |
| **D2** (PQ2) | **A reset revokes every session of that user and sets no cookie.** `sessions.revokedAt = now` for all rows of the user inside the reset transaction; response `200 { data: { ok: true } }`; the SPA navigates to `/signin?reset=1`. | Other devices fall into the existing `setUnauthorizedHandler` → `/signin?next=` path with zero new client code. Signing the user in would silently re-authenticate a possibly-compromised session. |
| **D3** (PQ3) | **One `email_tokens` table, `purpose` as `text` + CHECK** (not a Postgres enum), SHA-256 hash only, single use via `used_at`, reset TTL 30 min / verification TTL 24 h, **issuing supersedes** (older unused rows of the same purpose get `used_at = now` in the same transaction), one error code per flow. | A Postgres enum would need a migration to extend and P0 already models extensible string sets as `text` (`activity_logs.verb`). Supersede-on-issue is a single `updateMany` before the `create`, so "both links work" is impossible. |
| **D4** (PQ4) | **Backfill `users.email_verified_at = created_at`** for every existing row in the migration, **and** `seed.ts` sets `emailVerifiedAt` explicitly (seed truncates and re-creates users *after* the migration, so the backfill cannot cover it). | Keeps every P0/P1 seeded account and every existing fixture un-prompted. Only accounts created after the migration start unverified. |
| **D5** (PQ5) | **Never block.** Slim `role="status"` banner in `AppShell` (Resend + Dismiss, dismissal remembered in `sessionStorage` for the browser session) + an Email row with a status chip and Resend on S14. | No route or capability reads `emailVerifiedAt`. An API permission test asserts an unverified Member can still create, comment and move. |
| **D6** (PQ6) | **Due-soon is created lazily on read**, inside `notificationService.list` and `notificationService.unreadCount`, deduped by `dedupe_key = due_soon:<taskId>:<dueDate>`, capped at 50 rows per call, no scheduler. | `INSERT … ON CONFLICT DO NOTHING` is expressed as `notification.createMany({ data, skipDuplicates: true })` — Postgres `ON CONFLICT DO NOTHING` (no conflict target) also covers **partial** unique indexes, so no raw SQL is needed. A moved due date yields a new key ⇒ a fresh notification; a completed/deleted task never gets one. |
| **D7** (PQ7) | **No push.** The badge polls `unread-count` every 30 s while visible **and** online (`refetchIntervalInBackground: false`), refetches on window focus and visibility return, and is skipped while `document.hidden` or `navigator.onLine === false`. The centre is an overlay `Drawer` from the TopBar bell — **no new route**. | Mirrors FR-32's philosophy; the board poll and the badge poll are independent queries so neither can clobber the other's cache entry. |
| **D8** (PQ8) | **`ASSIGNED`, `COMMENT_ON_MY_TASK`, `MENTIONED`, `DUE_SOON`.** `actor === recipient` never notifies (asserted per type). For one comment, `MENTIONED` **supersedes** `COMMENT_ON_MY_TASK` for the same recipient. Comment edits never produce `COMMENT_ON_MY_TASK`. | The precedence rule is implemented by computing the mention set **first**, then notifying mentions, then the assignee only if not in that set — one pass, no post-hoc delete. |
| **D9** (PQ9) | **90-day notification retention inside the existing `purgeSoftDeleted` job.** Rows whose task is soft-deleted are filtered out of list/count responses (rows kept, so a task restore brings them back). No user-facing delete. | The filter is `OR: [{ taskId: null }, { task: { deletedAt: null } }]`, which also keeps rows whose task was hard-deleted after the 30-day retention (their `task_id` became `NULL` via `ON DELETE SET NULL`) — exactly PRD AC7. |
| **D10** (PQ10) | **Mention resolution = literal `@Display Name`, parsed at write time, longest-first, case-insensitive, word-boundary. The scanner lives in `@ttb/shared` (`utils/mentions.ts`) and is used by both the API (with workspace members) and the web renderer (with `CommentDto.mentions`).** Exact algorithm in §5.4. | *Why not a stronger alternative:* a client-sent mention id list would contradict AC1 ("server-side parsing is the source of truth") and lets a client forge mentions to non-members; an invisible sentinel (e.g. U+2063) would contradict "no other mention syntax" and breaks copy/paste. A shared pure scanner gives one implementation, one unit-test suite, and guarantees the highlight in the browser matches exactly what was stored. **No regex is ever built from a display name** (plain index/length comparison) — no ReDoS, no escaping bugs, and names containing `.*()+?[]\` are safe by construction. |
| **D11** (PQ11) | **Comment edits recompute the mention set and notify only the newly added users.** Removed mentions do not retract an already-sent notification; an unchanged set notifies nobody. | Implemented as: read existing `comment_mentions` → diff → notify `added` → delete all rows for the comment and re-insert with fresh `position` values (§5.4). |
| **D12** (PQ12) | **Transport seam.** (a) `requireJsonContentType` gains a **path-scoped allow-list** — a `MULTIPART_ROUTES` table of `{method, pattern}` matched on the raw URL, exactly like `PUBLIC_ROUTES` in `authenticate.ts`. Only `POST /api/v1/tasks/<uuid>/attachments` matches; every other route still gets `415` for a form body. CSRF is untouched (`csrfGuard` only skips when `req.auth` is null, and the upload route is authenticated, so `X-CSRF-Token` is still required). (b) The upload route declares `bodyLimit: ATTACHMENT_MAX_BYTES + 64 * 1024`; `@fastify/multipart` is registered once in `server.ts` with `limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, parts: 2 }`. (c) The web upload helper is **`XMLHttpRequest`**, not `fetch` (§6.9), because `fetch` cannot report upload progress and AC13 needs a determinate `role="progressbar"`. | `@fastify/multipart` is wrapped in `fastify-plugin`, so it *breaks encapsulation*: registering it inside the attachments plugin would still publish the parser app-wide. Registering it once in `server.ts` is therefore honest about the real semantics, and the `onRequest` hook (which runs before any content-type parsing) is the actual gate. Route-scoped `bodyLimit` is kept as belt-and-braces: if the multipart parser honours it we are covered, and if it ignores it the plugin's `fileSize` governs — either way the 10 MB ceiling holds. **Test requirement:** an integration test uploads a 2 MB file to prove the global 1 MB `bodyLimit` does *not* reject multipart. |
| **D13** (PQ13) | **Strict allow-list of extension + declared MIME + sniffed magic-byte family; hand-rolled sniffing, no `file-type`.** `svg`/`image/svg+xml`, `html`/`htm`, `js`/`mjs`, legacy `doc`/`xls`/`ppt` and any executable are `415 ATTACHMENT_TYPE_NOT_ALLOWED`. No AV scanner. | `file-type` is ESM-only — the same CJS/ESM interop hazard already documented for `fractional-indexing` (IMPLEMENTATION_STATUS deviation 4) — and drags a transitive dependency tree for 8 signatures. The table is ~40 lines and unit-testable. Compensating controls: allow-list, sniffing, `Content-Disposition: attachment` for non-images, `nosniff`, no inline rendering of documents. |
| **D14** (PQ14) | **Delete = uploader or Owner/Admin** (Viewer → 403, another Member → 403). Soft-delete the row, unlink the blob best-effort **after** commit, download then 404s. Two new activity verbs `attachment.added` / `attachment.removed` with `changes` carrying only `fileName` and `sizeBytes`. Task hard-delete cascades rows; the purge job unlinks orphaned blobs by **directory sweep**. | The sweep (`listKeys()` minus the live `storage_key` set, run after the deletes) covers task, project *and* workspace cascade orphans in one pass, which a per-row pre-collect could not. `PurgeResult` gains `notifications` and `attachmentBlobs`. |
| **D15** (PQ15) | **`project_wip_limits (project_id, status, limit)`**, PK `(project_id, status)`, CHECK `limit BETWEEN 1 AND 999`, missing row = unlimited. Configured by **Owner/Admin** (`withProject('ADMIN')`) from the column header menu. `BoardColumnDto.wipLimit` is read in the same board request (**one** extra `SELECT`; SQL budget 12 → 13). **Soft** — nothing is blocked and no WIP error code exists. | **Reviewed P0 allowance #1:** `apps/api/tests/board.int.test.ts` — test name line 195, loop bound line 196, assertion line 223 (`toBeLessThanOrEqual(12)` → `13`) and the budget comment lines 189–194. No other P0 assertion is touched. |
| **D16** (PQ16) | **Lanes are a client-side view transform of the already-fetched `BoardDto`.** `?group=assignee|priority`, absent/unknown = none. Only lanes with ≥ 1 task render. Droppable ids become `<laneKey>::<status>`; the drag layer refuses a cross-lane drop locally (no API call, snapshot restored, polite announcement). `POST /tasks/:taskId/move` is unchanged and never carries a lane. | The lane of a card is a pure function of the card (`assignee` / `priority`), and a status change never changes it — so "same lane" is decidable without a server round trip. Keeping `useBoardDnd`'s `laneKey` comparison **opt-in** (empty lane key when not grouping) keeps the P0 drag path byte-identical. |
| **D17** (PQ17) | **`N` (board view only, with `task:create`, not archived), `/` (any workspace screen), `?` (any workspace screen).** One listener in `AppShell`, backed by a pure `resolveShortcut(event, context)`; guard rules (a)–(d) in §6.7. No conflict with `Alt+←/→` or `Space/Enter` lift. | The existing card handlers only act when `event.target === event.currentTarget` (P0 fix), and the global handler additionally ignores any event whose target is a task card or inside one — so both paths coexist. `N` dispatches a `ttb:new-task` `CustomEvent` that only `BoardScreen` (and only in board view) listens to, so `AppShell` never needs to know which screen is mounted. |
| **D18** (PQ18) | **`?view=list` on the same board route**, sharing `FilterBar` and the URL filters. `GET /projects/:projectId/tasks` extended backward-compatibly: `status` optional, `sort=board|due|priority|title|key`, `dir=asc|desc`, opaque keyset cursor, 50/page. `page.total` is returned **only when `status` is absent** — a status-scoped column page keeps the P0 response byte-identical. | AC4 ("with `status` present and no `sort` the response is identical to today's") and AC5 ("the response carries `page.total`") cannot both hold for the same request; the list view never sends `status`, so scoping `total` to cross-column queries satisfies both without adding a `COUNT` to the P0 "Load more" path. **Reviewed P0 allowance #2.** |
| **D19** (PRD AC7 gap, FR-28 × FR-29) | **In lane mode the lane header carries the lane's own task count; each column header keeps `column.count` (the whole column, server value) and the WIP chip is computed from that same whole-column count.** The chip is therefore never per-lane, and there is only ever one number per header. | AC7 says the chip "appears once per column header and counts the whole column across all lanes — never per lane", but in lane mode there are `lanes × 4` column headers. `column.count` in `BoardColumn` is *already* the server's whole-column total while the rendered list may be shorter (pagination), so showing `column.count` per lane column is the established P0 semantics; the lane's own size belongs in the lane header (AC2 explicitly asks for "lane label + task count"). |
| **D20** (PRD AC4 gap, FR-25) | **`comment_mentions` gains a `position int not null` column** (0..9 = first-appearance order). | AC4 requires `CommentDto.mentions` "ordered by first appearance", but `created_at` is `CURRENT_TIMESTAMP`, i.e. the transaction start time — every row inserted in one `createMany` has an identical timestamp, so the PRD's three columns cannot express the order deterministically. `position` is written by the resolver and read with `orderBy: { position: 'asc' }`. |
| **D21** | **Enum ordering in SQL is used, not `gt`/`lt` on enums.** The task list sorts `status` and `priority` with `orderBy: { priority: dir }` (Postgres enum comparison follows declaration order: `NONE < LOW < MEDIUM < HIGH < URGENT`, so `DESC` = severity) and builds keyset predicates from explicit `in` lists (`statusesAfter(s)`, `prioritiesAfter(v, dir)`), because Prisma Client does not offer `gt` on enum fields. | Avoids a raw-SQL sort path and stays index-friendly. The dependency on `TaskStatus`/`TaskPriority` declaration order is asserted by a unit test. |
| **D22** | **The attachment error taxonomy is mapped inside the upload handler, not in the global error boundary.** `FST_REQ_FILE_TOO_LARGE` / `statusCode 413` → `AppError('ATTACHMENT_TOO_LARGE', 413)`. | `plugins/errorHandler.ts` currently funnels every Fastify 4xx into `VALIDATION_FAILED` (lines 61–72). Editing that shared boundary to special-case multipart would risk P0 regressions for zero benefit; the attachment route owns its own mapping. |

### 1.1 The two reviewed P0-shape allowances (explicit)

| # | File | What changes | Why |
|---|---|---|---|
| A1 | `apps/api/tests/board.int.test.ts` lines 189–196, 223 | Statement budget `≤ 12` → `≤ 13` (test title, loop bound, assertion, and the budget comment) | FR-28 requires `BoardColumnDto.wipLimit` read in the same board request ⇒ one extra `SELECT` of the project's limits (1 + 1 + 1 + 1 + 5 + 1 = 13). No other P0 assertion relaxed. |
| A2 | `apps/api/src/routes/board.routes.ts` `GET /projects/:projectId/tasks` | Response `page` gains `total` **only** when `status` is absent | FR-31 AC5 needs a result count for the FilterBar; the board's "Load more" path keeps the exact P0 shape. `board.int.test.ts:86-88` reads only `payload.page.nextCursor` and is unaffected. |

Both were reviewed and are the only response-shape/test changes to P0 in this batch.

---

## 2. DB Migration Plan

Directory: **`apps/api/prisma/migrations/0002_p2_account_notifications_attachments/migration.sql`**
(`db:migrate` = `prisma migrate deploy`; both `ttb` and `ttb_test` are at `0001_init`.)

### 2.1 New Prisma models (added to `apps/api/prisma/schema.prisma`)

```prisma
model EmailToken {
  id        String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  purpose   String
  tokenHash String    @unique(map: "email_tokens_token_uq") @map("token_hash")
  expiresAt DateTime  @map("expires_at") @db.Timestamptz(6)
  usedAt    DateTime? @map("used_at") @db.Timestamptz(6)
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, purpose, createdAt(sort: Desc)], map: "email_tokens_user_purpose_idx")
  @@map("email_tokens")
}

model Notification {
  id          String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  workspaceId String    @map("workspace_id") @db.Uuid
  userId      String    @map("user_id") @db.Uuid
  actorId     String?   @map("actor_id") @db.Uuid
  type        String
  taskId      String?   @map("task_id") @db.Uuid
  commentId   String?   @map("comment_id") @db.Uuid
  projectId   String?   @map("project_id") @db.Uuid
  dedupeKey   String?   @map("dedupe_key")
  readAt      DateTime? @map("read_at") @db.Timestamptz(6)
  createdAt   DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user      User      @relation("NotificationRecipient", fields: [userId], references: [id], onDelete: Cascade)
  actor     User?     @relation("NotificationActor", fields: [actorId], references: [id], onDelete: SetNull)
  task      Task?     @relation(fields: [taskId], references: [id], onDelete: SetNull)

  @@index([userId, readAt, createdAt(sort: Desc)], map: "notifications_user_unread_idx")
  @@index([userId, createdAt(sort: Desc)], map: "notifications_user_created_idx")
  @@index([workspaceId], map: "notifications_ws_idx")
  @@map("notifications")
}

model CommentMention {
  commentId       String   @map("comment_id") @db.Uuid
  mentionedUserId String   @map("mentioned_user_id") @db.Uuid
  position        Int      @default(0)
  createdAt       DateTime @default(now()) @map("created_at") @db.Timestamptz(6)

  comment Comment @relation(fields: [commentId], references: [id], onDelete: Cascade)
  user    User    @relation("MentionedUser", fields: [mentionedUserId], references: [id])

  @@id([commentId, mentionedUserId])
  @@index([mentionedUserId], map: "comment_mentions_user_idx")
  @@map("comment_mentions")
}

model TaskAttachment {
  id           String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  taskId       String    @map("task_id") @db.Uuid
  workspaceId  String    @map("workspace_id") @db.Uuid
  uploadedById String    @map("uploaded_by_id") @db.Uuid
  fileName     String    @map("file_name")
  mimeType     String    @map("mime_type")
  sizeBytes    Int       @map("size_bytes")
  storageKey   String    @unique(map: "task_attachments_storage_key_uq") @map("storage_key")
  createdAt    DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  deletedAt    DateTime? @map("deleted_at") @db.Timestamptz(6)

  task       Task @relation(fields: [taskId], references: [id], onDelete: Cascade)
  uploadedBy User @relation("AttachmentUploader", fields: [uploadedById], references: [id])

  @@index([taskId, createdAt], map: "task_attachments_task_idx")
  @@map("task_attachments")
}

model ProjectWipLimit {
  projectId String     @map("project_id") @db.Uuid
  status    TaskStatus
  limit     Int

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@id([projectId, status])
  @@map("project_wip_limits")
}
```

**Additive back-relations on existing models** (4 lines, no column changes):

```prisma
// model User
  emailTokens   EmailToken[]
  notifications Notification[] @relation("NotificationRecipient")
  notifiedBy    Notification[] @relation("NotificationActor")
  mentions      CommentMention[] @relation("MentionedUser")
  attachments   TaskAttachment[] @relation("AttachmentUploader")

// model Workspace
  notifications Notification[]

// model Task
  notifications Notification[]
  attachments   TaskAttachment[]

// model Comment
  mentions CommentMention[]

// model Project
  wipLimits ProjectWipLimit[]
```

`notifications.comment_id` is a plain `uuid` column with **no** FK and **no** relation: a comment hard-deleted by the purge leaves the notification row intact, and the row's click target is `taskId`, never `commentId`.

### 2.2 Hand-written SQL that the Prisma DSL cannot express

Appended to `0002_.../migration.sql` after the `CREATE TABLE` / `CREATE INDEX` statements:

```sql
-- FR-22/23: purpose is a closed set; kept as text so it can be extended without a migration.
ALTER TABLE "email_tokens"
  ADD CONSTRAINT "email_tokens_purpose_chk"
  CHECK ("purpose" IN ('PASSWORD_RESET', 'EMAIL_VERIFICATION'));

-- FR-24: type is a closed set.
ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_type_chk"
  CHECK ("type" IN ('ASSIGNED', 'COMMENT_ON_MY_TASK', 'MENTIONED', 'DUE_SOON'));

-- FR-24 AC4: only DUE_SOON dedupes, so the index must be partial.
CREATE UNIQUE INDEX "notifications_user_dedupe_uq"
  ON "notifications" ("user_id", "dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;

-- FR-28: "limit" is a quoted identifier; 1..999 enforced by the database.
ALTER TABLE "project_wip_limits"
  ADD CONSTRAINT "project_wip_limits_limit_chk"
  CHECK ("limit" BETWEEN 1 AND 999);

-- FR-23 AC9: every existing account is already trusted; only new accounts start unverified.
UPDATE "users" SET "email_verified_at" = "created_at" WHERE "email_verified_at" IS NULL;
```

Style notes that matter for the test helper: no `;` inside string literals (the helper splits on `;`), `--` comments are stripped, and every statement is either guarded by the helper's "already exists" catch or naturally idempotent (the `UPDATE`). Do **not** use `CREATE INDEX IF NOT EXISTS` — the P0 file does not, and the guard already handles it.

### 2.3 Impact on the integration-test harness (`apps/api/tests/helpers/db.ts`)

1. `TABLES` (lines 11–24) must include the five new tables so `truncateAll()` clears them. Insert them in FK-safe order at the top:
   ```ts
   const TABLES = [
     'notifications',
     'comment_mentions',
     'task_attachments',
     'project_wip_limits',
     'email_tokens',
     'activity_logs',
     /* … rest unchanged … */
   ];
   ```
2. `runMigrations()` (lines 72–87) hard-codes one file. Change it to iterate an ordered list:
   ```ts
   const MIGRATIONS = ['0001_init', '0002_p2_account_notifications_attachments'];
   for (const dir of MIGRATIONS) { /* existing read + split + execute loop */ }
   ```
   The existing `isAlreadyExistsError` guard makes re-application a no-op when `prisma migrate deploy` already applied 0002 to `ttb_test`.

### 2.4 `apps/api/prisma/seed.ts` changes

- `truncateEverything()` gains, **before** the tables they depend on: `notification.deleteMany()`, `commentMention.deleteMany()`, `taskAttachment.deleteMany()`, `projectWipLimit.deleteMany()`, `emailToken.deleteMany()`.
- User creation sets `emailVerifiedAt: new Date()` on all six seeded users (D4).
- After the `General` project is created, insert WIP limits so QA and the NFR-02 re-measurement exercise the chip:
  `IN_PROGRESS → 5`, `IN_REVIEW → 5` (the seed puts 26/22/21/21 tasks across columns, so `IN_PROGRESS` renders **over** and `IN_REVIEW` **over**, giving both the amber and red states on a fresh seed). `TODO`/`DONE` get no row (no limit ⇒ no chip).
- No attachment rows in the seed (a deterministic blob set adds nothing to the measurement and would pollute `apps/api/var/uploads`).
- Console summary line gains `notifications=0 attachments=0 wipLimits=2`.

### 2.5 Existing P0/P1 queries and jobs that are touched

| Location | Change | Risk |
|---|---|---|
| `services/boardService.getBoard` | +1 `projectWipLimit.findMany`; each column gains `wipLimit` | Budget 12→13 (A1) |
| `routes/board.routes.ts` `GET /projects/:projectId/tasks` | `status` optional, `sort`/`dir`, `page.total` on cross-column only | A2; status-scoped path unchanged |
| `services/taskService.create/update` | +1 `notification.create` inside the existing transaction (only when an assignee changes to a non-actor) | 0 extra statements when no assignment change |
| `services/commentService.list/create/update/remove` | `include: mentions`, +1 `membership.findMany` + `commentMention` writes on create/update, `mentions: []` on deleted | comment `create` tx grows by ≤ 4 statements |
| `jobs/purgeSoftDeleted.ts` | + notification retention, + blob sweep; `PurgeResult` gains 2 fields | additive; no test asserts the shape |
| `prisma/seed.ts` | 5 extra `deleteMany`, `emailVerifiedAt`, 2 WIP rows | none |
| `tests/helpers/db.ts` | `TABLES`, `runMigrations` | every integration test re-runs 0001+0002 |
| `middleware/authenticate.ts` | `PUBLIC_ROUTES` += 3 entries | none |
| `plugins/security.ts` | `requireJsonContentType` += multipart allow-list | 415 behaviour preserved everywhere else |
| `server.ts` | `@fastify/multipart`, `exposeEmailLinks`, 3 new `redact` paths | none |
| `apps/web/src/test/fixtures.ts` | `boardFixture` columns gain `wipLimit: null`; `userFixture` gains `emailVerifiedAt`; `commentsFixture` gains `mentions: []` | required by typecheck (D-allowance, not a behaviour change) |

---

## 3. Data Contracts (`@ttb/shared`)

### 3.1 Constants — `packages/shared/src/constants/limits.ts` (append)

```ts
// FR-22 / FR-23 — account recovery & verification
export const PASSWORD_RESET_TTL_MIN = 30;
export const EMAIL_VERIFICATION_TTL_H = 24;
export const RESET_ACCOUNT_LIMIT_PER_HOUR = 3;     // per submitted email (known or unknown)
export const VERIFY_RESEND_PER_HOUR = 3;           // per user

// FR-24 — notification centre
export const NOTIFICATION_PAGE_DEFAULT = 20;
export const NOTIFICATION_PAGE_MAX = 50;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000;
export const DUE_SOON_LOOKAHEAD_DAYS = 1;
export const DUE_SOON_MAX_PER_CALL = 50;

// FR-25 — mentions
export const MENTIONS_PER_COMMENT = 10;

// FR-27 — attachments
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_TASK = 10;
export const ATTACHMENT_FILE_NAME_MAX = 255;

// FR-28 — WIP limits
export const WIP_LIMIT_MIN = 1;
export const WIP_LIMIT_MAX = 999;
```

### 3.2 Enums — `packages/shared/src/constants/enums.ts`

```ts
export const EMAIL_TOKEN_PURPOSES = Object.freeze(['PASSWORD_RESET', 'EMAIL_VERIFICATION'] as const);
export type EmailTokenPurpose = (typeof EMAIL_TOKEN_PURPOSES)[number];

export const NOTIFICATION_TYPES = Object.freeze([
  'ASSIGNED', 'COMMENT_ON_MY_TASK', 'MENTIONED', 'DUE_SOON',
] as const);
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** FR-29: `?group=` values. Absent/unrecognised = no grouping. */
export const BOARD_GROUP_VALUES = Object.freeze(['assignee', 'priority'] as const);
export type BoardGroup = (typeof BOARD_GROUP_VALUES)[number];

/** FR-31: `?sort=` values. `board` is the default and means "column order, then rank". */
export const TASK_SORTS = Object.freeze(['board', 'due', 'priority', 'title', 'key'] as const);
export type TaskSort = (typeof TASK_SORTS)[number];

export const SORT_DIRS = Object.freeze(['asc', 'desc'] as const);
export type SortDir = (typeof SORT_DIRS)[number];

// ACTIVITY_VERBS — append (FR-27)
//   'attachment.added', 'attachment.removed'
// ACTIVITY_ENTITY_TYPES — append (FR-27)
//   'attachment'
```

### 3.3 Error codes — `packages/shared/src/constants/errors.ts`

Five new entries (and five matching `DEFAULT_ERROR_MESSAGES` strings), all appended at the end of `ERROR_CODES`:

| Code | HTTP | Default message |
|---|---|---|
| `RESET_TOKEN_INVALID` | 400 | `This reset link is invalid or has expired.` |
| `VERIFICATION_TOKEN_INVALID` | 400 | `This verification link is invalid or has expired.` |
| `ATTACHMENT_TOO_LARGE` | 413 | `That file is larger than the 10 MB limit.` |
| `ATTACHMENT_TYPE_NOT_ALLOWED` | 415 | `That file type is not allowed.` |
| `ATTACHMENT_LIMIT_REACHED` | 409 | `A task can have at most 10 attachments.` |

### 3.4 DTO types — `packages/shared/src/types/api.ts`

**Changed existing DTOs** (each requires the listed fixture/consumer update):

```ts
export interface UserDto {
  id: Id; email: string; displayName: string; avatarColor: PaletteColor;
  timezone: string; createdAt: IsoDate; lastSeenAt: IsoDate | null;
  /** FR-23 — null ⇒ the verification banner shows. Never gates any action. */
  emailVerifiedAt: IsoDate | null;                       // NEW
}

export interface BoardColumnDto {
  status: TaskStatus; name: string; order: number; count: number;
  tasks: TaskDto[]; nextCursor: string | null;
  /** FR-28 — null ⇒ no limit configured. Always the whole column, never per lane. */
  wipLimit: number | null;                               // NEW
}

export interface CommentDto {
  id: Id; body: string; author: UserSummary; createdAt: IsoDate;
  editedAt: IsoDate | null; deletedAt: IsoDate | null;
  /** FR-25 — resolved mentions, ordered by first appearance; `[]` when deleted. */
  mentions: UserSummary[];                               // NEW
}
```

**New DTOs:**

```ts
// ---- FR-22 / FR-23 ----
export interface ForgotPasswordResponse {
  ok: true;
  /** Present ONLY when `exposeEmailLinks` is on (dev/E2E). Absent in production. */
  devResetUrl?: string;
}

export interface EmailVerifyResponse {
  verified: true;
  user: UserDto;
}

// ---- FR-24 ----
export interface NotificationDto {
  id: Id;
  type: NotificationType;
  /** null for DUE_SOON and for rows whose actor was hard-deleted. Never includes email. */
  actor: UserSummary | null;
  /** Non-null only when the task row exists AND `deletedAt IS NULL` (clickable). */
  taskId: Id | null;
  taskKey: string | null;          // e.g. "GEN-12"
  taskTitle: string | null;
  projectId: Id | null;
  projectName: string | null;
  commentId: Id | null;
  readAt: IsoDate | null;
  createdAt: IsoDate;
}

export interface UnreadCountDto { unreadCount: number }

// ---- FR-27 ----
export interface AttachmentDto {
  id: Id; taskId: Id; fileName: string; mimeType: string;
  sizeBytes: number; uploadedBy: UserSummary; createdAt: IsoDate;
}
export interface AttachmentUploadResponse { attachment: AttachmentDto; attachmentCount: number }
export interface AttachmentDeleteResponse { attachmentCount: number }

// ---- FR-28 ----
export type WipLimitsDto = Record<TaskStatus, number | null>;

// ---- FR-31 ----
/** `total` is present only for cross-column (list) queries — see D18. */
export interface TaskListPageInfo extends PageInfo { total?: number }
export interface TaskListPage { data: TaskDto[]; page: TaskListPageInfo }
```

### 3.5 Zod schemas

`packages/shared/src/schemas/auth.ts` (append — reuses the existing `emailSchema`, `passwordSchema`):

```ts
export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset link').max(256),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Invalid verification link').max(256),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
```

`packages/shared/src/schemas/notification.ts` (**new**):

```ts
export const notificationListQuerySchema = z.object({
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(256).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(NOTIFICATION_PAGE_MAX).default(NOTIFICATION_PAGE_DEFAULT),
  ),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
```

`packages/shared/src/schemas/project.ts` (append):

```ts
const wipLimitValue = z
  .number({ invalid_type_error: 'Enter a whole number' })
  .int('Enter a whole number')
  .min(WIP_LIMIT_MIN, `Enter a number between ${WIP_LIMIT_MIN} and ${WIP_LIMIT_MAX}`)
  .max(WIP_LIMIT_MAX, `Enter a number between ${WIP_LIMIT_MIN} and ${WIP_LIMIT_MAX}`)
  .nullable();

export const wipLimitsSchema = z
  .object({
    TODO: wipLimitValue.optional(),
    IN_PROGRESS: wipLimitValue.optional(),
    IN_REVIEW: wipLimitValue.optional(),
    DONE: wipLimitValue.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type WipLimitsInput = z.infer<typeof wipLimitsSchema>;
```

`packages/shared/src/schemas/task.ts` — **extend in place** (name and existing fields preserved; `status` becomes optional, `sort`/`dir` added, cursor limit raised to 512 for the base64 keyset):

```ts
export const listColumnQuerySchema = boardFiltersSchema.extend({
  status: z.preprocess(emptyToUndefined, z.enum(TASK_STATUSES).optional()),
  sort: z.preprocess(emptyToUndefined, z.enum(TASK_SORTS).optional()),
  dir: z.preprocess(emptyToUndefined, z.enum(SORT_DIRS).optional()),
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(512).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(BOARD_PAGE_MAX).optional(),
  ),
});
export type ListColumnQuery = z.infer<typeof listColumnQuerySchema>;
```

`packages/shared/src/index.ts` — add `export * from './schemas/notification';` and `export * from './utils/mentions';`.

### 3.6 Mention scanner — `packages/shared/src/utils/mentions.ts` (**new**)

```ts
export interface MentionCandidate { userId: string; displayName: string }
export interface MentionMatch { userId: string; displayName: string; start: number; end: number }

/** Normalises for case-insensitive comparison. */
export function foldMentionText(value: string): string;      // value.normalize('NFC').toLowerCase()

/** Server-side resolution. Ordered by first appearance; at most `limit` results. */
export function resolveMentions(
  body: string,
  candidates: readonly MentionCandidate[],
  options?: { limit?: number; excludeUserId?: string },
): MentionMatch[];

export interface MentionSegment { text: string; userId?: string }

/** Client-side highlighting: splits `text` into plain / mention segments for the given names. */
export function splitMentionSegments(
  text: string,
  mentions: readonly { userId: string; displayName: string }[],
): MentionSegment[];
```

`splitMentionSegments` is the *same* scanner with `mentions` as candidates and no cap — that is the whole point of putting it in `@ttb/shared`: the highlight in the browser cannot drift from what the server stored.

---

## 4. Endpoint Specifications (all under `/api/v1`)

Global chain from `routes/index.ts` still applies first: `authenticate` (`onRequest`) → `requireJsonContentType` (`onRequest`, now with one multipart exemption) → `csrfGuard` (`preHandler`, all non-GET with a session). Unauthenticated → `401 UNAUTHENTICATED`.

### 4.1 New endpoints

| Method | Path | Guard | Role rule | Request | Success | Errors |
|---|---|---|---|---|---|---|
| POST | `/auth/password/forgot` | none (public allow-list) | Anyone, known or unknown email | JSON `{ email }` | `202` `{ data: { ok: true } }` — plus `devResetUrl` **only** when `exposeEmailLinks` | `400 VALIDATION_FAILED` (bad email shape), `415` (non-JSON), `429 RATE_LIMITED` + `Retry-After` |
| POST | `/auth/password/reset` | none (public) | Token-authenticated | JSON `{ token, password }` | `200` `{ data: { ok: true } }`, **no cookie** | `400 VALIDATION_FAILED` (password policy — token **not** consumed), `400 RESET_TOKEN_INVALID` (unknown/expired/used), `429 RATE_LIMITED` |
| POST | `/auth/email/verify` | none (public) | Token-authenticated | JSON `{ token }` | `200` `{ data: { verified: true, user: UserDto } }` (idempotent if already verified) | `400 VALIDATION_FAILED`, `400 VERIFICATION_TOKEN_INVALID` |
| POST | `/auth/email/resend` | `authenticate` only | Any role, own account | empty body | `202` `{ data: { ok: true } }` (no-op when already verified) | `401 UNAUTHENTICATED`, `429 RATE_LIMITED` + `Retry-After` |
| GET | `/workspaces/:workspaceId/notifications` | `withWorkspace('VIEWER')` | All 4 roles; non-member/cross-workspace → 404 | Query `notificationListQuerySchema` (`cursor?`, `limit=20`, max 50) | `200` `{ data: NotificationDto[], page: { nextCursor, limit } }` ordered `createdAt DESC, id DESC` | `400 VALIDATION_FAILED`, `401`, `404 NOT_FOUND` |
| GET | `/workspaces/:workspaceId/notifications/unread-count` | `withWorkspace('VIEWER')` | All 4 roles | none | `200` `{ data: { unreadCount: number } }` | `401`, `404` |
| PATCH | `/workspaces/:workspaceId/notifications/:notificationId/read` | `withWorkspace('VIEWER')` | Own rows only; foreign/unknown/other-workspace → 404 | empty body | `204` (idempotent) | `401`, `403 CSRF_INVALID`, `404 NOT_FOUND` |
| POST | `/workspaces/:workspaceId/notifications/read-all` | `withWorkspace('VIEWER')` | Own rows in that workspace | empty body | `204` | `401`, `403 CSRF_INVALID`, `404` |
| GET | `/projects/:projectId/wip-limits` | `withProject('VIEWER')` | All 4 roles | none | `200` `{ data: { TODO, IN_PROGRESS, IN_REVIEW, DONE } }` (each `number \| null`) | `401`, `404` |
| PUT | `/projects/:projectId/wip-limits` | `withProject('ADMIN')` | Owner/Admin; Member/Viewer → 403 | JSON `wipLimitsSchema` | `200` `{ data: WipLimitsDto }` (full map) | `400 VALIDATION_FAILED` (`0`, negative, non-integer, empty body), `401`, `403 FORBIDDEN_ROLE`, `404`, `409 PROJECT_ARCHIVED` |
| POST | `/tasks/:taskId/attachments` | `withTask('MEMBER')` | Owner/Admin/Member; Viewer → 403; non-member/foreign task → 404 | `multipart/form-data`, single file field `file` | `201` `{ data: { attachment: AttachmentDto, attachmentCount: number } }` | `400 VALIDATION_FAILED`, `401`, `403 FORBIDDEN_ROLE`, `404 NOT_FOUND`, `409 ATTACHMENT_LIMIT_REACHED`, `409 PROJECT_ARCHIVED`, `413 ATTACHMENT_TOO_LARGE`, `415 ATTACHMENT_TYPE_NOT_ALLOWED` |
| GET | `/tasks/:taskId/attachments` | `withTask('VIEWER')` | All 4 roles | none | `200` `{ data: AttachmentDto[] }` newest first, soft-deleted excluded | `401`, `404` |
| GET | `/attachments/:attachmentId/download` | none — handler resolves the object (`assertWorkspaceRole`) | Authenticated + ≥ VIEWER in the attachment's workspace; non-member/unknown → 404 | none | `200` binary stream with `Content-Type`, `Content-Length`, `Content-Disposition`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` | `401`, `404 NOT_FOUND` (also for a soft-deleted attachment) |
| DELETE | `/attachments/:attachmentId` | none — handler resolves the object | Uploader or Owner/Admin; Viewer → 403; another Member → 403; non-member → 404 | empty body | `200` `{ data: { attachmentCount: number } }` | `401`, `403 FORBIDDEN_ROLE`, `404`, `409 PROJECT_ARCHIVED` |

### 4.2 Changed existing endpoints

| Method | Path | Change | Compatibility |
|---|---|---|---|
| GET | `/projects/:projectId/tasks` | `status` optional; `sort` + `dir` accepted; `page.total` present **only** when `status` is absent; cursor is `rank` for `status`+`board`, base64 keyset otherwise | Status-scoped, sort-less requests return the exact P0 body (A2) |
| GET | `/projects/:projectId/board` | Each column gains `wipLimit` | Additive field; `mergePolledBoard` preserves it |
| GET | `/tasks/:taskId/comments`, `POST`, `PATCH`, `DELETE` | `CommentDto` gains `mentions` | Additive field |
| POST | `/auth/signup` | `user.emailVerifiedAt` is now present (null); a verification email is sent after commit | Additive field; still 201 + cookies |
| GET | `/auth/me`, `POST /auth/signin`, `PATCH /auth/me` | `UserDto.emailVerifiedAt` | Additive field |
| POST | `/tasks/:taskId/move`, `PATCH /tasks/:taskId`, `POST /projects/:projectId/tasks` | Unchanged payloads; may now create a notification inside their transaction | No error codes added; WIP limits never reject |

### 4.3 Rate limits (extending the table in `plugins/rateLimit.ts`)

| Key | Window | Limit | Routes |
|---|---|---|---|
| `auth:ip:<ip>` (existing) | 60 s | `RATE_LIMIT_AUTH_PER_MIN` (10) | all auth routes |
| `reset:acct:<sha256(email)>` | 3600 s | 3 | `POST /auth/password/forgot` — incremented for **unknown** emails too |
| `reset:ip:<ip>` | 900 s | `RATE_LIMIT_RESET_IP_PER_15MIN` (10) | `POST /auth/password/forgot` and `POST /auth/password/reset` |
| `verify:user:<userId>` | 3600 s | 3 | `POST /auth/email/resend` |

`reset:ip:<ip>` is the only new **env-overridable** limit (`RATE_LIMIT_RESET_IP_PER_15MIN`), because the whole Playwright suite runs against one API process from `127.0.0.1`; `e2e/playwright.config.ts` sets it to `100` next to the existing `RATE_LIMIT_AUTH_PER_MIN: '100'`. The account/user limits stay at their PRD values everywhere — E2E always uses unique emails and unique seeded users.

---

## 5. Backend Design

### 5.1 FR-22 / FR-23 — `emailTokenService` + `EmailService`

**`apps/api/src/services/emailTokenService.ts` (new)**

```ts
export interface IssuedEmailToken { rawToken: string; tokenId: string; expiresAt: Date }

/** Supersedes any unused token of the same purpose, then inserts the new one. Inside a tx. */
export async function issueToken(
  tx: Tx,
  params: { userId: string; purpose: EmailTokenPurpose; ttlMs: number },
): Promise<IssuedEmailToken>;

export type ConsumeResult =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' };

/** Atomic single-use consume. Inside a tx. */
export async function consumeToken(
  tx: Tx,
  params: { tokenHash: string; purpose: EmailTokenPurpose; now?: Date },
): Promise<ConsumeResult>;
```

- `issueToken`: `updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } })` → `rawToken = randomToken(32)` → `create({ data: { userId, purpose, tokenHash: sha256Hex(rawToken), expiresAt: new Date(now + ttlMs) } })`.
- `consumeToken`: `findUnique({ where: { tokenHash } })`; `!row || row.purpose !== purpose` → `NOT_FOUND`; `row.usedAt` → `USED`; `row.expiresAt <= now` → `EXPIRED`; then `updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } })` and `count === 0` → `USED` (a concurrent double-submit loses). The three reasons collapse to **one** error code at the call site — no enumeration.

**`apps/api/src/services/email.ts` (modified)** — the seam keeps its never-throw contract:

```ts
export interface EmailService {
  sendInvite(message: EmailMessage): Promise<EmailResult>;
  sendPasswordReset(message: EmailMessage): Promise<EmailResult>;      // NEW
  sendEmailVerification(message: EmailMessage): Promise<EmailResult>;   // NEW
}

export function buildPasswordResetEmail(input: { to: string; resetUrl: string; ttlMinutes: number }): EmailMessage;
export function buildEmailVerificationEmail(input: { to: string; verifyUrl: string; ttlHours: number }): EmailMessage;
```

- Reset subject `"Reset your Team Task Board password"`, plain text, contains the link, states single-use + 30 minutes, and "if you did not ask for this, ignore this email".
- Verification subject `"Verify your email address"`, plain text, link, single-use + 24 hours.
- `ConsoleEmailSender` prints both (`[email:console] to=… subject="…"`), returns `{ sent: true }`. `SmtpEmailSender` returns `{ sent: false, reason: 'smtp transport is not configured in P0' }` — **must not** change any 201/202. `NoopEmailSender` returns `{ sent: false }`.

**`apps/api/src/services/authService.ts` (modified)**

```ts
export function resetAccountKey(email: string): string;      // `reset:acct:${sha256Hex(email.toLowerCase())}`

export async function requestPasswordReset(
  prisma: PrismaClient,
  params: { email: string },
): Promise<{ rawToken: string | null }>;      // null for an unknown address — NEVER surfaced to the client

export async function resetPassword(
  prisma: PrismaClient,
  params: { token: string; password: string },
): Promise<void>;

export async function verifyEmail(
  prisma: PrismaClient,
  params: { token: string },
): Promise<UserDto>;

export async function resendVerificationEmail(
  prisma: PrismaClient,
  params: { userId: string },
): Promise<{ sent: boolean }>;
```

- `requestPasswordReset`: `const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, select: { id, email } })`; `if (!user) return { rawToken: null }`. Otherwise `withTransaction` → `issueToken(tx, { userId, purpose: 'PASSWORD_RESET', ttlMs: PASSWORD_RESET_TTL_MIN * 60_000 })`. **The email is sent by the route after the service returns**, so a transport failure can never roll back the token and can never change the response.
- `resetPassword`: `withTransaction`:
  1. `const consumed = await consumeToken(tx, { tokenHash: sha256Hex(token), purpose: 'PASSWORD_RESET' })`; `if (!consumed.ok) throw new AppError('RESET_TOKEN_INVALID', 400)`.
  2. `const passwordHash = await hashPassword(password)` — **hash inside the tx but after the token check**, so a policy failure (rejected at the boundary by `resetPasswordSchema`, i.e. *before* the service) never consumes the token. The service itself never validates the password, so `VALIDATION_FAILED` is always thrown by `parseWith` and the token is untouched.
  3. `await tx.user.update({ where: { id: consumed.userId }, data: { passwordHash } })`.
  4. `await tx.session.updateMany({ where: { userId: consumed.userId, revokedAt: null }, data: { revokedAt: new Date() } })`.
  No `record()` call, no cookie.
- `verifyEmail`: `withTransaction` → `consumeToken(…, purpose: 'EMAIL_VERIFICATION')` → `!ok` ⇒ `throw new AppError('VERIFICATION_TOKEN_INVALID', 400)`; `const user = await tx.user.findUniqueOrThrow({ where: { id: consumed.userId } })`; `const updated = user.emailVerifiedAt === null ? await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } }) : user`; return `toUserDto(updated)`. The token is consumed even when the account is already verified (no replay).
- `resendVerificationEmail`: read the user; `emailVerifiedAt !== null` ⇒ `{ sent: false }` (route still answers 202). Otherwise `withTransaction` → `issueToken(tx, { userId, purpose: 'EMAIL_VERIFICATION', ttlMs: EMAIL_VERIFICATION_TTL_H * 3_600_000 })`; the route sends the mail.
- `toUserDto` gains `emailVerifiedAt: user.emailVerifiedAt ? toIsoUtc(user.emailVerifiedAt) : null`.
- `signUp` keeps its transaction and adds, **inside** it, `const issued = await issueToken(tx, { userId: user.id, purpose: 'EMAIL_VERIFICATION', ttlMs: EMAIL_VERIFICATION_TTL_H * 3_600_000 })` and returns `verificationToken: issued.rawToken`. The route sends the email after the transaction, in a `try/catch` that swallows everything.

**`apps/api/src/routes/auth.routes.ts`** — four new handlers:

- `POST /auth/password/forgot` — `preHandler: [ipLimit, resetIpLimit, resetAccountLimit]`. `const input = parseWith(forgotPasswordSchema, req.body)`; `const { rawToken } = await authService.requestPasswordReset(app.prisma, { email: input.email })`; if `rawToken` → `try { await emailService.sendPasswordReset(buildPasswordResetEmail({ to: input.email, resetUrl, ttlMinutes })) } catch { /* ignore */ }`; `reply.status(202).send({ data: { ok: true, ...(devResetUrl ? { devResetUrl } : {}) } })`.
  `resetAccountLimit` key: `(req) => authService.resetAccountKey(typeof (req.body as {email?: unknown})?.email === 'string' ? (req.body as {email: string}).email : '')`.
- `POST /auth/password/reset` — `preHandler: [ipLimit, resetIpLimit]`; `parseWith(resetPasswordSchema, req.body)`; `await authService.resetPassword(...)`; `return { data: { ok: true } }` (**no** `setAuthCookies`).
- `POST /auth/email/verify` — no limiter beyond `ipLimit`; `parseWith(verifyEmailSchema, req.body)`; `return { data: { verified: true, user } }`.
- `POST /auth/email/resend` — `preHandler: [resendLimit]` (key `verify:user:${requireAuth(req).userId}`); `reply.status(202).send({ data: { ok: true } })`.

**`middleware/authenticate.ts`** — `PUBLIC_ROUTES` gains:
```ts
{ method: 'POST', pattern: /^\/api\/v1\/auth\/password\/forgot$/ },
{ method: 'POST', pattern: /^\/api\/v1\/auth\/password\/reset$/ },
{ method: 'POST', pattern: /^\/api\/v1\/auth\/email\/verify$/ },
```
`POST /auth/email/resend` is **not** public. CSRF is automatically skipped on the three public routes because `req.auth` is null.

**Generic-response rule (AC2):** the 202 body never branches on account existence. `devResetUrl` is added *only* when `app.ttbConfig.exposeEmailLinks` is true **and** a token was actually issued (an unknown email has no link, so a `devResetUrl` would itself be an existence oracle — it is therefore absent for unknown emails even in dev; the response still cannot be distinguished in production where the field never exists). The integration test asserts the four cases (unknown / known+sent / known+transport-failed / known+throttled) produce the same `{ data: { ok: true } }` shape with the flag off.

### 5.2 FR-24 — `notificationService`

**`apps/api/src/services/notificationService.ts` (new)**

```ts
export interface NotificationEvent {
  workspaceId: string;
  recipientUserId: string;
  actorUserId: string;
  type: Exclude<NotificationType, 'DUE_SOON'>;
  taskId?: string | null;
  commentId?: string | null;
  projectId?: string | null;
}

/** Fan-out writer. Called INSIDE the mutation transaction. Self-suppression is enforced here. */
export async function notify(tx: Tx, event: NotificationEvent): Promise<void>;

export async function list(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; timezone: string; cursor?: string; limit?: number },
): Promise<{ items: NotificationDto[]; nextCursor: string | null; limit: number }>;

export async function unreadCount(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; timezone: string },
): Promise<number>;

export async function markRead(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; notificationId: string },
): Promise<void>;

export async function markAllRead(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string },
): Promise<number>;
```

- `notify`: `if (event.recipientUserId === event.actorUserId) return;` then `tx.notification.create({ data: { …event, actorId: event.actorUserId, userId: event.recipientUserId } })`. **No dedupe key** for these three types (AC4: each has exactly one write path inside a transaction).
- **Lazy due-soon** (`ensureDueSoon(prisma, { workspaceId, userId, timezone })`, private, called at the top of both `list` and `unreadCount`):
  1. `const today = todayInTimezone(timezone)`, `const tomorrow = addDaysToDateOnly(today, DUE_SOON_LOOKAHEAD_DAYS)` (both from `@ttb/shared`).
  2. `const tasks = await prisma.task.findMany({ where: { workspaceId, assigneeId: userId, deletedAt: null, status: { not: 'DONE' }, dueDate: { in: [new Date(`${today}T00:00:00.000Z`), new Date(`${tomorrow}T00:00:00.000Z`)] } }, select: { id: true, dueDate: true, projectId: true }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], take: DUE_SOON_MAX_PER_CALL })`.
  3. `rows = tasks.map(t => ({ workspaceId, userId, actorId: null, type: 'DUE_SOON', taskId: t.id, projectId: t.projectId, commentId: null, dedupeKey: \`due_soon:${t.id}:${toDateOnly(t.dueDate)}\` }))`.
  4. `if (rows.length > 0) await prisma.notification.createMany({ data: rows, skipDuplicates: true })` — one statement; `ON CONFLICT DO NOTHING` covers the partial unique index.
  A task whose due date moves gets a **new** key ⇒ a fresh notification on the next read. A task completed or deleted before the next read never gets one. No cron.
- `list`: `where = { workspaceId, userId, OR: [{ taskId: null }, { task: { deletedAt: null } }] }`, `orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]`, `take: limit + 1`, `cursor: { id }, skip: 1`, `include: { actor: { select: { id, displayName, avatarColor } }, task: { select: { id, key, title, deletedAt, projectId, project: { select: { name: true } } } } }`. DTO mapping: `taskId` non-null **only** when `task && task.deletedAt === null`; `taskKey`/`taskTitle`/`projectName` from the same join (null when the task row is gone); `projectId: row.projectId`; `actor` null-safe. Two queries total (the `ensureDueSoon` read is skipped entirely when there is nothing to consider — it is one query in the worst case).
- `unreadCount`: same `where` + `readAt: null` → `prisma.notification.count`.
- `markRead`: `findFirst({ where: { id: notificationId, workspaceId, userId }, select: { id: true, readAt: true } })`; missing → `NotFoundError`; `readAt` set → return (idempotent 204); else `update({ data: { readAt: new Date() } })`.
- `markAllRead`: `updateMany({ where: { workspaceId, userId, readAt: null }, data: { readAt: new Date() } })` → returns the count (route answers 204).

**Fan-out points** (all inside the existing transactions — a rolled-back mutation leaves no notification):

| Point | Condition | Type |
|---|---|---|
| `taskService.create` | `input.assigneeId` present | `ASSIGNED` |
| `taskService.update` | `input.assigneeId !== undefined && input.assigneeId !== current.assigneeId && input.assigneeId !== null` | `ASSIGNED` (new assignee only; unassigning creates nothing) |
| `commentService.create` | task has an `assigneeId`, actor ≠ assignee, **and the assignee is not in the comment's mention set** | `COMMENT_ON_MY_TASK` |
| `commentService.create` / `update` | every resolved mention except the author (create), or newly added mentions (update) | `MENTIONED` |
| read of `list`/`unread-count` | assigned, not DONE, due today or tomorrow in the caller's timezone | `DUE_SOON` |
| `taskService.move` | never | — |

`apps/api/src/routes/notifications.routes.ts` (new) registers the four routes from §4.1 and is registered in `routes/index.ts` next to `activityRoutes`.

**Retention:** `jobs/purgeSoftDeleted.ts` gains
```ts
const ninetyDaysAgo = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000);
const notifications = await prisma.notification.deleteMany({ where: { createdAt: { lt: ninetyDaysAgo } } });
```
`PurgeResult` gains `notifications: number` and `attachmentBlobs: number`; the CLI log line prints both. Counts only — never file names or contents.

### 5.3 FR-25 — mention parsing and storage

**Algorithm** (`resolveMentions` in `@ttb/shared`, exact steps):

1. `limit = options?.limit ?? MENTIONS_PER_COMMENT` (10).
2. Candidates: drop `excludeUserId` (the actor — so a self-mention produces no row, AC8, and a self-name can never shadow another member), drop names that are empty after `trim()`. `name = displayName.trim()`.
3. Sort by `name.length` **descending**, then `foldMentionText(name)` ascending, then `userId` ascending — a total, deterministic order, longest first.
4. `fold(s) = s.normalize('NFC').toLowerCase()`; `WORD_CHAR = /[\p{L}\p{N}_]/u`.
5. Scan `i` from `0`:
   - `body[i] !== '@'` → `i += 1`, continue.
   - **start boundary**: `i === 0 || !WORD_CHAR.test(body[i - 1])`; otherwise `i += 1`, continue. (An email address `a@b.com` never starts a mention because `a` is a word char.)
   - for each candidate in sorted order: `end = i + 1 + name.length`; skip if `end > body.length`; skip if `fold(body.slice(i + 1, end)) !== folded`; skip if `end < body.length && WORD_CHAR.test(body[end])`. First candidate that passes wins.
   - on a match: if `userId` not already seen, push `{ userId, displayName: name, start: i, end }`; stop when `matches.length === limit`. Then **`i = end`** (so `@Linh Nguyen` can never also match `@Linh`).
   - no match → `i += 1`.
6. Results are already ordered by first appearance.

Edge cases, all covered by shared unit tests: names with spaces/punctuation (`Marco "M" Silva`, `Linh Nguyễn`); a trailing comma or period after the name is not part of the match (`@Linh,` matches); prefix collisions (`Linh` vs `Linh Nguyen` — longest first, and the cursor advance prevents the double match); case-insensitivity; non-members never resolve (the candidate list *is* the workspace membership); `@` at end of string; `@@Linh`; a name containing regex metacharacters (irrelevant — no regex is built); mentions past the 10th stay as text with no error; duplicate mentions of the same user collapse to one row.

**`commentService.ts` changes**

- `toCommentDto(comment: { …; mentions?: Array<{ mentionedUserId: string; user: { id; displayName; avatarColor } }> })` → `mentions: deleted ? [] : (comment.mentions ?? []).map(m => toUserSummary(m.user))`. One choke point, so a soft-deleted comment always returns `mentions: []` (AC4).
- `list`: `include` gains `mentions: { include: { user: { select: { id: true, displayName: true, avatarColor: true } } }, orderBy: { position: 'asc' } }`.
- `create` (inside the existing `withTransaction`, after the `comment.create` and before `record()`):
  1. `const members = await tx.membership.findMany({ where: { workspaceId: task.workspaceId }, select: { userId: true, user: { select: { displayName: true } } } })`.
  2. `const matches = resolveMentions(body, members.map(m => ({ userId: m.userId, displayName: m.user.displayName })), { limit: MENTIONS_PER_COMMENT, excludeUserId: actorId })`.
  3. `if (matches.length > 0) await tx.commentMention.createMany({ data: matches.map((m, index) => ({ commentId: comment.id, mentionedUserId: m.userId, position: index })), skipDuplicates: true })`.
  4. For each match: `notify(tx, { type: 'MENTIONED', recipientUserId: m.userId, actorUserId: actorId, workspaceId: task.workspaceId, taskId: task.id, commentId: comment.id, projectId: task.projectId })`.
  5. `const mentionedIds = new Set(matches.map(m => m.userId))`; `if (task.assigneeId && !mentionedIds.has(task.assigneeId)) notify(tx, { type: 'COMMENT_ON_MY_TASK', recipientUserId: task.assigneeId, actorUserId: actorId, … })` — this is the AC7 precedence rule; `notify` itself suppresses the self case.
  6. Return `{ comment: toCommentDto({ ...comment, mentions: matches.map(...) }), commentCount }` — re-using the in-memory matches avoids a re-read.
- `update` (inside the existing tx, after the conditional `updateMany`):
  1. `const existing = await tx.commentMention.findMany({ where: { commentId: existing.id }, select: { mentionedUserId: true } })`.
  2. Recompute `matches` from the new `body` with the same resolver.
  3. `const added = matches.filter(m => !existingIds.has(m.userId))` → notify only those (D11). Removed mentions do not retract anything.
  4. If the set changed at all: `tx.commentMention.deleteMany({ where: { commentId: existing.id } })` then `createMany` with fresh `position` values (positions must be recomputed because first-appearance order changes). If the set is unchanged, write nothing (AC9).
  5. Re-read with `include: { author, mentions }` and return `{ comment: toCommentDto(fresh) }`.
- `remove`: unchanged except the DTO returns `mentions: []`; the rows stay (the FK is on the comment row, which is soft-deleted, not removed) and no notification is retracted.

### 5.4 FR-27 — attachments

**`apps/api/src/services/storage.ts` (new)**

```ts
export interface StoredObject { sizeBytes: number; sha256: string }

export interface StorageService {
  put(key: string, data: Buffer | NodeJS.ReadableStream): Promise<StoredObject>;
  createReadStream(key: string): NodeJS.ReadableStream;
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /** All keys under the root, `/`-separated and relative — used by the purge sweep. */
  listKeys(prefix?: string): Promise<string[]>;
  ensureRoot(): Promise<void>;
}

export class LocalDiskStorage implements StorageService {
  constructor(rootDir: string);
  /** Throws when the resolved absolute path escapes the root. */
  private resolve(key: string): string;
}

export function createStorage(rootDir: string): StorageService;   // LocalDiskStorage
export const storage: StorageService;                             // created from env.UPLOADS_DIR
```

- `resolve(key)`: reject any key that is empty, absolute, or contains `..` or `\`; `const full = path.resolve(this.root, key)`; `if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error('storage key escapes root')`. Every read/write/delete goes through it, so path traversal is impossible **by construction** — and the key itself is generated (`attachments/<workspaceId>/<uuid>`), never derived from user input.
- `put`: `mkdir(dirname, { recursive: true })`; for a `Buffer`, `writeFile` and hash it; for a stream, `pipeline(stream, hashTransform, createWriteStream)`. Returns the authoritative byte count + sha256.
- `createReadStream`: `fs.createReadStream(resolve(key))` (the caller must have checked `exists`).
- `remove`: `unlink` ignoring `ENOENT`.
- `listKeys`: recursive `readdir(..., { withFileTypes: true })`, relative keys with `/`.
- `ensureRoot()` is called once from `main.ts` after env validation (the directory is created on boot if missing).

**`apps/api/src/lib/attachments.ts` (new)** — pure, unit-testable, **no dependency**:

```ts
export type AttachmentFamily = 'png' | 'jpeg' | 'gif' | 'webp' | 'pdf' | 'zip' | 'ooxml' | 'text';

export interface AttachmentTypeRule {
  family: AttachmentFamily;
  extensions: readonly string[];   // lowercase, no dot
  mimeTypes: readonly string[];
  inline: boolean;                 // true ⇒ Content-Disposition: inline
}

export const ATTACHMENT_TYPES: readonly AttachmentTypeRule[];
export function sniffFamily(head: Buffer): AttachmentFamily | null;
export function validateAttachment(input: { fileName: string; declaredMime: string; head: Buffer }):
  | { ok: true; mimeType: string; family: AttachmentFamily; inline: boolean }
  | { ok: false };
export function sanitizeFileName(name: string): string;   // strips control chars + / \ , 255 max, '' → 'attachment'
export function contentDisposition(fileName: string, inline: boolean): string;
```

- Rules: `png`, `jpg`/`jpeg`, `gif`, `webp` (inline); `pdf`; `zip`; `docx`, `xlsx`, `pptx`; `txt`, `csv`, `md`. Nothing else.
- `sniffFamily` signatures: png `89 50 4E 47 0D 0A 1A 0A`; jpeg `FF D8 FF`; gif `GIF8`; webp `RIFF….WEBP`; pdf `%PDF-`; zip/ooxml `50 4B 03 04`; text = **no `0x00` byte in the first 4 KB**. `docx/xlsx/pptx` sniff as the zip family — the extension + MIME pair disambiguates the container (documented).
- `validateAttachment`: the extension must be in a rule's `extensions`, the declared MIME must be in **that same rule's** `mimeTypes`, and the sniffed family must be that rule's `family` (text rules accept the `text` family). Any mismatch → `{ ok: false }` → `415 ATTACHMENT_TYPE_NOT_ALLOWED`. So `report.pdf` containing HTML is rejected by the magic bytes; `x.svg`, `x.html`, `x.js` and `x.exe` are rejected by the extension allow-list.
- `contentDisposition`: `inline` → `inline; filename*=UTF-8''<encodeURIComponent(name)>`; otherwise `attachment; filename*=UTF-8''<…>` (RFC 5987, percent-encoded — NFR-07).

**`apps/api/src/services/attachmentService.ts` (new)**

```ts
export async function upload(
  prisma: PrismaClient,
  params: { task: Task; project: Project; actorId: string; fileName: string; mimeType: string; data: Buffer },
): Promise<AttachmentUploadResponse>;

export async function list(prisma: PrismaClient, taskId: string): Promise<AttachmentDto[]>;

export async function openForDownload(
  prisma: PrismaClient,
  params: { attachmentId: string; userId: string },
): Promise<{ stream: NodeJS.ReadableStream; fileName: string; mimeType: string; sizeBytes: number; inline: boolean }>;

export async function remove(
  prisma: PrismaClient,
  params: { attachmentId: string; actorId: string },
): Promise<AttachmentDeleteResponse>;
```

`upload` ordering (and why):

1. `assertNotArchived(project)` → `409 PROJECT_ARCHIVED`.
2. `const clean = sanitizeFileName(fileName)`; `const check = validateAttachment({ fileName: clean, declaredMime: mimeType, head: data.subarray(0, 4096) })` → `!check.ok` ⇒ `throw new AppError('ATTACHMENT_TYPE_NOT_ALLOWED', 415)`.
3. `const storageKey = \`attachments/${task.workspaceId}/${randomUUID()}\`` — generated, never user-derived.
4. `const stored = await storage.put(storageKey, data)` — **blob first**.
5. `try { return await withTransaction(prisma, async (tx) => { … }) } catch (error) { await storage.remove(storageKey).catch(() => undefined); throw error; }`
   Inside the transaction: `await tx.$queryRaw\`SELECT id FROM tasks WHERE id = ${task.id}::uuid FOR UPDATE\`` (serialises the count check so concurrent 10th/11th uploads cannot both pass), `const count = await tx.taskAttachment.count({ where: { taskId: task.id, deletedAt: null } })`, `if (count >= ATTACHMENTS_PER_TASK) throw new ConflictError('ATTACHMENT_LIMIT_REACHED')`, `const row = await tx.taskAttachment.create({ data: { taskId, workspaceId: task.workspaceId, uploadedById: actorId, fileName: clean, mimeType: check.mimeType, sizeBytes: stored.sizeBytes, storageKey }, include: { uploadedBy: { select: { id, displayName, avatarColor } } } })`, `await record(tx, { verb: 'attachment.added', entityType: 'attachment', entityId: row.id, taskId: task.id, projectId: task.projectId, workspaceId: task.workspaceId, actorId, changes: { fileName: { from: null, to: clean }, sizeBytes: { from: null, to: stored.sizeBytes } } })`, return `{ attachment: toAttachmentDto(row), attachmentCount: count + 1 }`.
   Writing the blob **before** the row (instead of after) makes the failure modes strictly simpler: a blob failure means no row ever existed, and a row failure unlinks the blob in the `catch` — no dangling row can point at a missing blob.
6. `sizeBytes` comes from `stored.sizeBytes` (authoritative), never from the multipart metadata.

`openForDownload`: `findUnique({ where: { id: attachmentId }, include: { task: { select: { deletedAt: true, project: { select: { workspaceId: true } } } } } })`; missing, `deletedAt !== null`, or `task.deletedAt !== null` → `NotFoundError`. Then `await assertWorkspaceRole(prisma, workspaceId, userId, 'VIEWER')` (non-member → 404). `inline` is recomputed from the stored MIME via `ATTACHMENT_TYPES`.

`remove`: load the attachment with `task.project` (for the archived check); `await assertWorkspaceRole(prisma, workspaceId, actorId, 'VIEWER')` → returns the role; `role === 'VIEWER'` ⇒ `ForbiddenError`; `row.uploadedById !== actorId && role !== 'OWNER' && role !== 'ADMIN'` ⇒ `ForbiddenError`; `assertNotArchived(project)`; then `withTransaction`: conditional `updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } })` (`count === 0` ⇒ `NotFoundError`), `record(tx, { verb: 'attachment.removed', entityType: 'attachment', entityId: id, taskId, projectId, workspaceId, actorId, changes: { fileName: { from: row.fileName, to: null }, sizeBytes: { from: row.sizeBytes, to: null } } })`, `const remaining = await tx.taskAttachment.count({ where: { taskId: row.taskId, deletedAt: null } })`. **After** commit: `await storage.remove(row.storageKey).catch(() => undefined)`. Return `{ attachmentCount: remaining }`.

**Routes** — `apps/api/src/routes/attachments.routes.ts`:

- `POST /tasks/:taskId/attachments` with `{ preHandler: [withTask('MEMBER')], bodyLimit: ATTACHMENT_MAX_BYTES + 64 * 1024 }`. Handler:
  ```ts
  const file = await req.file();          // @fastify/multipart, limits from server.ts
  if (!file) throw new AppError('VALIDATION_FAILED', 400, 'A file is required');
  const data = await file.toBuffer();     // bounded by limits.fileSize
  ```
  wrapped in `try/catch`: `err.code === 'FST_REQ_FILE_TOO_LARGE' || err.statusCode === 413` ⇒ `throw new AppError('ATTACHMENT_TOO_LARGE', 413)` (D22). `reply.status(201).send({ data: result })`. `toBuffer()` keeps ≤ 10 MB in memory, which is bounded by the multipart limit — the DB and the JSON API never see file bytes (AC6).
- `GET /tasks/:taskId/attachments` with `withTask('VIEWER')` → `{ data: await attachmentService.list(app.prisma, task.id) }`.
- `GET /attachments/:attachmentId/download` — authenticated (no guard: the object owns the workspace). `const auth = requireAuth(req)`; `const file = await attachmentService.openForDownload(...)`; headers per §4.1; `reply.header('content-type', file.mimeType).header('content-length', String(file.sizeBytes)).header('content-disposition', contentDisposition(file.fileName, file.inline)).header('x-content-type-options', 'nosniff').header('cache-control', 'private, no-store'); return reply.send(file.stream);`
- `DELETE /attachments/:attachmentId` → `{ data: await attachmentService.remove(...) }`.
- Registered in `routes/index.ts` after `commentsRoutes`.

**Purge sweep** (`jobs/purgeSoftDeleted.ts`, after the existing `deleteMany` block):
```ts
const liveKeys = new Set((await prisma.taskAttachment.findMany({ select: { storageKey: true } })).map(r => r.storageKey));
const allKeys = await storage.listKeys('attachments');
let attachmentBlobs = 0;
for (const key of allKeys) {
  if (liveKeys.has(key)) continue;
  try { await storage.remove(key); attachmentBlobs += 1; } catch { /* best effort */ }
}
```
Because it runs **after** the task deletes, the cascade has already removed the rows for every orphaned blob — covering task, project and workspace deletes in one pass.

**Activity verbs** (FR-27 AC11): `activitySentence.ts` gains two `case`s; `en.json` gains
`component.activity.verbs.attachment.added` = `"{{actor}} attached {{fileName}} to {{task}}"` and
`component.activity.verbs.attachment.removed` = `"{{actor}} removed {{fileName}} from {{task}}"`, plus `component.activity.attachment.unnamed` = `"a file"` for the case where `changes.fileName` is unusable. `fileName` is interpolated only when it is a non-empty string ≤ 255 chars and contains no UUID substring; `sizeBytes` is **never** interpolated (keeps the sentence short and the tests exact).

### 5.5 FR-28 — WIP limits backend

**`apps/api/src/services/wipLimitService.ts` (new)**

```ts
export async function getLimits(prisma: PrismaClient, projectId: string): Promise<WipLimitsDto>;
export async function setLimits(
  prisma: PrismaClient,
  params: { project: Project; input: WipLimitsInput },
): Promise<WipLimitsDto>;
```

`getLimits` → `findMany({ where: { projectId }, select: { status: true, limit: true } })` folded into `{ TODO: null, IN_PROGRESS: null, IN_REVIEW: null, DONE: null }` with the stored values overlaid. `setLimits` → `assertNotArchived(project)` then, in one transaction, for each provided key: `null` ⇒ `deleteMany({ where: { projectId, status } })`; number ⇒ `upsert({ where: { projectId_status: { projectId, status } }, create: { projectId, status, limit }, update: { limit } })`; then return `getLimits`.

**Board query** (`services/boardService.getBoard`): one extra statement before the column loop —
```ts
const wipRows = await prisma.projectWipLimit.findMany({ where: { projectId }, select: { status: true, limit: true } });
const wipByStatus = new Map(wipRows.map((row) => [row.status, row.limit]));
```
and each pushed column gains `wipLimit: wipByStatus.get(status) ?? null`. Nothing else in `getBoard` changes; `count` is already the filtered, non-deleted whole-column total, which is exactly what the chip needs (AC6). No WIP error code exists anywhere: `create`, `update`, `move` and the drag path are untouched.

**Routes** — `apps/api/src/routes/wipLimits.routes.ts` (new): `GET` with `withProject('VIEWER')`, `PUT` with `withProject('ADMIN')` + `parseWith(wipLimitsSchema, req.body)`.

### 5.6 FR-31 — task list query

**`services/boardService.listTasksPage`** (new; `listColumnPage` is left byte-identical for the P0 path):

```ts
export interface TaskListParams {
  projectId: string;
  filters: BoardFilters;
  timezone: string;
  sort?: TaskSort;        // default 'board'
  dir?: SortDir;          // default 'asc'
  cursor?: string;
  limit?: number;
}
export interface TaskListResult { tasks: TaskDto[]; nextCursor: string | null; limit: number; total: number }

export async function listTasksPage(prisma: PrismaClient, params: TaskListParams): Promise<TaskListResult>;
```

`where = buildTaskWhere(projectId, filters, timezone)` (reused unchanged — filters apply identically).

| `sort` | `orderBy` | Keyset predicate (cursor `{ v, k, i }` where applicable) |
|---|---|---|
| `board` (default) | `[{ status: 'asc' }, { rank: 'asc' }, { id: 'asc' }]` | `OR: [{ status: { in: statusesAfter(s) } }, { status: s, rank: { gt: r } }, { status: s, rank: r, id: { gt: i } }]` |
| `due` | `[{ dueDate: { sort: dir, nulls: 'last' } }, { keyNumber: 'asc' }, { id: 'asc' }]` | asc: `OR: [{ dueDate: { gt: v } }, { dueDate: v, keyNumber: { gt: k } }, { dueDate: v, keyNumber: k, id: { gt: i } }, …(v !== null ? [{ dueDate: null }] : [])]`; desc uses `lt` |
| `priority` | `[{ priority: dir }, { keyNumber: 'asc' }, { id: 'asc' }]` | `OR: [{ priority: { in: prioritiesAfter(v, dir) } }, { priority: v, keyNumber: { gt: k } }, { priority: v, keyNumber: k, id: { gt: i } }]` |
| `title` | `[{ title: { sort: dir, mode: 'insensitive' } }, { id: 'asc' }]` | `OR: [{ title: { gt: v, mode: 'insensitive' } }, { title: v, id: { gt: i } }]` (desc uses `lt`) |
| `key` | `[{ keyNumber: dir }, { id: 'asc' }]` | `OR: [{ keyNumber: { gt: v } }, { keyNumber: v, id: { gt: i } }]` |

- `statusesAfter(s)` = the slice of `TASK_STATUSES` after `s`; `prioritiesAfter(v, dir)` = the slice of `TASK_PRIORITIES` strictly after `v` in `dir` (D21 — no `gt` on enums).
- `key` sorts by `keyNumber` (numeric), so `GEN-2` precedes `GEN-10`.
- Cursor: `base64url(JSON.stringify({ s: sort, d: dir, … }))`. **If the decoded `s`/`d` do not match the request, throw `ValidationError`** (400 `VALIDATION_FAILED`) — a cursor taken under `sort=due` cannot be replayed under `sort=priority`. Any malformed cursor also yields 400.
- `total = await prisma.task.count({ where })` — one extra statement, computed only in `listTasksPage`.
- `take: limit + 1`; `nextCursor` from the last returned row's sort values.

**Route** (`routes/board.routes.ts`) branches:
```ts
const legacy = Boolean(query.status) && (!query.sort || query.sort === 'board');
const page = legacy
  ? await boardService.listColumnPage(app.prisma, { … , status: query.status as TaskStatus })
  : await boardService.listTasksPage(app.prisma, { … , sort: query.sort, dir: query.dir });
return { data: page.tasks, page: legacy ? { nextCursor, limit } : { nextCursor, limit, total: page.total } };
```
The status-scoped, sort-less request therefore returns the **exact** P0 body (A2).

### 5.7 Env additions (`apps/api/src/env.ts`, `apps/api/.env.example`, `.gitignore`)

| Var | Schema | Default | Notes |
|---|---|---|---|
| `EXPOSE_EMAIL_LINKS` | `z.enum(['true','false']).optional()` | resolved: `NODE_ENV !== 'production'` | `parseEnv()` throws when `NODE_ENV === 'production'` and it resolves true; the resolved boolean is exported as `EXPOSE_EMAIL_LINKS` and passed to `buildServer` |
| `UPLOADS_DIR` | `z.string().min(1).default(resolve(__dirname, '..', 'var', 'uploads'))` | `apps/api/var/uploads` | `resolve(__dirname,'..','var','uploads')` lands on `apps/api/var/uploads` from **both** `src/` (tsx) and `dist/` (node) |
| `RATE_LIMIT_RESET_IP_PER_15MIN` | `z.coerce.number().int().min(1).default(10)` | 10 | raised to `100` in `e2e/playwright.config.ts` |

`.env.example` documents all three with comments. Root `.gitignore` gains `apps/api/var/`.

### 5.8 Server wiring (`apps/api/src/server.ts`)

- `BuildServerOptions` gains `exposeEmailLinks?: boolean`; `buildServer` resolves it (`options.exposeEmailLinks ?? EXPOSE_EMAIL_LINKS`) and `app.decorate('ttbConfig', { exposeEmailLinks })` (declared in `types/fastify.d.ts`).
- `await app.register(multipart, { limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, parts: 2 } })` right after `securityPlugin` (D12).
- `redact.paths` gains `'*.token'` (already present), `'*.devResetUrl'`, `'req.query.token'`, `'*.password'` (present).
- `plugins/security.ts` `requireJsonContentType` gains, before the content-type check:
  ```ts
  if (isMultipartRoute(req.method, req.url)) return;
  ```
  with
  ```ts
  const MULTIPART_ROUTES = [{ method: 'POST', pattern: /^\/api\/v1\/tasks\/[0-9a-fA-F-]{36}\/attachments$/ }];
  export function isMultipartRoute(method: string, url: string): boolean;   // strips ?query, same shape as isPublicRoute
  ```

---

## 6. Frontend Design

### 6.1 Routes & screens

| Route | Guard | Component |
|---|---|---|
| `/forgot-password` | `RequireAnonymous` | `screens/ForgotPasswordScreen.tsx` (S3 part 1) — one labeled `type="email" autoComplete="email"` field, "Send reset link" disabled while empty/pending, back-to-sign-in link; on 202 renders the `role="note"` "Development only — email transport is console" block with a copyable `devResetUrl` when present |
| `/reset-password?token=` | `RequireAnonymous` | `screens/ResetPasswordScreen.tsx` — missing token ⇒ invalid state + link to `/forgot-password`; otherwise password + confirm with the S2 strength hint, on success `navigate('/signin?reset=1')` |
| `/verify-email?token=` | **none** (public, may be opened on another device) | `screens/VerifyEmailScreen.tsx` — pending ⇒ success + CTA ("Go to your workspace" when signed in, "Sign in" otherwise); failure/missing token ⇒ invalid state pointing at the resend path |
| `/signin?reset=1` | existing | `SignInScreen` shows "Password updated. Sign in with your new password." and a "Forgot password?" link under the form |
| `/w/:slug/projects/:id/board?view=list` | existing | `BoardScreen` renders `components/tasklist/TaskListView.tsx` **inside the same frame** (title, read-only banner, the unchanged `FilterBar`) |
| `?group=assignee|priority` | existing | `BoardView` renders lanes |
| — (overlay) | — | S15 `components/notifications/NotificationPanel.tsx` as a 420 px right `Drawer` from the TopBar bell; **no new route** |
| — (dialog) | — | `components/shortcuts/ShortcutHelpDialog.tsx` |

`routes.tsx` gains exactly three entries, all **before** the `/w/:workspaceSlug` block.

### 6.2 Hooks, query keys, invalidation

| Hook | Key | Notes |
|---|---|---|
| `useNotifications(workspaceId)` | `['workspace', workspaceId, 'notifications']` | `useInfiniteQuery`, `initialPageParam: undefined`, `getNextPageParam: (last) => last.page.nextCursor ?? undefined` |
| `useUnreadCount(workspaceId)` | `['workspace', workspaceId, 'notifications', 'unread-count']` | `refetchInterval: NOTIFICATION_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false`, `enabled: Boolean(workspaceId) && !document.hidden && navigator.onLine !== false`, plus `visibilitychange`/`focus`/`online` listeners that refetch — mirrors `useBoard`'s listener pattern |
| `useMarkRead` / `useMarkAllRead` | mutation, `mutationKey: BOARD_MUTATION_KEY` | optimistic: decrement the unread count and flip the row's `readAt` in the infinite pages; `onError` restores both snapshots and toasts |
| `useProjectTasks(projectId, filters, sort, dir)` | `['project-tasks', projectId, boardFilterKey(filters), sort, dir]` | `useInfiniteQuery`; `refetchInterval: BOARD_POLL_INTERVAL_MS`, `refetchIntervalInBackground: false`, skip predicate = the **same** `shouldSkipBoardPoll`; `placeholderData: keepPreviousData` |
| `useAttachments(taskId)` | `['task', taskId, 'attachments']` | `useQuery`; `useUploadAttachment` / `useDeleteAttachment` mutate and patch the list + `attachmentCount` |
| `useWipLimits(projectId)` | — (no query) | `useMutation` for `PUT`; `onSuccess` invalidates `['board', projectId]` |
| `useResendVerification()` | — | `useMutation`; on 429 exposes `retryAfterSec` to the banner |

`useTaskMutations` additionally patches/invalidates the `['project-tasks', projectId]` prefix alongside `['board', projectId]` (keeps the synchronous patch-before-cancel ordering from the NFR-02 fix). `useUpdateProfile` already invalidates the `['task']` prefix, which covers `['task', id, 'attachments']`.

### 6.3 Components and props

```ts
// components/layout/VerifyEmailBanner.tsx
{ } // reads useAuth().user; renders nothing when emailVerifiedAt !== null, on /verify-email, or dismissed

// components/notifications/NotificationBell.tsx
{ onOpen: () => void; unreadCount: number }
// MUI Badge (invisible at 0, max 99) on an IconButton; aria-label = `Notifications — ${count} unread`
// (the visible count is inside the accessible name so axe label-content-name-mismatch passes)

// components/notifications/NotificationPanel.tsx
{ open: boolean; onClose: () => void }
// Drawer 420px, header "Notifications" + "Mark all as read", day-grouped rows (Today/Yesterday/date),
// skeleton rows while loading, "You're all caught up" when empty, inline retry on initial error,
// "Load more" that toasts on failure and keeps loaded rows

// components/notifications/NotificationRow.tsx
{ notification: NotificationDto; onOpen: (n: NotificationDto) => void; onMarkRead: (id: string) => void }

// components/board/BoardViewControls.tsx
{ view: 'board' | 'list'; group: BoardGroup | null; onViewChange; onGroupChange }

// components/board/Swimlane.tsx
{ laneKey: string; label: string; count: number; children: ReactNode }   // <section aria-labelledby>

// components/board/WipChip.tsx
{ count: number; limit: number | null; columnName: string; filtered: boolean }
// null limit ⇒ renders nothing

// components/board/BoardColumnMenu.tsx
{ columnName: string; wipLimit: number | null; canEdit: boolean; onSetLimit: () => void; onRemoveLimit: () => void }

// components/board/WipLimitDialog.tsx
{ open: boolean; columnName: string; current: number | null; pending: boolean; error?: string; onSave: (n: number) => void; onRemove: () => void; onClose: () => void }

// components/tasklist/TaskListView.tsx
{ projectId: string; filters: BoardFilters; sort: TaskSort; dir: SortDir; onSort: (column: SortableColumn) => void; onOpenTask: (id: string) => void; hasFilters: boolean; onClearFilters: () => void }

// components/task/MentionPicker.tsx
{ members: MemberDto[]; query: string; activeIndex: number; onPick: (member: MemberDto) => void; onActiveIndexChange: (i: number) => void; id: string }

// components/task/MentionText.tsx
{ body: string; mentions: UserSummary[] }        // uses splitMentionSegments

// components/task/AttachmentsSection.tsx
{ taskId: string; canUpload: boolean }           // renders the list, the file input, progress, errors

// components/task/AttachmentItem.tsx
{ attachment: AttachmentDto; canDelete: boolean; onDelete: (id: string) => void }

// components/shortcuts/ShortcutHelpDialog.tsx
{ open: boolean; onClose: () => void }
```

### 6.4 FR-28 — WIP chip states

Pure helper `apps/web/src/lib/wip.ts`:

```ts
export type WipState = 'none' | 'normal' | 'at' | 'over';
export function wipState(count: number, limit: number | null): WipState;
export function wipAccessibleLabel(state: WipState, columnName: string, count: number, limit: number, filtered: boolean): string;
```

- `limit === null` → `'none'` → no chip at all.
- `count < limit` → `'normal'`, neutral chip `count / limit`.
- `count === limit` → `'at'`, amber warning chip, accessible label `"In Progress: 5 of 5 (at WIP limit)"`.
- `count > limit` → `'over'`, red error chip + a 2 px accent on the column header, `"In Progress: 7 of 5 (over WIP limit)"`.
- `filtered` appends a "filtered" suffix to the accessible label **and** a visible `·` marker, so a filtered count is never misread as the project total (AC6).
- Never colour alone: text `count / limit` + an icon (`WarningAmber` / `ErrorOutline`) + the label.
- The chip is **not** a live region (a 15 s poll would chatter).
- The chip is derived from `column.count`, so an optimistic move updates it in the same cache patch (`applyMove` already adjusts `count`) — under 100 ms (AC8).

### 6.5 FR-29 — swimlanes

Pure helper `apps/web/src/lib/boardLanes.ts`:

```ts
export interface Lane { key: string; label: string; count: number; columns: BoardColumnDto[] }
export function laneKeyOfTask(task: TaskDto, group: BoardGroup): string;   // `${userId}` | 'unassigned' | TaskPriority
export function buildLanes(board: BoardDto, group: BoardGroup | null): Lane[] | null;   // null ⇒ no grouping
export function lanesAreEmpty(lanes: Lane[]): boolean;
```

- `null` group → `buildLanes` returns `null` and the board renders exactly as today (zero behavioural change for the default path).
- assignee lanes: sorted by `displayName` case-insensitive (`localeCompare` on the folded name), `Unassigned` **last**. priority lanes: fixed `URGENT, HIGH, MEDIUM, LOW, NONE`.
- Each lane's `columns` are the board's four `BoardColumnDto`s filtered to that lane's tasks; the lane's `count` is its own task total; **each column keeps the server's `count`, `nextCursor` and `wipLimit`** (D19).
- Only lanes with ≥ 1 task are returned. When the whole board is empty **and** filters are active, the existing "No tasks match" empty state replaces the lanes entirely (the `totalCount === 0 && hasFilters` branch in `BoardView` is unchanged and evaluated first).
- `BoardView` builds the model with `useMemo(() => buildLanes(board, group), [board, group])` — the board object identity is preserved by `mergePolledBoard`, so an idle poll rebuilds nothing.
- `BoardColumn` gains three optional props: `droppableId?: string` (default `column.status`), `droppableData?: Record<string, unknown>`, and `testIdSuffix?: string`. In lane mode `BoardView` passes `droppableId={`${lane.key}::${column.status}`}`, `droppableData={{ type: 'column', status: column.status, laneKey: lane.key }}` and `testIdSuffix={`${lane.key}-`}`, so `data-testid` becomes `board-column-<lane>-<status>` while the non-lane id stays `board-column-<status>` (P0 tests unaffected). `SortableContext id` uses the same `droppableId`.
- **Cross-lane refusal** (`useBoardDnd`): `onDragStart` records `activeLaneRef.current = group ? laneKeyOfTask(task, group) : ''`. In `onDragOver`, `const overLane = (over.data.current as {laneKey?: string} | undefined)?.laneKey; if (overLane && activeLaneRef.current && overLane !== activeLaneRef.current) return;` — no cache patch, so the card never visually leaves its lane. In `onDragEnd`, if the resolved drop target's lane differs, restore the snapshot, fire **no** mutation, and `announce(t('screen.board.announce.laneLocked'))` (polite live region): "Cards can't change group by dragging — open the task to change the assignee or priority". When `group` is null, `activeLaneRef.current === ''` and both checks are inert ⇒ the P0 drag path is byte-identical (D16).
- `POST /tasks/:taskId/move` payload is untouched — no lane field exists anywhere in the wire format.

### 6.6 FR-31 — list view

- `useBoardFilters` gains `view: 'board' | 'list'` (`?view=list`), `group`, `sort`, `dir` and their setters. Every existing setter already copies `URLSearchParams` and only touches its own key, so `task`, filters, `view`, `group`, `sort`, `dir` survive by construction. `clearAll` keeps deleting only `FILTER_PARAMS`.
- `TaskListView` renders a real `<table>` with `<caption class="sr-only">`, `<th scope="col">` headers, and sortable headers implemented as a `<button>` **inside** the `<th>` (never a clickable `<th>`), exposing `aria-sort` on the `<th>`. Columns: **Key · Title · Assignee · Priority · Due · Labels · Status**. Labels show max 2 chips + `+N`.
- Rows are not focusable; the title cell contains one real `<button>` with the accessible name `"Open GEN-12: <title>"`. Clicking anywhere on the row calls the same `onOpenTask` → `?task=<id>` (existing S10 drawer).
- Pagination: first 50 rows, "Load more" below. `resultCount` for the `FilterBar` = `page.total ?? rows.length`.
- States mirror the board: skeleton rows, "No tasks in this project yet" / "No tasks match" + "Clear filters", the retry panel, the unchanged archived/Viewer banners.
- Responsive: the table scrolls horizontally inside the content area at 375–767 px (`.board-scroll` wrapper) with no page-level overflow.

### 6.7 FR-30 — keyboard shortcuts

`apps/web/src/lib/keyboard.ts` (pure, no React):

```ts
export type ShortcutAction = 'new-task' | 'focus-search' | 'shortcut-help';
export interface ShortcutContext {
  screen: 'board' | 'list' | 'other';
  canCreateTask: boolean;
  modalOpen: boolean;
}
export function resolveShortcut(event: KeyboardEventLike, context: ShortcutContext): ShortcutAction | null;
export function isTypingTarget(target: EventTarget | null): boolean;
export function hasOpenModalSurface(): boolean;
```

Guard order (each returns `null`):
1. `event.defaultPrevented` → null.
2. `event.ctrlKey || event.metaKey || event.altKey` → null.
3. `isTypingTarget(event.target)` → null: the target or an ancestor is `INPUT`, `TEXTAREA`, `SELECT`, `[contenteditable]` (any truthy value), or `[role="textbox"|"searchbox"|"combobox"]`.
4. the target is (or is inside) `[data-task-id]` → null (never fight the card-level `Alt+←/→` and `Space`/`Enter` lift).
5. `context.modalOpen || hasOpenModalSurface()` → null. `hasOpenModalSurface()` = `document.querySelector('[aria-modal="true"], .MuiDialog-root, .MuiDrawer-root, .MuiPopover-root, .MuiMenu-root') !== null`.
6. match: `event.key === '/'` → `'focus-search'`; `event.key === '?'` → `'shortcut-help'`; `(event.key === 'n' || event.key === 'N') && context.screen === 'board' && context.canCreateTask` → `'new-task'`. No `event.code` matching, so a layout that cannot produce those characters simply has no shortcut (documented).

`hooks/useGlobalShortcuts.ts` — one `keydown` listener on `document` (capture phase), mounted once in `AppShell` (workspace routes only, so `/signin`, `/signup`, `/invites/:token`, `/forgot-password`, `/reset-password`, `/verify-email` are unaffected):
- `'focus-search'` → `event.preventDefault()` then focus `#board-search` and `select()` its text.
- `'new-task'` → `window.dispatchEvent(new CustomEvent('ttb:new-task'))`. `BoardScreen` listens and calls `setNewTaskSignal(v => v + 1)` **only** when `view === 'board' && canCreate`.
- `'shortcut-help'` → opens the dialog owned by `AppShell` (`useState`), which also passes `onOpenShortcuts` to `TopBar` for the account-menu item (mouse/screen-reader discoverability, AC7).
- The `screen` value comes from the current route: `AppShell` derives it from `useLocation()` + `useSearchParams()` — `board` when the path ends with `/board` and `?view` is not `list`, `list` when `?view=list`, `other` otherwise. `canCreateTask` comes from `usePermissions().can('task:create')` (and the archived flag is folded in by `BoardScreen`'s own listener, which is the only place that knows the project).

`ShortcutHelpDialog`: MUI `Dialog` (focus trap), a two-column description list/table with proper headers, `Esc` closes and focus returns to the previously focused element (MUI default), listing `N`, `/`, `?`, `Alt+←`/`Alt+→`, `Space`/`Enter`, `Esc`.

### 6.8 FR-24/25 UI details

- TopBar: bell `IconButton` immediately **left** of the account avatar. Rows in the panel: avatar, an i18n sentence per type (`component.notifications.types.ASSIGNED` = `"{{actor}} assigned you {{task}}"`, `COMMENT_ON_MY_TASK` = `"{{actor}} commented on {{task}}"`, `MENTIONED` = `"{{actor}} mentioned you on {{task}}"`, `DUE_SOON` = `"{{task}} is due tomorrow"` / `"{{task}} is due today"`), a relative timestamp, an unread dot, and an always-visible "Mark as read" button (not hover-only). Clicking a row marks it read and, when `taskId` resolves, closes the panel and navigates to `/w/:slug/projects/:projectId/board?task=:taskId`.
- Mention picker: `CommentComposer` and the `CommentThread` inline editor both render `MentionPicker` as an ARIA combobox (`role="combobox"`, `aria-expanded`, `aria-activedescendant`, `role="listbox"`/`role="option"`). Typing `@` opens it with the text after `@` as the filter (case-insensitive `includes` over `useMembers(workspaceId)`, **excluding the current user**), capped at 8 visible and scrollable; `↑`/`↓` move, `Enter`/`Tab` inserts `@Display Name ` at the caret replacing the `@query` fragment, `Esc` closes and leaves the text, `←`/`→`/Backspace close it when the caret leaves the mention, zero matches shows "No members found" and inserts nothing. The match count is announced through the existing polite live region.
- Rendered comments: `MentionText` keeps the body plain text with `whitespace-pre-wrap` and wraps each resolved `@Display Name` in a styled `<span>` (not a link) using `splitMentionSegments(body, comment.mentions)`. Unresolved `@text` renders as ordinary text. Mentions of a user who has left the workspace still render because the DTO carries the summary.
- `useComments` optimistic `CommentDto` literals gain `mentions: []`.

### 6.9 FR-27 UI + upload transport

- `apps/web/src/api/client.ts` gains:
  ```ts
  export interface UploadOptions { signal?: AbortSignal; onProgress?: (percent: number) => void }
  export function uploadFile<T>(path: string, formData: FormData, options?: UploadOptions): Promise<T>;
  ```
  Implemented with `XMLHttpRequest`: `xhr.open('POST', url)`, `xhr.withCredentials = true`, `xhr.setRequestHeader('Accept', 'application/json')`, `xhr.setRequestHeader('X-CSRF-Token', readCookie(CSRF_COOKIE_NAME))`, **no** `Content-Type` header (the browser must set the boundary), `xhr.upload.onprogress` → `percent`, `xhr.onload` → the same `{data}`/`{error}` envelope handling as `request()` (so `ApiError` with `code`, `status`, `retryAfterSec` and `isApiError` work unchanged), `xhr.onerror` → `ApiError{code:'NETWORK'}`, `xhr.onabort` → reject with the abort error. `401` still calls the registered `unauthorizedHandler`.
- `api/attachments.api.ts`: `listAttachments(taskId)`, `uploadAttachment(taskId, file, { onProgress })` (builds `FormData` with the single field name `file`), `deleteAttachment(attachmentId)`, `downloadAttachment(attachment)` (fetch with `credentials:'include'` → `res.blob()` → temporary object URL → `URL.revokeObjectURL`, so a 401/404 surfaces as a toast instead of navigating the SPA away; the file name comes from the DTO).
- `AttachmentsSection` sits **between Labels and Comments** in `TaskDrawer` (AC1). Header "Attachments (3/10)". Client-side pre-checks of size and extension before sending (inline error, no request). Upload shows a determinate `role="progressbar"`; server rejections toast `error.<CODE>` and leave the list unchanged; the header count updates optimistically and reverts on failure. "Add attachment" is hidden for Viewers and archived projects; at 10 it is disabled with the tooltip "Attachment limit reached".

### 6.10 i18n key groups added to `en.json` (existing keys untouched)

| Group | Contents |
|---|---|
| `error.*` | `RESET_TOKEN_INVALID`, `VERIFICATION_TOKEN_INVALID`, `ATTACHMENT_TOO_LARGE`, `ATTACHMENT_TYPE_NOT_ALLOWED`, `ATTACHMENT_LIMIT_REACHED` |
| `screen.forgotPassword.*` | `title`, `subtitle`, `email`, `submit`, `pending`, `sent`, `backToSignIn`, `devNote`, `copyLink`, `tooMany` |
| `screen.resetPassword.*` | `title`, `subtitle`, `password`, `confirm`, `submit`, `pending`, `invalidTitle`, `invalidBody`, `requestNew`, `mismatch`, `tooMany` |
| `screen.verifyEmail.*` | `title`, `success`, `invalidTitle`, `invalidBody`, `goToWorkspace`, `signIn`, `resend`, `pending` |
| `screen.taskList.*` | `caption`, `key`, `title`, `assignee`, `priority`, `due`, `labels`, `status`, `sortBy`, `sortedAsc`, `sortedDesc`, `emptyTitle`, `emptyBody`, `openTask`, `loading` |
| `screen.board.*` (extend) | `viewBoard`, `viewList`, `groupBy`, `groupNone`, `groupAssignee`, `groupPriority`, `groupLabel`, `laneUnassigned`, `laneCount_one/_other`, `announce.laneLocked` |
| `component.notifications.*` | `title`, `bell`, `bellWithCount`, `markAllRead`, `markRead`, `empty`, `loadMore`, `loadError`, `today`, `yesterday`, `types.*` (4) |
| `component.verifyBanner.*` | `message`, `resend`, `dismiss`, `pending`, `tooMany` |
| `component.boardColumn.*` (extend) | `wipNormal`, `wipAt`, `wipOver`, `wipFiltered`, `wipMenu`, `wipSet`, `wipRemove`, `wipDialogTitle`, `wipInputLabel`, `wipInvalid`, `wipSaved` |
| `component.comments.*` (extend) | `mentionHint`, `mentionNoResults`, `mentionListLabel`, `mentionOption`, `mentionAnnounced_one/_other` |
| `component.attachments.*` | `title`, `count`, `add`, `uploading`, `limitReached`, `empty`, `download`, `delete`, `deleteTitle`, `deleteBody`, `tooLarge`, `typeNotAllowed`, `failed`, `unnamed` |
| `component.shortcuts.*` | `title`, `shortcutColumn`, `descriptionColumn`, `newTask`, `search`, `help`, `moveCard`, `liftCard`, `close`, `openFromMenu` |
| `component.activity.verbs.attachment.*` | `added`, `removed` (+ `component.activity.attachment.unnamed`) |
| `component.profileSettings.email*` | `email`, `verified`, `notVerified`, `resend`, `resendPending`, `resendSent`, `resendTooMany` |

---

## 7. Complete File List (NEW vs MODIFIED, grouped per FR)

### Shared contracts (all FRs) — 13 files

- M `packages/shared/src/constants/enums.ts` — `EMAIL_TOKEN_PURPOSES`, `NOTIFICATION_TYPES`, `BOARD_GROUP_VALUES`, `TASK_SORTS`, `SORT_DIRS`, +2 `ACTIVITY_VERBS`, +`'attachment'` entity type
- M `packages/shared/src/constants/limits.ts` — §3.1 constants
- M `packages/shared/src/constants/errors.ts` — 5 codes + 5 messages
- M `packages/shared/src/types/api.ts` — `UserDto.emailVerifiedAt`, `BoardColumnDto.wipLimit`, `CommentDto.mentions`, + 9 new DTOs
- M `packages/shared/src/schemas/auth.ts` — `forgotPasswordSchema`, `resetPasswordSchema`, `verifyEmailSchema`
- N `packages/shared/src/schemas/notification.ts` — `notificationListQuerySchema`
- M `packages/shared/src/schemas/project.ts` — `wipLimitsSchema`
- M `packages/shared/src/schemas/task.ts` — extend `listColumnQuerySchema`
- N `packages/shared/src/utils/mentions.ts` — `resolveMentions`, `splitMentionSegments`, `foldMentionText`
- M `packages/shared/src/index.ts` — 2 new exports
- N `packages/shared/src/utils/mentions.test.ts`
- N `packages/shared/src/schemas/notification.test.ts`
- M `packages/shared/src/schemas/task.test.ts` — list-query cases

### API — 39 files

FR-22/FR-23:
- N `apps/api/src/services/emailTokenService.ts`
- M `apps/api/src/services/email.ts` — 2 interface methods, 2 builders, 3 senders
- M `apps/api/src/services/authService.ts` — 4 new functions, `toUserDto`, `signUp` token, `resetAccountKey`
- M `apps/api/src/routes/auth.routes.ts` — 4 new handlers + 3 limiters
- M `apps/api/src/middleware/authenticate.ts` — 3 `PUBLIC_ROUTES` entries
- N `apps/api/tests/auth.password.int.test.ts`
- M `apps/api/tests/auth.int.test.ts` — `emailVerifiedAt` on signup/me

FR-24/FR-25:
- N `apps/api/src/services/notificationService.ts`
- M `apps/api/src/services/taskService.ts` — `ASSIGNED` fan-out in `create`/`update`
- M `apps/api/src/services/commentService.ts` — mention resolution, `mentions` in the DTO, `COMMENT_ON_MY_TASK` + `MENTIONED` fan-out, `position`
- N `apps/api/src/routes/notifications.routes.ts`
- M `apps/api/src/routes/index.ts` — register notifications + attachments + wipLimits
- M `apps/api/src/jobs/purgeSoftDeleted.ts` — notification retention (+ blob sweep in FR-27)
- N `apps/api/tests/notifications.int.test.ts`
- M `apps/api/tests/comments.int.test.ts` — mention cases
- M `apps/api/tests/permissions.matrix.int.test.ts` — new endpoint rows

FR-28/FR-31:
- N `apps/api/src/services/wipLimitService.ts`
- N `apps/api/src/routes/wipLimits.routes.ts`
- M `apps/api/src/services/boardService.ts` — `wipLimit` in `getBoard`, new `listTasksPage`
- M `apps/api/src/routes/board.routes.ts` — legacy/list branch + `page.total`
- M `apps/api/tests/board.int.test.ts` — **budget 12→13 (allowance A1)**
- N `apps/api/tests/wipLimits.int.test.ts`
- N `apps/api/tests/taskList.int.test.ts`

FR-27:
- N `apps/api/src/services/storage.ts`
- N `apps/api/src/lib/attachments.ts`
- N `apps/api/src/services/attachmentService.ts`
- N `apps/api/src/routes/attachments.routes.ts`
- N `apps/api/tests/attachments.int.test.ts`

Cross-cutting infra & data:
- M `apps/api/prisma/schema.prisma` — 5 models, 4 back-relation groups
- N `apps/api/prisma/migrations/0002_p2_account_notifications_attachments/migration.sql`
- M `apps/api/prisma/seed.ts` — 5 `deleteMany`, `emailVerifiedAt`, 2 WIP rows
- M `apps/api/src/env.ts` — 3 vars + the production guard
- M `apps/api/src/server.ts` — multipart, `ttbConfig`, redact paths
- M `apps/api/src/plugins/security.ts` — `MULTIPART_ROUTES` + `isMultipartRoute`
- M `apps/api/src/main.ts` — `storage.ensureRoot()`
- M `apps/api/src/types/fastify.d.ts` — `ttbConfig`
- M `apps/api/tests/helpers/db.ts` — `TABLES` + `runMigrations` list
- M `apps/api/tests/helpers/app.ts` — `TestClient.postMultipart`
- M `apps/api/.env.example`
- M `.gitignore` — `apps/api/var/`

### Web — 69 files

FR-22:
- M `apps/web/src/api/auth.api.ts` — `forgotPassword`, `resetPassword`
- N `apps/web/src/screens/ForgotPasswordScreen.tsx`
- N `apps/web/src/screens/ResetPasswordScreen.tsx`
- M `apps/web/src/screens/SignInScreen.tsx` — "Forgot password?" link + `?reset=1` banner
- M `apps/web/src/routes.tsx` — 3 new routes

FR-23:
- M `apps/web/src/api/auth.api.ts` — `verifyEmail`, `resendVerification`
- N `apps/web/src/screens/VerifyEmailScreen.tsx`
- N `apps/web/src/components/layout/VerifyEmailBanner.tsx`
- M `apps/web/src/components/layout/AppShell.tsx` — banner + `useGlobalShortcuts`
- N `apps/web/src/hooks/useVerification.ts`
- M `apps/web/src/components/settings/ProfileSettings.tsx` — Email row + chip + resend
- M `apps/web/src/screens/ProfileScreen.tsx` — wire the resend handler

FR-24:
- N `apps/web/src/api/notifications.api.ts`
- N `apps/web/src/hooks/useNotifications.ts`
- N `apps/web/src/components/notifications/NotificationBell.tsx`
- N `apps/web/src/components/notifications/NotificationPanel.tsx`
- N `apps/web/src/components/notifications/NotificationRow.tsx`
- M `apps/web/src/components/layout/TopBar.tsx` — bell + badge + "Keyboard shortcuts" item

FR-25:
- N `apps/web/src/components/task/MentionPicker.tsx`
- N `apps/web/src/components/task/MentionText.tsx`
- M `apps/web/src/components/task/CommentComposer.tsx`
- M `apps/web/src/components/task/CommentThread.tsx`
- M `apps/web/src/hooks/useComments.ts` — `mentions: []` on the optimistic literals

FR-28:
- N `apps/web/src/hooks/useWipLimits.ts`
- N `apps/web/src/lib/wip.ts`
- N `apps/web/src/components/board/WipChip.tsx`
- N `apps/web/src/components/board/BoardColumnMenu.tsx`
- N `apps/web/src/components/board/WipLimitDialog.tsx`
- M `apps/web/src/components/board/BoardColumn.tsx` — chip, menu, lane props
- M `apps/web/src/hooks/useBoard.ts` — `wipLimit` survives `mergePolledBoard`

FR-29:
- N `apps/web/src/lib/boardLanes.ts`
- N `apps/web/src/components/board/Swimlane.tsx`
- N `apps/web/src/components/board/BoardViewControls.tsx`
- M `apps/web/src/components/board/BoardView.tsx` — lanes + `droppableId`/`data` + `useMemo`
- M `apps/web/src/components/board/useBoardDnd.ts` — `activeLaneRef` guard
- M `apps/web/src/hooks/useBoardFilters.ts` — `view`, `group`, `sort`, `dir`

FR-31:
- M `apps/web/src/api/tasks.api.ts` — `listProjectTasks`
- N `apps/web/src/hooks/useProjectTasks.ts`
- N `apps/web/src/components/tasklist/TaskListView.tsx`
- M `apps/web/src/screens/BoardScreen.tsx` — view toggle, group select, list branch, `ttb:new-task` listener

FR-30:
- N `apps/web/src/lib/keyboard.ts`
- N `apps/web/src/hooks/useGlobalShortcuts.ts`
- N `apps/web/src/components/shortcuts/ShortcutHelpDialog.tsx`

FR-27:
- M `apps/web/src/api/client.ts` — `uploadFile` (XHR)
- N `apps/web/src/api/attachments.api.ts`
- N `apps/web/src/hooks/useAttachments.ts`
- N `apps/web/src/components/task/AttachmentsSection.tsx`
- N `apps/web/src/components/task/AttachmentItem.tsx`
- M `apps/web/src/components/task/TaskDrawer.tsx` — Attachments section between Labels and Comments
- M `apps/web/src/lib/activitySentence.ts` — 2 verbs
- M `apps/web/src/hooks/useTaskMutations.ts` — patch/invalidate `['project-tasks', projectId]`

Cross-cutting:
- M `apps/web/src/i18n/en.json` — the groups in §6.10
- M `apps/web/src/test/fixtures.ts` — `emailVerifiedAt`, `wipLimit`, `mentions`, new notification/attachment fixtures
- M `apps/web/src/test/msw/handlers.ts` — default handlers for the new endpoints

Web tests:
- N `apps/web/src/test/ForgotPasswordScreen.test.tsx`
- N `apps/web/src/test/ResetPasswordScreen.test.tsx`
- N `apps/web/src/test/VerifyEmailBanner.test.tsx`
- N `apps/web/src/test/NotificationPanel.test.tsx`
- N `apps/web/src/test/useNotifications.test.tsx`
- N `apps/web/src/test/MentionPicker.test.tsx`
- M `apps/web/src/test/CommentThread.test.tsx`
- N `apps/web/src/test/boardLanes.test.ts`
- N `apps/web/src/test/WipChip.test.tsx`
- N `apps/web/src/test/TaskListView.test.tsx`
- N `apps/web/src/test/keyboard.test.ts`
- N `apps/web/src/test/useGlobalShortcuts.test.tsx`
- M `apps/web/src/test/useBoardPolling.test.tsx` — `wipLimit` preservation
- N `apps/web/src/test/AttachmentsSection.test.tsx`
- M `apps/web/src/test/activitySentence.test.ts`

### E2E — 6 files

- N `e2e/tests/flow5-p2-account.spec.ts`
- N `e2e/tests/flow6-p2-board.spec.ts`
- N `e2e/tests/flow7-p2-attachments.spec.ts`
- M `e2e/tests/a11y.spec.ts`
- M `e2e/fixtures/seed.ts`
- M `e2e/playwright.config.ts` — `RATE_LIMIT_RESET_IP_PER_15MIN: '100'`

### Docs — 3 files

- N `docs/ARCHITECTURE-P2.md` (this file)
- N `docs/TASKS-P2.md`
- M `docs/IMPLEMENTATION_STATUS.md` — P2 section

### Counts

| Group | New | Modified | Total |
|---|---:|---:|---:|
| `packages/shared` | 4 | 9 | **13** |
| `apps/api` | 17 | 22 | **39** |
| `apps/web` | 40 | 29 | **69** |
| `e2e` | 3 | 3 | **6** |
| `docs` | 2 | 1 | **3** |
| **Total** | **66** | **64** | **130** |

---

## 8. Key Sequence Diagrams

### 8.1 FR-22 password reset

```mermaid
sequenceDiagram
  autonumber
  actor U as Visitor
  participant S3 as ForgotPasswordScreen / ResetPasswordScreen
  participant API as Fastify auth routes
  participant RL as rateLimit (auth:ip, reset:ip, reset:acct)
  participant AS as authService
  participant ET as emailTokenService
  participant EM as emailService
  participant DB as PostgreSQL (tx)

  U->>S3: enter email, "Send reset link"
  S3->>API: POST /auth/password/forgot {email}
  API->>RL: 10/min per IP + 10/15min per IP + 3/hour per sha256(email)
  alt limit exceeded
    RL-->>S3: 429 RATE_LIMITED + Retry-After
  else allowed
    API->>AS: requestPasswordReset({email})
    AS->>DB: SELECT user WHERE email (lowercased)
    alt unknown email
      AS-->>API: { rawToken: null }
      Note over API: identical 202 body — no token, no mail, no devResetUrl
    else known email
      AS->>DB: BEGIN
      ET->>DB: UPDATE email_tokens SET used_at=now WHERE user_id AND purpose='PASSWORD_RESET' AND used_at IS NULL
      ET->>DB: INSERT email_tokens (sha256(rawToken), expires_at=now+30min)
      AS->>DB: COMMIT
      AS-->>API: { rawToken }
      API->>EM: sendPasswordReset(buildPasswordResetEmail(link))  [best effort, never throws]
    end
    API-->>S3: 202 { data: { ok: true, devResetUrl? } }
    S3->>S3: render dev note with copyable link when devResetUrl present
  end

  U->>S3: open /reset-password?token=..., submit new password
  S3->>API: POST /auth/password/reset {token, password}
  API->>API: parseWith(resetPasswordSchema) → 400 VALIDATION_FAILED, token untouched
  API->>AS: resetPassword({token, password})
  AS->>DB: BEGIN
  ET->>DB: SELECT email_tokens WHERE token_hash=sha256(token)
  alt missing / expired / used
    ET-->>AS: { ok: false }
    AS->>DB: ROLLBACK
    AS-->>S3: 400 RESET_TOKEN_INVALID (one code for all three)
  else valid
    ET->>DB: UPDATE email_tokens SET used_at=now WHERE id AND used_at IS NULL (count=0 → USED)
    AS->>AS: hashPassword(password) [argon2id]
    AS->>DB: UPDATE users SET password_hash
    AS->>DB: UPDATE sessions SET revoked_at=now WHERE user_id AND revoked_at IS NULL
    AS->>DB: COMMIT
    AS-->>S3: 200 { data: { ok: true } } (no Set-Cookie)
    S3->>S3: navigate('/signin?reset=1')
    Note over U,DB: every other device's next request gets 401 → existing setUnauthorizedHandler redirect
  end
```

### 8.2 FR-24 lazy due-soon + dedupe on read

```mermaid
sequenceDiagram
  autonumber
  participant Bell as useUnreadCount (30 s poll)
  participant API as GET /workspaces/:id/notifications/unread-count
  participant G as withWorkspace('VIEWER')
  participant NS as notificationService
  participant DB as PostgreSQL

  Bell->>Bell: tick (skipped if document.hidden or offline)
  Bell->>API: GET unread-count
  API->>G: membership + role (non-member → 404)
  API->>NS: unreadCount({workspaceId, userId, timezone})
  NS->>NS: today = todayInTimezone(tz); tomorrow = addDaysToDateOnly(today, 1)
  NS->>DB: SELECT tasks WHERE workspace_id AND assignee_id=me AND deleted_at IS NULL AND status<>'DONE' AND due_date IN (today, tomorrow) LIMIT 50
  NS->>DB: INSERT INTO notifications (...) VALUES (...) ON CONFLICT DO NOTHING (createMany skipDuplicates)
  Note over NS,DB: dedupe_key = due_soon:<taskId>:<dueDate>; partial unique (user_id, dedupe_key)
  NS->>DB: SELECT count(*) WHERE workspace_id AND user_id AND read_at IS NULL AND (task_id IS NULL OR task.deleted_at IS NULL)
  NS-->>API: { unreadCount }
  API-->>Bell: 200 { data: { unreadCount } }
  Bell->>Bell: Badge re-renders; 0 card re-renders (separate query, separate subtree)

  Note over DB: a moved due date ⇒ new dedupe_key ⇒ a fresh row on the next read.<br/>a task completed or soft-deleted first ⇒ never gets one.<br/>no cron, no worker.
```

### 8.3 FR-25 mention parse → notification fan-out

```mermaid
sequenceDiagram
  autonumber
  actor M as Member (comment author)
  participant CC as CommentComposer + MentionPicker
  participant API as POST /tasks/:taskId/comments
  participant G as withTask('MEMBER')
  participant CS as commentService.create
  participant MR as resolveMentions (@ttb/shared)
  participant DB as PostgreSQL (tx)

  M->>CC: type "@li"
  CC->>CC: listbox filters useMembers(workspaceId) minus self (case-insensitive includes)
  M->>CC: Enter → insert "@Linh Tran " at the caret
  CC->>API: POST { body: "Hey @Linh Tran, please check @Marco \"M\" Silva" }
  API->>G: non-member → 404, Viewer → 403 FORBIDDEN_ROLE
  API->>CS: create({task, actorId, body})
  CS->>DB: BEGIN
  CS->>DB: INSERT comments
  CS->>DB: SELECT memberships + user.display_name WHERE workspace_id
  CS->>MR: resolveMentions(body, candidates, {limit: 10, excludeUserId: actorId})
  Note over MR: candidates sorted longest-name-first (len desc, folded asc, userId)<br/>scan '@' at a word boundary, fold-compare, require an end boundary,<br/>advance past the match ⇒ no prefix double-match; cap 10; no regex
  MR-->>CS: [{userId, start, end}, ...] in first-appearance order
  CS->>DB: INSERT comment_mentions (comment_id, mentioned_user_id, position) skipDuplicates
  CS->>DB: INSERT notifications type=MENTIONED for each (skip actor)
  CS->>DB: if task.assignee_id AND assignee ∉ mentionedIds → INSERT COMMENT_ON_MY_TASK
  CS->>DB: UPDATE tasks SET comment_count = comment_count + 1
  CS->>DB: INSERT activity_logs verb='comment.created' (no body)
  CS->>DB: COMMIT
  CS-->>API: { comment: CommentDto with mentions[], commentCount }
  API-->>CC: 201
  CC->>CC: MentionText renders @Linh Tran as a styled span (splitMentionSegments)
```

### 8.4 FR-27 upload (CSRF + multipart + magic bytes + storage + activity) and gated download

```mermaid
sequenceDiagram
  autonumber
  actor M as Member
  participant UI as AttachmentsSection
  participant CL as uploadFile (XHR, client.ts)
  participant API as POST /tasks/:taskId/attachments
  participant AU as authenticate → requireJsonContentType
  participant CS as csrfGuard
  participant G as withTask('MEMBER')
  participant AS as attachmentService.upload
  participant ST as LocalDiskStorage
  participant DB as PostgreSQL (tx)

  M->>UI: pick report.pdf (2 MB)
  UI->>UI: client-side size + extension pre-check (inline error, no request)
  UI->>CL: uploadAttachment(taskId, file, {onProgress})
  CL->>CL: FormData('file'), X-CSRF-Token from ttb_csrf cookie, NO Content-Type header
  CL->>API: POST multipart/form-data (route bodyLimit 10 MB + 64 KB)
  API->>AU: cookie → session; path matches MULTIPART_ROUTES ⇒ json-only check skipped
  Note over AU: any OTHER route with a form body still gets 415 VALIDATION_FAILED
  API->>CS: X-CSRF-Token must equal sessions.csrf_token (req.auth is set) → 403 CSRF_INVALID
  API->>G: task → project → workspace → role (non-member 404, Viewer 403)
  API->>API: req.file() (limits: files 1, fileSize 10 MB) → toBuffer()
  alt FST_REQ_FILE_TOO_LARGE / 413
    API-->>UI: 413 ATTACHMENT_TOO_LARGE (mapped in the handler, not the global boundary)
  else
    API->>AS: upload({task, project, actorId, fileName, mimeType, data})
    AS->>AS: assertNotArchived → 409 PROJECT_ARCHIVED
    AS->>AS: sanitizeFileName + validateAttachment(extension, declared MIME, sniffed family)
    alt not allowed (svg/html/js/exe, or report.pdf containing HTML)
      AS-->>UI: 415 ATTACHMENT_TYPE_NOT_ALLOWED
    else allowed
      AS->>ST: put('attachments/<workspaceId>/<uuid>', buffer) → {sizeBytes, sha256}
      AS->>DB: BEGIN; SELECT id FROM tasks WHERE id=$1 FOR UPDATE
      AS->>DB: SELECT count(*) FROM task_attachments WHERE task_id AND deleted_at IS NULL
      alt count >= 10
        AS->>DB: ROLLBACK
        AS->>ST: remove(key) [best effort, in the catch]
        AS-->>UI: 409 ATTACHMENT_LIMIT_REACHED
      else
        AS->>DB: INSERT task_attachments (metadata only — no bytes)
        AS->>DB: INSERT activity_logs verb='attachment.added' changes={fileName,sizeBytes}
        AS->>DB: COMMIT
        AS-->>UI: 201 { attachment, attachmentCount }
      end
    end
  end

  M->>UI: click download
  UI->>API: GET /attachments/:attachmentId/download (fetch, credentials include)
  API->>API: requireAuth; load attachment + task + project; deletedAt → 404
  API->>API: assertWorkspaceRole(workspaceId, userId, 'VIEWER') → non-member 404
  API->>ST: createReadStream(key)
  API-->>UI: 200 stream + Content-Type + Content-Length + Content-Disposition (inline for images) + nosniff + Cache-Control private,no-store
  UI->>UI: blob → object URL → revoke (401/404 become toasts, never a navigation)
```

### 8.5 FR-31 list query with sort + keyset cursor

```mermaid
sequenceDiagram
  autonumber
  actor P as PM
  participant TV as TaskListView
  participant H as useProjectTasks
  participant API as GET /projects/:projectId/tasks
  participant BS as boardService.listTasksPage
  participant DB as PostgreSQL

  P->>TV: click "Due" header (sort=due)
  TV->>TV: setSearchParams(?view=list&sort=due&dir=asc) — filters/task/group preserved
  TV->>H: new query key ['project-tasks', projectId, filterKey, 'due', 'asc'] ⇒ fresh page 1, cursor reset
  H->>API: GET /projects/:id/tasks?sort=due&dir=asc&limit=50 (+ filters, no status)
  API->>API: parseWith(listColumnQuerySchema) → invalid sort/dir = 400 VALIDATION_FAILED
  API->>BS: listTasksPage({projectId, filters, timezone, sort, dir, cursor, limit})
  BS->>DB: SELECT tasks WHERE buildTaskWhere(...) ORDER BY due_date ASC NULLS LAST, key_number, id LIMIT 51
  BS->>DB: SELECT count(*) FROM tasks WHERE buildTaskWhere(...)   → total
  BS-->>API: { tasks (50), nextCursor = base64url({s:'due',d:'asc',v,k,i}), limit, total }
  API-->>H: 200 { data, page: { nextCursor, limit, total } }
  H-->>TV: rows + total
  TV->>TV: render table; aria-sort="ascending" on the Due <th>; FilterBar resultCount = total

  P->>TV: "Load more"
  TV->>H: fetchNextPage()
  H->>API: GET …&sort=due&dir=asc&cursor=<base64url>
  API->>BS: cursor decoded; s/d must match the request else 400
  BS->>DB: SELECT … WHERE buildTaskWhere AND <keyset predicate for due/asc> LIMIT 51
  BS-->>API: next 50 rows
  API-->>H: 200 (page.total unchanged)
  H-->>TV: rows appended

  Note over H,TV: a cursor taken under sort=due is rejected (400) if replayed under sort=priority —<br/>the client resets it whenever sort/dir/filters change because the query key changes.<br/>A status-scoped, sort-less request returns the exact P0 body (no total) — allowance A2.
```

### 8.6 FR-29 swimlane derivation + drag within a lane

```mermaid
sequenceDiagram
  autonumber
  actor P as PM
  participant BS as BoardScreen
  participant BV as BoardView
  participant BL as buildLanes (lib/boardLanes)
  participant DND as useBoardDnd
  participant QC as TanStack Query cache
  participant API as POST /tasks/:taskId/move

  P->>BS: choose "Group by: Assignee" → ?group=assignee
  BS->>BV: group='assignee', board unchanged
  BV->>BL: buildLanes(board, 'assignee') in useMemo([board, group])
  BL-->>BV: lanes sorted by displayName, "Unassigned" last, empty lanes dropped
  BV->>BV: per lane: <section aria-labelledby> + 4 BoardColumn with droppableId "<laneKey>::<status>"
  Note over BV: each column keeps the server's count / nextCursor / wipLimit — never per lane.<br/>lane header shows the lane's own task count.

  P->>DND: drag card GEN-12 (lane=Marco) over In Review (lane=Marco)
  DND->>DND: onDragStart: activeLaneRef = laneKeyOfTask(task) = 'marco'
  DND->>DND: onDragOver: over.data.current.laneKey === 'marco' ⇒ patch cache optimistically
  P->>DND: drop
  DND->>API: move { status:'IN_REVIEW', beforeTaskId, afterTaskId } (no lane field)
  API-->>DND: 200 TaskDto
  DND->>QC: patch ['board', projectId] with the server task

  P->>DND: drag GEN-12 (lane=marco) over In Review (lane=linh)
  DND->>DND: onDragOver: over laneKey 'linh' ≠ 'marco' ⇒ return, NO cache patch (card stays in its lane)
  P->>DND: drop
  DND->>QC: restore the pre-drag snapshot
  DND->>DND: announce('Cards can't change group by dragging…') via the polite live region
  Note over DND,API: no HTTP request is issued for a cross-lane drop.

  Note over BS,QC: an idle 15 s poll merges page 1 (mergePolledBoard keeps unchanged<br/>task/column references) → buildLanes memo does not recompute → 0 card re-renders.
```

---

## 9. Test Strategy & Gates

### 9.1 Shared unit (`vitest`, node)

| Suite | Assertions |
|---|---|
| `utils/mentions.test.ts` | longest-first with prefix collisions (`Linh` vs `Linh Nguyen` — one match, never two); names with spaces/quotes/punctuation; trailing comma/period excluded; case-insensitive; `@` at a word boundary only (emails and `foo@Linh` ignored); end-boundary (`@Linhx` rejected); `@` at end of string; `@@Linh`; self excluded via `excludeUserId`; cap 10 with extras left as text; duplicate mentions collapse; names containing `.*+?[]()\` matched literally; `splitMentionSegments` round-trips the same ranges and preserves plain text and newlines. |
| `schemas/notification.test.ts` | default `limit` 20, max 50 (51 → fail), `cursor=''` → undefined. |
| `schemas/task.test.ts` (extend) | `status` now optional; `sort`/`dir` accept the whitelists and reject anything else; cursor length 512 accepted; `wipLimitsSchema` rejects `0`, `-1`, `1.5`, `1000` and `{}` while accepting `null` and `1..999`. |
| `constants/enums.test.ts` (extend, or fold into the above) | `TASK_STATUSES`/`TASK_PRIORITIES` declaration order matches the board/severity expectations the SQL `ORDER BY` relies on (D21). |

### 9.2 API integration (`vitest.int`, real Postgres `ttb_test`, `fastify.inject`)

| Suite | Key assertions |
|---|---|
| `auth.password.int.test.ts` (new) | 202 for unknown / known / transport-failing / throttled-email paths with an **identical** body when `exposeEmailLinks` is off (`buildServer({ exposeEmailLinks: false })` ⇒ `devResetUrl` absent from the JSON); `email_tokens` holds `sha256(raw)` and never the raw token (grep the serialized response and the row); reset valid → password works, **all** sessions revoked (a second client's next request is 401), no `Set-Cookie` on the response; unknown/expired/used token → 400 `RESET_TOKEN_INVALID`; issuing a second token invalidates the first; a password-policy failure → 400 `VALIDATION_FAILED` **and the token still works**; double submit under `Promise.all` → exactly one 200, the rest 400; forgot 4× for the same email → 4th is 429 with `Retry-After`; signup creates a verification token, `user.emailVerifiedAt === null`; verify → 200 + `emailVerifiedAt` set, second call with the same token → 400; already-verified + valid token → 200 idempotent; resend 4× → 429. |
| `auth.int.test.ts` (extend) | signup and `/auth/me` include `emailVerifiedAt` (null for a new account, non-null after verify). |
| `notifications.int.test.ts` (new) | `ASSIGNED` on create and on reassignment (old assignee keeps the historical row); unassigning creates nothing; `COMMENT_ON_MY_TASK` only when the task has an assignee; `MENTIONED` supersedes it for the same recipient (exactly one row); self-suppression for all four types; **no** notification when the mutation fails (force a 403/409 and assert the count is unchanged); due-soon created on read for today and tomorrow in the caller's timezone (seed `Asia/Ho_Chi_Minh` vs `UTC` boundaries), deduped across two consecutive reads, a moved due date yields a new row, a DONE or soft-deleted task yields none, and 60 due tasks produce at most 50 rows; list excludes rows whose task is soft-deleted but keeps them in the table; `unread-count` matches; mark-read is idempotent 204; foreign/other-workspace/unknown id → 404; read-all zeroes the count; a user removed from the workspace gets 404; `purgeSoftDeleted` deletes rows older than 90 days and leaves newer ones. |
| `comments.int.test.ts` (extend) | `mentions` present and ordered by first appearance on list/create/update; `[]` on a soft-deleted comment; non-member `@text` resolves to nothing; cap 10; edit adds only the newly added user's notification; an unchanged mention set notifies nobody; a removed mention does not retract. |
| `wipLimits.int.test.ts` (new) | `PUT` sets/clears per status and returns the full map; `0`/`-1`/`1.5`/empty → 400; Member/Viewer → 403; archived → 409; `GET /board` exposes `wipLimit` per column and `null` when unset; a move into an over-limit column **succeeds** (no WIP error code exists); lowering a limit below the count is allowed. |
| `taskList.int.test.ts` (new) | `status` absent ⇒ cross-column page with `page.total`; `status=TODO` without `sort` ⇒ **byte-identical** P0 body (no `total`); each sort returns the documented order (due `NULLS LAST` in both directions, priority by severity, title case-insensitive, key numeric, board = column order then rank); full cursor walk with no duplicates or gaps for every sort; a cursor from one sort replayed under another → 400; 200 tasks ⇒ 4 pages of 50; invalid `sort`/`dir` → 400. |
| `attachments.int.test.ts` (new) | upload happy path (201 + row + blob on disk + `attachment.added` activity with only `fileName`/`sizeBytes`); **a 2 MB upload succeeds** (proves the global 1 MB `bodyLimit` does not reject multipart); 10 MB + 1 byte → 413 `ATTACHMENT_TOO_LARGE`; `report.pdf` containing HTML → 415; `.svg`/`.html`/`.js`/`.exe` → 415; 11th file → 409 `ATTACHMENT_LIMIT_REACHED`, and two concurrent uploads of the 10th/11th serialise so exactly one wins; archived → 409; Viewer → 403; non-member → 404; list is newest-first and excludes soft-deleted; download headers (`Content-Disposition: inline` for png, `attachment; filename*=UTF-8''…` for pdf, `nosniff`, `Cache-Control`); an unauthenticated or non-member download → 401/404 and **zero bytes**; delete by the uploader and by an Owner/Admin → 200 + blob removed + `attachment.removed`; another Member → 403; Viewer → 403; delete then download → 404; the response JSON of every endpoint contains no base64/`data:` payload; a failed row insert (force 409 by pre-filling 10) leaves no blob behind. |
| `permissions.matrix.int.test.ts` (extend) | New rows: `GET` notifications / unread-count (`ALL`); `PATCH` mark-read and `POST` read-all (`ALL`); `GET` wip-limits (`ALL`); `PUT` wip-limits (`ADMIN_UP`); `GET` task attachments (`ALL`); `POST` task attachments (`MEMBER_UP`, via the new multipart client helper); `DELETE` attachment (`MEMBER_UP` at the matrix level — the uploader/Admin nuance lives in `attachments.int.test.ts`); `GET /projects/:id/tasks` **without** `status` (`ALL`). The existing P0 rows are untouched. |
| `board.int.test.ts` | **Only** the reviewed budget change 12→13 (A1). |

### 9.3 Web unit/component (`vitest` + jsdom + MSW + Testing Library)

| Suite | Key assertions |
|---|---|
| `ForgotPasswordScreen.test.tsx` | empty email disables submit; 202 shows the sent state; `devResetUrl` renders inside `role="note"` when present and is absent when the field is missing; 429 shows the minutes from `Retry-After`; back-to-sign-in link. |
| `ResetPasswordScreen.test.tsx` | missing token → invalid state; mismatch blocks submit; `RESET_TOKEN_INVALID` → invalid state + request-new link; success navigates to `/signin?reset=1`. |
| `VerifyEmailBanner.test.tsx` | hidden when `emailVerifiedAt` is set; shown when null; Resend → 202; 429 shows minutes and disables; Dismiss hides it for the session and it reappears after a re-mount with a cleared `sessionStorage`; `role="status"`; ProfileScreen shows the chip and hides Resend when verified. |
| `NotificationPanel.test.tsx` | skeleton rows while loading (never the empty message); empty `"You're all caught up"`; initial 500 → inline retry; Load more failure toasts and keeps rows; day grouping; the badge's accessible name contains the count; row click marks read and calls the navigation with `?task=`; "Mark as read" is reachable without hover; mark-read 500 restores both the row and the badge. |
| `useNotifications.test.tsx` | fake timers: `refetchInterval` 30 000; `document.hidden` → 0 requests over 90 s; visibility return → exactly 1 refetch; offline → skipped; a pending `BOARD_MUTATION_KEY` mutation does not suppress the badge poll (independent queries). |
| `MentionPicker.test.tsx` | typing `@` opens the listbox with all members minus self; filtering is case-insensitive; `↑`/`↓` move `aria-activedescendant`; `Enter`/`Tab` inserts `@Display Name ` at the caret and removes the `@query` fragment; `Esc` closes and keeps the text; zero matches shows "No members found" and inserts nothing; the match count is announced politely. |
| `CommentThread.test.tsx` (extend) | rendered mention is a `<span>` (not a link); unresolved `@text` stays plain; the inline editor also opens the picker; a mention of a departed member still renders. |
| `boardLanes.test.ts` | lane order (assignee alphabetical with Unassigned last; priority URGENT→NONE); empty lanes dropped; `null` group → `null`; each lane column keeps the server `count`/`nextCursor`/`wipLimit`; lane `count` is the lane's own total; `buildLanes` returns the same reference for the same board object (memo stability). |
| `WipChip.test.tsx` | no chip when the limit is null; neutral / amber / red states with the exact accessible labels; the filtered suffix appears only when filters are active; the chip is not a live region; the dialog rejects 0 and 1000; Save invalidates the board; the menu is hidden without `project:update`. |
| `TaskListView.test.tsx` | a real `<table>` with `th scope="col"`; sortable headers are buttons inside the `<th>` and toggle `aria-sort`; the title cell holds exactly one button named `"Open GEN-12: <title>"`; Load more appends; empty/no-match/error states; Viewer sees no edit affordance; row click calls `onOpenTask`. |
| `keyboard.test.ts` | the full guard matrix: typing targets (input/textarea/select/contenteditable/role=textbox|searchbox|combobox), modifiers, `defaultPrevented`, modal surfaces, card targets, `N` only on the board with `canCreateTask`, `/` and `?` on any workspace screen, unknown keys. |
| `useGlobalShortcuts.test.tsx` | `N` dispatches `ttb:new-task` only when the board is mounted; `/` focuses `#board-search` and selects its text with `preventDefault`; `?` opens the dialog; nothing fires while an MUI `Drawer`/`Dialog`/`Menu` is open; `Esc` closes and restores focus. |
| `AttachmentsSection.test.tsx` | header count; Add hidden for Viewers; disabled at 10 with the tooltip; client-side pre-check blocks an oversize/blocked extension without a request; `role="progressbar"` determinate; 415/413/409 toast the mapped `error.<CODE>` and leave the list unchanged; optimistic count with revert on failure; download uses fetch+blob and toasts on 404. |
| `activitySentence.test.ts` (extend) | the two attachment verbs produce grammatical sentences, never interpolate `sizeBytes`, and fall back to `"a file"` for a missing/oversized/UUID-looking name. |
| `useBoardPolling.test.tsx` (extend) | `mergePolledBoard` preserves `wipLimit` from the fresh column and keeps column identity when nothing changed. |
| `useTaskMutations.test.ts` (extend) | a move patches `['project-tasks', projectId]` as well as `['board', projectId]`, still synchronously before the first `await`. |

### 9.4 E2E (`Playwright`, chromium, 1 worker) + axe

| Spec | Coverage |
|---|---|
| `flow5-p2-account.spec.ts` | forgot → 202 → the dev note shows the link → open it → set a new password → `/signin?reset=1` shows the success banner → sign in with the new password. Also: the sign-up banner appears for a fresh user, Resend → 202, Dismiss hides it for the session; and a role spot-check via `page.request` (Viewer `POST /tasks/:id/comments` → 403, non-author Member deleting another's comment → 403). |
| `flow6-p2-board.spec.ts` | two seeded users: user B is assigned a task and mentioned in a comment → user A's bell badge reaches 1 within one 30 s poll (or a `page.clock` advance) → open the panel → the sentence names the actor and `GEN-n` → click the row → S10 opens on that task; set a WIP limit to 1 on In Progress → drag a card in → the move **persists** and the chip shows the over state; switch to `?view=list` → sort by Due → rows reorder with `aria-sort`; switch to `?group=assignee` → lanes render, a cross-lane drop leaves the card in place; press `?` → the help dialog opens; press `n` inside the comment composer → inserts text and does **not** open the quick-add. |
| `flow7-p2-attachments.spec.ts` | upload a small PNG via the file input → the section shows it with the count 1/10 → download works → delete → count returns to 0; uploading a `.svg` shows the mapped error toast; a Viewer sees no "Add attachment". |
| `a11y.spec.ts` (extend) | `expectNoSeriousViolations` on: S3 forgot (sent + dev note) and reset (invalid state), `/verify-email` invalid state, S9 with the notification panel open, S9 with lanes + WIP chip, S11 list view, S10 with the Attachments section and the mention listbox open, the shortcut help dialog. **Zero serious/critical; existing scans are not relaxed.** |

### 9.5 Existing tests that MUST be updated (and the ones that must NOT)

| File | Why | Nature |
|---|---|---|
| `apps/api/tests/board.int.test.ts` (195/196/223 + comment 189–194) | FR-28 adds one statement | **Allowance A1** — reviewed |
| `apps/api/tests/permissions.matrix.int.test.ts` | new endpoints need rows | additive rows only; every existing row unchanged |
| `apps/api/tests/comments.int.test.ts` | `mentions` on `CommentDto` | additive assertions |
| `apps/api/tests/auth.int.test.ts` | `emailVerifiedAt` on `UserDto` | additive assertions |
| `apps/web/src/test/fixtures.ts` | `userFixture.emailVerifiedAt`, `boardFixture[*].wipLimit`, `commentsFixture[*].mentions` | typecheck-required fixture fields |
| `apps/web/src/test/msw/handlers.ts` | defaults for the new endpoints | additive |
| `apps/web/src/test/CommentThread.test.tsx` | comment fixtures gain `mentions` | additive |
| `apps/web/src/test/useBoardPolling.test.tsx` | board fixtures gain `wipLimit` | additive |
| `apps/web/src/test/activitySentence.test.ts` | 18 → 20 verbs | additive |

**Must NOT be relaxed:** any P0/P1 permission matrix row, `permissions.matrix` stranger-404 behaviour, `useTaskMutations.test.ts` NFR-02 sync-patch assertions, `useBoardPolling.test.tsx` 15 s / hidden / drag / mutation skip assertions, `CommentThread.test.tsx` Esc and optimistic-revert assertions, `TaskDrawer.test.tsx` optimistic-then-revert, all `a11y.spec.ts` thresholds, and every assertion in `board.int.test.ts` other than the single budget number.

### 9.6 Verification commands (repo root, in order)

1. `npm run build -w packages/shared` (required after shared edits).
2. `npm run db:generate` — the new models must generate cleanly.
3. `npm run typecheck` and `npm run typecheck -w e2e`.
4. `npm run lint` — must stay **0 errors / 0 warnings** (`no-unused-vars`, `prefer-const`, no `any` leaks).
5. `npm test` — shared + api unit + web unit/component.
6. `docker compose up -d db` then `npm run db:migrate` **against both `ttb` and `ttb_test`** (apply 0002 to each), then `npm run test:int`.
7. `npm run db:seed` then `npm run test:e2e` (1 worker).
8. **NFR-02 re-measurement** on the 200-task seed, per `README.md`, **with `?group=assignee` and the WIP chips active** on the 90-card `General` board: optimistic Alt+→ p95 **< 100 ms**, `GET /projects/:id/board` p95 **< 300 ms**, and an idle 15 s poll producing **0** card re-renders. Record the numbers in `docs/IMPLEMENTATION_STATUS.md`.
9. Also record: `GET /projects/:id/tasks?sort=due&dir=asc&limit=50` p95 < 300 ms on the same seed (NFR-02 for FR-31).

### 9.7 Risks the Engineer should expect

1. **`@fastify/multipart` + the global 1 MB `bodyLimit`.** If the parser honours Fastify's `bodyLimit` rather than only `limits.fileSize`, a 2 MB upload returns 413 and the whole feature looks broken. The 2 MB integration test exists precisely to catch this before the UI work starts. If it fails, drop `bodyLimit` from the route and rely on `limits.fileSize` (the route option is belt-and-braces, not the mechanism).
2. **`createMany({ skipDuplicates: true })` against a partial unique index.** Postgres `ON CONFLICT DO NOTHING` without a target covers partial indexes; if Prisma ever emits a target, the due-soon insert would raise `42P10`. The integration test that reads the unread count twice asserts the dedupe in practice.
3. **dnd-kit droppable id collisions in lane mode.** Two columns with the same status in different lanes must not share a droppable id; `BoardColumn`'s new `droppableId` prop is the single switch. If a lane's `SortableContext` id is not also unique, `@dnd-kit/sortable` mis-resolves neighbours and the drag silently no-ops.
4. **NFR-02 with lanes.** `buildLanes` must be memoised on `[board, group]` and must not create new task objects; if the lane model clones tasks, `React.memo` on `TaskCard` stops working and the 90-card board regresses past 100 ms.
5. **`comment_mentions.position`.** `created_at` is identical for every row inserted in one statement — without `position` the "ordered by first appearance" requirement is untestable and flaky.
6. **E2E and the verification banner.** Freshly signed-up E2E users are unverified, so the banner is present on every `appPage` in the existing 15 specs. It must be a slim, `role="status"` flex child (it does not affect `h-screen`/`overflow-hidden` layout) and must pass axe; if an existing spec asserts on the first heading or a viewport-height element, fix the banner's placement rather than the spec.
