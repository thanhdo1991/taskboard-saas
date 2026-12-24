import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { renderWithProviders } from './utils/renderWithProviders';

/**
 * FR-22 — S3 (part 1). The API answers the same 202 for known and unknown addresses; the only
 * extra field is the dev-only `devResetUrl` gated by EXPOSE_EMAIL_LINKS on the server.
 */
function renderScreen() {
  return renderWithProviders(<ForgotPasswordScreen />, {
    router: { initialEntries: ['/forgot-password'] },
  });
}

describe('ForgotPasswordScreen (FR-22)', () => {
  it('disables submit until an email is typed and links back to sign in', async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(screen.getByTestId('forgot-submit')).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/signin',
    );

    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    expect(screen.getByTestId('forgot-submit')).toBeEnabled();
  });

  it('shows the generic sent state on 202 and no dev note when the API omits the link', async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.type(screen.getByLabelText('Email'), 'nobody@example.com');
    await user.click(screen.getByTestId('forgot-submit'));

    expect(await screen.findByTestId('forgot-sent')).toBeInTheDocument();
    expect(screen.getByTestId('forgot-sent')).toHaveTextContent(
      'If that address has an account, a reset link is on its way.',
    );
    expect(screen.queryByTestId('forgot-dev-note')).not.toBeInTheDocument();
    expect(screen.getByTestId('forgot-sent')).toHaveTextContent('Back to sign in');
  });

  it('renders devResetUrl inside a role=note block when the API exposes it', async () => {
    const devResetUrl = 'http://localhost:5173/reset-password?token=dev-token-123';
    server.use(
      http.post(`${API}/auth/password/forgot`, () =>
        HttpResponse.json({ data: { ok: true, devResetUrl } }, { status: 202 }),
      ),
    );
    const user = userEvent.setup();
    renderScreen();

    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.click(screen.getByTestId('forgot-submit'));

    const note = await screen.findByTestId('forgot-dev-note');
    expect(note).toHaveAttribute('role', 'note');
    expect(note).toHaveTextContent('Development only');
    expect(screen.getByTestId('forgot-dev-link')).toHaveAttribute('href', devResetUrl);
    expect(screen.getByTestId('forgot-copy-link')).toBeInTheDocument();
  });

  it('shows the minutes from Retry-After on 429', async () => {
    server.use(
      http.post(`${API}/auth/password/forgot`, () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } },
          { status: 429, headers: { 'Retry-After': '600' } },
        ),
      ),
    );
    const user = userEvent.setup();
    renderScreen();

    await user.type(screen.getByLabelText('Email'), 'owner@example.com');
    await user.click(screen.getByTestId('forgot-submit'));

    expect(
      await screen.findByText('Too many reset requests. Try again in 10 minutes.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('forgot-sent')).not.toBeInTheDocument();
  });
});
