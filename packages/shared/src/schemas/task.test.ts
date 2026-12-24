import { describe, expect, it } from 'vitest';
import { BOARD_PAGE_MAX, LABELS_PER_TASK, TITLE_MAX } from '../constants/limits';
import { wipLimitsSchema } from './project';
import {
  boardFiltersSchema,
  createTaskSchema,
  listColumnQuerySchema,
  moveTaskSchema,
  titleSchema,
  updateTaskSchema,
} from './task';

const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('createTaskSchema', () => {
  it('trims the title and defaults nothing else', () => {
    const parsed = createTaskSchema.parse({ title: '   Fix login redirect   ' });
    expect(parsed.title).toBe('Fix login redirect');
    expect(parsed.status).toBeUndefined();
    expect(parsed.priority).toBeUndefined();
  });

  it('rejects an empty or whitespace-only title', () => {
    expect(createTaskSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: '' }).success).toBe(false);
  });

  it('rejects a title longer than TITLE_MAX', () => {
    expect(createTaskSchema.safeParse({ title: 'x'.repeat(TITLE_MAX + 1) }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: 'x'.repeat(TITLE_MAX) }).success).toBe(true);
  });

  it('rejects an unknown status or priority', () => {
    expect(createTaskSchema.safeParse({ title: 'x', status: 'ARCHIVED' }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: 'x', priority: 'CRITICAL' }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: 'x', status: 'IN_REVIEW' }).success).toBe(true);
    expect(createTaskSchema.safeParse({ title: 'x', priority: 'URGENT' }).success).toBe(true);
  });

  it('passes more than 5 labels through to the service so the API returns 409 LABEL_LIMIT_REACHED', () => {
    const five = Array.from({ length: LABELS_PER_TASK }, (_, i) => uuid(i + 1));
    expect(createTaskSchema.safeParse({ title: 'x', labelIds: five }).success).toBe(true);
    const six = [...five, uuid(6)];
    const result = createTaskSchema.safeParse({ title: 'x', labelIds: six });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.labelIds).toHaveLength(6);
  });

  it('deduplicates repeated label ids', () => {
    const parsed = createTaskSchema.parse({ title: 'x', labelIds: [uuid(1), uuid(1), uuid(2)] });
    expect(parsed.labelIds).toEqual([uuid(1), uuid(2)]);
  });

  it('accepts a null assignee and null due date (clearing a field)', () => {
    const parsed = createTaskSchema.parse({ title: 'x', assigneeId: null, dueDate: null });
    expect(parsed.assigneeId).toBeNull();
    expect(parsed.dueDate).toBeNull();
  });

  it('rejects a malformed due date', () => {
    expect(createTaskSchema.safeParse({ title: 'x', dueDate: '15/01/2025' }).success).toBe(false);
    expect(createTaskSchema.safeParse({ title: 'x', dueDate: '2025-01-15' }).success).toBe(true);
  });
});

describe('updateTaskSchema', () => {
  it('requires at least one field', () => {
    expect(updateTaskSchema.safeParse({}).success).toBe(false);
    expect(updateTaskSchema.safeParse({ title: 'New' }).success).toBe(true);
  });

  it('shares the title rule with create', () => {
    expect(updateTaskSchema.safeParse({ title: '  ' }).success).toBe(false);
    expect(titleSchema.parse('  hi  ')).toBe('hi');
  });
});

describe('moveTaskSchema', () => {
  it('never accepts a rank', () => {
    const parsed = moveTaskSchema.parse({ status: 'DONE', beforeTaskId: null });
    expect(parsed).toEqual({ status: 'DONE', beforeTaskId: null });
    expect(moveTaskSchema.safeParse({ status: 'DONE', rank: 'a5' }).success).toBe(true);
    expect((moveTaskSchema.parse({ status: 'DONE', rank: 'a5' }) as Record<string, unknown>).rank).toBeUndefined();
  });

  it('requires a valid status', () => {
    expect(moveTaskSchema.safeParse({ status: 'TODO' }).success).toBe(true);
    expect(moveTaskSchema.safeParse({ status: 'nope' }).success).toBe(false);
  });
});

describe('boardFiltersSchema', () => {
  it('coerces an empty query string to undefined', () => {
    const parsed = boardFiltersSchema.parse({
      assigneeId: '',
      priority: '',
      labelIds: '',
      due: '',
    });
    expect(parsed).toEqual({
      assigneeId: undefined,
      priority: undefined,
      labelIds: undefined,
      due: undefined,
    });
  });

  it('comma-splits labelIds and keeps the enum coercion for priority and due', () => {
    const parsed = boardFiltersSchema.parse({
      assigneeId: uuid(1),
      priority: 'HIGH',
      labelIds: `${uuid(2)},${uuid(3)}`,
      due: 'overdue',
    });
    expect(parsed.labelIds).toEqual([uuid(2), uuid(3)]);
    expect(parsed.priority).toBe('HIGH');
    expect(parsed.due).toBe('overdue');
  });

  it('rejects an unknown priority or due value', () => {
    expect(boardFiltersSchema.safeParse({ priority: 'CRITICAL' }).success).toBe(false);
    expect(boardFiltersSchema.safeParse({ due: 'someday' }).success).toBe(false);
    expect(boardFiltersSchema.safeParse({ due: 'week' }).success).toBe(true);
    expect(boardFiltersSchema.safeParse({ due: 'none' }).success).toBe(true);
  });
});

describe('listColumnQuerySchema', () => {
  it('coerces the limit and defaults nothing', () => {
    const parsed = listColumnQuerySchema.parse({ status: 'TODO', limit: '25' });
    expect(parsed.limit).toBe(25);
    expect(parsed.status).toBe('TODO');
  });

  it('rejects a limit above the page cap', () => {
    expect(
      listColumnQuerySchema.safeParse({ status: 'TODO', limit: String(BOARD_PAGE_MAX + 1) }).success,
    ).toBe(false);
  });

  it('accepts an absent status so the same endpoint serves the cross-column list', () => {
    const parsed = listColumnQuerySchema.parse({});
    expect(parsed.status).toBeUndefined();
    expect(parsed.sort).toBeUndefined();
    expect(parsed.dir).toBeUndefined();
  });

  it('accepts the sort and dir whitelists and rejects anything else', () => {
    for (const sort of ['board', 'due', 'priority', 'title', 'key']) {
      expect(listColumnQuerySchema.safeParse({ sort }).success).toBe(true);
    }
    expect(listColumnQuerySchema.safeParse({ sort: 'bogus' }).success).toBe(false);
    expect(listColumnQuerySchema.parse({ sort: 'due', dir: 'desc' })).toMatchObject({
      sort: 'due',
      dir: 'desc',
    });
    expect(listColumnQuerySchema.safeParse({ dir: 'ascending' }).success).toBe(false);
    expect(listColumnQuerySchema.parse({ sort: '', dir: '' })).toMatchObject({
      sort: undefined,
      dir: undefined,
    });
  });

  it('accepts a 512-character keyset cursor and rejects 513', () => {
    expect(listColumnQuerySchema.safeParse({ cursor: 'x'.repeat(512) }).success).toBe(true);
    expect(listColumnQuerySchema.safeParse({ cursor: 'x'.repeat(513) }).success).toBe(false);
  });
});

describe('wipLimitsSchema', () => {
  it('accepts a subset of statuses with numbers or null', () => {
    expect(wipLimitsSchema.parse({ IN_PROGRESS: 5 })).toEqual({ IN_PROGRESS: 5 });
    expect(wipLimitsSchema.parse({ TODO: null, DONE: 999 })).toEqual({ TODO: null, DONE: 999 });
    expect(wipLimitsSchema.parse({ IN_REVIEW: 1 })).toEqual({ IN_REVIEW: 1 });
  });

  it('rejects 0, -1, 1.5, 1000 and non-numbers with a readable message', () => {
    const expected: Array<[unknown, string]> = [
      [0, 'Enter a number between 1 and 999'],
      [-1, 'Enter a number between 1 and 999'],
      [1000, 'Enter a number between 1 and 999'],
      [1.5, 'Enter a whole number'],
      ['5', 'Enter a whole number'],
    ];
    for (const [value, message] of expected) {
      const result = wipLimitsSchema.safeParse({ TODO: value });
      expect(result.success, `value ${String(value)}`).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message, `value ${String(value)}`).toBe(message);
      }
    }
  });

  it('rejects an empty body', () => {
    const result = wipLimitsSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe('Nothing to update');
  });
});
