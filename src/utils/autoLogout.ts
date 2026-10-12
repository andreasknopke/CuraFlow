/**
 * Auto-logout ("Automatisches Abmelden") preference helpers.
 *
 * The "Heute nicht" choice is stored server-side as `auto_logout_disabled_until`
 * (a MySQL DATETIME 24 h after it was set). The suspension therefore covers a
 * full day regardless of when during the day it was selected — a user who picks
 * "Heute nicht" in the evening is not logged out again the next morning.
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
export function isAutoLogoutSuspended(disabledUntil: string | Date | null | undefined): boolean {
  if (disabledUntil === null || disabledUntil === undefined || disabledUntil === '') return false;
  if (disabledUntil instanceof Date) return Number.isFinite(disabledUntil.getTime()) && disabledUntil.getTime() > Date.now();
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

/** Hours a "Heute nicht" suspension stays active after it was selected. */
export const AUTO_LOGOUT_SUSPENSION_HOURS = 24;

/** Expiry of a "Heute nicht" suspension: 24 h from now. */
export function suspensionUntilMysqlDateTime(): string {
  const until = new Date();
  until.setHours(until.getHours() + AUTO_LOGOUT_SUSPENSION_HOURS);
  return toMysqlDateTime(until);
}
