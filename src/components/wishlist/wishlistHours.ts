import { addDays, endOfMonth, format, isWeekend, startOfMonth, startOfWeek } from 'date-fns';
import { de } from 'date-fns/locale';
import type { ShiftEntry, WishRequest } from '@/types';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';

/**
 * Hours shown in the Wunschkiste (month overview).
 *
 * Deliberately separate from the schedule's display helpers: this module is
 * pure (no UI imports) so it is cheap to test, and it reports *scheduled*
 * duration rather than the plan's FTE-scaled presence.
 *
 * Buckets (per the agreed definition):
 *  - worked   → shifts before today  (already done)
 *  - planned  → shifts from today on (already scheduled)
 *  - wished   → still open wishes with a resolvable window (not yet scheduled)
 *  - weekends → weekend days in the period that carry a shift
 */

export type HoursMetric = 'worked' | 'planned' | 'wished' | 'weekends';

/** Which periods the summary breaks down into. */
export type HoursPeriod = 'week' | 'month' | 'both';

export const HOURS_METRIC_LABELS: Record<HoursMetric, string> = {
  worked: 'Geleistet',
  planned: 'Geplant',
  wished: 'Gewünscht',
  weekends: 'Wochenenden',
};

export const HOURS_PERIOD_LABELS: Record<HoursPeriod, string> = {
  week: 'Pro Woche',
  month: 'Pro Monat',
  both: 'Woche und Monat',
};

export const HOURS_METRIC_TOOLTIPS: Record<HoursMetric, string> = {
  worked: 'Bereits geleistete Stunden (Schichten vor heute)',
  planned: 'Geplante Stunden (Schichten ab heute)',
  wished: 'Gewünschte Stunden aus offenen Wünschen',
  weekends: 'Anzahl gearbeiteter Wochenendtage',
};

/** True for metrics that count hours (as opposed to days). */
export const isHourMetric = (metric: HoursMetric): boolean => metric !== 'weekends';

export interface WishlistHoursSettings {
  enabled: boolean;
  period: HoursPeriod;
  metrics: Record<HoursMetric, boolean>;
}

/** Off by default; when enabled the month totals are shown. */
export const DEFAULT_WISHLIST_HOURS_SETTINGS: WishlistHoursSettings = {
  enabled: false,
  period: 'month',
  metrics: { worked: true, planned: true, wished: true, weekends: false },
};

const HOURS_METRICS: HoursMetric[] = ['worked', 'planned', 'wished', 'weekends'];
const HOURS_PERIODS: HoursPeriod[] = ['week', 'month', 'both'];

/** Parse the persisted user preference, falling back per-field. */
export const parseWishlistHoursSettings = (raw: unknown): WishlistHoursSettings => {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_WISHLIST_HOURS_SETTINGS };

  const source = parsed as Record<string, unknown>;
  const metrics = { ...DEFAULT_WISHLIST_HOURS_SETTINGS.metrics };
  const rawMetrics = source.metrics;
  if (rawMetrics && typeof rawMetrics === 'object') {
    const metricSource = rawMetrics as Record<string, unknown>;
    for (const metric of HOURS_METRICS) {
      if (typeof metricSource[metric] === 'boolean') metrics[metric] = metricSource[metric] as boolean;
    }
  }

  const period = source.period;
  return {
    enabled: source.enabled === true,
    period: HOURS_PERIODS.includes(period as HoursPeriod) ? (period as HoursPeriod) : 'month',
    metrics,
  };
};

export const serializeWishlistHoursSettings = (settings: WishlistHoursSettings): string =>
  JSON.stringify({
    enabled: Boolean(settings?.enabled),
    period: settings?.period ?? 'month',
    metrics: {
      worked: Boolean(settings?.metrics?.worked),
      planned: Boolean(settings?.metrics?.planned),
      wished: Boolean(settings?.metrics?.wished),
      weekends: Boolean(settings?.metrics?.weekends),
    },
  });

export interface HoursSummary {
  workedMinutes: number;
  plannedMinutes: number;
  /** Minutes of weeks that fall in the period. */
  wishedMinutes: number;
  weekendsWorked: number;
}

export const emptyHoursSummary = (): HoursSummary => ({
  workedMinutes: 0,
  plannedMinutes: 0,
  wishedMinutes: 0,
  weekendsWorked: 0,
});

interface TimeslotLike {
  id: string;
  days?: string | null;
  weekday?: number | null;
  order?: number | null;
  label?: string | null;
  start_time?: string | null;
  end_time?: string | null;
}

export interface HoursLookups {
  /** timeslot id → its window. */
  timeslotById: Map<string, TimeslotLike>;
  /** workplace NAME → its timeslots; the applicable one is resolved per date. */
  timeslotsByWorkplaceName: Map<string, TimeslotLike[]>;
  /** Optional holiday check so holiday-only windows are used on Feiertagen. */
  isHolidayDate?: (dateStr: string) => boolean;
}

/**
 * First window of a Dienst that applies on the given date — weekday- and
 * holiday-specific rows win over all-day rows with the same label.
 */
const defaultTimeslotFor = (
  position: string | null | undefined,
  dateStr: string | null | undefined,
  lookups: HoursLookups,
): TimeslotLike | null => {
  if (!position) return null;
  const timeslots = lookups.timeslotsByWorkplaceName.get(position);
  if (!timeslots || timeslots.length === 0) return null;

  const isHoliday = dateStr && lookups.isHolidayDate ? lookups.isHolidayDate(dateStr) : undefined;
  return selectTimeslotsForDate(timeslots, dateStr, { isHoliday })[0] ?? null;
};

/** 'HH:MM' or 'HH:MM:SS' → minutes since midnight. */
const timeToMinutes = (value: unknown): number | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parts = value.trim().split(':');
  if (parts.length < 2) return null;
  const hours = Number(parts[0]);
  const minutes = Number(parts[1]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
};

/** Duration of a window, treating an end ≤ start as spanning midnight. */
const windowMinutes = (start: unknown, end: unknown): number | null => {
  const from = timeToMinutes(start);
  let to = timeToMinutes(end);
  if (from === null || to === null) return null;
  if (to <= from) to += 24 * 60;
  const minutes = to - from;
  return minutes > 0 ? minutes : null;
};

/**
 * Scheduled minutes of a shift: its own times first (an individually adjusted
 * window), then its timeslot, then the workplace's default timeslot.
 * Returns null when nothing can be resolved.
 */
export const getShiftMinutes = (
  shift: ShiftEntry,
  lookups: HoursLookups,
): number | null => {
  const explicit = windowMinutes(shift.start_time, shift.end_time);
  if (explicit !== null) return explicit;

  if (shift.timeslot_id) {
    const slot = lookups.timeslotById.get(String(shift.timeslot_id));
    const fromSlot = slot ? windowMinutes(slot.start_time, slot.end_time) : null;
    if (fromSlot !== null) return fromSlot;
    return null; // a referenced but unknown slot is not substituted
  }

  if (shift.position) {
    const slot = defaultTimeslotFor(shift.position, shift.date, lookups);
    const fromDefault = slot ? windowMinutes(slot.start_time, slot.end_time) : null;
    if (fromDefault !== null) return fromDefault;
  }

  return null;
};

/** Requested/standard minutes of a wish; null when it has no usable window. */
export const getWishMinutes = (
  wish: WishRequest,
  lookups: HoursLookups,
): number | null => {
  const requested = windowMinutes(wish.requested_time_window_start, wish.requested_time_window_end);
  if (requested !== null) return requested;

  const slot = defaultTimeslotFor(wish.position, wish.date, lookups);
  return slot ? windowMinutes(slot.start_time, slot.end_time) : null;
};

export interface HoursSummaryInput {
  shifts: ShiftEntry[];
  wishes: WishRequest[];
  doctorId: string;
  /** Inclusive ISO date bounds. */
  from: string;
  to: string;
  /** Today's ISO date — splits worked from planned. */
  today: string;
  lookups: HoursLookups;
}

/**
 * Hours for one employee in the given period.
 *
 * A wish is only counted as "wished" when that day has no shift yet — a day
 * already scheduled is part of worked/planned, and counting both would
 * double-count the same day.
 */
export const summariseWishlistHours = ({
  shifts,
  wishes,
  doctorId,
  from,
  to,
  today,
  lookups,
}: HoursSummaryInput): HoursSummary => {
  const summary = emptyHoursSummary();
  const inPeriod = (date: unknown): date is string => {
    const value = typeof date === 'string' ? date.slice(0, 10) : '';
    return value >= from && value <= to;
  };

  const scheduledWeekendDays = new Set<string>();

  for (const shift of shifts) {
    if (String(shift.doctor_id) !== String(doctorId)) continue;
    if (!inPeriod(shift.date)) continue;

    const minutes = getShiftMinutes(shift, lookups);
    if (minutes === null) continue;

    const dateStr = String(shift.date).slice(0, 10);
    if (dateStr < today) summary.workedMinutes += minutes;
    else summary.plannedMinutes += minutes;

    if (isWeekend(new Date(`${dateStr}T00:00:00`))) {
      scheduledWeekendDays.add(dateStr);
    }
  }
  summary.weekendsWorked = scheduledWeekendDays.size;

  const scheduledDates = new Set(
    shifts
      .filter((s) => String(s.doctor_id) === String(doctorId) && inPeriod(s.date))
      .map((s) => String(s.date).slice(0, 10)),
  );

  for (const wish of wishes) {
    if (String(wish.doctor_id) !== String(doctorId)) continue;
    // Only open wishes: approved ones are already scheduled.
    if (wish.status !== 'pending') continue;
    if (wish.type !== 'service') continue;
    if (!inPeriod(wish.date)) continue;
    if (scheduledDates.has(String(wish.date).slice(0, 10))) continue;

    const minutes = getWishMinutes(wish, lookups);
    if (minutes !== null) summary.wishedMinutes += minutes;
  }

  return summary;
};

export interface HoursPeriodRange {
  key: string;
  /** Display label, e.g. "KW 41" or "Oktober". */
  label: string;
  from: string;
  to: string;
}

/** Whole month as one range. */
export const monthRange = (year: number, month: number): HoursPeriodRange => {
  const first = startOfMonth(new Date(year, month, 1));
  const last = endOfMonth(first);
  return {
    key: format(first, 'yyyy-MM'),
    label: format(first, 'MMMM', { locale: de }),
    from: format(first, 'yyyy-MM-dd'),
    to: format(last, 'yyyy-MM-dd'),
  };
};

/**
 * Calendar weeks (Mon–Sun) overlapping the month, clipped to the month bounds
 * so the weekly figures sum to the monthly total.
 */
export const weekRangesInMonth = (year: number, month: number): HoursPeriodRange[] => {
  const first = startOfMonth(new Date(year, month, 1));
  const last = endOfMonth(first);
  const ranges: HoursPeriodRange[] = [];

  let cursor = startOfWeek(first, { weekStartsOn: 1 });
  while (cursor <= last) {
    const weekEnd = addDays(cursor, 6);
    const from = cursor < first ? first : cursor;
    const to = weekEnd > last ? last : weekEnd;
    ranges.push({
      key: format(cursor, "yyyy-'W'II"),
      label: `KW ${format(cursor, 'II')}`,
      from: format(from, 'yyyy-MM-dd'),
      to: format(to, 'yyyy-MM-dd'),
    });
    cursor = addDays(cursor, 7);
  }

  return ranges;
};

/** Minutes → '35' / '35,5' (hours, one decimal, German separator). */
export const formatHours = (minutes: number): string => {
  const hours = Math.round((minutes / 60) * 10) / 10;
  return String(hours).replace('.', ',');
};

/** Tone of a period label segment — drives its colour in the UI. */
export type HoursTone = 'worked' | 'planned' | 'wished' | 'weekends';

export interface HoursSegment {
  key: string;
  text: string;
  tone: HoursTone;
}

/**
 * Break a period into coloured segments for a compact label:
 * worked (grey), planned (dark green), wished (light green), weekends.
 *
 * `enabled` mirrors the user's metric checkboxes. Only non-zero values are
 * emitted; an empty period yields a single neutral `0h` segment.
 */
export const formatHoursSegments = (
  breakdown: {
    workedMinutes: number;
    plannedMinutes: number;
    wishedMinutes: number;
    weekendsWorked: number;
  },
  enabled: Record<HoursMetric, boolean>,
): HoursSegment[] => {
  const segments: HoursSegment[] = [];

  if (enabled.worked && breakdown.workedMinutes > 0) {
    segments.push({ key: 'worked', text: `${formatHours(breakdown.workedMinutes)}h`, tone: 'worked' });
  }
  if (enabled.planned && breakdown.plannedMinutes > 0) {
    segments.push({ key: 'planned', text: `+${formatHours(breakdown.plannedMinutes)}h`, tone: 'planned' });
  }
  if (enabled.wished && breakdown.wishedMinutes > 0) {
    segments.push({ key: 'wished', text: `+${formatHours(breakdown.wishedMinutes)}h`, tone: 'wished' });
  }
  if (enabled.weekends && breakdown.weekendsWorked > 0) {
    segments.push({ key: 'weekends', text: `${breakdown.weekendsWorked} WE`, tone: 'weekends' });
  }

  if (segments.length === 0) {
    segments.push({ key: 'zero', text: '0h', tone: 'worked' });
  }
  return segments;
};
