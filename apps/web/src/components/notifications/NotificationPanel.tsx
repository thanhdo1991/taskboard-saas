import CloseIcon from '@mui/icons-material/Close';
import { Button, Drawer, IconButton, Skeleton } from '@mui/material';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { NotificationDto } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import {
  useMarkAllRead,
  useMarkRead,
  useNotifications,
  useUnreadCount,
} from '@/hooks/useNotifications';
import { dayKeyInTimezone, formatDayHeading } from '@/lib/datetime';
import { NotificationRow } from './NotificationRow';

/**
 * FR-24 — S15, the notification centre as a 420 px right Drawer opened from the TopBar bell.
 * No new route: rows open the S10 task drawer by navigating to the board with `?task=`.
 */
export interface NotificationPanelProps {
  open: boolean;
  onClose: () => void;
}

interface NotificationGroup {
  key: string;
  label: string;
  items: NotificationDto[];
}

/** Closes the panel, then opens the task after the exit transition so two modals never overlap. */
const NAVIGATE_DELAY_MS = 250;

export function NotificationPanel({ open, onClose }: NotificationPanelProps): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { enqueue } = useToast();
  const { workspaceId, slug } = useWorkspace();

  const {
    notifications,
    isLoading,
    isError,
    hasMore,
    loadMore,
    isLoadingMore,
    refetch,
  } = useNotifications(open ? workspaceId : undefined);
  const { unreadCount } = useUnreadCount(workspaceId);
  const markRead = useMarkRead(workspaceId);
  const markAllRead = useMarkAllRead(workspaceId);

  const timezone = user?.timezone;

  const groups = useMemo<NotificationGroup[]>(() => {
    const todayKey = dayKeyInTimezone(new Date(), timezone);
    const yesterdayKey = dayKeyInTimezone(new Date(Date.now() - 86_400_000), timezone);
    const result: NotificationGroup[] = [];
    for (const notification of notifications) {
      const key = dayKeyInTimezone(notification.createdAt, timezone);
      let group = result.find((candidate) => candidate.key === key);
      if (!group) {
        const label =
          key === todayKey
            ? t('component.notifications.today')
            : key === yesterdayKey
              ? t('component.notifications.yesterday')
              : formatDayHeading(notification.createdAt, timezone);
        group = { key, label, items: [] };
        result.push(group);
      }
      group.items.push(notification);
    }
    return result;
  }, [notifications, timezone, t]);

  const handleOpenRow = (notification: NotificationDto): void => {
    if (notification.readAt === null) markRead.mutate({ notificationId: notification.id });
    if (!notification.taskId || !notification.projectId) return;
    const { taskId, projectId } = notification;
    onClose();
    window.setTimeout(() => {
      navigate(`/w/${slug}/projects/${projectId}/board?task=${taskId}`);
    }, NAVIGATE_DELAY_MS);
  };

  const handleMarkRead = (notificationId: string): void => {
    markRead.mutate({ notificationId });
  };

  const handleLoadMore = async (): Promise<void> => {
    const result = await loadMore();
    if (result.isError) {
      enqueue({ severity: 'error', message: t(errorMessageKey(result.error)) });
    }
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      aria-labelledby="notification-panel-title"
      PaperProps={{ style: { width: 420, maxWidth: '100%' } }}
    >
      <div className="flex h-full flex-col" data-testid="notification-panel">
        <div className="flex items-center justify-between gap-3 border-b border-surface-border px-5 py-4">
          <h2 id="notification-panel-title" className="m-0 text-md font-semibold text-ink">
            {t('component.notifications.title')}
          </h2>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="small"
              onClick={() => markAllRead.mutate()}
              disabled={unreadCount === 0 || markAllRead.isPending}
              data-testid="notifications-mark-all"
            >
              {t('component.notifications.markAllRead')}
            </Button>
            <IconButton
              aria-label={t('common.close')}
              onClick={onClose}
              data-testid="notifications-close"
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </div>
        </div>

        <div className="column-scroll flex-1 px-5 py-4">
          {isLoading ? (
            <div
              role="status"
              aria-busy="true"
              data-testid="notification-skeleton"
              className="flex flex-col gap-3"
            >
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} variant="rounded" width="100%" height={56} />
              ))}
            </div>
          ) : isError && notifications.length === 0 ? (
            <ErrorPanel
              compact
              message={t('component.notifications.loadError')}
              onRetry={() => void refetch()}
            />
          ) : notifications.length === 0 ? (
            <p className="m-0 text-sm text-ink-subtle" data-testid="notifications-empty">
              {t('component.notifications.empty')}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {groups.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <h3 className="m-0 mb-1 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                    {group.label}
                  </h3>
                  <ul className="m-0 flex list-none flex-col gap-1 p-0">
                    {group.items.map((notification) => (
                      <NotificationRow
                        key={notification.id}
                        notification={notification}
                        onOpen={handleOpenRow}
                        onMarkRead={handleMarkRead}
                      />
                    ))}
                  </ul>
                </section>
              ))}
              {hasMore ? (
                <Button
                  type="button"
                  size="small"
                  onClick={() => void handleLoadMore()}
                  disabled={isLoadingMore}
                  data-testid="notifications-load-more"
                >
                  {isLoadingMore
                    ? t('common.loadingMore')
                    : t('component.notifications.loadMore')}
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
}
