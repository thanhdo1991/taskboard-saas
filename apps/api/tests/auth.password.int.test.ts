import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from '../src/server';
import { sha256Hex } from '../src/lib/crypto';
import { emailService } from '../src/services/email';
import {
  API,
  TEST_PASSWORD,
  TestClient,
  addMember,
  createTaskFor,
  createTestContext,
  createWorkspaceFor,
  signUpUser,
  truncateAll,
  type TestContext,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/**
 * FR-22 (password reset) and FR-23 (email verification) — requires PostgreSQL.
 *
 * In `NODE_ENV=test` `exposeEmailLinks` resolves to `true`, so `devResetUrl` is the way the
 * tests obtain a raw reset token. The flag-off assertions build a second server instance with
 * `buildServer({ exposeEmailLinks: false })` (D1) — no module gymnastics.
 */
describe('account recovery and verification', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  async function forgot(client: TestClient, email: string) {
    return client.post(`${API}/auth/password/forgot`, { email });
  }

  /** Runs forgot with the default (dev) server and returns the raw token from `devResetUrl`. */
  async function requestResetToken(email: string): Promise<string> {
    const client = ctx.client();
    const response = await forgot(client, email);
    expect(response.statusCode).toBe(202);
    const data = client.json<{ data: { ok: true; devResetUrl?: string } }>(response).data;
    expect(data.devResetUrl).toBeDefined();
    const token = new URL(String(data.devResetUrl)).searchParams.get('token');
    expect(token).toBeTruthy();
    return token as string;
  }

  /** Inserts a verification token with a known raw value (signup's own token is never exposed). */
  async function insertVerificationToken(userId: string, raw: string, expiresAt?: Date) {
    await ctx.prisma.emailToken.create({
      data: {
        userId,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: sha256Hex(raw),
        expiresAt: expiresAt ?? new Date(Date.now() + 24 * 3600_000),
      },
    });
  }

  // -------------------------------------------------------------------------
  // FR-22 — forgot
  // -------------------------------------------------------------------------

  describe('POST /auth/password/forgot', () => {
    it('answers 202 { ok: true } with no devResetUrl for an unknown address', async () => {
      const client = ctx.client();
      const response = await forgot(client, 'nobody@example.com');
      expect(response.statusCode).toBe(202);
      const data = client.json<{ data: Record<string, unknown> }>(response).data;
      expect(data).toEqual({ ok: true });
      expect('devResetUrl' in data).toBe(false);
      expect(await ctx.prisma.emailToken.count()).toBe(0);
    });

    it('answers a byte-identical body for a known address when exposeEmailLinks is off', async () => {
      await signUpUser(ctx, 'known@example.com');
      const appOff = await buildServer({ logger: false, exposeEmailLinks: false });
      await appOff.ready();
      try {
        const client = new TestClient(appOff);
        const unknown = await forgot(client, 'ghost@example.com');
        const known = await forgot(client, 'known@example.com');

        expect(unknown.statusCode).toBe(202);
        expect(known.statusCode).toBe(202);
        expect(known.body).toBe(unknown.body);

        const data = client.json<{ data: Record<string, unknown> }>(known).data;
        expect(data).toEqual({ ok: true });
        expect('devResetUrl' in data).toBe(false);
      } finally {
        await appOff.close();
      }
    });

    it('returns devResetUrl with a raw token when the flag is on, and stores only its hash', async () => {
      const user = await signUpUser(ctx, 'resetme@example.com');
      const raw = await requestResetToken('resetme@example.com');

      const row = await ctx.prisma.emailToken.findFirst({
        where: { userId: user.userId, purpose: 'PASSWORD_RESET' },
      });
      expect(row).not.toBeNull();
      expect(row?.tokenHash).toBe(sha256Hex(raw));
      expect(row?.usedAt).toBeNull();
      expect(JSON.stringify(row)).not.toContain(raw);

      // The raw token never appears in the response of a *different* request.
      const other = ctx.client();
      const otherResponse = await forgot(other, 'ghost@example.com');
      expect(otherResponse.body).not.toContain(raw);
    });

    it('still answers the same 202 when the transport reports a failure or throws', async () => {
      await signUpUser(ctx, 'transport@example.com');

      const notSent = vi
        .spyOn(emailService, 'sendPasswordReset')
        .mockResolvedValue({ sent: false, reason: 'smtp transport is not configured in P0' });
      const client = ctx.client();
      const first = await forgot(client, 'transport@example.com');
      expect(first.statusCode).toBe(202);
      expect(notSent).toHaveBeenCalled();

      vi.spyOn(emailService, 'sendPasswordReset').mockRejectedValue(new Error('boom'));
      const second = await forgot(client, 'transport@example.com');
      expect(second.statusCode).toBe(202);
      expect(client.json<{ data: { ok: boolean } }>(second).data.ok).toBe(true);
    });

    it('throttles the 4th forgot for the same address with 429 and Retry-After', async () => {
      const client = ctx.client();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await forgot(client, 'throttle@example.com');
        expect(response.statusCode).toBe(202);
      }
      const limited = await forgot(client, 'throttle@example.com');
      expect(limited.statusCode).toBe(429);
      expect(client.json<{ error: { code: string } }>(limited).error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('counts unknown addresses against the same limit (no existence leak)', async () => {
      const client = ctx.client();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await forgot(client, 'missing-person@example.com');
        expect(response.statusCode).toBe(202);
      }
      const limited = await forgot(client, 'missing-person@example.com');
      expect(limited.statusCode).toBe(429);
      expect(client.json<{ error: { code: string } }>(limited).error.code).toBe('RATE_LIMITED');
    });
  });

  // -------------------------------------------------------------------------
  // FR-22 — reset
  // -------------------------------------------------------------------------

  describe('POST /auth/password/reset', () => {
    it('sets the new password, revokes every session and sets no cookie', async () => {
      const user = await signUpUser(ctx, 'reset@example.com');
      const otherDevice = ctx.client();
      const signedIn = await otherDevice.post(`${API}/auth/signin`, {
        email: 'reset@example.com',
        password: TEST_PASSWORD,
      });
      expect(signedIn.statusCode).toBe(200);

      const raw = await requestResetToken('reset@example.com');
      const anon = ctx.client();
      const response = await anon.post(`${API}/auth/password/reset`, {
        token: raw,
        password: 'BrandNewPass1!',
      });

      expect(response.statusCode).toBe(200);
      expect(anon.json<{ data: { ok: boolean } }>(response).data.ok).toBe(true);
      expect(response.headers['set-cookie']).toBeUndefined();

      // Every session of that user is dead: both clients are 401 on their next request.
      expect((await user.client.get(`${API}/auth/me`)).statusCode).toBe(401);
      expect((await otherDevice.get(`${API}/auth/me`)).statusCode).toBe(401);

      // The new password works, the old one does not.
      const fresh = ctx.client();
      const newSignIn = await fresh.post(`${API}/auth/signin`, {
        email: 'reset@example.com',
        password: 'BrandNewPass1!',
      });
      expect(newSignIn.statusCode).toBe(200);

      const oldSignIn = await ctx.client().post(`${API}/auth/signin`, {
        email: 'reset@example.com',
        password: TEST_PASSWORD,
      });
      expect(oldSignIn.statusCode).toBe(401);
    });

    it('rejects a reused, unknown or expired token with 400 RESET_TOKEN_INVALID', async () => {
      await signUpUser(ctx, 'once@example.com');
      const raw = await requestResetToken('once@example.com');

      const first = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: raw, password: 'BrandNewPass1!' });
      expect(first.statusCode).toBe(200);

      const reused = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: raw, password: 'AnotherPass1!' });
      expect(reused.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(reused).error.code).toBe(
        'RESET_TOKEN_INVALID',
      );

      const unknown = await ctx
        .client()
        .post(`${API}/auth/password/reset`, {
          token: 'x'.repeat(43),
          password: 'BrandNewPass1!',
        });
      expect(unknown.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(unknown).error.code).toBe(
        'RESET_TOKEN_INVALID',
      );

      // Expired: move the row's expiry into the past.
      const second = await requestResetToken('once@example.com');
      await ctx.prisma.$executeRawUnsafe(
        `UPDATE email_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = '${sha256Hex(second)}'`,
      );
      const expired = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: second, password: 'BrandNewPass1!' });
      expect(expired.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(expired).error.code).toBe(
        'RESET_TOKEN_INVALID',
      );

      // The password never changed for the failed attempts.
      const signIn = await ctx.client().post(`${API}/auth/signin`, {
        email: 'once@example.com',
        password: 'BrandNewPass1!',
      });
      expect(signIn.statusCode).toBe(200);
    });

    it('issuing a second token invalidates the first (supersede on issue)', async () => {
      await signUpUser(ctx, 'supersede@example.com');
      const first = await requestResetToken('supersede@example.com');
      const second = await requestResetToken('supersede@example.com');

      const stale = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: first, password: 'BrandNewPass1!' });
      expect(stale.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(stale).error.code).toBe(
        'RESET_TOKEN_INVALID',
      );

      const fresh = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: second, password: 'BrandNewPass1!' });
      expect(fresh.statusCode).toBe(200);
    });

    it('rejects a 7-character password with 400 VALIDATION_FAILED and leaves the token usable', async () => {
      await signUpUser(ctx, 'policy@example.com');
      const raw = await requestResetToken('policy@example.com');

      const tooShort = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: raw, password: 'short12' });
      expect(tooShort.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(tooShort).error.code).toBe(
        'VALIDATION_FAILED',
      );

      const row = await ctx.prisma.emailToken.findFirst({
        where: { tokenHash: sha256Hex(raw) },
      });
      expect(row?.usedAt).toBeNull();

      const ok = await ctx
        .client()
        .post(`${API}/auth/password/reset`, { token: raw, password: 'LongEnough1!' });
      expect(ok.statusCode).toBe(200);
    });

    it('lets exactly one of three concurrent resets with the same token win', async () => {
      await signUpUser(ctx, 'race@example.com');
      const raw = await requestResetToken('race@example.com');

      const responses = await Promise.all(
        ['OnePass123!', 'TwoPass123!', 'ThreePass123!'].map((password) =>
          ctx.client().post(`${API}/auth/password/reset`, { token: raw, password }),
        ),
      );

      const statuses = responses.map((response) => response.statusCode).sort();
      expect(statuses).toEqual([200, 400, 400]);
      for (const response of responses.filter((item) => item.statusCode === 400)) {
        expect(ctx.client().json<{ error: { code: string } }>(response).error.code).toBe(
          'RESET_TOKEN_INVALID',
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  // FR-23 — verify / resend
  // -------------------------------------------------------------------------

  describe('POST /auth/email/verify and /auth/email/resend', () => {
    it('signup issues exactly one EMAIL_VERIFICATION token and leaves the account unverified', async () => {
      const user = await signUpUser(ctx, 'verify@example.com');

      const tokens = await ctx.prisma.emailToken.findMany({
        where: { userId: user.userId, purpose: 'EMAIL_VERIFICATION' },
      });
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.tokenHash).toHaveLength(64);
      expect(tokens[0]?.usedAt).toBeNull();

      const me = await user.client.get(`${API}/auth/me`);
      expect(
        user.client.json<{ data: { user: { emailVerifiedAt: string | null } } }>(me).data.user
          .emailVerifiedAt,
      ).toBeNull();
    });

    it('verifies once, then rejects a replay of the same token with 400', async () => {
      const user = await signUpUser(ctx, 'verify2@example.com');
      const raw = 'v'.repeat(43);
      await insertVerificationToken(user.userId, raw);

      const first = await ctx.client().post(`${API}/auth/email/verify`, { token: raw });
      expect(first.statusCode).toBe(200);
      const payload = ctx.client().json<{
        data: { verified: boolean; user: { emailVerifiedAt: string | null } };
      }>(first).data;
      expect(payload.verified).toBe(true);
      expect(payload.user.emailVerifiedAt).toEqual(expect.any(String));

      const me = await user.client.get(`${API}/auth/me`);
      expect(
        user.client.json<{ data: { user: { emailVerifiedAt: string | null } } }>(me).data.user
          .emailVerifiedAt,
      ).toEqual(expect.any(String));

      const replay = await ctx.client().post(`${API}/auth/email/verify`, { token: raw });
      expect(replay.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(replay).error.code).toBe(
        'VERIFICATION_TOKEN_INVALID',
      );
    });

    it('is idempotent for an already-verified account with a fresh token', async () => {
      const user = await signUpUser(ctx, 'idempotent@example.com');
      const first = 'a'.repeat(43);
      await insertVerificationToken(user.userId, first);
      const verifyFirst = await ctx.client().post(`${API}/auth/email/verify`, { token: first });
      expect(verifyFirst.statusCode).toBe(200);
      const original = ctx.client().json<{
        data: { user: { emailVerifiedAt: string } };
      }>(verifyFirst).data.user.emailVerifiedAt;

      const second = 'b'.repeat(43);
      await insertVerificationToken(user.userId, second);
      const verifySecond = await ctx.client().post(`${API}/auth/email/verify`, { token: second });
      expect(verifySecond.statusCode).toBe(200);
      expect(
        ctx.client().json<{ data: { user: { emailVerifiedAt: string } } }>(verifySecond).data.user
          .emailVerifiedAt,
      ).toBe(original);
    });

    it('rejects an unknown verification token with 400 VERIFICATION_TOKEN_INVALID', async () => {
      const response = await ctx
        .client()
        .post(`${API}/auth/email/verify`, { token: 'z'.repeat(43) });
      expect(response.statusCode).toBe(400);
      expect(ctx.client().json<{ error: { code: string } }>(response).error.code).toBe(
        'VERIFICATION_TOKEN_INVALID',
      );
    });

    it('resends at most 3 times per hour and is a no-op for an already-verified account', async () => {
      const user = await signUpUser(ctx, 'resend@example.com');
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await user.client.post(`${API}/auth/email/resend`);
        expect(response.statusCode).toBe(202);
        expect(user.client.json<{ data: { ok: boolean } }>(response).data.ok).toBe(true);
      }
      const limited = await user.client.post(`${API}/auth/email/resend`);
      expect(limited.statusCode).toBe(429);
      expect(user.client.json<{ error: { code: string } }>(limited).error.code).toBe(
        'RATE_LIMITED',
      );
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    });

    it('issues no token row when resending for an already-verified account', async () => {
      const user = await signUpUser(ctx, 'verified-resend@example.com');
      const raw = 'c'.repeat(43);
      await insertVerificationToken(user.userId, raw);
      await ctx.client().post(`${API}/auth/email/verify`, { token: raw });

      const before = await ctx.prisma.emailToken.count({ where: { userId: user.userId } });
      const response = await user.client.post(`${API}/auth/email/resend`);
      expect(response.statusCode).toBe(202);
      expect(await ctx.prisma.emailToken.count({ where: { userId: user.userId } })).toBe(before);
    });
  });

  // -------------------------------------------------------------------------
  // PQ5 (D5) — never block: an unverified member keeps every capability
  // -------------------------------------------------------------------------

  it('never blocks an unverified member from creating, commenting and moving a task', async () => {
    const owner = await signUpUser(ctx, 'owner-pq5@example.com');
    const workspace = await createWorkspaceFor(owner, 'Acme');
    const member = await addMember(
      ctx,
      owner,
      workspace.workspace.id,
      'member-pq5@example.com',
      'MEMBER',
    );

    const memberRow = await ctx.prisma.user.findUniqueOrThrow({ where: { id: member.userId } });
    expect(memberRow.emailVerifiedAt).toBeNull();

    const task = await createTaskFor(member, workspace.project.id, { title: 'Unverified work' });
    expect(task.id).toBeTruthy();

    const comment = await member.client.post(`${API}/tasks/${task.id}/comments`, {
      body: 'Still allowed',
    });
    expect(comment.statusCode).toBe(201);

    const move = await member.client.post(`${API}/tasks/${task.id}/move`, {
      status: 'IN_PROGRESS',
    });
    expect(move.statusCode).toBe(200);
  });
});
