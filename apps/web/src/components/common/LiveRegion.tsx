import { createPortal } from 'react-dom';
import { useAnnouncementChannel } from '@/hooks/useAnnouncer';

/**
 * §5.9 — exactly two live regions for the whole app, portalled to `<body>`:
 * `polite` for board moves ("Moved GEN-12 to In Progress") and `assertive` for failures.
 * Components never render their own live region; they call `useAnnouncer()`.
 */

export const LIVE_REGION_IDS = {
  polite: 'ttb-live-polite',
  assertive: 'ttb-live-assertive',
} as const;

export function LiveRegion(): JSX.Element | null {
  const polite = useAnnouncementChannel('polite');
  const assertive = useAnnouncementChannel('assertive');

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div
        id={LIVE_REGION_IDS.polite}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="ttb-sr-only"
      >
        {polite}
      </div>
      <div
        id={LIVE_REGION_IDS.assertive}
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="ttb-sr-only"
      >
        {assertive}
      </div>
    </>,
    document.body,
  );
}
