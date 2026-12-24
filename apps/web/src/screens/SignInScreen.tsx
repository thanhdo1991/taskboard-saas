import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { signInSchema, type SignInInput } from '@ttb/shared';
import { errorMessageKey, isApiError } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { resolveHomePath, safeNextPath } from '@/lib/navigation';

/**
 * S1 — FR-02. The shared `signInSchema` validates on both sides. A wrong password always
 * shows the one generic message (`INVALID_CREDENTIALS`); the 6th attempt shows the lockout
 * notice with the minutes from `Retry-After`.
 */
export function SignInScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signIn } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [lockedMinutes, setLockedMinutes] = useState<number | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setLockedMinutes(null);
    try {
      const payload = await signIn(values);
      const next =
        safeNextPath(searchParams.get('next')) ??
        resolveHomePath(payload.memberships, payload.lastWorkspaceId);
      navigate(next, { replace: true });
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
          for (const issue of error.issues) {
            setError(issue.path as keyof SignInInput, { message: issue.message });
          }
          return;
        }
        if (error.code === 'AUTH_LOCKED') {
          setLockedMinutes(Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60)));
        }
      }
      setFormError(t(errorMessageKey(error)));
    }
  });

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.signIn.title')}</h1>
        <p className="mb-5 mt-1 text-md text-ink-muted">{t('screen.signIn.subtitle')}</p>

        {searchParams.get('reset') === '1' ? (
          <Alert severity="success" className="mb-3" role="status">
            {t('screen.signIn.resetSuccess')}
          </Alert>
        ) : null}

        {formError ? (
          <Alert severity="error" className="mb-3" role="alert">
            {formError}
            {lockedMinutes !== null ? (
              <span className="ml-1">{t('screen.signIn.lockedDetail', { minutes: lockedMinutes })}</span>
            ) : null}
          </Alert>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <TextField
            label={t('screen.signIn.email')}
            type="email"
            autoComplete="email"
            fullWidth
            error={Boolean(errors.email)}
            helperText={errors.email?.message}
            {...register('email')}
          />
          <TextField
            label={t('screen.signIn.password')}
            type="password"
            autoComplete="current-password"
            fullWidth
            error={Boolean(errors.password)}
            helperText={errors.password?.message}
            {...register('password')}
          />
          <Button type="submit" variant="contained" disabled={isSubmitting} data-testid="signin-submit">
            {isSubmitting ? t('screen.signIn.pending') : t('screen.signIn.submit')}
          </Button>
        </form>

        <p className="mb-0 mt-3 text-sm">
          <Link to="/forgot-password" className="text-brand-dark focus-ring">
            {t('screen.signIn.forgotPassword')}
          </Link>
        </p>

        <p className="mb-0 mt-2 text-sm text-ink-muted">
          {t('screen.signIn.noAccount')}{' '}
          <Link to="/signup" className="text-brand-dark focus-ring">
            {t('screen.signIn.goToSignUp')}
          </Link>
        </p>
      </div>
    </main>
  );
}
