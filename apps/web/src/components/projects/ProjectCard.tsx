import MoreVertIcon from '@mui/icons-material/MoreVert';
import { Button, Chip, IconButton, Menu, MenuItem } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { ProjectDto } from '@ttb/shared';
import { THEME_TOKENS } from '@ttb/shared';
import { useWorkspace } from '@/contexts/WorkspaceContext';

/** T-26 — one project: colour dot, name, description, taskCount/doneCount, archived badge. */
export interface ProjectCardProps {
  project: ProjectDto;
  canEdit: boolean;
  onEdit: (project: ProjectDto) => void;
  onArchive: (project: ProjectDto, archived: boolean) => void;
}

export function ProjectCard({ project, canEdit, onEdit, onArchive }: ProjectCardProps): JSX.Element {
  const { t } = useTranslation();
  const { slug } = useWorkspace();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const token = THEME_TOKENS.palette[project.color];
  const boardPath = `/w/${slug}/projects/${project.id}/board`;

  return (
    <article
      className="flex flex-col gap-2 rounded-xl border border-surface-border bg-surface-paper p-4"
      data-testid={`project-card-${project.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="inline-block h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: token.main }}
          />
          <h3 className="m-0 truncate text-md font-semibold text-ink">
            <Link to={boardPath} className="text-ink no-underline focus-ring">
              {project.name}
            </Link>
          </h3>
        </div>
        {canEdit ? (
          <>
            <IconButton
              size="small"
              aria-label={t('component.projectCard.menu', { name: project.name })}
              aria-haspopup="menu"
              aria-expanded={anchor !== null}
              onClick={(event) => setAnchor(event.currentTarget)}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
            <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
              <MenuItem
                onClick={() => {
                  setAnchor(null);
                  onEdit(project);
                }}
              >
                {t('component.projectCard.edit')}
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setAnchor(null);
                  onArchive(project, project.archivedAt === null);
                }}
              >
                {project.archivedAt === null
                  ? t('component.projectCard.archive')
                  : t('component.projectCard.restore')}
              </MenuItem>
            </Menu>
          </>
        ) : null}
      </div>

      {project.description ? (
        <p className="ttb-clamp-2 m-0 text-sm text-ink-muted">{project.description}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
        <span>{t('common.doneOf', { done: project.doneCount, total: project.taskCount })}</span>
        {project.archivedAt ? (
          <Chip size="small" label={t('component.projectCard.archived')} />
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-ink-subtle">
          {t('component.projectCard.keyPrefix', { prefix: project.keyPrefix })}
        </span>
        <Button size="small" component={Link} to={boardPath}>
          {t('component.projectCard.open')}
        </Button>
      </div>
    </article>
  );
}
