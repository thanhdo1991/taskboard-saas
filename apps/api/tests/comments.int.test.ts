import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

/** FR-16 — requires PostgreSQL. */
describe('comments', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let workspace: WorkspaceBundle;
  let taskId: string;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com');
    workspace = await createWorkspaceFor(owner, 'Acme');
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Discuss me' });
    taskId = task.id;
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  it('creates a comment and bumps commentCount', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
      body: 'First comment',
    });
    expect(response.statusCode).toBe(201);
    const data = owner.client.json<{
      data: { comment: { id: string; body: string }; commentCount: number };
    }>(response).data;
    expect(data.comment.body).toBe('First comment');
    expect(data.commentCount).toBe(1);

    const task = await ctx.prisma.task.findUnique({ where: { id: taskId } });
    expect(task?.commentCount).toBe(1);
  });

  it('keeps comments in chronological order', async () => {
    for (const body of ['one', 'two', 'three']) {
      await owner.client.post(`${API}/tasks/${taskId}/comments`, { body });
    }
    const response = await owner.client.get(`${API}/tasks/${taskId}/comments`);
    expect(response.statusCode).toBe(200);
    const list = owner.client.json<{ data: Array<{ body: string }> }>(response).data;
    expect(list.map((comment) => comment.body)).toEqual(['one', 'two', 'three']);
  });

  it('writes a comment.created activity row with no body in changes', async () => {
    await owner.client.post(`${API}/tasks/${taskId}/comments`, { body: 'secret text' });
    const activity = await ctx.prisma.activityLog.findFirst({ where: { verb: 'comment.created' } });
    expect(activity).not.toBeNull();
    expect(activity?.changes).toBeNull();
    expect(JSON.stringify(activity)).not.toContain('secret text');
  });

  it('rejects 5 001 characters with 400', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, {
      body: 'x'.repeat(5001),
    });
    expect(response.statusCode).toBe(400);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('rejects a whitespace-only body with 400', async () => {
    const response = await owner.client.post(`${API}/tasks/${taskId}/comments`, { body: '    ' });
    expect(response.statusCode).toBe(400);
  });

  it('lets a Viewer read but not comment (403)', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');

    const read = await viewer.client.get(`${API}/tasks/${taskId}/comments`);
    expect(read.statusCode).toBe(200);

    const write = await viewer.client.post(`${API}/tasks/${taskId}/comments`, { body: 'Nope' });
    expect(write.statusCode).toBe(403);
    expect(viewer.client.json<{ error: { code: string } }>(write).error.code).toBe(
      'FORBIDDEN_ROLE',
    );
  });

  it('lets a Member comment', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    const response = await member.client.post(`${API}/tasks/${taskId}/comments`, { body: 'LGTM' });
    expect(response.statusCode).toBe(201);
  });

  it('returns 404 for a task in a foreign workspace', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.post(`${API}/tasks/${taskId}/comments`, { body: 'Nope' });
    expect(response.statusCode).toBe(404);
  });
});
