import { Chip } from '@mui/material';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import { memo, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaskStatus } from '@ttb/shared';
import { formatDateOnly } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';
import { DueDateChip, LabelChip, PriorityChip } from '@/components/common/Chips';
import { LIVE_REGION_IDS } from '@/components/common/LiveRegion';
import { usePrefetchTask } from '@/hooks/useTask';
import type { ClientTask } from '@/hooks/useTaskMutations';
import { TaskCardMenu } from './TaskCardMenu';

/**
 * T-29 / §5.9 — a focusable `article`:
 * - `aria-roledescription="draggable card"`, `aria-label="GEN-12 — Fix login redirect, In Progress"`
 * - `aria-describedby` points at the polite live region so a move is announced
 * - `Alt+←` / `Alt+→` moves it to the previous/next column; Space/Enter is dnd-kit's keyboard
 *   sensor (lift, arrows, drop, Esc) because those handlers stay on `listeners`.
 */

export interface TaskCardProps {
  task: ClientTask;
  status: TaskStatus;
  canMove: boolean;
  canDelete: boolean;
  onOpen: (taskId: string) => void;
  onMoveTo: (taskId: string, status: TaskStatus) => void;
  onMoveRelative: (taskId: string, direction: -1 | 1) => void;
  onDelete: (taskId: string) => void;
}

export interface TaskCardContentProps {
  task: ClientTask;
  status: TaskStatus;
  canMove: boolean;
  canDelete: boolean;
  onOpen: (taskId: string) => void;
  onMoveTo: (taskId: string, status: TaskStatus) => void;
  onDelete: (taskId: string) => void;
  showMenu?: boolean;
}

/** The visual body, shared by the sortable card and the drag overlay. */
export function TaskCardContent({
  task,
  status,
  canMove,
  canDelete,
  onOpen,
  onMoveTo,
  onDelete,
  showMenu = true,
}: TaskCardContentProps): JSX.Element {
  const { t } = useTranslation();
  const visibleLabels = task.labels.slice(0, 2);
  const hiddenLabelCount = task.labels.length - visibleLabels.length;
  const assignee = task.assignees[0] ?? null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-2">
        <span className="pt-0.5 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
          {task.key}
        </span>
        {showMenu ? (
          <TaskCardMenu
            taskKey={task.key}
            status={status}
            canMove={canMove}
            canDelete={canDelete}
            onOpen={() => onOpen(task.id)}
            onMoveTo={(next) => onMoveTo(task.id, next)}
            onDelete={() => onDelete(task.id)}
          />
        ) : null}
      </div>

      <p className="ttb-clamp-2 m-0 text-md font-medium leading-snug text-ink">
        {task.title || t('component.taskCard.untitled')}
      </p>

      <div className="flex flex-wrap items-center gap-1">
        <PriorityChip priority={task.priority} />
        {visibleLabels.map((label) => (
          <LabelChip key={label.id} label={label} />
        ))}
        {hiddenLabelCount > 0 ? <Chip size="small" label={`+${hiddenLabelCount}`} /> : null}
        <DueDateChip dueDate={task.dueDate} />
      </div>

      <div className="flex min-h-6 items-center justify-between gap-2">
        {assignee ? (
          <Avatar
            name={assignee.displayName}
            color={assignee.avatarColor}
            id={assignee.id}
            size="sm"
            label={t('a11y.cardAssignee', { name: assignee.displayName })}
          />
        ) : (
          <span aria-hidden="true" />
        )}
        {task.commentCount > 0 ? (
          <span className="text-xs text-ink-subtle">
            {t('component.taskCard.comments', { count: task.commentCount })}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Memoised so an optimistic move only re-renders the cards whose `task` reference actually
 * changed (the moved card) — `applyMove` keeps every other task object referentially stable.
 * NFR-02: avoids a full 90-card React re-render on every drag / Alt+Arrow move.
 */
export const TaskCard = memo(function TaskCard({
  task,
  status,
  canMove,
  canDelete,
  onOpen,
  onMoveTo,
  onMoveRelative,
  onDelete,
}: TaskCardProps): JSX.Element {
  const { t } = useTranslation();
  const prefetchTask = usePrefetchTask();

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !canMove,
    data: { type: 'task', status },
  });

  const statusLabel = t(`common.status.${status}`);
  const ariaLabel = task.dueDate
    ? t('a11y.cardLabelWithDue', {
        key: task.key,
        title: task.title,
        status: statusLabel,
        date: formatDateOnly(task.dueDate),
      })
    : t('a11y.cardLabel', { key: task.key, title: task.title, status: statusLabel });

  const describedBy = [attributes['aria-describedby'], LIVE_REGION_IDS.polite]
    .filter((value) => Boolean(value))
    .join(' ');

  // dnd-kit sets `aria-disabled="true"` on the card when `!canMove` (Viewer). Leaving it on the
  // <article> makes AT/Playwright treat enabled descendants (the overflow menu button) as
  // disabled, so strip it while keeping role, tabIndex and aria-describedby.
  const { 'aria-disabled': _dragDisabled, ...dragAttributes } = attributes;

  const dragListeners = canMove ? listeners : undefined;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    // Nested interactive elements (menu trigger, links, inputs) handle their own keyboard
    // events; forwarding them to dnd-kit's sensor would hijack Enter/Space into a drag.
    if (event.target !== event.currentTarget) return;
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      onMoveRelative(task.id, event.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    // Space / Enter stay with dnd-kit's keyboard sensor (lift, arrows, drop, Esc).
    dragListeners?.onKeyDown?.(event as unknown as KeyboardEvent);
  };

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: transition ?? undefined,
  };

  return (
    <article
      ref={setNodeRef}
      style={style}
      {...dragAttributes}
      {...dragListeners}
      onKeyDown={handleKeyDown}
      aria-roledescription={canMove ? t('a11y.draggableCard') : undefined}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      onClick={() => onOpen(task.id)}
      onMouseEnter={() => prefetchTask(task.id)}
      onFocus={() => prefetchTask(task.id)}
      data-testid={`task-card-${task.id}`}
      data-task-id={task.id}
      data-task-key={task.key}
      data-status={status}
      data-optimistic={task.isOptimistic ? 'true' : undefined}
      className={clsx(
        'ttb-focusable cursor-pointer rounded-lg border bg-surface-paper p-2.5 shadow-sm transition-shadow hover:shadow-md',
        task.isOptimistic ? 'border-dashed border-brand' : 'border-surface-border',
        isDragging && 'opacity-40',
        !canMove && 'cursor-default',
      )}
    >
      <TaskCardContent
        task={task}
        status={status}
        canMove={canMove}
        canDelete={canDelete}
        onOpen={onOpen}
        onMoveTo={onMoveTo}
        onDelete={onDelete}
      />
    </article>
  );
});
