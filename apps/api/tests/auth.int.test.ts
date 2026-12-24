import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/lib/crypto';
import {
  API,
  TEST_PASSWORD,
  createTestContext,
  signUpUser,
  truncateAll,
  type TestContext,
} from './helpers/app';
import { disconnectTestPrisma, runMigrations } from './helpers/db';

/**
 * FR-01 / FR-02 — requires PostgreSQL (`npm run test:int -w apps/api`).
 */
describe('auth', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    await runMigrations();
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await truncateAll();
  });

  afterAll(async () => {
    await ctx.close();
    await disconnectTestPrisma();
  });

  it('signs up, returns the user and sets httpOnly SameSite=Lax cookies', async () => {
    const client = ctx.client();
    const response = await client.post(`${API}/auth/signup`, {
      email: 'New.User@Example.com',
      password: TEST_PASSWORD,
    });

    expect(response.statusCode).toBe(201);
    const body = client.json<{ data: { user: { id: string; email: string } } }>(response);
    expect(body.data.user.email).toBe('new.user@example.com');

    const setCookie = response.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie.join('\n') : String(setCookie ?? '');
    expect(cookies).toContain('ttb_session=');
    expect(cookies).toContain('HttpOnly');
    expect(cookies).toContain('SameSite=Lax');
    expect(cookies).toContain('ttb_csrf=');

    // The raw token is never stored — only its SHA-256 hash.
    const session = await ctx.prisma.session.findFirst();
    expect(session).not.toBeNull();
    expect(session?.tokenHash).not.toBe(client.sessionCookie);
    expect(session?.tokenHash).toHaveLength(64);
  });

  it('rejects a duplicate email with 409 EMAIL_TAKEN', async () => {
    await signUpUser(ctx, 'dup@example.com');
    const client = ctx.client();
    const response = await client.post(`${API}/auth/signup`, {
      email: 'dup@example.com',
      password: TEST_PASSWORD,
    });
    expect(response.statusCode).toBe(409);
    expect(client.json<{ error: { code: string } }>(response).error.code).toBe('EMAIL_TAKEN');
  });

  it('returns one generic message for a wrong password', async () => {
    await signUpUser(ctx, 'generic@example.com');
    const client = ctx.client();
    const response = await client.post(`${API}/auth/signin`, {
      email: 'generic@example.com',
      password: 'wrong-password',
    });
    expect(response.statusCode).toBe(401);
    const body = client.json<{ error: { code: string; message: string } }>(response);
    expect(body.error.code).toBe('INVALID_CREDENTIALS');
    expect(body.error.message).toBe('Email or password is incorrect.');
  });

  it('locks the account after 5 failed attempts', async () => {
    await signUpUser(ctx, 'lock@example.com');
    const client = ctx.client();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await client.post(`${API}/auth/signin`, {
        email: 'lock@example.com',
        password: 'nope',
      });
      expect(response.statusCode).toBe(401);
    }

    const locked = await client.post(`${API}/auth/signin`, {
      email: 'lock@example.com',
      password: TEST_PASSWORD,
    });
    expect(locked.statusCode).toBe(429);
    expect(client.json<{ error: { code: string } }>(locked).error.code).toBe('AUTH_LOCKED');
    expect(locked.headers['retry-after']).toBeDefined();
  });

  it('rate limits the 11th auth request from one IP within a minute', async () => {
    const client = ctx.client();
    let limited = false;
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await client.post(`${API}/auth/signin`, {
        email: `nobody${attempt}@example.com`,
        password: 'whatever',
      });
      if (response.statusCode === 429) {
        expect(client.json<{ error: { code: string } }>(response).error.code).toBe('RATE_LIMITED');
        expect(response.headers['retry-after']).toBeDefined();
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });

  it('rotates the session on sign-in', async () => {
    const user = await signUpUser(ctx, 'rotate@example.com');
    const firstCookie = user.client.sessionCookie;
    expect(firstCookie).toBeDefined();

    const response = await user.client.post(`${API}/auth/signin`, {
      email: 'rotate@example.com',
      password: TEST_PASSWORD,
    });
    expect(response.statusCode).toBe(200);

    const sessions = await ctx.prisma.session.findMany({ where: { userId: user.userId } });
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((session) => session.revokedAt !== null)).toHaveLength(1);
    expect(user.client.sessionCookie).not.toBe(firstCookie);
  });

  it('returns user, memberships and lastWorkspaceId from GET /auth/me', async () => {
    const user = await signUpUser(ctx, 'me@example.com');
    const response = await user.client.get(`${API}/auth/me`);
    expect(response.statusCode).toBe(200);
    const body = user.client.json<{
      data: { user: { email: string }; memberships: unknown[]; lastWorkspaceId: string | null };
    }>(response);
    expect(body.data.user.email).toBe('me@example.com');
    expect(body.data.memberships).toEqual([]);
    expect(body.data.lastWorkspaceId).toBeNull();
  });

  it('invalidates the session server-side on sign-out (replayed token → 401)', async () => {
    const user = await signUpUser(ctx, 'signout@example.com');
    const token = user.client.sessionCookie as string;

    const signOut = await user.client.post(`${API}/auth/signout`);
    expect(signOut.statusCode).toBe(204);

    const replay = ctx.client();
    replay.cookies.set('ttb_session', token);
    const me = await replay.get(`${API}/auth/me`);
    expect(me.statusCode).toBe(401);
    expect(replay.json<{ error: { code: string } }>(me).error.code).toBe('UNAUTHENTICATED');
  });

  it('refuses a state-changing request without the CSRF header', async () => {
    const user = await signUpUser(ctx, 'csrf@example.com');
    const response = await user.client.patch(
      `${API}/auth/me`,
      { displayName: 'Nope' },
      { csrf: false },
    );
    expect(response.statusCode).toBe(403);
    expect(user.client.json<{ error: { code: string } }>(response).error.code).toBe('CSRF_INVALID');
  });

  it('refuses a state-changing request with a mismatched CSRF header', async () => {
    const user = await signUpUser(ctx, 'csrf2@example.com');
    const response = await user.client.patch(
      `${API}/auth/me`,
      { displayName: 'Nope' },
      { csrf: 'deadbeef' },
    );
    expect(response.statusCode).toBe(403);
  });

  it('rejects a non-JSON body with 415', async () => {
    const client = ctx.client();
    const response = await client.request('POST', `${API}/auth/signup`, {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: undefined,
    });
    // No body → the JSON-only rule does not apply; the request fails validation instead.
    expect([400, 415]).toContain(response.statusCode);

    const withBody = await ctx.app.inject({
      method: 'POST',
      url: `${API}/auth/signup`,
      payload: 'email=a%40b.com&password=Passw0rd%21',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(withBody.statusCode).toBe(415);
  });

  it('returns the CSRF token for the current session', async () => {
    const user = await signUpUser(ctx, 'csrftoken@example.com');
    const response = await user.client.get(`${API}/auth/csrf`);
    expect(response.statusCode).toBe(200);
    const token = user.client.json<{ data: { csrfToken: string } }>(response).data.csrfToken;
    expect(token).toBe(user.client.csrf);
  });

  // FR-23 (P2): `emailVerifiedAt` is part of `UserDto` and never gates anything (D5).
  it('reports emailVerifiedAt as null on signup and non-null after verifying', async () => {
    const client = ctx.client();
    const signup = await client.post(`${API}/auth/signup`, {
      email: 'verified@example.com',
      password: TEST_PASSWORD,
    });
    expect(signup.statusCode).toBe(201);
    const created = client.json<{
      data: { user: { id: string; emailVerifiedAt: string | null } };
    }>(signup).data.user;
    expect(created.emailVerifiedAt).toBeNull();

    const me = await client.get(`${API}/auth/me`);
    expect(
      client.json<{ data: { user: { emailVerifiedAt: string | null } } }>(me).data.user
        .emailVerifiedAt,
    ).toBeNull();

    const raw = 'e'.repeat(43);
    await ctx.prisma.emailToken.create({
      data: {
        userId: created.id,
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: sha256Hex(raw),
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const verify = await ctx.client().post(`${API}/auth/email/verify`, { token: raw });
    expect(verify.statusCode).toBe(200);

    const after = await client.get(`${API}/auth/me`);
    expect(
      client.json<{ data: { user: { emailVerifiedAt: string | null } } }>(after).data.user
        .emailVerifiedAt,
    ).toEqual(expect.any(String));
  });

  it('boots a public health probe without a session', async () => {
    const client = ctx.client();
    const response = await client.get(`${API}/health`);
    expect(response.statusCode).toBe(200);
    expect(client.json<{ data: { ok: boolean } }>(response).data.ok).toBe(true);
  });
});
