import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_IDLE_MS, SESSION_TOUCH_MS } from '../env';
import { sha256Hex } from '../lib/crypto';
import { UnauthenticatedError } from '../lib/errors';
import { SESSION_COOKIE } from '../plugins/security';

/**
 * Routes that must work without a session. Matched on the raw path (prefix included) so the
 * allow-list does not depend on Fastify's route-table internals.
 */
const PUBLIC_ROUTES: Array<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/api\/v1\/auth\/signup$/ },
  { method: 'POST', pattern: /^\/api\/v1\/auth\/signin$/ },
  // P2 (FR-22 / FR-23): token-authenticated, so there is no session yet. `email/resend`
  // stays authenticated — it acts on the caller's own account.
  { method: 'POST', pattern: /^\/api\/v1\/auth\/password\/forgot$/ },
  { method: 'POST', pattern: /^\/api\/v1\/auth\/password\/reset$/ },
  { method: 'POST', pattern: /^\/api\/v1\/auth\/email\/verify$/ },
  { method: 'GET', pattern: /^\/api\/v1\/health$/ },
  { method: 'GET', pattern: /^\/api\/v1\/invites\/[^/]+$/ },
];

export function isPublicRoute(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? url;
  return PUBLIC_ROUTES.some((route) => route.method === method && route.pattern.test(path));
}

/**
 * `onRequest` hook for the whole `/api/v1` scope (§4.3, §7.1):
 *   cookie → sha256 → `sessions` row (`revoked_at IS NULL AND expires_at > now()`)
 *   → `req.auth = { userId, sessionId, csrfToken }`
 *   → sliding expiry: if `now - last_used_at > SESSION_TOUCH_THRESHOLD_MIN`, extend both
 *   → otherwise 401 UNAUTHENTICATED.
 *
 * There is no in-memory session store: every instance reads the same row (NFR-09).
 */
export function createAuthenticateHook(app: FastifyInstance) {
  return async function authenticate(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    if (isPublicRoute(req.method, req.url)) return;

    const rawToken = req.cookies?.[SESSION_COOKIE];
    if (!rawToken) throw new UnauthenticatedError();

    const session = await app.prisma.session.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
    });

    const now = new Date();
    if (!session || session.revokedAt !== null || session.expiresAt.getTime() <= now.getTime()) {
      throw new UnauthenticatedError();
    }

    req.auth = {
      userId: session.userId,
      sessionId: session.id,
      csrfToken: session.csrfToken,
    };

    if (now.getTime() - session.lastUsedAt.getTime() > SESSION_TOUCH_MS) {
      await app.prisma.session.update({
        where: { id: session.id },
        data: {
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
        },
      });
    }
  };
}
