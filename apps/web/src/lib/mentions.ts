import type { MemberDto } from '@ttb/shared';

/**
 * FR-25 — pure helpers behind the mention autocomplete (ARCHITECTURE-P2 §6.8).
 *
 * A mention query starts at a literal `@` that sits on a word boundary (so `a@b.com` never
 * opens the picker) and runs up to the caret. The query stops at the first whitespace: the
 * picker inserts the full `@Display Name ` (spaces included), so hand-typing a space simply
 * closes the list — which also keeps the picker from reopening on the space the pick inserts.
 */

export interface MentionQuery {
  /** Index of the `@` in the text. */
  start: number;
  /** Caret position (exclusive end of the query). */
  end: number;
  /** The text typed after `@` and before the caret. */
  query: string;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const WHITESPACE = /\s/u;

export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  if (caret <= 0) return null;
  const before = text.slice(0, Math.min(caret, text.length));
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && WORD_CHAR.test(before[at - 1] ?? '')) return null;
  const query = before.slice(at + 1);
  if (WHITESPACE.test(query)) return null;
  return { start: at, end: caret, query };
}

/** Workspace members whose display name contains `query` (case-insensitive), excluding self. */
export function filterMentionMembers(
  members: readonly MemberDto[],
  query: string,
  excludeUserId?: string,
): MemberDto[] {
  const needle = query.toLowerCase();
  return members
    .filter((member) => member.userId !== excludeUserId)
    .filter((member) => member.displayName.toLowerCase().includes(needle))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'en', { sensitivity: 'base' }));
}

/** Replaces the active `@query` fragment with `@Display Name ` and returns the next caret. */
export function applyMention(
  text: string,
  query: MentionQuery,
  displayName: string,
): { text: string; caret: number } {
  const inserted = `@${displayName} `;
  return {
    text: `${text.slice(0, query.start)}${inserted}${text.slice(query.end)}`,
    caret: query.start + inserted.length,
  };
}
