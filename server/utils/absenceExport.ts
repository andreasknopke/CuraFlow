/**
 * CuraFlow — Abwesenheitsplan export matrix.
 *
 * The Mitarbeiterplan export already turns ShiftEntry rows into an
 * employee × day matrix; the Abwesenheitsplan shows the same axes, restricted
 * to absences. Cells use the fixed absence codes (U, SU, K, …) that the
 * Mitarbeiterplan uses as well, so the day columns stay narrow, and the legend
 * explains the codes below the matrix.
 *
 * Building the matrix is pure so it can be tested without ExcelJS or a
 * database: the route loads the rows, calls this, and only draws the result.
 *
 * @module utils/absenceExport
 */

import { buildStaffPlanMatrix } from './staffPlanExport.js';
import type {
  StaffPlanExportDoctor,
  StaffPlanExportRow,
  StaffPlanExportShift,
} from './staffPlanExport.js';

/** Absence positions the planner can book, in legend order. */
export const ABSENCE_EXPORT_POSITIONS = [
  'Urlaub',
  'Schichturlaub',
  'Krank',
  'Frei',
  'Dienstreise',
  'Nicht verfügbar',
] as const;

/** Fixed codes per absence position (matches `src/utils/shiftAbbreviation.ts`). */
export const ABSENCE_EXPORT_CODES: Readonly<Record<string, string>> = {
  Urlaub: 'U',
  Schichturlaub: 'SU',
  Krank: 'K',
  Frei: 'F',
  Dienstreise: 'D',
  'Nicht verfügbar': 'NV',
};

const normalize = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const CANONICAL_BY_NORMALIZED = new Map<string, string>(
  ABSENCE_EXPORT_POSITIONS.map((position) => [normalize(position), position]),
);
// Legacy rows store the umlaut-stripped German spelling as a separate string.
CANONICAL_BY_NORMALIZED.set('nicht verfuegbar', 'Nicht verfügbar');

/** Maps any spelling of a known absence position to its canonical name, or null. */
export function canonicalAbsencePosition(position: unknown): string | null {
  return CANONICAL_BY_NORMALIZED.get(normalize(position)) ?? null;
}

export interface BuildAbsenceExportInput {
  doctors: StaffPlanExportDoctor[];
  /** Day columns in display order, `yyyy-MM-dd`. */
  dates: string[];
  shifts: StaffPlanExportShift[];
  /** Positions the exporting user may see (read-only users get a subset). */
  allowedPositions?: ReadonlySet<string>;
  /** Renders the employee name for the label column. */
  labelFor: (doctor: StaffPlanExportDoctor) => string;
}

export interface AbsenceExportResult {
  rows: StaffPlanExportRow[];
  /** `["U = Urlaub", …]` for the codes that actually occur in the matrix. */
  legend: string[];
}

/**
 * Filters the shift rows down to visible absences and renders the
 * employee × day matrix with absence codes.
 */
export function buildAbsenceExport({
  doctors,
  dates,
  shifts,
  allowedPositions,
  labelFor,
}: BuildAbsenceExportInput): AbsenceExportResult {
  const absenceShifts: StaffPlanExportShift[] = [];
  const usedPositions = new Set<string>();

  for (const shift of shifts) {
    const canonical = canonicalAbsencePosition(shift.position);
    if (!canonical) continue;
    if (allowedPositions && !allowedPositions.has(canonical)) continue;
    usedPositions.add(canonical);
    absenceShifts.push({ ...shift, position: canonical });
  }

  const rows = buildStaffPlanMatrix({
    doctors,
    dates,
    shifts: absenceShifts,
    labelFor,
    labelForPosition: (position) => ABSENCE_EXPORT_CODES[position] ?? position,
  });

  const legend = ABSENCE_EXPORT_POSITIONS
    .filter((position) => usedPositions.has(position))
    .map((position) => `${ABSENCE_EXPORT_CODES[position]} = ${position}`);

  return { rows, legend };
}
