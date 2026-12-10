/**
 * Pure helpers for multi-service wish submissions ("Dienstwünsche für mehrere
 * Dienste"). Kept free of React/API code so the submission logic is unit
 * testable.
 */

import { formatCompactTimeRange } from '@/utils/timeRange';

export interface WishServiceWindow {
  /** Optional timeslot label (e.g. "Früh"). */
  label?: string | null;
  start: string;
  end: string;
}

export interface WishPositionOption {
  /** Tab key: local workplace name or `ct:<shared_workplace_id>`. */
  value: string;
  /** Display label (already stripped of the "Dienst " prefix for ct: tabs). */
  label: string;
  /** Standard time windows of the underlying workplace (ordered), if any. */
  windows?: WishServiceWindow[];
}

/** Time-of-day window (HH:MM). */
export interface WishTimeWindow {
  start: string;
  end: string;
}

/**
 * Normalize a TIME value to `HH:MM`. Accepts `HH:MM` and `HH:MM:SS`.
 * Returns '' for missing/invalid input.
 */
export const normalizeTimeValue = (value?: string | null): string => {
  if (!value) return '';
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value));
  if (!match) return '';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
};

/**
 * Compact display of a service's standard windows, e.g. "7-14 · 13-21".
 *
 * A service can offer several windows (Früh 07:00-14:00, 08:00-15:00,
 * 09:00-16:00), so the full form made the row grow without bound. The compact
 * form keeps the information and fits the checkbox list.
 */
export const formatServiceWindows = (windows?: WishServiceWindow[] | null): string =>
  (windows || [])
    .map((window) => formatCompactTimeRange(window.start, window.end))
    .filter(Boolean)
    .join(' · ');

/** Like {@link formatServiceWindows} but includes the timeslot labels (for tooltips). */
export const describeServiceWindows = (windows?: WishServiceWindow[] | null): string =>
  (windows || [])
    .map((window) => {
      const start = normalizeTimeValue(window.start);
      const end = normalizeTimeValue(window.end);
      if (!start || !end) return '';
      return `${window.label ? `${window.label} ` : ''}${start}–${end}`;
    })
    .filter(Boolean)
    .join(' · ');

/**
 * Standard time window of the first selected position that carries one.
 * Used to prefill the dialog and to detect "unchanged = use standard".
 */
export const resolveDefaultTimeWindow = (
  selectedPositions: string[],
  options: WishPositionOption[],
): WishTimeWindow | undefined => {
  const byValue = new Map(options.map((option) => [option.value, option]));
  for (const value of selectedPositions) {
    const windows = byValue.get(value)?.windows;
    if (windows && windows.length > 0) {
      const start = normalizeTimeValue(windows[0].start);
      const end = normalizeTimeValue(windows[0].end);
      if (start && end) return { start, end };
    }
  }
  return undefined;
};

/**
 * Requested time window to persist, or null when it must not be stored.
 * Returns null when the window is incomplete or identical to the standard
 * window — NULL in the DB means "use the workplace's standard time window".
 */
export const resolveRequestedTimeWindow = (
  requested: { start?: string | null; end?: string | null } | undefined,
  fallback: WishTimeWindow | undefined,
): WishTimeWindow | null => {
  const start = normalizeTimeValue(requested?.start);
  const end = normalizeTimeValue(requested?.end);
  if (!start || !end) return null;
  const fallbackStart = normalizeTimeValue(fallback?.start);
  const fallbackEnd = normalizeTimeValue(fallback?.end);
  if (start === fallbackStart && end === fallbackEnd) return null;
  return { start, end };
};

/** A requested time window formatted for display, with the standard window when it differs. */
export interface WishRequestedWindowDisplay {
  /** Requested window, e.g. "08:00–16:00". */
  window: string;
  /** Standard window when known and different from the requested one. */
  standard: string | null;
}

/**
 * Display info for a wish's requested time window. Returns null when the wish
 * has no (complete) requested window. `standard` is only filled when it is
 * known and differs from the requested window.
 */
export const describeRequestedWindow = (
  requested: { start?: string | null; end?: string | null } | undefined,
  standard?: { start?: string | null; end?: string | null } | null,
): WishRequestedWindowDisplay | null => {
  const start = normalizeTimeValue(requested?.start);
  const end = normalizeTimeValue(requested?.end);
  if (!start || !end) return null;
  const stdStart = normalizeTimeValue(standard?.start);
  const stdEnd = normalizeTimeValue(standard?.end);
  const differs = !!stdStart && !!stdEnd && (stdStart !== start || stdEnd !== end);
  return { window: `${start}–${end}`, standard: differs ? `${stdStart}–${stdEnd}` : null };
};

export interface WishApprovalRules {
  service_requires_approval?: boolean;
  no_service_requires_approval?: boolean;
  /** position → requires approval override (by position name / tab key). */
  position_overrides?: Record<string, boolean>;
  auto_create_shift_on_approval?: boolean;
}

export interface ApprovalSettingLike {
  key: string;
  value?: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parse the `wish_approval_rules` system setting; undefined when absent/invalid. */
export const parseApprovalRules = (
  settings: ApprovalSettingLike[],
): WishApprovalRules | undefined => {
  const raw = settings.find((s) => s.key === 'wish_approval_rules')?.value;
  if (!raw) return undefined;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;

    const overrides = parsed.position_overrides;
    const positionOverrides: Record<string, boolean> | undefined = (() => {
      if (!isRecord(overrides)) return undefined;
      const result: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(overrides)) {
        if (typeof value === 'boolean') result[key] = value;
      }
      return Object.keys(result).length > 0 ? result : undefined;
    })();

    return {
      service_requires_approval:
        typeof parsed.service_requires_approval === 'boolean'
          ? parsed.service_requires_approval
          : undefined,
      no_service_requires_approval:
        typeof parsed.no_service_requires_approval === 'boolean'
          ? parsed.no_service_requires_approval
          : undefined,
      position_overrides: positionOverrides,
      auto_create_shift_on_approval:
        typeof parsed.auto_create_shift_on_approval === 'boolean'
          ? parsed.auto_create_shift_on_approval
          : undefined,
    };
  } catch {
    return undefined;
  }
};

/**
 * Effective status for a NEW service wish (non-admin submit). Admins always
 * decide explicitly in the dialog.
 */
export const getServiceWishStatus = (
  position: string,
  rules: WishApprovalRules | undefined,
  isAdmin: boolean,
): 'pending' | 'approved' => {
  if (isAdmin) return 'pending';
  if (!rules) return 'pending'; // default: approval required
  const override = rules.position_overrides?.[position];
  if (override !== undefined) return override ? 'pending' : 'approved';
  return rules.service_requires_approval === false ? 'approved' : 'pending';
};

/** Effective status for a NEW "Kein Dienst" wish (non-admin submit). */
export const getNoServiceWishStatus = (
  rules: WishApprovalRules | undefined,
  isAdmin: boolean,
): 'pending' | 'approved' => {
  if (isAdmin) return 'pending';
  if (!rules) return 'pending';
  return rules.no_service_requires_approval === false ? 'approved' : 'pending';
};

/** A wish as needed to decide the dialog's pre-checked services. */
export interface WishPrecheckEntry {
  type?: string | null;
  position?: string | null;
}

/**
 * Services pre-checked when the wish dialog opens for a date.
 *
 * A day that already carries service wishes keeps exactly those — adding the
 * active filter's default on top made a stored wish look duplicated. A day
 * without wishes keeps the filter/default pre-selection; a multi-day drag
 * keeps it too, because per-day wishes would be ambiguous there.
 */
export const resolvePrecheckedPositions = (
  dayWishes: WishPrecheckEntry[],
  defaultPositions: string[],
  isSingleDay: boolean,
): string[] => {
  if (!isSingleDay) return [...defaultPositions];

  const stored = dayWishes
    .filter((wish) => (wish.type === 'service' || wish.type === 'avoid_service') && wish.position)
    .map((wish) => wish.position as string);
  return stored.length > 0 ? [...new Set(stored)] : [...defaultPositions];
};

/** One desired WishRequest row: date × (position | no_service). */
export interface WishSubmissionTarget {
  date: string; // 'yyyy-MM-dd'
  position: string | null; // null for no_service
  type: 'service' | 'avoid_service' | 'no_service';
}

export interface ExistingWishLike {
  id: string;
  date: string;
  type: string;
  position?: string | null;
}

export interface WishSubmissionDiff {
  create: WishSubmissionTarget[];
  update: Array<WishSubmissionTarget & { id: string }>;
  delete: Array<{ id: string }>;
}

/** Identity key: date + position (null position for no_service). */
const wishKey = (date: string, position: string | null) => `${date}|${position ?? ''}`;

/**
 * Compute the diff between the currently stored wishes (for the relevant
 * doctor/dates) and the desired target set.
 *
 * Semantics (per-day wish-set replacement):
 * - A target matching an existing wish (same date + position) becomes an
 *   UPDATE (row keeps its id).
 * - A target without a match becomes a CREATE.
 * - Existing wishes of the affected dates that are no longer desired are
 *   DELETEd — including the opposite type: selecting services removes an
 *   existing no_service wish of those days and vice versa.
 * - `orphanIds` are always deleted unless they were updated (used for the
 *   dialog's previously-open wish whose date fell outside the chosen range).
 */
export const buildSubmissionDiff = (
  existingWishes: ExistingWishLike[],
  targets: WishSubmissionTarget[],
  orphanIds: string[] = [],
): WishSubmissionDiff => {
  const diff: WishSubmissionDiff = { create: [], update: [], delete: [] };

  const existingByKey = new Map<string, ExistingWishLike>();
  for (const w of existingWishes) {
    const pos = w.type === 'no_service' ? null : (w.position ?? null);
    existingByKey.set(wishKey(w.date, pos), w);
  }

  for (const target of targets) {
    const key = wishKey(target.date, target.position);
    const existing = existingByKey.get(key);
    if (existing) {
      diff.update.push({ ...target, id: existing.id });
      existingByKey.delete(key);
    } else {
      diff.create.push(target);
    }
  }

  const targetDates = new Set(targets.map((t) => t.date));
  const orphanSet = new Set(orphanIds);
  for (const w of existingByKey.values()) {
    if (targetDates.has(w.date) || orphanSet.has(w.id)) {
      diff.delete.push({ id: w.id });
    }
  }

  return diff;
};
