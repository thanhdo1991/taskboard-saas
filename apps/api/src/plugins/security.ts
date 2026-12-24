import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { env, SESSION_IDLE_MS } from '../env';
import { safeEqual } from '../lib/crypto';
import { AppError, ForbiddenError } from '../lib/errors';

export const SESSION_COOKIE = 'ttb_session';
export const CSRF_COOKIE = 'ttb_csrf';

const CSRF_PROTECTED_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

/**
 * FR-27 (D12): the **only** routes allowed to send a form body. A path-scoped allow-list, the
 * same shape as `PUBLIC_ROUTES` in `authenticate.ts` - every other route still gets 415.
 * CSRF is untouched: the upload route is authenticated, so `X-CSRF-Token` is still required.
 */
const MULTIPART_ROUTES: Array<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/api\/v1\/tasks\/[0-9a-fA-F-]{36}\/attachments$/ },
];

export function isMultipartRoute(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? url;
  return MULTIPART_ROUTES.some((route) => route.method === method && route.pattern.test(path));
}

/**
 * `@fastify/cookie`, `@fastify/cors` (credentials), `@fastify/helmet`.
 * Helmet's CSP is disabled: this is a JSON API, the SPA owns the document policy.
 */
async function securityPlugin(app: FastifyInstance): Promise<void> {
  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });

  await app.register(cors, {
    origin: [env.WEB_ORIGIN],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-csrf-token', 'x-request-id'],
    exposedHeaders: ['x-request-id', 'retry-after'],
    maxAge: 600,
  });

  await app.register(cookie, {
    parseOptions: { path: '/', httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE },
  });
}

export default fp(securityPlugin, { name: 'ttb-security' });

/** Issues the session + CSRF cookie pair (§7.1, §7.2). */
export function setAuthCookies(reply: FastifyReply, rawToken: string, csrfToken: string): void {
  const maxAge = Math.floor(SESSION_IDLE_MS / 1000);
  reply.setCookie(SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge,
  });
  // Readable by the SPA on purpose — it is echoed back in the X-CSRF-Token header.
  reply.setCookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge,
  });
}

export function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  reply.clearCookie(CSRF_COOKIE, { path: '/' });
}

/**
 * Double-submit CSRF bound to the session (§7.2): the header must equal
 * `sessions.csrf_token` for the cookie that authenticated this request.
 * Runs as a `preHandler`, i.e. after `authenticate` has populated `req.auth`.
 */
export async function csrfGuard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!CSRF_PROTECTED_METHODS.has(req.method)) return;
  if (!req.auth) return; // public routes have no session to bind a token to

  const header = req.headers['x-csrf-token'];
  const provided = Array.isArray(header) ? header[0] : header;
  if (!provided || !safeEqual(provided, req.auth.csrfToken)) {
    throw new ForbiddenError('CSRF_INVALID');
  }
}

/**
 * `Content-Type: application/json` is required on every POST/PATCH/PUT with a body —
 * this alone blocks HTML-form CSRF (§4.1). Routes with no body (sign-out, archive) are exempt.
 */
export async function requireJsonContentType(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!BODY_METHODS.has(req.method)) return;
  // FR-27: the single attachment-upload route is exempt; nothing else is.
  if (isMultipartRoute(req.method, req.url)) return;

  const contentLength = Number(req.headers['content-length'] ?? 0);
  const hasBody = contentLength > 0 || req.headers['transfer-encoding'] !== undefined;
  if (!hasBody) return;

  const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new AppError('VALIDATION_FAILED', 415, 'Content-Type must be application/json');
  }
}
