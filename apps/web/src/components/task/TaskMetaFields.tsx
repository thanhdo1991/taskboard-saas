import { MenuItem, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { TaskDto, TaskPriority, TaskStatus, UpdateTaskInput, UserSummary } from '@ttb/shared';
import { TASK_PRIORITIES, TASK_STATUSES } from '@ttb/shared';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useMembers } from '@/hooks/useMembers';
import { useTaskMutations } from '@/hooks/useTaskMutations';

/**
 * T-31 — status / assignee / priority / due date, all optimistic (§5.4).
 * Status goes through the **move** endpoint (it changes the column), the rest are field
 * patches. Every control is disabled for a Viewer.
 */
export interface TaskMetaFieldsProps {
  task: TaskDto;
  projectId: string;
  canEdit: boolean;
}

export function TaskMetaFields({ task, projectId, canEdit }: TaskMetaFieldsProps): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId } = useWorkspace();
  const { data: members = [] } = useMembers(workspaceId);
  const { patchField, moveTask } = useTaskMutations(projectId);

  const patch = (input: UpdateTaskInput, optimistic: Partial<TaskDto>): void => {
    patchField.mutate({ taskId: task.id, input, patch: optimistic });
  };

  const changeStatus = (status: TaskStatus): void => {
    // No neighbours: the card lands at the end of the target column.
    moveTask.mutate({ taskId: task.id, status, beforeTaskId: null, afterTaskId: null });
  };

  const changeAssignee = (userId: string): void => {
    const member = members.find((candidate) => candidate.userId === userId);
    const assignees: UserSummary[] = member
      ? [{ id: member.userId, displayName: member.displayName, avatarColor: member.avatarColor }]
      : [];
    patch({ assigneeId: member ? member.userId : null }, { assignees });
  };

  const currentAssigneeId = task.assignees[0]?.id ?? '';

  return (
    <div className="grid grid-cols-2 gap-3">
      <TextField
        select
        label={t('component.taskDrawer.status')}
        value={task.status}
        onChange={(event) => changeStatus(event.target.value as TaskStatus)}
        disabled={!canEdit}
        fullWidth
        data-testid="task-status-field"
      >
        {TASK_STATUSES.map((status) => (
          <MenuItem key={status} value={status}>
            {t(`common.status.${status}`)}
          </MenuItem>
        ))}
      </TextField>

      <TextField
        select
        label={t('component.taskDrawer.assignee')}
        value={currentAssigneeId}
        onChange={(event) => changeAssignee(event.target.value)}
        disabled={!canEdit}
        fullWidth
        data-testid="task-assignee-field"
      >
        <MenuItem value="">{t('common.unassigned')}</MenuItem>
        {members.map((member) => (
          <MenuItem key={member.userId} value={member.userId}>
            {member.displayName}
          </MenuItem>
        ))}
      </TextField>

      <TextField
        select
        label={t('component.taskDrawer.priority')}
        value={task.priority}
        onChange={(event) =>
          patch({ priority: event.target.value as TaskPriority }, { priority: event.target.value as TaskPriority })
        }
        disabled={!canEdit}
        fullWidth
        data-testid="task-priority-field"
      >
        {TASK_PRIORITIES.map((priority) => (
          <MenuItem key={priority} value={priority}>
            {t(`common.priority.${priority}`)}
          </MenuItem>
        ))}
      </TextField>

      <TextField
        type="date"
        label={t('component.taskDrawer.dueDate')}
        value={task.dueDate ?? ''}
        onChange={(event) => {
          const next = event.target.value === '' ? null : event.target.value;
          patch({ dueDate: next }, { dueDate: next });
        }}
        disabled={!canEdit}
        fullWidth
        InputLabelProps={{ shrink: true }}
        data-testid="task-due-field"
      />
    </div>
  );
}
