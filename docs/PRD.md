# PRD — Team Task Board SaaS (v1 / MVP)

| Field | Value |
|---|---|
| Project name | `team_task_board` |
| Document | Simple PRD (implementation-ready) |
| Author | Xu (Product Manager) |
| Status | Draft for architecture review |
| Language | English |
| Frontend stack | Vite + React + MUI + Tailwind CSS (fixed) |
| Backend / DB | TBD — owned by Architect (Gao). This PRD states product-level needs only. |
| Original request | "Plan software project architecture and task assignment" → full-stack web app, architecture + task list only (no code), Team Task Board SaaS product. |

---

## 1. Product Overview & Goals

**Team Task Board SaaS** is a multi-tenant web application where a team signs up, creates a workspace, organizes work into projects, and tracks tasks on a Kanban board with four status columns (Todo / In Progress / In Review / Done). Members are invited by email and assigned one of four roles (Owner, Admin, Member, Viewer). Every task carries an assignee, priority, due date and labels; work is discussed in task comments; all data is persisted server-side and attributed to the acting user with timestamps so that boards can be trusted as a record of who changed what, when. v1 is deliberately narrow: one board layout, one assignee per task, no billing — the goal is a credible, secure, fast multi-user core that a real team could adopt on day one.

### Goals (measurable)

| ID | Goal | Measure |
|---|---|---|
| G1 | Fast time-to-value | Median new user reaches a board with ≥3 tasks in **< 5 minutes** from sign-up (usability test, n ≥ 5). |
| G2 | Board feels instant | Board view first meaningful paint **< 1.5 s p95**; drag-and-drop reflects visually in **< 100 ms** (optimistic), persisted in **< 500 ms p95**; rollback + toast on failure. |
| G3 | Trustworthy record | **100%** of create/update/delete operations on tasks and projects carry `createdBy/updatedBy` + timestamps and emit an audit event; **0** unauthorized mutations in permission tests across all four roles. |
| G4 | Board is the primary surface | In a pilot, **≥ 85%** of status changes happen via drag-and-drop on the board, not via the task form. |
| G5 | Accessible & responsive | **WCAG 2.1 AA** for all P0 screens (keyboard-only board operations included); fully functional at **≥ 768 px** width. |

---

## 2. Target Users & Personas

| Persona | Who | Primary jobs-to-be-done |
|---|---|---|
| **Priya — Workspace Owner / Admin** | Operations lead at a 15–30 person agency; buys and administers tools. | "When a new teammate joins, I want to invite them and give them exactly the access they need, so the team can work without me policing permissions." · "When someone leaves, I want to revoke access in one step, so company work stays inside the company." |
| **Marco — Project Manager** | Runs 2–4 concurrent client projects; owns the board. | "When a sprint starts, I want to break work into tasks with owners, priority and due dates, so nothing is ambiguous." · "When I check in, I want to see at a glance what's blocked in review and who's overloaded, so I can rebalance." |
| **Linh — Team Member (designer / developer)** | Spends the day on one project board. | "When I start or finish a piece of work, I want to move the card with one drag, so my status is always current." · "When a requirement is unclear, I want to ask on the task itself, so the context stays with the work." |

*Role note:* **Viewer** is a permission level, not a persona — stakeholders, clients, or auditors who only read.

---

## 3. User Stories

### Epic A — Account & Authentication

- **US-01 Sign up** — As a visitor, I want to create an account with email + password so I can start using the product.
  - [ ] Email is validated for format and uniqueness (case-insensitive); duplicate email shows a clear inline error.
  - [ ] Password minimum 8 characters; strength hint shown; confirmation field matches.
  - [ ] On success: authenticated session created and user lands on "create or select workspace".
  - [ ] Errors are inline, field-specific, and never leak whether an email exists outside sign-up (sign-in uses a generic message).
- **US-02 Sign in / stay signed in** — As a returning user, I want to sign in and stay signed in across reloads so I don't lose my place.
  - [ ] Session survives page reload; expires after 7 days idle; expired session redirects to sign-in preserving the intended destination.
  - [ ] Wrong credentials show one generic message; 5 failures per email/IP within 15 min trigger a temporary lockout notice.
- **US-03 Sign out** — As a user on a shared machine, I want to sign out so no one else can act as me.
  - [ ] Session invalidated server-side; back button does not restore authenticated content.

### Epic B — Workspaces & Membership

- **US-04 Create workspace** — As a new user, I want to create a workspace so my team has its own space.
  - [ ] Creator supplies a name; a unique URL-safe identifier is generated; creator becomes **Owner**.
  - [ ] A default "General" project with an empty board is created so the user is never staring at a blank app.
- **US-05 Invite members** — As an Owner/Admin, I want to invite people by email with a role so access is explicit from the start.
  - [ ] Invite captures email + role; produces a single-use invite link valid 7 days; link is copyable and shown in a "Pending invites" list.
  - [ ] Invitee opening the link can sign up or sign in, then joins the workspace with the assigned role.
  - [ ] Expired/revoked/used links show a clear "invite no longer valid" state.
- **US-06 Switch workspaces** — As a member of multiple workspaces, I want to switch between them so I can work across teams.
  - [ ] Switcher lists only workspaces I belong to, shows my role, remembers the last-used workspace.
- **US-07 Manage members** — As an Owner/Admin, I want to change a member's role or remove them so access stays correct.
  - [ ] Role changes take effect immediately on the member's next request.
  - [ ] Last Owner cannot be demoted or removed; a workspace always has ≥ 1 Owner.
  - [ ] Removing a member unassigns nothing — their tasks remain and are visibly marked "unassigned".

### Epic C — Projects

- **US-08 Create project** — As an Owner/Admin/Member, I want to create a project so work is grouped by initiative.
  - [ ] Name required (≤ 80 chars), description optional, color from a fixed palette.
  - [ ] New project opens on an empty board with the four default columns and an empty-state CTA.
- **US-09 See projects** — As a workspace member, I want a project list with counts so I can pick where to go.
  - [ ] Each card shows name, task count, done count, open/closed indicator.
- **US-10 Archive project** — As an Owner/Admin, I want to archive a finished project so it stops cluttering the list.
  - [ ] Archived projects are hidden from default list, readable, and not editable; restore is possible.

### Epic D — Tasks

- **US-11 Create a task** — As a Member, I want to create a task so work is tracked.
  - [ ] Title required (≤ 140 chars); task lands in Todo (or the column whose "+" was used).
  - [ ] Optional at creation: description, assignee, priority (None/Low/Medium/High/Urgent), due date, labels.
  - [ ] Card appears on the board without a full page reload; task shows human-readable key (e.g. `GEN-12`).
- **US-12 Edit a task** — As a Member, I want to edit any field inline in a task detail drawer so the record stays accurate.
  - [ ] All editable fields save on blur/select with optimistic update and a subtle "Saved" indicator; failures revert and toast.
  - [ ] Description supports plain text with preserved line breaks.
- **US-13 Assign & due date** — As a PM, I want to assign a task and set a due date so ownership and timing are clear.
  - [ ] Assignee picker lists only workspace members; single assignee in v1; "Unassigned" is a valid state.
  - [ ] Overdue tasks show a red date chip on the card; due today shows an amber chip.
- **US-14 Labels** — As a PM, I want colored labels so I can categorize work.
  - [ ] Labels are workspace-scoped (name + color), reusable across projects; a task can hold up to 5 labels.
  - [ ] Label chips are filterable from the board header.
- **US-15 Delete a task** — As an Owner/Admin/Member, I want to delete a task so mistakes can be removed.
  - [ ] Soft delete with a confirmation dialog; task disappears from board, counts and search immediately.

### Epic E — Kanban Board

- **US-16 View board** — As a Member, I want a Kanban board with Todo / In Progress / In Review / Done so status is visible at a glance.
  - [ ] Columns render in fixed order; header shows name + task count; horizontal scroll at narrow widths.
  - [ ] Card shows: key, title, labels, priority chip, assignee avatar, due date, comment count.
  - [ ] Columns lazy-load or paginate beyond 50 cards with a "load more" affordance.
- **US-17 Drag task across columns** — As a Member, I want to drag a card to another column so status updates in one gesture.
  - [ ] Drop updates the card position instantly (optimistic); server persists status + order.
  - [ ] On failure: card animates back, toast says "Couldn't move task — restored", no data loss.
  - [ ] Status change is recorded in the task's activity with actor and timestamp.
  - [ ] Keyboard alternative: focus a card → "Move to…" menu (and `←/→` with modifiers) performs the same transition; screen reader announces "Moved to In Progress".
- **US-18 Reorder within a column** — As a Member, I want to reorder cards so priority order is meaningful.
  - [ ] Order persists per column per user-visible board; concurrent reorders converge to a single consistent order (last write wins is acceptable, no duplicates/ghosts).

### Epic F — Collaboration & Search

- **US-19 Comment on a task** — As a Member, I want to comment so discussion lives next to the work.
  - [ ] Comments are chronological, show author + relative time, max 5,000 chars.
  - [ ] Comment count on the card increments; commenting is available to Owner/Admin/Member, not Viewer.
- **US-20 Filter the board** — As a PM, I want to filter by assignee, priority, label and due date so I can focus.
  - [ ] Filters combine with AND across types, OR within a type; active filters shown as removable chips; result count shown; "Clear all".
- **US-21 Search tasks** — As a Member, I want to search task titles/descriptions within a workspace so I can find things fast.
  - [ ] Case-insensitive substring match; results show project + status; clicking opens the task drawer in context.

### Epic G — Permissions

- **US-22 Role-based access** — As an Owner, I want each role to be limited to what it should do so the board is safe to share.

| Capability | Owner | Admin | Member | Viewer |
|---|:--:|:--:|:--:|:--:|
| Workspace settings, delete workspace, transfer ownership | ✅ | — | — | — |
| Invite / revoke invite / change role / remove member | ✅ | ✅ (not Owner) | — | — |
| Create project | ✅ | ✅ | ✅ | — |
| Edit / archive / delete project | ✅ | ✅ | — | — |
| Create, edit, delete, move tasks; comment | ✅ | ✅ | ✅ | — |
| View board, task, comments, activity | ✅ | ✅ | ✅ | ✅ |

  - [ ] Enforcement is server-side on every endpoint; UI additionally hides/disables what the role cannot do and shows a read-only banner for Viewers.
  - [ ] Cross-workspace access is impossible: requests scoped to a workspace the user doesn't belong to return "not found", not "forbidden".

---

## 4. Requirements Backlog

### Functional Requirements

| ID | Priority | Requirement | Acceptance notes |
|---|---|-------------|------------------|
| FR-01 | P0 | Email + password sign-up and sign-in; session persists across reloads, 7-day idle expiry. | Password hashed server-side; no plaintext ever stored or logged. |
| FR-02 | P0 | Sign-out invalidates the session server-side. | Replayed old session token is rejected. |
| FR-03 | P0 | Create workspace; creator is Owner; unique URL-safe identifier. | Duplicate names allowed, duplicate identifiers not. |
| FR-04 | P0 | Email invite with role → single-use link, 7-day expiry, Pending invites list, revoke. | Token stored hashed; reused/expired token shows a distinct message. |
| FR-05 | P0 | Accept invite to join workspace with the assigned role. | Works whether invitee is new or existing user. |
| FR-06 | P0 | Workspace switcher limited to my memberships. | Remembers last workspace. |
| FR-07 | P0 | Members list with role management; last Owner protected. | Removing a member leaves their tasks unassigned. |
| FR-08 | P0 | Projects: create (name, description, color), list with counts, edit, archive/restore. | Archive is reversible and read-only. |
| FR-09 | P0 | Tasks: create with title; optional description, assignee, priority, due date, labels. | Task key auto-generated per project. |
| FR-10 | P0 | Task detail drawer with inline edit of every field, optimistic save + revert on error. | Saved-state indicator; no full-page reload. |
| FR-11 | P0 | Fixed four statuses Todo / In Progress / In Review / Done, ordered. | Status is always one of the four. |
| FR-12 | P0 | Kanban board: cards with key, title, labels, priority, assignee, due date, comment count; column counts; per-column quick add. | Columns render empty state with CTA. |
| FR-13 | P0 | Drag-and-drop between and within columns, optimistic update, persist status + order, rollback + toast on failure. | Keyboard-accessible equivalent required (FR-14). |
| FR-14 | P0 | Keyboard-accessible status change ("Move to…" menu, `←/→` with modifier) with screen-reader announcement. | Board is fully operable without a mouse. |
| FR-15 | P0 | Workspace-scoped labels (name + color); up to 5 per task. | Deleting a label detaches it from tasks. |
| FR-16 | P0 | Task comments (plain text, chronological, author + relative time). | Viewer cannot comment. |
| FR-17 | P0 | Board filters: assignee, priority, label, due date; combinable; clearable. | Result count reflects filters. |
| FR-18 | P0 | Workspace task search on title + description. | Results link back to project + task. |
| FR-19 | P0 | Soft-delete tasks with confirmation; excluded from board, counts, search. | Recoverable by admin within 30 days (data retained). |
| FR-20 | P0 | Role model Owner/Admin/Member/Viewer enforced server-side on every endpoint; UI reflects it. | Cross-workspace access returns "not found". |
| FR-21 | P0 | Audit fields (`createdBy/At`, `updatedBy/At`) on all user-facing records + append-only activity events for task/project/membership changes. | Activity data survives task deletion. |
| FR-22 | P1 | Password reset via email link (single-use, 30-min expiry). | Generic response regardless of email existence. |
| FR-23 | P1 | Email verification on sign-up; unverified users are prompted but not blocked from their own workspace. | Resend available. |
| FR-24 | P1 | In-app notification center (assigned to me, commented on my task, mentioned, due soon). | Unread badge; mark-as-read. |
| FR-25 | P1 | @mention in comments (members only) → notification. | Mention picker filters workspace members. |
| FR-26 | P1 | Activity feed per task (drawer) and per project. | Human-readable sentences, newest first. |
| FR-27 | P1 | Task attachments (images, PDF, common docs), ≤ 10 MB/file, ≤ 10 per task. | Stored outside DB; virus/type checks; download requires auth. |
| FR-28 | P1 | WIP limits per column with visual warning when exceeded. | Soft limit — warns, does not block. |
| FR-29 | P1 | Board swimlanes grouped by assignee or priority. | Combines with filters. |
| FR-30 | P1 | Keyboard shortcuts: `N` new task, `/` search, `?` shortcut help. | Disabled while typing in inputs. |
| FR-31 | P1 | Task list (table) view per project as an alternative to the board. | Same filters; sortable by due date/priority. |
| FR-32 | P1 | Board auto-refresh via polling (≤ 30 s) so teammates' changes appear without reload. | No visible flicker; paused when tab hidden. |
| FR-33 | P1 | Comment edit/delete by author (soft delete keeps "comment deleted" placeholder). | Admin can delete any comment. |
| FR-34 | P1 | Workspace & profile settings: display name, avatar initials/color, timezone. | Timezone drives due-date display. |
| FR-35 | P2 | Real-time presence and live board sync (WebSocket/SSE): avatars of who is viewing, cards move live. | Degrades to P1 polling if socket drops. |
| FR-36 | P2 | Automation rules ("when status → In Review, assign reviewer", "when due date passes, flag overdue"). | Rule builder limited to a fixed trigger/action set. |
| FR-37 | P2 | Public read-only share link per board (revocable, optional password). | No write access; no member data beyond display name. |
| FR-38 | P2 | Integrations: Slack/webhook notifications, calendar export (ICS). | Outbound webhooks signed. |
| FR-39 | P2 | Multiple assignees per task; subtasks/checklists; custom statuses and columns per project. | Requires data-model change — flagged for architect. |
| FR-40 | P2 | Data export (workspace JSON/CSV) and account deletion (GDPR). | Self-service, async job with download link. |

### Non-Functional Requirements

| ID | Priority | Requirement | Acceptance notes |
|---|---|-------------|------------------|
| NFR-01 | P0 | **Security:** TLS everywhere; passwords hashed with a modern memory-hard KDF; sessions in httpOnly, SameSite cookies (or equivalent non-readable storage); CSRF protection on state-changing requests; auth endpoints rate-limited (10 req/min/IP, 5 failed logins/15 min/account); all inputs validated server-side; authorization checked per object, not just per route; no secrets in client bundle. | OWASP Top 10 walkthrough in review; auth tests included. |
| NFR-02 | P0 | **Performance:** board first meaningful paint < 1.5 s p95 on a 10 Mbps connection; list endpoints p95 < 300 ms; task mutation p95 < 500 ms; optimistic UI < 100 ms; 200 tasks per board and 50 members per workspace without visible jank. | Measured on seeded dataset, not empty DB. |
| NFR-03 | P0 | **Accessibility:** WCAG 2.1 AA — full keyboard operation (incl. moving cards), visible focus, 4.5:1 text contrast, semantic landmarks, labeled form fields, `aria-live` for async results, dialogs trap focus and restore it. | Automated axe pass on P0 screens + manual keyboard run-through. |
| NFR-04 | P0 | **Responsive:** full functionality ≥ 768 px (tablet landscape/portrait); 375–767 px usable for reading tasks and commenting, board horizontally scrollable. | No horizontal page overflow at 768 px. |
| NFR-05 | P0 | **Data integrity:** optimistic updates always reconcile or roll back; no silent write loss; soft-deleted records retained 30 days; concurrent reorder never produces duplicate or lost tasks. | Conflict test with two sessions on one board. |
| NFR-06 | P1 | **i18n-ready:** all user-facing strings externalized (no concatenation), locale-aware date/number formatting, English (US) shipped first, timezone-aware due dates. | No hard-coded copy in components. |
| NFR-07 | P1 | **Observability:** structured request logs with correlation id, error tracking, audit events queryable by workspace. | Logs exclude passwords, tokens, comment bodies. |
| NFR-08 | P1 | **Browser support:** last 2 versions of Chrome, Edge, Firefox, Safari; iOS Safari 16+. | Drag-and-drop verified on touch. |
| NFR-09 | P2 | **Scalability:** horizontal scaling of app tier; no in-memory session state; DB indexes on workspace/project/status lookups. | Load test at 10× pilot size. |
| NFR-10 | P2 | **Backup & recovery:** daily automated backups, documented restore drill, RPO ≤ 24 h / RTO ≤ 4 h. | Restore rehearsal recorded. |

---

## 5. Key User Flows

**Flow 1 — Sign up → workspace → project → task → drag → comment (happy path, first session)**
1. Visitor opens the app, lands on Sign in, chooses "Create account"; enters email + password → authenticated.
2. No workspace exists → "Create your workspace"; enters name → Owner membership created; default "General" project with empty board opens.
3. On the board, clicks "+ Add task" in **Todo**, types a title, presses Enter → card appears with key `GEN-1`.
4. Opens the card (drawer) → sets assignee, priority, due date, adds a label → each saves inline with a "Saved" indicator.
5. Drags the card from **Todo** to **In Progress** → card moves instantly; toast-free success; reload shows it persisted; activity records "moved to In Progress".
6. Opens the card again, types a comment, posts → comment appears with author + "just now"; card comment count becomes 1.

**Flow 2 — Invite member → assign task**
1. Owner opens **Workspace settings → Members**, clicks "Invite member", enters email, selects role **Member**, clicks "Create invite link".
2. Owner copies the link and sends it out of band; invite appears in "Pending invites" with expiry date.
3. Invitee opens the link → signs up (or signs in) → sees "You've been invited to Acme as Member" → accepts → lands on Acme's project list.
4. Owner (or invitee) opens a task → Assignee picker now lists the new member → selects them → card avatar updates on the board.
5. New member opens the same board and can move cards and comment; a **Viewer** invitee in the same workspace sees the same board read-only with a banner and no "+ Add task".

**Flow 3 — Failure path: drag fails**
1. Member drags a card from **In Review** to **Done** while offline / server rejects.
2. Card animates back to **In Review**; toast: "Couldn't move task — restored."
3. Task detail still shows the original status; a retry works once connectivity returns; no duplicate cards.

---

## 6. Information Architecture & UI Outline

**Shell:** persistent left rail / top bar with workspace switcher, project list, and user menu; content area renders the active screen. **MUI** provides accessible primitives (dialogs, menus, select/autocomplete, tabs, snackbars, focus management); **Tailwind** provides layout, spacing, typography, and board-specific styling. One theme token source so both stay visually consistent.

| # | Screen | Key components | Empty / Loading / Error states |
|---|---|---|---|
| S1 | Sign in | Email + password form, "Create account" link, inline field errors, submit button with pending state | Loading: button spinner · Error: generic credential banner + per-field errors |
| S2 | Sign up | Email, password + strength hint, confirm password, terms note | Error: duplicate-email inline message · Success: redirect to workspace creation |
| S3 | Forgot / Reset password (P1) | Email form; new-password form | Generic "if that email exists…" confirmation |
| S4 | Accept invite | Invite summary (workspace, role, inviter), Accept / Decline, sign-in/sign-up inline if unauthenticated | Expired/used/revoked: dedicated "invite no longer valid" state with CTA to dashboard |
| S5 | Workspace onboarding | Single-field "Name your workspace" + preview of what happens next | Submit pending · Error inline |
| S6 | Workspace switcher (overlay) | List of memberships with role chips, "Create workspace" | Empty: "No other workspaces" |
| S7 | Project list | Header with workspace name, project cards (name, color, task count, done count, archived badge), "New project" button, archived toggle | Empty: illustration + "Create your first project" · Loading: skeleton cards · Error: retry panel |
| S8 | Create/Edit project dialog | Name, description, color swatches | Validation inline |
| S9 | **Board view** (primary) | Board header: project name, view toggle (Board/List, List = P1), filter bar (assignee, priority, label, due), search field, "New task" · Columns: header (name, count, WIP chip P1), card list, "+ Add task" · Card: key, title, label chips, priority chip, avatar, due chip, comment count, overflow menu (Move to…, Open, Delete) · Drag overlay | Empty project: per-column empty CTA + onboarding hint · Loading: column skeletons · No filter results: "No tasks match" + Clear filters · Error: board-level retry with last-good cache if available · Move failure: card rollback + snackbar |
| S10 | Task detail drawer | Title (inline edit), description, status select, assignee picker, priority select, due date picker, labels multi-select, comment thread + composer, activity section (P1), delete action, close button | Loading: skeleton fields · Error: field-level revert + toast · No comments: "No comments yet" |
| S11 | Task list view (P1) | Table: key, title, assignee, priority, due, labels, status; sortable columns; same filters | Empty: mirror of board empty state |
| S12 | Workspace settings → Members | Member table (name, email, role select, joined date, remove), Pending invites (email, role, expiry, revoke, copy link), "Invite member" dialog | Empty invites: explanatory text · Removing last Owner: disabled with tooltip · Error: toast + row restored |
| S13 | Workspace settings → General | Workspace name, description, danger zone (delete workspace — Owner only, typed confirmation) | Confirmation dialog with workspace name echo |
| S14 | Profile settings | Display name, avatar initials/color, timezone, change password (P1), sign out | Saved indicator · Error inline |
| S15 | Notifications (P1) | Bell with unread count, list of notifications grouped by day, mark-all-read | Empty: "You're all caught up" |
| S16 | Search results (P1, or S9 overlay for P0) | Result rows: key, title, project, status, assignee; highlights match | Empty: "No tasks found for '<q>'" |

**Global states & patterns:** route-level loading skeletons (never blank screens); a single toast/snackbar queue for optimistic failures; destructive actions always confirmed; Viewer role shows a persistent "Read-only" banner on board and task drawer; 403/404 collapse to one "not found" page for non-members; offline/network loss banner.

---

## 7. Data Entities (product-level)

| Entity | What it is | Key attributes | Relationships |
|---|---|---|---|
| **User** | A person with a login, global across workspaces. | email (unique), password credential (hashed), display name, avatar color/initials, timezone, email-verified flag, created/last-seen timestamps | Has many **Memberships**; authors many **Comments**, **Tasks**, **ActivityLog** entries |
| **Workspace** | The tenant boundary; everything is scoped to one. | name, URL-safe identifier (unique), description, created by, created/updated timestamps, archived flag | Has many **Memberships**, **Projects**, **Labels**, **Invites**; owns all tasks transitively |
| **Membership** | Joins a User to a Workspace with exactly one role. | role (Owner/Admin/Member/Viewer), joined at, invited by | Unique per (User, Workspace); at least one Owner per workspace enforced |
| **Invite** | A pending offer of membership. | email, role, hashed token, expires at, status (pending/accepted/revoked/expired), invited by | Belongs to Workspace; on acceptance creates a Membership |
| **Project** | A container of tasks inside a workspace, with its own board. | name, description, color, task key prefix (e.g. `GEN`), next key number, archived flag, created/updated by + timestamps | Belongs to Workspace; has many **Tasks** |
| **Task** | The unit of work. | key (prefix-number, unique per workspace), title, description, status (one of four, ordered), priority (None/Low/Medium/High/Urgent), due date, assignee (nullable), position within its status column, comment count, created/updated by + timestamps, deleted-at (soft delete) | Belongs to Project; references one assignee User; has many **Comments**; many-to-many with **Labels**; has many **ActivityLog** entries |
| **Comment** | A discussion message on a task. | body (plain text), author, created/edited timestamps, deleted flag | Belongs to Task and User; author may edit/delete own |
| **Label** | A workspace-scoped, colored tag. | name (unique per workspace), color | Belongs to Workspace; attached to many Tasks |
| **ActivityLog** | Append-only, human-readable record of a change. | actor, workspace, project, task (nullable), verb (created/updated/moved/commented/member.added/…), field-level change summary, timestamp | Scoped to Workspace; references User; survives task deletion; never updated or deleted by users |

**Rules that matter at product level:** all queries are filtered by workspace membership; task ordering is `(status, position)` within a project; deleting a workspace cascades to its projects/tasks/comments/labels/invites; deleting a user is a P2 concern (anonymize, keep activity attribution as "former member").

---

## 8. Out of Scope for v1

- Billing, plans, trials, seat counting, or any payment flow.
- Custom workflows: user-defined statuses/columns, custom fields, task types, epics/milestones.
- Multiple assignees, subtasks/checklists, task dependencies, recurring tasks, time tracking, estimates/story points.
- Gantt, timeline, calendar views, or dashboards/analytics beyond project counts.
- Real-time presence, live cursors, WebSocket push (v1 = polling at P1), offline mode / PWA.
- Automation rules, public share links, third-party integrations, mobile apps, native notifications.
- Project-level or per-board membership (all workspace members see all projects in v1).
- SSO/SAML, SCIM, 2FA, organization-level admin console, audit export UI.
- File storage for avatars (initials/color only), rich-text/markdown comments, comment threading.
- Cross-workspace search or global command palette.
- Email deliverability guarantees beyond transactional invite/reset (P1).

---

## 9. Open Questions / Assumptions

| # | Question | Recommended assumption (proceed unless overruled) |
|---|---|---|
| Q1 | One assignee per task, or several? | **One assignee** (`assignee` is a single nullable reference). Cards stay readable and the data model stays simple; multi-assignee is P2 (FR-39). |
| Q2 | Are the four columns fixed, or configurable per project? | **Fixed four in v1**, but store status as an ordered enum-like value so custom columns later don't require data migration. |
| Q3 | Is access per workspace or per project? | **Workspace-wide in v1** — every member sees every project; project-level permissions deferred. |
| Q4 | Do we ship billing/plans in v1? | **No** — single free tier, no seat limits enforced. Pricing is a post-MVP decision. |
| Q5 | How is "real-time-ish" collaboration delivered in v1? | **Polling ≤ 30 s (P1)** on the active board; true push (presence/live moves) is P2 and must degrade to polling. |
| Q6 | Is email infrastructure available for invites/reset? | **Assume transactional email is available behind an abstraction**; invite links are always copyable from the UI so the product works even if email fails. Email verification and password reset are P1, not MVP blockers. |
