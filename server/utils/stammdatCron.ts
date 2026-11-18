/**
 * Stammdaten Nightly Import Cron
 *
 * Runs the stammdat (personnel master data) import every night at 02:00
 * (server local time, after the 01:30 Tisoware cron). Categorization is done
 * via analyzeStammdatImport; only unambiguous results are migrated
 * automatically:
 *   - EXACT_MATCH → automatic update of the matched employee
 *   - NO_MATCH    → automatic creation of a new employee
 *   - AMBIGUOUS   → never auto-migrated, stays for manual review in the UI
 *
 * Can be disabled via env var STAMMDAT_AUTO_IMPORT=false (Coolify).
 * Default is "true" (enabled).
 */

import type { Pool } from 'mysql2/promise';
import { analyzeStammdatImport, executeStammdatImport } from './masterImport.js';
import { msUntilNextRun } from './tisowareCron.js';
import { logAdminAction } from './auditEvents.js';

const CRON_HOUR = 2;
const CRON_MINUTE = 0;
const CRON_LABEL = '[Stammdaten Cron]';
const CRON_ACTOR = 'system:stammdat-cron';

interface StammdatConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

interface ImportDecision {
  stammdat_id: number;
  action: 'apply';
  existing_employee_id?: string | null;
}

type CronRunResult =
  | { skipped: true; reason: string }
  | {
      skipped: false;
      created: number;
      updated: number;
      skipped_entries: number;
      ambiguous_pending: number;
      errors_count: number;
      elapsed_seconds: number;
    };

interface CronHandle {
  stop(): void;
}

/**
 * Re-propagates changed master data (contract dates, weekly hours, …) to
 * linked tenant Doctors. Injected by the caller (server/index.ts wires it to
 * the master route implementation) to avoid a utils → routes → index cycle.
 */
export type SyncMasterDataFn = (
  adminUserId: string,
  employeeIds: string[],
  actor?: { id?: string | null; email?: string | null } | null
) => Promise<{ synced: number; failed: number }>;

/**
 * Build decisions from the analyze result: apply every exact match (update)
 * and every no-match (create). Ambiguous entries get no decision and are
 * therefore skipped by executeStammdatImport — they remain manual.
 */
export function buildAutomaticDecisions(
  analysis: Awaited<ReturnType<typeof analyzeStammdatImport>>
): ImportDecision[] {
  const decisions: ImportDecision[] = [];
  for (const entry of analysis.exact_matches) {
    decisions.push({
      stammdat_id: entry.stammdat_id,
      action: 'apply',
      existing_employee_id: entry.existing_employee_id ?? null,
    });
  }
  for (const entry of analysis.no_match) {
    decisions.push({ stammdat_id: entry.stammdat_id, action: 'apply' });
  }
  return decisions;
}

/**
 * Check whether the auto-import is enabled via env var STAMMDAT_AUTO_IMPORT.
 * Defaults to enabled ("true") if the env var is not set.
 */
export function isStammdatAutoImportEnabled(): boolean {
  const value = (process.env.STAMMDAT_AUTO_IMPORT ?? 'true').trim().toLowerCase();
  return value !== 'false' && value !== '0';
}

/**
 * Execute the nightly stammdat import: analyze, auto-apply unambiguous
 * results (exact matches + new employees), leave ambiguous ones manual.
 *
 * @param dbPool - MasterDB pool
 * @param stammdatConfig - DB connection config for the stammdat source
 * @returns Import result summary
 */
export async function runNightlyStammdatImport(
  dbPool: Pool,
  stammdatConfig: StammdatConfig,
  syncMasterData?: SyncMasterDataFn
): Promise<CronRunResult> {
  const startTime = Date.now();
  console.log(`${CRON_LABEL} Starting nightly import (exact matches + new employees, ambiguous stay manual)`);

  const analysis = await analyzeStammdatImport(dbPool, stammdatConfig);
  const decisions = buildAutomaticDecisions(analysis);

  if (decisions.length === 0) {
    console.log(
      `${CRON_LABEL} Nothing to migrate automatically ` +
      `(${analysis.ambiguous.length} ambiguous pending manual review)`
    );
    return { skipped: true, reason: 'no_automatic_decisions' };
  }

  console.log(
    `${CRON_LABEL} ${decisions.length} automatic decision(s): ` +
    `${analysis.exact_matches.length} update(s), ${analysis.no_match.length} create(s), ` +
    `${analysis.ambiguous.length} ambiguous left manual`
  );

  const result = await executeStammdatImport(dbPool, decisions, CRON_ACTOR, stammdatConfig);

  // The import rewrites central contract dates (Vertragsbeginn/-ende). Push
  // them to the linked tenant Doctors so tenant views do not keep stale data
  // (same step the manual import route performs).
  const touchedEmployeeIds = (result.details || [])
    .map((detail: Record<string, unknown>) => detail?.employee_id)
    .filter(Boolean)
    .map(String);
  if (syncMasterData && touchedEmployeeIds.length > 0) {
    try {
      const tenantSync = await syncMasterData(CRON_ACTOR, touchedEmployeeIds, { id: CRON_ACTOR });
      console.log(
        `${CRON_LABEL} Tenant contract sync: ${tenantSync.synced} employees propagated, ` +
        `${tenantSync.failed} with errors`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`${CRON_LABEL} Tenant contract sync failed:`, message);
    }
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `${CRON_LABEL} Completed in ${elapsed}s — ` +
    `created: ${result.created}, updated: ${result.updated}, ` +
    `skipped: ${result.skipped}, ambiguous pending: ${analysis.ambiguous.length}, ` +
    `errors: ${result.errors.length}`
  );

  // P6: the cron rewrites employee master data — protocol it like the manual import.
  await logAdminAction(dbPool, {
    actorId: CRON_ACTOR,
    source: 'Stammdaten',
    action: 'masterdata.stammdat_import_cron',
    message: `Nächtlicher Stammdaten-Import ausgeführt (${result.created} angelegt, `
      + `${result.updated} aktualisiert, ${analysis.ambiguous.length} uneindeutig manuell)`,
    objectType: 'employee_masterdata',
    details: {
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      ambiguous_pending: analysis.ambiguous.length,
      errors: result.errors.length,
    },
  });

  return {
    skipped: false,
    created: result.created,
    updated: result.updated,
    skipped_entries: result.skipped,
    ambiguous_pending: analysis.ambiguous.length,
    errors_count: result.errors.length,
    elapsed_seconds: Number(elapsed),
  };
}

/**
 * Start the nightly stammdat import cron scheduler.
 * Uses recursive setTimeout to fire at exactly 02:00 local time each day.
 *
 * @param dbPool - MasterDB pool
 * @param stammdatConfig - DB connection config for the stammdat source
 * @returns Handle to stop the scheduler
 */
export function startStammdatCron(
  dbPool: Pool,
  stammdatConfig: StammdatConfig,
  syncMasterData?: SyncMasterDataFn
): CronHandle {
  if (!isStammdatAutoImportEnabled()) {
    console.log(`${CRON_LABEL} Disabled via STAMMDAT_AUTO_IMPORT env — scheduler not started`);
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
        if (!isStammdatAutoImportEnabled()) {
          console.log(`${CRON_LABEL} Auto-import disabled via STAMMDAT_AUTO_IMPORT env — skipping`);
        } else {
          await runNightlyStammdatImport(dbPool, stammdatConfig, syncMasterData);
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
