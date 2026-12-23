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

/** FR-09 / FR-10 / FR-15 / FR-19 — requires PostgreSQL. */
describe('tasks', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let workspace: WorkspaceBundle;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com');
    workspace = await createWorkspaceFor(owner, 'Acme');
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  it('allocates sequential keys GEN-1, GEN-2, …', async () => {
    const first = await createTaskFor(owner, workspace.project.id, { title: 'First' });
    const second = await createTaskFor(owner, workspace.project.id, { title: 'Second' });
    expect(first.key).toBe('GEN-1');
    expect(second.key).toBe('GEN-2');
  });

  it('allocates 10 distinct keys under concurrent creates', async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        owner.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
          title: `Concurrent ${index}`,
        }),
      ),
    );
    const keys = responses.map(
      (response) => owner.client.json<{ data: { task: { key: string } } }>(response).data.task.key,
    );
    expect(new Set(keys).size).toBe(10);
    expect(keys.sort()).toEqual(
      Array.from({ length: 10 }, (_, index) => `GEN-${index + 1}`).sort(),
    );
  });

  it('never reuses a key after a soft delete', async () => {
    const first = await createTaskFor(owner, workspace.project.id, { title: 'First' });
    await owner.client.delete(`${API}/tasks/${first.id}`);
    const second = await createTaskFor(owner, workspace.project.id, { title: 'Second' });
    expect(second.key).toBe('GEN-2');
  });

  it('defaults to TODO, priority NONE and an empty description', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Defaults' });
    const response = await owner.client.get(`${API}/tasks/${task.id}`);
    const dto = owner.client.json<{ data: { task: Record<string, unknown> } }>(response).data.task;
    expect(dto.status).toBe('TODO');
    expect(dto.priority).toBe('NONE');
    expect(dto.description).toBe('');
    expect(dto.assignees).toEqual([]);
    expect(dto.commentCount).toBe(0);
  });

  it('writes one task.created activity row per task', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Audited' });
    const rows = await ctx.prisma.activityLog.findMany({ where: { verb: 'task.created' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.changes).toMatchObject({ title: { from: null, to: 'Audited' } });
  });

  it('rejects a Viewer POST (403 FORBIDDEN_ROLE)', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');
    const response = await viewer.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
      title: 'Nope',
    });
    expect(response.statusCode).toBe(403);
    expect(viewer.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'FORBIDDEN_ROLE',
    );
  });

  it('rejects an assignee from another workspace (422 INVALID_ASSIGNEE)', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await owner.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
      title: 'Bad assignee',
      assigneeId: stranger.userId,
    });
    expect(response.statusCode).toBe(422);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'INVALID_ASSIGNEE',
    );
  });

  it('accepts 5 labels and rejects the 6th (409 LABEL_LIMIT_REACHED)', async () => {
    const labelIds: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const created = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/labels`, {
        name: `label-${index}`,
        color: 'blue',
      });
      expect(created.statusCode).toBe(201);
      labelIds.push(owner.client.json<{ data: { label: { id: string } } }>(created).data.label.id);
    }

    const ok = await owner.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
      title: 'Five labels',
      labelIds: labelIds.slice(0, 5),
    });
    expect(ok.statusCode).toBe(201);
    const task = owner.client.json<{ data: { task: { id: string; labels: unknown[] } } }>(ok).data.task;
    expect(task.labels).toHaveLength(5);

    const tooMany = await owner.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
      title: 'Six labels',
      labelIds,
    });
    expect(tooMany.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(tooMany).error.code).toBe(
      'LABEL_LIMIT_REACHED',
    );
  });

  it('detaches a deleted label from tasks and from the board filters', async () => {
    const labelResponse = await owner.client.post(
      `${API}/workspaces/${workspace.workspace.id}/labels`,
      { name: 'design', color: 'violet' },
    );
    const labelId = owner.client.json<{ data: { label: { id: string } } }>(labelResponse).data.label.id;
    const task = await createTaskFor(owner, workspace.project.id, {
      title: 'Tagged',
      labelIds: [labelId],
    });

    const remove = await owner.client.delete(`${API}/labels/${labelId}`);
    expect(remove.statusCode).toBe(204);

    const after = await owner.client.get(`${API}/tasks/${task.id}`);
    const dto = owner.client.json<{ data: { task: { labels: unknown[] } } }>(after).data.task;
    expect(dto.labels).toEqual([]);

    const board = await owner.client.get(
      `${API}/projects/${workspace.project.id}/board?labelIds=${labelId}`,
    );
    const columns = owner.client.json<{ data: { columns: Array<{ count: number }> } }>(board).data
      .columns;
    expect(columns.reduce((total, column) => total + column.count, 0)).toBe(0);
  });

  it('rejects a duplicate label name (409 LABEL_EXISTS) and a Member create (403)', async () => {
    await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/labels`, {
      name: 'design',
      color: 'violet',
    });
    const duplicate = await owner.client.post(
      `${API}/workspaces/${workspace.workspace.id}/labels`,
      { name: 'DESIGN', color: 'blue' },
    );
    expect(duplicate.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(duplicate).error.code).toBe(
      'LABEL_EXISTS',
    );

    const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    const forbidden = await member.client.post(
      `${API}/workspaces/${workspace.workspace.id}/labels`,
      { name: 'backend', color: 'blue' },
    );
    expect(forbidden.statusCode).toBe(403);
  });

  it('records one activity row with changes.title on PATCH', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Before' });
    const patch = await owner.client.patch(`${API}/tasks/${task.id}`, { title: 'After' });
    expect(patch.statusCode).toBe(200);

    const rows = await ctx.prisma.activityLog.findMany({ where: { verb: 'task.updated' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.changes).toEqual({ title: { from: 'Before', to: 'After' } });
  });

  it('does not write an activity row when nothing changed', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Same' });
    await owner.client.patch(`${API}/tasks/${task.id}`, { title: 'Same' });
    const rows = await ctx.prisma.activityLog.findMany({ where: { verb: 'task.updated' } });
    expect(rows).toHaveLength(0);
  });

  it('appends to the end of the target column when PATCH changes the status', async () => {
    const first = await createTaskFor(owner, workspace.project.id, { title: 'First', status: 'DONE' });
    const second = await createTaskFor(owner, workspace.project.id, { title: 'Second' });
    const patch = await owner.client.patch(`${API}/tasks/${second.id}`, { status: 'DONE' });
    const moved = owner.client.json<{ data: { task: { status: string; rank: string } } }>(patch).data
      .task;
    expect(moved.status).toBe('DONE');
    expect(moved.rank > first.rank).toBe(true);
  });

  it('rejects a Viewer PATCH (403) and a PATCH on an archived project (409)', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Guarded' });
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer2@example.com', 'VIEWER');

    const forbidden = await viewer.client.patch(`${API}/tasks/${task.id}`, { title: 'Nope' });
    expect(forbidden.statusCode).toBe(403);

    await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
    const archived = await owner.client.patch(`${API}/tasks/${task.id}`, { title: 'Nope' });
    expect(archived.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(archived).error.code).toBe(
      'PROJECT_ARCHIVED',
    );
  });

  it('soft deletes: the task leaves the board, counts and search but stays in the database', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Vanishing act' });

    const remove = await owner.client.delete(`${API}/tasks/${task.id}`);
    expect(remove.statusCode).toBe(204);

    expect((await owner.client.get(`${API}/tasks/${task.id}`)).statusCode).toBe(404);

    const board = await owner.client.get(`${API}/projects/${workspace.project.id}/board`);
    const columns = owner.client.json<{ data: { columns: Array<{ count: number }> } }>(board).data
      .columns;
    expect(columns.reduce((total, column) => total + column.count, 0)).toBe(0);

    const search = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/search/tasks?q=vanishing`,
    );
    expect(owner.client.json<{ data: unknown[] }>(search).data).toHaveLength(0);

    const stored = await ctx.prisma.task.findUnique({ where: { id: task.id } });
    expect(stored?.deletedAt).not.toBeNull();
  });

  it('restores a soft-deleted task (Admin) and refuses past the retention window (410)', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Restorable' });
    await owner.client.delete(`${API}/tasks/${task.id}`);

    const restore = await owner.client.post(`${API}/tasks/${task.id}/restore`);
    expect(restore.statusCode).toBe(200);
    expect(owner.client.json<{ data: { task: { id: string } } }>(restore).data.task.id).toBe(task.id);

    await owner.client.delete(`${API}/tasks/${task.id}`);
    await ctx.prisma.task.update({
      where: { id: task.id },
      data: { deletedAt: new Date(Date.now() - 31 * 86400_000) },
    });

    const expired = await owner.client.post(`${API}/tasks/${task.id}/restore`);
    expect(expired.statusCode).toBe(410);
    expect(owner.client.json<{ error: { code: string } }>(expired).error.code).toBe(
      'RETENTION_EXPIRED',
    );
  });

  it('lets only an Admin restore (Member → 403)', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'member3@example.com', 'MEMBER');
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Admin only' });
    await owner.client.delete(`${API}/tasks/${task.id}`);
    const response = await member.client.post(`${API}/tasks/${task.id}/restore`);
    expect(response.statusCode).toBe(403);
  });
});
