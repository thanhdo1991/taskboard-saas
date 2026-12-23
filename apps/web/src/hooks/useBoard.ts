import {
  keepPreviousData,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  BoardColumnDto,
  BoardDto,
  BoardFilters,
  Paginated,
  TaskDto,
  TaskLabelDto,
  TaskStatus,
  UserSummary,
} from '@ttb/shared';
import { BOARD_POLL_INTERVAL_MS } from '@ttb/shared';
import { errorMessageKey, isApiError } from '@/api/client';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import { getBoard, listColumnPage } from '@/api/tasks.api';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-12 — the board query and its per-column "Load more".
 * FR-32 — 15 s background polling that merges page 1 without clobbering optimistic moves or
 * loaded-more extras, skips while hidden/offline/dragging/mutating, and stays silent on
 * transient 5xx/network failures.
 *
 * The query key is `['board', projectId, filterKey]` (§5.3). Every mutation patches the whole
 * `['board', projectId]` prefix (see `useTaskMutations`), so the filter key stays out of the
 * mutation code.
 */

/** Canonical, serialisable form of a filter object (label order is not significant). */
export function boardFilterKey(filters: BoardFilters): string {
  const labels = [...(filters.labelIds ?? [])].sort().join('+');
  return [filters.assigneeId ?? '', filters.priority ?? '', labels, filters.due ?? ''].join('|');
}

export function boardQueryKey(projectId: string, filters: BoardFilters): readonly unknown[] {
  return ['board', projectId, boardFilterKey(filters)];
}

/** Appends one page to a column and advances its cursor. Duplicate ids are dropped. */
export function appendColumnPage(
  board: BoardDto | undefined,
  status: TaskStatus,
  page: Paginated<TaskDto>,
): BoardDto | undefined {
  if (!board) return board;
  return {
    ...board,
    columns: board.columns.map((column) => {
      if (column.status !== status) return column;
      const known = new Set(column.tasks.map((task) => task.id));
      const additions = page.data.filter((task) => !known.has(task.id));
      return {
        ...column,
        tasks: [...column.tasks, ...additions],
        nextCursor: page.page.nextCursor,
      };
    }),
  };
}

/** Base-62 ranks are ASCII; JS `<` matches Postgres COLLATE "C" byte order (never localeCompare). */
export function compareRankThenId(a: TaskDto, b: TaskDto): number {
  return a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function sameUserSummary(
  a: UserSummary | null | undefined,
  b: UserSummary | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.id === b.id && a.displayName === b.displayName && a.avatarColor === b.avatarColor;
}

function sameAssignees(a: UserSummary[], b: UserSummary[]): boolean {
  return a.length === b.length && a.every((item, index) => sameUserSummary(item, b[index]));
}

function sameLabels(a: TaskLabelDto[], b: TaskLabelDto[]): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return Boolean(
        other && item.id === other.id && item.name === other.name && item.color === other.color,
      );
    })
  );
}

/**
 * Value equality for a cached task and a freshly polled task. When true the cached object
 * reference can be reused so `React.memo` TaskCards do not re-render on an idle poll.
 * Ignores object-spread differences in nested arrays (assignees/labels/createdBy/updatedBy).
 */
export function sameTask(a: TaskDto, b: TaskDto): boolean {
  return (
    a.id === b.id &&
    a.key === b.key &&
    a.projectId === b.projectId &&
    a.projectName === b.projectName &&
    a.title === b.title &&
    a.description === b.description &&
    a.status === b.status &&
    a.rank === b.rank &&
    a.priority === b.priority &&
    a.dueDate === b.dueDate &&
    a.commentCount === b.commentCount &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt &&
    sameUserSummary(a.createdBy, b.createdBy) &&
    sameUserSummary(a.updatedBy, b.updatedBy) &&
    sameAssignees(a.assignees, b.assignees) &&
    sameLabels(a.labels, b.labels)
  );
}

/**
 * FR-32 skip predicate. A poll is skipped when the tab is hidden, the browser is offline, a
 * drag is in progress, or any board-affecting mutation is still pending.
 */
export function shouldSkipBoardPoll(
  qc: QueryClient,
  dragActiveRef?: MutableRefObject<string | null>,
): boolean {
  if (typeof document !== 'undefined' && document.hidden) return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (dragActiveRef?.current != null) return true;
  if (qc.isMutating({ mutationKey: BOARD_MUTATION_KEY }) > 0) return true;
  return false;
}

/**
 * FR-32 pure merge of authoritative fresh page 1 with locally loaded "Load more" extras.
 *
 * Returns `current` by identity on a no-op poll and preserves unchanged column and task
 * object references so memoised TaskCards/BoardColumns never re-render on an idle poll.
 * Extras are only kept when the server still has page 2+ (`freshCol.nextCursor !== null`),
 * deduped globally by id across columns, and restricted to cards beyond the page-1 rank
 * horizon (`rank > maxFreshRank`) — deleted or moved-away cards therefore drop out.
 * Column `count` always comes from the server (never `tasks.length`).
 */
export function mergePolledBoard(current: BoardDto | undefined, fresh: BoardDto): BoardDto {
  if (!current) return fresh;

  const freshOwnerByTaskId = new Map<string, TaskStatus>();
  for (const column of fresh.columns) {
    for (const task of column.tasks) freshOwnerByTaskId.set(task.id, column.status);
  }

  const columns: BoardColumnDto[] = current.columns.map((col) => {
    const freshCol = fresh.columns.find((candidate) => candidate.status === col.status);
    if (!freshCol) return col;

    const freshTasks = freshCol.tasks;
    const freshIds = new Set(freshTasks.map((task) => task.id));
    let maxFreshRank: string | null = null;
    for (const task of freshTasks) {
      if (maxFreshRank === null || task.rank > maxFreshRank) maxFreshRank = task.rank;
    }

    const cachedById = new Map(col.tasks.map((task) => [task.id, task]));
    const merged: TaskDto[] = [];
    const seen = new Set<string>();

    // Authoritative page 1 first, reusing cached object references when values are equal.
    for (const freshTask of freshTasks) {
      if (seen.has(freshTask.id)) continue;
      seen.add(freshTask.id);
      const cached = cachedById.get(freshTask.id);
      merged.push(cached && sameTask(cached, freshTask) ? cached : freshTask);
    }

    // Locally loaded extras survive only while page 2+ exists and the card is beyond page 1.
    if (freshCol.nextCursor !== null) {
      for (const cachedTask of col.tasks) {
        if (seen.has(cachedTask.id)) continue;
        if (freshIds.has(cachedTask.id)) continue;
        if (freshOwnerByTaskId.has(cachedTask.id)) continue;
        if (maxFreshRank !== null && !(cachedTask.rank > maxFreshRank)) continue;
        seen.add(cachedTask.id);
        merged.push(cachedTask);
      }
    }

    merged.sort(compareRankThenId);

    const count = freshCol.count;
    const nextCursor = freshCol.nextCursor === null ? null : (col.nextCursor ?? freshCol.nextCursor);
    const unchanged =
      nextCursor === col.nextCursor &&
      count === col.count &&
      merged.length === col.tasks.length &&
      merged.every((task, index) => task === col.tasks[index]);
    return unchanged ? col : { ...col, tasks: merged, count, nextCursor };
  });

  const boardUnchanged =
    columns.length === current.columns.length &&
    columns.every((column, index) => column === current.columns[index]) &&
    fresh.projectName === current.projectName &&
    fresh.projectId === current.projectId;
  return boardUnchanged ? current : { ...fresh, columns };
}

export interface UseBoardResult {
  board: BoardDto | undefined;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
  loadMoreColumn: (status: TaskStatus) => Promise<void>;
  loadingColumn: TaskStatus | null;
}

export function useBoard(
  projectId: string,
  filters: BoardFilters,
  options: { dragActiveRef?: MutableRefObject<string | null> } = {},
): UseBoardResult {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();
  const [loadingColumn, setLoadingColumn] = useState<TaskStatus | null>(null);
  const { dragActiveRef } = options;

  const queryKey = useMemo(() => boardQueryKey(projectId, filters), [projectId, filters]);

  const query = useQuery<BoardDto>({
    queryKey,
    queryFn: async ({ signal }) => {
      // Pre-flight skip: an idle/hidden/dragging/mutating tick returns cached data with 0 HTTP.
      if (shouldSkipBoardPoll(queryClient, dragActiveRef)) {
        const cached = queryClient.getQueryData<BoardDto>(queryKey);
        if (cached) return cached;
        // First-ever load must still fetch once so initial mount never gets stuck empty.
      }
      const fresh = await getBoard(projectId, filters, { signal });
      // Response-time re-check: a drag/mutation that started mid-poll must not be clobbered.
      if (shouldSkipBoardPoll(queryClient, dragActiveRef)) {
        return queryClient.getQueryData<BoardDto>(queryKey) ?? fresh;
      }
      return mergePolledBoard(queryClient.getQueryData<BoardDto>(queryKey), fresh);
    },
    enabled: Boolean(projectId),
    // Keep showing the previous result while a new filter combination loads.
    placeholderData: keepPreviousData,
    refetchInterval: BOARD_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });

  const refetchQuery = query.refetch;

  // Prompt refresh when returning to the tab or reconnecting (visible & online only).
  useEffect(() => {
    const onVisibility = () => {
      if (typeof document === 'undefined' || document.hidden) return;
      if (shouldSkipBoardPoll(queryClient, dragActiveRef)) return;
      void refetchQuery({ cancelRefetch: false });
    };
    const onOnline = () => {
      if (shouldSkipBoardPoll(queryClient, dragActiveRef)) return;
      void refetchQuery({ cancelRefetch: false });
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [queryClient, refetchQuery, dragActiveRef]);

  const loadMoreColumn = useCallback(
    async (status: TaskStatus) => {
      const board = queryClient.getQueryData<BoardDto>(queryKey);
      const column = board?.columns.find((candidate) => candidate.status === status);
      if (!board || !column || !column.nextCursor) return;

      setLoadingColumn(status);
      try {
        const page = await listColumnPage(projectId, {
          status,
          filters,
          cursor: column.nextCursor,
        });
        queryClient.setQueryData<BoardDto>(queryKey, (old) => appendColumnPage(old, status, page));
      } catch (error) {
        enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
      } finally {
        setLoadingColumn(null);
      }
    },
    [projectId, filters, queryClient, queryKey, enqueue, t],
  );

  const refetch = useCallback(() => {
    void refetchQuery();
  }, [refetchQuery]);

  // Transient 5xx/network poll failures stay silent (last-good board + scroll position kept).
  // Only an initial failure without cached data or a 403/404 access loss surfaces isError.
  const boardData = query.data;
  const isAccessError =
    query.isError &&
    isApiError(query.error) &&
    (query.error.status === 403 || query.error.status === 404);
  const isError = (query.isError && !boardData) || isAccessError;

  return {
    board: boardData,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError,
    error: query.error,
    refetch,
    loadMoreColumn,
    loadingColumn,
  };
}
