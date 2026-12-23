import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  addMember,
  createTestContext,
  createTaskFor,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestContext,
  type TestUser,
  type WorkspaceBundle,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/** FR-07 / FR-20 — requires PostgreSQL. */
describe('members', () => {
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

  it('lists members with their roles', async () => {
    await addMember(ctx, owner, workspace.workspace.id, 'member@example.com', 'MEMBER');
    const response = await owner.client.get(`${API}/workspaces/${workspace.workspace.id}/members`);
    expect(response.statusCode).toBe(200);
    const members = owner.client.json<{ data: Array<{ email: string; role: string }> }>(response).data;
    expect(members).toHaveLength(2);
    expect(members.map((member) => member.role).sort()).toEqual(['MEMBER', 'OWNER']);
  });

  it('lets an Owner promote a Member to Admin', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'm@example.com', 'MEMBER');
    const response = await owner.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${member.userId}`,
      { role: 'ADMIN' },
    );
    expect(response.statusCode).toBe(200);
    expect(owner.client.json<{ data: { member: { role: string } } }>(response).data.member.role).toBe(
      'ADMIN',
    );
    const activity = await ctx.prisma.activityLog.findFirst({ where: { verb: 'member.role_changed' } });
    expect(activity?.changes).toEqual({
      role: { from: 'MEMBER', to: 'ADMIN' },
      userId: { from: null, to: member.userId },
    });
  });

  it('refuses to demote the only Owner (409 LAST_OWNER)', async () => {
    const response = await owner.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${owner.userId}`,
      { role: 'ADMIN' },
    );
    expect(response.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe('LAST_OWNER');
  });

  it('refuses to remove the only Owner (409 LAST_OWNER)', async () => {
    const response = await owner.client.delete(
      `${API}/workspaces/${workspace.workspace.id}/members/${owner.userId}`,
    );
    expect(response.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe('LAST_OWNER');
  });

  it('allows demoting one Owner when a second Owner exists', async () => {
    const second = await addMember(ctx, owner, workspace.workspace.id, 'second@example.com', 'OWNER');
    const response = await owner.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${second.userId}`,
      { role: 'ADMIN' },
    );
    expect(response.statusCode).toBe(200);
  });

  it('lets an Owner promote another member to Owner (ownership transfer)', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'transfer@example.com', 'MEMBER');
    const response = await owner.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${member.userId}`,
      { role: 'OWNER' },
    );
    expect(response.statusCode).toBe(200);
    const owners = await ctx.prisma.membership.count({
      where: { workspaceId: workspace.workspace.id, role: 'OWNER' },
    });
    expect(owners).toBe(2);
  });

  it('stops an Admin from changing an Owner (422 ROLE_NOT_ALLOWED)', async () => {
    const admin = await addMember(ctx, owner, workspace.workspace.id, 'admin@example.com', 'ADMIN');
    const response = await admin.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${owner.userId}`,
      { role: 'MEMBER' },
    );
    expect(response.statusCode).toBe(422);
    expect(admin.client.json<{ error: { code: string } }>(response).error.code).toBe('ROLE_NOT_ALLOWED');
  });

  it('stops an Admin from removing an Owner (422 ROLE_NOT_ALLOWED)', async () => {
    const admin = await addMember(ctx, owner, workspace.workspace.id, 'admin2@example.com', 'ADMIN');
    const response = await admin.client.delete(
      `${API}/workspaces/${workspace.workspace.id}/members/${owner.userId}`,
    );
    expect(response.statusCode).toBe(422);
  });

  it('stops a Member from changing any role (403 FORBIDDEN_ROLE)', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'plain@example.com', 'MEMBER');
    const other = await addMember(ctx, owner, workspace.workspace.id, 'other@example.com', 'VIEWER');
    const response = await member.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${other.userId}`,
      { role: 'MEMBER' },
    );
    expect(response.statusCode).toBe(403);
    expect(member.client.json<{ error: { code: string } }>(response).error.code).toBe('FORBIDDEN_ROLE');
  });

  it('stops a Viewer from listing members? no — Viewers may read (FR-20)', async () => {
    const viewer = await addMember(ctx, owner, workspace.workspace.id, 'viewer@example.com', 'VIEWER');
    const response = await viewer.client.get(`${API}/workspaces/${workspace.workspace.id}/members`);
    expect(response.statusCode).toBe(200);
  });

  it('unassigns the removed member’s tasks and keeps them', async () => {
    const member = await addMember(ctx, owner, workspace.workspace.id, 'leaver@example.com', 'MEMBER');
    const task = await createTaskFor(member, workspace.project.id, {
      title: 'Assigned to leaver',
      assigneeId: member.userId,
    });
    expect(task.id).toBeDefined();

    const response = await owner.client.delete(
      `${API}/workspaces/${workspace.workspace.id}/members/${member.userId}`,
    );
    expect(response.statusCode).toBe(204);

    const stored = await ctx.prisma.task.findUnique({ where: { id: task.id } });
    expect(stored).not.toBeNull();
    expect(stored?.assigneeId).toBeNull();
  });

  it('returns 404 when the target is not a member', async () => {
    const outsider = await signUpUser(ctx, 'outsider@example.com');
    const response = await owner.client.patch(
      `${API}/workspaces/${workspace.workspace.id}/members/${outsider.userId}`,
      { role: 'MEMBER' },
    );
    expect(response.statusCode).toBe(404);
  });

  it('returns 404 (not 403) for a workspace the caller does not belong to', async () => {
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.get(`${API}/workspaces/${workspace.workspace.id}/members`);
    expect(response.statusCode).toBe(404);
    expect(stranger.client.json<{ error: { code: string } }>(response).error.code).toBe('NOT_FOUND');
  });
});
