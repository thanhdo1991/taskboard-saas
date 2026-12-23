import { signInSchema, signUpSchema, updateProfileSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { env } from '../env';
import { parseWith } from '../lib/validate';
import { requireAuth } from '../middleware/guards';
import { clientIp, rateLimit } from '../plugins/rateLimit';
import { SESSION_COOKIE, clearAuthCookies, setAuthCookies } from '../plugins/security';
import * as authService from '../services/authService';

/**
 * FR-01 / FR-02. Sign-up and sign-in are the only public routes that create state;
 * they are exempt from the CSRF header (there is no session yet) and are protected by
 * `SameSite=Lax` + JSON-only bodies + the per-IP rate limit (§4.1, §7.4).
 */
export default async function authRoutes(app: FastifyInstance): Promise<void> {
  const ipLimit = rateLimit({
    key: (req) => authService.authIpKey(clientIp(req)),
    windowSec: 60,
    limit: env.RATE_LIMIT_AUTH_PER_MIN,
  });

  app.post('/auth/signup', { preHandler: [ipLimit] }, async (req, reply) => {
    const input = parseWith(signUpSchema, req.body);
    const result = await authService.signUp(app.prisma, input, {
      ip: clientIp(req),
      userAgent: headerString(req.headers['user-agent']),
    });
    setAuthCookies(reply, result.rawToken, result.csrfToken);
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
}

function headerString(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
