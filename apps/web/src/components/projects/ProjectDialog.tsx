import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { CreateProjectInput, PaletteColor, ProjectDto } from '@ttb/shared';
import { DEFAULT_PROJECT_COLOR, PALETTE, THEME_TOKENS, createProjectSchema } from '@ttb/shared';

/**
 * T-26 — create / edit a project: name ≤ 80, description, colour swatch picker.
 * The form uses the shared `createProjectSchema` (same rules the API applies).
 */
export interface ProjectDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  project?: ProjectDto | null;
  pending: boolean;
  errorMessage?: string | null;
  onSubmit: (values: CreateProjectInput) => void;
  onClose: () => void;
}

export function ProjectDialog({
  open,
  mode,
  project,
  pending,
  errorMessage,
  onSubmit,
  onClose,
}: ProjectDialogProps): JSX.Element {
  const { t } = useTranslation();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<CreateProjectInput>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: {
      name: project?.name ?? '',
      description: project?.description ?? '',
      color: project?.color ?? DEFAULT_PROJECT_COLOR,
    },
  });

  useEffect(() => {
    if (!open) return;
    reset({
      name: project?.name ?? '',
      description: project?.description ?? '',
      color: project?.color ?? DEFAULT_PROJECT_COLOR,
    });
  }, [open, project, reset]);

  const color = (watch('color') ?? DEFAULT_PROJECT_COLOR) as PaletteColor;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="project-dialog-title"
    >
      <DialogTitle id="project-dialog-title">
        {mode === 'create'
          ? t('component.projectDialog.createTitle')
          : t('component.projectDialog.editTitle')}
      </DialogTitle>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <DialogContent className="flex flex-col gap-3">
          {errorMessage ? (
            <Alert severity="error" role="alert">
              {errorMessage}
            </Alert>
          ) : null}

          <TextField
            label={t('component.projectDialog.name')}
            autoFocus
            fullWidth
            error={Boolean(errors.name)}
            helperText={errors.name?.message}
            {...register('name')}
          />
          <TextField
            label={t('component.projectDialog.description')}
            fullWidth
            multiline
            minRows={2}
            error={Boolean(errors.description)}
            helperText={errors.description?.message}
            {...register('description')}
          />

          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1 p-0 text-xs text-ink-subtle">
              {t('component.projectDialog.color')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-label={t(`common.color.${option}`)}
                  aria-pressed={color === option}
                  onClick={() => setValue('color', option, { shouldDirty: true })}
                  className="ttb-focusable h-7 w-7 rounded-full border-2"
                  style={{
                    backgroundColor: THEME_TOKENS.palette[option].main,
                    borderColor:
                      color === option ? THEME_TOKENS.palette[option].strong : 'transparent',
                  }}
                />
              ))}
            </div>
          </fieldset>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="contained" disabled={pending} data-testid="project-dialog-submit">
            {pending
              ? t('component.projectDialog.pending')
              : mode === 'create'
                ? t('component.projectDialog.create')
                : t('component.projectDialog.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
