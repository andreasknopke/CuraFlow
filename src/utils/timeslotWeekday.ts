/**
 * CuraFlow — Weekday-aware Zeitfenster (Timeslots)
 *
 * Some Dienste run different hours on weekdays than on weekends (e.g. Früh
 * 07:00–15:30 Mon–Fri, 08:00–14:00 Sat/Sun). A `WorkplaceTimeslot` can
 * therefore carry a `weekday`:
 *
 * - `0` = Montag … `6` = Sonntag
 * - `null` / `undefined` = all days (the historical behaviour)
 *
 * Days are zero-based Monday-first, matching German planning conventions
 * (`Mo` = 0). Values outside `0–6` are treated as invalid and never apply.
 *
 * Resolution rules for a given date:
 * 1. Weekday-specific rows win over "all days" rows **with the same label**
 *    (so "Früh 08:00–14:00" on Saturday replaces "Früh 07:00–15:30").
 * 2. "All days" rows whose label is *not* overridden stay available, so a
 *    Dienst with Früh/Spät keeps both windows when only Früh differs.
 * 3. If no weekday-specific row exists at all, the "all days" rows apply.
 *
 * @module utils/timeslotWeekday
 */

/** Highest valid zero-based weekday (Sonntag). */
export const LAST_WEEKDAY = 6;

/** UI label for a timeslot without a weekday restriction. */
export const ALL_DAYS_LABEL = 'Alle Tage';

export interface WeekdayOption {
  value: number;
  /** Long German name, used in selects and tooltips. */
  label: string;
  /** Two-letter abbreviation, used in dense lists and badges. */
  short: string;
}

/** Monday-first weekday options (`0` = Montag … `6` = Sonntag). */
export const WEEKDAY_OPTIONS: readonly WeekdayOption[] = [
  { value: 0, label: 'Montag', short: 'Mo' },
  { value: 1, label: 'Dienstag', short: 'Di' },
  { value: 2, label: 'Mittwoch', short: 'Mi' },
  { value: 3, label: 'Donnerstag', short: 'Do' },
  { value: 4, label: 'Freitag', short: 'Fr' },
  { value: 5, label: 'Samstag', short: 'Sa' },
  { value: 6, label: 'Sonntag', short: 'So' },
];

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/** True for integer values inside `0–6`. */
export function isWeekday(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LAST_WEEKDAY;
}

/**
 * Normalises a stored `weekday` value.
 *
 * Returns `null` for "all days" (null/undefined/empty) and `undefined` for
 * values that are present but not a valid weekday — those rows are ignored
 * rather than silently widened to every day.
 */
export function normalizeWeekday(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return isWeekday(parsed) ? parsed : undefined;
}

/** `'Alle Tage'` for unrestricted rows, otherwise the short weekday (`'Mo'`). */
export function weekdayShortLabel(value: unknown): string {
  const weekday = normalizeWeekday(value);
  if (weekday === null) return ALL_DAYS_LABEL;
  if (weekday === undefined) return '–';
  return WEEKDAY_OPTIONS[weekday].short;
}

/** Long German name (`'Montag'`) or `'Alle Tage'`. */
export function weekdayLongLabel(value: unknown): string {
  const weekday = normalizeWeekday(value);
  if (weekday === null) return ALL_DAYS_LABEL;
  if (weekday === undefined) return 'Ungültiger Wochentag';
  return WEEKDAY_OPTIONS[weekday].label;
}

/**
 * Zero-based weekday for an ISO date (`'2026-10-21'`, `'Mo' = 0`).
 *
 * Accepts ISO datetime strings too. Returns `null` when the string is not a
 * valid calendar date, so callers can fall back to unfiltered behaviour.
 */
export function isoWeekdayFromDate(dateStr: string | null | undefined): number | null {
  const match = ISO_DATE_PATTERN.exec(String(dateStr ?? ''));
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  // Reject rolled-over dates such as 2026-02-31.
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }

  // getUTCDay(): 0 = Sunday … 6 = Saturday. Shift to 0 = Monday.
  return (date.getUTCDay() + 6) % 7;
}

export interface WeekdayTimeslot {
  weekday?: number | null;
  label?: string | null;
  order?: number | null;
}

const normalizeLabel = (label: unknown): string =>
  typeof label === 'string' ? label.trim().toLowerCase() : '';

const byOrder = <T extends WeekdayTimeslot>(timeslots: readonly T[]): T[] =>
  [...timeslots].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

/**
 * The timeslots that apply to `dateStr`, in display order.
 *
 * Unknown/invalid dates return the list unchanged — the planner then behaves
 * exactly as before the weekday feature existed.
 */
export function selectTimeslotsForDate<T extends WeekdayTimeslot>(
  timeslots: readonly T[] = [],
  dateStr?: string | null,
): T[] {
  const weekday = isoWeekdayFromDate(dateStr);
  if (weekday === null) return byOrder(timeslots);

  const specific: T[] = [];
  const allDays: T[] = [];

  for (const timeslot of timeslots) {
    const slotWeekday = normalizeWeekday(timeslot.weekday);
    if (slotWeekday === null) {
      allDays.push(timeslot);
    } else if (slotWeekday === weekday) {
      specific.push(timeslot);
    }
  }

  if (specific.length === 0) return byOrder(allDays);

  const specificByLabel = new Map<string, T>();
  for (const timeslot of specific) {
    const key = normalizeLabel(timeslot.label);
    if (!specificByLabel.has(key)) specificByLabel.set(key, timeslot);
  }

  const defaultLabels = new Set(allDays.map((timeslot) => normalizeLabel(timeslot.label)));

  // A weekday row with the same label replaces the default window, so it also
  // inherits its display position — otherwise "Früh (Sa)" would jump behind
  // "Spät" when both rows use the same `order` value.

  const placed = new Set<T>();
  const candidates: { timeslot: T; order: number; index: number }[] = [];

  for (const [index, timeslot] of timeslots.entries()) {
    const key = normalizeLabel(timeslot.label);
    const slotWeekday = normalizeWeekday(timeslot.weekday);

    if (slotWeekday === null) {
      const override = specificByLabel.get(key) ?? timeslot;
      if (placed.has(override)) continue;
      placed.add(override);
      candidates.push({ timeslot: override, order: Number(timeslot.order) || 0, index });
      continue;
    }

    if (slotWeekday !== weekday || placed.has(timeslot)) continue;

    // Placed where its default counterpart is visited; without a counterpart
    // it keeps its own position in the list.
    if (defaultLabels.has(key) && specificByLabel.get(key) === timeslot) continue;

    placed.add(timeslot);
    candidates.push({ timeslot, order: Number(timeslot.order) || 0, index });
  }

  return candidates
    .sort((a, b) => (a.order - b.order) || (a.index - b.index))
    .map((candidate) => candidate.timeslot);
}

/**
 * The timeslots that apply on **every** one of `dateStrs`.
 *
 * Used for bulk assignments (e.g. a whole week at once): a window that is only
 * valid on some of the days must not be offered for all of them.
 */
export function selectTimeslotsForDates<T extends WeekdayTimeslot>(
  timeslots: readonly T[] = [],
  dateStrs: readonly (string | null | undefined)[] = [],
): T[] {
  const dates = dateStrs.filter((dateStr): dateStr is string => Boolean(dateStr));
  if (dates.length === 0) return byOrder(timeslots);
  if (dates.length === 1) return selectTimeslotsForDate(timeslots, dates[0]);

  const applicablePerDate = dates.map(
    (dateStr) => new Set(selectTimeslotsForDate(timeslots, dateStr)),
  );

  return byOrder(timeslots.filter(
    (timeslot) => applicablePerDate.every((applicable) => applicable.has(timeslot)),
  ));
}

/**
 * True when a timeslot may be used on `dateStr`.
 *
 * Unrestricted rows always apply; weekday rows only on their weekday.
 */
export function isTimeslotApplicableOnDate(
  timeslot: WeekdayTimeslot | null | undefined,
  dateStr?: string | null,
): boolean {
  if (!timeslot) return false;

  const slotWeekday = normalizeWeekday(timeslot.weekday);
  if (slotWeekday === null) return true;
  // An unusable stored value never applies, regardless of the date.
  if (slotWeekday === undefined) return false;

  const dateWeekday = isoWeekdayFromDate(dateStr);
  if (dateWeekday === null) return true;

  return slotWeekday === dateWeekday;
}
