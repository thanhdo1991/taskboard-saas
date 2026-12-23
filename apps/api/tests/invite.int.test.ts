import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API,
  TEST_PASSWORD,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestContext,
  type TestUser,
  type WorkspaceBundle,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/** FR-04 / FR-05 — requires PostgreSQL. */
describe('invites', () => {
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

  async function createInvite(email: string, role = 'MEMBER'): Promise<{ token: string; inviteUrl: string; inviteId: string }> {
    const response = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/invites`, {
      email,
      role,
    });
    expect(response.statusCode).toBe(201);
    const data = owner.client.json<{ data: { invite: { id: string }; inviteUrl: string } }>(response).data;
    return {
      token: data.inviteUrl.split('/invites/')[1] ?? '',
      inviteUrl: data.inviteUrl,
      inviteId: data.invite.id,
    };
  }

  it('stores only the SHA-256 hash of the token', async () => {
    const { token } = await createInvite('invitee@example.com');
    const invite = await ctx.prisma.invite.findFirst();
    expect(invite).not.toBeNull();
    expect(invite?.tokenHash).not.toBe(token);
    expect(invite?.tokenHash).toHaveLength(64);

    // The raw token must appear nowhere in the database.
    const rows = await ctx.prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM invites WHERE token_hash = ${token}
    `;
    expect(Number(rows[0]?.count ?? 0)).toBe(0);
  });

  it('returns a copyable link and a 7-day expiry', async () => {
    const { inviteUrl } = await createInvite('seven@example.com');
    expect(inviteUrl).toContain('/invites/');
    const invite = await ctx.prisma.invite.findFirst();
    const ttlDays = ((invite?.expiresAt.getTime() ?? 0) - (invite?.createdAt.getTime() ?? 0)) / 86400_000;
    expect(ttlDays).toBeGreaterThan(6.9);
    expect(ttlDays).toBeLessThan(7.1);
  });

  it('lists pending invites with a derived state', async () => {
    await createInvite('pending@example.com');
    const response = await owner.client.get(`${API}/workspaces/${workspace.workspace.id}/invites`);
    expect(response.statusCode).toBe(200);
    const list = owner.client.json<{ data: Array<{ email: string; state: string }> }>(response).data;
    expect(list).toHaveLength(1);
    expect(list[0]?.email).toBe('pending@example.com');
    expect(list[0]?.state).toBe('PENDING');
  });

  it('previews an invite without a session', async () => {
    const { token } = await createInvite('preview@example.com');
    const anonymous = ctx.client();
    const response = await anonymous.get(`${API}/invites/${token}`);
    expect(response.statusCode).toBe(200);
    const data = anonymous.json<{ data: { state: string; workspaceName: string; role: string } }>(response).data;
    expect(data.state).toBe('VALID');
    expect(data.workspaceName).toBe('Acme');
    expect(data.role).toBe('MEMBER');
  });

  it('accepts an invite and joins with the assigned role', async () => {
    const { token } = await createInvite('joiner@example.com', 'ADMIN');
    const invitee = await signUpUser(ctx, 'joiner@example.com');
    const response = await invitee.client.post(`${API}/invites/${token}/accept`);
    expect(response.statusCode).toBe(200);

    const membership = await ctx.prisma.membership.findFirst({
      where: { workspaceId: workspace.workspace.id, userId: invitee.userId },
    });
    expect(membership?.role).toBe('ADMIN');

    const activity = await ctx.prisma.activityLog.findFirst({ where: { verb: 'invite.accepted' } });
    expect(activity).not.toBeNull();
  });

  it('rejects reuse with 410 INVITE_USED', async () => {
    const { token } = await createInvite('once@example.com');
    const invitee = await signUpUser(ctx, 'once@example.com');
    expect((await invitee.client.post(`${API}/invites/${token}/accept`)).statusCode).toBe(200);

    const second = await invitee.client.post(`${API}/invites/${token}/accept`);
    expect(second.statusCode).toBe(410);
    expect(invitee.client.json<{ error: { code: string } }>(second).error.code).toBe('INVITE_USED');
  });

  it('rejects an expired invite with 410 INVITE_EXPIRED', async () => {
    const { token, inviteId } = await createInvite('late@example.com');
    await ctx.prisma.invite.update({
      where: { id: inviteId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const invitee = await signUpUser(ctx, 'late@example.com');
    const response = await invitee.client.post(`${API}/invites/${token}/accept`);
    expect(response.statusCode).toBe(410);
    expect(invitee.client.json<{ error: { code: string } }>(response).error.code).toBe('INVITE_EXPIRED');

    const preview = await ctx.client().get(`${API}/invites/${token}`);
    expect(preview.statusCode).toBe(200);
    expect(ctx.client().json<{ data: { state: string } }>(preview).data.state).toBe('EXPIRED');
  });

  it('rejects a revoked invite with 410 INVITE_REVOKED', async () => {
    const { token, inviteId } = await createInvite('revoked@example.com');
    const revoke = await owner.client.post(
      `${API}/workspaces/${workspace.workspace.id}/invites/${inviteId}/revoke`,
    );
    expect(revoke.statusCode).toBe(200);

    const invitee = await signUpUser(ctx, 'revoked@example.com');
    const response = await invitee.client.post(`${API}/invites/${token}/accept`);
    expect(response.statusCode).toBe(410);
    expect(invitee.client.json<{ error: { code: string } }>(response).error.code).toBe('INVITE_REVOKED');
  });

  it('refuses to accept with a different email (409 INVITE_EMAIL_MISMATCH)', async () => {
    const { token } = await createInvite('intended@example.com');
    const stranger = await signUpUser(ctx, 'stranger@example.com');
    const response = await stranger.client.post(`${API}/invites/${token}/accept`);
    expect(response.statusCode).toBe(409);
    expect(stranger.client.json<{ error: { code: string } }>(response).error.code).toBe('INVITE_EMAIL_MISMATCH');
  });

  it('refuses a second invite for the same pending email (409 INVITE_EXISTS)', async () => {
    await createInvite('twice@example.com');
    const response = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/invites`, {
      email: 'twice@example.com',
      role: 'MEMBER',
    });
    expect(response.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe('INVITE_EXISTS');
  });

  it('refuses to invite an existing member (409 ALREADY_MEMBER)', async () => {
    const response = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/invites`, {
      email: 'owner@example.com',
      role: 'MEMBER',
    });
    expect(response.statusCode).toBe(409);
    expect(owner.client.json<{ error: { code: string } }>(response).error.code).toBe('ALREADY_MEMBER');
  });

  it('does not let an Admin invite an Owner (422 ROLE_NOT_ALLOWED)', async () => {
    const admin = await signUpUser(ctx, 'admin-inviter@example.com');
    // Owner invites the Admin first.
    const first = await owner.client.post(`${API}/workspaces/${workspace.workspace.id}/invites`, {
      email: 'admin-inviter@example.com',
      role: 'ADMIN',
    });
    const token = owner.client
      .json<{ data: { inviteUrl: string } }>(first)
      .data.inviteUrl.split('/invites/')[1] ?? '';
    await admin.client.post(`${API}/invites/${token}/accept`);

    const response = await admin.client.post(`${API}/workspaces/${workspace.workspace.id}/invites`, {
      email: 'another-owner@example.com',
      role: 'OWNER',
    });
    expect(response.statusCode).toBe(422);
    expect(admin.client.json<{ error: { code: string } }>(response).error.code).toBe('ROLE_NOT_ALLOWED');
  });

  it('returns 404 for an unknown token', async () => {
    const response = await ctx.client().get(`${API}/invites/not-a-real-token`);
    expect(response.statusCode).toBe(404);
  });

  it('works for an existing user as well as a new one', async () => {
    const existing = await signUpUser(ctx, 'existing@example.com', TEST_PASSWORD);
    const { token } = await createInvite('existing@example.com', 'VIEWER');
    const response = await existing.client.post(`${API}/invites/${token}/accept`);
    expect(response.statusCode).toBe(200);
    const membership = await ctx.prisma.membership.findFirst({
      where: { workspaceId: workspace.workspace.id, userId: existing.userId },
    });
    expect(membership?.role).toBe('VIEWER');
  });
});
