import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import type { UpdateProfileInput } from '@ttb/shared';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { TableSkeleton } from '@/components/common/Skeletons';
import { ProfileSettings } from '@/components/settings/ProfileSettings';
import { useAuth } from '@/contexts/AuthContext';
import { useUpdateProfile } from '@/hooks/useProfile';

/**
 * S14 — outside the workspace shell (`RequireAuth` only): your profile belongs to you, not to
 * a workspace.
 */
export function ProfileScreen(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, signOut, refresh } = useAuth();
  const updateProfile = useUpdateProfile();
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const savedTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
  }, []);

  const handleSave = (values: UpdateProfileInput): void => {
    setSaveError(null);
    updateProfile.mutate(values, {
      onSuccess: () => {
        setSaved(true);
        if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
        savedTimer.current = window.setTimeout(() => setSaved(false), 3000);
      },
      onError: (error) => setSaveError(error),
    });
  };

  const handleSignOut = (): void => {
    void signOut().then(() => navigate('/signin'));
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.profile.title')}</h1>
          <p className="m-0 mt-1 text-md text-ink-muted">{t('screen.profile.subtitle')}</p>
        </div>
        <Link to="/" className="text-sm text-brand-dark focus-ring">
          {t('common.back')}
        </Link>
      </header>

      {!user ? (
        <>
          <TableSkeleton rows={3} />
          <ErrorPanel message={t('screen.profile.loadError')} onRetry={() => void refresh()} />
        </>
      ) : (
        <ProfileSettings
          user={user}
          pending={updateProfile.isPending}
          saved={saved}
          onSave={handleSave}
          onSignOut={handleSignOut}
          serverError={saveError}
        />
      )}
    </main>
  );
}
