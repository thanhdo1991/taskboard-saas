import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { UpdateWorkspaceInput } from '@ttb/shared';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { TableSkeleton } from '@/components/common/Skeletons';
import { WorkspaceGeneral } from '@/components/settings/WorkspaceGeneral';
import { usePermissions } from '@/hooks/usePermissions';
import { useDeleteWorkspace, useUpdateWorkspace, useWorkspaceDetail } from '@/hooks/useWorkspaces';
import { useWorkspace } from '@/contexts/WorkspaceContext';

/** S13 — Owner only (route guard `RequireWorkspace('owner')`). */
export function WorkspaceGeneralScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { workspaceId } = useWorkspace();
  const permissions = usePermissions();

  const { data, isLoading, isError, refetch } = useWorkspaceDetail(workspaceId);
  const update = useUpdateWorkspace(workspaceId);
  const remove = useDeleteWorkspace(workspaceId);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<number | null>(null);

  const handleSave = (values: UpdateWorkspaceInput): void => {
    update.mutate(values, {
      onSuccess: () => {
        setSaved(true);
        if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
        savedTimer.current = window.setTimeout(() => setSaved(false), 1500);
      },
    });
  };

  return (
    <div className="flex flex-col gap-6 p-6">
      <header>
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.general.title')}</h1>
        <p className="m-0 mt-1 text-md text-ink-muted">{t('screen.general.subtitle')}</p>
      </header>

      {isLoading ? <TableSkeleton rows={3} /> : null}
      {isError ? (
        <ErrorPanel message={t('screen.general.loadError')} onRetry={() => void refetch()} />
      ) : null}

      {data ? (
        <WorkspaceGeneral
          workspace={data.workspace}
          canEdit={permissions.can('workspace:update')}
          pending={update.isPending}
          saved={saved}
          deleting={remove.isPending}
          onSave={handleSave}
          onDelete={(confirmName) => {
            remove.mutate(confirmName, {
              onSuccess: () => navigate('/', { replace: true }),
            });
          }}
        />
      ) : null}
    </div>
  );
}
