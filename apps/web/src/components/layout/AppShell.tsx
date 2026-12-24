import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { LiveRegion } from '@/components/common/LiveRegion';
import { SideRail } from './SideRail';
import { TopBar } from './TopBar';
import { VerifyEmailBanner } from './VerifyEmailBanner';

/**
 * T-24 — the app shell: `<nav>` rail + header + `<main>` landmark, the skip link first in tab
 * order, an offline banner driven by `navigator.onLine`, and the two live regions.
 */
export function AppShell(): JSX.Element {
  const { t } = useTranslation();
  const [offline, setOffline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? false : navigator.onLine === false,
  );

  useEffect(() => {
    const handleOnline = (): void => setOffline(false);
    const handleOffline = (): void => setOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return (
    <div className="flex h-screen min-h-screen overflow-hidden bg-surface-page">
      <a href="#main-content" className="skip-link">
        {t('component.appShell.skip')}
      </a>
      <SideRail />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <VerifyEmailBanner />
        {offline ? (
          <div
            role="status"
            className="border-b border-state-warning-tint bg-state-warning-tint px-4 py-1.5 text-sm text-state-warning"
          >
            {t('component.appShell.offline')}
          </div>
        ) : null}
        <main id="main-content" tabIndex={-1} className="min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
      <LiveRegion />
    </div>
  );
}
