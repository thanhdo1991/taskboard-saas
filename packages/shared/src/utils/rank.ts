import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

/**
 * Base-62 lexicographic rank keys (§3.4).
 *
 * `tasks.rank` is `text COLLATE "C"` and unique per `(project_id, status)` among live rows,
 * so plain string comparison *is* the board order. Both the API write path and the client's
 * optimistic preview call these functions, so the provisional rank and the persisted rank agree.
 */

/** Keys longer than this trigger a column rebalance instead of further growth. */
export const RANK_MAX_LENGTH = 64;

/**
 * A key strictly between `after` (lower bound, exclusive) and `before` (upper bound, exclusive).
 * Returns `null` when the gap cannot be represented (invalid order or key length cap reached) —
 * the caller must then rebalance the column and retry.
 */
export function rankBetween(
  after?: string | null,
  before?: string | null,
): string | null {
  const lower = after ?? null;
  const upper = before ?? null;
  // Inverted or equal bounds mean the neighbours are stale — the caller must rebalance.
  if (lower !== null && upper !== null && lower >= upper) return null;
  try {
    const key = generateKeyBetween(lower, upper);
    if (key.length > RANK_MAX_LENGTH) return null;
    return key;
  } catch {
    return null;
  }
}

/** A key after the last card of a column (`after` = the current last rank, or null for empty). */
export function rankAfter(after?: string | null): string {
  const key = rankBetween(after ?? null, null);
  if (key) return key;
  // Length cap hit: fall back to an uncapped key rather than duplicating the last one.
  return generateKeyBetween(after ?? null, null);
}

/** A key before the first card of a column. */
export function rankBefore(before?: string | null): string {
  const key = rankBetween(null, before ?? null);
  if (key) return key;
  return generateKeyBetween(null, before ?? null);
}

/** `count` evenly spaced keys covering the whole column — used when `rankBetween` returns null. */
export function rebalanceRanks(count: number): string[] {
  if (count <= 0) return [];
  return generateNKeysBetween(null, null, count);
}

/** Comparator for `Array.prototype.sort` — byte order, matching `COLLATE "C"`. */
export function compareRanks(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Computes the rank for a drop between two neighbours, rebalancing when the gap is exhausted.
 * Returns `{ rank, rebalance }`; when `rebalance` is non-null the caller must rewrite the
 * column's ranks to that array (inside the same transaction) and use `rank` from it.
 */
export interface RankPlacement {
  rank: string;
  /** New ranks for the whole column, in order, when a rebalance was required. */
  rebalance: string[] | null;
  /** Index in `rebalance` of the moved card (only meaningful when `rebalance` is set). */
  index: number;
}

export function placeRank(
  after: string | null,
  before: string | null,
  columnSize: number,
  insertIndex: number,
): RankPlacement {
  const direct = rankBetween(after, before);
  if (direct) return { rank: direct, rebalance: null, index: insertIndex };
  const keys = rebalanceRanks(Math.max(columnSize + 1, insertIndex + 1));
  return { rank: keys[Math.min(insertIndex, keys.length - 1)] ?? rankAfter(after), rebalance: keys, index: insertIndex };
}
