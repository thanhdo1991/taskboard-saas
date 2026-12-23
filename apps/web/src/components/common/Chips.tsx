import { Chip } from '@mui/material';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaletteColor, Role, TaskPriority, TaskLabelDto } from '@ttb/shared';
import {
  THEME_TOKENS,
  formatDateOnly,
  formatDateOnlyShort,
  isDueToday,
  isOverdue,
} from '@ttb/shared';
import { useAuth } from '@/contexts/AuthContext';

/**
 * Every chip carries text — never colour alone (NFR-03, §5.9). Colours come from the shared
 * tokens so the tint/strong pair is the contrast-checked one.
 */

const PRIORITY_COLORS: Record<TaskPriority, PaletteColor> = {
  NONE: 'slate',
  LOW: 'slate',
  MEDIUM: 'blue',
  HIGH: 'amber',
  URGENT: 'red',
};

const ROLE_COLORS: Record<Role, PaletteColor> = {
  OWNER: 'violet',
  ADMIN: 'blue',
  MEMBER: 'green',
  VIEWER: 'slate',
};

function chipStyle(color: PaletteColor): { backgroundColor: string; color: string } {
  const token = THEME_TOKENS.palette[color];
  return { backgroundColor: token.tint, color: token.strong };
}

export function PriorityChip({ priority }: { priority: TaskPriority }): JSX.Element | null {
  const { t } = useTranslation();
  if (priority === 'NONE') return null;
  return (
    <Chip
      size="small"
      label={t(`common.priority.${priority}`)}
      style={chipStyle(PRIORITY_COLORS[priority])}
    />
  );
}

export function RoleChip({ role }: { role: Role }): JSX.Element {
  const { t } = useTranslation();
  return <Chip size="small" label={t(`common.role.${role}`)} style={chipStyle(ROLE_COLORS[role])} />;
}

export interface LabelChipProps {
  label: TaskLabelDto;
  onDelete?: () => void;
  deleteLabel?: string;
}

export function LabelChip({ label, onDelete, deleteLabel }: LabelChipProps): JSX.Element {
  return (
    <Chip
      size="small"
      label={label.name}
      onDelete={onDelete}
      aria-label={deleteLabel}
      style={chipStyle(label.color)}
    />
  );
}

export interface DueDateChipProps {
  dueDate: string | null | undefined;
}

/** Overdue = `dueDate < today` in the **viewer's** timezone (§10.8). */
export function DueDateChip({ dueDate }: DueDateChipProps): JSX.Element | null {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!dueDate) return null;

  const timezone = user?.timezone ?? 'UTC';
  const overdue = isOverdue(dueDate, timezone);
  const today = isDueToday(dueDate, timezone);
  const color: PaletteColor = overdue ? 'red' : today ? 'amber' : 'slate';

  return (
    <Chip
      size="small"
      label={formatDateOnlyShort(dueDate)}
      aria-label={t('a11y.dueDate', { date: formatDateOnly(dueDate) })}
      style={chipStyle(color)}
    />
  );
}

/** Small helper for places that need a count badge with an accessible label. */
export function CountChip({ children, label }: { children: ReactNode; label?: string }): JSX.Element {
  return (
    <Chip
      size="small"
      label={children}
      aria-label={label}
      style={{ backgroundColor: THEME_TOKENS.surface.column, color: THEME_TOKENS.surface.textMuted }}
    />
  );
}
