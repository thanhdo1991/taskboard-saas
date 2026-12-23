import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { SessionPayload, UpdateProfileInput } from '@ttb/shared';
import { PALETTE } from '@ttb/shared';
import { initialsOf } from '@/components/common/Avatar';
import {
  getTimezoneOptions,
  ProfileSettings,
  timezoneOffsetLabel,
} from '@/components/settings/ProfileSettings';
import { ME_QUERY_KEY } from '@/contexts/AuthContext';
import { createQueryClient } from '@/api/queryClient';
import { boardQueryKey } from '@/hooks/useBoard';
import i18n from '@/i18n';
import { ProfileScreen } from '@/screens/ProfileScreen';
import {
  membersFixture,
  PROJECT_ID,
  sessionFixture,
  TASK_ID,
  WORKSPACE_ID,
  boardFixture,
  userFixture,
} from './fixtures';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { renderWithProviders } from './utils/renderWithProviders';

/** Makes the "Use browser timezone" button deterministic regardless of host timezone. */
function stubBrowserTimezone(zone: string): void {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    locale: 'en-US',
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  });
}

function settingsProps(overrides: Partial<Parameters<typeof ProfileSettings>[0]> = {}) {
  return {
    user: userFixture,
    pending: false,
    saved: false,
    onSave: vi.fn(),
    onSignOut: vi.fn(),
    ...overrides,
  };
}

describe('getTimezoneOptions', () => {
  it('includes the current timezone and UTC, deduped, with IANA options', () => {
    const options = getTimezoneOptions('Pacific/Kiritimati');
    expect(options).toContain('UTC');
    expect(options).toContain('Pacific/Kiritimati');
    expect(options).toContain('America/New_York');
    expect(new Set(options).size).toBe(options.length);
    expect(timezoneOffsetLabel('Pacific/Kiritimati')).not.toBe('');
  });

  it('falls back to the common timezone list when Intl.supportedValuesOf is unavailable', () => {
    const original = Intl.supportedValuesOf;
    try {
      (Intl as unknown as { supportedValuesOf?: unknown }).supportedValuesOf = undefined;
      const options = getTimezoneOptions('Pacific/Kiritimati');
      expect(options).toContain('UTC');
      expect(options).toContain('Pacific/Kiritimati');
      expect(options).toContain('Europe/London');
      expect(options.length).toBeLessThan(40);
      expect(new Set(options).size).toBe(options.length);
    } finally {
      (Intl as unknown as { supportedValuesOf?: unknown }).supportedValuesOf = original;
    }
  });
});

describe('ProfileSettings', () => {
  it('updates the live Avatar preview initials and palette swatches before saving', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfileSettings {...settingsProps()} />);

    const preview = screen.getByTestId('profile-avatar-preview');
    expect(within(preview).getByText(initialsOf(userFixture.displayName))).toBeInTheDocument();

    for (const option of PALETTE) {
      const swatch = screen.getByRole('button', { name: i18n.t(`common.color.${option}`) });
      expect(swatch).toHaveAttribute('aria-pressed');
    }
    expect(
      screen.getByRole('button', { name: i18n.t('common.color.violet') }),
    ).toHaveAttribute('aria-pressed', 'true');

    const nameInput = screen.getByLabelText(i18n.t('component.profileSettings.displayName'));
    await user.clear(nameInput);
    await user.type(nameInput, 'Grace Hopper');
    expect(within(preview).getByText('GH')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: i18n.t('common.color.teal') }));
    expect(screen.getByRole('button', { name: i18n.t('common.color.teal') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: i18n.t('common.color.violet') })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('disables Save until dirty and while pending', async () => {
    const user = userEvent.setup();
    const props = settingsProps();
    const { rerender } = renderWithProviders(<ProfileSettings {...props} />);

    expect(screen.getByTestId('profile-save')).toBeDisabled();
    await user.type(
      screen.getByLabelText(i18n.t('component.profileSettings.displayName')),
      ' Lovelace',
    );
    expect(screen.getByTestId('profile-save')).toBeEnabled();

    rerender(<ProfileSettings {...props} pending={true} />);
    expect(screen.getByTestId('profile-save')).toBeDisabled();
  });

  it('uses the browser timezone without auto-saving until Save is clicked', async () => {
    stubBrowserTimezone('Pacific/Kiritimati');
    const user = userEvent.setup();
    const props = settingsProps();
    renderWithProviders(<ProfileSettings {...props} />);

    await user.click(screen.getByTestId('profile-use-browser-tz'));
    expect(screen.getByRole('combobox', { name: i18n.t('component.profileSettings.timezone') })).toHaveValue(
      'Pacific/Kiritimati',
    );
    expect(props.onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('profile-save')).toBeEnabled();

    await user.click(screen.getByTestId('profile-save'));
    expect(props.onSave).toHaveBeenCalledTimes(1);
    expect(props.onSave).toHaveBeenCalledWith({ timezone: 'Pacific/Kiritimati' });
  });

  it('shows an inline error for a whitespace-only name and never calls onSave', async () => {
    const user = userEvent.setup();
    const props = settingsProps();
    renderWithProviders(<ProfileSettings {...props} />);

    const nameInput = screen.getByLabelText(i18n.t('component.profileSettings.displayName'));
    await user.clear(nameInput);
    await user.type(nameInput, '   ');
    await user.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText('Display name is required')).toBeInTheDocument();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('never submits an empty payload on a pristine submit', async () => {
    const props = settingsProps();
    const { container } = renderWithProviders(<ProfileSettings {...props} />);
    fireEvent.submit(container.querySelector('form')!);

    await waitFor(() => expect(props.onSave).not.toHaveBeenCalled());
    expect(props.onSave).not.toHaveBeenCalledWith({});
  });

  it('searches the timezone Autocomplete and saves only the changed field', async () => {
    const user = userEvent.setup();
    const props = settingsProps();
    renderWithProviders(<ProfileSettings {...props} />);

    const combobox = screen.getByRole('combobox', {
      name: i18n.t('component.profileSettings.timezone'),
    });
    await user.click(combobox);
    await user.clear(combobox);
    await user.type(combobox, 'Kiritimati');
    await user.click(await screen.findByRole('option', { name: /Pacific\/Kiritimati/ }));
    await user.click(screen.getByTestId('profile-save'));

    await waitFor(() =>
      expect(props.onSave).toHaveBeenCalledWith({ timezone: 'Pacific/Kiritimati' }),
    );
  });
});

describe('ProfileScreen integration', () => {
  it('seeds ME_QUERY_KEY and invalidates board, comment and member queries on success', async () => {
    let serverUser = { ...userFixture };
    server.use(
      http.get(`${API}/auth/me`, () =>
        HttpResponse.json({ data: { ...sessionFixture, user: serverUser } }),
      ),
      http.patch(`${API}/auth/me`, async ({ request }) => {
        const patch = (await request.json()) as UpdateProfileInput;
        serverUser = { ...serverUser, ...patch };
        return HttpResponse.json({ data: { user: serverUser } });
      }),
    );

    const queryClient = createQueryClient();
    const boardKey = boardQueryKey(PROJECT_ID, {});
    const commentsKey = ['task', TASK_ID, 'comments'];
    const membersKey = ['workspace', WORKSPACE_ID, 'members'];
    queryClient.setQueryData(boardKey, boardFixture);
    queryClient.setQueryData(commentsKey, []);
    queryClient.setQueryData(membersKey, membersFixture);

    const user = userEvent.setup();
    renderWithProviders(<ProfileScreen />, {
      queryClient,
      router: { initialEntries: ['/settings/profile'] },
    });

    const nameInput = screen.getByLabelText(i18n.t('component.profileSettings.displayName'));
    await user.clear(nameInput);
    await user.type(nameInput, 'Grace Hopper');
    await user.click(screen.getByTestId('profile-save'));

    await waitFor(() =>
      expect(screen.getByTestId('profile-saved')).toHaveTextContent(
        i18n.t('component.profileSettings.saved'),
      ),
    );
    expect(queryClient.getQueryData<SessionPayload>(ME_QUERY_KEY)?.user.displayName).toBe(
      'Grace Hopper',
    );
    expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(commentsKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(membersKey)?.isInvalidated).toBe(true);
  });

  it('maps 400 VALIDATION_FAILED issues onto inline field errors', async () => {
    server.use(
      http.patch(`${API}/auth/me`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'VALIDATION_FAILED',
              message: 'Invalid profile',
              details: { issues: [{ path: 'timezone', message: 'Unknown timezone' }] },
            },
          },
          { status: 400 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ProfileScreen />, {
      router: { initialEntries: ['/settings/profile'] },
    });

    const combobox = screen.getByRole('combobox', {
      name: i18n.t('component.profileSettings.timezone'),
    });
    await user.click(combobox);
    await user.clear(combobox);
    await user.type(combobox, 'Europe/London');
    await user.click(await screen.findByRole('option', { name: /Europe\/London/ }));
    await user.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText('Unknown timezone')).toBeInTheDocument();
    expect(screen.getByTestId('profile-saved')).toHaveTextContent('');
  });

  it('toasts a 500 error and keeps the user\'s unsaved draft values', async () => {
    server.use(
      http.patch(`${API}/auth/me`, () =>
        HttpResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'Boom' } }, { status: 500 }),
      ),
    );

    const user = userEvent.setup();
    renderWithProviders(<ProfileScreen />, {
      router: { initialEntries: ['/settings/profile'] },
    });

    const nameInput = screen.getByLabelText(i18n.t('component.profileSettings.displayName'));
    await user.clear(nameInput);
    await user.type(nameInput, 'Grace Hopper');
    await user.click(screen.getByRole('button', { name: i18n.t('common.color.teal') }));
    await user.click(screen.getByTestId('profile-save'));

    expect(await screen.findByText(i18n.t('error.INTERNAL_ERROR'))).toBeInTheDocument();
    expect(nameInput).toHaveValue('Grace Hopper');
    expect(screen.getByRole('button', { name: i18n.t('common.color.teal') })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('profile-saved')).toHaveTextContent('');
  });
});
