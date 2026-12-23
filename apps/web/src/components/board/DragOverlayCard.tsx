import type { TaskStatus } from '@ttb/shared';
import type { ClientTask } from '@/hooks/useTaskMutations';
import { TaskCardContent } from './TaskCard';

/**
 * The static card rendered inside `<DragOverlay>` (§5.5). It keeps the source card's space
 * stable and avoids re-rendering the column on every pointer move.
 */
export interface DragOverlayCardProps {
  task: ClientTask;
  status: TaskStatus;
}

export function DragOverlayCard({ task, status }: DragOverlayCardProps): JSX.Element {
  const noop = (): void => undefined;
  return (
    <div
      className="card-dragging w-column max-w-column rounded-lg border border-brand bg-surface-paper p-2.5 shadow-lg"
      data-testid="drag-overlay-card"
    >
      <TaskCardContent
        task={task}
        status={status}
        canMove
        canDelete={false}
        onOpen={noop}
        onMoveTo={noop}
        onDelete={noop}
        showMenu={false}
      />
    </div>
  );
}
