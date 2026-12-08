/**
 * Tisoware Nightly Import Cron
 *
 * Runs the Tisoware absence import every night at 01:30 (server local time)
 * with automatic conflict resolution enabled.
 *
 * Which employees are imported follows the tenant policy: each department
 * stores `tisoware_import_mode` (`daily` | `never`) in its own SystemSetting
 * (Admin → Einstellungen). Employees of a paused department are left out —
 * unless they are also linked to a department that still imports, because
 * that department needs the absence. Employees without any tenant link are
 * still imported (historic behaviour).
 *
 * Can be disabled globally via env var TISOWARE_AUTO_IMPORT=false (Coolify).
 * Default is "true" (enabled).
 */

import type { Pool, RowDataPacket } from 'mysql2/promise';
import { executeTisowareImport } from './tisowareImport.js';
import { getTisowareImportMode } from './tisowareImportSettings.js';

const CRON_HOUR = 1;
const CRON_MINUTE = 30;
const CRON_LABEL = '[Tisoware Cron]';

interface TisowareImportResult {
  imported: number;
  skipped_existing: number;
  resolved_conflicts: number;
  unresolved_conflicts: number;
  errors_count?: number;
}

interface EmployeePayrollRow extends RowDataPacket {
  payroll_id: string;
}

interface TenantRow extends RowDataPacket {
  id: string;
  name: string;
  token: string | null;
}

/**
 * Injection seam for the tenant policy lookup. `server/index.ts` supplies the
 * pooled `getTenantDb`; the cron does not import it to keep the module free of
 * the server bootstrap (and unit-testable).
 */
export interface TisowareCronDeps {
  /** Opens (or returns the cached) pool for a raw `db_tokens.token`. */
  getTenantDb?: (dbToken: string) => Pool;
}

type CronRunResult =
  | { skipped: true; reason: string }
  | {
      skipped: false;
      imported: number;
      skipped_existing: number;
      resolved_conflicts: number;
      unresolved_conflicts: number;
      errors_count: number;
      elapsed_seconds: number;
    };

interface CronHandle {
  stop(): void;
}

/**
 * Calculate milliseconds until the next occurrence of HH:MM (local time).
 */
export function msUntilNextRun(hour: number, minute: number, now = new Date()): number {
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next <= now) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime() - now.getTime();
}

/**
 * Check whether the auto-import is enabled via env var TISOWARE_AUTO_IMPORT.
 * Defaults to enabled ("true") if the env var is not set.
 */
export function isAutoImportEnabled(): boolean {
  const value = (process.env.TISOWARE_AUTO_IMPORT ?? 'true').trim().toLowerCase();
  return value !== 'false' && value !== '0';
}

/**
 * Tenants whose departments switched the automatic import off.
 *
 * A single unreadable tenant must not stop the import for everyone, so any
 * failure counts as `daily` (import stays enabled).
 */
async function findPausedTenantIds(
  dbPool: Pool,
  getTenantDb: (dbToken: string) => Pool,
): Promise<Set<string>> {
  let tenants: TenantRow[];
  try {
    [tenants] = await dbPool.execute<TenantRow[]>(
      'SELECT id, name, token FROM db_tokens WHERE is_active = TRUE'
    );
  } catch (err) {
    console.warn(
      `${CRON_LABEL} Tenant list unavailable (${(err as Error).message}) — importing for all tenants`
    );
    return new Set();
  }

  const paused = new Set<string>();
  for (const tenant of tenants) {
    if (!tenant.token) continue;
    try {
      const mode = await getTisowareImportMode(getTenantDb(String(tenant.token)));
      if (mode === 'never') {
        paused.add(String(tenant.id));
        console.log(`${CRON_LABEL} Import disabled by tenant ${tenant.name} (${tenant.id})`);
      }
    } catch (err) {
      console.warn(
        `${CRON_LABEL} Tenant ${tenant.id} policy unreadable (${(err as Error).message}) — import stays enabled`
      );
    }
  }
  return paused;
}

/**
 * Payroll IDs to leave out: employees linked only to paused tenants.
 *
 * An employee who is also linked to a tenant that still imports is imported
 * anyway — the other department needs the absence. Employees without any
 * tenant link are never returned here and keep being imported.
 */
async function findPausedPayrollIds(
  dbPool: Pool,
  pausedTenantIds: Set<string>,
): Promise<Set<string>> {
  if (pausedTenantIds.size === 0) return new Set();

  const tenantIds = [...pausedTenantIds];
  const placeholders = tenantIds.map(() => '?').join(', ');

  const [pausedRows] = await dbPool.execute<EmployeePayrollRow[]>(
    `SELECT DISTINCT e.payroll_id
       FROM EmployeeTenantAssignment eta
       JOIN Employee e ON e.id = eta.employee_id
      WHERE eta.tenant_id IN (${placeholders})
        AND e.payroll_id IS NOT NULL
        AND e.payroll_id != ''`,
    tenantIds
  );
  if (pausedRows.length === 0) return new Set();

  const [activeRows] = await dbPool.execute<EmployeePayrollRow[]>(
    `SELECT DISTINCT e.payroll_id
       FROM EmployeeTenantAssignment eta
       JOIN Employee e ON e.id = eta.employee_id
      WHERE eta.tenant_id NOT IN (${placeholders})
        AND e.payroll_id IS NOT NULL
        AND e.payroll_id != ''`,
    tenantIds
  );
  const stillImported = new Set(
    activeRows.map((row) => String(row.payroll_id).trim()).filter(Boolean)
  );

  return new Set(
    pausedRows
      .map((row) => String(row.payroll_id).trim())
      .filter((payrollId) => payrollId && !stillImported.has(payrollId))
  );
}

/**
 * Execute the nightly Tisoware import for the active employees whose tenant
 * still imports.
 *
 * @param dbPool - MasterDB pool
 * @param deps - Tenant policy lookup; omitted → import for all active employees
 * @returns Import result summary
 */
export async function runNightlyTisowareImport(
  dbPool: Pool,
  deps: TisowareCronDeps = {},
): Promise<CronRunResult> {
  const startTime = Date.now();
  console.log(`${CRON_LABEL} Starting nightly import (resolveConflicts=true)`);

  // 1. Gather all active employees with a payroll_id
  const [activeEmployees] = await dbPool.execute<EmployeePayrollRow[]>(
    `SELECT payroll_id FROM Employee WHERE is_active = 1 AND payroll_id IS NOT NULL AND payroll_id != ''`
  );
  const allPayrollIds = [...new Set(
    activeEmployees.map((e) => String(e.payroll_id).trim()).filter(Boolean)
  )];

  if (allPayrollIds.length === 0) {
    console.log(`${CRON_LABEL} No active employees with payroll_id found — skipping`);
    return { skipped: true, reason: 'no_active_employees' };
  }

  // 2. Leave out employees whose departments switched the import off
  const pausedTenantIds = deps.getTenantDb
    ? await findPausedTenantIds(dbPool, deps.getTenantDb)
    : new Set<string>();
  const pausedPayrollIds = await findPausedPayrollIds(dbPool, pausedTenantIds);
  const payrollIds = allPayrollIds.filter((payrollId) => !pausedPayrollIds.has(payrollId));

  if (payrollIds.length === 0) {
    console.log(`${CRON_LABEL} All employees belong to departments without import — skipping`);
    return { skipped: true, reason: 'all_imports_disabled' };
  }

  console.log(
    `${CRON_LABEL} Found ${payrollIds.length} active employee(s) with payroll_id` +
    (pausedPayrollIds.size > 0 ? ` (${pausedPayrollIds.size} skipped by tenant policy)` : '')
  );

  // 3. Execute import with conflict resolution
  const result = await executeTisowareImport(dbPool, payrollIds, {
    resolveConflicts: true,
    createdBy: 'system:tisoware-cron',
  }) as unknown as TisowareImportResult;

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `${CRON_LABEL} Completed in ${elapsed}s — ` +
    `imported: ${result.imported}, skipped: ${result.skipped_existing}, ` +
    `resolved: ${result.resolved_conflicts}, unresolved: ${result.unresolved_conflicts}, ` +
    `errors: ${result.errors_count || 0}`
  );

  return {
    skipped: false,
    ...result,
    errors_count: result.errors_count || 0,
    elapsed_seconds: Number(elapsed),
  };
}

/**
 * Start the nightly Tisoware import cron scheduler.
 * Uses recursive setTimeout to fire at exactly 01:30 local time each day.
 *
 * @param dbPool - MasterDB pool
 * @param deps - Tenant policy lookup (see {@link TisowareCronDeps})
 * @returns Handle to stop the scheduler
 */
export function startTisowareCron(dbPool: Pool, deps: TisowareCronDeps = {}): CronHandle {
  if (!isAutoImportEnabled()) {
    console.log(`${CRON_LABEL} Disabled via TISOWARE_AUTO_IMPORT env — scheduler not started`);
    return { stop() {} };
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const scheduleNext = () => {
    if (stopped) return;
    const delay = msUntilNextRun(CRON_HOUR, CRON_MINUTE);
    const nextRun = new Date(Date.now() + delay);
    console.log(`${CRON_LABEL} Next run scheduled at ${nextRun.toLocaleString('de-DE')}`);

    timer = setTimeout(async () => {
      if (stopped) return;
      try {
        if (!isAutoImportEnabled()) {
          console.log(`${CRON_LABEL} Auto-import disabled via TISOWARE_AUTO_IMPORT env — skipping`);
        } else {
          await runNightlyTisowareImport(dbPool, deps);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`${CRON_LABEL} Nightly import failed:`, message);
      } finally {
        scheduleNext();
      }
    }, delay);

    // Allow the process to exit even if the timer is pending
    if (timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  };

  scheduleNext();

  return {
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      console.log(`${CRON_LABEL} Scheduler stopped`);
    },
  };
}
