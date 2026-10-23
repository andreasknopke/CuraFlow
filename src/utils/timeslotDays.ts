/**
 * CuraFlow — Day sets for Zeitfenster (Timeslots)
 *
 * Some Dienste run different hours on weekdays, at weekends or on public
 * holidays (e.g. Früh 07:00–15:30 Mon–Fri, 08:00–14:00 Sat/Sun, 09:00–12:00
 * on Feiertage). A `WorkplaceTimeslot` therefore carries a set of days in its
 * `days` column:
 *
 * - comma-separated tokens, `0` = Montag … `6` = Sonntag, plus `holiday`
 *   (e.g. `"0,1,2,3,4"` or `"5,6,holiday"`)
 * - `NULL` / empty = every day, including public holidays (historical
 *   behaviour, and the canonical value when all eight options are selected)
 *
 * The legacy single-value `weekday` column is still read as a fallback for rows
 * created before `days` existed.
 *
 * Resolution rules for a date:
 * 1. A restricted row replaces an all-day row **with the same label**, so
 *    "Früh 08:00–14:00 (Sa, So)" replaces "Früh 07:00–15:30".
 * 2. Among several matching rows with the same label, the most specific wins:
 *    a holiday row beats a weekday row, which beats an all-day row.
 * 3. All-day rows whose label is not overridden stay available, so a Dienst
 *    with Früh/Spät keeps both windows when only Früh differs.
 *
 * @module utils/timeslotDays
 */

/** Highest valid zero-based weekday (Sonntag). */
export const LAST_WEEKDAY = 6;

/** Token for public holidays inside the `days` column. */
export const HOLIDAY_TOKEN = 'holiday';

/** UI label for a timeslot without a day restriction. */
export const ALL_DAYS_LABEL = 'Alle Tage';

/** UI label for the holiday option. */
export const HOLIDAY_LABEL = 'Feiertage';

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

/** Input shape understood by {@link resolveTimeslotDays}. */
export interface TimeslotDaySource {
  /** Day-set tokens (`"0,1,2,holiday"`); `null`/empty = every day. */
  days?: string | null;
  /** Legacy single weekday; only read when `days` is empty. */
  weekday?: number | null;
  label?: string | null;
  order?: number | null;
}

/** Normalised day set of a timeslot. */
export interface TimeslotDaySet {
  /** Selected weekdays, ascending (`0` = Montag). */
  weekdays: number[];
  /** True when the row also applies on public holidays. */
  holiday: boolean;
  /** True when the row has no restriction at all (every day incl. holidays). */
  allDays: boolean;
}

const ALL_DAYS: TimeslotDaySet = { weekdays: [0, 1, 2, 3, 4, 5, 6], holiday: true, allDays: true };
const NO_DAYS: TimeslotDaySet = { weekdays: [], holiday: false, allDays: false };

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/;

/** True for integer values inside `0–6`. */
export function isWeekday(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LAST_WEEKDAY;
}

/**
 * Normalises a legacy `weekday` value.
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

/**
 * Day set of a timeslot.
 *
 * `days` wins over the legacy `weekday`. An unparseable `days` value is treated
 * as unrestricted so a corrupted string cannot hide a Dienst's windows; an
 * invalid legacy `weekday` never applies (as before).
 */
export function resolveTimeslotDays(timeslot: TimeslotDaySource | null | undefined): TimeslotDaySet {
  const raw = timeslot?.days;

  if (typeof raw === 'string' && raw.trim() !== '') {
    const weekdays = new Set<number>();
    let holiday = false;

    for (const token of raw.split(',')) {
      const cleaned = token.trim().toLowerCase();
      if (!cleaned) continue;
      if (cleaned === HOLIDAY_TOKEN) {
        holiday = true;
        continue;
      }
      const parsed = Number(cleaned);
      if (isWeekday(parsed)) weekdays.add(parsed);
    }

    if (weekdays.size === 0 && !holiday) return ALL_DAYS;
    if (weekdays.size === 7 && holiday) return ALL_DAYS;

    return { weekdays: [...weekdays].sort((a, b) => a - b), holiday, allDays: false };
  }

  const legacy = normalizeWeekday(timeslot?.weekday);
  if (legacy === null) return ALL_DAYS;
  if (legacy === undefined) return NO_DAYS;
  return { weekdays: [legacy], holiday: false, allDays: false };
}

/**
 * Column value for a day selection.
 *
 * `null` is the canonical value for "every day including holidays"; an empty
 * selection is stored the same way so a row can never become unusable.
 */
export function serializeTimeslotDays(weekdays: readonly number[], holiday: boolean): string | null {
  const unique = [...new Set(weekdays.filter(isWeekday))].sort((a, b) => a - b);
  if (unique.length === 7 && holiday) return null;

  const tokens = unique.map(String);
  if (holiday) tokens.push(HOLIDAY_TOKEN);
  return tokens.length === 0 ? null : tokens.join(',');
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

/** Short label of a single weekday (`'Mo'`) or `'–'` for invalid values. */
export function weekdayShortLabel(value: unknown): string {
  const weekday = normalizeWeekday(value);
  if (weekday === null) return ALL_DAYS_LABEL;
  if (weekday === undefined) return '–';
  return WEEKDAY_OPTIONS[weekday].short;
}

/** Long label of a single weekday (`'Montag'`) or `'Alle Tage'`. */
export function weekdayLongLabel(value: unknown): string {
  const weekday = normalizeWeekday(value);
  if (weekday === null) return ALL_DAYS_LABEL;
  if (weekday === undefined) return 'Ungültiger Wochentag';
  return WEEKDAY_OPTIONS[weekday].label;
}

/** `'Mo–Fr'`, `'Sa, So'` — consecutive runs of three or more days collapse. */
const formatWeekdayRuns = (weekdays: readonly number[]): string => {
  const sorted = [...new Set(weekdays.filter(isWeekday))].sort((a, b) => a - b);
  if (sorted.length === 0) return '';

  const parts: string[] = [];
  const flush = (start: number, end: number): void => {
    if (start === end) {
      parts.push(WEEKDAY_OPTIONS[start].short);
    } else if (end - start >= 2) {
      parts.push(`${WEEKDAY_OPTIONS[start].short}–${WEEKDAY_OPTIONS[end].short}`);
    } else {
      parts.push(WEEKDAY_OPTIONS[start].short, WEEKDAY_OPTIONS[end].short);
    }
  };

  let runStart = sorted[0];
  let previous = sorted[0];
  for (const day of sorted.slice(1)) {
    if (day === previous + 1) {
      previous = day;
      continue;
    }
    flush(runStart, previous);
    runStart = day;
    previous = day;
  }
  flush(runStart, previous);

  return parts.join(', ');
};

/** Compact label of a day set, e.g. `'Mo–Fr'`, `'Sa, So · Feiertage'`. */
export function timeslotDaysLabel(days: TimeslotDaySet): string {
  if (days.allDays) return ALL_DAYS_LABEL;

  const parts: string[] = [];
  const weekdays = formatWeekdayRuns(days.weekdays);
  if (weekdays) parts.push(weekdays);
  if (days.holiday) parts.push(HOLIDAY_LABEL);

  return parts.length > 0 ? parts.join(' · ') : ALL_DAYS_LABEL;
}

/** Compact label straight from a timeslot row. */
export function timeslotDaysLabelFor(timeslot: TimeslotDaySource | null | undefined): string {
  return timeslotDaysLabel(resolveTimeslotDays(timeslot));
}

export interface DateMatchOptions {
  /**
   * Whether the date is a public holiday. `undefined` means "unknown"; a row
   * restricted to holidays is then treated as possibly applicable so callers
   * without a holiday calendar never produce false negatives.
   */
  isHoliday?: boolean;
}

/** How well a row matches a date — used to resolve same-label conflicts. */
const matchSpecificity = (days: TimeslotDaySet, weekday: number, options?: DateMatchOptions): number => {
  if (days.allDays) return 0;
  if (days.holiday && options?.isHoliday === true) return 2;
  if (days.weekdays.includes(weekday)) return 1;
  // Holiday-only rows on a date whose holiday status is unknown.
  if (days.holiday && days.weekdays.length === 0 && options?.isHoliday === undefined) return 1;
  return -1;
};

const normalizeLabel = (label: unknown): string =>
  typeof label === 'string' ? label.trim().toLowerCase() : '';

const byOrder = <T extends TimeslotDaySource>(timeslots: readonly T[]): T[] =>
  [...timeslots].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));

/**
 * The timeslots that apply to `dateStr`, in display order.
 *
 * Unknown/invalid dates return the list unchanged — the planner then behaves
 * exactly as before the day-set feature existed.
 */
export function selectTimeslotsForDate<T extends TimeslotDaySource>(
  timeslots: readonly T[] = [],
  dateStr?: string | null,
  options?: DateMatchOptions,
): T[] {
  const weekday = isoWeekdayFromDate(dateStr);
  if (weekday === null) return byOrder(timeslots);

  const specificity = new Map<T, number>();
  const allDayLabels = new Set<string>();
  const bestByLabel = new Map<string, { timeslot: T; specificity: number }>();

  for (const timeslot of timeslots) {
    const days = resolveTimeslotDays(timeslot);
    const match = matchSpecificity(days, weekday, options);
    if (match < 0) continue;
    specificity.set(timeslot, match);

    const key = normalizeLabel(timeslot.label);
    if (days.allDays) allDayLabels.add(key);

    const current = bestByLabel.get(key);
    if (!current || match > current.specificity) {
      bestByLabel.set(key, { timeslot, specificity: match });
    }
  }

  // A restricted row that replaces an all-day row inherits that row's display
  // position, so "Früh (Sa)" stays in front of "Spät" instead of jumping
  // behind it when both rows use the same `order` value.
  const placed = new Set<T>();
  const candidates: { timeslot: T; order: number; index: number }[] = [];

  timeslots.forEach((timeslot, index) => {
    const match = specificity.get(timeslot);
    if (match === undefined) return;

    const key = normalizeLabel(timeslot.label);
    const winner = bestByLabel.get(key)?.timeslot;
    if (!winner) return;

    if (match === 0) {
      if (placed.has(winner)) return;
      placed.add(winner);
      candidates.push({ timeslot: winner, order: Number(timeslot.order) || 0, index });
      return;
    }

    if (placed.has(timeslot)) return;
    // Placed where its all-day counterpart sits (see above).
    if (allDayLabels.has(key)) return;

    placed.add(timeslot);
    candidates.push({ timeslot, order: Number(timeslot.order) || 0, index });
  });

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
export function selectTimeslotsForDates<T extends TimeslotDaySource>(
  timeslots: readonly T[] = [],
  dateStrs: readonly (string | null | undefined)[] = [],
  options?: { holidayDates?: ReadonlySet<string> },
): T[] {
  const dates = dateStrs.filter((dateStr): dateStr is string => Boolean(dateStr));
  if (dates.length === 0) return byOrder(timeslots);
  if (dates.length === 1) {
    const [dateStr] = dates;
    return selectTimeslotsForDate(timeslots, dateStr, { isHoliday: options?.holidayDates?.has(dateStr) });
  }

  const applicablePerDate = dates.map(
    (dateStr) => new Set(selectTimeslotsForDate(timeslots, dateStr, {
      isHoliday: options?.holidayDates?.has(dateStr),
    })),
  );

  return byOrder(timeslots.filter(
    (timeslot) => applicablePerDate.every((applicable) => applicable.has(timeslot)),
  ));
}

/**
 * True when a timeslot may be used on `dateStr`.
 *
 * Unrestricted rows always apply; restricted rows apply on their weekday, and
 * on holidays when the row includes the holiday token.
 */
export function isTimeslotApplicableOnDate(
  timeslot: TimeslotDaySource | null | undefined,
  dateStr?: string | null,
  options?: DateMatchOptions,
): boolean {
  if (!timeslot) return false;

  const days = resolveTimeslotDays(timeslot);
  if (days.allDays) return true;

  const weekday = isoWeekdayFromDate(dateStr);
  if (weekday === null) return true;

  if (days.weekdays.includes(weekday)) return true;
  if (days.holiday) return options?.isHoliday !== false;

  return false;
}
