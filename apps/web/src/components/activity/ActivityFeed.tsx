import { Button, Skeleton } from '@mui/material';
import { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { errorMessageKey } from '@/api/client';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { useToast } from '@/contexts/ToastContext';
import { useWorkspaceOptional } from '@/contexts/WorkspaceContext';
import { useActivity } from '@/hooks/useActivity';
import { useWorkspaceLabels } from '@/hooks/useLabels';
import { useMembers } from '@/hooks/useMembers';
import type { ActivityLookups } from '@/lib/activitySentence';
import { ActivityItem } from './ActivityItem';

export interface ActivityFeedProps {
  scope: 'task' | 'project';
  id: string;
  onOpenTask?: (taskId: string) => void;
}

/**
 * FR-26 — reusable activity feed for the S10 task drawer (`scope="task"`, bounded scroll
 * box) and the S9 project Activity panel (`scope="project"`, `onOpenTask` for live tasks).
 * Never wrapped in an `aria-live` region (NFR-03).
 */
export function ActivityFeed({ scope, id, onOpenTask }: ActivityFeedProps): JSX.Element {
  const { t } = useTranslation();
  const { enqueue } = useToast();
  const headingId = useId();
  const workspaceId = useWorkspaceOptional()?.workspaceId ?? '';

  const { data: membersData } = useMembers(workspaceId);
  const { data: labelsData } = useWorkspaceLabels(workspaceId);
  const lookups = useMemo<ActivityLookups>(
    () => ({
      memberNames: new Map((membersData ?? []).map((m) => [m.userId, m.displayName])),
      labelNames: new Map((labelsData ?? []).map((l) => [l.id, l.name])),
    }),
    [membersData, labelsData],
  );

  const { items, isLoading, isError, hasMore, isLoadingMore, loadMore, refetch } = useActivity(
    scope,
    id,
  );

  const handleLoadMore = async (): Promise<void> => {
    const result = await loadMore();
    if (result.isError) {
      enqueue({ severity: 'error', message: t(errorMessageKey(result.error)) });
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h3 id={headingId} className="m-0 text-md font-semibold text-ink">
        {t('component.activity.title')}
      </h3>

      {isLoading && items.length === 0 ? (
        <div aria-busy="true" className="flex flex-col gap-2" data-testid="activity-loading">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} variant="text" height={28} />
          ))}
        </div>
      ) : null}

      {isError && items.length === 0 ? (
        <ErrorPanel compact onRetry={() => void refetch()} />
      ) : null}

      {!isLoading && !isError && items.length === 0 ? (
        <p className="m-0 text-sm text-ink-subtle" data-testid="activity-empty">
          {t('component.activity.empty')}
        </p>
      ) : null}

      {isError && items.length > 0 ? (
        <ErrorPanel compact onRetry={() => void refetch()} />
      ) : null}

      {items.length > 0 ? (
        <div className={scope === 'task' ? 'max-h-72 overflow-y-auto column-scroll pr-1' : ''}>
          <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="activity-list">
            {items.map((entry) => (
              <ActivityItem
                key={entry.id}
                entry={entry}
                lookups={lookups}
                onOpenTask={onOpenTask}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {hasMore ? (
        <Button
          size="small"
          onClick={() => void handleLoadMore()}
          disabled={isLoadingMore}
          data-testid="activity-load-more"
        >
          {isLoadingMore ? t('common.loadingMore') : t('component.activity.loadMore')}
        </Button>
      ) : null}
    </section>
  );
}
