import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { passwordSchema } from '@ttb/shared';
import { resetPassword } from '@/api/auth.api';
import { errorMessageKey, isApiError } from '@/api/client';

/**
 * S3 (part 2) — FR-22. The token rides in the query string (the API never puts it in a
 * cookie). A missing token, an unknown/used/expired token (`RESET_TOKEN_INVALID`) and a
 * successful reset are the only three outcomes; the middle one always offers a fresh request.
 */

interface ResetFormValues {
  password: string;
  confirm: string;
}

export function ResetPasswordScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') ?? '').trim();

  const [invalid, setInvalid] = useState<boolean>(token.length === 0);
  const [formError, setFormError] = useState<string | null>(null);

  const schema = useMemo(
    () =>
      z
        .object({
          password: passwordSchema,
          confirm: z.string().min(1, t('screen.resetPassword.mismatch')),
        })
        .refine((values) => values.password === values.confirm, {
          path: ['confirm'],
          message: t('screen.resetPassword.mismatch'),
        }),
    [t],
  );

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirm: '' },
  });

  const password = watch('password') ?? '';
  const confirm = watch('confirm') ?? '';
  const mismatched = confirm.length > 0 && password !== confirm;
  const empty = password.length === 0 || confirm.length === 0;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await resetPassword(token, values.password);
      navigate('/signin?reset=1', { replace: true });
    } catch (error) {
      if (isApiError(error)) {
        if (error.code === 'RESET_TOKEN_INVALID') {
          setInvalid(true);
          return;
        }
        if (error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
          for (const issue of error.issues) {
            if (issue.path === 'password' || issue.path === 'confirm') {
              setError(issue.path, { message: issue.message });
            }
          }
          return;
        }
        if (error.status === 429) {
          const minutes = Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60));
          setFormError(t('screen.resetPassword.tooMany', { minutes }));
          return;
        }
      }
      setFormError(t(errorMessageKey(error)));
    }
  });

  if (invalid) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
        <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
          <h1 className="m-0 text-xxl font-bold text-ink">
            {t('screen.resetPassword.invalidTitle')}
          </h1>
          <p className="mb-4 mt-1 text-md text-ink-muted">
            {t('screen.resetPassword.invalidBody')}
          </p>
          <Link to="/forgot-password" className="text-sm text-brand-dark focus-ring">
            {t('screen.resetPassword.requestNew')}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.resetPassword.title')}</h1>
        <p className="mb-5 mt-1 text-md text-ink-muted">{t('screen.resetPassword.subtitle')}</p>

        {formError ? (
          <Alert severity="error" className="mb-3" role="alert">
            {formError}
          </Alert>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <TextField
            label={t('screen.resetPassword.password')}
            id="reset-password-password"
            type="password"
            autoComplete="new-password"
            fullWidth
            error={Boolean(errors.password)}
            helperText={errors.password?.message ?? t('screen.signUp.passwordHint')}
            {...register('password')}
          />
          <TextField
            label={t('screen.resetPassword.confirm')}
            id="reset-password-confirm"
            type="password"
            autoComplete="new-password"
            fullWidth
            error={Boolean(errors.confirm) || mismatched}
            helperText={
              errors.confirm?.message ?? (mismatched ? t('screen.resetPassword.mismatch') : undefined)
            }
            {...register('confirm')}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={isSubmitting || empty || mismatched}
            data-testid="reset-submit"
          >
            {isSubmitting ? t('screen.resetPassword.pending') : t('screen.resetPassword.submit')}
          </Button>
        </form>

        <p className="mb-0 mt-4 text-sm text-ink-muted">
          <Link to="/forgot-password" className="text-brand-dark focus-ring">
            {t('screen.resetPassword.requestNew')}
          </Link>
        </p>
      </div>
    </main>
  );
}
