import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  API,
  addMember,
  createTaskFor,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type HttpMethod,
  type TestContext,
  type TestUser,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/**
 * FR-20 — the permission matrix as a table of expectations. Requires PostgreSQL.
 *
 * Every row is `[endpoint, body, roles that must succeed]`. A role that is not in the list
 * must get **403 FORBIDDEN_ROLE**; a caller from another workspace must get **404 NOT_FOUND**
 * for the very same call.
 */

type MatrixRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';

interface Fixture {
  owner: TestUser;
  admin: TestUser;
  member: TestUser;
  viewer: TestUser;
  workspaceId: string;
  projectId: string;
  taskId: string;
  memberCommentId: string;
  labelId: string;
  inviteId: string;
  targetUserId: string;
  labelCounter: number;
  /** A notification addressed to the role under test — `PATCH …/:id/read` is caller-scoped. */
  notificationId: string;
}

interface Case {
  name: string;
  method: HttpMethod;
  url: (fixture: Fixture) => string;
  body?: (fixture: Fixture) => unknown;
  allowed: MatrixRole[];
}

const ALL: MatrixRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];
const ADMIN_UP: MatrixRole[] = ['OWNER', 'ADMIN'];
const MEMBER_UP: MatrixRole[] = ['OWNER', 'ADMIN', 'MEMBER'];
const OWNER_ONLY: MatrixRole[] = ['OWNER'];

const CASES: Case[] = [
  // --- workspace ---
  { name: 'GET /workspaces/:id', method: 'GET', url: (f) => `${API}/workspaces/${f.workspaceId}`, allowed: ALL },
  {
    name: 'PATCH /workspaces/:id',
    method: 'PATCH',
    url: (f) => `${API}/workspaces/${f.workspaceId}`,
    body: () => ({ description: 'updated' }),
    allowed: OWNER_ONLY,
  },
  {
    name: 'DELETE /workspaces/:id',
    method: 'DELETE',
    url: (f) => `${API}/workspaces/${f.workspaceId}`,
    body: () => ({ confirmName: 'Acme' }),
    allowed: OWNER_ONLY,
  },
  // --- members & invites ---
  { name: 'GET /members', method: 'GET', url: (f) => `${API}/workspaces/${f.workspaceId}/members`, allowed: ALL },
  {
    name: 'PATCH /members/:userId',
    method: 'PATCH',
    url: (f) => `${API}/workspaces/${f.workspaceId}/members/${f.targetUserId}`,
    body: () => ({ role: 'MEMBER' }),
    allowed: ADMIN_UP,
  },
  {
    name: 'DELETE /members/:userId',
    method: 'DELETE',
    url: (f) => `${API}/workspaces/${f.workspaceId}/members/${f.targetUserId}`,
    allowed: ADMIN_UP,
  },
  {
    name: 'POST /invites',
    method: 'POST',
    url: (f) => `${API}/workspaces/${f.workspaceId}/invites`,
    body: (f) => ({ email: `invitee${f.labelCounter}@example.com`, role: 'MEMBER' }),
    allowed: ADMIN_UP,
  },
  {
    name: 'GET /invites',
    method: 'GET',
    url: (f) => `${API}/workspaces/${f.workspaceId}/invites`,
    allowed: ADMIN_UP,
  },
  {
    name: 'POST /invites/:id/revoke',
    method: 'POST',
    url: (f) => `${API}/workspaces/${f.workspaceId}/invites/${f.inviteId}/revoke`,
    allowed: ADMIN_UP,
  },
  // --- projects ---
  { name: 'GET /projects', method: 'GET', url: (f) => `${API}/workspaces/${f.workspaceId}/projects`, allowed: ALL },
  {
    name: 'POST /projects',
    method: 'POST',
    url: (f) => `${API}/workspaces/${f.workspaceId}/projects`,
    body: (f) => ({ name: `Project ${f.labelCounter}` }),
    allowed: MEMBER_UP,
  },
  { name: 'GET /projects/:id', method: 'GET', url: (f) => `${API}/projects/${f.projectId}`, allowed: ALL },
  {
    name: 'PATCH /projects/:id',
    method: 'PATCH',
    url: (f) => `${API}/projects/${f.projectId}`,
    body: () => ({ name: 'Renamed' }),
    allowed: ADMIN_UP,
  },
  {
    name: 'POST /projects/:id/archive',
    method: 'POST',
    url: (f) => `${API}/projects/${f.projectId}/archive`,
    allowed: ADMIN_UP,
  },
  {
    name: 'POST /projects/:id/restore',
    method: 'POST',
    url: (f) => `${API}/projects/${f.projectId}/restore`,
    allowed: ADMIN_UP,
  },
  // --- board & tasks ---
  { name: 'GET /board', method: 'GET', url: (f) => `${API}/projects/${f.projectId}/board`, allowed: ALL },
  {
    name: 'GET /projects/:id/tasks',
    method: 'GET',
    url: (f) => `${API}/projects/${f.projectId}/tasks?status=TODO`,
    allowed: ALL,
  },
  {
    name: 'POST /projects/:id/tasks',
    method: 'POST',
    url: (f) => `${API}/projects/${f.projectId}/tasks`,
    body: () => ({ title: 'Matrix task' }),
    allowed: MEMBER_UP,
  },
  { name: 'GET /tasks/:id', method: 'GET', url: (f) => `${API}/tasks/${f.taskId}`, allowed: ALL },
  {
    name: 'PATCH /tasks/:id',
    method: 'PATCH',
    url: (f) => `${API}/tasks/${f.taskId}`,
    body: () => ({ title: 'Matrix edited' }),
    allowed: MEMBER_UP,
  },
  {
    name: 'POST /tasks/:id/move',
    method: 'POST',
    url: (f) => `${API}/tasks/${f.taskId}/move`,
    body: () => ({ status: 'IN_PROGRESS' }),
    allowed: MEMBER_UP,
  },
  {
    name: 'POST /tasks/:id/restore',
    method: 'POST',
    url: (f) => `${API}/tasks/${f.taskId}/restore`,
    allowed: ADMIN_UP,
  },
  {
    name: 'DELETE /tasks/:id',
    method: 'DELETE',
    url: (f) => `${API}/tasks/${f.taskId}`,
    allowed: MEMBER_UP,
  },
  // --- labels, comments, search ---
  { name: 'GET /labels', method: 'GET', url: (f) => `${API}/workspaces/${f.workspaceId}/labels`, allowed: ALL },
  {
    name: 'POST /labels',
    method: 'POST',
    url: (f) => `${API}/workspaces/${f.workspaceId}/labels`,
    body: (f) => ({ name: `matrix-${f.labelCounter}`, color: 'blue' }),
    allowed: ADMIN_UP,
  },
  {
    name: 'PATCH /labels/:id',
    method: 'PATCH',
    url: (f) => `${API}/labels/${f.labelId}`,
    body: () => ({ color: 'red' }),
    allowed: ADMIN_UP,
  },
  {
    name: 'DELETE /labels/:id',
    method: 'DELETE',
    url: (f) => `${API}/labels/${f.labelId}`,
    allowed: ADMIN_UP,
  },
  {
    name: 'GET /tasks/:id/comments',
    method: 'GET',
    url: (f) => `${API}/tasks/${f.taskId}/comments`,
    allowed: ALL,
  },
  {
    name: 'POST /tasks/:id/comments',
    method: 'POST',
    url: (f) => `${API}/tasks/${f.taskId}/comments`,
    body: () => ({ body: 'Matrix comment' }),
    allowed: MEMBER_UP,
  },
  {
    name: 'PATCH /tasks/:taskId/comments/:commentId (member-authored)',
    method: 'PATCH',
    url: (f) => `${API}/tasks/${f.taskId}/comments/${f.memberCommentId}`,
    body: () => ({ body: 'edited in matrix' }),
    allowed: ['MEMBER'],
  },
  {
    name: 'DELETE /tasks/:taskId/comments/:commentId (member-authored)',
    method: 'DELETE',
    url: (f) => `${API}/tasks/${f.taskId}/comments/${f.memberCommentId}`,
    allowed: ['OWNER', 'ADMIN', 'MEMBER'],
  },
  // --- activity feeds ---
  {
    name: 'GET /tasks/:taskId/activity',
    method: 'GET',
    url: (f) => `${API}/tasks/${f.taskId}/activity`,
    allowed: ALL,
  },
  {
    name: 'GET /projects/:projectId/activity',
    method: 'GET',
    url: (f) => `${API}/projects/${f.projectId}/activity`,
    allowed: ALL,
  },
  {
    name: 'GET /search/tasks',
    method: 'GET',
    url: (f) => `${API}/workspaces/${f.workspaceId}/search/tasks?q=subject`,
    allowed: ALL,
  },
  // --- notifications (FR-24) — every role reads and marks only its own rows ---
  {
    name: 'GET /workspaces/:id/notifications',
    method: 'GET',
    url: (f) => `${API}/workspaces/${f.workspaceId}/notifications`,
    allowed: ALL,
  },
  {
    name: 'GET /workspaces/:id/notifications/unread-count',
    method: 'GET',
    url: (f) => `${API}/workspaces/${f.workspaceId}/notifications/unread-count`,
    allowed: ALL,
  },
  {
    name: 'PATCH /workspaces/:id/notifications/:notificationId/read',
    method: 'PATCH',
    url: (f) => `${API}/workspaces/${f.workspaceId}/notifications/${f.notificationId}/read`,
    allowed: ALL,
  },
  {
    name: 'POST /workspaces/:id/notifications/read-all',
    method: 'POST',
    url: (f) => `${API}/workspaces/${f.workspaceId}/notifications/read-all`,
    allowed: ALL,
  },
];

describe('permission matrix', () => {
  let ctx: TestContext;
  let counter = 0;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  /** A complete fixture: one workspace with all four roles, a project, a task, a label, an invite. */
  async function buildFixture(role: MatrixRole = 'OWNER'): Promise<Fixture> {
    await truncateAll();
    counter += 1;

    const owner = await signUpUser(ctx, `owner${counter}@example.com`);
    const workspace = await createWorkspaceFor(owner, 'Acme');
    const admin = await addMember(ctx, owner, workspace.workspace.id, `admin${counter}@example.com`, 'ADMIN');
    const member = await addMember(ctx, owner, workspace.workspace.id, `member${counter}@example.com`, 'MEMBER');
    const viewer = await addMember(ctx, owner, workspace.workspace.id, `viewer${counter}@example.com`, 'VIEWER');

    const task = await createTaskFor(owner, workspace.project.id, { title: 'Subject task' });
    const commentResponse = await member.client.post(`${API}/tasks/${task.id}/comments`, {
      body: 'Matrix member comment',
    });
    if (commentResponse.statusCode !== 201) {
      throw new Error(`buildFixture comment failed: ${commentResponse.statusCode}`);
    }
    const memberCommentId = member.client.json<{ data: { comment: { id: string } } }>(
      commentResponse,
    ).data.comment.id;

    const labelResponse = await owner.client.post(
      `${API}/workspaces/${workspace.workspace.id}/labels`,
      { name: `design-${counter}`, color: 'violet' },
    );
    const labelId = owner.client.json<{ data: { label: { id: string } } }>(labelResponse).data.label.id;

    const inviteResponse = await owner.client.post(
      `${API}/workspaces/${workspace.workspace.id}/invites`,
      { email: `pending${counter}@example.com`, role: 'MEMBER' },
    );
    const inviteId = owner.client.json<{ data: { invite: { id: string } } }>(inviteResponse).data.invite.id;

    // FR-24: one unread notification addressed to the role under test, so that the
    // caller-scoped `PATCH …/:id/read` row can succeed for every role.
    const usersByRole: Record<MatrixRole, TestUser> = {
      OWNER: owner,
      ADMIN: admin,
      MEMBER: member,
      VIEWER: viewer,
    };
    const notification = await ctx.prisma.notification.create({
      data: {
        workspaceId: workspace.workspace.id,
        userId: usersByRole[role].userId,
        actorId: owner.userId,
        type: 'ASSIGNED',
        taskId: task.id,
        projectId: workspace.project.id,
      },
    });

    return {
      owner,
      admin,
      member,
      viewer,
      workspaceId: workspace.workspace.id,
      projectId: workspace.project.id,
      taskId: task.id,
      memberCommentId,
      labelId,
      inviteId,
      targetUserId: viewer.userId,
      labelCounter: counter,
      notificationId: notification.id,
    };
  }

  function clientFor(fixture: Fixture, role: MatrixRole): TestUser {
    switch (role) {
      case 'OWNER':
        return fixture.owner;
      case 'ADMIN':
        return fixture.admin;
      case 'MEMBER':
        return fixture.member;
      default:
        return fixture.viewer;
    }
  }

  it.each(CASES)('$name — allowed roles succeed', async (testCase) => {
    for (const role of ALL) {
      const fixture = await buildFixture(role);
      const user = clientFor(fixture, role);
      const body = testCase.body ? testCase.body(fixture) : undefined;

      const response = await user.client.request(testCase.method, testCase.url(fixture), { body });

      if (testCase.allowed.includes(role)) {
        expect(
          response.statusCode,
          `${testCase.name} as ${role} → ${response.body}`,
        ).toBeLessThan(300);
      } else {
        expect(response.statusCode, `${testCase.name} as ${role}`).toBe(403);
        expect(
          user.client.json<{ error: { code: string } }>(response).error.code,
          `${testCase.name} as ${role}`,
        ).toBe('FORBIDDEN_ROLE');
      }
    }
  });

  it.each(CASES)('$name — a foreign workspace is indistinguishable from a missing one (404)', async (testCase) => {
    const fixture = await buildFixture();
    const stranger = await signUpUser(ctx, `stranger${counter}@example.com`);
    const body = testCase.body ? testCase.body(fixture) : undefined;

    const response = await stranger.client.request(testCase.method, testCase.url(fixture), { body });

    // `POST /workspaces` and `GET /workspaces` are not workspace-scoped, so they are excluded
    // from the table above; every remaining route must answer 404, never 403.
    expect(response.statusCode, `${testCase.name} as stranger`).toBe(404);
    expect(stranger.client.json<{ error: { code: string } }>(response).error.code).toBe('NOT_FOUND');
  });
});
