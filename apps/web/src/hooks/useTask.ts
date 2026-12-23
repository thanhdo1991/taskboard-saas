import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { TaskDto } from '@ttb/shared';
import { getTask } from '@/api/tasks.api';

/**
 * FR-10 — the drawer's data source. `['task', taskId]` is separate from the board cache so an
 * inline edit can be optimistic against the open drawer without touching every column, and so
 * hovering a card can prefetch the full record before the click.
 */

export function taskQueryKey(taskId: string): readonly ['task', string] {
  return ['task', taskId];
}

export function useTask(taskId: string | null | undefined) {
  return useQuery<TaskDto>({
    queryKey: taskQueryKey(taskId ?? ''),
    queryFn: () => getTask(taskId as string),
    enabled: Boolean(taskId),
  });
}

/** Called on card hover/focus so the drawer opens with data already in the cache. */
export function usePrefetchTask(): (taskId: string) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (taskId: string) => {
      if (!taskId) return;
      void queryClient.prefetchQuery({
        queryKey: taskQueryKey(taskId),
        queryFn: () => getTask(taskId),
        staleTime: 30_000,
      });
    },
    [queryClient],
  );
}
