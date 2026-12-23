import { CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SEARCH_MIN, TASK_STATUS_LABELS } from '@ttb/shared';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useTaskSearch } from '@/hooks/useSearch';

/**
 * S16 — FR-18. The query comes from `?q=`, so results survive a refresh and a shared link
 * works. Each row opens the task drawer **in context**: the board of its project with `?task=`.
 */
export function SearchScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { workspaceId, slug } = useWorkspace();
  const [searchParams] = useSearchParams();

  const query = (searchParams.get('q') ?? '').trim();
  const isTooShort = query.length > 0 && query.length < SEARCH_MIN;
  const { data: results = [], isLoading, isError, refetch } = useTaskSearch(workspaceId, query);

  const openResult = (projectId: string, taskId: string): void => {
    navigate(`/w/${slug}/projects/${projectId}/board?task=${taskId}`);
  };

  return (
    <div className="flex flex-col gap-4 p-6">
      <header>
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.search.title')}</h1>
        <p className="m-0 mt-1 text-md text-ink-muted">{t('screen.search.hint')}</p>
      </header>

      {query.length === 0 ? (
        <EmptyState title={t('screen.search.title')} description={t('screen.search.start')} />
      ) : null}

      {isTooShort ? <p className="m-0 text-md text-ink-muted">{t('screen.search.tooShort')}</p> : null}

      {isLoading && query.length >= SEARCH_MIN ? (
        <div className="flex items-center gap-2" role="status" aria-busy="true">
          <CircularProgress size={18} aria-hidden="true" />
          <span className="text-sm text-ink-muted">{t('common.loading')}</span>
        </div>
      ) : null}

      {isError ? <ErrorPanel message={t('screen.search.loadError')} onRetry={() => void refetch()} /> : null}

      {!isLoading && !isError && query.length >= SEARCH_MIN ? (
        <>
          <p className="m-0 text-sm text-ink-muted" aria-live="polite" data-testid="search-count">
            {t('screen.search.resultsCount', { count: results.length })}
          </p>
          {results.length === 0 ? (
            <EmptyState title={t('screen.search.noResults', { query })} />
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="search-results">
              {results.map((result) => (
                <li key={result.id}>
                  <button
                    type="button"
                    className="ttb-focusable flex w-full flex-wrap items-center gap-3 rounded-lg border border-surface-border bg-surface-paper px-3 py-2 text-left hover:bg-surface-column"
                    onClick={() => openResult(result.projectId, result.id)}
                    data-testid={`search-result-${result.id}`}
                  >
                    <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
                      {result.key}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-md text-ink">{result.title}</span>
                    <span className="text-sm text-ink-muted">{result.projectName}</span>
                    <span className="text-xs text-ink-subtle">
                      {t(`common.status.${result.status}`, {
                        defaultValue: TASK_STATUS_LABELS[result.status],
                      })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
