import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server';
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
import { disconnectTestPrisma, runMigrations, testDatabaseUrl } from './helpers/db';

/** FR-12 / FR-17 / NFR-02 — requires PostgreSQL. */
describe('board', () => {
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

  async function board(query = ''): Promise<{
    columns: Array<{ status: string; count: number; tasks: Array<{ id: string; rank: string }>; nextCursor: string | null }>;
  }> {
    const response = await owner.client.get(
      `${API}/projects/${workspace.project.id}/board${query}`,
    );
    expect(response.statusCode).toBe(200);
    return owner.client.json<{ data: { columns: Array<{ status: string; count: number; tasks: Array<{ id: string; rank: string }>; nextCursor: string | null }> } }>(
      response,
    ).data;
  }

  function totalCount(data: { columns: Array<{ count: number }> }): number {
    return data.columns.reduce((total, column) => total + column.count, 0);
  }

  it('returns four columns in status order with counts', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Todo', status: 'TODO' });
    await createTaskFor(owner, workspace.project.id, { title: 'Doing', status: 'IN_PROGRESS' });

    const data = await board();
    expect(data.columns.map((column) => column.status)).toEqual([
      'TODO',
      'IN_PROGRESS',
      'IN_REVIEW',
      'DONE',
    ]);
    expect(data.columns.map((column) => column.count)).toEqual([1, 1, 0, 0]);
    expect(totalCount(data)).toBe(2);
  });

  it('pages 55 cards as 50 + cursor then 5', async () => {
    for (let index = 0; index < 55; index += 1) {
      await createTaskFor(owner, workspace.project.id, { title: `Card ${index}`, status: 'TODO' });
    }

    const first = await board();
    const todo = first.columns[0]!;
    expect(todo.count).toBe(55);
    expect(todo.tasks).toHaveLength(50);
    expect(todo.nextCursor).not.toBeNull();

    const more = await owner.client.get(
      `${API}/projects/${workspace.project.id}/tasks?status=TODO&cursor=${todo.nextCursor}`,
    );
    expect(more.statusCode).toBe(200);
    const payload = owner.client.json<{ data: unknown[]; page: { nextCursor: string | null } }>(more);
    expect(payload.data).toHaveLength(5);
    expect(payload.page.nextCursor).toBeNull();
  });

  it('keeps cards ordered by rank inside a column', async () => {
    const first = await createTaskFor(owner, workspace.project.id, { title: 'A', status: 'TODO' });
    const second = await createTaskFor(owner, workspace.project.id, { title: 'B', status: 'TODO' });
    const third = await createTaskFor(owner, workspace.project.id, { title: 'C', status: 'TODO' });

    const data = await board();
    expect(data.columns[0]!.tasks.map((task) => task.id)).toEqual([first.id, second.id, third.id]);
  });

  it('filters by assignee', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    await createTaskFor(owner, workspace.project.id, { title: 'Mine', assigneeId: member.userId });
    await createTaskFor(owner, workspace.project.id, { title: 'Nobody' });

    const filtered = await board(`?assigneeId=${member.userId}`);
    expect(totalCount(filtered)).toBe(1);
    expect((await board()).columns[0]!.count).toBe(2);
  });

  it('filters by priority', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Urgent', priority: 'URGENT' });
    await createTaskFor(owner, workspace.project.id, { title: 'Low', priority: 'LOW' });

    const filtered = await board('?priority=URGENT');
    expect(totalCount(filtered)).toBe(1);
  });

  it('filters by label (OR within the type)', async () => {
    const ids: string[] = [];
    for (const name of ['alpha', 'beta', 'gamma']) {
      const response = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/labels`, {
        name,
        color: 'blue',
      });
      ids.push(owner.client.json<{ data: { label: { id: string } } }>(response).data.label.id);
    }
    await createTaskFor(owner, workspace.project.id, { title: 'A', labelIds: [ids[0]!] });
    await createTaskFor(owner, workspace.project.id, { title: 'B', labelIds: [ids[1]!] });
    await createTaskFor(owner, workspace.project.id, { title: 'C', labelIds: [ids[2]!] });

    const filtered = await board(`?labelIds=${ids[0]},${ids[1]}`);
    expect(totalCount(filtered)).toBe(2);
  });

  it('filters by due date: overdue, today, week and none', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    const inThreeDays = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);

    await createTaskFor(owner, workspace.project.id, { title: 'Overdue', dueDate: yesterday });
    await createTaskFor(owner, workspace.project.id, { title: 'Today', dueDate: today });
    await createTaskFor(owner, workspace.project.id, { title: 'Soon', dueDate: inThreeDays });
    await createTaskFor(owner, workspace.project.id, { title: 'No date' });

    expect(totalCount(await board('?due=overdue'))).toBe(1);
    expect(totalCount(await board('?due=today'))).toBe(1);
    expect(totalCount(await board('?due=week'))).toBe(2);
    expect(totalCount(await board('?due=none'))).toBe(1);
  });

  it('combines filters with AND across types', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'combo@example.com', 'MEMBER');
    const today = new Date().toISOString().slice(0, 10);

    await createTaskFor(owner, workspace.project.id, {
      title: 'Match',
      assigneeId: member.userId,
      priority: 'HIGH',
      dueDate: today,
    });
    await createTaskFor(owner, workspace.project.id, {
      title: 'Wrong priority',
      assigneeId: member.userId,
      priority: 'LOW',
      dueDate: today,
    });

    const filtered = await board(`?assigneeId=${member.userId}&priority=HIGH&due=today`);
    expect(totalCount(filtered)).toBe(1);
    expect(filtered.columns.flatMap((column) => column.tasks)).toHaveLength(1);
  });

  it('returns 404 for a project in a foreign workspace', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.get(`${API}/projects/${workspace.project.id}/board`);
    expect(response.statusCode).toBe(404);
  });

  it('rejects an invalid filter value with 400 VALIDATION_FAILED', async () => {
    const response = await owner.client.get(
      `${API}/projects/${workspace.project.id}/board?priority=CRITICAL`,
    );
    expect(response.statusCode).toBe(400);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'VALIDATION_FAILED',
    );
  });

  /**
   * Query budget (NFR-02, §3.6). For one board request:
   *   session lookup 1 · project 1 · membership 1 (+1 lastVisited touch) · user timezone 1
   *   board: 1 grouped count + 4 column pages = 5
   * The board service itself is the 5 statements the design budgeted for.
   */
  it('issues at most 12 SQL statements for a whole board request', async () => {
    for (let index = 0; index < 12; index += 1) {
      await createTaskFor(owner, workspace.project.id, { title: `Perf ${index}` });
    }

    const counting = new PrismaClient({
      log: [{ emit: 'event', level: 'query' }],
      datasources: { db: { url: testDatabaseUrl() } },
    });
    const counter = counting as unknown as {
      $on: (event: string, callback: (event: unknown) => void) => void;
    };

    const app = await buildServer({ logger: false, prisma: counting });
    await app.ready();

    // Reuse the authenticated cookie against the instrumented app.
    const client = ctx.client();
    const token = owner.client.sessionCookie;
    if (token) client.cookies.set('ttb_session', token);

    let statements = 0;
    counter.$on('query', () => {
      statements += 1;
    });

    const response = await client.get(`${API}/projects/${workspace.project.id}/board`);
    expect(response.statusCode).toBe(200);
    expect(statements).toBeLessThanOrEqual(12);

    await app.close();
    await counting.$disconnect();
  });
});
