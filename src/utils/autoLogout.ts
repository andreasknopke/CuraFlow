/**
 * Auto-logout ("Automatisches Abmelden") preference helpers.
 *
 * The "Heute nicht" choice is stored server-side as `auto_logout_disabled_until`
 * (a MySQL DATETIME at 23:59:59 local time). That timestamp expires at the end of
 * the day it was set for, which is the intended behaviour: the suspension covers
 * exactly one working day.
 *
 * Because the expiry is a timestamp, the setting would otherwise fall back to the
 * 15-minute default on the next day. To keep the choice stable across days, the
 * last explicit choice is mirrored into `localStorage` and used as the fallback
 * whenever the server-side value has expired or is missing.
 *
 * The cache is scoped per user id: a shared workstation must not inherit the
 * choice of whoever last logged in there.
 */

/** Prefix of the local cache key holding the last explicit choice. */
export const AUTO_LOGOUT_CHOICE_KEY_PREFIX = 'curaflow_auto_logout_choice';

export type AutoLogoutChoice = '15' | '30' | '60' | 'off';

/** The subset of the user record that carries the auto-logout preferences. */
export interface AutoLogoutPreferences {
  id?: string;
  auto_logout_minutes?: number | null;
  auto_logout_disabled_until?: string | null;
}

const VALID_CHOICES: readonly AutoLogoutChoice[] = ['15', '30', '60', 'off'];

/** True when a `disabledUntil` timestamp is still in the future. */
export function isAutoLogoutSuspended(disabledUntil: string | null | undefined): boolean {
  if (typeof disabledUntil !== 'string' || disabledUntil === '') return false;
  // MySQL DATETIME ("YYYY-MM-DD HH:mm:ss") is local time; normalise for Date.parse.
  const until = Date.parse(disabledUntil.replace(' ', 'T'));
  return Number.isFinite(until) && until > Date.now();
}

function cacheKey(userId: string): string {
  return `${AUTO_LOGOUT_CHOICE_KEY_PREFIX}:${userId}`;
}

function isStoredChoice(value: unknown): value is AutoLogoutChoice {
  return typeof value === 'string' && (VALID_CHOICES as readonly string[]).includes(value);
}

/** Read the cached choice for one user, or null when nothing usable is cached. */
export function getCachedAutoLogoutChoice(userId: string | undefined): AutoLogoutChoice | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(cacheKey(userId));
    return isStoredChoice(raw) ? raw : null;
  } catch (e) {
    console.warn('[AutoLogout] Failed to read cached choice:', e);
    return null;
  }
}

/** Persist the choice the user explicitly picked, for later sessions. */
export function setCachedAutoLogoutChoice(userId: string | undefined, choice: AutoLogoutChoice): void {
  if (!userId) return;
  try {
    localStorage.setItem(cacheKey(userId), choice);
  } catch (e) {
    console.warn('[AutoLogout] Failed to cache choice:', e);
  }
}

/**
 * The choice to preselect in the configuration dialog.
 *
 * Precedence: an unexpired server-side suspension wins (that is the authoritative
 * "Heute nicht"), otherwise the cached choice, otherwise the stored duration.
 */
export function resolveAutoLogoutChoice(user: AutoLogoutPreferences | null | undefined): AutoLogoutChoice {
  if (isAutoLogoutSuspended(user?.auto_logout_disabled_until)) return 'off';
  const cached = getCachedAutoLogoutChoice(user?.id);
  if (cached) return cached;
  if (user?.auto_logout_minutes === 30) return '30';
  if (user?.auto_logout_minutes === 60) return '60';
  return '15';
}

/**
 * The effective idle window in minutes, or null when auto-logout is suspended.
 * Feeds the idle timer from the cached choice once the server-side suspension has
 * expired — i.e. on the day after "Heute nicht" was selected.
 */
export function resolveIdleMinutes(user: AutoLogoutPreferences | null | undefined): number | null {
  if (isAutoLogoutSuspended(user?.auto_logout_disabled_until)) return null;
  const cached = getCachedAutoLogoutChoice(user?.id);
  if (cached === 'off') return null;
  if (cached === '30') return 30;
  if (cached === '60') return 60;
  if (cached === '15') return 15;
  return typeof user?.auto_logout_minutes === 'number' ? user.auto_logout_minutes : null;
}

/** Format a Date as the MySQL DATETIME string the backend stores verbatim. */
export function toMysqlDateTime(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Timestamp at the end of the current day — the "Heute nicht" expiry. */
export function endOfTodayMysqlDateTime(): string {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 0);
  return toMysqlDateTime(endOfToday);
}
