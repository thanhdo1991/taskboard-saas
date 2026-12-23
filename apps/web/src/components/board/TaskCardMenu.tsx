import MoreVertIcon from '@mui/icons-material/MoreVert';
import { Divider, IconButton, ListItemText, Menu, MenuItem } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TASK_STATUSES, type TaskStatus } from '@ttb/shared';

/**
 * T-36 — the overflow menu: "Move to…" × 4, Open, Delete. It is a real MUI `Menu`, so focus
 * is trapped while open and `Esc` closes it; the trigger is a labelled `IconButton` reachable
 * with Tab (Enter/Space activates it natively).
 */
export interface TaskCardMenuProps {
  taskKey: string;
  status: TaskStatus;
  canMove: boolean;
  canDelete: boolean;
  onOpen: () => void;
  onMoveTo: (status: TaskStatus) => void;
  onDelete: () => void;
}

export function TaskCardMenu({
  taskKey,
  status,
  canMove,
  canDelete,
  onOpen,
  onMoveTo,
  onDelete,
}: TaskCardMenuProps): JSX.Element {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = anchor !== null;

  const close = (): void => setAnchor(null);

  return (
    <>
      <IconButton
        size="small"
        aria-label={t('a11y.taskMenu', { key: taskKey })}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={`task-menu-button-${taskKey}`}
        onClick={(event) => {
          event.stopPropagation();
          setAnchor(event.currentTarget);
        }}
      >
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu
        anchorEl={anchor}
        open={open}
        onClose={close}
        aria-label={t('a11y.taskMenu', { key: taskKey })}
        onClick={(event) => event.stopPropagation()}
      >
        <MenuItem
          onClick={() => {
            close();
            onOpen();
          }}
        >
          <ListItemText>{t('common.open')}</ListItemText>
        </MenuItem>
        <Divider />
        {TASK_STATUSES.map((option) => (
          <MenuItem
            key={option}
            disabled={!canMove || option === status}
            onClick={() => {
              close();
              onMoveTo(option);
            }}
          >
            <ListItemText>{t('a11y.moveTo', { status: t(`common.status.${option}`) })}</ListItemText>
          </MenuItem>
        ))}
        <Divider />
        <MenuItem
          disabled={!canDelete}
          onClick={() => {
            close();
            onDelete();
          }}
        >
          <ListItemText>{t('common.delete')}</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
