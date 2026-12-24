import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { useLocation } from 'react-router-dom';
import { ResetPasswordScreen } from '@/screens/ResetPasswordScreen';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { renderWithProviders } from './utils/renderWithProviders';

/** FR-22 — S3 (part 2). The token rides in the query string; every failure maps to one state. */
function LocationProbe(): JSX.Element {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderScreen(entry: string) {
  return renderWithProviders(
    <>
      <ResetPasswordScreen />
      <LocationProbe />
    </>,
    { router: { initialEntries: [entry] } },
  );
}

describe('ResetPasswordScreen (FR-22)', () => {
  it('renders the invalid state with a request-new link when the token is missing', () => {
    renderScreen('/reset-password');

    expect(screen.getByText('This reset link is no longer valid')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request a new reset link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(screen.queryByTestId('reset-submit')).not.toBeInTheDocument();
  });

  it('blocks submit while the two passwords do not match', async () => {
    const user = userEvent.setup();
    renderScreen('/reset-password?token=abc');

    await user.type(screen.getByLabelText('New password'), 'Str0ngPass!');
    await user.type(screen.getByLabelText('Confirm password'), 'Str0ngPas?');

    expect(screen.getByTestId('reset-submit')).toBeDisabled();
    expect(screen.getAllByText('The two passwords do not match.').length).toBeGreaterThan(0);
  });

  it('maps RESET_TOKEN_INVALID to the invalid state', async () => {
    server.use(
      http.post(`${API}/auth/password/reset`, () =>
        HttpResponse.json(
          { error: { code: 'RESET_TOKEN_INVALID', message: 'Invalid token.' } },
          { status: 400 },
        ),
      ),
    );
    const user = userEvent.setup();
    renderScreen('/reset-password?token=expired');

    await user.type(screen.getByLabelText('New password'), 'Str0ngPass!');
    await user.type(screen.getByLabelText('Confirm password'), 'Str0ngPass!');
    await user.click(screen.getByTestId('reset-submit'));

    expect(await screen.findByText('This reset link is no longer valid')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request a new reset link' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('navigates to /signin?reset=1 after a successful reset', async () => {
    const user = userEvent.setup();
    renderScreen('/reset-password?token=good');

    await user.type(screen.getByLabelText('New password'), 'Str0ngPass!');
    await user.type(screen.getByLabelText('Confirm password'), 'Str0ngPass!');
    await user.click(screen.getByTestId('reset-submit'));

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/signin?reset=1'),
    );
  });
});
