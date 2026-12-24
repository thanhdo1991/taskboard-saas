import { describe, expect, it } from 'vitest';
import { MENTIONS_PER_COMMENT } from '../constants/limits';
import { foldMentionText, resolveMentions, splitMentionSegments } from './mentions';

const linh = { userId: 'u-linh', displayName: 'Linh' };
const linhNguyen = { userId: 'u-linh-nguyen', displayName: 'Linh Nguyen' };
const marco = { userId: 'u-marco', displayName: 'Marco "M" Silva' };
const accented = { userId: 'u-accent', displayName: 'Linh Nguyễn' };
const regexName = { userId: 'u-regex', displayName: 'a.*+?[]()\\b' };

describe('foldMentionText', () => {
  it('lowercases and normalises to NFC', () => {
    expect(foldMentionText('Linh Nguyễn')).toBe('linh nguyễn');
    const decomposed = 'Linh Nguye\u0302\u0303n';
    expect(foldMentionText(decomposed)).toBe(foldMentionText('Linh Nguyễn'));
  });
});

describe('resolveMentions — prefix collisions', () => {
  it('prefers the longest name and never double-matches `@Linh Nguyen`', () => {
    const matches = resolveMentions('@Linh Nguyen hi', [linh, linhNguyen]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ userId: 'u-linh-nguyen', start: 0, end: 12 });
  });

  it('matches the short name when the long one does not fit', () => {
    const matches = resolveMentions('@Linh hi', [linh, linhNguyen]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ userId: 'u-linh', start: 0, end: 5 });
  });

  it('matches the short name when the long one is not followed by a boundary', () => {
    const matches = resolveMentions('@Linh, please look', [linh, linhNguyen]);
    expect(matches.map((match) => match.userId)).toEqual(['u-linh']);
  });
});

describe('resolveMentions — boundaries', () => {
  it('ignores an `@` inside an email address', () => {
    expect(resolveMentions('a@Linh.com', [linh])).toEqual([]);
    expect(resolveMentions('write to foo@Linh', [linh])).toEqual([]);
  });

  it('requires an end boundary (`@Linhx` is not `@Linh`)', () => {
    expect(resolveMentions('@Linhx', [linh])).toEqual([]);
    expect(resolveMentions('@Linh.', [linh])).toHaveLength(1);
  });

  it('accepts a trailing comma or period', () => {
    expect(resolveMentions('hi @Linh, thanks.', [linh])).toHaveLength(1);
  });

  it('handles `@` at the end of the string and `@@Linh`', () => {
    expect(resolveMentions('ping @', [linh])).toEqual([]);
    const matches = resolveMentions('@@Linh', [linh]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ userId: 'u-linh', start: 1, end: 6 });
  });

  it('is case-insensitive', () => {
    expect(resolveMentions('hey @lInH nGUYEN!', [linhNguyen]).map((m) => m.userId)).toEqual([
      'u-linh-nguyen',
    ]);
  });

  it('matches names with spaces, quotes and punctuation literally', () => {
    const matches = resolveMentions('ask @Marco "M" Silva about it', [marco]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ userId: 'u-marco', start: 4, end: 20 });
  });

  it('matches an accented name', () => {
    expect(resolveMentions('@Linh Nguyễn ok', [accented])).toHaveLength(1);
    // The scanner compares by display-name length (ARCHITECTURE-P2 §5.3), so the body is
    // expected in the same normalisation form as the stored display name (NFC, as the DB stores it).
  });

  it('treats regex metacharacters in a display name literally', () => {
    const matches = resolveMentions('see @a.*+?[]()\\b done', [regexName]);
    expect(matches).toHaveLength(1);
    expect(matches[0].userId).toBe('u-regex');
    expect(resolveMentions('see @aXXb done', [regexName])).toEqual([]);
  });
});

describe('resolveMentions — ordering, cap and exclusions', () => {
  it('returns matches ordered by first appearance', () => {
    const matches = resolveMentions('@Linh then @Marco "M" Silva then @Linh Nguyen', [
      linh,
      linhNguyen,
      marco,
    ]);
    expect(matches.map((match) => match.userId)).toEqual(['u-linh', 'u-marco', 'u-linh-nguyen']);
  });

  it('collapses duplicate mentions of the same user', () => {
    const matches = resolveMentions('@Linh @Linh @Linh', [linh]);
    expect(matches).toHaveLength(1);
  });

  it('excludes the acting user', () => {
    const matches = resolveMentions('@Linh @Marco "M" Silva', [linh, marco], {
      excludeUserId: 'u-linh',
    });
    expect(matches.map((match) => match.userId)).toEqual(['u-marco']);
  });

  it('caps the result at MENTIONS_PER_COMMENT and leaves the rest as text', () => {
    const candidates = Array.from({ length: 12 }, (_, index) => ({
      userId: `u-${index}`,
      displayName: `Member ${index}`,
    }));
    const body = candidates.map((candidate) => `@${candidate.displayName}`).join(' ');
    const matches = resolveMentions(body, candidates);
    expect(matches).toHaveLength(MENTIONS_PER_COMMENT);
    expect(matches.map((match) => match.userId)).toEqual(
      candidates.slice(0, MENTIONS_PER_COMMENT).map((candidate) => candidate.userId),
    );
  });

  it('honours an explicit limit and ignores empty display names', () => {
    const matches = resolveMentions('@Linh @Marco "M" Silva', [linh, marco], { limit: 1 });
    expect(matches).toHaveLength(1);
    expect(matches[0].userId).toBe('u-linh');
    expect(resolveMentions('@ @', [{ userId: 'u-empty', displayName: '   ' }])).toEqual([]);
  });

  it('returns nothing for an empty body or an empty candidate list', () => {
    expect(resolveMentions('', [linh])).toEqual([]);
    expect(resolveMentions('@Linh', [])).toEqual([]);
  });
});

describe('splitMentionSegments', () => {
  it('round-trips the input exactly and marks the resolved ranges', () => {
    const body = 'Hey @Linh Nguyen,\nplease review @Marco "M" Silva\nthanks @nobody';
    const segments = splitMentionSegments(body, [linh, linhNguyen, marco]);
    expect(segments.map((segment) => segment.text).join('')).toBe(body);
    expect(segments.filter((segment) => segment.userId)).toEqual([
      { text: '@Linh Nguyen', userId: 'u-linh-nguyen' },
      { text: '@Marco "M" Silva', userId: 'u-marco' },
    ]);
    expect(segments[0]).toEqual({ text: 'Hey ' });
  });

  it('returns the whole text as one plain segment when nothing resolves', () => {
    expect(splitMentionSegments('no mentions here', [linh])).toEqual([
      { text: 'no mentions here' },
    ]);
    expect(splitMentionSegments('', [linh])).toEqual([{ text: '' }]);
  });

  it('keeps unresolved `@text` and newlines verbatim', () => {
    const body = '@ghost\n@Linh\n';
    const segments = splitMentionSegments(body, [linh]);
    expect(segments.map((segment) => segment.text).join('')).toBe(body);
    expect(segments).toEqual([
      { text: '@ghost\n' },
      { text: '@Linh', userId: 'u-linh' },
      { text: '\n' },
    ]);
  });

  it('never matches a mention inside an email address', () => {
    const segments = splitMentionSegments('mail a@Linh.com', [linh]);
    expect(segments).toEqual([{ text: 'mail a@Linh.com' }]);
  });
});
