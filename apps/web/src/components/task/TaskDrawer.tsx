import CloseIcon from '@mui/icons-material/Close';
import { Alert, Button, Divider, Drawer, IconButton } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DESC_MAX, titleSchema } from '@ttb/shared';
import { ActivityFeed } from '@/components/activity/ActivityFeed';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { DrawerSkeleton } from '@/components/common/Skeletons';
import { usePermissions } from '@/hooks/usePermissions';
import { useTask } from '@/hooks/useTask';
import { useTaskMutations } from '@/hooks/useTaskMutations';
import { CommentThread } from './CommentThread';
import { DeleteTaskDialog } from './DeleteTaskDialog';
import { InlineTextField } from './InlineTextField';
import { TaskLabelsField } from './TaskLabelsField';
import { TaskMetaFields } from './TaskMetaFields';

/**
 * T-31 — the task drawer (S10). MUI `Drawer` gives the focus trap and the focus restore to the
 * originating card; Esc closes it; focus moves to the title field when it opens.
 *
 * Editing is optimistic per field (§5.4): a rejected PATCH reverts the field, toasts the error
 * and puts the "Not saved" message next to the input.
 */

export interface TaskDrawerProps {
  taskId: string | null;
  projectId: string;
  onClose: () => void;
}

export function TaskDrawer({ taskId, projectId, onClose }: TaskDrawerProps): JSX.Element {
  const { t } = useTranslation();
  const { data: task, isLoading, isError, refetch } = useTask(taskId);
  const permissions = usePermissions();
  const { patchField, deleteTask } = useTaskMutations(projectId);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const canEdit = permissions.can('task:update');
  const canDelete = permissions.can('task:delete');
  const canComment = permissions.can('comment:create');

  useEffect(() => {
    if (!taskId) {
      setConfirmDelete(false);
      return undefined;
    }
    const timer = window.setTimeout(() => titleRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [taskId]);

  const saveTitle = async (next: string): Promise<void> => {
    if (!task) return;
    await patchField.mutateAsync({ taskId: task.id, input: { title: next }, patch: { title: next } });
  };

  const saveDescription = async (next: string): Promise<void> => {
    if (!task) return;
    await patchField.mutateAsync({
      taskId: task.id,
      input: { description: next },
      patch: { description: next },
    });
  };

  const handleDelete = (): void => {
    if (!task) return;
    deleteTask.mutate(
      { taskId: task.id },
      {
        onSuccess: () => {
          setConfirmDelete(false);
          onClose();
        },
      },
    );
  };

  return (
    <>
      <Drawer
        anchor="right"
        open={Boolean(taskId)}
        onClose={onClose}
        aria-labelledby="task-drawer-title"
        PaperProps={{ style: { width: 480, maxWidth: '100%' } }}
      >
        <div className="flex h-full flex-col">
          <header className="flex items-start justify-between gap-3 border-b border-surface-border px-5 py-4">
            <div className="min-w-0">
              <h2 id="task-drawer-title" className="m-0 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                {task?.key ?? t('component.taskDrawer.title')}
              </h2>
            </div>
            <IconButton
              aria-label={t('component.taskDrawer.close')}
              onClick={onClose}
              data-testid="task-drawer-close"
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </header>

          <div className="column-scroll flex-1 px-5 py-4">
            {isLoading && !task ? <DrawerSkeleton /> : null}

            {isError && !task ? (
              <ErrorPanel
                title={t('component.taskDrawer.loadError')}
                message={t('component.taskDrawer.loadError')}
                onRetry={() => void refetch()}
              />
            ) : null}

            {task ? (
              <div className="flex flex-col gap-4">
                {!canEdit ? (
                  <Alert severity="info" variant="outlined">
                    {t('component.taskDrawer.viewerNotice')}
                  </Alert>
                ) : null}

                <InlineTextField
                  label={t('component.inlineField.titleLabel')}
                  value={task.title}
                  onSave={saveTitle}
                  disabled={!canEdit}
                  maxLength={140}
                  inputRef={titleRef}
                  testId="task-title-field"
                  validate={(value) => {
                    const result = titleSchema.safeParse(value);
                    return result.success ? null : (result.error.issues[0]?.message ?? 'Invalid title');
                  }}
                />

                <InlineTextField
                  label={t('component.inlineField.descriptionLabel')}
                  value={task.description}
                  onSave={saveDescription}
                  disabled={!canEdit}
                  multiline
                  maxLength={DESC_MAX}
                  placeholder={t('component.taskDrawer.descriptionPlaceholder')}
                  testId="task-description-field"
                />

                <TaskMetaFields task={task} projectId={projectId} canEdit={canEdit} />

                <TaskLabelsField task={task} projectId={projectId} canEdit={canEdit} />

                <CommentThread taskId={task.id} canComment={canComment} />

                <Divider sx={{ my: 1 }} />

                <ActivityFeed scope="task" id={task.id} />

                {canDelete ? (
                  <div className="border-t border-surface-border pt-4">
                    <Button
                      variant="outlined"
                      color="error"
                      size="small"
                      onClick={() => setConfirmDelete(true)}
                      disabled={deleteTask.isPending}
                      data-testid="task-delete-button"
                    >
                      {t('component.taskDrawer.deleteTask')}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Drawer>

      <DeleteTaskDialog
        open={confirmDelete}
        taskKey={task?.key ?? ''}
        pending={deleteTask.isPending}
        onConfirm={handleDelete}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
