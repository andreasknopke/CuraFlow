/**
 * CuraFlow — Auto-Frei (Auto-Free) Date Calculator
 *
 * For a given date and a set of holidays, determines the next valid working day.
 * If the next day is a weekend or public holiday, returns null (no "frei" marker needed).
 *
 * Also owns the predicate that decides whether a pool/shared shift is an
 * auto-frei source. That predicate used to be copy-pasted into three consumers
 * (ScheduleBoard, ServiceStaffing ×2); the "server not yet redeployed" fallback
 * it carried is gone: `/api/groups/visible-shifts` always serialises
 * `auto_off: Boolean(...)`, so `auto_off` is never null in practice.
 *
 * @module utils/autoFrei
 */

import { addDays, format, parseISO } from 'date-fns';

/** The fields the auto-frei source predicate needs. Pool shifts carry them. */
export interface AutoFreiSource {
  auto_off?: boolean | null;
}

/**
 * Whether a pool/shared shift generates a "Frei" on the next working day.
 *
 * Explicit `auto_off` only. The historical fallback (`auto_off` missing →
 * category 'Dienste') was a deploy-window workaround; the API has serialised
 * `auto_off` as a boolean since the shared-workplace column landed, so the
 * fallback never fired.
 */
export function isAutoFreiSource(shift: AutoFreiSource): boolean {
  return shift.auto_off === true;
}

/**
 * Returns the next working day after `dateStr` as 'yyyy-MM-dd',
 * or null if the next day is a weekend or public holiday.
 *
 * @param dateStr — ISO date string (e.g. "2026-06-29")
 * @param isPublicHoliday — Function that returns true for a given Date if it's a holiday
 */
export function getAutoFreiDate(
  dateStr: string,
  isPublicHoliday?: (date: Date) => unknown,
): string | null {
  const nextDay = addDays(parseISO(dateStr), 1);
  const dayOfWeek = nextDay.getDay();
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  // The callback may return a boolean, a PublicHolidayResult, or null — only
  // truthiness matters here, so `unknown` keeps every caller type-compatible
  // without casts. The callback MUST be a function: wrapping a value (or
  // another function) in `() => …` here would make every day look like a
  // holiday and silently disable auto-frei (regression 2026-08).
  const isHoliday = Boolean(isPublicHoliday?.(nextDay));

  if (isWeekend || isHoliday) {
    return null;
  }

  return format(nextDay, 'yyyy-MM-dd');
}
