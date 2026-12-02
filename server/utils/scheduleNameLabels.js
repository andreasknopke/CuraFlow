/**
 * Name label helpers for schedule exports (Excel, ...).
 *
 * Mirrors the frontend name modes (`src/types/schedule.ts`) so that exported
 * documents use the same staff-name representation as the schedule board.
 */

/** All valid schedule name modes — must match `src/types/schedule.ts`. */
export const SCHEDULE_NAME_MODES = [
  'adaptive',
  'initials',
  'fullName',
  'lastName',
  'lastNameWithInitial',
];

/** Split "Vorname Nachname" into first name and last name. */
const splitDoctorName = (name = '') => {
  const trimmed = String(name).trim();
  if (!trimmed) return { firstName: undefined, lastName: '' };
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { firstName: undefined, lastName: parts[0] };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
};

/**
 * Build the display label for a doctor according to the requested name mode.
 *
 * - `initials`            → Kürzel (falls vorhanden), sonst voller Name.
 * - `fullName`            → voller Name ("Vorname Nachname").
 * - `lastName`            → nur der Nachname ("Köhler").
 * - `lastNameWithInitial` → Nachname mit Vornamens-Initial ("A. Köhler").
 * - `adaptive`            → voller Name. Export cells are text cells with
 *                           enough horizontal space, matching the wide-cell
 *                           branch of the adaptive UI logic.
 *
 * @param {{ name?: string, initials?: string } | null | undefined} doc
 * @param {unknown} mode One of {@link SCHEDULE_NAME_MODES}.
 * @returns {string} The label to show; '?' when no name data exists.
 */
export const getScheduleNameLabel = (doc, mode) => {
  const name = String(doc?.name || '').trim();
  const initials = String(doc?.initials || '').trim();

  if (mode === 'initials') {
    return initials || name || '?';
  }
  if (mode === 'lastName') {
    if (!name) return '?';
    return splitDoctorName(name).lastName || '?';
  }
  if (mode === 'lastNameWithInitial') {
    if (!name) return '?';
    const { firstName, lastName } = splitDoctorName(name);
    if (firstName && lastName) {
      return `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
    }
    return name;
  }
  // fullName / adaptive / unknown mode → full name (fallback Kürzel, then '?')
  return name || initials || '?';
};

/**
 * Validate an incoming name mode from a request body.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isScheduleNameMode = (value) =>
  typeof value === 'string' && SCHEDULE_NAME_MODES.includes(value);

// ── Tenant-wide Excel export settings (SystemSetting keys) ─────────

/** SystemSetting key for the staff-name representation in exports. */
export const SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY = 'excel_export_name_mode';

/** SystemSetting key for exporting shift times (von-bis) under the name. */
export const SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY = 'excel_export_include_timeslots';

/** SystemSetting key for the multi-staff cell layout (stacked vs inline). */
export const SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY = 'excel_export_name_layout';

/**
 * SystemSetting key for exporting the times of "Demonstrationen & Konsile".
 * Those workplaces store their time as free text on the workplace instead of
 * a timeslot, so it needs its own switch.
 */
export const SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY = 'excel_export_include_demo_times';

/** Valid multi-staff cell layouts — must match `exportSettings.ts`. */
export const SCHEDULE_EXPORT_NAME_LAYOUTS = ['stacked', 'inline'];

/** Name mode used when no tenant setting (and no request override) exists. */
export const DEFAULT_SCHEDULE_EXPORT_NAME_MODE = 'initials';

/** Cell layout used when no tenant setting exists yet (legacy: stacked). */
export const DEFAULT_SCHEDULE_EXPORT_NAME_LAYOUT = 'stacked';

/** True when no tenant setting (and no request override) exists. */
export const DEFAULT_SCHEDULE_EXPORT_INCLUDE_TIMESLOTS = true;

/** Demo/Konsil times are exported when no tenant setting exists yet. */
export const DEFAULT_SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES = true;

/**
 * Validate a stored name-mode SystemSetting value.
 *
 * @param {unknown} value Raw `SystemSetting.value` (e.g. "fullName").
 * @returns {string | null} The valid mode, or null when unset/invalid.
 */
export const resolveScheduleExportNameMode = (value) =>
  isScheduleNameMode(value) ? value : null;

/**
 * Validate a stored include-timeslots SystemSetting value. The value column
 * stores booleans as strings ("true"/"false"); raw booleans are accepted too.
 *
 * @param {unknown} value
 * @returns {boolean | null} The parsed flag, or null when unset/invalid.
 */
export const resolveScheduleExportIncludeTimeslots = (value) => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return null;
};

/**
 * Validate a stored include-demo-times SystemSetting value.
 *
 * @param {unknown} value
 * @returns {boolean | null} The parsed flag, or null when unset/invalid.
 */
export const resolveScheduleExportIncludeDemoTimes = (value) => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return null;
};

/**
 * Validate a stored name-layout SystemSetting value.
 *
 * @param {unknown} value Raw `SystemSetting.value` (e.g. "inline").
 * @returns {string | null} The valid layout, or null when unset/invalid.
 */
export const resolveScheduleExportNameLayout = (value) =>
  typeof value === 'string' && SCHEDULE_EXPORT_NAME_LAYOUTS.includes(value) ? value : null;

/**
 * Format "HH:MM:SS" / "HH:MM" times as a compact range "HH:MM-HH:MM"
 * (mirrors `formatTimeslotTimeRange` in the frontend).
 */
const formatTimeRange = (startTime, endTime) => {
  if (!startTime || !endTime) return null;
  return `${String(startTime).substring(0, 5)}-${String(endTime).substring(0, 5)}`;
};

/**
 * The start used to order the staff inside one position cell.
 *
 * Resolved like {@link getShiftTimeLabel} so the exported order matches the
 * order the week plan shows: the day runs Früh → Spät → Nacht.
 *
 * @param {object | null | undefined} shift
 * @param {Map<string, { workplace_id?: string; start_time?: string; end_time?: string }>} timeslotById
 * @param {object | null | undefined} workplace Workplace row (for the
 *   `timeslots_enabled` fallback).
 * @returns {string | null} Raw `HH:MM[:SS]` start, or null when unknown.
 */
export const getShiftStartTime = (shift, timeslotById = new Map(), workplace = null) => {
  if (shift?.start_time) return String(shift.start_time);
  if (shift?.timeslot_id) {
    const timeslot = timeslotById.get(String(shift.timeslot_id));
    if (timeslot?.start_time) return String(timeslot.start_time);
  }
  if (workplace?.timeslots_enabled && workplace?.id) {
    for (const timeslot of timeslotById.values()) {
      if (String(timeslot.workplace_id) === String(workplace.id)) {
        return timeslot.start_time ? String(timeslot.start_time) : null;
      }
    }
  }
  return null;
};

/** Minutes since midnight for "HH:MM[:SS]", or null when unparseable. */
const startMinutes = (value) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/**
 * Comparator for the staff of one position cell: earliest start first, then
 * the planner's own `order`. Entries without a resolvable start sort last.
 *
 * @param {(shift: object) => string | null} startTimeOf
 */
export const compareShiftsByStartTime = (startTimeOf) => (a, b) => {
  const aStart = startMinutes(startTimeOf(a));
  const bStart = startMinutes(startTimeOf(b));
  if (aStart !== null && bStart !== null && aStart !== bStart) return aStart - bStart;
  if (aStart !== null && bStart === null) return -1;
  if (aStart === null && bStart !== null) return 1;
  return (a.order || 0) - (b.order || 0);
};

/**
 * Build the time label for a shift, mirroring the frontend
 * `getShiftTimeRangeLabel` (without the part-time work-time-model
 * derivation — the raw timeslot times are exported):
 *
 * 1. explicit `start_time`/`end_time` on the shift,
 * 2. the assigned timeslot,
 * 3. the workplace's default/first timeslot when the workplace enables
 *    timeslots but the shift has no `timeslot_id`.
 *
 * @param {object | null | undefined} shift
 * @param {Map<string, { start_time?: string; end_time?: string }>} timeslotById
 * @param {object | null | undefined} workplace Workplace row (for the
 *   `timeslots_enabled` fallback).
 * @returns {string | null}
 */
export const getShiftTimeLabel = (shift, timeslotById = new Map(), workplace = null) => {
  if (shift?.start_time && shift?.end_time) {
    return formatTimeRange(shift.start_time, shift.end_time);
  }
  if (shift?.timeslot_id) {
    const timeslot = timeslotById.get(String(shift.timeslot_id));
    if (timeslot) return formatTimeRange(timeslot.start_time, timeslot.end_time);
  }
  if (workplace?.timeslots_enabled && workplace?.id) {
    for (const timeslot of timeslotById.values()) {
      if (String(timeslot.workplace_id) === String(workplace.id)) {
        return formatTimeRange(timeslot.start_time, timeslot.end_time);
      }
    }
  }
  return null;
};

/**
 * Build the time label shown next to the row name for workplaces that keep
 * their time as free text in `Workplace.time` (Demonstrationen & Konsile).
 * Mirrors the "{time} Uhr" hint in the week plan's row header.
 *
 * @param {object | null | undefined} workplace
 * @returns {string | null} e.g. "14:30 Uhr", or null when no time is stored.
 */
export const getDemoTimeLabel = (workplace) => {
  const time = typeof workplace?.time === 'string' ? workplace.time.trim() : '';
  return time ? `${time} Uhr` : null;
};
