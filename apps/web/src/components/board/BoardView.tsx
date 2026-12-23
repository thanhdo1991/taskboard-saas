import { DndContext, DragOverlay } from '@dnd-kit/core';
import { useTranslation } from 'react-i18next';
import type { MutableRefObject } from 'react';
import type { BoardDto, BoardFilters, TaskStatus } from '@ttb/shared';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { BoardSkeleton } from '@/components/common/Skeletons';
import { BoardColumn } from './BoardColumn';
import { DragOverlayCard } from './DragOverlayCard';
import { useBoardDnd } from './useBoardDnd';

/**
 * T-28 / T-35 — renders whatever columns the server describes (no hard-coded list of four),
 * shows skeletons on the first load, keeps the last-good cache on error, and owns the
 * `DndContext` + `<DragOverlay>`.
 */
export interface BoardViewProps {
  board: BoardDto | undefined;
  projectId: string;
  filters: BoardFilters;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  canMove: boolean;
  canCreate: boolean;
  canDelete: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  loadingColumn: TaskStatus | null;
  creatingStatus: TaskStatus | null;
  newTaskSignal: number;
  onOpenTask: (taskId: string) => void;
  onLoadMore: (status: TaskStatus) => void;
  onCreateTask: (status: TaskStatus, title: string) => void;
  onDeleteTask: (taskId: string) => void;
  dragActiveRef?: MutableRefObject<string | null>;
}

export function BoardView({
  board,
  projectId,
  filters,
  isLoading,
  isError,
  onRetry,
  canMove,
  canCreate,
  canDelete,
  hasFilters,
  onClearFilters,
  loadingColumn,
  creatingStatus,
  newTaskSignal,
  onOpenTask,
  onLoadMore,
  onCreateTask,
  onDeleteTask,
  dragActiveRef,
}: BoardViewProps): JSX.Element {
  const { t } = useTranslation();
  const dnd = useBoardDnd({ projectId, filters, board, canMove, dragActiveRef });

  if (isLoading && !board) return <BoardSkeleton />;
  if (isError && !board) return <ErrorPanel onRetry={onRetry} />;
  if (!board) return <BoardSkeleton />;

  const totalCount = board.columns.reduce((sum, column) => sum + column.count, 0);

  if (totalCount === 0 && hasFilters) {
    return (
      <div className="p-4" data-testid="board-no-match">
        <EmptyState
          title={t('screen.board.noMatchTitle')}
          description={t('screen.board.noMatchBody')}
          actionLabel={t('screen.board.clearFilters')}
          onAction={onClearFilters}
        />
      </div>
    );
  }

  return (
    <DndContext
      sensors={dnd.sensors}
      collisionDetection={dnd.collisionDetection}
      onDragStart={dnd.onDragStart}
      onDragOver={dnd.onDragOver}
      onDragEnd={dnd.onDragEnd}
      onDragCancel={dnd.onDragCancel}
    >
      {isError ? <ErrorPanel compact onRetry={onRetry} /> : null}

      <div
        role="group"
        aria-label={t('a11y.boardLandmark')}
        className="board-scroll flex flex-1 items-start gap-3 p-4"
        data-testid="board-view"
      >
        {board.columns.map((column, index) => (
          <BoardColumn
            key={column.status}
            column={column}
            canMove={canMove}
            canCreate={canCreate}
            canDelete={canDelete}
            loadingMore={loadingColumn === column.status}
            creating={creatingStatus === column.status}
            openSignal={index === 0 ? newTaskSignal : undefined}
            onOpenTask={onOpenTask}
            onMoveTo={dnd.moveTaskToStatus}
            onMoveRelative={dnd.moveTaskRelative}
            onDeleteTask={onDeleteTask}
            onLoadMore={onLoadMore}
            onCreateTask={onCreateTask}
          />
        ))}
      </div>

      <DragOverlay dropAnimation={{ duration: 200, easing: 'cubic-bezier(0.18, 0.67, 0.6, 1.22)' }}>
        {dnd.activeTask ? (
          <DragOverlayCard task={dnd.activeTask} status={dnd.activeTask.status} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
