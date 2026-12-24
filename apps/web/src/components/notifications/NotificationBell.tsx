import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import { Badge, IconButton } from '@mui/material';
import { useTranslation } from 'react-i18next';

/**
 * FR-24 (AC8) — the TopBar bell with an unread badge. The visible count is part of the
 * accessible name so axe's `label-content-name-mismatch` (WCAG 2.5.3) passes.
 */
export interface NotificationBellProps {
  onOpen: () => void;
  unreadCount: number;
  open?: boolean;
}

export function NotificationBell({
  onOpen,
  unreadCount,
  open = false,
}: NotificationBellProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <Badge
      badgeContent={unreadCount}
      max={99}
      color="error"
      invisible={unreadCount === 0}
      data-testid="notification-badge"
    >
      <IconButton
        aria-label={t('component.notifications.bellWithCount', { count: unreadCount })}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onOpen}
        data-testid="notification-bell"
      >
        <NotificationsNoneIcon aria-hidden="true" fontSize="small" />
      </IconButton>
    </Badge>
  );
}
