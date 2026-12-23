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

/**
 * NFR-05 / US-18 — two clients interleave moves on the same column.
 * Requires PostgreSQL.
 *
 * The guarantee comes from three things together (§3.4):
 *   (a) the `SELECT … FOR UPDATE` on the project row serialises ordering writes,
 *   (b) the rank is derived from the database state at write time, not from the client,
 *   (c) `tasks_rank_uq` makes a duplicate rank physically impossible.
 */
describe('concurrent reorder', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let member: TestUser;
  let workspace: WorkspaceBundle;
  let taskIds: string[];

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com');
    workspace = await createWorkspaceFor(owner, 'Acme');
    member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');

    taskIds = [];
    for (let index = 0; index < 10; index += 1) {
      const task = await createTaskFor(owner, workspace.project.id, {
        title: `Card ${index}`,
        status: 'TODO',
      });
      taskIds.push(task.id);
    }
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  it('converges to one total order with no duplicates and no lost tasks', async () => {
    const moves: Array<Promise<unknown>> = [];

    for (let index = 0; index < 20; index += 1) {
      const client = index % 2 === 0 ? owner.client : member.client;
      const movingId = taskIds[index % taskIds.length]!;
      const beforeTaskId = taskIds[(index + 1) % taskIds.length]!;
      const afterTaskId = taskIds[(index + 2) % taskIds.length]!;

      moves.push(
        client.post(`${API}/tasks/${movingId}/move`, {
          status: 'TODO',
          beforeTaskId: beforeTaskId === movingId ? null : beforeTaskId,
          afterTaskId: afterTaskId === movingId ? null : afterTaskId,
        }),
      );
    }

    const responses = (await Promise.all(moves)) as Array<{ statusCode: number; body: string }>;
    for (const response of responses) {
      expect([200, 422]).toContain(response.statusCode);
    }

    const rows = await ctx.prisma.task.findMany({
      where: { projectId: workspace.project.id, status: 'TODO', deletedAt: null },
      orderBy: { rank: 'asc' },
      select: { id: true, rank: true },
    });

    // No task lost, none duplicated.
    expect(rows).toHaveLength(taskIds.length);
    expect(new Set(rows.map((row) => row.id)).size).toBe(taskIds.length);
    expect(rows.map((row) => row.id).sort()).toEqual([...taskIds].sort());

    // No duplicate rank.
    expect(new Set(rows.map((row) => row.rank)).size).toBe(rows.length);

    // Total order under ORDER BY rank.
    const sorted = [...rows].sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
    expect(sorted.map((row) => row.id)).toEqual(rows.map((row) => row.id));
  });

  it('lands a single move strictly between its neighbours', async () => {
    const [first, second, third] = taskIds;

    const response = await owner.client.post(`${API}/tasks/${third}/move`, {
      status: 'TODO',
      afterTaskId: first,
      beforeTaskId: second,
    });
    expect(response.statusCode).toBe(200);
    const moved = owner.client.json<{ data: { task: { rank: string } } }>(response).data.task;

    const [firstRow, secondRow] = await Promise.all([
      ctx.prisma.task.findUnique({ where: { id: first! }, select: { rank: true } }),
      ctx.prisma.task.findUnique({ where: { id: second! }, select: { rank: true } }),
    ]);

    expect(firstRow!.rank < moved.rank).toBe(true);
    expect(moved.rank < secondRow!.rank).toBe(true);
  });

  it('still lands the move when the named neighbour is deleted mid-flight', async () => {
    const [first, second, third] = taskIds;

    // The neighbour the client believes is there disappears before the move arrives.
    await owner.client.delete(`${API}/tasks/${second}`);

    const response = await owner.client.post(`${API}/tasks/${third}/move`, {
      status: 'TODO',
      afterTaskId: first,
      beforeTaskId: second,
    });
    expect(response.statusCode).toBe(200);

    const rows = await ctx.prisma.task.findMany({
      where: { projectId: workspace.project.id, status: 'TODO', deletedAt: null },
      select: { rank: true },
    });
    expect(new Set(rows.map((row) => row.rank)).size).toBe(rows.length);
  });

  it('moves across columns without renumbering the source column', async () => {
    const before = await ctx.prisma.task.findMany({
      where: { projectId: workspace.project.id, status: 'TODO', deletedAt: null },
      orderBy: { rank: 'asc' },
      select: { id: true, rank: true },
    });

    const moved = taskIds[0]!;
    const response = await owner.client.post(`${API}/tasks/${moved}/move`, {
      status: 'IN_PROGRESS',
    });
    expect(response.statusCode).toBe(200);

    const after = await ctx.prisma.task.findMany({
      where: { projectId: workspace.project.id, status: 'TODO', deletedAt: null },
      orderBy: { rank: 'asc' },
      select: { id: true, rank: true },
    });

    // Every remaining card keeps the exact rank it had.
    for (const row of after) {
      const original = before.find((entry) => entry.id === row.id);
      expect(original?.rank).toBe(row.rank);
    }

    const inProgress = await ctx.prisma.task.findMany({
      where: { projectId: workspace.project.id, status: 'IN_PROGRESS', deletedAt: null },
      select: { id: true },
    });
    expect(inProgress.map((row) => row.id)).toEqual([moved]);
  });

  it('writes one task.moved activity row per successful move', async () => {
    await owner.client.post(`${API}/tasks/${taskIds[0]}/move`, { status: 'IN_REVIEW' });
    const rows = await ctx.prisma.activityLog.findMany({ where: { verb: 'task.moved' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.changes).toMatchObject({ status: { from: 'TODO', to: 'IN_REVIEW' } });
  });

  it('rejects a move on an archived project (409 PROJECT_ARCHIVED)', async () => {
    await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
    const response = await owner.client.post(`${API}/tasks/${taskIds[0]}/move`, {
      status: 'DONE',
    });
    expect(response.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'PROJECT_ARCHIVED',
    );
  });
});
