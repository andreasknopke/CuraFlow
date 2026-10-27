/**
 * Absence ↔ assignment conflict scan.
 *
 * The nightly Tisoware import (and the on-demand tenant refresh) write
 * absences into the central `CentralAbsenceEntry` table only. They never
 * touch the tenant `ShiftEntry` rows, so a colleague who is sick in Tisoware
 * but was already assigned to a workplace stays "Krank UND eingeteilt" until
 * an admin resolves it by hand.
 *
 * This module live-scans a single tenant for those unresolved hard conflicts
 * so the UI can surface them right after login. "Hard" is defined by exactly
 * the same rule matrix the scheduler uses when it asks "remove from the
 * workplace?":
 *
 *   - the assigned workplace does NOT allow absence overlap
 *     (`Workplace.allows_absence_overlap !== true`), AND
 *   - the central absence position is blocking per `absence_blocking_rules`
 *     (the tenant SystemSetting, with the scheduler's defaults).
 *
 * A conflict is therefore a real-workplace `ShiftEntry` for a linked doctor
 * on a given date, where that doctor also has a blocking central absence on
 * the same date. The resolution the UI offers is to delete the `ShiftEntry`
 * (the workplace assignment) — the central absence stays.
 *
 * The scan is deliberately stateless: it reflects the current data, so a
 * conflict that the admin "resolved" by configuring the rule matrix (e.g.
 * allowing overlap, or marking Dienstreise non-blocking) simply stops being
 * reported. The only persisted state is the explicit "keep" decision: an admin
 * who keeps an assignment despite the central absence records it in the
 * tenant-local `AbsenceConflictAck` table, and the scan skips acknowledged
 * (doctor, date, absence position, workplace) tuples.
 *
 * Tenants can opt out of "Nicht verfügbar" conflicts via the
 * `absence_conflicts_show_unavailable` SystemSetting: the nightly import still
 * writes those absences, but they are not surfaced as conflicts to resolve.
 */

import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { isCentralAbsencePosition } from './centralAbsences.js';

/**
 * Default blocking rules, mirroring the frontend placement defaults so the
 * scan reports exactly what the scheduler would treat as a blocker. Missing
 * keys in the stored `absence_blocking_rules` setting inherit these.
 */
const ABSENCE_RULE_DEFAULTS: Record<string, boolean> = {
  Urlaub: true,
  Schichturlaub: true,
  Krank: true,
  Frei: true,
  Dienstreise: false,
  'Nicht verfügbar': true,
};

/** SystemSetting key controlling whether "Nicht verfügbar" conflicts surface. */
const SHOW_UNAVAILABLE_SETTING_KEY = 'absence_conflicts_show_unavailable';

/**
 * Default for the "Nicht verfügbar" opt-out: enabled, preserving the previous
 * behaviour for tenants that never stored the setting.
 */
const DEFAULT_SHOW_UNAVAILABLE = true;

const UNAVAILABLE_POSITION = 'Nicht verfügbar';

/** One unresolved hard conflict between a central absence and an assignment. */
export interface AbsenceAssignmentConflict {
  /** Tenant Doctor.id — the colleague. */
  doctorId: string;
  /** Doctor display name for the dialog. */
  doctorName: string;
  /** Central employee id the absence is keyed on. */
  employeeId: string;
  /** Conflict date (yyyy-MM-dd). */
  date: string;
  /** The blocking central absence position (e.g. "Krank"). */
  absencePosition: string;
  /** The workplace the colleague is assigned to (ShiftEntry.position). */
  workplace: string;
  /** ShiftEntry.id — the row to delete to clear the conflict. */
  shiftId: string;
}

interface ScanOptions {
  /** Lower date bound (yyyy-MM-dd). Defaults to today. */
  dateFrom?: string;
}

function normalizePosition(position: unknown): string {
  if (position === null || position === undefined) return '';
  return String(position)
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Resolve the blocking flag for a position from the tenant's stored rules,
 * falling back to the scheduler defaults for unknown/missing keys.
 */
function isBlockingPosition(position: unknown, rules: Record<string, boolean>): boolean {
  if (Object.prototype.hasOwnProperty.call(rules, String(position))) {
    return rules[String(position)] === true;
  }
  const normalized = normalizePosition(position);
  for (const [key, value] of Object.entries(rules)) {
    if (normalizePosition(key) === normalized) return value === true;
  }
  for (const [key, value] of Object.entries(ABSENCE_RULE_DEFAULTS)) {
    if (normalizePosition(key) === normalized) return value;
  }
  return false;
}

interface ConflictScanSettings {
  /** Blocking rules per absence position. */
  rules: Record<string, boolean>;
  /** Whether "Nicht verfügbar" absences are surfaced as conflicts. */
  showUnavailable: boolean;
}

/**
 * Read the tenant's conflict-scan settings from SystemSetting. A missing table
 * or row yields the defaults; a corrupt rules value falls back to defaults.
 */
async function loadConflictScanSettings(tenantDb: Pool): Promise<ConflictScanSettings> {
  let rules: Record<string, boolean> = { ...ABSENCE_RULE_DEFAULTS };
  let showUnavailable = DEFAULT_SHOW_UNAVAILABLE;
  try {
    const [rows] = await tenantDb.execute<RowDataPacket[]>(
      "SELECT `key`, `value` FROM SystemSetting WHERE `key` IN ('absence_blocking_rules', ?)",
      [SHOW_UNAVAILABLE_SETTING_KEY]
    );
    for (const row of rows) {
      if (row.key === 'absence_blocking_rules') {
        try {
          rules = {
            ...ABSENCE_RULE_DEFAULTS,
            ...(JSON.parse(String(row.value ?? '{}')) as Record<string, boolean>),
          };
        } catch {
          // Corrupt JSON — keep the defaults.
        }
      } else if (row.key === SHOW_UNAVAILABLE_SETTING_KEY) {
        showUnavailable = String(row.value) !== 'false';
      }
    }
  } catch {
    // SystemSetting may not exist yet on a fresh tenant — defaults apply.
  }
  return { rules, showUnavailable };
}

/** True when the position is the central "Nicht verfügbar" absence. */
function isUnavailablePosition(position: unknown): boolean {
  return normalizePosition(position) === normalizePosition(UNAVAILABLE_POSITION);
}

/**
 * Read the tenant's acknowledged conflicts ("beibehalten") as a lookup set
 * keyed on `doctorId|date|normalizedPosition|workplace`. A missing table
 * (fresh tenant before migrations ran) yields an empty set.
 */
async function loadAcknowledgedConflicts(
  tenantDb: Pool,
  dateFrom: string
): Promise<Set<string>> {
  const acks = new Set<string>();
  try {
    const [rows] = await tenantDb.execute<RowDataPacket[]>(
      `SELECT doctor_id, date, absence_position, workplace
         FROM AbsenceConflictAck
        WHERE date >= ?`,
      [dateFrom]
    );
    for (const row of rows) {
      const key = ackKey(
        String(row.doctor_id),
        String(row.date).slice(0, 10),
        String(row.absence_position),
        String(row.workplace)
      );
      acks.add(key);
    }
  } catch {
    // AbsenceConflictAck may not exist yet on a fresh tenant — nothing is acknowledged.
  }
  return acks;
}

/** Canonical lookup key for an acknowledgement (position is case/umlaut-insensitive). */
function ackKey(doctorId: string, date: string, absencePosition: string, workplace: string): string {
  return `${doctorId}|${date}|${normalizePosition(absencePosition)}|${workplace}`;
}

/**
 * Record a "keep the assignment" decision so the conflict is not re-surfaced
 * on the next scan. Idempotent — re-acknowledging the same tuple is a no-op.
 */
export async function acknowledgeAbsenceAssignmentConflict(
  tenantDb: Pool,
  conflict: Pick<AbsenceAssignmentConflict, 'doctorId' | 'date' | 'absencePosition' | 'workplace'>,
  createdBy: string
): Promise<void> {
  await tenantDb.execute(
    `INSERT IGNORE INTO AbsenceConflictAck
       (id, doctor_id, date, absence_position, workplace, created_date, created_by)
     VALUES (?, ?, ?, ?, ?, NOW(3), ?)`,
    [
      crypto.randomUUID(),
      conflict.doctorId,
      conflict.date,
      conflict.absencePosition,
      conflict.workplace,
      createdBy,
    ]
  );
}

/**
 * Scan a tenant for unresolved hard absence/assignment conflicts.
 *
 * @param tenantDb - the tenant pool (Doctor, Workplace, ShiftEntry, SystemSetting)
 * @param masterDb - the master pool (CentralAbsenceEntry)
 * @param options  - optional date window (defaults to today onward)
 */
export async function scanAbsenceAssignmentConflicts(
  tenantDb: Pool,
  masterDb: Pool,
  options: ScanOptions = {}
): Promise<AbsenceAssignmentConflict[]> {
  const dateFrom = options.dateFrom ?? new Date().toISOString().slice(0, 10);

  // 1. Linked doctors (the only ones that can carry a central absence).
  const [doctorRows] = await tenantDb.execute<RowDataPacket[]>(
    `SELECT id, name, central_employee_id
       FROM Doctor
      WHERE central_employee_id IS NOT NULL AND central_employee_id != ''`
  );
  if (doctorRows.length === 0) return [];

  const doctorByEmployee = new Map<string, { id: string; name: string }>();
  const employeeByDoctorId = new Map<string, string>();
  for (const row of doctorRows) {
    const empId = String(row.central_employee_id);
    if (empId) {
      doctorByEmployee.set(empId, { id: String(row.id), name: String(row.name ?? '') });
      employeeByDoctorId.set(String(row.id), empId);
    }
  }

  // 2. Real workplaces and whether they allow absence overlap.
  const [workplaceRows] = await tenantDb.execute<RowDataPacket[]>(
    'SELECT name, allows_absence_overlap FROM Workplace'
  );
  const overlapAllowed = new Map<string, boolean>();
  for (const row of workplaceRows) {
    overlapAllowed.set(String(row.name), row.allows_absence_overlap === true || row.allows_absence_overlap === 1);
  }

  // 3. Real-workplace assignments for linked doctors from dateFrom onward.
  //    Absence rows (position is itself a central absence) are not "eingeteilt".
  const [shiftRows] = await tenantDb.execute<RowDataPacket[]>(
    `SELECT id, date, doctor_id, position
       FROM ShiftEntry
      WHERE date >= ? AND doctor_id IS NOT NULL`,
    [dateFrom]
  );

  const { rules, showUnavailable } = await loadConflictScanSettings(tenantDb);

  // Group assignments by (employee, date) so we can batch the central lookup.
  const employeeIds = new Set<string>();
  const candidateShifts: Array<{
    shiftId: string;
    date: string;
    doctorId: string;
    employeeId: string;
    position: string;
  }> = [];

  for (const row of shiftRows) {
    const position = String(row.position ?? '');
    if (isCentralAbsencePosition(position)) continue; // an absence row, not an assignment
    const doctorId = String(row.doctor_id);
    const employeeId = employeeByDoctorId.get(doctorId);
    if (!employeeId) continue; // not a linked doctor
    const info = doctorByEmployee.get(employeeId)!;
    if (overlapAllowed.get(position) === true) continue; // workplace tolerates overlap
    const date = String(row.date).slice(0, 10);
    employeeIds.add(employeeId);
    candidateShifts.push({ shiftId: String(row.id), date, doctorId: info.id, employeeId, position });
  }

  if (candidateShifts.length === 0) return [];

  // 4. Central absences for those employees from dateFrom onward.
  const placeholders = [...employeeIds].map(() => '?').join(',');
  const [absenceRows] = await masterDb.execute<RowDataPacket[]>(
    `SELECT employee_id, date, position
       FROM CentralAbsenceEntry
      WHERE date >= ? AND employee_id IN (${placeholders})`,
    [dateFrom, ...employeeIds]
  );

  const absenceByEmployeeDate = new Map<string, string>();
  for (const row of absenceRows) {
    // Opt-out: "Nicht verfügbar" absences are ignored entirely, so a same-day
    // blocking absence (e.g. Krank) still wins when both exist.
    if (!showUnavailable && isUnavailablePosition(row.position)) continue;
    const key = `${String(row.employee_id)}|${String(row.date).slice(0, 10)}`;
    // Keep the strongest blocking position if several absences exist for a day.
    const existing = absenceByEmployeeDate.get(key);
    if (!existing || isBlockingPosition(row.position, rules)) {
      absenceByEmployeeDate.set(key, String(row.position));
    }
  }

  // 5. Join: an assignment is a hard conflict when the same employee/date has
  //    a blocking central absence and the workplace does not allow overlap.
  //    Explicitly acknowledged ("kept") tuples are skipped.
  const acknowledged = await loadAcknowledgedConflicts(tenantDb, dateFrom);
  const conflicts: AbsenceAssignmentConflict[] = [];
  for (const shift of candidateShifts) {
    const key = `${shift.employeeId}|${shift.date}`;
    const absencePosition = absenceByEmployeeDate.get(key);
    if (!absencePosition) continue;
    if (!isBlockingPosition(absencePosition, rules)) continue;
    const doctor = doctorByEmployee.get(shift.employeeId);
    if (!doctor) continue;
    if (acknowledged.has(ackKey(doctor.id, shift.date, absencePosition, shift.position))) continue;
    conflicts.push({
      doctorId: doctor.id,
      doctorName: doctor.name,
      employeeId: shift.employeeId,
      date: shift.date,
      absencePosition,
      workplace: shift.position,
      shiftId: shift.shiftId,
    });
  }

  conflicts.sort((a, b) => a.date.localeCompare(b.date) || a.doctorName.localeCompare(b.doctorName));
  return conflicts;
}
