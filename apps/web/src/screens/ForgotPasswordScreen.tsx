import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@ttb/shared';
import { forgotPassword } from '@/api/auth.api';
import { errorMessageKey, isApiError } from '@/api/client';

/**
 * S3 (part 1) — FR-22. One labelled email field; the 202 response is deliberately identical
 * for known and unknown addresses, so the screen can only ever say "if that address exists,
 * we sent a link".
 *
 * In development the API may echo `devResetUrl` (D1). It is rendered inside a `role="note"`
 * block that explains why the link is on screen, and is simply absent in production.
 */
export function ForgotPasswordScreen(): JSX.Element {
  const { t } = useTranslation();
  const [sent, setSent] = useState<{ devResetUrl?: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const emailRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const email = watch('email') ?? '';

  const copyLink = async (url: string): Promise<void> => {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard) return;
    try {
      await clipboard.writeText(url);
      setCopied(true);
    } catch {
      // A blocked clipboard leaves the link selectable — nothing to report to the user.
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await forgotPassword(values.email);
      setSent({ ...(result.devResetUrl ? { devResetUrl: result.devResetUrl } : {}) });
    } catch (error) {
      if (isApiError(error) && error.status === 429) {
        const minutes = Math.max(1, Math.ceil((error.retryAfterSec ?? 60) / 60));
        setFormError(t('screen.forgotPassword.tooMany', { minutes }));
        return;
      }
      setFormError(t(errorMessageKey(error)));
    }
  });

  const { ref: emailFieldRef, ...emailFieldProps } = register('email');

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-sm rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.forgotPassword.title')}</h1>
        <p className="mb-5 mt-1 text-md text-ink-muted">{t('screen.forgotPassword.subtitle')}</p>

        {sent ? (
          <div className="flex flex-col gap-3" data-testid="forgot-sent">
            <Alert severity="success" role="status">
              {t('screen.forgotPassword.sent')}
            </Alert>
            {sent.devResetUrl ? (
              <div
                role="note"
                data-testid="forgot-dev-note"
                className="flex flex-col gap-2 rounded-lg border border-state-warning-tint bg-state-warning-tint p-3"
              >
                <p className="m-0 text-xs text-state-warning">
                  {t('screen.forgotPassword.devNote')}
                </p>
                <a
                  href={sent.devResetUrl}
                  data-testid="forgot-dev-link"
                  className="break-all text-sm text-brand-dark focus-ring"
                >
                  {sent.devResetUrl}
                </a>
                <Button
                  type="button"
                  size="small"
                  variant="outlined"
                  className="self-start"
                  onClick={() => void copyLink(sent.devResetUrl as string)}
                  data-testid="forgot-copy-link"
                >
                  {copied ? t('common.copied') : t('screen.forgotPassword.copyLink')}
                </Button>
              </div>
            ) : null}
            <p className="m-0 mt-2 text-sm text-ink-muted">
              <Link to="/signin" className="text-brand-dark focus-ring">
                {t('screen.forgotPassword.backToSignIn')}
              </Link>
            </p>
          </div>
        ) : (
          <>
            {formError ? (
              <Alert severity="error" className="mb-3" role="alert">
                {formError}
              </Alert>
            ) : null}

            <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
              <TextField
                label={t('screen.forgotPassword.email')}
                id="forgot-password-email"
                type="email"
                autoComplete="email"
                fullWidth
                error={Boolean(errors.email)}
                helperText={errors.email?.message}
                inputProps={{
                  'aria-describedby': errors.email ? 'forgot-password-email-helper-text' : undefined,
                }}
                inputRef={(node: HTMLInputElement | null) => {
                  emailFieldRef(node);
                  emailRef.current = node;
                }}
                {...emailFieldProps}
              />
              <Button
                type="submit"
                variant="contained"
                disabled={isSubmitting || email.trim().length === 0}
                data-testid="forgot-submit"
              >
                {isSubmitting
                  ? t('screen.forgotPassword.pending')
                  : t('screen.forgotPassword.submit')}
              </Button>
            </form>

            <p className="mb-0 mt-4 text-sm text-ink-muted">
              <Link to="/signin" className="text-brand-dark focus-ring">
                {t('screen.forgotPassword.backToSignIn')}
              </Link>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
