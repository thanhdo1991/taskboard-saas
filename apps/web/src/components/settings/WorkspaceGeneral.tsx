import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { UpdateWorkspaceInput, WorkspaceDto } from '@ttb/shared';
import { updateWorkspaceSchema } from '@ttb/shared';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

/**
 * T-38 — workspace name/description (Owner only) plus the danger zone: the delete button stays
 * disabled until the Owner has typed the workspace name, and the API checks the same string
 * again (`CONFIRMATION_MISMATCH`).
 */
export interface WorkspaceGeneralProps {
  workspace: WorkspaceDto;
  canEdit: boolean;
  pending: boolean;
  saved: boolean;
  deleting: boolean;
  onSave: (values: UpdateWorkspaceInput) => void;
  onDelete: (confirmName: string) => void;
}

export function WorkspaceGeneral({
  workspace,
  canEdit,
  pending,
  saved,
  deleting,
  onSave,
  onDelete,
}: WorkspaceGeneralProps): JSX.Element {
  const { t } = useTranslation();
  const [confirmName, setConfirmName] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UpdateWorkspaceInput>({
    resolver: zodResolver(updateWorkspaceSchema),
    defaultValues: { name: workspace.name, description: workspace.description ?? '' },
  });

  useEffect(() => {
    reset({ name: workspace.name, description: workspace.description ?? '' });
  }, [workspace.name, workspace.description, reset]);

  const submit = handleSubmit((values) => {
    onSave({
      name: values.name,
      description: values.description === '' ? null : (values.description ?? null),
    });
  });

  const nameMatches = confirmName.trim() === workspace.name;

  return (
    <div className="flex flex-col gap-6">
      <form className="flex max-w-lg flex-col gap-3" onSubmit={submit} noValidate>
        {!canEdit ? (
          <Alert severity="info" variant="outlined">
            {t('component.workspaceGeneral.ownerOnly')}
          </Alert>
        ) : null}
        <TextField
          label={t('component.workspaceGeneral.name')}
          disabled={!canEdit}
          error={Boolean(errors.name)}
          helperText={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label={t('component.workspaceGeneral.description')}
          disabled={!canEdit}
          multiline
          minRows={2}
          error={Boolean(errors.description)}
          helperText={errors.description?.message}
          {...register('description')}
        />
        <div className="flex items-center gap-3">
          <Button type="submit" variant="contained" disabled={!canEdit || pending} data-testid="workspace-save">
            {t('component.workspaceGeneral.save')}
          </Button>
          <span role="status" className="text-sm text-state-success" data-testid="workspace-saved">
            {saved ? t('component.workspaceGeneral.saved') : ''}
          </span>
        </div>
      </form>

      {canEdit ? (
        <section className="flex max-w-lg flex-col gap-3 rounded-xl border border-state-danger-tint p-4">
          <h2 className="m-0 text-lg font-semibold text-state-danger">
            {t('component.workspaceGeneral.dangerTitle')}
          </h2>
          <p className="m-0 text-sm text-ink-muted">{t('component.workspaceGeneral.dangerBody')}</p>
          <TextField
            label={t('component.workspaceGeneral.confirmLabel', { name: workspace.name })}
            value={confirmName}
            onChange={(event) => setConfirmName(event.target.value)}
            inputProps={{ 'data-testid': 'workspace-confirm-name' }}
          />
          <div>
            <Button
              variant="outlined"
              color="error"
              disabled={!nameMatches || deleting}
              onClick={() => setConfirmOpen(true)}
              data-testid="workspace-delete"
            >
              {t('component.workspaceGeneral.deleteButton')}
            </Button>
          </div>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title={t('component.workspaceGeneral.deleteConfirmTitle', { name: workspace.name })}
        description={t('component.workspaceGeneral.deleteConfirmBody')}
        confirmLabel={t('component.workspaceGeneral.deleteButton')}
        destructive
        pending={deleting}
        onConfirm={() => {
          onDelete(confirmName.trim());
          setConfirmOpen(false);
        }}
        onClose={() => setConfirmOpen(false)}
      />
    </div>
  );
}
