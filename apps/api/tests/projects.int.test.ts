import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  addMember,
  createProjectFor,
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

/** FR-03 / FR-08 — requires PostgreSQL. */
describe('workspaces and projects', () => {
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

  it('creates a workspace with an Owner membership and a General project', () => {
    expect(workspace.workspace.slug).toMatch(/^acme-[a-z0-9]{6}$/);
    expect(workspace.membership.role).toBe('OWNER');
    expect(workspace.project.name).toBe('General');
    expect(workspace.project.keyPrefix).toBe('GEN');
  });

  it('records workspace.created in the activity log', async () => {
    const activity = await ctx.prisma.activityLog.findFirst({
      where: { workspaceId: workspace.workspace.id, verb: 'workspace.created' },
    });
    expect(activity).not.toBeNull();
    expect(activity?.actorId).toBe(owner.userId);
  });

  it('gives a second project named General a different key prefix', async () => {
    const second = await createProjectFor(owner, workspace.workspace.id, 'General');
    expect(second.keyPrefix).not.toBe('GEN');
    expect(second.keyPrefix).toMatch(/^GEN[0-9]$/);
  });

  it('derives the key prefix from the project name', async () => {
    const website = await createProjectFor(owner, workspace.workspace.id, 'Website');
    const mobile = await createProjectFor(owner, workspace.workspace.id, 'Mobile');
    expect(website.keyPrefix).toBe('WEB');
    expect(mobile.keyPrefix).toBe('MOB');
  });

  it('lists projects with task and done counts', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Todo task', status: 'TODO' });
    await createTaskFor(owner, workspace.project.id, { title: 'Done task', status: 'DONE' });

    const response = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/projects`,
    );
    expect(response.statusCode).toBe(200);
    const projects = owner.client.json<{
      data: Array<{ id: string; taskCount: number; doneCount: number }>;
    }>(response).data;
    const general = projects.find((project) => project.id === workspace.project.id);
    expect(general?.taskCount).toBe(2);
    expect(general?.doneCount).toBe(1);
  });

  it('excludes soft-deleted tasks from the counts', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Delete me' });
    await owner.client.delete(`${API}/tasks/${task.id}`);

    const response = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/projects`,
    );
    const projects = owner.client.json<{ data: Array<{ id: string; taskCount: number }> }>(response).data;
    expect(projects.find((project) => project.id === workspace.project.id)?.taskCount).toBe(0);
  });

  it('returns the project detail with the four column descriptors', async () => {
    const response = await owner.client.get(`${API}/projects/${workspace.project.id}`);
    expect(response.statusCode).toBe(200);
    const data = owner.client.json<{
      data: { project: { id: string }; columns: Array<{ status: string; order: number }> };
    }>(response).data;
    expect(data.columns.map((column) => column.status)).toEqual([
      'TODO',
      'IN_PROGRESS',
      'IN_REVIEW',
      'DONE',
    ]);
    expect(data.columns.map((column) => column.order)).toEqual([0, 1, 2, 3]);
  });

  it('lets an Admin edit a project and writes an activity row', async () => {
    const admin = await addMember(ctx, owner, workspace.workspace.id, 'admin@example.com', 'ADMIN');
    const response = await admin.client.patch(`${API}/projects/${workspace.project.id}`, {
      name: 'Renamed',
      color: 'violet',
    });
    expect(response.statusCode).toBe(200);
    const activity = await ctx.prisma.activityLog.findFirst({
      where: { verb: 'project.updated', projectId: workspace.project.id },
    });
    expect(activity?.changes).toMatchObject({ name: { from: 'General', to: 'Renamed' } });
  });

  it('makes an archived project read-only (409 PROJECT_ARCHIVED) and restorable', async () => {
    const archive = await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
    expect(archive.statusCode).toBe(200);

    const patch = await owner.client.patch(`${API}/projects/${workspace.project.id}`, {
      name: 'Nope',
    });
    expect(patch.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(patch).error.code).toBe('PROJECT_ARCHIVED');

    const createTask = await owner.client.post(`${API}/projects/${workspace.project.id}/tasks`, {
      title: 'Blocked',
    });
    expect(createTask.statusCode).toBe(409);

    const restore = await owner.client.post(`${API}/projects/${workspace.project.id}/restore`);
    expect(restore.statusCode).toBe(200);

    const afterRestore = await owner.client.patch(`${API}/projects/${workspace.project.id}`, {
      name: 'General',
    });
    expect(afterRestore.statusCode).toBe(200);
  });

  it('hides archived projects unless includeArchived=true', async () => {
    await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);

    const hidden = await owner.client.get(`${API}/workspaces/${workspace.workspace.id}/projects`);
    expect(owner.client.json<{ data: unknown[] }>(hidden).data).toHaveLength(0);

    const shown = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/projects?includeArchived=true`,
    );
    expect(owner.client.json<{ data: unknown[] }>(shown).data).toHaveLength(1);
  });

  it('lets a Member create a project but not edit it', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    const created = await member.client.post(`${API}/workspaces/${workspace.workspace.id}/projects`, {
      name: 'Member project',
    });
    expect(created.statusCode).toBe(201);

    const patch = await member.client.patch(`${API}/projects/${workspace.project.id}`, {
      name: 'Nope',
    });
    expect(patch.statusCode).toBe(403);
    expect(member.client.json<{ error: { code: string } }>(patch).error.code).toBe('FORBIDDEN_ROLE');
  });

  it('refuses a Viewer POST to projects (403)', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');
    const response = await viewer.client.post(
      `${API}/workspaces/${workspace.workspace.id}/projects`,
      { name: 'Nope' },
    );
    expect(response.statusCode).toBe(403);
  });

  it('renames a workspace (Owner only) and requires the typed name to delete it', async () => {
    const patch = await owner.client.patch(`${API}/workspaces/${workspace.workspace.id}`, {
      name: 'Acme Renamed',
    });
    expect(patch.statusCode).toBe(200);

    const wrong = await owner.client.delete(`${API}/workspaces/${workspace.workspace.id}`, {
      confirmName: 'wrong',
    });
    expect(wrong.statusCode).toBe(400);
    expect(owner.client.json<{ error: { code: string } }>(wrong).error.code).toBe(
      'CONFIRMATION_MISMATCH',
    );

    const right = await owner.client.delete(`${API}/workspaces/${workspace.workspace.id}`, {
      confirmName: 'Acme Renamed',
    });
    expect(right.statusCode).toBe(204);
    expect(await ctx.prisma.workspace.count()).toBe(0);
  });

  it('returns 404 for a project in a foreign workspace', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.get(`${API}/projects/${workspace.project.id}`);
    expect(response.statusCode).toBe(404);
  });

  it('remembers the last visited workspace for the switcher', async () => {
    const beta = await createWorkspaceFor(owner, 'Beta');
    const list = await owner.client.get(`${API}/workspaces`);
    expect(list.statusCode).toBe(200);
    const entries = owner.client.json<{
      data: Array<{ workspaceId: string; role: string }>;
    }>(list).data;
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.workspaceId)).toContain(beta.workspace.id);
    expect(entries[0]?.role).toBe('OWNER');
  });
});
