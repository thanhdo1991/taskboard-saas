import {
  EMAIL_VERIFICATION_TTL_H,
  PASSWORD_RESET_TTL_MIN,
  RESET_ACCOUNT_LIMIT_PER_HOUR,
  VERIFY_RESEND_PER_HOUR,
  forgotPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { env } from '../env';
import { parseWith } from '../lib/validate';
import { requireAuth } from '../middleware/guards';
import { clientIp, rateLimit } from '../plugins/rateLimit';
import { SESSION_COOKIE, clearAuthCookies, setAuthCookies } from '../plugins/security';
import * as authService from '../services/authService';
import {
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  emailService,
} from '../services/email';

/**
 * FR-01 / FR-02. Sign-up and sign-in are the only public routes that create state;
 * they are exempt from the CSRF header (there is no session yet) and are protected by
 * `SameSite=Lax` + JSON-only bodies + the per-IP rate limit (§4.1, §7.4).
 *
 * P2 adds FR-22 (password reset) and FR-23 (email verification). The three token routes are
 * public (there is no session yet); `POST /auth/email/resend` stays authenticated.
 */
export default async function authRoutes(app: FastifyInstance): Promise<void> {
  const ipLimit = rateLimit({
    key: (req) => authService.authIpKey(clientIp(req)),
    windowSec: 60,
    limit: env.RATE_LIMIT_AUTH_PER_MIN,
  });

  // FR-22 — 10 per 15 min per IP for forgot + reset (the only env-overridable P2 limit).
  const resetIpLimit = rateLimit({
    key: (req) => `reset:ip:${clientIp(req)}`,
    windowSec: 900,
    limit: env.RATE_LIMIT_RESET_IP_PER_15MIN,
  });

  // FR-22 — 3 per hour per submitted email, incremented for unknown addresses too.
  const resetAccountLimit = rateLimit({
    key: (req) => authService.resetAccountKey(bodyEmail(req)),
    windowSec: 3600,
    limit: RESET_ACCOUNT_LIMIT_PER_HOUR,
  });

  // FR-23 — 3 resends per hour per user.
  const resendLimit = rateLimit({
    key: (req) => `verify:user:${requireAuth(req).userId}`,
    windowSec: 3600,
    limit: VERIFY_RESEND_PER_HOUR,
  });

  app.post('/auth/signup', { preHandler: [ipLimit] }, async (req, reply) => {
    const input = parseWith(signUpSchema, req.body);
    const result = await authService.signUp(app.prisma, input, {
      ip: clientIp(req),
      userAgent: headerString(req.headers['user-agent']),
    });
    setAuthCookies(reply, result.rawToken, result.csrfToken);
    // FR-23: sent after the transaction committed, so a transport failure never changes the 201.
    await sendVerificationEmail(result.user.email, result.verificationToken);
    return reply.status(201).send({ data: { user: authService.toUserDto(result.user) } });
  });

  app.post('/auth/signin', { preHandler: [ipLimit] }, async (req, reply) => {
    const input = parseWith(signInSchema, req.body);
    const previousToken = req.cookies?.[SESSION_COOKIE] ?? null;
    const result = await authService.signIn(
      app.prisma,
      input,
      { ip: clientIp(req), userAgent: headerString(req.headers['user-agent']) },
      previousToken,
    );
    setAuthCookies(reply, result.rawToken, result.csrfToken);
    return reply.send({
      data: {
        user: result.user,
        memberships: result.memberships,
        lastWorkspaceId: result.lastWorkspaceId,
      },
    });
  });

  app.post('/auth/signout', async (req, reply) => {
    const auth = requireAuth(req);
    await authService.signOut(app.prisma, auth.sessionId);
    clearAuthCookies(reply);
    return reply.status(204).send();
  });

  app.get('/auth/me', async (req) => {
    const auth = requireAuth(req);
    return { data: await authService.getMe(app.prisma, auth.userId) };
  });

  app.patch('/auth/me', async (req) => {
    const auth = requireAuth(req);
    const input = parseWith(updateProfileSchema, req.body);
    const user = await authService.updateProfile(app.prisma, auth.userId, input);
    return { data: { user } };
  });

  app.get('/auth/csrf', async (req) => {
    const auth = requireAuth(req);
    return { data: { csrfToken: auth.csrfToken } };
  });

  /**
   * FR-22 — request a reset link. The 202 body never branches on account existence: the only
   * possible difference is `devResetUrl`, which exists solely when `exposeEmailLinks` is on
   * **and** a token was actually issued (an unknown address has no link, so it is never an
   * existence oracle).
   */
  app.post(
    '/auth/password/forgot',
    { preHandler: [ipLimit, resetIpLimit, resetAccountLimit] },
    async (req, reply) => {
      const input = parseWith(forgotPasswordSchema, req.body);
      const { rawToken } = await authService.requestPasswordReset(app.prisma, {
        email: input.email,
      });

      let resetUrl: string | null = null;
      if (rawToken) {
        resetUrl = `${env.WEB_ORIGIN}/reset-password?token=${rawToken}`;
        try {
          await emailService.sendPasswordReset(
            buildPasswordResetEmail({
              to: input.email,
              resetUrl,
              ttlMinutes: PASSWORD_RESET_TTL_MIN,
            }),
          );
        } catch {
          // A transport failure must never change the response.
        }
      }

      const devResetUrl =
        resetUrl !== null && app.ttbConfig.exposeEmailLinks ? resetUrl : undefined;
      return reply.status(202).send({ data: { ok: true, ...(devResetUrl ? { devResetUrl } : {}) } });
    },
  );

  /**
   * FR-22 — set a new password with a reset token. `parseWith` rejects a policy failure with
   * 400 VALIDATION_FAILED **before** the service runs, so the token stays untouched. No cookie
   * is set: every session of the user is revoked and the SPA navigates to `/signin?reset=1`.
   */
  app.post('/auth/password/reset', { preHandler: [ipLimit, resetIpLimit] }, async (req) => {
    const input = parseWith(resetPasswordSchema, req.body);
    await authService.resetPassword(app.prisma, { token: input.token, password: input.password });
    return { data: { ok: true } };
  });

  /** FR-23 — consume a verification token. Public: the link may be opened on another device. */
  app.post('/auth/email/verify', { preHandler: [ipLimit] }, async (req) => {
    const input = parseWith(verifyEmailSchema, req.body);
    const user = await authService.verifyEmail(app.prisma, { token: input.token });
    return { data: { verified: true, user } };
  });

  /**
   * FR-23 — resend the verification email. Authenticated (own account only); a no-op 202 when
   * the address is already verified, and it issues no token row in that case.
   */
  app.post('/auth/email/resend', { preHandler: [resendLimit] }, async (req, reply) => {
    const auth = requireAuth(req);
    const result = await authService.resendVerificationEmail(app.prisma, { userId: auth.userId });
    if (result.sent && result.rawToken && result.email) {
      await sendVerificationEmail(result.email, result.rawToken);
    }
    return reply.status(202).send({ data: { ok: true } });
  });
}

/** Best-effort verification mail — the result can never change a 201/202. */
async function sendVerificationEmail(to: string, rawToken: string): Promise<void> {
  const verifyUrl = `${env.WEB_ORIGIN}/verify-email?token=${rawToken}`;
  try {
    await emailService.sendEmailVerification(
      buildEmailVerificationEmail({ to, verifyUrl, ttlHours: EMAIL_VERIFICATION_TTL_H }),
    );
  } catch {
    // Never surfaced to the caller.
  }
}

/** The submitted email, only when it is a string — used solely as a rate-limit counter key. */
function bodyEmail(req: { body?: unknown }): string {
  const body = (req.body ?? {}) as { email?: unknown };
  return typeof body.email === 'string' ? body.email : '';
}

function headerString(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
