import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { resendVerification as resendVerificationRequest } from '@/api/auth.api';
import { errorMessageKey, isApiError } from '@/api/client';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-23 — the "Resend verification email" mutation shared by the banner and the profile row.
 *
 * `retryAfterSec` is exposed so both surfaces can show the remaining minutes on a 429 without
 * parsing the error again. Other failures are toasted with the mapped `error.<CODE>` copy.
 */

/**
 * `sessionStorage` key for a dismissed verification banner. Session-scoped on purpose: a new
 * browser session (or a fresh sign-in, see `AuthContext.signOut`) shows the banner again.
 */
export const VERIFY_BANNER_DISMISSED_KEY = 'ttb:verify-banner-dismissed';

/** Never throws: private-mode browsers can refuse `sessionStorage` access. */
export function isVerifyBannerDismissed(): boolean {
  try {
    return sessionStorage.getItem(VERIFY_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markVerifyBannerDismissed(): void {
  try {
    sessionStorage.setItem(VERIFY_BANNER_DISMISSED_KEY, '1');
  } catch {
    // Dismissal simply is not remembered when storage is unavailable.
  }
}

export function clearVerifyBannerDismissed(): void {
  try {
    sessionStorage.removeItem(VERIFY_BANNER_DISMISSED_KEY);
  } catch {
    // Nothing to clear.
  }
}

export interface ResendVerificationResult {
  /** `true` once the API answered 202. */
  sent: boolean;
  /** Seconds from `Retry-After` when the request was throttled. */
  retryAfterSec?: number;
}

export function useResendVerification() {
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<ResendVerificationResult, unknown, void>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: async () => {
      try {
        await resendVerificationRequest();
        return { sent: true };
      } catch (error) {
        if (isApiError(error) && error.status === 429) {
          return { sent: false, retryAfterSec: error.retryAfterSec ?? 60 };
        }
        throw error;
      }
    },
    onError: (error) => {
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
  });
}
