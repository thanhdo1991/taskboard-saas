import { describe, expect, it } from 'vitest';
import {
  RANK_MAX_LENGTH,
  compareRanks,
  placeRank,
  rankAfter,
  rankBefore,
  rankBetween,
  rebalanceRanks,
} from './rank';

describe('rank keys', () => {
  it('produces a key strictly between two neighbours', () => {
    const a = rankAfter(null);
    const b = rankAfter(a);
    const middle = rankBetween(a, b);
    expect(middle).not.toBeNull();
    expect(a < (middle as string)).toBe(true);
    expect((middle as string) < b).toBe(true);
  });

  it('rankAfter appends a key greater than the previous last key', () => {
    let last = rankAfter(null);
    for (let i = 0; i < 100; i += 1) {
      const next = rankAfter(last);
      expect(last < next).toBe(true);
      last = next;
    }
  });

  it('rankBefore prepends a key smaller than the previous first key', () => {
    let first = rankBefore(null);
    for (let i = 0; i < 100; i += 1) {
      const next = rankBefore(first);
      expect(next < first).toBe(true);
      first = next;
    }
  });

  it('1 000 sequential appends stay strictly ordered', () => {
    const keys: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < 1000; i += 1) {
      last = rankAfter(last);
      keys.push(last);
    }
    for (let i = 1; i < keys.length; i += 1) {
      expect(keys[i - 1]! < keys[i]!).toBe(true);
    }
    const sorted = [...keys].sort(compareRanks);
    expect(sorted).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('midpoint insertion stays ordered and never produces a duplicate key', () => {
    const low = rankAfter(null);
    const high = rankAfter(low);
    const left = low;
    let right = high;
    for (let i = 0; i < 200; i += 1) {
      const middle = rankBetween(left, right);
      if (middle === null) break; // length cap reached — the caller rebalances (§3.4)
      expect(left < middle).toBe(true);
      expect(middle < right).toBe(true);
      expect(middle.length).toBeLessThanOrEqual(RANK_MAX_LENGTH);
      // Always bisect the same gap so the key length grows as fast as it can.
      right = middle;
    }
  });

  it('hits the length cap after repeated bisection of one gap and reports "rebalance"', () => {
    const low = rankAfter(null);
    let right = rankAfter(low);
    const left = low;
    let hitCap = false;
    for (let i = 0; i < 5000; i += 1) {
      const middle = rankBetween(left, right);
      if (middle === null) {
        hitCap = true;
        break;
      }
      right = middle;
    }
    expect(hitCap).toBe(true);

    // `placeRank` is the caller's escape hatch: it hands back a rebalanced column.
    const placement = placeRank(left, left, 4, 2);
    expect(placement.rebalance).not.toBeNull();
    expect(placement.rebalance).toHaveLength(5);
    expect(placement.rank).toBe(placement.rebalance![2]);
  });

  it('10 000 successive appends stay strictly ordered and the keys stay short', () => {
    const keys: string[] = [];
    let last: string | null = null;
    for (let i = 0; i < 10_000; i += 1) {
      last = rankAfter(last);
      keys.push(last);
    }
    for (let i = 1; i < keys.length; i += 1) {
      expect(keys[i - 1]! < keys[i]!).toBe(true);
    }
    expect(new Set(keys).size).toBe(10_000);
    // Appending at the end is O(1) and the keys stay tiny — that is the whole point of §3.4.
    expect(keys[keys.length - 1]!.length).toBeLessThanOrEqual(8);
  });

  it('returns null when the bounds are equal or inverted', () => {
    const key = rankAfter(null);
    expect(rankBetween(key, key)).toBeNull();
    const later = rankAfter(key);
    expect(rankBetween(later, key)).toBeNull();
  });

  it('returns the first key when both bounds are null', () => {
    const first = rankBetween(null, null);
    expect(first).not.toBeNull();
    expect(typeof first).toBe('string');
  });

  it('rebalanceRanks yields strictly increasing keys of the requested length', () => {
    const keys = rebalanceRanks(120);
    expect(keys).toHaveLength(120);
    expect(new Set(keys).size).toBe(120);
    for (let i = 1; i < keys.length; i += 1) {
      expect(keys[i - 1]! < keys[i]!).toBe(true);
    }
    expect(rebalanceRanks(0)).toEqual([]);
  });

  it('rebalanced keys can be inserted into again', () => {
    const keys = rebalanceRanks(10);
    const middle = rankBetween(keys[4], keys[5]);
    expect(middle).not.toBeNull();
    expect(keys[4]! < (middle as string)).toBe(true);
    expect((middle as string) < keys[5]!).toBe(true);
  });

  it('placeRank returns a direct key when the gap is open', () => {
    const keys = rebalanceRanks(3);
    const placement = placeRank(keys[0]!, keys[1]!, 3, 1);
    expect(placement.rebalance).toBeNull();
    expect(placement.rank > keys[0]!).toBe(true);
    expect(placement.rank < keys[1]!).toBe(true);
    expect(placement.index).toBe(1);
  });

  it('placeRank falls back to a rebalance when the gap is exhausted', () => {
    const keys = rebalanceRanks(5);
    const placement = placeRank(keys[1]!, keys[1]!, 5, 2);
    expect(placement.rebalance).not.toBeNull();
    expect(placement.rebalance).toHaveLength(6);
    expect(placement.rank).toBe(placement.rebalance![2]);
  });

  it('compareRanks matches byte order used by COLLATE "C"', () => {
    expect(compareRanks('a0', 'a1')).toBe(-1);
    expect(compareRanks('a1', 'a0')).toBe(1);
    expect(compareRanks('a0', 'a0')).toBe(0);
    expect(compareRanks('Z', 'a')).toBe(-1);
  });
});
