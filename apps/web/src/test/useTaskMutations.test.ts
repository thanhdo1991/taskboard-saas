import { renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { BoardDto, TaskDto } from '@ttb/shared';
import { rankAfter, rankBetween } from '@ttb/shared';
import { createQueryClient } from '@/api/queryClient';
import { ToastProvider } from '@/contexts/ToastContext';
import { boardQueryKey } from '@/hooks/useBoard';
import {
  applyMove,
  insertTaskIntoColumn,
  removeTaskFromBoard,
  replaceTaskInBoard,
  resolveTargetIndex,
  useTaskMutations,
} from '@/hooks/useTaskMutations';
import '@/i18n';
import { boardFixture, PROJECT_ID, taskFixture, secondTaskFixture } from './fixtures';

/** Builds a board with `count` tasks in one column using strictly increasing rank keys. */
function columnBoard(status: 'TODO' | 'IN_PROGRESS', ranks: string[]): BoardDto {
  const tasks: TaskDto[] = ranks.map((rank, index) => ({
    ...(status === 'TODO' ? secondTaskFixture : taskFixture),
    id: `${status}-${index}`,
    key: `${status}-${index + 1}`,
    rank,
    status,
  }));
  return {
    ...boardFixture,
    columns: boardFixture.columns.map((column) =>
      column.status === status
        ? { ...column, tasks, count: tasks.length, nextCursor: null }
        : { ...column, tasks: [], count: 0, nextCursor: null },
    ),
  };
}

function orderedIds(board: BoardDto, status: string): string[] {
  return board.columns.find((column) => column.status === status)?.tasks.map((t) => t.id) ?? [];
}

function strictlyOrderedRanks(board: BoardDto, status: string): boolean {
  const ranks = board.columns.find((column) => column.status === status)?.tasks.map((t) => t.rank) ?? [];
  for (let i = 1; i < ranks.length; i += 1) {
    if (!(ranks[i - 1]! < ranks[i]!)) return false;
  }
  return true;
}

describe('optimistic board transforms', () => {
  it('moves a card across columns with no duplicates, no ghosts and consistent counts', () => {
    const r1 = rankAfter(null);
    const r2 = rankAfter(r1);
    const board = columnBoard('TODO', [r1, r2]);
    const moved = applyMove(board, { taskId: 'TODO-0', status: 'IN_PROGRESS', index: 0 });

    expect(orderedIds(moved, 'TODO')).toEqual(['TODO-1']);
    expect(orderedIds(moved, 'IN_PROGRESS')).toEqual(['TODO-0']);
    expect(moved.columns.find((c) => c.status === 'TODO')?.count).toBe(1);
    expect(moved.columns.find((c) => c.status === 'IN_PROGRESS')?.count).toBe(1);
    expect(strictlyOrderedRanks(moved, 'IN_PROGRESS')).toBe(true);
    expect(moved.columns.flatMap((c) => c.tasks)).toHaveLength(2);
  });

  it('reorders within one column downward and upward without losing a card', () => {
    const r1 = rankAfter(null);
    const r2 = rankAfter(r1);
    const r3 = rankAfter(r2);
    const board = columnBoard('TODO', [r1, r2, r3]);

    // Drag the first card to the end (index 3 → insertAt 2 after source-index adjustment).
    const down = applyMove(board, { taskId: 'TODO-0', status: 'TODO', index: 3 });
    expect(orderedIds(down, 'TODO')).toEqual(['TODO-1', 'TODO-2', 'TODO-0']);
    expect(down.columns[0]?.count).toBe(3);
    expect(strictlyOrderedRanks(down, 'TODO')).toBe(true);

    // Drag the last card to the top.
    const up = applyMove(down, { taskId: 'TODO-0', status: 'TODO', index: 0 });
    expect(orderedIds(up, 'TODO')).toEqual(['TODO-0', 'TODO-1', 'TODO-2']);
    expect(up.columns[0]?.count).toBe(3);
    expect(strictlyOrderedRanks(up, 'TODO')).toBe(true);
  });

  it('resolves drop neighbours, swaps a provisional quick-add card in place, and removes cleanly', () => {
    const r1 = rankAfter(null);
    const r2 = rankAfter(r1);
    const r3 = rankAfter(r2);
    const board = columnBoard('TODO', [r1, r2, r3]);

    expect(resolveTargetIndex(board, { status: 'TODO', afterTaskId: 'TODO-0' })).toBe(1);
    expect(resolveTargetIndex(board, { status: 'TODO', beforeTaskId: 'TODO-2' })).toBe(2);
    expect(resolveTargetIndex(board, { status: 'TODO' })).toBe(3);

    const provisional: TaskDto & { isOptimistic?: boolean } = {
      ...secondTaskFixture,
      id: 'temp-1',
      key: 'NEW',
      status: 'TODO',
      rank: '',
      isOptimistic: true,
    };
    const withTemp = insertTaskIntoColumn(board, provisional, 'TODO');
    expect(orderedIds(withTemp, 'TODO')).toEqual(['TODO-0', 'TODO-1', 'TODO-2', 'temp-1']);
    expect(withTemp.columns[0]?.count).toBe(4);
    expect(strictlyOrderedRanks(withTemp, 'TODO')).toBe(true);

    const confirmed: TaskDto = { ...provisional, id: 'real-1', key: 'GEN-99' };
    const replaced = replaceTaskInBoard(withTemp, 'temp-1', confirmed);
    expect(orderedIds(replaced, 'TODO')).toEqual(['TODO-0', 'TODO-1', 'TODO-2', 'real-1']);
    expect(replaced.columns[0]?.tasks[3]?.key).toBe('GEN-99');

    const removed = removeTaskFromBoard(replaced, 'real-1');
    expect(orderedIds(removed, 'TODO')).toEqual(['TODO-0', 'TODO-1', 'TODO-2']);
    expect(removed.columns[0]?.count).toBe(3);
    expect(
      rankBetween(removed.columns[0]?.tasks[0]?.rank ?? null, removed.columns[0]?.tasks[1]?.rank ?? null),
    ).not.toBeNull();
  });
});

/**
 * NFR-02 / FR-32 AC5 regression: every board-affecting task mutation must snapshot and patch
 * the board cache synchronously BEFORE its first `await` (`cancelQueries`). By mocking
 * `cancelQueries` with a never-resolving promise, a regression that awaits cancellation before
 * patching leaves the cache untouched when `mutate()` returns, so this test genuinely fails.
 */
describe('NFR-02 synchronous optimistic patch', () => {
  function setup() {
    const queryClient = createQueryClient();
    const key = boardQueryKey(PROJECT_ID, {});
    queryClient.setQueryData<BoardDto>(key, boardFixture);
    const cancelSpy = vi
      .spyOn(queryClient, 'cancelQueries')
      .mockImplementation(() => new Promise<void>(() => undefined));
    const { result } = renderHook(() => useTaskMutations(PROJECT_ID), {
      wrapper: ({ children }) =>
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(ToastProvider, null, children),
        ),
    });
    return { queryClient, key, cancelSpy, result };
  }

  it('moveTask patches the board synchronously before cancelQueries resolves', () => {
    const { queryClient, key, cancelSpy, result } = setup();
    result.current.moveTask.mutate({ taskId: taskFixture.id, status: 'DONE' });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    const patched = queryClient.getQueryData<BoardDto>(key);
    expect(idsInColumn(patched, 'IN_PROGRESS')).not.toContain(taskFixture.id);
    expect(idsInColumn(patched, 'DONE')).toContain(taskFixture.id);
  });

  it('createTask inserts the provisional card synchronously before cancelQueries resolves', () => {
    const { queryClient, key, cancelSpy, result } = setup();
    result.current.createTask.mutate({ title: 'Optimistic card', status: 'TODO' });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    const patched = queryClient.getQueryData<BoardDto>(key);
    const todo = patched?.columns.find((column) => column.status === 'TODO');
    expect(
      todo?.tasks.some(
        (task) => task.title === 'Optimistic card' && 'isOptimistic' in task && task.isOptimistic === true,
      ),
    ).toBe(true);
    expect(todo?.count).toBe((boardFixture.columns[0]?.count ?? 0) + 1);
  });

  it('patchField updates the board and task cache synchronously before cancelQueries resolves', () => {
    const { queryClient, key, cancelSpy, result } = setup();
    queryClient.setQueryData<TaskDto>(['task', taskFixture.id], taskFixture);
    result.current.patchField.mutate({
      taskId: taskFixture.id,
      input: { title: 'Patched title' },
      patch: { title: 'Patched title' },
    });

    expect(cancelSpy).toHaveBeenCalledTimes(2); // board prefix + ['task', taskId]
    const patched = queryClient.getQueryData<BoardDto>(key);
    expect(
      patched?.columns
        .flatMap((column) => column.tasks)
        .find((task) => task.id === taskFixture.id)?.title,
    ).toBe('Patched title');
    expect(queryClient.getQueryData<TaskDto>(['task', taskFixture.id])?.title).toBe('Patched title');
  });

  it('deleteTask removes the card synchronously before cancelQueries resolves', () => {
    const { queryClient, key, cancelSpy, result } = setup();
    result.current.deleteTask.mutate({ taskId: taskFixture.id });

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    const patched = queryClient.getQueryData<BoardDto>(key);
    expect(idsInColumn(patched, 'IN_PROGRESS')).not.toContain(taskFixture.id);
    expect(patched?.columns.find((column) => column.status === 'IN_PROGRESS')?.count).toBe(0);
  });
});

function idsInColumn(board: BoardDto | undefined, status: TaskDto['status']): string[] {
  return board?.columns.find((column) => column.status === status)?.tasks.map((task) => task.id) ?? [];
}
