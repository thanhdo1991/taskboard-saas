import { Button } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { relativeTime, type NotificationDto } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';
import { useAuth } from '@/contexts/AuthContext';
import { formatInstantInTimezone } from '@/lib/datetime';

/**
 * FR-24 (AC10) — one notification row: actor avatar, a type-specific sentence, a relative
 * timestamp, an unread dot and an always-visible "Mark as read" control (never hover-only).
 */
export interface NotificationRowProps {
  notification: NotificationDto;
  onOpen: (notification: NotificationDto) => void;
  onMarkRead: (notificationId: string) => void;
}

export function NotificationRow({
  notification,
  onOpen,
  onMarkRead,
}: NotificationRowProps): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const unread = notification.readAt === null;

  const actor = notification.actor?.displayName ?? t('component.notifications.someone');
  const task =
    notification.taskKey ?? notification.taskTitle ?? t('component.notifications.unknownTask');

  const sentence = t(`component.notifications.types.${notification.type}`, { actor, task });
  const time = relativeTime(notification.createdAt);

  return (
    <li
      className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-surface-column"
      data-testid={`notification-row-${notification.id}`}
      data-unread={unread ? 'true' : 'false'}
    >
      <button
        type="button"
        onClick={() => onOpen(notification)}
        className="flex min-w-0 flex-1 items-start gap-2 rounded text-left focus-ring"
        data-testid={`notification-open-${notification.id}`}
      >
        {notification.actor ? (
          <Avatar
            name={notification.actor.displayName}
            color={notification.actor.avatarColor}
            id={notification.actor.id}
            size="sm"
          />
        ) : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm text-ink">{sentence}</span>
          <time
            dateTime={notification.createdAt}
            title={formatInstantInTimezone(notification.createdAt, user?.timezone)}
            className="text-xs text-ink-subtle"
          >
            {time}
          </time>
        </span>
      </button>

      {unread ? (
        <span
          aria-hidden="true"
          className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-brand"
          data-testid={`notification-dot-${notification.id}`}
        />
      ) : null}
      {unread ? (
        <Button
          type="button"
          size="small"
          onClick={() => onMarkRead(notification.id)}
          data-testid={`notification-mark-read-${notification.id}`}
        >
          {t('component.notifications.markRead')}
        </Button>
      ) : null}
    </li>
  );
}
