import { Button } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  isVerifyBannerDismissed,
  markVerifyBannerDismissed,
  useResendVerification,
} from '@/hooks/useVerification';

/**
 * FR-23 (AC5) — the unverified-email prompt. It is a prompt, never a gate: nothing in the app
 * is blocked while it is visible.
 *
 * Renders nothing when the user is verified, on `/verify-email`, or when dismissed for this
 * browser session (the dismissal is cleared on sign-out so it reappears after a fresh sign-in).
 * `role="status"` rather than `alert` so the prompt is announced politely and never interrupts.
 */
export function VerifyEmailBanner(): JSX.Element | null {
  const { t } = useTranslation();
  const { user } = useAuth();
  const location = useLocation();
  const [dismissed, setDismissed] = useState<boolean>(() => isVerifyBannerDismissed());
  const [sent, setSent] = useState(false);
  const [cooldownMinutes, setCooldownMinutes] = useState<number | null>(null);
  const resend = useResendVerification();

  if (
    !user ||
    user.emailVerifiedAt !== null ||
    location.pathname === '/verify-email' ||
    dismissed
  ) {
    return null;
  }

  const handleResend = (): void => {
    setSent(false);
    resend.mutate(undefined, {
      onSuccess: (result) => {
        if (result.sent) {
          setSent(true);
          setCooldownMinutes(null);
          return;
        }
        setSent(false);
        setCooldownMinutes(Math.max(1, Math.ceil((result.retryAfterSec ?? 60) / 60)));
      },
    });
  };

  const throttled = cooldownMinutes !== null;

  return (
    <div
      role="status"
      data-testid="verify-banner"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-state-warning-tint bg-state-warning-tint px-4 py-1.5 text-sm text-state-warning"
    >
      <span className="min-w-0 flex-1 break-words">
        {t('component.verifyBanner.message', { email: user.email })}
      </span>
      {sent ? (
        <span data-testid="verify-banner-sent">{t('component.verifyBanner.sent')}</span>
      ) : null}
      {throttled ? (
        <span data-testid="verify-banner-too-many">
          {t('component.verifyBanner.tooMany', { minutes: cooldownMinutes })}
        </span>
      ) : null}
      <Button
        size="small"
        variant="outlined"
        color="warning"
        onClick={handleResend}
        disabled={resend.isPending || throttled}
        data-testid="verify-banner-resend"
      >
        {resend.isPending ? t('component.verifyBanner.pending') : t('component.verifyBanner.resend')}
      </Button>
      <Button
        size="small"
        variant="text"
        color="inherit"
        onClick={() => {
          markVerifyBannerDismissed();
          setDismissed(true);
        }}
        data-testid="verify-banner-dismiss"
      >
        {t('component.verifyBanner.dismiss')}
      </Button>
    </div>
  );
}
