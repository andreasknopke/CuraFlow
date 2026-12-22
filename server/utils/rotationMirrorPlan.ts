/**
 * Rotation mirror mode (Spiegelmodus) — pure planning core.
 *
 * Derives the desired mirror rows from the training rotation plan and the
 * current data. No I/O, no clock: the sync engine
 * (server/utils/rotationMirror.ts) loads the inputs and reconciles the result.
 *
 * A mirror row is NOT planned for a (doctor, date, position) when:
 *  - an override exists (the planner explicitly removed the mirror chip), or
 *  - the doctor has a manual (non-mirror) shift that day (assigned elsewhere), or
 *  - the cell holds a manual shift by any doctor and does not allow multiple
 *    occupancy (manually belegt / displaced), or
 *  - the doctor has a blocking absence that day (tenant or central store), and
 *    the workplace does not allow absence overlap, or
 *  - the doctor is unavailable per the staffing plan / contract, or
 *  - the cell is blocked by a ScheduleBlock, or
 *  - the workplace is not active on that weekday / public holiday.
 *
 * Removing the blocking cause (e.g. un-Frei) makes the next sync re-create the
 * mirror row, so the rotation planner is always the fallback.
 *
 * @module utils/rotationMirrorPlan
 */

import { ABSENCE_RULE_DEFAULTS } from './absenceAssignmentConflicts.js';
import { isCentralAbsencePosition } from './centralAbsences.js';
import { isDoctorAvailable, type AvailabilityDoctor, type AvailabilityPlanEntry } from './staffingAvailability.js';

export const DEFAULT_ACTIVE_DAYS = [1, 2, 3, 4, 5];

/**
 * Default `allows_multiple` values for the three built-in workplace categories,
 * mirroring `src/utils/workplaceCategoryUtils.ts`. Custom categories default to
 * `true` unless explicitly set.
 */
const DEFAULT_CATEGORY_ALLOWS_MULTIPLE: Record<string, boolean> = {
  Rotationen: true,
  Dienste: false,
  'Demonstrationen & Konsile': false,
};

/** A desired mirror row: the ShiftEntry the sync must materialize. */
export interface MirrorRow {
  date: string;
  doctor_id: string;
  position: string;
}

export interface RotationRow {
  doctor_id: string;
  modality: string | null;
  start_date: string;
  end_date: string;
}

export interface WorkplaceCategoryRow {
  name: string;
  allows_multiple?: boolean | null;
}

export interface WorkplaceRow {
  name: string;
  category: string;
  active_days?: string | number[] | null;
  allows_multiple?: boolean | number | null;
  allows_absence_overlap?: boolean | number | null;
}

export interface ShiftRow {
  doctor_id: string | null;
  date: string;
  position: string;
  rotation_mirror?: boolean | number | null;
}

export interface CentralAbsenceRow {
  employee_id: string;
  date: string;
  position: string;
}

export interface PlanInput {
  rotations: RotationRow[];
  workplaces: WorkplaceRow[];
  workplaceCategories: WorkplaceCategoryRow[];
  doctors: (AvailabilityDoctor & { central_employee_id?: string | null })[];
  staffingPlanEntries: AvailabilityPlanEntry[];
  shifts: ShiftRow[];
  centralAbsences: CentralAbsenceRow[];
  overrides: Set<string>;
  scheduleBlocks: Set<string>;
  absenceRules: Record<string, boolean>;
  dateFrom: string;
  dateTo: string;
  doctorId?: string;
  isPublicHoliday?: (date: Date) => boolean;
}

/** Canonical key for a (doctor, date, position) tuple. */
export function mirrorKey(doctorId: string, date: string, position: string): string {
  return `${doctorId}|${date}|${position}`;
}

/** Canonical key for a (doctor, date) pair. */
export function doctorDateKey(doctorId: string, date: string): string {
  return `${doctorId}|${date}`;
}

/** Canonical key for a (date, position) cell. */
export function cellDateKey(date: string, position: string): string {
  return `${date}|${position}`;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function eachDayIso(from: string, to: string): string[] {
  const days: string[] = [];
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return days;
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(isoDate(d));
  }
  return days;
}

/** Parse a Workplace.active_days value (JSON array or comma-separated) to numbers. */
function parseActiveDays(value: unknown): number[] {
  if (Array.isArray(value)) {
    const nums = value.map((v) => Number(v)).filter((n) => !Number.isNaN(n));
    return nums.length > 0 ? nums : DEFAULT_ACTIVE_DAYS;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (Array.isArray(parsed)) {
        const nums = parsed.map((v) => Number(v)).filter((n) => !Number.isNaN(n));
        if (nums.length > 0) return nums;
      }
    } catch {
      // fall through to comma-split
    }
    const nums = value
      .split(',')
      .map((v) => Number(v.trim()))
      .filter((n) => !Number.isNaN(n));
    if (nums.length > 0) return nums;
  }
  return DEFAULT_ACTIVE_DAYS;
}

function isTruthy(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

/** Is `position` an active working day for the workplace? A holiday behaves like Sunday. */
function isWorkplaceActiveOnDate(
  workplace: WorkplaceRow,
  dateStr: string,
  isPublicHoliday?: (date: Date) => boolean,
): boolean {
  const activeDays = parseActiveDays(workplace.active_days);
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  const holiday = isPublicHoliday ? isPublicHoliday(date) : false;
  if (holiday) return activeDays.some((d) => Number(d) === 0);
  return activeDays.some((d) => Number(d) === date.getUTCDay());
}

function categoryAllowsMultiple(categoryName: string, categories: WorkplaceCategoryRow[]): boolean {
  if (Object.prototype.hasOwnProperty.call(DEFAULT_CATEGORY_ALLOWS_MULTIPLE, categoryName)) {
    return DEFAULT_CATEGORY_ALLOWS_MULTIPLE[categoryName];
  }
  const custom = categories.find((category) => category.name === categoryName);
  return custom?.allows_multiple ?? true;
}

/** Does this workplace allow several people in one cell? Mirrors the frontend rule. */
export function workplaceAllowsMultiple(
  workplace: WorkplaceRow | null | undefined,
  categories: WorkplaceCategoryRow[],
): boolean {
  if (!workplace) return true;
  if (workplace.allows_multiple !== undefined && workplace.allows_multiple !== null) {
    return isTruthy(workplace.allows_multiple);
  }
  return categoryAllowsMultiple(workplace.category ?? '', categories);
}

function isBlockingAbsence(position: string, rules: Record<string, boolean>): boolean {
  if (!isCentralAbsencePosition(position)) return false;
  const rule = Object.prototype.hasOwnProperty.call(rules, position) ? rules[position] : ABSENCE_RULE_DEFAULTS[position];
  return rule === true;
}

/**
 * Pure planning: which mirror rows should exist for the window?
 *
 * Returns the desired (date, doctor_id, position) tuples. The sync reconciles
 * these against the existing `rotation_mirror = 1` rows.
 */
export function planRotationMirrorRows(input: PlanInput): MirrorRow[] {
  const {
    rotations,
    workplaces,
    workplaceCategories,
    doctors,
    staffingPlanEntries,
    shifts,
    centralAbsences,
    overrides,
    scheduleBlocks,
    absenceRules,
    dateFrom,
    dateTo,
    doctorId,
    isPublicHoliday,
  } = input;

  const rotationWorkplaces = workplaces.filter((w) => w.category === 'Rotationen');
  const workplaceByName = new Map(rotationWorkplaces.map((w) => [w.name, w]));
  const doctorById = new Map(doctors.map((d) => [d.id, d]));
  const employeeByDoctor = new Map(
    doctors.filter((d) => d.central_employee_id).map((d) => [d.id, String(d.central_employee_id)]),
  );

  // Manual (non-mirror) shifts, indexed for the displacement rules. Absence
  // positions are excluded: they are governed by the blocking-absence rule
  // below, not by "the doctor is manually assigned somewhere that day" (a
  // non-blocking absence such as Dienstreise must not suppress the mirror row).
  const manualShifts = shifts.filter(
    (s) => !isTruthy(s.rotation_mirror) && s.doctor_id && !isCentralAbsencePosition(s.position),
  );
  const manualByDoctorDate = new Set<string>();
  const manualByCell = new Set<string>();
  for (const s of manualShifts) {
    const date = String(s.date).slice(0, 10);
    manualByDoctorDate.add(doctorDateKey(String(s.doctor_id), date));
    manualByCell.add(cellDateKey(date, s.position));
  }

  // Blocking absences per (doctor, date) — tenant rows and central store.
  const blockingByDoctorDate = new Set<string>();
  for (const s of shifts) {
    if (!s.doctor_id) continue;
    if (isBlockingAbsence(s.position, absenceRules)) {
      blockingByDoctorDate.add(doctorDateKey(String(s.doctor_id), String(s.date).slice(0, 10)));
    }
  }
  const centralByEmployeeDate = new Set<string>();
  for (const a of centralAbsences) {
    if (isBlockingAbsence(a.position, absenceRules)) {
      centralByEmployeeDate.add(`${String(a.employee_id)}|${String(a.date).slice(0, 10)}`);
    }
  }

  const desired = new Map<string, MirrorRow>();

  for (const rot of rotations) {
    if (doctorId && rot.doctor_id !== doctorId) continue;
    const modality = rot.modality;
    if (!modality) continue;
    const workplace = workplaceByName.get(modality);
    if (!workplace) continue; // modality is not a rotation workplace

    const doctor = doctorById.get(rot.doctor_id);
    if (!doctor) continue;

    const rangeStart = rot.start_date > dateFrom ? rot.start_date : dateFrom;
    const rangeEnd = rot.end_date < dateTo ? rot.end_date : dateTo;
    if (rangeStart > rangeEnd) continue;

    const allowsMultiple = workplaceAllowsMultiple(workplace, workplaceCategories);
    const allowsAbsenceOverlap = isTruthy(workplace.allows_absence_overlap);
    const employeeId = employeeByDoctor.get(rot.doctor_id);

    for (const dateStr of eachDayIso(rangeStart, rangeEnd)) {
      const key = mirrorKey(rot.doctor_id, dateStr, modality);
      if (desired.has(key)) continue;

      // Active day?
      if (!isWorkplaceActiveOnDate(workplace, dateStr, isPublicHoliday)) continue;
      // Explicitly removed by the planner?
      if (overrides.has(key)) continue;
      // Doctor manually assigned somewhere that day?
      if (manualByDoctorDate.has(doctorDateKey(rot.doctor_id, dateStr))) continue;
      // Cell manually occupied by another person (single-occupancy cells only)?
      if (!allowsMultiple && manualByCell.has(cellDateKey(dateStr, modality))) continue;
      // Blocking absence (tenant or central), unless the workplace tolerates overlap?
      if (!allowsAbsenceOverlap) {
        if (blockingByDoctorDate.has(doctorDateKey(rot.doctor_id, dateStr))) continue;
        if (employeeId && centralByEmployeeDate.has(`${employeeId}|${dateStr}`)) continue;
      }
      // Staffing-plan / contract availability?
      if (!isDoctorAvailable(doctor, new Date(`${dateStr}T00:00:00.000Z`), staffingPlanEntries)) continue;
      // Cell blocked?
      if (scheduleBlocks.has(cellDateKey(dateStr, modality))) continue;

      desired.set(key, { date: dateStr, doctor_id: rot.doctor_id, position: modality });
    }
  }

  return [...desired.values()];
}
