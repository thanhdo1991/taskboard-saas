import type { FastifyReply, FastifyRequest } from 'fastify';
import { RateLimitError } from '../lib/errors';
import { rateLimitService, secondsUntil } from '../services/rateLimitService';

export interface RateLimitOptions {
  /** Derives the counter key, e.g. `auth:ip:<ip>` or `login:acct:<hash>`. */
  key: (req: FastifyRequest) => string;
  windowSec: number;
  limit: number;
  code?: 'RATE_LIMITED' | 'AUTH_LOCKED';
}

/**
 * Route-level rate limit (§7.4). The numbers live next to the route that owns them:
 *
 * | key                     | window | limit |
 * |-------------------------|--------|-------|
 * | `auth:ip:<ip>`          | 60 s   | 10    |
 * | `login:acct:<sha256>`   | 900 s  | 5     |
 * | `search:user:<userId>`  | 60 s   | 60    |
 */
export function rateLimit(options: RateLimitOptions) {
  return async function rateLimitHook(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const result = await rateLimitService.hit(
      req.server.prisma,
      options.key(req),
      options.windowSec,
      options.limit,
    );
    if (!result.allowed) {
      throw new RateLimitError(options.code ?? 'RATE_LIMITED', secondsUntil(result.resetAt));
    }
  };
}

/** `req.ip` normalised for use inside a counter key. */
export function clientIp(req: FastifyRequest): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}
