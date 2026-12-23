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

/** FR-18 — requires PostgreSQL. */
describe('search', () => {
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

  async function search(query: string): Promise<Array<{ id: string; key: string; projectName: string }>> {
    const response = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/search/tasks?q=${encodeURIComponent(query)}`,
    );
    expect(response.statusCode).toBe(200);
    return owner.client.json<{ data: Array<{ id: string; key: string; projectName: string }> }>(
      response,
    ).data;
  }

  it('matches a case-insensitive substring of the title', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Fix LOGIN redirect' });
    const results = await search('login');
    expect(results).toHaveLength(1);
  });

  it('matches a case-insensitive substring of the description', async () => {
    await createTaskFor(owner, workspace.project.id, {
      title: 'Unrelated',
      description: 'The oauth handshake needs a rewrite',
    });
    const results = await search('OAUTH');
    expect(results).toHaveLength(1);
  });

  it('excludes soft-deleted tasks', async () => {
    const task = await createTaskFor(owner, workspace.project.id, { title: 'Ghost ship' });
    await owner.client.delete(`${API}/tasks/${task.id}`);
    expect(await search('ghost')).toHaveLength(0);
  });

  it('does not leak tasks from another workspace', async () => {
    const other = await signUpUser(ctx, 'other@example.com');
    const otherWorkspace = await createWorkspaceFor(other, 'Other');
    await createTaskFor(other, otherWorkspace.project.id, { title: 'Secret roadmap' });

    expect(await search('secret')).toHaveLength(0);
  });

  it('still finds tasks in an archived project', async () => {
    await createTaskFor(owner, workspace.project.id, { title: 'Archived treasure' });
    await owner.client.post(`${API}/projects/${workspace.project.id}/archive`);
    expect(await search('treasure')).toHaveLength(1);
  });

  it('rejects a query shorter than 2 characters (400 QUERY_TOO_SHORT)', async () => {
    const response = await owner.client.get(
      `${API}/workspaces/${workspace.workspace.id}/search/tasks?q=a`,
    );
    expect(response.statusCode).toBe(400);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe(
      'QUERY_TOO_SHORT',
    );
  });

  it('is readable by a Viewer', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');
    await createTaskFor(owner, workspace.project.id, { title: 'Viewer visible' });
    const response = await viewer.client.get(
      `${API}/workspaces/${workspace.workspace.id}/search/tasks?q=visible`,
    );
    expect(response.statusCode).toBe(200);
    expect(viewer.client.json<{ data: unknown[] }>(response).data).toHaveLength(1);
  });

  it('returns 404 for a foreign workspace', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.get(
      `${API}/workspaces/${workspace.workspace.id}/search/tasks?q=anything`,
    );
    expect(response.statusCode).toBe(404);
  });
});
