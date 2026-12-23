import { act } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type {
  BoardColumnDto,
  BoardDto,
  BoardFilters,
  TaskDto,
  TaskStatus,
} from '@ttb/shared';
import { BOARD_POLL_INTERVAL_MS } from '@ttb/shared';
import { ApiError } from '@/api/client';
import { BOARD_MUTATION_KEY, createQueryClient } from '@/api/queryClient';
import * as tasksApi from '@/api/tasks.api';
import {
  boardQueryKey,
  mergePolledBoard,
  sameTask,
  shouldSkipBoardPoll,
  useBoard,
  type UseBoardResult,
} from '@/hooks/useBoard';
import { boardFixture, PROJECT_ID, secondTaskFixture, taskFixture } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

const FILTERS: BoardFilters = {};

function makeTask(id: string, overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    ...taskFixture,
    id,
    key: `GEN-${id}`,
    title: `Task ${id}`,
    status: 'TODO',
    rank: `rank-${id}`,
    assignees: [
      { id: '22222222-2222-4222-8222-222222222222', displayName: 'Linh Tran', avatarColor: 'teal' },
    ],
    labels: [{ id: '88888888-8888-4888-8888-888888888888', name: 'bug', color: 'red' }],
    ...overrides,
  };
}

function makeBoard(
  overrides: Array<Partial<BoardColumnDto> & { status: TaskStatus }>,
): BoardDto {
  return {
    ...boardFixture,
    columns: boardFixture.columns.map((base) => {
      const override = overrides.find((candidate) => candidate.status === base.status);
      if (!override) return { ...base, tasks: [], count: 0, nextCursor: null };
      const tasks = override.tasks ?? [];
      return {
        ...base,
        ...override,
        tasks,
        count: override.count ?? tasks.length,
        nextCursor: override.nextCursor === undefined ? null : override.nextCursor,
      };
    }),
  };
}

function spreadClone(task: TaskDto): TaskDto {
  return {
    ...task,
    assignees: task.assignees.map((item) => ({ ...item })),
    labels: task.labels.map((item) => ({ ...item })),
    createdBy: task.createdBy ? { ...task.createdBy } : null,
    updatedBy: task.updatedBy ? { ...task.updatedBy } : null,
  };
}

function idsIn(board: BoardDto, status: TaskStatus): string[] {
  return board.columns.find((column) => column.status === status)?.tasks.map((task) => task.id) ?? [];
}

/**
 * FR-32 (AC1/AC3/AC4) — pure merge semantics. Page 1 from the server is authoritative;
 * locally loaded "Load more" extras survive only when the server still has later pages and
 * the card is beyond the page-1 rank horizon. Object identity is preserved on no-op polls.
 */
describe('mergePolledBoard', () => {
  it('merges fresh page 1 with loaded-more extras in ASCII rank order with no duplicates', () => {
    // 'Z' (90) sorts before 'a' (97) in Postgres COLLATE "C" / JS '<'.
    const fresh = makeBoard([
      {
        status: 'TODO',
        count: 5,
        nextCursor: 'cursor-2',
        tasks: [makeTask('t1', { rank: 'Z' }), makeTask('t2', { rank: 'a' })],
      },
    ]);
    const current = makeBoard([
      {
        status: 'TODO',
        count: 5,
        nextCursor: 'cursor-3',
        tasks: [
          makeTask('t1', { rank: 'Z' }),
          makeTask('t2', { rank: 'a' }),
          makeTask('t3', { rank: 'b' }),
          makeTask('t4', { rank: 'c' }),
        ],
      },
    ]);

    const merged = mergePolledBoard(current, fresh);
    const todo = merged.columns.find((column) => column.status === 'TODO');
    const ids = idsIn(merged, 'TODO');
    expect(ids).toEqual(['t1', 't2', 't3', 't4']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(todo?.tasks.map((task) => task.rank)).toEqual(['Z', 'a', 'b', 'c']);
    expect(todo?.count).toBe(5); // server total, not tasks.length
    expect(todo?.nextCursor).toBe('cursor-3'); // furthest loaded page cursor preserved
  });

  it('places a card moved from cached extras into another column only in its new column', () => {
    const moved = makeTask('moved', { rank: 'Y', status: 'IN_PROGRESS' });
    const current = makeBoard([
      {
        status: 'TODO',
        count: 3,
        nextCursor: 'cursor-2',
        tasks: [
          makeTask('t1', { rank: 'Z' }),
          makeTask('moved', { rank: 'b' }),
          makeTask('t3', { rank: 'c' }),
        ],
      },
      { status: 'IN_PROGRESS', count: 1, nextCursor: null, tasks: [] },
    ]);
    const fresh = makeBoard([
      {
        status: 'TODO',
        count: 2,
        nextCursor: 'cursor-2',
        tasks: [makeTask('t1', { rank: 'Z' })],
      },
      { status: 'IN_PROGRESS', count: 1, nextCursor: null, tasks: [moved] },
    ]);

    const merged = mergePolledBoard(current, fresh);
    expect(idsIn(merged, 'TODO')).toEqual(['t1', 't3']);
    expect(idsIn(merged, 'IN_PROGRESS')).toEqual(['moved']);
    const allIds = merged.columns.flatMap((column) => column.tasks.map((task) => task.id));
    expect(allIds.filter((id) => id === 'moved')).toHaveLength(1);
  });

  it('drops all stale extras when nextCursor is null and takes count from the server', () => {
    const current = makeBoard([
      {
        status: 'TODO',
        count: 4,
        nextCursor: 'cursor-3',
        tasks: [
          makeTask('t1', { rank: 'Z' }),
          makeTask('t2', { rank: 'a' }),
          makeTask('stale', { rank: 'b' }),
          makeTask('t4', { rank: 'c' }),
        ],
      },
    ]);
    const fresh = makeBoard([
      {
        status: 'TODO',
        count: 2,
        nextCursor: null,
        tasks: [makeTask('t1', { rank: 'Z' }), makeTask('t2', { rank: 'a' })],
      },
    ]);

    const merged = mergePolledBoard(current, fresh);
    const todo = merged.columns.find((column) => column.status === 'TODO');
    expect(idsIn(merged, 'TODO')).toEqual(['t1', 't2']);
    expect(todo?.count).toBe(2);
    expect(todo?.nextCursor).toBeNull();
  });

  it('returns current by identity on an unchanged poll and preserves unchanged column/task refs', () => {
    const current = makeBoard([
      {
        status: 'TODO',
        count: 2,
        nextCursor: null,
        tasks: [makeTask('t1', { rank: 'Z' }), makeTask('t2', { rank: 'a' })],
      },
      {
        status: 'IN_PROGRESS',
        count: 1,
        nextCursor: null,
        tasks: [makeTask('p1', { rank: 'M', status: 'IN_PROGRESS' })],
      },
    ]);
    const unchangedFresh: BoardDto = {
      ...current,
      columns: current.columns.map((column) => ({
        ...column,
        tasks: column.tasks.map(spreadClone),
      })),
    };
    expect(mergePolledBoard(current, unchangedFresh)).toBe(current);

    const changedFresh: BoardDto = {
      ...current,
      columns: current.columns.map((column) =>
        column.status === 'IN_PROGRESS'
          ? {
              ...column,
              count: 2,
              tasks: [
                ...column.tasks.map(spreadClone),
                makeTask('p2', { rank: 'N', status: 'IN_PROGRESS' }),
              ],
            }
          : { ...column, tasks: column.tasks.map(spreadClone) },
      ),
    };
    const merged = mergePolledBoard(current, changedFresh);
    expect(merged).not.toBe(current);
    expect(merged.columns[0]).toBe(current.columns[0]);
    expect(merged.columns[1]?.tasks[0]).toBe(current.columns[1]?.tasks[0]);
  });

  it('sameTask ignores nested object spread differences and detects real value changes', () => {
    const a = makeTask('t1');
    expect(sameTask(a, spreadClone(a))).toBe(true);
    expect(sameTask(a, { ...a, title: 'Renamed' })).toBe(false);
    expect(sameTask(a, { ...a, commentCount: a.commentCount + 1 })).toBe(false);
    expect(sameTask(a, { ...a, rank: 'Z' })).toBe(false);
    expect(
      sameTask(a, {
        ...a,
        assignees: [{ ...a.assignees[0]!, displayName: 'Someone Else' }],
      }),
    ).toBe(false);
    expect(
      sameTask(a, {
        ...a,
        labels: [{ ...a.labels[0]!, name: 'feature' }],
      }),
    ).toBe(false);
  });

  it('shouldSkipBoardPoll reacts to drag ref and pending BOARD_MUTATION_KEY mutations', () => {
    const qc = createQueryClient();
    expect(shouldSkipBoardPoll(qc)).toBe(false);

    const dragActiveRef: MutableRefObject<string | null> = { current: taskFixture.id };
    expect(shouldSkipBoardPoll(qc, dragActiveRef)).toBe(true);
    dragActiveRef.current = null;
    expect(shouldSkipBoardPoll(qc, dragActiveRef)).toBe(false);

    const mutation = qc.getMutationCache().build(qc, {
      mutationKey: BOARD_MUTATION_KEY,
      mutationFn: () => new Promise<void>(() => undefined),
    });
    void mutation.execute(undefined);
    expect(shouldSkipBoardPoll(qc)).toBe(true);
  });
});

/**
 * FR-32 (AC2/AC5/AC7) — timer-driven polling behaviour. `getBoard` is spied on so 60 s of
 * polling is deterministic under fake timers with zero real waits and no MSW timer coupling.
 */
describe('board polling', () => {
  let hidden = false;
  let getBoardSpy: MockInstance<typeof tasksApi.getBoard>;
  let releasePendingMutation: (() => void) | null = null;
  let latest: UseBoardResult | null = null;

  function Probe({ dragActiveRef }: { dragActiveRef?: MutableRefObject<string | null> }): null {
    latest = useBoard(PROJECT_ID, FILTERS, { dragActiveRef });
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    getBoardSpy = vi.spyOn(tasksApi, 'getBoard').mockResolvedValue(boardFixture);
    latest = null;
    releasePendingMutation = null;
  });

  afterEach(() => {
    releasePendingMutation?.();
    releasePendingMutation = null;
    delete (document as unknown as Record<string, unknown>).hidden;
    vi.useRealTimers();
  });

  async function advance(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  async function renderProbe(
    options: {
      dragActiveRef?: MutableRefObject<string | null>;
      queryClient?: ReturnType<typeof createQueryClient>;
    } = {},
  ): Promise<ReturnType<typeof renderWithProviders>> {
    const rendered = renderWithProviders(<Probe dragActiveRef={options.dragActiveRef} />, {
      queryClient: options.queryClient,
    });
    await advance(0); // flush the initial query's microtask
    return rendered;
  }

  it('ticks every 15 s while visible, sends 0 requests while hidden, and refetches once on visibilitychange', async () => {
    await renderProbe();
    expect(getBoardSpy).toHaveBeenCalledTimes(1);

    await advance(BOARD_POLL_INTERVAL_MS * 4);
    expect(getBoardSpy).toHaveBeenCalledTimes(5); // initial + 4 ticks

    hidden = true;
    await advance(BOARD_POLL_INTERVAL_MS * 4);
    expect(getBoardSpy).toHaveBeenCalledTimes(5); // AC2: 0 poll requests while hidden

    hidden = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(getBoardSpy).toHaveBeenCalledTimes(6); // immediate single refetch
  });

  it('skips during a drag and preserves cached loaded-more extras through the merge', async () => {
    const extra = makeTask('extra', { rank: 'z', status: 'TODO' });
    const boardWithExtras: BoardDto = {
      ...boardFixture,
      columns: boardFixture.columns.map((column) =>
        column.status === 'TODO'
          ? {
              ...column,
              count: 2,
              nextCursor: 'cursor-2',
              tasks: [...column.tasks, extra],
            }
          : column,
      ),
    };
    // Page 1 still has a page 2, so the local extra must survive the merge.
    const freshWithPage2: BoardDto = {
      ...boardFixture,
      columns: boardFixture.columns.map((column) =>
        column.status === 'TODO'
          ? { ...column, count: 2, nextCursor: 'cursor-2', tasks: [secondTaskFixture] }
          : column,
      ),
    };
    const queryClient = createQueryClient();
    queryClient.setQueryData(boardQueryKey(PROJECT_ID, FILTERS), boardWithExtras);
    getBoardSpy.mockResolvedValue(freshWithPage2);

    const dragActiveRef: MutableRefObject<string | null> = { current: taskFixture.id };
    await renderProbe({ dragActiveRef, queryClient });

    expect(getBoardSpy).toHaveBeenCalledTimes(0);
    expect(latest?.board).toBe(boardWithExtras);
    expect(idsIn(latest!.board!, 'TODO')).toContain('extra');

    await advance(BOARD_POLL_INTERVAL_MS * 4);
    expect(getBoardSpy).toHaveBeenCalledTimes(0);

    dragActiveRef.current = null;
    await advance(BOARD_POLL_INTERVAL_MS);
    expect(getBoardSpy).toHaveBeenCalledTimes(1);
    expect(idsIn(latest!.board!, 'TODO')).toContain('extra');
  });

  it('skips while a BOARD_MUTATION_KEY mutation is pending and resumes once it resolves', async () => {
    const { queryClient } = await renderProbe();
    expect(getBoardSpy).toHaveBeenCalledTimes(1);

    const pending = { resolve: null as (() => void) | null };
    const mutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: BOARD_MUTATION_KEY,
      mutationFn: () =>
        new Promise<void>((resolve) => {
          pending.resolve = resolve;
        }),
    });
    releasePendingMutation = () => pending.resolve?.();
    void mutation.execute(undefined);
    await advance(0);
    expect(queryClient.isMutating({ mutationKey: BOARD_MUTATION_KEY })).toBeGreaterThan(0);

    await advance(BOARD_POLL_INTERVAL_MS * 4);
    expect(getBoardSpy).toHaveBeenCalledTimes(1);

    pending.resolve?.();
    releasePendingMutation = null;
    await advance(0);
    await advance(BOARD_POLL_INTERVAL_MS);
    expect(getBoardSpy).toHaveBeenCalledTimes(2);
  });

  it('stays silent on 500/NETWORK poll failures and surfaces isError on 404', async () => {
    await renderProbe();
    expect(getBoardSpy).toHaveBeenCalledTimes(1);
    const previousBoard = latest?.board;

    // 500 is retried once by createQueryClient; both attempts fail inside one interval.
    getBoardSpy.mockRejectedValueOnce(new ApiError({ code: 'INTERNAL_ERROR', status: 500 }));
    getBoardSpy.mockRejectedValueOnce(new ApiError({ code: 'INTERNAL_ERROR', status: 500 }));
    await advance(BOARD_POLL_INTERVAL_MS + 5_000);
    expect(latest?.isError).toBe(false);
    expect(latest?.board).toBe(previousBoard);

    // A later successful tick clears the failure without an error panel.
    getBoardSpy.mockResolvedValueOnce(boardFixture);
    await advance(BOARD_POLL_INTERVAL_MS + 5_000);
    expect(latest?.isError).toBe(false);

    // 404 means the user lost access to the project.
    getBoardSpy.mockRejectedValue(new ApiError({ code: 'NOT_FOUND', status: 404 }));
    await advance(BOARD_POLL_INTERVAL_MS + 5_000);
    expect(latest?.isError).toBe(true);
  });
});
