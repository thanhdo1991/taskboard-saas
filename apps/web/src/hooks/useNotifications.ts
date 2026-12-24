import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { NotificationDto, Paginated, UnreadCountDto } from '@ttb/shared';
import { NOTIFICATION_POLL_INTERVAL_MS } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import {
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/api/notifications.api';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-24 — the notification centre's data layer (ARCHITECTURE-P2 §6.2).
 *
 * Two independent queries: the paginated list (loaded when the panel opens) and the unread
 * count (polled every 30 s while the tab is visible and online). Neither shares a key or a
 * skip predicate with the board poll — a pending board mutation never suppresses the badge.
 */

export type NotificationsData = InfiniteData<Paginated<NotificationDto>, string | undefined>;

export function notificationsQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'notifications'] as const;
}

export function unreadCountQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'notifications', 'unread-count'] as const;
}

function isHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function useNotifications(workspaceId: string | undefined) {
  const query = useInfiniteQuery({
    queryKey: notificationsQueryKey(workspaceId ?? ''),
    queryFn: ({ pageParam }) =>
      listNotifications(workspaceId as string, { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.page.nextCursor ?? undefined,
    enabled: Boolean(workspaceId),
  });

  const notifications: NotificationDto[] =
    query.data?.pages.flatMap((page) => page.data) ?? [];

  return {
    notifications,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    hasMore: Boolean(query.hasNextPage),
    loadMore: query.fetchNextPage,
    isLoadingMore: query.isFetchingNextPage,
    refetch: query.refetch,
  };
}

/**
 * FR-24 AC9 — 30 s poll of the unread count, paused while the tab is hidden or offline, with
 * a prompt refetch on focus / visibility return / reconnect (same philosophy as FR-32).
 */
export function useUnreadCount(workspaceId: string | undefined) {
  const queryKey = useMemo(() => unreadCountQueryKey(workspaceId ?? ''), [workspaceId]);

  const query = useQuery<UnreadCountDto>({
    queryKey,
    queryFn: () => getUnreadCount(workspaceId as string),
    enabled: Boolean(workspaceId) && !isHidden() && !isOffline(),
    refetchInterval: NOTIFICATION_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
  });

  const refetchQuery = query.refetch;

  useEffect(() => {
    if (!workspaceId) return;
    const maybeRefetch = (): void => {
      if (isHidden() || isOffline()) return;
      void refetchQuery({ cancelRefetch: false });
    };
    document.addEventListener('visibilitychange', maybeRefetch);
    window.addEventListener('focus', maybeRefetch);
    window.addEventListener('online', maybeRefetch);
    return () => {
      document.removeEventListener('visibilitychange', maybeRefetch);
      window.removeEventListener('focus', maybeRefetch);
      window.removeEventListener('online', maybeRefetch);
    };
  }, [workspaceId, refetchQuery]);

  return {
    ...query,
    unreadCount: query.data?.unreadCount ?? 0,
  };
}

/** Maps a notification across every loaded page, preserving page params and cursors. */
export function mapNotificationInPages(
  old: NotificationsData | undefined,
  notificationId: string,
  mapFn: (notification: NotificationDto) => NotificationDto,
): NotificationsData | undefined {
  if (!old) return old;
  return {
    ...old,
    pages: old.pages.map((page) => ({
      ...page,
      data: page.data.map((item) => (item.id === notificationId ? mapFn(item) : item)),
    })),
  };
}

interface MarkReadContext {
  previousList: NotificationsData | undefined;
  previousCount: UnreadCountDto | undefined;
}

/** FR-24 — optimistic single mark-as-read: the badge drops immediately, both roll back on error. */
export function useMarkRead(workspaceId: string | undefined) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<void, unknown, { notificationId: string }, MarkReadContext>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ notificationId }) =>
      markNotificationRead(workspaceId as string, notificationId),
    onMutate: async ({ notificationId }) => {
      const listKey = notificationsQueryKey(workspaceId ?? '');
      const countKey = unreadCountQueryKey(workspaceId ?? '');
      await queryClient.cancelQueries({ queryKey: listKey });
      const previousList = queryClient.getQueryData<NotificationsData>(listKey);
      const previousCount = queryClient.getQueryData<UnreadCountDto>(countKey);

      const target = previousList?.pages
        .flatMap((page) => page.data)
        .find((item) => item.id === notificationId);
      const wasUnread = Boolean(target && target.readAt === null);

      if (wasUnread) {
        const readAt = new Date().toISOString();
        queryClient.setQueryData<NotificationsData>(listKey, (old) =>
          mapNotificationInPages(old, notificationId, (item) =>
            item.readAt === null ? { ...item, readAt } : item,
          ),
        );
        if (previousCount) {
          queryClient.setQueryData<UnreadCountDto>(countKey, {
            unreadCount: Math.max(0, previousCount.unreadCount - 1),
          });
        }
      }

      return { previousList, previousCount };
    },
    onError: (error, _variables, context) => {
      if (context?.previousList !== undefined) {
        queryClient.setQueryData(notificationsQueryKey(workspaceId ?? ''), context.previousList);
      }
      if (context?.previousCount !== undefined) {
        queryClient.setQueryData(unreadCountQueryKey(workspaceId ?? ''), context.previousCount);
      }
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      if (!workspaceId) return;
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey(workspaceId) });
    },
  });
}

/** FR-24 — optimistic "Mark all as read": every row read and the badge at 0, rolled back on error. */
export function useMarkAllRead(workspaceId: string | undefined) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<void, unknown, void, MarkReadContext>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: () => markAllNotificationsRead(workspaceId as string),
    onMutate: async () => {
      const listKey = notificationsQueryKey(workspaceId ?? '');
      const countKey = unreadCountQueryKey(workspaceId ?? '');
      await queryClient.cancelQueries({ queryKey: listKey });
      const previousList = queryClient.getQueryData<NotificationsData>(listKey);
      const previousCount = queryClient.getQueryData<UnreadCountDto>(countKey);
      const readAt = new Date().toISOString();

      queryClient.setQueryData<NotificationsData>(listKey, (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            data: page.data.map((item) => (item.readAt === null ? { ...item, readAt } : item)),
          })),
        };
      });
      if (previousCount) {
        queryClient.setQueryData<UnreadCountDto>(countKey, { unreadCount: 0 });
      }

      return { previousList, previousCount };
    },
    onError: (error, _variables, context) => {
      if (context?.previousList !== undefined) {
        queryClient.setQueryData(notificationsQueryKey(workspaceId ?? ''), context.previousList);
      }
      if (context?.previousCount !== undefined) {
        queryClient.setQueryData(unreadCountQueryKey(workspaceId ?? ''), context.previousCount);
      }
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      if (!workspaceId) return;
      void queryClient.invalidateQueries({ queryKey: notificationsQueryKey(workspaceId) });
    },
  });
}

/** Reads the current unread count from the cache (used by optimistic row handlers). */
export function readUnreadCount(queryClient: QueryClient, workspaceId: string): number {
  return (
    queryClient.getQueryData<UnreadCountDto>(unreadCountQueryKey(workspaceId))?.unreadCount ?? 0
  );
}
