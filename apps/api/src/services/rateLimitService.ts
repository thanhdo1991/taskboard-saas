import type { PrismaClient } from '@prisma/client';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAt: Date;
}

/** `floor(epoch / window) * window` — the fixed-window bucket start (§3.2). */
export function windowStartFor(windowSec: number, now: Date = new Date()): Date {
  const seconds = Math.floor(now.getTime() / 1000);
  return new Date(Math.floor(seconds / windowSec) * windowSec * 1000);
}

export function secondsUntil(resetAt: Date, now: Date = new Date()): number {
  return Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
}

/**
 * Postgres-backed fixed-window counters (§7.4). One atomic upsert per hit — no in-memory
 * state, so every API instance sees the same counters (NFR-09).
 */
export const rateLimitService = {
  /** Increments the counter and reports whether the request is still within the limit. */
  async hit(
    prisma: PrismaClient,
    key: string,
    windowSec: number,
    limit: number,
  ): Promise<RateLimitResult> {
    const start = windowStartFor(windowSec);
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO rate_limit_counters (key, window_start, count)
      VALUES (${key}, ${start}, 1)
      ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_counters.count + 1
      RETURNING count
    `;
    const count = Number(rows[0]?.count ?? 1);
    return {
      allowed: count <= limit,
      count,
      remaining: Math.max(0, limit - count),
      resetAt: new Date(start.getTime() + windowSec * 1000),
    };
  },

  /** Reads the counter without consuming quota — used for the account lockout check. */
  async peek(
    prisma: PrismaClient,
    key: string,
    windowSec: number,
    limit: number,
  ): Promise<RateLimitResult> {
    const start = windowStartFor(windowSec);
    const row = await prisma.rateLimitCounter.findUnique({
      where: { key_windowStart: { key, windowStart: start } },
    });
    const count = row?.count ?? 0;
    return {
      allowed: count < limit,
      count,
      remaining: Math.max(0, limit - count),
      resetAt: new Date(start.getTime() + windowSec * 1000),
    };
  },

  /** Clears a counter (used after a successful sign-in so the lockout resets). */
  async reset(prisma: PrismaClient, key: string): Promise<void> {
    await prisma.rateLimitCounter.deleteMany({ where: { key } });
  },

  /** Prunes closed windows — called by the retention job. */
  async pruneWindows(prisma: PrismaClient, olderThan: Date): Promise<number> {
    const result = await prisma.rateLimitCounter.deleteMany({
      where: { windowStart: { lt: olderThan } },
    });
    return result.count;
  },
};
