import type { Prisma, PrismaClient } from '@prisma/client';

export type Tx = Prisma.TransactionClient;

export interface TransactionOptions {
  /** Prisma error codes that trigger a single retry (default: `P2002` unique violation). */
  retryOn?: string[];
  /** Total attempts including the first one. The plan allows exactly one retry. */
  maxAttempts?: number;
}

/**
 * `prisma.$transaction` with a single retry on a unique violation.
 *
 * The retry exists for the two intentional races in this codebase: task-key allocation
 * (`tasks_project_key_uq`) and rank placement (`tasks_rank_uq`). Both re-read their
 * neighbours at the start of the transaction, so a retry converges instead of failing (§3.4, §3.5).
 */
export async function withTransaction<T>(
  prisma: PrismaClient,
  fn: (tx: Tx) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const retryOn = options.retryOn ?? ['P2002'];
  const maxAttempts = Math.max(1, options.maxAttempts ?? 2);

  let attempt = 0;
  for (;;) {
    attempt += 1;
    try {
      return await prisma.$transaction(fn, { maxWait: 10_000, timeout: 20_000 });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (attempt < maxAttempts && typeof code === 'string' && retryOn.includes(code)) continue;
      throw error;
    }
  }
}

/** `true` when the error is a Prisma unique-constraint violation (optionally on `target`). */
export function isUniqueViolation(error: unknown, target?: string): boolean {
  const candidate = error as { code?: string; meta?: { target?: unknown } };
  if (candidate?.code !== 'P2002') return false;
  if (!target) return true;
  const meta = candidate.meta?.target;
  const targets = Array.isArray(meta) ? meta.map(String) : [String(meta ?? '')];
  return targets.some((entry) => entry.includes(target));
}
