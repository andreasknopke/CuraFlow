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

/** Resolve the idle window in minutes: explicit override > env > default. */
function resolveMinutes(override?: number | null): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }

  const raw: unknown = import.meta.env.VITE_IDLE_TIMEOUT_MINUTES;
  if (typeof raw === 'string' && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return DEFAULT_IDLE_MINUTES;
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

export interface IdleTimeoutOptions {
  /** Explicit duration override (minutes). Falls back to env/default when unset. */
  minutes?: number | null;
  /** Timestamp until which the auto-logout is suspended ("heute nicht"). */
  disabledUntil?: string | null;
}

/**
 * @param enabled  Whether the session is active (only then is the timer armed).
 * @param onTimeout Callback fired after the idle window elapses.
 * @param options  Per-user overrides (duration and one-day suspension).
 */
export function useIdleTimeout(
  enabled: boolean,
  onTimeout: () => void,
  options: IdleTimeoutOptions = {},
): void {
  const callbackRef = useRef(onTimeout);
  callbackRef.current = onTimeout;

  const minutes = resolveMinutes(options.minutes);
  const suspended =
    typeof options.disabledUntil === 'string' &&
    options.disabledUntil !== '' &&
    new Date(options.disabledUntil).getTime() > Date.now();

  useEffect(() => {
    if (!enabled || suspended) return;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const reset = (): void => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        callbackRef.current();
      }, minutes * 60_000);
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
  }, [enabled, suspended, minutes]);
}
