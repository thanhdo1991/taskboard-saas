import { addDaysToDateOnly, todayInTimezone } from '@ttb/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { purgeSoftDeleted } from '../src/jobs/purgeSoftDeleted';
import {
  API,
  addMember,
  createTaskFor,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestContext,
  type TestUser,
  type WorkspaceBundle,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/**
 * FR-24 — the notification centre. Requires PostgreSQL.
 *
 * The assertions mirror ARCHITECTURE-P2 §9.2: transactional fan-out (a rolled-back mutation
 * leaves nothing behind), self-suppression, `MENTIONED` superseding `COMMENT_ON_MY_TASK`,
 * lazy `DUE_SOON` in the caller's timezone (D6), the visibility filter for soft-deleted
 * tasks (D9), and the 90-day retention in `purgeSoftDeleted`.
 */

interface WireNotification {
  id: string;
  type: string;
  actor: { id: string; displayName: string; avatarColor: string } | null;
  taskId: string | null;
  taskKey: string | null;
  taskTitle: string | null;
  projectId: string | null;
  projectName: string | null;
  commentId: string | null;
  readAt: string | null;
  createdAt: string;
}

interface WirePage {
  data: WireNotification[];
  page: { nextCursor: string | null; limit: number };
}

const HCM = 'Asia/Ho_Chi_Minh';

describe('notifications (FR-24)', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let member: TestUser;
  let workspace: WorkspaceBundle;
  let taskId: string;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com', undefined, 'Owner One');
    workspace = await createWorkspaceFor(owner, 'Acme');
    member = await addMember(ctx, owner, workspace.workspace.id, 'mai@example.com', 'MEMBER');
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Subject task' });
    taskId = task.id;
  });

  function notificationsUrl(target: WorkspaceBundle = workspace): string {
    return `${API}/workspaces/${target.workspace.id}/notifications`;
  }

  async function listFor(
    user: TestUser,
    query = '',
    target: WorkspaceBundle = workspace,
  ): Promise<WirePage> {
    const response = await user.client.get(`${notificationsUrl(target)}${query}`);
    expect(response.statusCode, response.body).toBe(200);
    return user.client.json<WirePage>(response);
  }

  async function unreadFor(user: TestUser, target: WorkspaceBundle = workspace): Promise<number> {
    const response = await user.client.get(`${notificationsUrl(target)}/unread-count`);
    expect(response.statusCode, response.body).toBe(200);
    return user.client.json<{ data: { unreadCount: number } }>(response).data.unreadCount;
  }

  function rowsOf(user: TestUser) {
    return ctx.prisma.notification.findMany({
      where: { userId: user.userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  function dueSoonRowsOf(user: TestUser) {
    return ctx.prisma.notification.findMany({
      where: { userId: user.userId, type: 'DUE_SOON' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async function setTimezone(user: TestUser, timezone: string): Promise<void> {
    const response = await user.client.patch(`${API}/auth/me`, { timezone });
    expect(response.statusCode, response.body).toBe(200);
  }

  // -------------------------------------------------------------------------
  describe('assignment fan-out', () => {
    it('notifies the assignee on create with actor, task and project context', async () => {
      const created = await createTaskFor(owner, workspace.project.id, {
        title: 'Write the release notes',
        assigneeId: member.userId,
      });

      const page = await listFor(member);
      expect(page.data).toHaveLength(1);
      const notification = page.data[0]!;
      expect(notification.type).toBe('ASSIGNED');
      expect(notification.actor).toEqual({
        id: owner.userId,
        displayName: 'Owner One',
        avatarColor: expect.any(String),
      });
      expect(notification.taskId).toBe(created.id);
      expect(notification.taskKey).toBe(created.key);
      expect(notification.taskTitle).toBe('Write the release notes');
      expect(notification.projectId).toBe(workspace.project.id);
      expect(notification.projectName).toBe(workspace.project.name);
      expect(notification.commentId).toBeNull();
      expect(notification.readAt).toBeNull();
      expect(await unreadFor(member)).toBe(1);
    });

    it('notifies only the new assignee on reassignment and keeps the historical row', async () => {
      const admin = await addMember(ctx, owner, workspace.workspace.id, 'ada@example.com', 'ADMIN');
      const created = await createTaskFor(owner, workspace.project.id, {
        title: 'Hand over',
        assigneeId: member.userId,
      });
      expect(await rowsOf(member)).toHaveLength(1);

      const reassign = await owner.client.patch(`${API}/tasks/${created.id}`, {
        assigneeId: admin.userId,
      });
      expect(reassign.statusCode).toBe(200);

      // The previous assignee keeps the historical row; only one new row is written.
      expect(await rowsOf(member)).toHaveLength(1);
      const adminRows = await rowsOf(admin);
      expect(adminRows).toHaveLength(1);
      expect(adminRows[0]!.type).toBe('ASSIGNED');
      expect(adminRows[0]!.taskId).toBe(created.id);
      expect(adminRows[0]!.actorId).toBe(owner.userId);
    });

    it('creates nothing when the task is unassigned', async () => {
      const created = await createTaskFor(owner, workspace.project.id, {
        title: 'Unassign me',
        assigneeId: member.userId,
      });
      const before = await ctx.prisma.notification.count();

      const unassign = await owner.client.patch(`${API}/tasks/${created.id}`, { assigneeId: null });
      expect(unassign.statusCode).toBe(200);
      expect(await ctx.prisma.notification.count()).toBe(before);
    });

    it('suppresses a self-assignment', async () => {
      const selfAssigned = await member.client.post(
        `${API}/projects/${workspace.project.id}/tasks`,
        { title: 'My own task', assigneeId: member.userId },
      );
      expect(selfAssigned.statusCode).toBe(201);
      expect(await rowsOf(member)).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  describe('comment fan-out', () => {
    it('notifies the assignee of a new comment and nobody when the task has no assignee', async () => {
      const first = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
        body: 'No assignee yet',
      });
      expect(first.statusCode).toBe(201);
      expect(await ctx.prisma.notification.count()).toBe(0);

      const assign = await owner.client.patch(`${API}/tasks/${taskId}`, {
        assigneeId: member.userId,
      });
      expect(assign.statusCode).toBe(200);
      expect((await rowsOf(member)).map((row) => row.type)).toEqual(['ASSIGNED']);

      const comment = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
        body: 'Please take a look',
      });
      expect(comment.statusCode).toBe(201);
      const commentId = owner.client.json<{ data: { comment: { id: string } } }>(comment).data.comment
        .id;

      const rows = await rowsOf(member);
      expect(rows.map((row) => row.type)).toEqual(['ASSIGNED', 'COMMENT_ON_MY_TASK']);
      expect(rows[1]!.commentId).toBe(commentId);
      expect(rows[1]!.actorId).toBe(owner.userId);
      expect(rows[1]!.taskId).toBe(taskId);
    });

    it('never notifies the author about their own comment on their own task', async () => {
      await owner.client.patch(`${API}/tasks/${taskId}`, { assigneeId: member.userId });
      const before = await rowsOf(member);

      const own = await member.client.post(`${API}/tasks/${taskId}/comments`, {
        body: 'Talking to myself',
      });
      expect(own.statusCode).toBe(201);
      expect(await rowsOf(member)).toHaveLength(before.length);
    });

    it('lets MENTIONED supersede COMMENT_ON_MY_TASK for the same recipient', async () => {
      await owner.client.patch(`${API}/tasks/${taskId}`, { assigneeId: member.userId });
      const before = await rowsOf(member);

      const comment = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
        body: '@mai can you confirm?',
      });
      expect(comment.statusCode).toBe(201);
      const commentId = owner.client.json<{ data: { comment: { id: string } } }>(comment).data.comment
        .id;

      const rows = await rowsOf(member);
      // Exactly one new row — not one MENTIONED plus one COMMENT_ON_MY_TASK.
      expect(rows).toHaveLength(before.length + 1);
      const latest = rows[rows.length - 1]!;
      expect(latest.type).toBe('MENTIONED');
      expect(latest.commentId).toBe(commentId);
      expect(latest.actorId).toBe(owner.userId);
    });
  });

  // -------------------------------------------------------------------------
  describe('failed mutations leave no notification', () => {
    it('writes nothing when the task create is rejected (409 on an archived project)', async () => {
      const archive = await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
      expect(archive.statusCode).toBe(200);

      const rejected = await owner.client.post(
        `${API}/projects/${workspace.project.id}/tasks`,
        { title: 'Blocked', assigneeId: member.userId },
      );
      expect(rejected.statusCode).toBe(409);
      expect(owner.client.json<{ error: { code: string } }>(rejected).error.code).toBe(
        'PROJECT_ARCHIVED',
      );
      expect(await ctx.prisma.notification.count()).toBe(0);
    });

    it('writes nothing when a Viewer comment is rejected (403)', async () => {
      const viewer = await addMember(ctx, owner, workspace.workspace.id, 'vera@example.com', 'VIEWER');
      await owner.client.patch(`${API}/tasks/${taskId}`, { assigneeId: viewer.userId });
      const before = await ctx.prisma.notification.count();

      const rejected = await viewer.client.post(`${API}/tasks/${taskId}/comments`, {
        body: '@mai nope',
      });
      expect(rejected.statusCode).toBe(403);
      expect(await ctx.prisma.notification.count()).toBe(before);
    });
  });

  // -------------------------------------------------------------------------
  describe('lazy DUE_SOON (D6)', () => {
    it('creates rows for today and tomorrow in the caller timezone and dedupes consecutive reads', async () => {
      await setTimezone(member, HCM);
      const today = todayInTimezone(HCM);

      const dueToday = await createTaskFor(owner, workspace.project.id, {
        title: 'Due today',
        assigneeId: member.userId,
        dueDate: today,
      });
      const dueTomorrow = await createTaskFor(owner, workspace.project.id, {
        title: 'Due tomorrow',
        assigneeId: member.userId,
        dueDate: addDaysToDateOnly(today, 1),
      });
      await createTaskFor(owner, workspace.project.id, {
        title: 'Due yesterday',
        assigneeId: member.userId,
        dueDate: addDaysToDateOnly(today, -1),
      });
      await createTaskFor(owner, workspace.project.id, {
        title: 'Due in three days',
        assigneeId: member.userId,
        dueDate: addDaysToDateOnly(today, 3),
      });

      // Nothing exists until somebody reads (that is what "lazy" means).
      expect(await dueSoonRowsOf(member)).toHaveLength(0);

      const page = await listFor(member, '?limit=50');
      const dueSoon = await dueSoonRowsOf(member);
      expect(dueSoon.map((row) => row.taskId).sort()).toEqual([dueToday.id, dueTomorrow.id].sort());
      expect(dueSoon.every((row) => row.actorId === null)).toBe(true);
      expect(dueSoon.every((row) => row.dedupeKey?.startsWith('due_soon:'))).toBe(true);
      expect(page.data.filter((item) => item.type === 'DUE_SOON')).toHaveLength(2);

      // Two more consecutive reads must not duplicate anything (partial unique index).
      await listFor(member, '?limit=50');
      await unreadFor(member);
      expect(await dueSoonRowsOf(member)).toHaveLength(2);
    });

    it('creates a new row when the due date moves', async () => {
      await setTimezone(member, HCM);
      const today = todayInTimezone(HCM);
      const task = await createTaskFor(owner, workspace.project.id, {
        title: 'Slipping',
        assigneeId: member.userId,
        dueDate: today,
      });

      await listFor(member);
      expect(await dueSoonRowsOf(member)).toHaveLength(1);

      const moved = await owner.client.patch(`${API}/tasks/${task.id}`, {
        dueDate: addDaysToDateOnly(today, 1),
      });
      expect(moved.statusCode).toBe(200);

      await listFor(member);
      const rows = await dueSoonRowsOf(member);
      expect(rows).toHaveLength(2);
      expect(new Set(rows.map((row) => row.dedupeKey)).size).toBe(2);
    });

    it('creates no row for a DONE task or a soft-deleted task', async () => {
      await setTimezone(member, HCM);
      const today = todayInTimezone(HCM);

      await createTaskFor(owner, workspace.project.id, {
        title: 'Already done',
        assigneeId: member.userId,
        dueDate: today,
        status: 'DONE',
      });
      const deleted = await createTaskFor(owner, workspace.project.id, {
        title: 'Deleted soon',
        assigneeId: member.userId,
        dueDate: today,
      });
      const removal = await owner.client.delete(`${API}/tasks/${deleted.id}`);
      expect(removal.statusCode).toBe(204);

      await listFor(member, '?limit=50');
      expect(await dueSoonRowsOf(member)).toHaveLength(0);
    });

    it('caps one read at 50 due-soon rows', async () => {
      await setTimezone(member, HCM);
      const today = todayInTimezone(HCM);
      for (let index = 0; index < 60; index += 1) {
        await createTaskFor(owner, workspace.project.id, {
          title: `Bulk ${index}`,
          assigneeId: member.userId,
          dueDate: today,
        });
      }

      const page = await listFor(member, '?limit=50');
      expect(page.page.limit).toBe(50);
      expect(page.data.length).toBeLessThanOrEqual(50);
      expect(await dueSoonRowsOf(member)).toHaveLength(50);
    });

    it('uses the caller timezone rather than UTC for the today/tomorrow window', async () => {
      await setTimezone(member, HCM);
      const hcmToday = todayInTimezone(HCM);
      const utcToday = todayInTimezone('UTC');
      // Asia/Ho_Chi_Minh is UTC+7, so `hcmToday` is either `utcToday` or `utcToday + 1`.
      const hcmAhead = hcmToday !== utcToday;

      const localToday = await createTaskFor(owner, workspace.project.id, {
        title: 'Today in HCM',
        assigneeId: member.userId,
        dueDate: hcmToday,
      });
      const utcTodayTask = await createTaskFor(owner, workspace.project.id, {
        title: 'Today in UTC',
        assigneeId: member.userId,
        dueDate: utcToday,
      });
      const utcPlusTwo = await createTaskFor(owner, workspace.project.id, {
        title: 'Two days out in UTC',
        assigneeId: member.userId,
        dueDate: addDaysToDateOnly(utcToday, 2),
      });

      await listFor(member, '?limit=50');
      const taskIds = new Set((await dueSoonRowsOf(member)).map((row) => row.taskId));

      expect(taskIds.has(localToday.id)).toBe(true);
      // A UTC-based implementation would get both of these wrong.
      expect(taskIds.has(utcTodayTask.id)).toBe(!hcmAhead);
      expect(taskIds.has(utcPlusTwo.id)).toBe(hcmAhead);
    });
  });

  // -------------------------------------------------------------------------
  describe('read model', () => {
    it('hides rows whose task is soft-deleted but keeps them in the table', async () => {
      const created = await createTaskFor(owner, workspace.project.id, {
        title: 'Delete me',
        assigneeId: member.userId,
      });
      expect((await listFor(member)).data).toHaveLength(1);

      const removal = await owner.client.delete(`${API}/tasks/${created.id}`);
      expect(removal.statusCode).toBe(204);

      expect((await listFor(member)).data).toHaveLength(0);
      expect(await unreadFor(member)).toBe(0);
      expect(await ctx.prisma.notification.count({ where: { taskId: created.id } })).toBe(1);

      // Restoring the task brings the row back (D9: hidden, never deleted).
      const restore = await owner.client.post(`${API}/tasks/${created.id}/restore`);
      expect(restore.statusCode).toBe(200);
      const restored = await listFor(member);
      expect(restored.data).toHaveLength(1);
      expect(restored.data[0]!.taskId).toBe(created.id);
    });

    it('keeps unread-count in step with the list and makes mark-read idempotent', async () => {
      await createTaskFor(owner, workspace.project.id, { title: 'One', assigneeId: member.userId });
      await createTaskFor(owner, workspace.project.id, { title: 'Two', assigneeId: member.userId });

      expect(await unreadFor(member)).toBe(2);
      const page = await listFor(member);
      expect(page.data.filter((item) => item.readAt === null)).toHaveLength(2);

      const target = page.data[0]!;
      const mark = await member.client.patch(`${notificationsUrl()}/${target.id}/read`);
      expect(mark.statusCode).toBe(204);
      expect(await unreadFor(member)).toBe(1);

      const firstReadAt = (
        await ctx.prisma.notification.findUniqueOrThrow({ where: { id: target.id } })
      ).readAt;
      expect(firstReadAt).not.toBeNull();

      // Marking the same row again is still a 204 and does not move `readAt`.
      const again = await member.client.patch(`${notificationsUrl()}/${target.id}/read`);
      expect(again.statusCode).toBe(204);
      const secondReadAt = (
        await ctx.prisma.notification.findUniqueOrThrow({ where: { id: target.id } })
      ).readAt;
      expect(secondReadAt?.toISOString()).toBe(firstReadAt?.toISOString());
      expect(await unreadFor(member)).toBe(1);
    });

    it('answers 404 for a foreign, other-workspace or unknown notification id', async () => {
      await createTaskFor(owner, workspace.project.id, { title: 'Mine', assigneeId: member.userId });
      const mine = (await rowsOf(member))[0]!;

      // Another member of the same workspace cannot mark it read.
      const admin = await addMember(ctx, owner, workspace.workspace.id, 'ada@example.com', 'ADMIN');
      const foreign = await admin.client.patch(`${notificationsUrl()}/${mine.id}/read`);
      expect(foreign.statusCode).toBe(404);
      expect(admin.client.json<{ error: { code: string } }>(foreign).error.code).toBe('NOT_FOUND');

      // An id that belongs to the caller but to a different workspace.
      const other = await createWorkspaceFor(member, 'Member own workspace');
      const otherTask = await createTaskFor(member, other.project.id, { title: 'Elsewhere' });
      const elsewhere = await ctx.prisma.notification.create({
        data: {
          workspaceId: other.workspace.id,
          userId: member.userId,
          actorId: owner.userId,
          type: 'ASSIGNED',
          taskId: otherTask.id,
          projectId: other.project.id,
        },
      });
      const crossWorkspace = await member.client.patch(`${notificationsUrl()}/${elsewhere.id}/read`);
      expect(crossWorkspace.statusCode).toBe(404);
      expect(member.client.json<{ error: { code: string } }>(crossWorkspace).error.code).toBe(
        'NOT_FOUND',
      );
      // …while the same id is reachable through its own workspace.
      const ownWorkspace = await member.client.patch(
        `${notificationsUrl(other)}/${elsewhere.id}/read`,
      );
      expect(ownWorkspace.statusCode).toBe(204);

      // A completely unknown (but well-formed) id.
      const unknown = await member.client.patch(
        `${notificationsUrl()}/3f6c1c1e-6f0e-4b6a-9b0e-2f9a4c8d1a11/read`,
      );
      expect(unknown.statusCode).toBe(404);
      expect(member.client.json<{ error: { code: string } }>(unknown).error.code).toBe('NOT_FOUND');
    });

    it('zeroes the unread count with read-all without touching another workspace', async () => {
      await createTaskFor(owner, workspace.project.id, { title: 'One', assigneeId: member.userId });
      await createTaskFor(owner, workspace.project.id, { title: 'Two', assigneeId: member.userId });

      const other = await createWorkspaceFor(member, 'Member own workspace');
      const otherTask = await createTaskFor(member, other.project.id, { title: 'Elsewhere' });
      await ctx.prisma.notification.create({
        data: {
          workspaceId: other.workspace.id,
          userId: member.userId,
          actorId: owner.userId,
          type: 'ASSIGNED',
          taskId: otherTask.id,
          projectId: other.project.id,
        },
      });

      expect(await unreadFor(member)).toBe(2);
      const readAll = await member.client.post(`${notificationsUrl()}/read-all`);
      expect(readAll.statusCode).toBe(204);
      expect(await unreadFor(member)).toBe(0);
      expect(
        (await ctx.prisma.notification.findMany({ where: { workspaceId: workspace.workspace.id } }))
          .every((row) => row.readAt !== null),
      ).toBe(true);

      // A second call is a no-op 204, and the other workspace is untouched.
      expect((await member.client.post(`${notificationsUrl()}/read-all`)).statusCode).toBe(204);
      expect(await unreadFor(member, other)).toBe(1);
    });

    it('answers 404 to a member removed from the workspace', async () => {
      await createTaskFor(owner, workspace.project.id, {
        title: 'Before removal',
        assigneeId: member.userId,
      });
      const row = (await rowsOf(member))[0]!;

      const removal = await owner.client.delete(
        `${API}/workspaces/${workspace.workspace.id}/members/${member.userId}`,
      );
      expect(removal.statusCode).toBe(204);

      const responses = [
        await member.client.get(notificationsUrl()),
        await member.client.get(`${notificationsUrl()}/unread-count`),
        await member.client.patch(`${notificationsUrl()}/${row.id}/read`),
        await member.client.post(`${notificationsUrl()}/read-all`),
      ];
      for (const response of responses) {
        expect(response.statusCode, response.body).toBe(404);
        expect(member.client.json<{ error: { code: string } }>(response).error.code).toBe(
          'NOT_FOUND',
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  describe('retention (D9)', () => {
    it('purges notifications older than 90 days and keeps newer ones', async () => {
      const created = await createTaskFor(owner, workspace.project.id, {
        title: 'Old news',
        assigneeId: member.userId,
      });
      const now = new Date();
      const day = 86_400_000;

      await ctx.prisma.notification.createMany({
        data: [
          {
            workspaceId: workspace.workspace.id,
            userId: member.userId,
            actorId: owner.userId,
            type: 'ASSIGNED',
            taskId: created.id,
            projectId: workspace.project.id,
            createdAt: new Date(now.getTime() - 91 * day),
          },
          {
            workspaceId: workspace.workspace.id,
            userId: member.userId,
            actorId: owner.userId,
            type: 'ASSIGNED',
            taskId: created.id,
            projectId: workspace.project.id,
            createdAt: new Date(now.getTime() - 90 * day + 60_000),
          },
        ],
      });
      expect(await ctx.prisma.notification.count()).toBe(3);

      const result = await purgeSoftDeleted(ctx.prisma, now);
      expect(result.notifications).toBe(1);

      const remaining = await ctx.prisma.notification.findMany({
        where: { userId: member.userId },
        orderBy: [{ createdAt: 'asc' }],
      });
      expect(remaining).toHaveLength(2);
      expect(
        remaining.every((row) => row.createdAt.getTime() >= now.getTime() - 90 * day),
      ).toBe(true);
    });
  });
});
