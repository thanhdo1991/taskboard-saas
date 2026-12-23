import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { server } from './msw/server';

/**
 * T-39 — the jsdom harness: jest-dom matchers, MSW lifecycle, and the browser APIs jsdom does
 * not implement (matchMedia for MUI's `useMediaQuery`, ResizeObserver for dnd-kit's measuring,
 * scrollIntoView for MUI menus, and a clipboard stub for "Copy link").
 */

if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  });
}

class ResizeObserverStub implements ResizeObserver {
  observe(): void {
    /* no-op */
  }
  unobserve(): void {
    /* no-op */
  }
  disconnect(): void {
    /* no-op */
  }
}

if (typeof window.ResizeObserver === 'undefined') {
  window.ResizeObserver = ResizeObserverStub;
  globalThis.ResizeObserver = ResizeObserverStub;
}

if (typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    /* no-op */
  };
}

if (typeof Element.prototype.animate !== 'function') {
  // MUI transitions call `animate` on some components; a minimal stub keeps them happy.
  Element.prototype.animate = function animate(): Animation {
    return {
      cancel: () => undefined,
      finish: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      play: () => undefined,
      pause: () => undefined,
      onfinish: null,
    } as unknown as Animation;
  };
}

if (!navigator.clipboard) {
  const writeText = async (text: string): Promise<void> => {
    (window as unknown as { __copiedText?: string }).__copiedText = text;
  };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});
