import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
} from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { CreateInviteInput, Role } from '@ttb/shared';
import { ROLES, createInviteSchema } from '@ttb/shared';

/**
 * T-37 — invite by email + role; on success the dialog shows the copyable link once
 * (`/invites/<raw token>`), because that token is never retrievable again.
 */
export interface InviteDialogProps {
  open: boolean;
  pending: boolean;
  inviteUrl: string | null;
  inviteEmail: string | null;
  errorMessage?: string | null;
  onSubmit: (values: CreateInviteInput) => void;
  onClose: () => void;
  onReset: () => void;
}

export function InviteDialog({
  open,
  pending,
  inviteUrl,
  inviteEmail,
  errorMessage,
  onSubmit,
  onClose,
  onReset,
}: InviteDialogProps): JSX.Element {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<CreateInviteInput>({
    resolver: zodResolver(createInviteSchema),
    defaultValues: { email: '', role: 'MEMBER' },
  });

  useEffect(() => {
    if (open) {
      reset({ email: '', role: 'MEMBER' });
      setCopied(false);
    }
  }, [open, reset]);

  const copy = async (): Promise<void> => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable: the link stays visible for a manual copy.
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="invite-dialog-title">
      <DialogTitle id="invite-dialog-title">{t('component.inviteDialog.title')}</DialogTitle>

      {inviteUrl ? (
        <>
          <DialogContent className="flex flex-col gap-3">
            <p className="m-0 text-sm text-ink-muted">
              {t('component.inviteDialog.linkHint', { email: inviteEmail ?? '' })}
            </p>
            <TextField
              label={t('component.inviteDialog.linkLabel')}
              value={inviteUrl}
              fullWidth
              InputProps={{ readOnly: true }}
              inputProps={{ 'aria-label': t('component.inviteDialog.linkLabel'), 'data-testid': 'invite-link' }}
            />
            <Button variant="outlined" onClick={() => void copy()} data-testid="invite-copy">
              {copied ? t('common.copied') : t('common.copyLink')}
            </Button>
          </DialogContent>
          <DialogActions>
            <Button onClick={onReset} data-testid="invite-another">
              {t('component.inviteDialog.another')}
            </Button>
            <Button variant="contained" onClick={onClose} data-testid="invite-done">
              {t('component.inviteDialog.done')}
            </Button>
          </DialogActions>
        </>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <DialogContent className="flex flex-col gap-3">
            {errorMessage ? (
              <Alert severity="error" role="alert">
                {errorMessage}
              </Alert>
            ) : null}
            <TextField
              label={t('component.inviteDialog.email')}
              type="email"
              autoFocus
              fullWidth
              error={Boolean(errors.email)}
              helperText={errors.email?.message}
              {...register('email')}
            />
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <TextField
                  select
                  label={t('component.inviteDialog.role')}
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value as Role)}
                  fullWidth
                  error={Boolean(errors.role)}
                  helperText={errors.role?.message}
                >
                  {ROLES.map((role) => (
                    <MenuItem key={role} value={role}>
                      {t(`common.role.${role}`)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={pending}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={pending} data-testid="invite-submit">
              {pending ? t('component.inviteDialog.pending') : t('component.inviteDialog.submit')}
            </Button>
          </DialogActions>
        </form>
      )}
    </Dialog>
  );
}
