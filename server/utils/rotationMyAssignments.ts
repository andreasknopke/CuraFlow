/**
 * "My Springerpool assignments" — the employee-facing read path.
 *
 * A pool assignment lives in the master DB (`rotation_assignment`), not as a
 * `ShiftEntry` in the employee's own tenant. The weekly board therefore shows
 * it, but the employee's dashboard never did: nothing in his tenant knows about
 * the stint, and the ward that received him cannot resolve his id.
 *
 * The employee identity comes from the JWT (`app_users.doctor_id`), never from
 * a client-supplied id, and the result is limited to that employee's own rows.
 * `GET /visible-rotations` is deliberately NOT used here: it returns every
 * assignment of the pool/ward (all colleagues), which is not what a personal
 * dashboard may load.
 *
 * Two id shapes exist in `rotation_assignment.employee_id`:
 *  - a tenant `Doctor.id` (a regular Springer of the pool tenant), and
 *  - a central `Employee.id` (a Joker a ward handed to the pool —
 *    `visible-rotations` resolves those the same way).
 * Both are collected so either kind of assignment is found.
 */
import type { Pool } from 'mysql2/promise';

import { enrichReleasedDestinations } from './rotationReleasedDestinations.js';
import type { ReleasedDestinationDeps } from './rotationReleasedDestinations.js';

/** One upcoming Springerpool stint of the calling employee. */
export interface MyRotationAssignment {
  id: string;
  /** `YYYY-MM-DD`. */
  date: string;
  group_id: number | null;
  group_name: string | null;
  workplace_id: string;
  workplace_name: string;
  /** Organisational unit the rotation belongs to, when resolvable. */
  ward_tenant_name: string | null;
  timeslot_label: string | null;
  /** The slot's own window — the reference for a deviation. */
  slot_start_time: string | null;
  slot_end_time: string | null;
  /** Per-assignment override (see the Zeitfenster dialog). */
  start_time: string | null;
  end_time: string | null;
  /** True when a ward took the Springer into one of its own Dienste. */
  released: boolean;
  /** Dienst in the receiving station, when resolvable. */
  released_position: string | null;
}

export interface LoadMyRotationAssignmentsInput {
  masterDb: Pool;
  /**
   * The caller's active tenant pool, used to read `Doctor.central_employee_id`.
   * Optional: without it only `app_users.doctor_id` and the master
   * `EmployeeTenantAssignment` link are matched.
   */
  tenantDb?: Pool | null;
  /** `app_users.doctor_id` from the JWT. */
  doctorId: string;
  /** Inclusive `YYYY-MM-DD` range. */
  from: string;
  to: string;
  /** Test seam for the ward-Dienst lookup (best-effort). */
  destinationDeps?: ReleasedDestinationDeps;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** `HH:MM[:SS]` strings from MySQL, or null. */
const asTime = (value: unknown): string | null => (value ? String(value) : null);

/** Reads the central employee id from the active tenant's Doctor row. */
async function loadCentralEmployeeIdFromTenant(
  tenantDb: Pool | null | undefined,
  doctorId: string,
): Promise<string | null> {
  if (!tenantDb) return null;
  try {
    const [rows] = await tenantDb.execute(
      'SELECT central_employee_id FROM Doctor WHERE id = ? LIMIT 1',
      [doctorId],
    ) as [Array<{ central_employee_id?: unknown }>, unknown];
    const value = rows[0]?.central_employee_id;
    return value ? String(value) : null;
  } catch {
    // Table missing / schema drift on this tenant — the id below still works.
    return null;
  }
}

/** Reads the central employee id from the master tenant-doctor link. */
async function loadCentralEmployeeIdFromMaster(
  masterDb: Pool,
  doctorId: string,
): Promise<string | null> {
  const [rows] = await masterDb.execute(
    `SELECT employee_id FROM EmployeeTenantAssignment
      WHERE tenant_doctor_id = ?
      ORDER BY is_primary DESC
      LIMIT 1`,
    [doctorId],
  ) as [Array<{ employee_id?: unknown }>, unknown];
  const value = rows[0]?.employee_id;
  return value ? String(value) : null;
}

/** All ids this employee's assignments may be stored under. */
export async function resolveAssignmentEmployeeIds(
  input: Pick<LoadMyRotationAssignmentsInput, 'masterDb' | 'tenantDb' | 'doctorId'>,
): Promise<string[]> {
  const { masterDb, tenantDb, doctorId } = input;
  const ids = new Set<string>([doctorId]);
  if (!doctorId) return [];

  const [fromTenant, fromMaster] = await Promise.all([
    loadCentralEmployeeIdFromTenant(tenantDb, doctorId),
    loadCentralEmployeeIdFromMaster(masterDb, doctorId).catch(() => null),
  ]);
  if (fromTenant) ids.add(fromTenant);
  if (fromMaster) ids.add(fromMaster);
  return [...ids];
}

/** Default window when the caller omits the range: today to one year ahead. */
const defaultRange = (): { from: string; to: string } => {
  const from = new Date();
  const to = new Date(from);
  to.setUTCFullYear(to.getUTCFullYear() + 1);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
};

/**
 * Validates the query range. Returns null when a supplied bound is malformed so
 * the route can answer 400 instead of silently returning a wrong window.
 */
export function parseAssignmentRange(
  from: unknown,
  to: unknown,
): { from: string; to: string } | null {
  const defaults = defaultRange();
  const normalizedFrom = typeof from === 'string' && from.length > 0 ? from : defaults.from;
  const normalizedTo = typeof to === 'string' && to.length > 0 ? to : defaults.to;
  if (!ISO_DATE_RE.test(normalizedFrom) || !ISO_DATE_RE.test(normalizedTo)) return null;
  if (normalizedFrom > normalizedTo) return null;
  return { from: normalizedFrom, to: normalizedTo };
}

/**
 * Loads the calling employee's own Springerpool stints in the given window.
 *
 * Released assignments are included on purpose: a release only means "a ward
 * took him into its own Dienst". That Dienst is booked with the same
 * `employee_id` in the ward tenant — not with the employee's own Doctor id — so
 * the employee's dashboard would otherwise lose the day completely.
 */
export async function loadMyRotationAssignments(
  input: LoadMyRotationAssignmentsInput,
): Promise<MyRotationAssignment[]> {
  const { masterDb, from, to } = input;
  const employeeIds = await resolveAssignmentEmployeeIds(input);
  if (employeeIds.length === 0) return [];

  const placeholders = employeeIds.map(() => '?').join(',');
  const [rows] = await masterDb.execute(
    `SELECT a.id, a.date, a.timeslot_id, a.start_time, a.end_time,
            a.released_at, a.released_tenant_id, a.employee_id,
            w.id AS rotation_workplace_id, w.name AS workplace_name,
            w.group_id, w.ward_tenant_id,
            g.name AS group_name,
            ts.label AS timeslot_label, ts.start_time AS slot_start_time,
            ts.end_time AS slot_end_time
       FROM rotation_assignment a
       JOIN rotation_workplace w ON w.id = a.rotation_workplace_id
       LEFT JOIN rotation_group g ON g.id = w.group_id
       LEFT JOIN rotation_timeslot ts ON ts.id = a.timeslot_id
      WHERE a.employee_id IN (${placeholders})
        AND a.date >= ? AND a.date <= ?
      ORDER BY a.date ASC, w.name ASC`,
    [...employeeIds, from, to],
  ) as [Array<Record<string, unknown>>, unknown];

  if (rows.length === 0) return [];

  // Resolve the receiving unit's display name from db_tokens (same source the
  // group member list uses).
  const tenantIds = [...new Set(rows.map((row) => String(row.ward_tenant_id ?? '')).filter(Boolean))];
  const tenantNameById = new Map<string, string>();
  if (tenantIds.length > 0) {
    const tenantPlaceholders = tenantIds.map(() => '?').join(',');
    const [tenantRows] = await masterDb.execute(
      `SELECT id, name FROM db_tokens WHERE id IN (${tenantPlaceholders})`,
      tenantIds,
    ) as [Array<{ id: unknown; name?: unknown }>, unknown];
    for (const tenant of tenantRows) {
      if (tenant.name) tenantNameById.set(String(tenant.id), String(tenant.name));
    }
  }

  // Where a ward took the Springer into its own Dienst, resolve that Dienst so
  // the employee's phone can show "wo und wann" without a hover tooltip.
  const destinationRows = rows.map((row) => ({
    id: row.id,
    date: row.date,
    employee_id: row.employee_id,
    released: Boolean(row.released_at),
    released_tenant_id: row.released_tenant_id
      ? String(row.released_tenant_id)
      : String(row.ward_tenant_id ?? ''),
    released_tenant_name: null as string | null,
    released_position: null as string | null,
  }));
  const positionById = new Map<string, string | null>();
  if (destinationRows.some((row) => row.released)) {
    await enrichReleasedDestinations(masterDb, destinationRows, input.destinationDeps);
    for (const row of destinationRows) {
      positionById.set(String(row.id), row.released_position ?? null);
    }
  }

  return rows.map((row) => ({
    id: String(row.id),
    date: row.date ? String(row.date).slice(0, 10) : '',
    group_id: row.group_id == null ? null : Number(row.group_id),
    group_name: row.group_name ? String(row.group_name) : null,
    workplace_id: String(row.rotation_workplace_id),
    workplace_name: String(row.workplace_name ?? 'Rotation'),
    ward_tenant_name: tenantNameById.get(String(row.ward_tenant_id ?? '')) ?? null,
    timeslot_label: row.timeslot_label ? String(row.timeslot_label) : null,
    slot_start_time: asTime(row.slot_start_time),
    slot_end_time: asTime(row.slot_end_time),
    start_time: asTime(row.start_time),
    end_time: asTime(row.end_time),
    released: Boolean(row.released_at),
    released_position: positionById.get(String(row.id)) ?? null,
  })).filter((assignment) => assignment.date.length > 0);
}
