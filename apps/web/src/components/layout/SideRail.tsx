import AddIcon from '@mui/icons-material/Add';
import { IconButton, Tooltip } from '@mui/material';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { NavLink, Link } from 'react-router-dom';
import { useProjects } from '@/hooks/useProjects';
import { usePermissions } from '@/hooks/usePermissions';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

/**
 * The `<nav>` rail: workspace switcher, project list, then the workspace-level links.
 * The project list is the same `['projects', wsId, false]` query the project screen uses, so
 * creating a project updates both.
 */

const linkClass = ({ isActive }: { isActive: boolean }): string =>
  clsx(
    'block truncate rounded-md px-2 py-1.5 text-sm no-underline focus-ring',
    isActive ? 'bg-brand-tint font-semibold text-brand-dark' : 'text-ink-muted hover:bg-surface-column',
  );

export function SideRail(): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId, workspaceName, slug } = useWorkspace();
  const { data: projects, isLoading } = useProjects(workspaceId, false);
  const permissions = usePermissions();

  return (
    <nav
      aria-label={t('a11y.mainNavigation')}
      className="flex w-rail shrink-0 flex-col gap-4 overflow-y-auto border-r border-surface-border bg-surface-paper px-3 py-4"
    >
      <div className="flex flex-col gap-2">
        <Link
          to={`/w/${slug}/projects`}
          className="truncate text-md font-semibold text-ink no-underline focus-ring"
        >
          {workspaceName}
        </Link>
        <WorkspaceSwitcher />
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-xs font-semibold uppercase tracking-wide text-ink-subtle">
            {t('component.sideRail.projects')}
          </h2>
          {permissions.can('project:create') ? (
            <Tooltip title={t('component.sideRail.newProject')}>
              <IconButton
                size="small"
                component={Link}
                to={`/w/${slug}/projects`}
                aria-label={t('component.sideRail.newProject')}
              >
                <AddIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : null}
        </div>
        {isLoading ? (
          <p className="m-0 px-2 text-sm text-ink-subtle">{t('common.loading')}</p>
        ) : projects && projects.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {projects.map((project) => (
              <li key={project.id}>
                <NavLink to={`/w/${slug}/projects/${project.id}/board`} className={linkClass}>
                  {project.name}
                </NavLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 px-2 text-sm text-ink-subtle">{t('component.sideRail.noProjects')}</p>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-0.5">
        <NavLink to={`/w/${slug}/search`} className={linkClass}>
          {t('component.sideRail.search')}
        </NavLink>
        <NavLink to={`/w/${slug}/settings/members`} className={linkClass}>
          {t('component.sideRail.members')}
        </NavLink>
        {permissions.isOwner ? (
          <NavLink to={`/w/${slug}/settings/general`} className={linkClass}>
            {t('component.sideRail.general')}
          </NavLink>
        ) : null}
        <NavLink to="/settings/profile" className={linkClass}>
          {t('component.sideRail.profile')}
        </NavLink>
      </div>
    </nav>
  );
}
