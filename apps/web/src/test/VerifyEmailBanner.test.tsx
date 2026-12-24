import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import { VerifyEmailBanner } from '@/components/layout/VerifyEmailBanner';
import { ME_QUERY_KEY } from '@/contexts/AuthContext';
import { VERIFY_BANNER_DISMISSED_KEY } from '@/hooks/useVerification';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { VerifyEmailScreen } from '@/screens/VerifyEmailScreen';
import { sessionFixture, userFixture } from './fixtures';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { renderWithProviders } from './utils/renderWithProviders';

/** FR-23 — verification prompt (banner), profile email row and the public /verify-email screen. */
const unverifiedSession = {
  ...sessionFixture,
  user: { ...userFixture, emailVerifiedAt: null },
};

function makeUnverified(queryClient: QueryClient): void {
  act(() => {
    queryClient.setQueryData(ME_QUERY_KEY, unverifiedSession);
  });
}

beforeEach(() => {
  sessionStorage.clear();
});

describe('VerifyEmailBanner (FR-23)', () => {
  it('is hidden when the signed-in user is verified', () => {
    renderWithProviders(<VerifyEmailBanner />, { router: { initialEntries: ['/w/acme/projects'] } });
    expect(screen.queryByTestId('verify-banner')).not.toBeInTheDocument();
  });

  it('is shown as a polite status region when emailVerifiedAt is null', async () => {
    const { queryClient } = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(queryClient);

    const banner = await screen.findByTestId('verify-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveTextContent('Verify your email — we sent a link to owner@example.com.');
  });

  it('is not shown on the /verify-email route', async () => {
    const { queryClient } = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/verify-email?token=abc'] },
    });
    makeUnverified(queryClient);

    expect(screen.queryByTestId('verify-banner')).not.toBeInTheDocument();
  });

  it('resends the verification email and confirms the 202', async () => {
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(queryClient);

    await user.click(await screen.findByTestId('verify-banner-resend'));

    expect(await screen.findByTestId('verify-banner-sent')).toHaveTextContent(
      'Verification email sent.',
    );
  });

  it('shows the remaining minutes and disables Resend on 429', async () => {
    server.use(
      http.post(`${API}/auth/email/resend`, () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } },
          { status: 429, headers: { 'Retry-After': '120' } },
        ),
      ),
    );
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(queryClient);

    await user.click(await screen.findByTestId('verify-banner-resend'));

    expect(await screen.findByTestId('verify-banner-too-many')).toHaveTextContent(
      'Try again in 2 minutes.',
    );
    expect(screen.getByTestId('verify-banner-resend')).toBeDisabled();
  });

  it('dismisses for the browser session and reappears once sessionStorage is cleared', async () => {
    const user = userEvent.setup();
    const first = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(first.queryClient);
    await user.click(await screen.findByTestId('verify-banner-dismiss'));

    expect(screen.queryByTestId('verify-banner')).not.toBeInTheDocument();
    expect(sessionStorage.getItem(VERIFY_BANNER_DISMISSED_KEY)).toBe('1');
    first.unmount();

    // A new mount in the same browser session stays dismissed.
    const second = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(second.queryClient);
    expect(screen.queryByTestId('verify-banner')).not.toBeInTheDocument();
    second.unmount();

    // A cleared session (i.e. after a full sign-out/sign-in) shows the banner again.
    sessionStorage.clear();
    const third = renderWithProviders(<VerifyEmailBanner />, {
      router: { initialEntries: ['/w/acme/projects'] },
    });
    makeUnverified(third.queryClient);
    expect(await screen.findByTestId('verify-banner')).toBeInTheDocument();
  });
});

describe('ProfileScreen email row (FR-23)', () => {
  it('shows the Verified chip and no Resend button for a verified account', () => {
    renderWithProviders(<ProfileScreen />, { router: { initialEntries: ['/settings/profile'] } });

    expect(screen.getByTestId('profile-email-address')).toHaveTextContent('owner@example.com');
    expect(screen.getByTestId('profile-email-status')).toHaveTextContent('Verified');
    expect(screen.queryByTestId('profile-email-resend')).not.toBeInTheDocument();
  });

  it('shows Not verified with a Resend button that confirms the 202', async () => {
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<ProfileScreen />, {
      router: { initialEntries: ['/settings/profile'] },
    });
    makeUnverified(queryClient);

    await waitFor(() =>
      expect(screen.getByTestId('profile-email-status')).toHaveTextContent('Not verified'),
    );
    await user.click(screen.getByTestId('profile-email-resend'));

    expect(await screen.findByTestId('profile-email-resend-sent')).toHaveTextContent(
      'Verification email sent',
    );
  });
});

describe('VerifyEmailScreen (FR-23)', () => {
  it('verifies the token once and shows the success CTA for a signed-in user', async () => {
    renderWithProviders(<VerifyEmailScreen />, {
      router: { initialEntries: ['/verify-email?token=good-token'] },
    });

    expect(await screen.findByTestId('verify-cta')).toHaveTextContent('Go to your workspace');
    expect(screen.getByText('Your email address is confirmed.')).toBeInTheDocument();
  });

  it('shows the invalid state when the token is missing', async () => {
    renderWithProviders(<VerifyEmailScreen />, { router: { initialEntries: ['/verify-email'] } });

    expect(await screen.findByTestId('verify-invalid')).toBeInTheDocument();
    expect(screen.getByTestId('verify-invalid-link')).toHaveAttribute('href', '/');
  });

  it('shows the invalid state when the token is rejected', async () => {
    server.use(
      http.post(`${API}/auth/email/verify`, () =>
        HttpResponse.json(
          { error: { code: 'VERIFICATION_TOKEN_INVALID', message: 'Invalid token.' } },
          { status: 400 },
        ),
      ),
    );
    renderWithProviders(<VerifyEmailScreen />, {
      router: { initialEntries: ['/verify-email?token=expired'] },
    });

    expect(await screen.findByTestId('verify-invalid')).toBeInTheDocument();
    expect(
      await screen.findByText('This verification link is invalid or has expired.'),
    ).toBeInTheDocument();
  });
});
