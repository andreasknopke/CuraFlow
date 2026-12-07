/**
 * Tenant-scoped on-demand Tisoware absence refresh.
 *
 * The nightly cron (`tisowareCron.ts`) imports absences for ALL active
 * employees once per day at 01:30. This helper powers the tenant-side
 * on-demand variant:
 *
 *   - single doctor  → refresh only that employee (absence module open /
 *                      employee switch via dropdown)
 *   - all doctors    → refresh ALL of the tenant's linked employees
 *                      (yearly overview)
 *
 * The refresh is scoped strictly to the calling tenant: payroll_ids are
 * resolved via `EmployeeTenantAssignment` rows for the tenant, so a tenant
 * can never trigger an import for employees of another tenant.
 *
 * A tenant whose department switched the automatic import off
 * (`tisoware_import_mode = 'never'`, Admin → Einstellungen) is skipped as
 * well — the module refreshes on open, so ignoring the policy here would make
 * the switch meaningless.
 *
 * A small cooldown (default 60 s, env `TISOWARE_REFRESH_COOLDOWN_SECONDS`,
 * 0 disables) prevents the UI from hammering the Tisoware MSSQL server when
 * views are toggled or the module is re-opened repeatedly.
 */

import type { Pool, RowDataPacket } from 'mysql2/promise';
import { executeTisowareImport } from './tisowareImport.js';
import { getTisowareImportMode } from './tisowareImportSettings.js';

const DEFAULT_COOLDOWN_SECONDS = 60;

export type TisowareRefreshResult =
  | {
      skipped: false;
      scope: 'single' | 'selection' | 'all';
      doctorId: string | null;
      employees: number;
      imported: number;
      skipped_existing: number;
      resolved_conflicts: number;
      unresolved_conflicts: number;
      errors_count: number;
    }
  | {
      skipped: true;
      reason: 'cooldown' | 'no_payroll_id' | 'no_linked_employees' | 'tisoware_unavailable' | 'import_disabled';
      scope?: string;
      message?: string;
    };

interface RefreshDeps {
  /** MasterDB pool */
  db: Pool;
  /** Resolved tenant id (db_tokens.id), already validated by the route */
  tenantId: string;
  /** Tenant pool — used to read the tenant's `tisoware_import_mode` */
  tenantDb?: Pool | null;
  /** Tenant-local Doctor.id; `null`/omitted refreshes all tenant employees */
  doctorId?: string | null;
  /**
   * Manual selection from the import dialog (Admin/Planner). Takes precedence
   * over `doctorId`; an empty list falls back to `doctorId`/all.
   */
  doctorIds?: string[] | null;
  /** Optional period (ISO `YYYY-MM-DD`); both ends inclusive. */
  dateFrom?: string | null;
  dateTo?: string | null;
  /** Who triggered the refresh (user sub/email) for the import audit trail */
  createdBy?: string | null;
  /** Cooldown store (per server process). Passed in so tests stay isolated */
  store: Map<string, number>;
  /** Injectable clock for deterministic tests */
  now?: number;
}

/**
 * Cooldown in seconds between two on-demand refreshes of the same scope.
 * Read from `TISOWARE_REFRESH_COOLDOWN_SECONDS`; `0` disables the cooldown.
 * Invalid/missing values fall back to the default (60 s).
 */
export function getTisowareRefreshCooldownSeconds(): number {
  const raw = process.env.TISOWARE_REFRESH_COOLDOWN_SECONDS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_COOLDOWN_SECONDS;
  }
  const parsed = Number(String(raw).trim());
  if (Number.isFinite(parsed) && parsed >= 0) {
    return Math.floor(parsed);
  }
  return DEFAULT_COOLDOWN_SECONDS;
}

/** Create an empty cooldown store. One store per route module instance. */
export function createTisowareRefreshStore(): Map<string, number> {
  return new Map();
}

function scopeKey(tenantId: string, doctorId: string | null): string {
  return doctorId ? `tenant:${tenantId}:doctor:${doctorId}` : `tenant:${tenantId}:all`;
}

/** Tisoware filters on `YYYYMMDD`, the ISO dates from the API are converted. */
const toTisowareDate = (isoDate: string | null | undefined): string | undefined =>
  isoDate ? isoDate.replace(/-/g, '') : undefined;

/**
 * Trimmed payroll IDs of a result set.
 *
 * `String(null)` would become `"null"` and slip through a plain `filter(Boolean)`,
 * so the null check happens before the conversion.
 */
const toPayrollIds = (rows: RowDataPacket[]): string[] => rows
  .map((row) => (row.payroll_id == null ? '' : String(row.payroll_id).trim()))
  .filter(Boolean);

/**
 * Resolve the payroll IDs (PSPERSNR) of tenant employees.
 *
 * `doctorIds` selects an explicit set (manual import), `doctorId` a single
 * employee, and neither means every linked employee of the tenant.
 */
async function resolvePayrollIds(
  db: Pool,
  tenantId: string,
  doctorId: string | null,
  doctorIds: string[],
): Promise<string[]> {
  if (doctorIds.length > 0) {
    const placeholders = doctorIds.map(() => '?').join(', ');
    const [rows] = await db.execute(
      `SELECT DISTINCT e.payroll_id
         FROM EmployeeTenantAssignment eta
         JOIN Employee e ON e.id = eta.employee_id
        WHERE eta.tenant_id = ?
          AND eta.tenant_doctor_id IN (${placeholders})
          AND e.payroll_id IS NOT NULL
          AND e.payroll_id != ''`,
      [tenantId, ...doctorIds]
    ) as [RowDataPacket[], unknown];

    return toPayrollIds(rows);
  }

  if (doctorId) {
    const [rows] = await db.execute(
      `SELECT e.payroll_id
         FROM EmployeeTenantAssignment eta
         JOIN Employee e ON e.id = eta.employee_id
        WHERE eta.tenant_id = ?
          AND eta.tenant_doctor_id = ?
        LIMIT 1`,
      [tenantId, String(doctorId)]
    ) as [RowDataPacket[], unknown];

    return rows.length === 0 || !rows[0].payroll_id
      ? []
      : [String(rows[0].payroll_id).trim()];
  }

  const [rows] = await db.execute(
    `SELECT DISTINCT e.payroll_id
       FROM EmployeeTenantAssignment eta
       JOIN Employee e ON e.id = eta.employee_id
      WHERE eta.tenant_id = ?
        AND e.payroll_id IS NOT NULL
        AND e.payroll_id != ''`,
    [tenantId]
  ) as [RowDataPacket[], unknown];

  return toPayrollIds(rows);
}

/**
 * Refresh Tisoware absences for one tenant employee, an explicit selection, or
 * all tenant employees (no `doctorId`/`doctorIds`) into `CentralAbsenceEntry`.
 *
 * Returns `{ skipped: true }` instead of throwing when the department switched
 * the import off, the employee has no payroll link, the cooldown is active, or
 * Tisoware is unreachable — the nightly cron remains the safety net, so an
 * on-demand refresh must never fail the caller's request.
 */
export async function refreshTenantTisowareAbsences({
  db,
  tenantId,
  tenantDb = null,
  doctorId = null,
  doctorIds = null,
  dateFrom = null,
  dateTo = null,
  createdBy = null,
  store,
  now = Date.now(),
}: RefreshDeps): Promise<TisowareRefreshResult> {
  if (tenantDb && await getTisowareImportMode(tenantDb) === 'never') {
    return { skipped: true, reason: 'import_disabled' };
  }

  const selectedDoctorIds = [...new Set((doctorIds ?? []).map((id) => String(id)).filter(Boolean))];
  const isSelection = selectedDoctorIds.length > 0;

  // Only the manual dialog passes a period; keep the historic key otherwise so
  // the cooldown behaviour of the automatic refreshes is unchanged.
  const rangeKey = dateFrom || dateTo ? `|${dateFrom ?? ''}..${dateTo ?? ''}` : '';

  const cooldownSeconds = getTisowareRefreshCooldownSeconds();
  const scope = isSelection
    ? `tenant:${tenantId}:selection:${selectedDoctorIds.join(',')}${rangeKey}`
    : `${scopeKey(tenantId, doctorId)}${rangeKey}`;

  if (cooldownSeconds > 0) {
    const last = store.get(scope);
    if (last !== undefined && now - last < cooldownSeconds * 1000) {
      return { skipped: true, reason: 'cooldown', scope };
    }
  }

  const payrollIds = await resolvePayrollIds(db, tenantId, doctorId, selectedDoctorIds);

  if (payrollIds.length === 0) {
    return {
      skipped: true,
      reason: isSelection || doctorId ? 'no_payroll_id' : 'no_linked_employees',
      scope,
    };
  }

  store.set(scope, now);

  let result: Record<string, unknown>;
  try {
    result = await executeTisowareImport(db, payrollIds, {
      resolveConflicts: true,
      createdBy: createdBy ?? 'tenant:on-demand',
      dateFrom: toTisowareDate(dateFrom),
      dateTo: toTisowareDate(dateTo),
    });
  } catch (err) {
    // Tisoware is unreachable (network/proxy/credentials). Log for
    // diagnosis and tell the caller softly — never fail the request.
    console.warn(
      `[Tisoware refresh] tenant=${tenantId} scope=${scope} import failed:`,
      (err as Error).message
    );
    return {
      skipped: true,
      reason: 'tisoware_unavailable',
      scope,
      message: (err as Error).message,
    };
  }

  return {
    skipped: false,
    scope: isSelection ? 'selection' : doctorId ? 'single' : 'all',
    doctorId: isSelection ? null : doctorId ?? null,
    employees: payrollIds.length,
    imported: Number(result.imported ?? 0),
    skipped_existing: Number(result.skipped_existing ?? 0),
    resolved_conflicts: Number(result.resolved_conflicts ?? 0),
    unresolved_conflicts: Number(result.unresolved_conflicts ?? 0),
    errors_count: Number(result.errors_count ?? 0),
  };
}
