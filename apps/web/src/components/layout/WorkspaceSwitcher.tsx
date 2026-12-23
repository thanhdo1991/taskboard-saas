import { Button, Divider, Menu, MenuItem } from '@mui/material';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { RoleChip } from '@/components/common/Chips';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { sortMembershipsByRecency } from '@/lib/navigation';

/**
 * FR-06 — the workspace switcher lists only the memberships returned by `/auth/me`, each with
 * its role chip, most recently used first, and offers "Create workspace".
 */
export function WorkspaceSwitcher(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { lastWorkspaceId } = useAuth();
  const { memberships, membership } = useWorkspace();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);

  const ordered = useMemo(() => sortMembershipsByRecency(memberships), [memberships]);
  const open = anchor !== null;

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('component.workspaceSwitcher.label')}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        {t('component.workspaceSwitcher.label')}
      </Button>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        aria-label={t('component.workspaceSwitcher.label')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      >
        {ordered.map((item) => (
          <MenuItem
            key={item.workspaceId}
            selected={item.workspaceId === membership.workspaceId}
            onClick={() => {
              setAnchor(null);
              navigate(`/w/${item.workspaceSlug}/projects`);
            }}
          >
            <span className="flex w-full items-center gap-2">
              <span className="font-medium text-ink">{item.workspaceName}</span>
              <RoleChip role={item.role} />
              {item.workspaceId === lastWorkspaceId ? (
                <span className="ml-auto text-xs text-ink-subtle">
                  {t('component.workspaceSwitcher.lastUsed')}
                </span>
              ) : null}
            </span>
          </MenuItem>
        ))}
        <Divider />
        <MenuItem
          onClick={() => {
            setAnchor(null);
            navigate('/onboarding/workspace?new=1');
          }}
        >
          {t('component.workspaceSwitcher.createWorkspace')}
        </MenuItem>
      </Menu>
    </>
  );
}
