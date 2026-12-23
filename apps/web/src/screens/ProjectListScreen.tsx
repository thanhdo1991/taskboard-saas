import { Button } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CreateProjectInput, ProjectDto } from '@ttb/shared';
import { LabelManager } from '@/components/labels/LabelManager';
import { ProjectDialog } from '@/components/projects/ProjectDialog';
import { ProjectGrid } from '@/components/projects/ProjectGrid';
import { usePermissions } from '@/hooks/usePermissions';
import { useProjectMutations, useProjects } from '@/hooks/useProjects';
import { useWorkspace } from '@/contexts/WorkspaceContext';

/**
 * S7 — FR-08. The project list: task/done counts per card, an archived toggle, and the
 * create/edit dialog. Admin+ can also open the workspace label manager from here (FR-15).
 */
export function ProjectListScreen(): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId, workspaceName } = useWorkspace();
  const permissions = usePermissions();

  const [includeArchived, setIncludeArchived] = useState(false);
  const [dialog, setDialog] = useState<{ mode: 'create' | 'edit'; project: ProjectDto | null } | null>(
    null,
  );
  const [labelsOpen, setLabelsOpen] = useState(false);

  const { data: projects = [], isLoading, isError, refetch } = useProjects(workspaceId, includeArchived);
  const { createProject, updateProject, setArchived } = useProjectMutations(workspaceId);

  const handleSubmit = (values: CreateProjectInput): void => {
    if (dialog?.mode === 'edit' && dialog.project) {
      updateProject.mutate(
        {
          projectId: dialog.project.id,
          input: {
            name: values.name,
            description: values.description ?? null,
            color: values.color,
          },
        },
        { onSuccess: () => setDialog(null) },
      );
      return;
    }
    createProject.mutate(values, { onSuccess: () => setDialog(null) });
  };

  const pending = createProject.isPending || updateProject.isPending;

  return (
    <div className="flex flex-col gap-4 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.projects.title')}</h1>
          <p className="m-0 mt-1 text-md text-ink-muted">
            {workspaceName} — {t('screen.projects.subtitle')}
          </p>
        </div>
        {permissions.can('label:manage') ? (
          <Button variant="outlined" onClick={() => setLabelsOpen(true)} data-testid="manage-labels-button">
            {t('component.labelManager.title')}
          </Button>
        ) : null}
      </header>

      <ProjectGrid
        projects={projects}
        isLoading={isLoading}
        isError={isError}
        onRetry={() => void refetch()}
        includeArchived={includeArchived}
        onToggleArchived={setIncludeArchived}
        canCreate={permissions.can('project:create')}
        canEdit={permissions.can('project:update')}
        onCreate={() => setDialog({ mode: 'create', project: null })}
        onEdit={(project) => setDialog({ mode: 'edit', project })}
        onArchive={(project, archived) => setArchived.mutate({ projectId: project.id, archived })}
      />

      <ProjectDialog
        open={dialog !== null}
        mode={dialog?.mode ?? 'create'}
        project={dialog?.project ?? null}
        pending={pending}
        onSubmit={handleSubmit}
        onClose={() => setDialog(null)}
      />

      {permissions.can('label:manage') ? (
        <LabelManager open={labelsOpen} onClose={() => setLabelsOpen(false)} />
      ) : null}
    </div>
  );
}
