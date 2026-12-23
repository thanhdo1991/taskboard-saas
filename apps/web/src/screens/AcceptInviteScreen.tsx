import { Alert, Button, CircularProgress } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { errorMessageKey, isApiError } from '@/api/client';
import { RoleChip } from '@/components/common/Chips';
import { useAuth } from '@/contexts/AuthContext';
import { useAcceptInvite, useInvitePreview } from '@/hooks/useMembers';

/**
 * S4 — FR-05. The token resolves to one of four states; the screen renders each of them, and
 * an unauthenticated visitor gets inline sign-in / sign-up links that come back here.
 */
export function AcceptInviteScreen(): JSX.Element {
  const { token } = useParams<{ token: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const preview = useInvitePreview(token);
  const accept = useAcceptInvite(token);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const invitePath = `/invites/${token ?? ''}`;

  const handleAccept = (): void => {
    setAcceptError(null);
    accept.mutate(undefined, {
      onSuccess: (result) => {
        navigate(`/w/${result.workspace.slug}/projects`, { replace: true });
      },
      onError: (error) => {
        setAcceptError(t(errorMessageKey(error)));
      },
    });
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-md rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xl font-semibold text-ink">{t('screen.acceptInvite.title')}</h1>

        {preview.isLoading ? (
          <div className="mt-4 flex items-center gap-2" role="status" aria-busy="true">
            <CircularProgress size={18} aria-hidden="true" />
            <span className="text-sm text-ink-muted">{t('common.loading')}</span>
          </div>
        ) : null}

        {preview.isError ? (
          <div className="mt-4 flex flex-col gap-3">
            <Alert severity="warning" role="alert">
              {isApiError(preview.error) && preview.error.status === 404
                ? t('screen.acceptInvite.notFound')
                : t('screen.acceptInvite.invalidHeading')}
            </Alert>
            <p className="m-0 text-md text-ink-muted">{t('screen.acceptInvite.invalidBody')}</p>
            <Button component={Link} to="/" variant="contained">
              {t('screen.acceptInvite.backToDashboard')}
            </Button>
          </div>
        ) : null}

        {preview.data && preview.data.state !== 'VALID' ? (
          <div className="mt-4 flex flex-col gap-3" data-testid="invite-invalid">
            <Alert severity="warning" role="alert">
              {preview.data.state === 'EXPIRED'
                ? t('screen.acceptInvite.expiredHeading')
                : preview.data.state === 'USED'
                  ? t('screen.acceptInvite.usedHeading')
                  : t('screen.acceptInvite.revokedHeading')}
            </Alert>
            <p className="m-0 text-md text-ink-muted">{t('screen.acceptInvite.invalidBody')}</p>
            <Button component={Link} to="/" variant="contained">
              {t('screen.acceptInvite.backToDashboard')}
            </Button>
          </div>
        ) : null}

        {preview.data && preview.data.state === 'VALID' ? (
          <div className="mt-4 flex flex-col gap-4" data-testid="invite-valid">
            <p className="m-0 text-lg font-semibold text-ink">
              {t('screen.acceptInvite.validHeading', {
                inviter: preview.data.inviterName ?? t('common.unknown'),
                workspace: preview.data.workspaceName ?? '',
              })}
            </p>
            <p className="m-0 flex items-center gap-2 text-md text-ink-muted">
              {preview.data.role ? (
                <>
                  <span>{t('screen.acceptInvite.validBody')}</span>
                  <RoleChip role={preview.data.role} />
                </>
              ) : null}
            </p>

            {acceptError ? (
              <Alert severity="error" role="alert">
                {acceptError}
              </Alert>
            ) : null}

            {isAuthenticated ? (
              <>
                {preview.data.email && user?.email !== preview.data.email ? (
                  <Alert severity="info">
                    {t('screen.acceptInvite.emailMismatch', { email: preview.data.email })}
                  </Alert>
                ) : null}
                <Button
                  variant="contained"
                  onClick={handleAccept}
                  disabled={accept.isPending}
                  data-testid="invite-accept"
                >
                  {accept.isPending ? t('screen.acceptInvite.joining') : t('screen.acceptInvite.join')}
                </Button>
              </>
            ) : (
              <>
                <Button
                  component={Link}
                  to={`/signin?next=${encodeURIComponent(invitePath)}`}
                  variant="contained"
                >
                  {t('screen.acceptInvite.signInPrompt')}
                </Button>
                <Button
                  component={Link}
                  to={`/signup?next=${encodeURIComponent(invitePath)}`}
                  variant="outlined"
                >
                  {t('screen.acceptInvite.signUpPrompt')}
                </Button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
