import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  BoardColumnDto,
  BoardDto,
  MoveTaskInput,
  TaskDto,
  TaskStatus,
  UpdateTaskInput,
} from '@ttb/shared';
import { placeRank } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import {
  createTask as createTaskRequest,
  deleteTask as deleteTaskRequest,
  moveTask as moveTaskRequest,
  updateTask as updateTaskRequest,
} from '@/api/tasks.api';
import { useToast } from '@/contexts/ToastContext';

/**
 * §5.4 — the one optimistic pattern: snapshot → patch → rollback → reconcile.
 * Every mutation here has all four steps or none, and every patch is a pure function over the
 * `['board', projectId]` cache so the logic is unit-testable without React.
 *
 * The client never sends a rank. It sends the neighbours it dropped between (§3.4).
 */

/** A task in the client cache. `isOptimistic` marks a quick-add card awaiting its real key. */
export type ClientTask = TaskDto & { isOptimistic?: boolean };

/** `[queryKey, data]` pairs for every cached board of one project. */
export type BoardSnapshot = Array<[QueryKey, BoardDto | undefined]>;

export const TEMP_TASK_KEY = 'NEW';

// ---------------------------------------------------------------------------
// Pure board transforms
// ---------------------------------------------------------------------------

export interface TaskPosition {
  column: BoardColumnDto;
  index: number;
  task: ClientTask;
}

export function findTaskInBoard(board: BoardDto, taskId: string): TaskPosition | null {
  for (const column of board.columns) {
    const index = column.tasks.findIndex((task) => task.id === taskId);
    if (index >= 0) {
      return { column, index, task: column.tasks[index] as ClientTask };
    }
  }
  return null;
}

/**
 * Moves a card to `index` of the `status` column and gives it a provisional rank computed
 * with the very same `placeRank` the server uses, so the optimistic order matches the
 * persisted order.
 */
export function applyMove(
  board: BoardDto,
  move: { taskId: string; status: TaskStatus; index: number },
): BoardDto {
  const source = findTaskInBoard(board, move.taskId);
  if (!source) return board;
  const targetColumn = board.columns.find((column) => column.status === move.status);
  if (!targetColumn) return board;

  const sameColumn = source.column.status === move.status;
  const targetTasks = sameColumn
    ? source.column.tasks.filter((task) => task.id !== move.taskId)
    : [...targetColumn.tasks];

  let insertAt = move.index;
  if (sameColumn && source.index < move.index) insertAt = move.index - 1;
  insertAt = Math.max(0, Math.min(insertAt, targetTasks.length));

  const after = targetTasks[insertAt - 1] ?? null;
  const before = targetTasks[insertAt] ?? null;
  const placement = placeRank(
    after ? after.rank : null,
    before ? before.rank : null,
    targetTasks.length,
    insertAt,
  );

  const moved: ClientTask = { ...source.task, status: move.status, rank: placement.rank };
  targetTasks.splice(insertAt, 0, moved);

  return {
    ...board,
    columns: board.columns.map((column) => {
      if (column.status === move.status) {
        return {
          ...column,
          tasks: targetTasks,
          count: sameColumn ? column.count : column.count + 1,
        };
      }
      if (column.status === source.column.status) {
        return {
          ...column,
          tasks: column.tasks.filter((task) => task.id !== move.taskId),
          count: Math.max(column.count - 1, 0),
        };
      }
      return column;
    }),
  };
}

/** Field-level patch (title, description, priority, due date, assignee, labels). */
export function patchTaskInBoard(
  board: BoardDto,
  taskId: string,
  patch: Partial<TaskDto>,
): BoardDto {
  let changed = false;
  const columns = board.columns.map((column) => {
    if (!column.tasks.some((task) => task.id === taskId)) return column;
    changed = true;
    return {
      ...column,
      tasks: column.tasks.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
    };
  });
  return changed ? { ...board, columns } : board;
}

export function removeTaskFromBoard(board: BoardDto, taskId: string): BoardDto {
  let removed = false;
  const columns = board.columns.map((column) => {
    if (!column.tasks.some((task) => task.id === taskId)) return column;
    removed = true;
    return {
      ...column,
      tasks: column.tasks.filter((task) => task.id !== taskId),
      count: Math.max(column.count - 1, 0),
    };
  });
  return removed ? { ...board, columns } : board;
}

/** Quick-add: inserts a provisional card at the end of the column (or at `index`). */
export function insertTaskIntoColumn(
  board: BoardDto,
  task: ClientTask,
  status: TaskStatus,
  index?: number,
): BoardDto {
  const column = board.columns.find((candidate) => candidate.status === status);
  if (!column) return board;

  const tasks = [...column.tasks];
  const insertAt = index === undefined ? tasks.length : Math.max(0, Math.min(index, tasks.length));
  const after = tasks[insertAt - 1] ?? null;
  const before = tasks[insertAt] ?? null;
  const rank = placeRank(
    after ? after.rank : null,
    before ? before.rank : null,
    tasks.length,
    insertAt,
  ).rank;

  const nextTask: ClientTask = { ...task, status, rank };
  tasks.splice(insertAt, 0, nextTask);

  return {
    ...board,
    columns: board.columns.map((candidate) =>
      candidate.status === status ? { ...candidate, tasks, count: candidate.count + 1 } : candidate,
    ),
  };
}

/** Swaps the provisional quick-add card for the server's task (real key) in place. */
export function replaceTaskInBoard(board: BoardDto, tempId: string, task: TaskDto): BoardDto {
  let replaced = false;
  const columns = board.columns.map((column) => {
    const index = column.tasks.findIndex((candidate) => candidate.id === tempId);
    if (index < 0) return column;
    replaced = true;
    const tasks = [...column.tasks];
    tasks[index] = { ...task } as ClientTask;
    return { ...column, tasks };
  });
  return replaced ? { ...board, columns } : board;
}

/**
 * Where a drop should land, from the neighbours alone: right after `afterTaskId`, else at
 * `beforeTaskId`'s position, else at the end of the column.
 */
export function resolveTargetIndex(
  board: BoardDto,
  neighbours: { status: TaskStatus; beforeTaskId?: string | null; afterTaskId?: string | null },
): number {
  const column = board.columns.find((candidate) => candidate.status === neighbours.status);
  if (!column) return 0;
  if (neighbours.afterTaskId) {
    const index = column.tasks.findIndex((task) => task.id === neighbours.afterTaskId);
    if (index >= 0) return index + 1;
  }
  if (neighbours.beforeTaskId) {
    const index = column.tasks.findIndex((task) => task.id === neighbours.beforeTaskId);
    if (index >= 0) return index;
  }
  return column.tasks.length;
}

// ---------------------------------------------------------------------------
// Mutation variables
// ---------------------------------------------------------------------------

export interface MoveVariables extends MoveTaskInput {
  taskId: string;
  /**
   * Pre-drag snapshot. When present the cache already shows the optimistic result (the drag
   * layer patched it during `onDragOver`), so this is the state a rollback must restore.
   */
  snapshot?: BoardSnapshot;
}

export interface CreateTaskVariables {
  title: string;
  status: TaskStatus;
}

export interface PatchFieldVariables {
  taskId: string;
  /** What the server accepts (`UpdateTaskInput`). */
  input: UpdateTaskInput;
  /** What the cache shows immediately (`TaskDto` shape, e.g. resolved label objects). */
  patch: Partial<TaskDto>;
}

export interface DeleteTaskVariables {
  taskId: string;
}

export function useTaskMutations(projectId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  const boardPrefix = useMemo<QueryKey>(() => ['board', projectId], [projectId]);

  const snapshotBoards = useCallback(
    (): BoardSnapshot => queryClient.getQueriesData<BoardDto>({ queryKey: boardPrefix }),
    [queryClient, boardPrefix],
  );

  const restoreBoards = useCallback(
    (snapshot: BoardSnapshot) => {
      for (const [key, data] of snapshot) {
        queryClient.setQueryData(key, data);
      }
    },
    [queryClient],
  );

  const patchBoards = useCallback(
    (updater: (board: BoardDto) => BoardDto) => {
      queryClient.setQueriesData<BoardDto>({ queryKey: boardPrefix }, (old) =>
        old ? updater(old) : old,
      );
    },
    [queryClient, boardPrefix],
  );

  // ---- move (drag, "Move to…", Alt+arrows) -------------------------------
  const moveTask = useMutation<TaskDto, unknown, MoveVariables, { previous: BoardSnapshot }>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ taskId, status, beforeTaskId, afterTaskId }) =>
      moveTaskRequest(taskId, { status, beforeTaskId: beforeTaskId ?? null, afterTaskId: afterTaskId ?? null }),
    onMutate: async (variables) => {
      // Patch the cache synchronously before any await so the optimistic card appears in the
      // same tick as the input (NFR-02 < 100 ms). `cancelQueries` still runs before onMutate
      // resolves, so an in-flight fetch cannot overwrite this optimistic state.
      // The drag path patched on drag-over; its pre-drag snapshot is the rollback target.
      const previous = variables.snapshot ?? snapshotBoards();
      if (!variables.snapshot) {
        const boards = queryClient.getQueriesData<BoardDto>({ queryKey: boardPrefix });
        for (const [key, board] of boards) {
          if (!board) continue;
          const index = resolveTargetIndex(board, variables);
          queryClient.setQueryData(
            key,
            applyMove(board, { taskId: variables.taskId, status: variables.status, index }),
          );
        }
      }
      await queryClient.cancelQueries({ queryKey: boardPrefix });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) restoreBoards(context.previous);
      // FR-13 / T-35: the toast copy is the rollback sentence, not a raw error code.
      enqueue({ severity: 'error', message: t('screen.board.announce.moveFailed') });
    },
    onSuccess: (task) => {
      patchBoards((board) => patchTaskInBoard(board, task.id, task));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: boardPrefix });
    },
  });

  // ---- quick add ---------------------------------------------------------
  const createTask = useMutation<
    TaskDto,
    unknown,
    CreateTaskVariables,
    { previous: BoardSnapshot; tempId: string }
  >({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ title, status }) => createTaskRequest(projectId, { title, status }),
    onMutate: async (variables) => {
      // NFR-02: synchronous snapshot → synchronous optimistic card → cancel in-flight polls.
      const previous = snapshotBoards();
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = new Date().toISOString();
      const temp: ClientTask = {
        id: tempId,
        key: TEMP_TASK_KEY,
        projectId,
        projectName: '',
        title: variables.title,
        description: '',
        status: variables.status,
        rank: '',
        priority: 'NONE',
        dueDate: null,
        assignees: [],
        labels: [],
        commentCount: 0,
        createdAt: now,
        updatedAt: now,
        createdBy: null,
        updatedBy: null,
        isOptimistic: true,
      };
      const boards = queryClient.getQueriesData<BoardDto>({ queryKey: boardPrefix });
      for (const [key, board] of boards) {
        if (!board) continue;
        queryClient.setQueryData(key, insertTaskIntoColumn(board, temp, variables.status));
      }
      await queryClient.cancelQueries({ queryKey: boardPrefix });
      return { previous, tempId };
    },
    onError: (error, _variables, context) => {
      // No ghost card: the snapshot removes the provisional card entirely.
      if (context?.previous) restoreBoards(context.previous);
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSuccess: (task, _variables, context) => {
      if (!context) return;
      patchBoards((board) => replaceTaskInBoard(board, context.tempId, task));
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: boardPrefix });
    },
  });

  // ---- inline field edits ------------------------------------------------
  const patchField = useMutation<
    TaskDto,
    unknown,
    PatchFieldVariables,
    { previousBoards: BoardSnapshot; previousTask: TaskDto | undefined }
  >({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ taskId, input }) => updateTaskRequest(taskId, input),
    onMutate: async (variables) => {
      // NFR-02: snapshot both caches and patch synchronously before cancelling queries.
      const previousBoards = snapshotBoards();
      const previousTask = queryClient.getQueryData<TaskDto>(['task', variables.taskId]);
      queryClient.setQueryData<TaskDto>(['task', variables.taskId], (old) =>
        old ? { ...old, ...variables.patch } : old,
      );
      patchBoards((board) => patchTaskInBoard(board, variables.taskId, variables.patch));
      await Promise.all([
        queryClient.cancelQueries({ queryKey: boardPrefix }),
        queryClient.cancelQueries({ queryKey: ['task', variables.taskId] }),
      ]);
      return { previousBoards, previousTask };
    },
    onError: (error, variables, context) => {
      if (context?.previousBoards) restoreBoards(context.previousBoards);
      queryClient.setQueryData<TaskDto>(['task', variables.taskId], context?.previousTask);
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSuccess: (task, variables) => {
      queryClient.setQueryData<TaskDto>(['task', variables.taskId], task);
      patchBoards((board) => patchTaskInBoard(board, task.id, task));
    },
    onSettled: (_data, _error, variables) => {
      void queryClient.invalidateQueries({ queryKey: boardPrefix });
      void queryClient.invalidateQueries({ queryKey: ['task', variables.taskId] });
    },
  });

  // ---- delete ------------------------------------------------------------
  const deleteTask = useMutation<void, unknown, DeleteTaskVariables, { previous: BoardSnapshot }>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ taskId }) => deleteTaskRequest(taskId),
    onMutate: async ({ taskId }) => {
      // NFR-02: snapshot → synchronous optimistic removal → cancel in-flight polls.
      const previous = snapshotBoards();
      patchBoards((board) => removeTaskFromBoard(board, taskId));
      queryClient.removeQueries({ queryKey: ['task', taskId] });
      await queryClient.cancelQueries({ queryKey: boardPrefix });
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) restoreBoards(context.previous);
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: boardPrefix });
    },
  });

  return { moveTask, createTask, patchField, deleteTask };
}

export type TaskMutations = ReturnType<typeof useTaskMutations>;
