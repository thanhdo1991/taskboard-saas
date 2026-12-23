import { Button, FormControlLabel, Switch } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { ProjectDto } from '@ttb/shared';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { ProjectGridSkeleton } from '@/components/common/Skeletons';
import { ProjectCard } from './ProjectCard';

/** T-26 — responsive grid with the archived toggle, skeletons and the empty-state CTA. */
export interface ProjectGridProps {
  projects: ProjectDto[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  includeArchived: boolean;
  onToggleArchived: (value: boolean) => void;
  canCreate: boolean;
  canEdit: boolean;
  onCreate: () => void;
  onEdit: (project: ProjectDto) => void;
  onArchive: (project: ProjectDto, archived: boolean) => void;
}

export function ProjectGrid({
  projects,
  isLoading,
  isError,
  onRetry,
  includeArchived,
  onToggleArchived,
  canCreate,
  canEdit,
  onCreate,
  onEdit,
  onArchive,
}: ProjectGridProps): JSX.Element {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FormControlLabel
          control={
            <Switch
              checked={includeArchived}
              onChange={(event) => onToggleArchived(event.target.checked)}
              inputProps={{ 'aria-label': t('screen.projects.archivedToggle') }}
            />
          }
          label={t('screen.projects.archivedToggle')}
        />
        {canCreate ? (
          <Button variant="contained" onClick={onCreate} data-testid="new-project-button">
            {t('screen.projects.newProject')}
          </Button>
        ) : null}
      </div>

      {isLoading ? <ProjectGridSkeleton /> : null}

      {isError ? <ErrorPanel message={t('screen.projects.loadError')} onRetry={onRetry} /> : null}

      {!isLoading && !isError && projects.length === 0 ? (
        <EmptyState
          title={includeArchived ? t('screen.projects.archivedEmpty') : t('screen.projects.emptyTitle')}
          description={includeArchived ? undefined : t('screen.projects.emptyBody')}
          actionLabel={includeArchived || !canCreate ? undefined : t('screen.projects.emptyCta')}
          onAction={includeArchived || !canCreate ? undefined : onCreate}
        />
      ) : null}

      {!isLoading && !isError && projects.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="project-grid">
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              canEdit={canEdit}
              onEdit={onEdit}
              onArchive={onArchive}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
