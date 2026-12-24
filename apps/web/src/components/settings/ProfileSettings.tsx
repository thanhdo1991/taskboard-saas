import { Autocomplete, Button, Chip, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { PaletteColor, UpdateProfileInput, UserDto } from '@ttb/shared';
import { PALETTE, THEME_TOKENS, updateProfileSchema } from '@ttb/shared';
import { isApiError } from '@/api/client';
import { Avatar } from '@/components/common/Avatar';
import { useResendVerification } from '@/hooks/useVerification';

/**
 * T-38 / FR-34 — display name, avatar colour, timezone and sign-out. The timezone matters:
 * the API evaluates "overdue" and "due today" in the viewer's zone (§10.8).
 *
 * FR-34 adds a live Avatar preview, a searchable IANA timezone Autocomplete, a "Use browser
 * timezone" convenience action, dirty-only partial submission (never `{}`), and inline server
 * validation errors while preserving any unsaved draft on failure.
 */

const COMMON_TIMEZONES: readonly string[] = [
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
];

/** Returns the IANA timezone of the browser, falling back to `'UTC'`. */
function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Searchable IANA timezone list. Uses the full ICU list when available, otherwise falls back
 * to a curated set; always includes `currentTimezone` and `'UTC'`, deduped.
 */
export function getTimezoneOptions(currentTimezone: string): string[] {
  let base: readonly string[];
  try {
    base =
      typeof Intl.supportedValuesOf === 'function'
        ? Intl.supportedValuesOf('timeZone')
        : COMMON_TIMEZONES;
  } catch {
    base = COMMON_TIMEZONES;
  }
  const unique = new Set<string>(base);
  unique.add('UTC');
  unique.add(currentTimezone);
  return [...unique];
}

/** Short UTC offset for a timezone (e.g. `GMT+14`), or `''` when unavailable. */
export function timezoneOffsetLabel(zone: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
        .formatToParts(new Date())
        .find((part) => part.type === 'timeZoneName')?.value ?? ''
    );
  } catch {
    return '';
  }
}

export interface ProfileSettingsProps {
  user: UserDto;
  pending: boolean;
  saved: boolean;
  onSave: (values: UpdateProfileInput) => void;
  onSignOut: () => void;
  serverError?: unknown;
}

export function ProfileSettings({
  user,
  pending,
  saved,
  onSave,
  onSignOut,
  serverError,
}: ProfileSettingsProps): JSX.Element {
  const { t } = useTranslation();

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setError,
    formState: { errors, isDirty },
  } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      timezone: user.timezone,
    },
  });

  // Depends ONLY on the persisted user values: a failed save never wipes the user's draft.
  useEffect(() => {
    reset({
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      timezone: user.timezone,
    });
  }, [user.displayName, user.avatarColor, user.timezone, reset]);

  // Map 400 VALIDATION_FAILED field issues onto the matching form inputs.
  useEffect(() => {
    if (!isApiError(serverError) || serverError.status !== 400) return;
    const editablePaths = new Set(['displayName', 'avatarColor', 'timezone']);
    for (const issue of serverError.issues) {
      if (!editablePaths.has(issue.path)) continue;
      setError(issue.path as 'displayName' | 'avatarColor' | 'timezone', {
        type: 'server',
        message: issue.message || t('error.VALIDATION_FAILED'),
      });
    }
  }, [serverError, setError, t]);

  const watchedName = watch('displayName');
  const watchedColor = watch('avatarColor');
  const timezoneOptions = useMemo(() => getTimezoneOptions(user.timezone), [user.timezone]);

  // FR-23 (AC8) — email status row. Verification never gates anything; this row only reports.
  const verified = user.emailVerifiedAt !== null;
  const resend = useResendVerification();
  const [resendSent, setResendSent] = useState(false);
  const [resendCooldownMinutes, setResendCooldownMinutes] = useState<number | null>(null);

  const handleResend = (): void => {
    setResendSent(false);
    resend.mutate(undefined, {
      onSuccess: (result) => {
        if (result.sent) {
          setResendSent(true);
          setResendCooldownMinutes(null);
          return;
        }
        setResendSent(false);
        setResendCooldownMinutes(Math.max(1, Math.ceil((result.retryAfterSec ?? 60) / 60)));
      },
    });
  };

  const verifiedStyle = {
    backgroundColor: THEME_TOKENS.palette[verified ? 'green' : 'amber'].tint,
    color: THEME_TOKENS.palette[verified ? 'green' : 'amber'].strong,
  };

  const submit = handleSubmit((values) => {
    const payload: UpdateProfileInput = {};
    if (values.displayName !== undefined && values.displayName !== user.displayName) {
      payload.displayName = values.displayName;
    }
    if (values.avatarColor && values.avatarColor !== user.avatarColor) {
      payload.avatarColor = values.avatarColor;
    }
    if (values.timezone && values.timezone !== user.timezone) {
      payload.timezone = values.timezone;
    }
    if (Object.keys(payload).length > 0) onSave(payload);
  });

  return (
    <form className="flex max-w-lg flex-col gap-4" onSubmit={submit} noValidate>
      <div className="flex items-center gap-3" data-testid="profile-avatar-preview">
        <Avatar
          name={watchedName ?? user.displayName}
          color={watchedColor ?? user.avatarColor}
          id={user.id}
          size="lg"
        />
        <span className="text-sm text-ink-subtle">{t('component.profileSettings.previewLabel')}</span>
      </div>

      <TextField
        label={t('component.profileSettings.displayName')}
        error={Boolean(errors.displayName)}
        helperText={errors.displayName?.message}
        {...register('displayName')}
      />

      <div className="flex flex-col gap-1" data-testid="profile-email">
        <span className="text-xs text-ink-subtle">{t('component.profileSettings.email')}</span>
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-all text-sm text-ink" data-testid="profile-email-address">
            {user.email}
          </span>
          <Chip
            size="small"
            label={
              verified
                ? t('component.profileSettings.emailVerified')
                : t('component.profileSettings.emailNotVerified')
            }
            style={verifiedStyle}
            data-testid="profile-email-status"
          />
          {!verified ? (
            <Button
              type="button"
              size="small"
              variant="text"
              onClick={handleResend}
              disabled={resend.isPending || resendCooldownMinutes !== null}
              data-testid="profile-email-resend"
            >
              {resend.isPending
                ? t('component.profileSettings.emailResendPending')
                : t('component.profileSettings.emailResend')}
            </Button>
          ) : null}
        </div>
        {resendSent ? (
          <span role="status" className="text-xs text-state-success" data-testid="profile-email-resend-sent">
            {t('component.profileSettings.emailResendSent')}
          </span>
        ) : null}
        {resendCooldownMinutes !== null ? (
          <span
            role="status"
            className="text-xs text-state-warning"
            data-testid="profile-email-resend-too-many"
          >
            {t('component.profileSettings.emailResendTooMany', { minutes: resendCooldownMinutes })}
          </span>
        ) : null}
      </div>

      <Controller
        control={control}
        name="avatarColor"
        render={({ field }) => (
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1 p-0 text-xs text-ink-subtle">
              {t('component.profileSettings.avatarColor')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-label={t(`common.color.${option}`)}
                  aria-pressed={field.value === option}
                  onClick={() => field.onChange(option as PaletteColor)}
                  className="ttb-focusable h-7 w-7 rounded-full border-2"
                  style={{
                    backgroundColor: THEME_TOKENS.palette[option].main,
                    borderColor:
                      field.value === option ? THEME_TOKENS.palette[option].strong : 'transparent',
                  }}
                />
              ))}
            </div>
          </fieldset>
        )}
      />

      <Controller
        control={control}
        name="timezone"
        render={({ field }) => (
          <div className="flex flex-col gap-1">
            <Autocomplete<string>
              options={timezoneOptions}
              value={field.value ?? 'UTC'}
              onChange={(_, value) => field.onChange(value ?? 'UTC')}
              onBlur={field.onBlur}
              isOptionEqualToValue={(option, value) => option === value}
              getOptionLabel={(option) => option}
              renderOption={(props, option) => {
                const offset = timezoneOffsetLabel(option);
                return (
                  <li {...props} key={option}>
                    {offset ? `${option} (${offset})` : option}
                  </li>
                );
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('component.profileSettings.timezone')}
                  placeholder={t('component.profileSettings.timezoneSearchPlaceholder')}
                  error={Boolean(errors.timezone)}
                  helperText={
                    errors.timezone
                      ? errors.timezone.message || t('component.profileSettings.invalidTimezone')
                      : t('component.profileSettings.timezoneHint')
                  }
                />
              )}
            />
            <Button
              type="button"
              variant="text"
              size="small"
              className="self-start"
              onClick={() => field.onChange(browserTimezone())}
              data-testid="profile-use-browser-tz"
            >
              {t('component.profileSettings.useBrowserTimezone')}
            </Button>
          </div>
        )}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="contained"
          disabled={pending || !isDirty}
          data-testid="profile-save"
        >
          {t('component.profileSettings.save')}
        </Button>
        <span role="status" className="text-sm text-state-success" data-testid="profile-saved">
          {saved ? t('component.profileSettings.saved') : ''}
        </span>
        <Button variant="text" onClick={onSignOut} data-testid="profile-signout">
          {t('component.profileSettings.signOut')}
        </Button>
      </div>
    </form>
  );
}
