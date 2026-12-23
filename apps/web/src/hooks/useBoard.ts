import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BoardDto, BoardFilters, Paginated, TaskDto, TaskStatus } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { getBoard, listColumnPage } from '@/api/tasks.api';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-12 — the board query and its per-column "Load more".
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

export function useBoard(projectId: string, filters: BoardFilters): UseBoardResult {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();
  const [loadingColumn, setLoadingColumn] = useState<TaskStatus | null>(null);

  const queryKey = useMemo(() => boardQueryKey(projectId, filters), [projectId, filters]);

  const query = useQuery<BoardDto>({
    queryKey,
    queryFn: () => getBoard(projectId, filters),
    enabled: Boolean(projectId),
    // Keep showing the previous result while a new filter combination loads.
    placeholderData: keepPreviousData,
  });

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
    void query.refetch();
  }, [query]);

  return {
    board: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch,
    loadMoreColumn,
    loadingColumn,
  };
}
