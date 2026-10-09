/**
 * CuraFlow — PWA app badge
 *
 * Mirrors an unread count onto the installed app icon. Browsers without the
 * Badging API (and non-installed tabs) simply ignore it, so this is a
 * progressive enhancement, never a requirement.
 *
 * @module hooks/useAppBadge
 */

import * as React from 'react';

/** Structural view of the (optional) Badging API — not in every TS lib/browser. */
interface BadgingApi {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

/** Apply or clear the app badge; resolves quietly when unsupported. */
export async function applyAppBadge(count: number): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const badging = navigator as unknown as BadgingApi;
  try {
    if (count > 0 && typeof badging.setAppBadge === 'function') {
      await badging.setAppBadge(count);
    } else if (count <= 0 && typeof badging.clearAppBadge === 'function') {
      await badging.clearAppBadge();
    }
  } catch {
    // A denied or unavailable badge must never break the page.
  }
}

/**
 * Reflect `count` on the app icon. Clearing happens at zero, and again when the
 * component unmounts so a stale badge never outlives the session.
 */
export function useAppBadge(count: number): void {
  React.useEffect(() => {
    void applyAppBadge(count);
  }, [count]);

  React.useEffect(() => () => { void applyAppBadge(0); }, []);
}
