import { Button } from '@mui/material';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import clsx from 'clsx';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { BoardColumnDto, TaskStatus } from '@ttb/shared';
import { EmptyState } from '@/components/common/EmptyState';
import { QuickAddCard } from './QuickAddCard';
import { TaskCard } from './TaskCard';

/**
 * T-29 — `role="region"` labelled by the header, count inside the header text, one
 * `SortableContext` per column, "Load more" while the server reports a `nextCursor`, a
 * per-column empty CTA and the quick-add slot.
 */
export interface BoardColumnProps {
  column: BoardColumnDto;
  canMove: boolean;
  canCreate: boolean;
  canDelete: boolean;
  loadingMore: boolean;
  creating: boolean;
  openSignal?: number;
  onOpenTask: (taskId: string) => void;
  onMoveTo: (taskId: string, status: TaskStatus) => void;
  onMoveRelative: (taskId: string, direction: -1 | 1) => void;
  onDeleteTask: (taskId: string) => void;
  onLoadMore: (status: TaskStatus) => void;
  onCreateTask: (status: TaskStatus, title: string) => void;
}

/** Memoised alongside TaskCard so untouched columns skip re-rendering on an optimistic move. */
export const BoardColumn = memo(function BoardColumn({
  column,
  canMove,
  canCreate,
  canDelete,
  loadingMore,
  creating,
  openSignal,
  onOpenTask,
  onMoveTo,
  onMoveRelative,
  onDeleteTask,
  onLoadMore,
  onCreateTask,
}: BoardColumnProps): JSX.Element {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({
    id: column.status,
    data: { type: 'column', status: column.status },
  });

  const headerId = `board-column-header-${column.status}`;

  return (
    <section
      role="region"
      aria-labelledby={headerId}
      data-testid={`board-column-${column.status}`}
      className="flex max-h-full w-column min-w-column shrink-0 flex-col rounded-xl bg-surface-column"
    >
      <header className="flex items-center justify-between px-3 py-2">
        <h2 id={headerId} className="m-0 text-sm font-semibold text-ink">
          {column.name}
          <span className="ml-1.5 font-normal text-ink-subtle" data-testid="column-count">
            {column.count}
          </span>
        </h2>
      </header>

      <SortableContext
        id={column.status}
        items={column.tasks.map((task) => task.id)}
        strategy={verticalListSortingStrategy}
      >
        <div
          ref={setNodeRef}
          data-testid={`board-column-list-${column.status}`}
          className={clsx(
            'column-scroll flex min-h-[80px] flex-1 flex-col gap-2 px-2 pb-2',
            isOver && 'rounded-lg bg-brand-tint',
          )}
        >
          {column.tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              status={column.status}
              canMove={canMove}
              canDelete={canDelete}
              onOpen={onOpenTask}
              onMoveTo={onMoveTo}
              onMoveRelative={onMoveRelative}
              onDelete={onDeleteTask}
            />
          ))}

          {column.tasks.length === 0 ? (
            <EmptyState
              compact
              title={t('component.boardColumn.emptyTitle')}
              description={t('component.boardColumn.emptyBody')}
            />
          ) : null}

          {column.nextCursor ? (
            <Button
              size="small"
              variant="text"
              onClick={() => onLoadMore(column.status)}
              disabled={loadingMore}
              data-testid={`board-column-load-more-${column.status}`}
            >
              {loadingMore
                ? t('component.boardColumn.loadingMore')
                : t('component.boardColumn.loadMore')}
            </Button>
          ) : null}
        </div>
      </SortableContext>

      {canCreate ? (
        <QuickAddCard
          status={column.status}
          pending={creating}
          onCreate={(title) => onCreateTask(column.status, title)}
          openSignal={openSignal}
        />
      ) : null}
    </section>
  );
});
