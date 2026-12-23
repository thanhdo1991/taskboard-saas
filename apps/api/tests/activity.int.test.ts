import { randomUUID } from 'node:crypto';
import type { ActivityDto, Paginated } from '@ttb/shared';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { listForProject, listForTask } from '../src/services/activityService';
import {
  API,
  addMember,
  createTaskFor,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestClient,
  type TestContext,
  type TestUser,
  type WorkspaceBundle,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations, testDatabaseUrl } from './helpers/db';

/** FR-26 — activity read API. Requires PostgreSQL. */
describe('activity feeds', () => {
  let ctx: TestContext;
  let owner: TestUser;
  let admin: TestUser;
  let member: TestUser;
  let viewer: TestUser;
  let workspace: WorkspaceBundle;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
    owner = await signUpUser(ctx, 'owner@example.com', undefined, 'Olivia Owner');
    workspace = await createWorkspaceFor(owner, 'Acme');
    admin = await addMember(ctx, owner, workspace.workspace.id, 'admin@example.com', 'ADMIN');
    member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  async function walkFeed(
    client: TestClient,
    baseUrl: string,
    limit: number,
  ): Promise<{ items: ActivityDto[]; rawBodies: string[]; pageCount: number }> {
    const items: ActivityDto[] = [];
    const rawBodies: string[] = [];
    let cursor: string | null = null;
    let pageCount = 0;

    for (;;) {
      const query = `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const response = await client.get(`${baseUrl}${query}`);
      expect(response.statusCode).toBe(200);
      rawBodies.push(response.body);
      pageCount += 1;

      const payload = client.json<Paginated<ActivityDto>>(response);
      items.push(...payload.data);
      expect(payload.page.limit).toBe(limit);
      cursor = payload.page.nextCursor;
      if (!cursor) break;
      expect(pageCount).toBeLessThan(200);
    }

    return { items, rawBodies, pageCount };
  }

  it('paginates task feed newest-first with default 30, max 50, 400 on 51 and complete cursor walk', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Feed task' });
    const otherTask = await createTaskFor(owner, workspace.project.id, { title: 'Other task' });
    for (let index = 0; index < 35; index += 1) {
      const res = await owner.client.patch(`${API}/tasks/${task.id}`, {
        title: `Feed task updated ${index}`,
      });
      expect(res.statusCode).toBe(200);
    }

    const defaultPage = await owner.client.get(`${API}/tasks/${task.id}/activity`);
    expect(defaultPage.statusCode).toBe(200);
    const defaultBody = owner.client.json<Paginated<ActivityDto>>(defaultPage);
    expect(defaultBody.page.limit).toBe(30);
    expect(defaultBody.data).toHaveLength(30);
    expect(defaultBody.page.nextCursor).not.toBeNull();

    const maxPage = await owner.client.get(`${API}/tasks/${task.id}/activity?limit=50`);
    expect(maxPage.statusCode).toBe(200);
    expect(owner.client.json<Paginated<ActivityDto>>(maxPage).page.limit).toBe(50);

    for (const bad of ['51', '0']) {
      const badRes = await owner.client.get(`${API}/tasks/${task.id}/activity?limit=${bad}`);
      expect(badRes.statusCode).toBe(400);
      expect(owner.client.json<{ error: { code: string } }>(badRes).error.code).toBe(
        'VALIDATION_FAILED',
      );
    }

    const expectedRows = await ctx.prisma.activityLog.findMany({
      where: { taskId: task.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    expect(expectedRows.length).toBeGreaterThanOrEqual(36);

    const walked = await walkFeed(owner.client, `${API}/tasks/${task.id}/activity`, 7);
    expect(walked.pageCount).toBeGreaterThan(1);
    expect(walked.items.map((item) => item.id)).toEqual(expectedRows.map((row) => row.id));
    expect(new Set(walked.items.map((item) => item.id)).size).toBe(walked.items.length);
    expect(walked.items.every((item) => item.taskId === task.id)).toBe(true);
    expect(walked.items.every((item) => item.taskId !== otherTask.id)).toBe(true);
  });

  it('builds project feed from real endpoints with taskKey and excludes project_id NULL rows', async () => {
    const projectId = workspace.project.id;
    const createRes = await owner.client.post(`${API}/projects/${projectId}/tasks`, {
      title: 'Original title',
    });
    expect(createRes.statusCode).toBe(201);
    const task = owner.client.json<{ data: { task: { id: string; key: string } } }>(createRes).data.task;
    expect(task.key).toMatch(new RegExp(`^${workspace.project.keyPrefix}-[1-9][0-9]*$`));

    const patchRes = await owner.client.patch(`${API}/tasks/${task.id}`, {
      title: 'Multi-field title',
      priority: 'HIGH',
    });
    expect(patchRes.statusCode).toBe(200);

    const moveRes = await owner.client.post(`${API}/tasks/${task.id}/move`, {
      status: 'IN_PROGRESS',
    });
    expect(moveRes.statusCode).toBe(200);

    const commentRes = await owner.client.post(`${API}/tasks/${task.id}/comments`, {
      body: 'COMMENT_BODY_SECRET_999',
    });
    expect(commentRes.statusCode).toBe(201);

    const projectPatch = await owner.client.patch(`${API}/projects/${projectId}`, {
      description: 'Updated project description',
    });
    expect(projectPatch.statusCode).toBe(200);

    const archiveRes = await owner.client.post(`${API}/projects/${projectId}/archive`);
    expect(archiveRes.statusCode).toBe(200);
    const restoreRes = await owner.client.post(`${API}/projects/${projectId}/restore`);
    expect(restoreRes.statusCode).toBe(200);

    // Workspace/member rows (project_id NULL) already exist from addMember; insert an explicit one too.
    const nullProjectRow = await ctx.prisma.activityLog.create({
      data: {
        workspaceId: workspace.workspace.id,
        projectId: null,
        taskId: null,
        actorId: owner.userId,
        verb: 'member.added',
        entityType: 'membership',
        entityId: owner.userId,
        summary: null,
      },
    });

    const projectRows = await ctx.prisma.activityLog.findMany({ where: { projectId } });
    const nullProjectIds = (
      await ctx.prisma.activityLog.findMany({
        where: { projectId: null },
        select: { id: true },
      })
    ).map((row) => row.id);
    expect(nullProjectIds.length).toBeGreaterThan(0);

    const walked = await walkFeed(owner.client, `${API}/projects/${projectId}/activity`, 5);
    const returnedIds = walked.items.map((item) => item.id);
    expect(new Set(returnedIds).size).toBe(returnedIds.length);
    expect(returnedIds.length).toBe(projectRows.length);
    for (const id of nullProjectIds) expect(returnedIds).not.toContain(id);
    expect(returnedIds).not.toContain(nullProjectRow.id);

    for (const entry of walked.items) {
      expect(entry).not.toHaveProperty('email');
    }

    const byVerb = (verb: string): ActivityDto[] => walked.items.filter((item) => item.verb === verb);
    expect(byVerb('task.created').length).toBeGreaterThanOrEqual(1);
    expect(
      byVerb('comment.created').some((item) => item.taskId === task.id && item.taskKey === task.key),
    ).toBe(true);

    const moved = byVerb('task.moved').find((item) => item.taskId === task.id);
    expect(moved).toBeDefined();
    expect(moved!.taskKey).toBe(task.key);
    expect(moved!.changes?.status?.to).toBe('IN_PROGRESS');
    expect(moved!.actor?.id).toBe(owner.userId);

    const updated = byVerb('task.updated').find((item) => item.taskId === task.id);
    expect(updated?.changes?.priority).toEqual({ from: 'NONE', to: 'HIGH' });
    expect(updated?.changes).toHaveProperty('title');

    for (const verb of ['project.updated', 'project.archived', 'project.restored']) {
      const entries = byVerb(verb);
      expect(entries.length, verb).toBeGreaterThanOrEqual(1);
      expect(entries.every((entry) => entry.taskId === null)).toBe(true);
    }

    for (const raw of walked.rawBodies) expect(raw).not.toContain('COMMENT_BODY_SECRET_999');
  });

  it('maps actorId null to actor null, strips body/password/token/email from changes and never leaks email', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Sanitize task' });
    const nullActorRow = await ctx.prisma.activityLog.create({
      data: {
        workspaceId: workspace.workspace.id,
        projectId: workspace.project.id,
        taskId: task.id,
        actorId: null,
        verb: 'task.updated',
        entityType: 'task',
        entityId: task.id,
        changes: {
          status: { from: 'TODO', to: 'DONE' },
          body: { from: 'old secret body', to: 'new secret body' },
          password: { from: 'pw1', to: 'pw2' },
          token: { from: 'tok1', to: 'tok2' },
          email: { from: 'old@example.com', to: 'new@example.com' },
        },
      },
    });
    const actorRow = await ctx.prisma.activityLog.create({
      data: {
        workspaceId: workspace.workspace.id,
        projectId: workspace.project.id,
        taskId: task.id,
        actorId: member.userId,
        verb: 'task.updated',
        entityType: 'task',
        entityId: task.id,
        changes: { priority: { from: 'LOW', to: 'LOW' } },
      },
    });

    const response = await owner.client.get(`${API}/tasks/${task.id}/activity?limit=50`);
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('old secret body');
    expect(response.body).not.toContain('new@example.com');

    const body = owner.client.json<Paginated<ActivityDto>>(response);
    const nullEntry = body.data.find((item) => item.id === nullActorRow.id)!;
    expect(nullEntry.actor).toBeNull();
    expect(Object.keys(nullEntry.changes ?? {})).toEqual(['status']);
    expect(nullEntry.changes?.status).toEqual({ from: 'TODO', to: 'DONE' });

    const memberRow = await ctx.prisma.user.findUniqueOrThrow({ where: { id: member.userId } });
    const actorEntry = body.data.find((item) => item.id === actorRow.id)!;
    expect(actorEntry.actor).toEqual({
      id: memberRow.id,
      displayName: memberRow.displayName,
      avatarColor: memberRow.avatarColor,
    });
    expect(Object.keys(actorEntry.actor!).sort()).toEqual(['avatarColor', 'displayName', 'id']);
  });

  it('orders rows with identical createdAt by id DESC across cursor pages', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Tie task' });
    const stamp = new Date('2030-01-01T00:00:00.000Z');
    const insertedIds: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const row = await ctx.prisma.activityLog.create({
        data: {
          workspaceId: workspace.workspace.id,
          projectId: workspace.project.id,
          taskId: task.id,
          actorId: null,
          verb: 'task.updated',
          entityType: 'task',
          entityId: task.id,
          createdAt: stamp,
          summary: `tie-${i}`,
        },
      });
      insertedIds.push(row.id);
    }

    const walked = await walkFeed(owner.client, `${API}/tasks/${task.id}/activity`, 3);
    const tieSlice = walked.items.slice(0, 7).map((item) => item.id);
    expect(tieSlice).toEqual([...insertedIds].sort().reverse());
  });

  it('returns taskId null + taskKey for soft-deleted tasks and taskKey fallback after hard delete', async () => {
    const softTask = await createTaskFor(owner, workspace.project.id, { title: 'Soft task' });
    await owner.client.patch(`${API}/tasks/${softTask.id}`, { title: 'Soft task renamed' });
    const softDelete = await owner.client.delete(`${API}/tasks/${softTask.id}`);
    expect(softDelete.statusCode).toBeLessThan(300);

    const hardTask = await createTaskFor(owner, workspace.project.id, { title: 'Hard task' });
    const invalidKeyRow = await ctx.prisma.activityLog.create({
      data: {
        workspaceId: workspace.workspace.id,
        projectId: workspace.project.id,
        taskId: hardTask.id,
        actorId: owner.userId,
        verb: 'task.created',
        entityType: 'task',
        entityId: hardTask.id,
        changes: { key: { from: null, to: 'not-a-valid-key' } },
      },
    });
    const taskCreatedRow = await ctx.prisma.activityLog.findFirstOrThrow({
      where: { taskId: hardTask.id, verb: 'task.created' },
    });

    await ctx.prisma.task.delete({ where: { id: hardTask.id } });
    expect(await ctx.prisma.activityLog.count({ where: { taskId: hardTask.id } })).toBe(0);

    const walked = await walkFeed(owner.client, `${API}/projects/${workspace.project.id}/activity`, 10);

    const softRows = walked.items.filter((item) =>
      ['Soft task', 'Soft task renamed'].includes(String(item.changes?.title?.to ?? '')) ||
      item.taskKey === softTask.key,
    );
    expect(softRows.length).toBeGreaterThanOrEqual(3);
    for (const entry of softRows) {
      expect(entry.taskId).toBeNull();
      expect(entry.taskKey).toBe(softTask.key);
    }

    // Soft-deleted task's own feed route 404s via withTask guard.
    expect((await owner.client.get(`${API}/tasks/${softTask.id}/activity`)).statusCode).toBe(404);

    const hardCreated = walked.items.find((item) => item.id === taskCreatedRow.id);
    expect(hardCreated).toBeDefined();
    expect(hardCreated!.taskId).toBeNull();
    expect(hardCreated!.taskKey).toBe(hardTask.key);

    const invalidKeyEntry = walked.items.find((item) => item.id === invalidKeyRow.id);
    expect(invalidKeyEntry).toBeDefined();
    expect(invalidKeyEntry!.taskId).toBeNull();
    expect(invalidKeyEntry!.taskKey).toBeNull();
  });

  it('allows all 4 roles (200), foreign-workspace users (404) and blocks anonymous callers (401)', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Access task' });
    for (const user of [owner, admin, member, viewer]) {
      expect((await user.client.get(`${API}/tasks/${task.id}/activity`)).statusCode).toBe(200);
      expect((await user.client.get(`${API}/projects/${workspace.project.id}/activity`)).statusCode).toBe(
        200,
      );
    }

    const stranger = await signUpUser(ctx, 'stranger@example.com');
    await createWorkspaceFor(stranger, 'Foreign Co');
    for (const url of [
      `${API}/tasks/${task.id}/activity`,
      `${API}/projects/${workspace.project.id}/activity`,
    ]) {
      const res = await stranger.client.get(url);
      expect(res.statusCode).toBe(404);
      expect(stranger.client.json<{ error: { code: string } }>(res).error.code).toBe('NOT_FOUND');

      const anon = await ctx.client().get(url);
      expect(anon.statusCode).toBe(401);
      expect(ctx.client().json<{ error: { code: string } }>(anon).error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('runs at most 3 SQL queries per page in listForTask and listForProject', async () => {
    const t1 = await createTaskFor(owner, workspace.project.id, { title: 'Perf 1' });
    const t2 = await createTaskFor(owner, workspace.project.id, { title: 'Perf 2' });
    await owner.client.patch(`${API}/tasks/${t1.id}`, { priority: 'HIGH' });
    await owner.client.patch(`${API}/tasks/${t2.id}`, { priority: 'LOW' });
    await owner.client.post(`${API}/tasks/${t1.id}/comments`, { body: 'counted comment' });

    const counting = new PrismaClient({
      log: [{ emit: 'event', level: 'query' }],
      datasources: { db: { url: testDatabaseUrl() } },
    });
    const counter = counting as unknown as {
      $on: (event: string, callback: (event: { query: string }) => void) => void;
    };

    try {
      let statements = 0;
      const queries: string[] = [];
      counter.$on('query', (event) => {
        statements += 1;
        queries.push(event.query);
      });

      const taskPage = await listForTask(counting, t1.id, { limit: 50 });
      expect(taskPage.items.length).toBeGreaterThan(0);
      expect(statements).toBeLessThanOrEqual(3);

      statements = 0;
      queries.length = 0;
      const projectPage = await listForProject(counting, workspace.project.id, { limit: 50 });
      expect(projectPage.items.length).toBeGreaterThan(0);
      expect(statements).toBeLessThanOrEqual(3);
      expect(queries.some((sql) => sql.includes('"email"'))).toBe(false);

      statements = 0;
      const emptyPage = await listForTask(counting, randomUUID(), { limit: 50 });
      expect(emptyPage.items).toEqual([]);
      expect(statements).toBe(1);
    } finally {
      await counting.$disconnect();
    }
  });
});
