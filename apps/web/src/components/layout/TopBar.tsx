import { IconButton, Menu, MenuItem } from '@mui/material';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, initialsOf } from '@/components/common/Avatar';
import { BoardSearchField } from '@/components/board/BoardSearchField';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { NotificationPanel } from '@/components/notifications/NotificationPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useUnreadCount } from '@/hooks/useNotifications';

/** Breadcrumb section → i18n key. Anything unknown simply shows the workspace crumb alone. */
function crumbKey(pathname: string): string | null {
  if (pathname.endsWith('/projects')) return 'screen.projects.title';
  if (pathname.endsWith('/board')) return 'screen.board.title';
  if (pathname.endsWith('/search')) return 'screen.search.title';
  if (pathname.endsWith('/settings/members')) return 'screen.members.title';
  if (pathname.endsWith('/settings/general')) return 'screen.general.title';
  return null;
}

export function TopBar(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { workspaceName, workspaceId, slug } = useWorkspace();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const { unreadCount } = useUnreadCount(workspaceId);

  const sectionKey = useMemo(() => crumbKey(location.pathname), [location.pathname]);
  const accountInitials = initialsOf(user?.displayName ?? '');

  return (
    <header className="flex h-topbar shrink-0 items-center justify-between gap-4 border-b border-surface-border bg-surface-paper px-4">
      <nav
        aria-label={t('component.topBar.breadcrumb')}
        className="flex min-w-0 items-center gap-2 text-sm text-ink-muted"
      >
        <Link to={`/w/${slug}/projects`} className="truncate text-ink-muted no-underline focus-ring">
          {workspaceName}
        </Link>
        {sectionKey ? (
          <>
            <span aria-hidden="true">/</span>
            <span aria-current="page" className="truncate font-medium text-ink">
              {t(sectionKey)}
            </span>
          </>
        ) : null}
      </nav>

      <div className="flex min-w-0 flex-1 justify-center">
        <BoardSearchField />
      </div>

      <div className="flex items-center gap-1">
        <NotificationBell
          unreadCount={unreadCount}
          open={notificationsOpen}
          onOpen={() => setNotificationsOpen(true)}
        />
        <IconButton
          // Include the visible avatar initials in the accessible name so axe's
          // label-content-name-mismatch (WCAG 2.5.3) passes.
          aria-label={`${t('component.topBar.accountMenu')} — ${accountInitials}`}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          <span aria-hidden="true">
            <Avatar
              name={user?.displayName ?? ''}
              color={user?.avatarColor}
              id={user?.id}
              size="sm"
            />
          </span>
        </IconButton>
        <Menu
          anchorEl={anchor}
          open={anchor !== null}
          onClose={() => setAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          <MenuItem disabled>{user?.displayName}</MenuItem>
          <MenuItem
            onClick={() => {
              setAnchor(null);
              navigate('/settings/profile');
            }}
          >
            {t('component.topBar.profile')}
          </MenuItem>
          <MenuItem
            onClick={() => {
              setAnchor(null);
              void signOut().then(() => navigate('/signin'));
            }}
          >
            {t('component.topBar.signOut')}
          </MenuItem>
        </Menu>
        <NotificationPanel
          open={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
        />
      </div>
    </header>
  );
}
