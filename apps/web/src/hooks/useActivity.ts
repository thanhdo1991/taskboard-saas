import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import type { ActivityDto, Paginated } from '@ttb/shared';
import { listProjectActivity, listTaskActivity } from '@/api/activity.api';

export type ActivityScope = 'task' | 'project';
export type ActivityPages = InfiniteData<Paginated<ActivityDto>, string | undefined>;

export function activityQueryKey(scope: ActivityScope, id: string) {
  return ['activity', scope, id] as const;
}

/**
 * FR-26 — cursor-paginated activity feed for a task drawer or project panel.
 * Never polled (`refetchInterval` omitted); window-focus refetch stays global `false`.
 */
export function useActivity(scope: ActivityScope, id: string) {
  const query = useInfiniteQuery({
    queryKey: activityQueryKey(scope, id),
    queryFn: ({ pageParam }) =>
      scope === 'task'
        ? listTaskActivity(id, { cursor: pageParam })
        : listProjectActivity(id, { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.page.nextCursor ?? undefined,
    enabled: Boolean(id),
  });

  const items: ActivityDto[] = query.data?.pages.flatMap((page) => page.data) ?? [];

  return {
    items,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    hasMore: Boolean(query.hasNextPage),
    isLoadingMore: query.isFetchingNextPage,
    loadMore: query.fetchNextPage,
    refetch: query.refetch,
  };
}
