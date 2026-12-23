import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * FR-14 / §5.5 — screen-reader announcements.
 *
 * A tiny pub/sub so any component (the DnD layer, a mutation's `onError`) can announce
 * without prop-drilling. `LiveRegion` subscribes to the same channels and renders the two
 * `aria-live` nodes. Announcements are `polite` for successes and `assertive` for failures,
 * so a rollback is heard as well as seen.
 */

export type Politeness = 'polite' | 'assertive';

type Listener = (message: string) => void;

const channels: Record<Politeness, Set<Listener>> = {
  polite: new Set<Listener>(),
  assertive: new Set<Listener>(),
};

/** Delay between clearing and writing so an identical message is read again. */
const REWRITE_DELAY_MS = 30;

export function emitAnnouncement(politeness: Politeness, message: string): void {
  if (!message) return;
  for (const listener of channels[politeness]) {
    listener(message);
  }
}

export function subscribeToAnnouncements(politeness: Politeness, listener: Listener): () => void {
  channels[politeness].add(listener);
  return () => {
    channels[politeness].delete(listener);
  };
}

export interface Announcer {
  announce: (message: string) => void;
  announceError: (message: string) => void;
}

export function useAnnouncer(): Announcer {
  const announce = useCallback((message: string) => emitAnnouncement('polite', message), []);
  const announceError = useCallback((message: string) => emitAnnouncement('assertive', message), []);
  return useMemo<Announcer>(() => ({ announce, announceError }), [announce, announceError]);
}

/** Used by `LiveRegion`: the text currently living in one `aria-live` channel. */
export function useAnnouncementChannel(politeness: Politeness): string {
  const [message, setMessage] = useState('');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToAnnouncements(politeness, (next) => {
      setMessage('');
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        setMessage(next);
        timerRef.current = null;
      }, REWRITE_DELAY_MS);
    });
    return () => {
      unsubscribe();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [politeness]);

  return message;
}
