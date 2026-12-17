/**
 * Staffing-plan availability — a server-side port of the frontend's
 * `isDoctorAvailable` (src/components/schedule/staffingUtils.ts) so the
 * rotation-mirror sync suppresses a mirror row exactly when the scheduler would
 * not place the doctor.
 *
 * The frontend logic is intentionally reproduced here (same code sets, same
 * status-range and FTE rules) instead of importing it, because `src/` is a
 * browser bundle and must not be imported by `server/`.
 *
 * @module utils/staffingAvailability
 */

export interface AvailabilityDoctor {
  id: string;
  fte?: number | string | null;
  contract_start_date?: string | null;
  contract_end_date?: string | null;
}

export interface AvailabilityPlanEntry {
  doctor_id: string;
  year: number;
  month: number;
  value?: string | number | null;
  status_start_day?: number | null;
  status_end_day?: number | null;
}

const STAFFING_PLAN_UNAVAILABLE_CODES = new Set(['KO', 'EZ', 'MS', 'BV']);
const STAFFING_PLAN_ZERO_FTE_AVAILABLE_CODES = new Set(['OU']);
const STAFFING_PLAN_OCCUPIED_UNAVAILABLE_CODES = new Set(['BV']);

function parseFteValue(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const normalized = String(value).trim().replace(',', '.');
  const parsed = parseFloat(normalized);
  return Number.isNaN(parsed) ? null : parsed;
}

function getDefaultFte(doctor: AvailabilityDoctor): number {
  if (doctor.fte !== undefined && doctor.fte !== null && String(doctor.fte).trim() !== '') {
    const parsed = parseFteValue(doctor.fte);
    if (parsed !== null) return parsed;
  }
  return 1.0;
}

function getMonthEntry(
  doctor: AvailabilityDoctor,
  year: number,
  month: number,
  planEntries: AvailabilityPlanEntry[],
): AvailabilityPlanEntry | undefined {
  return planEntries.find((e) => e.doctor_id === doctor.id && e.year === year && e.month === month);
}

function getEntryValue(entry: AvailabilityPlanEntry | undefined): string | null {
  const entryValue = typeof entry?.value === 'string' ? entry.value.trim() : entry?.value;
  if (entryValue !== undefined && entryValue !== null && entryValue !== '') {
    return String(entryValue).trim();
  }
  return null;
}

function getEntryStatusStartDay(entry: AvailabilityPlanEntry | undefined): number | null {
  const day = entry?.status_start_day;
  if (day === undefined || day === null) return null;
  const parsed = parseInt(String(day), 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function getEntryStatusEndDay(entry: AvailabilityPlanEntry | undefined): number | null {
  const day = entry?.status_end_day;
  if (day === undefined || day === null) return null;
  const parsed = parseInt(String(day), 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isDateInStatusRange(date: Date, entry: AvailabilityPlanEntry | undefined): boolean {
  if (!entry) return false;
  const startDay = getEntryStatusStartDay(entry);
  const endDay = getEntryStatusEndDay(entry);
  if (startDay === null && endDay === null) return true;
  const dayOfMonth = date.getUTCDate();
  if (startDay !== null && dayOfMonth < startDay) return false;
  if (endDay !== null && dayOfMonth > endDay) return false;
  return true;
}

/** UTC day number for a calendar day (matches the UTC-midnight dates the planner passes). */
function utcDayNumber(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** UTC day number for a `YYYY-MM-DD` string, or null if unparseable. */
function parseUtcDayNumber(value: string): number | null {
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
}

function getLastNumericFteBeforeMonth(
  doctor: AvailabilityDoctor,
  year: number,
  month: number,
  planEntries: AvailabilityPlanEntry[],
): number {
  for (let m = month - 1; m >= 1; m--) {
    const entry = planEntries.find((e) => e.doctor_id === doctor.id && e.year === year && e.month === m);
    const entryValue = typeof entry?.value === 'string' ? entry.value.trim() : entry?.value;
    const value =
      entryValue !== undefined && entryValue !== null && entryValue !== ''
        ? String(entryValue).trim()
        : doctor.fte !== undefined && doctor.fte !== null && String(doctor.fte).trim() !== ''
          ? String(doctor.fte).trim()
          : '1.0';

    if (STAFFING_PLAN_OCCUPIED_UNAVAILABLE_CODES.has(value)) continue;
    if (STAFFING_PLAN_UNAVAILABLE_CODES.has(value) || STAFFING_PLAN_ZERO_FTE_AVAILABLE_CODES.has(value)) continue;

    const parsed = parseFteValue(value);
    if (parsed !== null && parsed > 0.0001) return parsed;
  }

  const doctorFte =
    doctor.fte !== undefined && doctor.fte !== null && String(doctor.fte).trim() !== ''
      ? String(doctor.fte).trim()
      : '1.0';
  const parsed = parseFteValue(doctorFte);
  return parsed !== null && parsed > 0.0001 ? parsed : 0;
}

export function getDoctorEffectiveFte(
  doctor: AvailabilityDoctor,
  date: Date,
  planEntries: AvailabilityPlanEntry[],
): number {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const entry = getMonthEntry(doctor, year, month, planEntries);
  const value = getEntryValue(entry);

  if (value === null) return getDefaultFte(doctor);

  const normalizedValue = String(value).trim();
  const defaultFte = getDefaultFte(doctor);
  const statusRatio = isDateInStatusRange(date, entry) ? 1 : 0;

  if (STAFFING_PLAN_OCCUPIED_UNAVAILABLE_CODES.has(normalizedValue)) {
    const statusFte = getLastNumericFteBeforeMonth(doctor, year, month, planEntries);
    return statusRatio === 1 ? statusFte : defaultFte;
  }
  if (STAFFING_PLAN_UNAVAILABLE_CODES.has(normalizedValue)) {
    return statusRatio === 1 ? 0 : defaultFte;
  }
  if (STAFFING_PLAN_ZERO_FTE_AVAILABLE_CODES.has(normalizedValue)) {
    return statusRatio === 1 ? 0 : defaultFte;
  }

  const parsedFte = parseFteValue(normalizedValue);
  if (parsedFte === null) return 0;
  return statusRatio === 0 ? defaultFte : parsedFte;
}

/**
 * Is the doctor available to work on `date`? Mirrors the frontend
 * `isDoctorAvailable`: contract window + staffing-plan status/FTE rules.
 */
export function isDoctorAvailable(
  doctor: AvailabilityDoctor,
  date: Date,
  planEntries: AvailabilityPlanEntry[],
): boolean {
  const checkDay = utcDayNumber(date);
  if (doctor.contract_end_date) {
    const endDay = parseUtcDayNumber(doctor.contract_end_date);
    if (endDay !== null && checkDay > endDay) return false;
  }
  if (doctor.contract_start_date) {
    const startDay = parseUtcDayNumber(doctor.contract_start_date);
    if (startDay !== null && checkDay < startDay) return false;
  }

  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const entry = getMonthEntry(doctor, year, month, planEntries);
  const value = getEntryValue(entry);

  if (value !== null && STAFFING_PLAN_ZERO_FTE_AVAILABLE_CODES.has(value)) {
    if (isDateInStatusRange(date, entry)) return true;
    return getDoctorEffectiveFte(doctor, date, planEntries) > 0.0001;
  }
  if (value !== null && STAFFING_PLAN_UNAVAILABLE_CODES.has(value)) {
    if (isDateInStatusRange(date, entry)) return false;
    return getDoctorEffectiveFte(doctor, date, planEntries) > 0.0001;
  }
  if (!isDateInStatusRange(date, entry)) {
    return getDefaultFte(doctor) > 0.0001;
  }
  return getDoctorEffectiveFte(doctor, date, planEntries) > 0.0001;
}
