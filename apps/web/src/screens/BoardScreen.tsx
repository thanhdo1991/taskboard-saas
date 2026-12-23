import AddIcon from '@mui/icons-material/Add';
import { Button, Chip } from '@mui/material';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import type { TaskStatus } from '@ttb/shared';
import { BoardView } from '@/components/board/BoardView';
import { FilterBar } from '@/components/board/FilterBar';
import { TaskDrawer } from '@/components/task/TaskDrawer';
import { useBoard } from '@/hooks/useBoard';
import { useBoardFilters } from '@/hooks/useBoardFilters';
import { usePermissions } from '@/hooks/usePermissions';
import { useProject } from '@/hooks/useProjects';
import { useTaskMutations } from '@/hooks/useTaskMutations';

/**
 * S9 — the board. Filters and the open task live in the URL (§5.1):
 * `/w/acme/projects/<id>/board?assignee=…&priority=HIGH&labels=…&due=overdue&task=<uuid>`.
 */
export function BoardScreen(): JSX.Element {
  const { t } = useTranslation();
  const { projectId = '' } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const filtersApi = useBoardFilters();
  const [newTaskSignal, setNewTaskSignal] = useState(0);

  const { board, isLoading, isError, refetch, loadMoreColumn, loadingColumn } = useBoard(
    projectId,
    filtersApi.filters,
  );
  const { data: projectDetail } = useProject(projectId);
  const permissions = usePermissions();
  const { createTask, deleteTask } = useTaskMutations(projectId);
  const createTaskMutate = createTask.mutate;
  const deleteTaskMutate = deleteTask.mutate;

  const openTaskId = searchParams.get('task');

  const openTask = useCallback(
    (taskId: string) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set('task', taskId);
          return next;
        },
        { replace: false },
      );
    },
    [setSearchParams],
  );

  const closeTask = useCallback(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('task');
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const archived = Boolean(projectDetail?.project.archivedAt);
  const canMove = permissions.can('task:move') && !archived;
  const canCreate = permissions.can('task:create') && !archived;
  const canDelete = permissions.can('task:delete') && !archived;
  const readOnly = permissions.isViewer || archived;

  const totalCount = board?.columns.reduce((sum, column) => sum + column.count, 0) ?? 0;
  const creatingStatus = createTask.isPending ? (createTask.variables?.status ?? null) : null;

  const handleDeleteTask = useCallback(
    (taskId: string): void => {
      deleteTaskMutate(
        { taskId },
        {
          onSuccess: () => {
            if (openTaskId === taskId) closeTask();
          },
        },
      );
    },
    [deleteTaskMutate, openTaskId, closeTask],
  );

  const handleLoadMore = useCallback(
    (status: TaskStatus): void => {
      void loadMoreColumn(status);
    },
    [loadMoreColumn],
  );

  const handleCreateTask = useCallback(
    (status: TaskStatus, title: string): void => {
      createTaskMutate({ title, status });
    },
    [createTaskMutate],
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <div className="flex items-center gap-2">
          <h1 className="m-0 text-xl font-semibold text-ink">
            {board?.projectName ?? projectDetail?.project.name ?? t('screen.board.title')}
          </h1>
          {archived ? <Chip size="small" label={t('component.projectCard.archived')} /> : null}
        </div>
        {canCreate ? (
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setNewTaskSignal((value) => value + 1)}
            data-testid="board-new-task"
          >
            {t('screen.board.newTask')}
          </Button>
        ) : null}
      </header>

      {readOnly ? (
        <div
          role="status"
          className="mx-4 mt-3 rounded-md bg-state-warning-tint px-3 py-2 text-sm text-state-warning"
          data-testid="board-readonly-banner"
        >
          {archived ? t('screen.board.archivedBanner') : t('screen.board.viewerBanner')}
        </div>
      ) : null}

      <FilterBar resultCount={totalCount} />

      <div className="min-h-0 flex-1 overflow-hidden">
        <BoardView
          board={board}
          projectId={projectId}
          filters={filtersApi.filters}
          isLoading={isLoading}
          isError={isError}
          onRetry={refetch}
          canMove={canMove}
          canCreate={canCreate}
          canDelete={canDelete}
          hasFilters={filtersApi.hasFilters}
          onClearFilters={filtersApi.clearAll}
          loadingColumn={loadingColumn}
          creatingStatus={creatingStatus}
          newTaskSignal={newTaskSignal}
          onOpenTask={openTask}
          onLoadMore={handleLoadMore}
          onCreateTask={handleCreateTask}
          onDeleteTask={handleDeleteTask}
        />
      </div>

      <TaskDrawer taskId={openTaskId} projectId={projectId} onClose={closeTask} />
    </div>
  );
}
