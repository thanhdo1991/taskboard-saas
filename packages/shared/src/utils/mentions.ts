import { MENTIONS_PER_COMMENT } from '../constants/limits';

/**
 * FR-25 — the one and only mention scanner (ARCHITECTURE-P2 §3.6, §5.3, D10).
 *
 * The API resolves mentions with it (candidates = workspace members) and the web renderer
 * highlights them with it (candidates = `CommentDto.mentions`), so the highlight in the
 * browser can never drift from what was stored.
 *
 * Rules:
 *   - literal `@Display Name`, longest candidate first, case-insensitive (NFC + lowercase);
 *   - `@` must start at a word boundary (`a@b.com` is never a mention) and the name must end
 *     at a word boundary (`@Linhx` is not `@Linh`);
 *   - **no regular expression is ever built from a display name** — plain index/length
 *     comparison, so names containing `.*+?[]()\` are matched literally and there is no ReDoS;
 *   - after a match the cursor advances past it, so `@Linh Nguyen` can never also match `@Linh`.
 */

export interface MentionCandidate {
  userId: string;
  displayName: string;
}

export interface MentionMatch {
  userId: string;
  displayName: string;
  /** Index of the `@` in the body. */
  start: number;
  /** Index just past the last character of the display name. */
  end: number;
}

export interface MentionSegment {
  text: string;
  userId?: string;
}

interface PreparedCandidate {
  userId: string;
  name: string;
  folded: string;
}

/** Word boundary character class for both the start and the end of a mention. */
const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** Normalises for case-insensitive comparison. */
export function foldMentionText(value: string): string {
  return value.normalize('NFC').toLowerCase();
}

function isWordChar(char: string | undefined): boolean {
  return char !== undefined && char.length > 0 && WORD_CHAR.test(char);
}

/** Trims, drops the excluded user and empty names, then sorts longest-first deterministically. */
function prepareCandidates(
  candidates: readonly MentionCandidate[],
  excludeUserId?: string,
): PreparedCandidate[] {
  const prepared: PreparedCandidate[] = [];
  for (const candidate of candidates) {
    if (excludeUserId !== undefined && candidate.userId === excludeUserId) continue;
    const name = candidate.displayName.trim();
    if (name.length === 0) continue;
    prepared.push({ userId: candidate.userId, name, folded: foldMentionText(name) });
  }
  return prepared.sort((a, b) => {
    if (b.name.length !== a.name.length) return b.name.length - a.name.length;
    if (a.folded !== b.folded) return a.folded < b.folded ? -1 : 1;
    if (a.userId === b.userId) return 0;
    return a.userId < b.userId ? -1 : 1;
  });
}

/** The scanner shared by `resolveMentions` and `splitMentionSegments`. */
function scanMentions(
  body: string,
  candidates: PreparedCandidate[],
  limit: number,
): MentionMatch[] {
  const matches: MentionMatch[] = [];
  if (candidates.length === 0 || limit <= 0) return matches;

  const seen = new Set<string>();
  let index = 0;

  while (index < body.length && matches.length < limit) {
    if (body[index] !== '@') {
      index += 1;
      continue;
    }
    // Start boundary: the character before `@` must not be a word character.
    if (index > 0 && isWordChar(body[index - 1])) {
      index += 1;
      continue;
    }

    let matched = false;
    for (const candidate of candidates) {
      const end = index + 1 + candidate.name.length;
      if (end > body.length) continue;
      if (foldMentionText(body.slice(index + 1, end)) !== candidate.folded) continue;
      // End boundary: the character after the name must not be a word character.
      if (end < body.length && isWordChar(body[end])) continue;

      if (!seen.has(candidate.userId)) {
        seen.add(candidate.userId);
        matches.push({ userId: candidate.userId, displayName: candidate.name, start: index, end });
      }
      index = end;
      matched = true;
      break;
    }
    if (!matched) index += 1;
  }

  return matches;
}

/**
 * Server-side resolution. Ordered by first appearance; at most `limit` results (default
 * `MENTIONS_PER_COMMENT`). Duplicate mentions of the same user collapse into one match.
 */
export function resolveMentions(
  body: string,
  candidates: readonly MentionCandidate[],
  options: { limit?: number; excludeUserId?: string } = {},
): MentionMatch[] {
  const limit = options.limit ?? MENTIONS_PER_COMMENT;
  return scanMentions(body, prepareCandidates(candidates, options.excludeUserId), limit);
}

/**
 * Client-side highlighting: splits `text` into plain / mention segments. The segments always
 * cover the whole input, so joining their `text` reproduces `text` exactly.
 */
export function splitMentionSegments(
  text: string,
  mentions: readonly { userId: string; displayName: string }[],
): MentionSegment[] {
  const matches = scanMentions(text, prepareCandidates(mentions), Number.MAX_SAFE_INTEGER);
  if (matches.length === 0) return [{ text }];

  const segments: MentionSegment[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start > cursor) segments.push({ text: text.slice(cursor, match.start) });
    segments.push({ text: text.slice(match.start, match.end), userId: match.userId });
    cursor = match.end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments;
}
