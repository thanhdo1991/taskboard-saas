import { Button, MenuItem, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { PaletteColor, UpdateProfileInput, UserDto } from '@ttb/shared';
import { PALETTE, THEME_TOKENS, updateProfileSchema } from '@ttb/shared';

/**
 * T-38 — display name, avatar colour, timezone and sign-out. The timezone matters: the API
 * evaluates "overdue" and "due today" in the viewer's zone (§10.8).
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

export interface ProfileSettingsProps {
  user: UserDto;
  pending: boolean;
  saved: boolean;
  onSave: (values: UpdateProfileInput) => void;
  onSignOut: () => void;
}

export function ProfileSettings({
  user,
  pending,
  saved,
  onSave,
  onSignOut,
}: ProfileSettingsProps): JSX.Element {
  const { t } = useTranslation();

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      timezone: user.timezone,
    },
  });

  useEffect(() => {
    reset({
      displayName: user.displayName,
      avatarColor: user.avatarColor,
      timezone: user.timezone,
    });
  }, [user.displayName, user.avatarColor, user.timezone, reset]);

  const timezones = COMMON_TIMEZONES.includes(user.timezone)
    ? COMMON_TIMEZONES
    : [user.timezone, ...COMMON_TIMEZONES];

  const submit = handleSubmit((values) => {
    onSave({
      displayName: values.displayName,
      avatarColor: values.avatarColor,
      timezone: values.timezone,
    });
  });

  return (
    <form className="flex max-w-lg flex-col gap-4" onSubmit={submit} noValidate>
      <TextField
        label={t('component.profileSettings.displayName')}
        error={Boolean(errors.displayName)}
        helperText={errors.displayName?.message}
        {...register('displayName')}
      />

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
          <TextField
            select
            label={t('component.profileSettings.timezone')}
            value={field.value ?? 'UTC'}
            onChange={(event) => field.onChange(event.target.value)}
            error={Boolean(errors.timezone)}
            helperText={errors.timezone?.message ?? t('component.profileSettings.timezoneHint')}
          >
            {timezones.map((zone) => (
              <MenuItem key={zone} value={zone}>
                {zone}
              </MenuItem>
            ))}
          </TextField>
        )}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="contained" disabled={pending} data-testid="profile-save">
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
