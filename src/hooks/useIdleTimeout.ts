import { useEffect, useRef } from 'react';

/**
 * Inactivity timeout that automatically logs the user out (auto-logoff).
 *
 * CuraFlow has no server-side session invalidation and the JWT lives for 24 h,
 * so an idle workstation stays operable for up to a full day. In a shared
 * hospital environment this hook is the compensating control: after a fixed
 * period without user interaction the session is terminated client-side.
 *
 * The idle duration is configurable via `VITE_IDLE_TIMEOUT_MINUTES` and
 * defaults to 15 minutes.
 */

const DEFAULT_IDLE_MINUTES = 15;

function resolveIdleMillis(): number {
  const raw: unknown = import.meta.env.VITE_IDLE_TIMEOUT_MINUTES;
  if (typeof raw !== 'string' || raw === '') return DEFAULT_IDLE_MINUTES * 60_000;

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_IDLE_MINUTES * 60_000;

  return parsed * 60_000;
}

// Activity events that reset the countdown. Any real user interaction counts;
// passive events (mousemove over a background tab) are intentionally NOT
// enough to keep the session alive on their own, but a plain move is included
// as a common, low-friction "I am here" signal for normal desktop use.
const ACTIVITY_EVENTS = [
  'mousedown',
  'keydown',
  'scroll',
  'touchstart',
  'touchmove',
  'mousemove',
] as const;

/**
 * @param enabled   Whether the session is active (only then is the timer armed).
 * @param onTimeout Callback fired after the idle window elapses.
 */
export function useIdleTimeout(enabled: boolean, onTimeout: () => void): void {
  const callbackRef = useRef(onTimeout);
  callbackRef.current = onTimeout;

  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const reset = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        callbackRef.current();
      }, resolveIdleMillis());
    };

    const onActivity = (): void => {
      reset();
    };

    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }

    // Arm the initial countdown.
    reset();

    return () => {
      if (timer) clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
    };
  }, [enabled]);
}
