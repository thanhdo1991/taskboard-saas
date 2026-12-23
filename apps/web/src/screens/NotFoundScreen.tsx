import { Button, CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { resolveHomePath } from '@/lib/navigation';

/**
 * The single "not found" page that every 403 and 404 from the API collapses into
 * (§5.1, PRD global states). A non-member of a workspace sees this — never a 403 page.
 */
export function NotFoundScreen(): JSX.Element {
  const { t } = useTranslation();
  const { isAuthenticated, memberships, lastWorkspaceId } = useAuth();
  const home = isAuthenticated ? resolveHomePath(memberships, lastWorkspaceId) : '/signin';

  return (
    <main className="flex h-full min-h-screen items-center justify-center bg-surface-page p-8">
      <div className="max-w-md text-center">
        <p className="m-0 text-xxl font-bold text-ink">404</p>
        <h1 className="mt-2 text-xl font-semibold text-ink">{t('screen.notFound.title')}</h1>
        <p className="mb-6 mt-2 text-md text-ink-muted">{t('screen.notFound.body')}</p>
        <Button component={Link} to={home} variant="contained">
          {t('screen.notFound.cta')}
        </Button>
      </div>
    </main>
  );
}

/** Shared full-page spinner used by the route guards while `['me']` bootstraps. */
export function FullPageLoader(): JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      className="flex h-full min-h-screen items-center justify-center"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <CircularProgress size={28} aria-hidden="true" />
      <span className="ttb-sr-only">{t('common.loading')}</span>
    </div>
  );
}
