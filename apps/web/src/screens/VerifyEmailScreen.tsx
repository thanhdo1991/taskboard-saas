import { Alert, Button, CircularProgress } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { verifyEmail } from '@/api/auth.api';
import { errorMessageKey } from '@/api/client';
import { ME_QUERY_KEY, useAuth } from '@/contexts/AuthContext';

/**
 * FR-23 — `/verify-email?token=…`. **No route guard**: the link may be opened on another
 * device, where there is no session at all. The token is the only credential.
 *
 * The verification call fires exactly once (a ref guards React 18's StrictMode double-invoke).
 * When the verified account happens to be the signed-in user, `['me']` is invalidated so the
 * verification banner disappears immediately.
 */
export function VerifyEmailScreen(): JSX.Element {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useAuth();
  const token = (searchParams.get('token') ?? '').trim();

  const verify = useMutation({ mutationFn: (value: string) => verifyEmail(value) });
  const { mutate } = verify;
  const startedRef = useRef(false);

  useEffect(() => {
    if (token.length === 0 || startedRef.current) return;
    startedRef.current = true;
    mutate(token);
  }, [token, mutate]);

  const verifiedUser = verify.data?.user;
  useEffect(() => {
    if (!verifiedUser) return;
    if (user && verifiedUser.id === user.id) {
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    }
  }, [verifiedUser, user, queryClient]);

  const invalid = token.length === 0 || verify.isError;

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        {invalid ? (
          <>
            <h1 className="m-0 text-xxl font-bold text-ink" data-testid="verify-invalid">
              {t('screen.verifyEmail.invalidTitle')}
            </h1>
            <p className="mb-4 mt-1 text-md text-ink-muted">
              {t('screen.verifyEmail.invalidBody')}
            </p>
            <Link
              to={isAuthenticated ? '/' : '/signin'}
              className="text-sm text-brand-dark focus-ring"
              data-testid="verify-invalid-link"
            >
              {t('screen.verifyEmail.resend')}
            </Link>
          </>
        ) : verify.isPending || verify.isIdle ? (
          <div role="status" aria-busy="true" className="flex items-center gap-2">
            <CircularProgress size={16} aria-hidden="true" />
            <span className="text-md text-ink-muted">{t('screen.verifyEmail.pending')}</span>
          </div>
        ) : (
          <>
            <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.verifyEmail.title')}</h1>
            <Alert severity="success" className="my-3" role="status">
              {t('screen.verifyEmail.success')}
            </Alert>
            <Button
              component={Link}
              to={isAuthenticated ? '/' : '/signin'}
              variant="contained"
              fullWidth
              data-testid="verify-cta"
            >
              {isAuthenticated
                ? t('screen.verifyEmail.goToWorkspace')
                : t('screen.verifyEmail.signIn')}
            </Button>
          </>
        )}
        {verify.isError ? (
          <p className="mb-0 mt-3 text-xs text-ink-subtle" role="alert">
            {t(errorMessageKey(verify.error))}
          </p>
        ) : null}
      </div>
    </main>
  );
}
