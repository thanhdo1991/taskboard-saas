import { describe, expect, it } from 'vitest';
import { notificationListQuerySchema } from './notification';

describe('notificationListQuerySchema', () => {
  it('defaults an omitted limit to 20 and coerces string limits', () => {
    expect(notificationListQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(notificationListQuerySchema.parse({ limit: '25' })).toEqual({ limit: 25 });
  });

  it('coerces an empty cursor and an empty limit to the defaults', () => {
    expect(notificationListQuerySchema.parse({ cursor: '', limit: '' })).toEqual({
      cursor: undefined,
      limit: 20,
    });
  });

  it('accepts the maximum of 50 and rejects 51, 0 and negative values', () => {
    expect(notificationListQuerySchema.parse({ limit: '50', cursor: 'abc' })).toEqual({
      limit: 50,
      cursor: 'abc',
    });
    expect(notificationListQuerySchema.safeParse({ limit: '51' }).success).toBe(false);
    expect(notificationListQuerySchema.safeParse({ limit: 51 }).success).toBe(false);
    expect(notificationListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(notificationListQuerySchema.safeParse({ limit: '-1' }).success).toBe(false);
  });

  it('rejects a cursor longer than 256 characters', () => {
    expect(notificationListQuerySchema.safeParse({ cursor: 'x'.repeat(257) }).success).toBe(false);
  });
});
