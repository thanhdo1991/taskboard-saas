# Team Task Board (P0)

[![CI](https://github.com/thanhdo1991/taskboard-saas/actions/workflows/ci.yml/badge.svg)](https://github.com/thanhdo1991/taskboard-saas/actions/workflows/ci.yml)

A multi-tenant Team Task Board SaaS implementing FR-01..FR-21: server-side sessions, workspace
roles, single-use invites, projects, a 4-column drag-and-drop board with keyboard moves,
optimistic updates with rollback, inline task editing, labels, comments, search, soft delete with
30-day retention, and an append-only activity log.

**Stack:** Node 22 LTS · npm workspaces · TypeScript 5 · Fastify 5 · Prisma 6 · PostgreSQL 16 ·
React 18 · Vite 5 · MUI 5 + Tailwind 3 (`preflight: false`) · TanStack Query 5 · dnd-kit ·
Vitest + MSW · Playwright + axe-core.

**Docs:** [`docs/PRD.md`](docs/PRD.md) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
[`docs/TASKS.md`](docs/TASKS.md) · [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md)

---

## Quickstart (clone → working board in under 10 minutes)

Prerequisites: **Node 22** (`.nvmrc`), **npm 10+**, **Docker** (PostgreSQL 16 via compose).
There is no SQLite dev path — Postgres is required for partial unique indexes, `pg_trgm`, and
`SELECT … FOR UPDATE` row locks used by the reorder algorithm.

```bash
# 1. Install all workspaces (one install, no per-app installs)
npm install

# 2. Environment (copy the API defaults; DATABASE_URL points at docker-compose postgres)
cp apps/api/.env.example apps/api/.env

# 3. Start PostgreSQL 16 (creates database `ttb` and test database `ttb_test`)
docker compose up -d db

# 4. Generate the Prisma client, apply the initial migration, and seed 200 tasks
npm run db:generate
npm run db:migrate
npm run db:seed

# 5. Start the API (:3001) and web client (:5173) together
npm run dev
```

Open **http://localhost:5173**, sign in with any seeded account below, and open the **General**
project in Acme.

If you prefer separate terminals: `npm run dev:api` and `npm run dev:web`. The Vite dev server
proxies `/api` to `http://localhost:3001` so the session cookie stays first-party.

---

## Seeded accounts

All accounts share the password **`Passw0rd!`**. `npm run db:seed` truncates and re-seeds
deterministically: 6 users, 2 workspaces (Acme, Beta), 3 projects in Acme (General 90,
Website 60, Mobile 50 = 200 tasks), 8 labels, ~40 comments, 2 pending invites, and an activity row.

| Email | Display name | Role in Acme | Role in Beta |
|---|---|---|---|
| `owner@example.com` | Priya Owner | OWNER | OWNER |
| `admin@example.com` | Alex Admin | ADMIN | — |
| `member@example.com` | Linh Member | MEMBER | MEMBER |
| `viewer@example.com` | Victor Viewer | VIEWER | — |
| `dev@example.com` | Dev Nguyen | MEMBER | — |
| `design@example.com` | Mai Design | MEMBER | — |

Sign in as `viewer@example.com` to see the read-only banner and disabled edit controls.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API + Vite dev servers |
| `npm run build` | Builds `@ttb/shared`, `@ttb/api`, `@ttb/web` in order |
| `npm run typecheck` | Builds shared types, then `tsc --noEmit` on api + web |
| `npm run lint` | ESLint 9 flat config across all workspaces |
| `npm run format` | Prettier across all workspaces |
| `npm test` | Unit + component tests (shared 66, api 8, web 25) — no DB required |
| `npm run test:int` | API integration tests via `fastify.inject` against `ttb_test` (requires Postgres) |
| `npm run test:e2e` | Playwright E2E + axe (`webServer` boots api + web; requires Postgres + browsers) |
| `npm run db:generate` | `prisma generate` |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | Deterministic seed (`apps/api/prisma/seed.ts`) |
| `npm run job:purge` | One-shot 30-day soft-delete retention + expired session/window cleanup |

Before running `npm run test:int`: `docker compose up -d db` and ensure `DATABASE_URL_TEST`
(default `postgresql://ttb:ttb@localhost:5432/ttb_test`) is set. Before `npm run test:e2e`:
`npm run db:migrate && npm run db:seed`, then `npx playwright install chromium` on a fresh machine.

---

## NFR-02 measurement procedure (on the 200-task seed)

Targets (PRD NFR-02): board first meaningful paint **< 1.5 s p95** on a throttled 10 Mbps
connection; list endpoints **p95 < 300 ms**; task mutation **p95 < 500 ms**; optimistic UI
**< 100 ms**; 200 tasks per board without visible jank.

1. Start Postgres, run `npm run db:migrate && npm run db:seed`, then `npm run dev`.
2. Sign in as `owner@example.com`, open **Acme → General** (90 tasks) and **Website** (60), and
   note the project board IDs from the URL (`/w/acme/projects/<projectId>/board`).
3. **Board FMP:** in Chrome DevTools → Network, throttle to 10 Mbps, hard-reload the General
   board 10 times and read `first-contentful-paint` / Largest Contentful Paint from the Performance
   panel (or `performance.getEntriesByName('first-contentful-paint')[0].startTime` in the console).
   Report the p95; it must be below 1.5 s.
4. **Board SQL budget:** the board handler issues 4 ordered column scans + 1 `GROUP BY` count;
   `apps/api/tests/board.int.test.ts` counts Prisma `$on('query')` statements and asserts the
   budget (≤ 12 statements including the auth/guard lookups; documented deviation from §8's ≤ 8).
5. **List and mutation p95:** in DevTools Network, collect 20 samples of
   `GET /api/v1/projects/:id/board` and 20 samples of `PATCH /api/v1/tasks/:id` or
   `POST /api/v1/tasks/:id/move` while the board is open; compute p95 of each (`Duration` column).
   List must be < 300 ms and mutations < 500 ms. Confirm the optimistic card appears in < 100 ms
   (it patches the TanStack Query cache synchronously before the request settles).
6. **Jank check:** scroll all four columns of the 200-task seed and confirm smooth scrolling and
   no off-screen card churn (columns render at most `BOARD_PAGE = 50` cards with "Load more").

Record the measured numbers in `docs/IMPLEMENTATION_STATUS.md` when running on a machine with
Postgres. Automated gates that do not need Postgres (`npm run typecheck`, `npm run build`,
`npm test`, `npm run lint`) run on a clean clone immediately after `npm install`.

---

## Implementation notes / intentional deviations

See [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md) for the full 44-task
status table. Key items reconciled against `docs/ARCHITECTURE.md` §2 and §4:

- **Endpoint parity:** all §4.2 endpoints are implemented under `/api/v1`. One additive endpoint,
  `PATCH /auth/me`, backs the profile settings screen (display name, avatar colour, timezone).
- **`memberships.lastVisitedAt`:** added to support FR-06 "remembers last workspace"; sorted by
  it in `GET /auth/me` and `GET /workspaces`.
- **Board SQL budget:** guard chain lookups add statements beyond §8's "≤ 8"; the integration
  test asserts the realistic ≤ 12 statement ceiling.
- **Web shared import:** `@ttb/shared` resolves to `packages/shared/src/index.ts` in Vite/tsconfig
  so ESM-only `fractional-indexing` avoids a CJS interop failure in the browser bundle.
- **Prisma query column:** `tasks.rank` uses `COLLATE "C"` in the hand-tuned SQL migration so
  `ORDER BY rank` matches the base-62 byte order used by `compareRanks` on the client.
