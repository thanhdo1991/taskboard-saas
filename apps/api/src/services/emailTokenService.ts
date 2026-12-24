import type { EmailTokenPurpose } from '@ttb/shared';
import { randomToken, sha256Hex } from '../lib/crypto';
import type { Tx } from '../lib/transaction';

/**
 * FR-22 / FR-23 — single-use email tokens (ARCHITECTURE-P2 §5.1, D3).
 *
 * Only `sha256(token)` is persisted; the raw token exists in the response/email and nowhere
 * else. Issuing a token **supersedes** every unused token of the same purpose for that user,
 * so "both links work" is impossible. Consuming is atomic via a conditional `updateMany`.
 */

export interface IssuedEmailToken {
  /** The only place the raw token ever exists — never logged (NFR-07). */
  rawToken: string;
  tokenId: string;
  expiresAt: Date;
}

export type ConsumeResult =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'USED' };

/** Supersedes any unused token of the same purpose, then inserts the new one. Inside a tx. */
export async function issueToken(
  tx: Tx,
  params: { userId: string; purpose: EmailTokenPurpose; ttlMs: number },
): Promise<IssuedEmailToken> {
  const now = new Date();

  await tx.emailToken.updateMany({
    where: { userId: params.userId, purpose: params.purpose, usedAt: null },
    data: { usedAt: now },
  });

  const rawToken = randomToken(32);
  const expiresAt = new Date(now.getTime() + params.ttlMs);

  const row = await tx.emailToken.create({
    data: {
      userId: params.userId,
      purpose: params.purpose,
      tokenHash: sha256Hex(rawToken),
      expiresAt,
    },
    select: { id: true },
  });

  return { rawToken, tokenId: row.id, expiresAt };
}

/**
 * Atomic single-use consume. Inside a tx.
 * The three failure reasons collapse to one error code at the call site — no enumeration.
 */
export async function consumeToken(
  tx: Tx,
  params: { tokenHash: string; purpose: EmailTokenPurpose; now?: Date },
): Promise<ConsumeResult> {
  const now = params.now ?? new Date();

  const row = await tx.emailToken.findUnique({ where: { tokenHash: params.tokenHash } });
  if (!row || row.purpose !== params.purpose) return { ok: false, reason: 'NOT_FOUND' };
  if (row.usedAt !== null) return { ok: false, reason: 'USED' };
  if (row.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: 'EXPIRED' };

  // Conditional update: a concurrent double-submit loses and is reported as USED.
  const updated = await tx.emailToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: now },
  });
  if (updated.count === 0) return { ok: false, reason: 'USED' };

  return { ok: true, userId: row.userId, tokenId: row.id };
}

export const emailTokenService = { issueToken, consumeToken };
