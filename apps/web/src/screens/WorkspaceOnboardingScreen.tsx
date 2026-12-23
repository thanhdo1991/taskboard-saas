import { Alert, Button, TextField } from '@mui/material';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { createWorkspaceSchema, type CreateWorkspaceInput } from '@ttb/shared';
import { errorMessageKey, isApiError } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useCreateWorkspace } from '@/hooks/useWorkspaces';
import { resolveHomePath } from '@/lib/navigation';

/**
 * S5 — FR-03. One field, then straight into the `General` board the server created in the same
 * transaction. Reached with `?new=1` from the switcher when the user already has a workspace.
 */
export function WorkspaceOnboardingScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { signOut, memberships, lastWorkspaceId } = useAuth();
  const createWorkspace = useCreateWorkspace({
    onCreated: (result) =>
      navigate(`/w/${result.workspace.slug}/projects/${result.project.id}/board`, { replace: true }),
  });
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CreateWorkspaceInput>({
    resolver: zodResolver(createWorkspaceSchema),
    defaultValues: { name: '', description: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await createWorkspace.mutateAsync({
        name: values.name,
        ...(values.description ? { description: values.description } : {}),
      });
    } catch (error) {
      if (isApiError(error) && error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
        for (const issue of error.issues) {
          setError(issue.path as keyof CreateWorkspaceInput, { message: issue.message });
        }
        return;
      }
      setFormError(t(errorMessageKey(error)));
    }
  });

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-md rounded-xl border border-surface-border bg-surface-paper p-6 shadow-sm">
        <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.onboarding.title')}</h1>
        <p className="mb-5 mt-1 text-md text-ink-muted">{t('screen.onboarding.subtitle')}</p>

        {formError ? (
          <Alert severity="error" className="mb-3" role="alert">
            {formError}
          </Alert>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <TextField
            label={t('screen.onboarding.name')}
            placeholder={t('screen.onboarding.namePlaceholder')}
            fullWidth
            autoFocus
            error={Boolean(errors.name)}
            helperText={errors.name?.message}
            {...register('name')}
          />
          <TextField
            label={t('screen.onboarding.description')}
            fullWidth
            multiline
            minRows={2}
            error={Boolean(errors.description)}
            helperText={errors.description?.message}
            {...register('description')}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={createWorkspace.isPending}
            data-testid="onboarding-submit"
          >
            {createWorkspace.isPending
              ? t('screen.onboarding.pending')
              : t('screen.onboarding.submit')}
          </Button>
        </form>

        <div className="mt-4 flex flex-col gap-1 text-sm">
          {memberships.length > 0 ? (
            <Link
              to={resolveHomePath(memberships, lastWorkspaceId)}
              className="text-brand-dark focus-ring"
            >
              {t('common.back')}
            </Link>
          ) : null}
          <button
            type="button"
            className="ttb-focusable self-start border-0 bg-transparent p-0 text-left text-sm text-ink-muted underline"
            onClick={() => {
              void signOut().then(() => navigate('/signin'));
            }}
          >
            {t('screen.onboarding.signOut')}
          </button>
        </div>
      </div>
    </main>
  );
}
