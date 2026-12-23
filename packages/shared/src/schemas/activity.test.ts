import { describe, expect, it } from 'vitest';
import { COMMENT_MAX } from '../constants/limits';
import { activityListQuerySchema } from './activity';
import { updateCommentSchema } from './comment';

describe('activityListQuerySchema', () => {
  it('defaults omitted or empty limit to 30 and empty cursor to undefined', () => {
    expect(activityListQuerySchema.parse({})).toEqual({ limit: 30 });
    expect(activityListQuerySchema.parse({ limit: '', cursor: '' })).toEqual({
      limit: 30,
      cursor: undefined,
    });
  });

  it('coerces string limits and accepts the maximum of 50', () => {
    expect(activityListQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
      limit: 50,
      cursor: 'abc',
    });
  });

  it('rejects limit 51, 0 and negative values', () => {
    expect(activityListQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(activityListQuerySchema.safeParse({ limit: '-1' }).success).toBe(false);
  });
});

describe('updateCommentSchema', () => {
  it('trims surrounding whitespace while preserving internal line breaks', () => {
    expect(updateCommentSchema.parse({ body: '  hello\nworld  ' })).toEqual({ body: 'hello\nworld' });
  });

  it('rejects empty, whitespace-only and over-limit bodies', () => {
    expect(updateCommentSchema.safeParse({ body: '' }).success).toBe(false);
    expect(updateCommentSchema.safeParse({ body: '   \n  ' }).success).toBe(false);
    expect(updateCommentSchema.safeParse({ body: 'x'.repeat(COMMENT_MAX + 1) }).success).toBe(false);
  });

  it('accepts a body of exactly COMMENT_MAX characters', () => {
    const parsed = updateCommentSchema.parse({ body: 'x'.repeat(COMMENT_MAX) });
    expect(parsed.body).toHaveLength(COMMENT_MAX);
  });
});
