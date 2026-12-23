import {
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { BoardDto, BoardFilters, TaskStatus } from '@ttb/shared';
import { useAnnouncer } from '@/hooks/useAnnouncer';
import { boardQueryKey } from '@/hooks/useBoard';
import {
  applyMove,
  findTaskInBoard,
  useTaskMutations,
  type BoardSnapshot,
  type ClientTask,
} from '@/hooks/useTaskMutations';

/**
 * FR-13 / FR-14 / §5.5 — the drag-and-drop layer.
 *
 * Sensors: `PointerSensor` with an 8 px activation distance (so a click or a menu open is
 * never a drag), `TouchSensor` for touch devices (NFR-08) and `KeyboardSensor` with
 * `sortableKeyboardCoordinates` (Space lifts, arrows move, Space drops, Esc cancels).
 *
 * `onDragOver` only patches the local board cache (no network). `onDragEnd` turns the drop
 * position into `{ status, beforeTaskId, afterTaskId }` — never a rank — and fires exactly
 * one move mutation with the pre-drag snapshot as the rollback target.
 */

export interface UseBoardDndOptions {
  projectId: string;
  filters: BoardFilters;
  board: BoardDto | undefined;
  /** `can('task:move')` — false for Viewers and archived projects. */
  canMove: boolean;
  /** FR-32: shared drag-state ref so polling skips ticks while a drag is active (no re-render). */
  dragActiveRef?: MutableRefObject<string | null>;
}

export interface BoardDnd {
  sensors: ReturnType<typeof useSensors>;
  collisionDetection: typeof closestCorners;
  activeTask: ClientTask | null;
  activeTaskId: string | null;
  onDragStart: (event: DragStartEvent) => void;
  onDragOver: (event: DragOverEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
  onDragCancel: () => void;
  /** "Move to…" menu path. */
  moveTaskToStatus: (taskId: string, status: TaskStatus) => void;
  /** `Alt+←` / `Alt+→` path. */
  moveTaskRelative: (taskId: string, direction: -1 | 1) => void;
}

export function useBoardDnd({
  projectId,
  filters,
  board,
  canMove,
  dragActiveRef,
}: UseBoardDndOptions): BoardDnd {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { announce, announceError } = useAnnouncer();
  const { moveTask } = useTaskMutations(projectId);
  // `mutate` is referentially stable across renders (unlike the mutation result object),
  // so callbacks that depend on it don't invalidate every memoised TaskCard (NFR-02).
  const moveTaskMutate = moveTask.mutate;

  const snapshotRef = useRef<BoardSnapshot | null>(null);
  const internalDragRef = useRef<string | null>(null);
  // Called unconditionally above; the shared ref wins when BoardScreen provides one.
  const activeRef = dragActiveRef ?? internalDragRef;
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

  // Memoised so `readBoard` and the move callbacks stay referentially stable — otherwise
  // every memoised TaskCard re-renders on each optimistic update (NFR-02).
  const queryKey = useMemo(() => boardQueryKey(projectId, filters), [projectId, filters]);

  // dnd-kit's `useSensor` memoises on `[sensor, options]` and `useSensors` on `[...sensors]`.
  // Stable option objects therefore give a stable `sensors` array, which keeps DndContext's
  // `InternalContext` referentially stable so memoised TaskCards don't re-render through
  // context on an optimistic board update (NFR-02).
  const pointerOptions = useMemo(() => ({ activationConstraint: { distance: 8 } }), []);
  const touchOptions = useMemo(
    () => ({ activationConstraint: { delay: 180, tolerance: 6 } }),
    [],
  );
  const keyboardOptions = useMemo(
    () => ({ coordinateGetter: sortableKeyboardCoordinates }),
    [],
  );
  const sensors = useSensors(
    useSensor(PointerSensor, pointerOptions),
    useSensor(TouchSensor, touchOptions),
    useSensor(KeyboardSensor, keyboardOptions),
  );

  const readBoard = useCallback(
    (): BoardDto | undefined => queryClient.getQueryData<BoardDto>(queryKey),
    [queryClient, queryKey],
  );

  const announceMoved = useCallback(
    (key: string, status: TaskStatus) => {
      announce(
        t('screen.board.announce.moved', { key, status: t(`common.status.${status}`) }),
      );
    },
    [announce, t],
  );

  const announceRollback = useCallback(() => {
    announceError(t('screen.board.announce.moveFailed'));
  }, [announceError, t]);

  const onDragStart = useCallback(
    (event: DragStartEvent) => {
      if (!canMove) return;
      snapshotRef.current = queryClient.getQueriesData<BoardDto>({
        queryKey: ['board', projectId],
      });
      activeRef.current = String(event.active.id);
      setActiveTaskId(String(event.active.id));
    },
    [canMove, queryClient, projectId, activeRef],
  );

  const onDragOver = useCallback(
    (event: DragOverEvent) => {
      if (!canMove) return;
      const { active, over } = event;
      if (!over) return;

      const currentBoard = readBoard();
      if (!currentBoard) return;

      const activeId = String(active.id);
      const overId = String(over.id);

      const position = findTaskInBoard(currentBoard, activeId);
      if (!position) return;

      // `over.id` is either a column id (dropping on the column itself) or a task id.
      const overColumn =
        currentBoard.columns.find((column) => column.status === overId) ??
        currentBoard.columns.find((column) =>
          column.tasks.some((task) => task.id === overId),
        );
      if (!overColumn) return;

      const overIndex = overColumn.tasks.findIndex((task) => task.id === overId);
      const targetIndex = overIndex >= 0 ? overIndex : overColumn.tasks.length;

      if (position.column.status === overColumn.status && position.index === targetIndex) return;

      queryClient.setQueryData<BoardDto>(queryKey, (old) =>
        old ? applyMove(old, { taskId: activeId, status: overColumn.status, index: targetIndex }) : old,
      );
    },
    [canMove, readBoard, queryClient, queryKey],
  );

  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      const activeId = String(event.active.id);
      const snapshot = snapshotRef.current;
      snapshotRef.current = null;
      // Clear the drag ref before any early return, right where activeTaskId clears.
      activeRef.current = null;
      setActiveTaskId(null);
      if (!canMove) return;

      const currentBoard = readBoard();
      if (!currentBoard) return;

      const position = findTaskInBoard(currentBoard, activeId);
      if (!position) return;

      // Where was it before the drag started?
      let originalStatus: TaskStatus | null = null;
      let originalIndex = -1;
      if (snapshot) {
        for (const [, data] of snapshot) {
          if (!data) continue;
          const original = findTaskInBoard(data, activeId);
          if (original) {
            originalStatus = original.column.status;
            originalIndex = original.index;
            break;
          }
        }
      }

      if (originalStatus === position.column.status && originalIndex === position.index) {
        // Dropped exactly where it started: undo the provisional rank, send nothing.
        if (snapshot) {
          for (const [key, data] of snapshot) queryClient.setQueryData(key, data);
        }
        return;
      }

      const after = position.column.tasks[position.index - 1] ?? null;
      const before = position.column.tasks[position.index + 1] ?? null;
      const taskKey = position.task.key;
      const targetStatus = position.column.status;

      moveTaskMutate(
        {
          taskId: activeId,
          status: targetStatus,
          beforeTaskId: before ? before.id : null,
          afterTaskId: after ? after.id : null,
          snapshot: snapshot ?? undefined,
        },
        {
          onSuccess: () => announceMoved(taskKey, targetStatus),
          onError: () => announceRollback(),
        },
      );
    },
    [canMove, readBoard, queryClient, moveTaskMutate, announceMoved, announceRollback, activeRef],
  );

  const onDragCancel = useCallback(() => {
    if (snapshotRef.current) {
      for (const [key, data] of snapshotRef.current) queryClient.setQueryData(key, data);
    }
    snapshotRef.current = null;
    activeRef.current = null;
    setActiveTaskId(null);
  }, [queryClient, activeRef]);

  const moveTaskToStatus = useCallback(
    (taskId: string, status: TaskStatus) => {
      if (!canMove) return;
      const currentBoard = readBoard();
      if (!currentBoard) return;

      const position = findTaskInBoard(currentBoard, taskId);
      if (!position || position.column.status === status) return;

      const taskKey = position.task.key;
      const targetColumn = currentBoard.columns.find((column) => column.status === status);
      const last = targetColumn?.tasks[targetColumn.tasks.length - 1] ?? null;

      // Append to the end of the target column: after = last card, before = nothing.
      moveTaskMutate(
        {
          taskId,
          status,
          beforeTaskId: null,
          afterTaskId: last ? last.id : null,
        },
        {
          onSuccess: () => announceMoved(taskKey, status),
          onError: () => announceRollback(),
        },
      );
    },
    [canMove, readBoard, moveTaskMutate, announceMoved, announceRollback],
  );

  const moveTaskRelative = useCallback(
    (taskId: string, direction: -1 | 1) => {
      const currentBoard = readBoard();
      if (!currentBoard) return;
      const position = findTaskInBoard(currentBoard, taskId);
      if (!position) return;

      const columnIndex = currentBoard.columns.findIndex(
        (column) => column.status === position.column.status,
      );
      const neighbour = currentBoard.columns[columnIndex + direction];
      if (!neighbour) return;

      moveTaskToStatus(taskId, neighbour.status);
    },
    [readBoard, moveTaskToStatus],
  );

  const activeTask = board && activeTaskId ? (findTaskInBoard(board, activeTaskId)?.task ?? null) : null;

  return {
    sensors,
    collisionDetection: closestCorners,
    activeTask,
    activeTaskId,
    onDragStart,
    onDragOver,
    onDragEnd,
    onDragCancel,
    moveTaskToStatus,
    moveTaskRelative,
  };
}
