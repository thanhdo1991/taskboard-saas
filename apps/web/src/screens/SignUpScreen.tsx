import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { signUpSchema, type SignUpInput } from '@ttb/shared';
import { errorMessageKey, isApiError } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { safeNextPath } from '@/lib/navigation';

/**
 * S2 — FR-01. Success issues the session cookie, so the user lands on
 * `/onboarding/workspace` — or back on the invite they came from (`?next=`, FR-05).
 */
export function SignUpScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signUp } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { email: '', password: '', displayName: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signUp({
        email: values.email,
        password: values.password,
        ...(values.displayName ? { displayName: values.displayName } : {}),
      });
      navigate(safeNextPath(searchParams.get('next')) ?? '/onboarding/workspace', { replace: true });
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
          for (const issue of error.issues) {
            setError(issue.path as keyof SignUpInput, { message: issue.message });
          }
          return;
        }
        if (error.code === 'EMAIL_TAKEN') {
          setError('email', { message: t('error.EMAIL_TAKEN') });
        }
      }
      setFormError(t(errorMessageKey(error)));
    }
  });

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.signUp.title')}</h1>
        <p className="mb-5 mt-1 text-md text-ink-muted">{t('screen.signUp.subtitle')}</p>

        {formError ? (
          <Alert severity="error" className="mb-3" role="alert">
            {formError}
          </Alert>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <TextField
            label={t('screen.signUp.email')}
            type="email"
            autoComplete="email"
            fullWidth
            error={Boolean(errors.email)}
            helperText={errors.email?.message}
            {...register('email')}
          />
          <TextField
            label={t('screen.signUp.displayName')}
            autoComplete="name"
            fullWidth
            error={Boolean(errors.displayName)}
            helperText={errors.displayName?.message ?? t('screen.signUp.displayNameHint')}
            {...register('displayName')}
          />
          <TextField
            label={t('screen.signUp.password')}
            type="password"
            autoComplete="new-password"
            fullWidth
            error={Boolean(errors.password)}
            helperText={errors.password?.message ?? t('screen.signUp.passwordHint')}
            {...register('password')}
          />
          <Button type="submit" variant="contained" disabled={isSubmitting} data-testid="signup-submit">
            {isSubmitting ? t('screen.signUp.pending') : t('screen.signUp.submit')}
          </Button>
        </form>

        <p className="mb-0 mt-4 text-sm text-ink-muted">
          {t('screen.signUp.haveAccount')}{' '}
          <Link to="/signin" className="text-brand-dark focus-ring">
            {t('screen.signUp.goToSignIn')}
          </Link>
        </p>
      </div>
    </main>
  );
}
