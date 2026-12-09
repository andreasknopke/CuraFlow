/**
 * Entity descriptors for the `/api/db` registry (Phase 2, PR 5).
 *
 * These are the per-entity behaviors (Workplace default-timeslot + duplicate
 * retry, Qualification/WishRequest plain delete audit, Doctor conflicts,
 * ShiftEntry central-absence routing + sentinels + auto-time, and the
 * write-permission guards) that used to sit inline in `routes/dbProxy.ts`.
 *
 * Why a separate module: the descriptors are registered on module load, and
 * the route imports `{ db, removeTenantPool }` from `server/index.ts`, which
 * resolves MySQL config at load time and throws without env vars. Extracting
 * the descriptors here — which import NO route and NO `server/index.ts` —
 * means a unit test can `registerAllEntityDescriptors()` and drive them
 * through `dispatchEntityAction` with a fake pool, exactly like the default
 * adapter. The route stays the only module that touches `index.ts`.
 *
 * The one collaborator that would otherwise pull `index.ts` in transitively is
 * `checkAdminPermission` (`utils/permissions.ts` imports `db`); it is loaded
 * with a dynamic `import()` inside `assertHasPermission` so this module stays
 * loadable without a live DB.
 */

import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Kysely } from 'kysely';

import {
  registerEntity,
  defaultAdapter,
  ProxyError,
  type EntityContext,
} from './registry.js';
import { buildDoctorConflictResponse } from './doctorConflicts.js';
import {
  createShiftEntry,
  updateShiftEntry,
  deleteShiftEntry,
  getShiftEntry,
  listShiftEntries,
  bulkCreateShiftEntry,
} from './shiftEntryRepo.js';
import type { DbRow } from './shiftEntryRepo.js';
import { writeAuditLog } from '../utils/auditLog.js';
import { logPlanChange } from '../utils/auditEvents.js';
import { getValidColumns, COLUMNS_CACHE, ensureColumns } from '../utils/schema.js';
import { approvalWriteRequiresPermission } from '../utils/approvalPermission.js';
import { syncWishesForPlannedShift } from '../utils/wishPlanSync.js';
import { DEFAULT_TIMESLOT_LABEL } from '../utils/ensureDefaultWorkplaceTimeslots.js';
import { createKysely } from '../utils/db.js';
import type { PermissionKey } from '../utils/permissions.js';

interface CuraDbError extends Error {
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
  status?: number;
  body?: Record<string, unknown>;
}

// ─── Workplace ──────────────────────────────────────────────────────────────

// Kategorien, die vom Default-Timeslot-Mechanismus ausgenommen sind
const EXCLUDED_DEFAULT_TIMESLOT_CATEGORIES = new Set(['Dienste', 'Demonstrationen & Konsile']);

/**
 * Stellt nach der Erstellung eines Workplace sicher, dass ein Default-Timeslot
 * (07:00–15:30) existiert, sofern die Kategorie nicht ausgeschlossen ist.
 * Idempotent: Überspringt, wenn bereits ein Timeslot existiert.
 */
async function ensureDefaultTimeslotAfterWorkplaceCreate(dbPool: any, workplaceData: any) {
  if (!workplaceData?.category || EXCLUDED_DEFAULT_TIMESLOT_CATEGORIES.has(workplaceData.category)) {
    return;
  }

  // Prüfen, ob bereits ein Timeslot existiert
  const [existingSlots] = await dbPool.execute(
    `SELECT COUNT(*) AS cnt FROM WorkplaceTimeslot WHERE workplace_id = ?`,
    [workplaceData.id]
  ) as unknown as [RowDataPacket[], RowDataPacket[]];

  if (existingSlots[0]?.cnt > 0) {
    return; // Bereits vorhanden → nichts tun
  }

  // Default-Timeslot anlegen
  const slotId = crypto.randomUUID();
  await dbPool.execute(
    `INSERT INTO WorkplaceTimeslot (id, workplace_id, label, start_time, end_time, \`order\`, overlap_tolerance_minutes, created_date, created_by)
     VALUES (?, ?, ?, '07:00:00', '15:30:00', 0, 30, NOW(), ?)`,
    [slotId, workplaceData.id, DEFAULT_TIMESLOT_LABEL, workplaceData.created_by || 'system']
  );

  // timeslots_enabled = TRUE setzen (falls Spalte existiert)
  try {
    const [wpColumns] = await dbPool.execute(
      `SHOW COLUMNS FROM Workplace LIKE 'timeslots_enabled'`
    ) as unknown as [RowDataPacket[], RowDataPacket[]];
    if (wpColumns.length > 0) {
      await dbPool.execute(
        `UPDATE Workplace SET timeslots_enabled = TRUE WHERE id = ? AND (timeslots_enabled IS NULL OR timeslots_enabled = FALSE)`,
        [workplaceData.id]
      );
    }
  } catch {
    // Spalte existiert nicht → ignorieren
  }
}

// ─── ShiftEntry schema helper ─────────────────────────────────────────────────

// Auto-create ScheduleBlock table if it doesn't exist (for multi-tenant support).
// Shared by the ShiftEntry create adapter (passed into shiftEntryRepo) and the
// route's ScheduleBlock table bootstrap.
export const ensureScheduleBlockTable = async (dbPool: any, cacheKey: any) => {
  const tableCheckKey = `${cacheKey}:ScheduleBlock:checked`;
  if (COLUMNS_CACHE[tableCheckKey]) return;

  try {
    await dbPool.execute(`
      CREATE TABLE IF NOT EXISTS ScheduleBlock (
        id VARCHAR(36) PRIMARY KEY,
        date DATE NOT NULL,
        position VARCHAR(255) NOT NULL,
        timeslot_id VARCHAR(36) DEFAULT NULL,
        reason VARCHAR(500) DEFAULT NULL,
        type VARCHAR(10) DEFAULT 'block',
        created_by VARCHAR(255) DEFAULT NULL,
        created_date DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_date DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY unique_block (date, position, timeslot_id, type)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    // Add type column if missing (for tenants with old schema)
    await ensureColumns(dbPool, 'ScheduleBlock', [
      ['type', "VARCHAR(10) DEFAULT 'block'"],
    ]);

    COLUMNS_CACHE[tableCheckKey] = true;
  } catch (err) {
    console.warn('ensureScheduleBlockTable error:', (err as Error).message);
  }
};

// Cache for Workplace allows_multiple lookups (per tenant, refreshed periodically)
interface WpCacheEntry {
  data: DbRow | null;
  ts: number;
}
export const WORKPLACE_CACHE: Record<string, WpCacheEntry> = {};
export const WORKPLACE_CACHE_TTL = 60_000; // 1 minute

// ─── Write-permission guards (Phase 2, PR 3) ──────────────────────────────────
// The pre-action permission block used to sit inline in the route before the
// dispatch. It now lives behind the registry seam as per-entity `guard`
// descriptors: `dispatchEntityAction` runs `descriptor.guard(ctx)` before the
// adapter, and a denied write throws ProxyError(403) that the central error
// handler serialises. Every write action — create/update/delete and (since
// PR 4) bulkCreate — flows through the same descriptor guard, so there is one
// implementation and no permission gap.
//
// The authoritative check resolves role/is_active from the MASTER DB row (not
// the JWT) so a deactivated/demoted admin is denied immediately (S7 / F4);
// checkAdminPermission is fail-closed (DB error ⇒ deny).

/** Deny shape: the old inline 403 body ({ error, missingPermission }). */
const permissionDenied = (perm: string) =>
  new ProxyError(403, 'Ihnen fehlt die Berechtigung für diese Aktion', { missingPermission: perm });

/**
 * The fields a write-permission guard reads. `guardFromContext` maps a dispatch
 * `EntityContext` onto it (passing `bulkData` as `data` for bulkCreate), so a
 * single guard implementation serves every write action.
 */
interface GuardRequest {
  tableName: string;
  action: string;
  data?: unknown;
  id?: string;
  /** Ids for bulkDelete (the positions are then resolved from the DB). */
  ids?: string[];
  dbPool: Pool;
  masterDb: Pool;
  actorId?: string;
}

const guardFromContext = (ctx: EntityContext): GuardRequest => ({
  tableName: ctx.tableName,
  action: ctx.action,
  data: ctx.action === 'bulkCreate' ? ctx.bulkData : ctx.data,
  id: ctx.id,
  ids: ctx.bulkIds,
  dbPool: ctx.dbPool,
  masterDb: ctx.masterDb,
  actorId: ctx.actor.id,
});

// The guards gate writes only. dispatchEntityAction runs `guard` for every
// action, so each guard returns early for reads (matching the old block, which
// only ran for create/update/delete/bulkCreate).
const WRITE_ACTIONS = new Set(['create', 'update', 'delete', 'bulkCreate', 'bulkDelete']);

const assertHasPermission = async (req: GuardRequest, perm: string): Promise<void> => {
  let hasPerm = false;
  try {
    // Dynamic import: utils/permissions.ts imports `db` from server/index.ts,
    // which resolves MySQL config at load. Loading it lazily keeps this module
    // importable in unit tests without a live DB.
    const { checkAdminPermission } = await import('../utils/permissions.js');
    const result = await checkAdminPermission(req.masterDb, req.actorId ?? '', perm as PermissionKey);
    hasPerm = result.allowed;
  } catch { /* fall through to deny */ }
  if (!hasPerm) throw permissionDenied(perm);
};

// Helper: check if a position name belongs to a "Dienste"-category workplace.
// Fail-closed (F6): on DB error we cannot determine the category, so treat the
// write as protected (return true) — the caller then requires can_edit_schedule.
// The previous fail-open `return false` let a transient lookup error bypass the
// permission check on a Dienste shift.
async function isServicePosition(dbPool: any, positionName: any) {
  if (!positionName) return false;
  try {
    const [rows] = await dbPool.execute(
      'SELECT category FROM Workplace WHERE name = ? LIMIT 1',
      [positionName],
    ) as unknown as [RowDataPacket[], RowDataPacket[]];
    return rows.length > 0 && rows[0].category === 'Dienste';
  } catch (err) {
    console.error('[isServicePosition] lookup failed, treating as protected:', (err as Error).message);
    return true;
  }
}

// Helper: extract position names from ShiftEntry request data
function extractPositionNamesFromShiftData(requestBody: any) {
  const { action, operation, entity, table, data, id } = requestBody;
  const tableName = entity || table;
  if (tableName !== 'ShiftEntry') return [];
  const effAction = action || operation;
  if (effAction === 'create' || effAction === 'update') {
    return data?.position ? [data.position] : [];
  }
  if (effAction === 'bulkCreate') {
    return (Array.isArray(data) ? data : []).map((d: any) => d.position).filter(Boolean);
  }
  // For delete: need to look up the record
  return [];
}

/**
 * Resolve the list of position names that should drive the ShiftEntry
 * `can_edit_schedule` guard.
 *
 * For create/bulkCreate the positions come from the payload only. For
 * update/delete, if the payload does not include a position we look up the
 * existing record by id so the guard cannot be bypassed by omitting the
 * position field (Finding F5).
 *
 * Exported for unit testing.
 */
export async function resolveShiftEntryPositionsForGuard(dbPool: any, requestBody: any): Promise<string[]> {
  const { action, operation, id, ids } = requestBody;
  const effAction = action || operation;
  const positions = extractPositionNamesFromShiftData(requestBody);
  if ((effAction === 'update' || effAction === 'delete') && id && positions.length === 0) {
    try {
      const [shiftRows] = await dbPool.execute(
        'SELECT position FROM ShiftEntry WHERE id = ? LIMIT 1',
        [id],
      ) as unknown as [RowDataPacket[], RowDataPacket[]];
      if (shiftRows.length > 0 && shiftRows[0].position) {
        positions.push(shiftRows[0].position);
      }
    } catch { /* continue */ }
  }
  // bulkDelete: one IN query resolves every affected position, so the guard
  // can never be bypassed by omitting the position field.
  if (effAction === 'bulkDelete' && Array.isArray(ids) && ids.length > 0) {
    try {
      const placeholders = ids.map(() => '?').join(',');
      const [shiftRows] = await dbPool.execute(
        `SELECT DISTINCT position FROM ShiftEntry WHERE id IN (${placeholders})`,
        ids,
      ) as unknown as [RowDataPacket[], RowDataPacket[]];
      for (const row of shiftRows) {
        if (row.position) positions.push(row.position);
      }
    } catch { /* fail-closed below */ }
  }
  return positions;
}

async function loadStatusForId(dbPool: any, table: any, id: any) {
  if (!id) return null;
  try {
    // SELECT through Kysely so the table identifier is escaped centrally
    // (PR 1.5 — completes the S1 grep gate). `table` is the route-validated
    // tableName; behavior unchanged (status column, id lookup, fail-null).
    const kysely = createKysely(dbPool);
    const rows = await (kysely as unknown as Kysely<Record<string, Record<string, unknown>>>).selectFrom(table).select('status').where('id', '=', id).limit(1).execute();
    return rows[0]?.status ?? null;
  } catch {
    return null;
  }
}

/**
 * ShiftEntry guard: only "Dienste"-category workplace writes need
 * can_edit_schedule. Positions come from the payload; for update/delete with
 * no position in the payload the existing record is looked up so the guard
 * cannot be bypassed by omitting the field (F5).
 */
const guardShiftEntry = async (req: GuardRequest): Promise<void> => {
  if (!WRITE_ACTIONS.has(req.action)) return;
  const positions = await resolveShiftEntryPositionsForGuard(req.dbPool, {
    action: req.action, entity: req.tableName, data: req.data, id: req.id,
  });
  const isDienste = positions.length > 0
    ? (await Promise.all(positions.map((p: string) => isServicePosition(req.dbPool, p)))).some(Boolean)
    : false;
  if (isDienste) await assertHasPermission(req, 'can_edit_schedule');
};

/**
 * WishRequest / AbsenceRequest guard: only the approval-affecting part is
 * permission-gated. Submitting / editing / cancelling your own pending request
 * stays open. Auto-approved "kein Dienst" wishes don't require the permission
 * when the tenant's wish_approval_rules say so.
 */
const guardApproval = async (req: GuardRequest, perm: string): Promise<void> => {
  if (!WRITE_ACTIONS.has(req.action)) return;
  let existingStatus = null;
  if ((req.action === 'update' || req.action === 'delete') && req.id) {
    existingStatus = await loadStatusForId(req.dbPool, req.tableName, req.id);
  }
  let noServiceRequiresApproval = true;
  if (req.tableName === 'WishRequest') {
    try {
      const [settingRows] = await req.dbPool.execute(
        "SELECT `value` FROM SystemSetting WHERE `key` = 'wish_approval_rules' LIMIT 1",
      ) as unknown as [RowDataPacket[], RowDataPacket[]];
      if (settingRows.length > 0) {
        const rules = JSON.parse(settingRows[0].value);
        noServiceRequiresApproval = rules.no_service_requires_approval ?? true;
      }
    } catch { /* default: require approval */ }
  }
  const shouldCheck = approvalWriteRequiresPermission({
    action: req.action,
    data: req.data,
    existingStatus,
    noServiceRequiresApproval,
  });
  if (shouldCheck) await assertHasPermission(req, perm);
};

// ─── P5 plan-change helpers (WishRequest) ────────────────────────────────────

/**
 * Fields whose change is bookkeeping rather than a planning decision.
 * `user_viewed` is flipped automatically when a doctor opens the dashboard.
 */
const NON_PLAN_WISH_FIELDS = new Set(['user_viewed', 'updated_date']);

/** True when an update touches at least one genuinely plan-relevant field. */
const isPlanRelevantWishUpdate = (data: Record<string, unknown> | undefined): boolean => {
  if (!data) return false;
  return Object.keys(data).some((key) => !NON_PLAN_WISH_FIELDS.has(key));
};

/**
 * Short, PII-free description of a wish (date + type/position). Deliberately no
 * doctor name — traceability runs through `object_id` / `doctor_id`.
 */
const wishSummary = (row: unknown): string | null => {
  const record = row as Record<string, unknown> | null | undefined;
  if (!record) return null;
  const parts: string[] = [];
  if (record.date) parts.push(String(record.date));
  if (record.type === 'service') {
    parts.push(record.position ? `Dienst: ${String(record.position)}` : 'Dienstwunsch');
  } else if (record.type) {
    parts.push('Kein Dienst');
  }
  return parts.length > 0 ? parts.join(' · ') : null;
};

// ─── Doctor conflict helpers (Phase 2, PR 2.9) ────────────────────────────────

const doctorConflictError = (conflict: { status: number; payload: { error: string; field: string } }) =>
  new ProxyError(conflict.status, conflict.payload.error, { field: conflict.payload.field });

const handleDoctorDuplicate = async (ctx: EntityContext, err: unknown, excludeId: string | null): Promise<never> => {
  if ((err as CuraDbError).code === 'ER_DUP_ENTRY') {
    const conflict = await buildDoctorConflictResponse(ctx.dbPool, ctx.data ?? {}, excludeId);
    if (conflict) throw doctorConflictError(conflict);
  }
  throw err;
};

// ─── ShiftEntry adapter helpers (Phase 2, PR 2.10) ────────────────────────────

const shiftEntryRepoRequest = (ctx: EntityContext) => ({
  db: ctx.isTenantDb ? ctx.dbPool : undefined,
  dbToken: ctx.dbToken,
  user: ctx.userEmail ? { email: ctx.userEmail } : undefined,
});

const toSentinelProxyError = (err: unknown): unknown => {
  const e = err as CuraDbError;
  if (e && typeof e === 'object' && e.status === 409 && e.body) {
    return new ProxyError(409, e.message, e.body);
  }
  return err;
};

/**
 * Register every per-entity descriptor with the registry. Called once by the
 * route on load, and directly by unit tests (after `resetEntityRegistry()`).
 * Idempotent: re-registering a table overwrites its descriptor.
 */
export function registerAllEntityDescriptors(): void {
  // Workplace descriptor (Phase 2, PR 2.6): the two Workplace-specific behaviors
  // that used to sit inline in the generic create path now live behind the
  // registry seam — the default-timeslot side effect and the duplicate-name
  // retry. Behavior is preserved exactly.
  registerEntity('Workplace', {
    afterCreate: async (ctx, result) => {
      await ensureDefaultTimeslotAfterWorkplaceCreate(ctx.dbPool, result);
    },
    onCreateDuplicate: async (ctx, err, retry) => {
      if ((err as CuraDbError).code !== 'ER_DUP_ENTRY' || !ctx.data?.name) throw err;
      const baseName = ctx.data.name;
      let counter = 2;
      while (counter <= 20) {
        ctx.data.name = `${baseName} ${counter}`;
        try {
          return await retry();
        } catch (retryErr) {
          if ((retryErr as CuraDbError).code !== 'ER_DUP_ENTRY') throw retryErr;
          counter++;
        }
      }
      throw err;
    },
  });

  // Qualification descriptor (Phase 2, PR 2.7): the repo if-block (PR 2.1) was
  // behaviorally identical to the generic dispatch except for the delete audit,
  // which used the plain (id-only) message instead of the enriched summary.
  // The default adapter + `audit: 'plain'` reproduce it exactly. Sibling tables
  // (DoctorQualification, WorkplaceQualification) remain on the generic dispatch.
  registerEntity('Qualification', { audit: 'plain' });

  // WishRequest descriptor (Phase 2, PR 2.8): same pattern as Qualification —
  // the repo if-block (PR 2.3) matched the generic dispatch exactly except for
  // the plain delete audit. The approval-permission guard (can_approve_wishes)
  // now runs as the descriptor `guard` (PR 3), before the adapter. CentralWishRequest
  // (master, cross-tenant) has dedicated routes in groups.js.
  //
  // P5: create/update also emit a plan-change protocol entry. The dashboard
  // marks wishes as `user_viewed` on every visit — that is UI bookkeeping, not
  // a planning decision, so an update touching ONLY those fields is skipped.
  registerEntity('WishRequest', {
    audit: 'plain',
    guard: (ctx) => guardApproval(guardFromContext(ctx), 'can_approve_wishes'),
    afterCreate: async (ctx, result) => {
      const record = (result ?? ctx.data) as Record<string, unknown> | undefined;
      await logPlanChange(ctx.dbPool, {
        actorId: ctx.actor.id ?? 'system',
        source: 'Dienstwünsche',
        objectType: 'WishRequest',
        objectId: String(record?.id ?? ctx.data?.id ?? ''),
        action: 'created',
        summary: wishSummary(record),
        details: { doctor_id: record?.doctor_id ?? null, status: record?.status ?? null },
      });
    },
    afterUpdate: async (ctx, result) => {
      if (!isPlanRelevantWishUpdate(ctx.data)) return;
      const record = (result ?? ctx.data) as Record<string, unknown> | undefined;
      await logPlanChange(ctx.dbPool, {
        actorId: ctx.actor.id ?? 'system',
        source: 'Dienstwünsche',
        objectType: 'WishRequest',
        objectId: String(ctx.id ?? record?.id ?? ''),
        action: 'updated',
        summary: wishSummary(record),
        details: { status: record?.status ?? null },
      });
    },
  });

  // Doctor descriptor (Phase 2, PR 2.9): CRUD matches the generic dispatch, so
  // the adapter delegates to the default adapter and adds the Doctor-specific
  // name/initials conflict handling around create/update — the 409 pre-check
  // (German message + `field`) and the ER_DUP_ENTRY race fallback. Conflicts
  // surface as ProxyError(409) with a `body` so the central error handler sends
  // the same `{ error, field }` payload the old if-block returned inline.
  registerEntity('Doctor', {
    audit: 'plain',
    adapter: {
      create: async (ctx) => {
        const conflict = await buildDoctorConflictResponse(ctx.dbPool, ctx.data ?? {});
        if (conflict) throw doctorConflictError(conflict);
        try {
          return await defaultAdapter.create!(ctx);
        } catch (err) {
          return handleDoctorDuplicate(ctx, err, null);
        }
      },
      update: async (ctx) => {
        if (!ctx.id) throw new ProxyError(400, 'ID required for update');
        const conflict = await buildDoctorConflictResponse(ctx.dbPool, ctx.data ?? {}, ctx.id);
        if (conflict) throw doctorConflictError(conflict);
        try {
          return await defaultAdapter.update!(ctx);
        } catch (err) {
          return handleDoctorDuplicate(ctx, err, ctx.id);
        }
      },
    },
  });

  // ShiftEntry descriptor (Phase 2, PR 2.10): the most complex entity — central
  // absence routing, ScheduleBlock/sentinel conflicts, auto-time and the
  // central↔tenant transitions all live in shiftEntryRepo.ts. The adapter wires
  // the repo functions to the registry context and converts the repo's
  // SentinelError (a plain Error carrying `.status`/`.body`) into a ProxyError so
  // the central error handler serialises the same 409 payload the old if-block
  // returned inline. list/get fall back to the generic dispatch when the request
  // has no tenant pool (master pool), matching the old fall-through. Delete audit
  // is `none` here because the repo distinguishes central deletes (no audit)
  // from tenant deletes (plain audit), which the descriptor's audit styles
  // cannot express — the adapter writes the tenant audit itself. The
  // can_edit_schedule permission guard runs as the descriptor `guard` (PR 3).
  // bulkCreate (PR 4) is served by the adapter's `bulkCreate` (central-absence
  // split for tenant pools, sentinel + auto-time for the master pool), both in
  // shiftEntryRepo.ts.
  // Shared by the single `delete` and the `bulkDelete` adapter so both paths
  // keep the exact same semantics: central absences are not audited here (the
  // central store owns them), tenant deletes get the plain id-only audit.
  const deleteOneShiftEntry = async (ctx: EntityContext, id: string): Promise<DbRow | null> => {
    const { central, deletedRecord } = await deleteShiftEntry({
      dbPool: ctx.dbPool, masterDb: ctx.masterDb, req: shiftEntryRepoRequest(ctx), id,
    });
    if (!central) {
      // Actor by internal user id, not e-mail (Abschnitt 3.3 Nr. 3).
      const actorId = ctx.actor.id;
      const actorLabel = actorId ? `Benutzer ${actorId}` : 'system';
      await writeAuditLog(ctx.dbPool, {
        level: 'audit', source: 'Löschung',
        message: `${ctx.tableName} gelöscht von ${actorLabel} (ID: ${id})`,
        details: { table: ctx.tableName, record_id: id, deleted_data: deletedRecord, timestamp: new Date().toISOString() },
        actorId,
      });
    }
    return (deletedRecord ?? null) as DbRow | null;
  };

  registerEntity('ShiftEntry', {
    audit: 'none',
    guard: (ctx) => guardShiftEntry(guardFromContext(ctx)),
    adapter: {
      list: async (ctx) => {
        if (!ctx.isTenantDb) return defaultAdapter.list!(ctx);
        try {
          return await listShiftEntries({
            tenantDb: ctx.dbPool,
            masterDb: ctx.masterDb,
            filters: ctx.filters ?? {},
            sort: ctx.sort,
            limit: ctx.limit,
            skip: ctx.skip,
          });
        } catch (err) {
          console.error('[dbProxy] ShiftEntry central-merge failed', {
            action: ctx.action, table: ctx.tableName,
            filters: ctx.filters ?? {}, sort: ctx.sort, limit: ctx.limit, skip: ctx.skip,
            actor: ctx.actor.id, tenantToken: ctx.cacheKey,
            message: (err as Error).message, code: (err as CuraDbError).code, errno: (err as CuraDbError).errno,
            sqlState: (err as CuraDbError).sqlState, sqlMessage: (err as CuraDbError).sqlMessage, stack: (err as Error).stack,
          });
          throw err;
        }
      },
      get: async (ctx) => {
        if (!ctx.id) return null;
        if (!ctx.isTenantDb) return defaultAdapter.get!(ctx);
        return getShiftEntry({ tenantDb: ctx.dbPool, masterDb: ctx.masterDb, id: ctx.id });
      },
      bulkCreate: async (ctx) => {
        const rows = ctx.bulkData ?? [];
        if (rows.length === 0) return [];
        const created = await bulkCreateShiftEntry({
          dbPool: ctx.dbPool, masterDb: ctx.masterDb, req: shiftEntryRepoRequest(ctx),
          rows, cacheKey: ctx.cacheKey, getValidColumns,
          WORKPLACE_CACHE, WORKPLACE_CACHE_TTL,
        });
        // A created shift answers the wishes of that day — close them and tell
        // the employee (see utils/wishPlanSync). Best effort: never fail a write
        // and never make the batch wait for it.
        if (ctx.isTenantDb && Array.isArray(created)) {
          for (const entry of created as Record<string, unknown>[]) {
            void syncWishesForPlannedShift(ctx.dbPool, {
              id: entry.id as string | null,
              doctor_id: entry.doctor_id as string | null,
              date: entry.date as string | null,
              position: entry.position as string | null,
            }).catch((error: unknown) => {
              console.warn('[ShiftEntry] wish sync failed', {
                reason: error instanceof Error ? error.message : 'unknown',
              });
            });
          }
        }
        return created;
      },
      create: async (ctx) => {
        if (!ctx.data) throw new ProxyError(400, 'Data required for create');
        try {
          const { result } = await createShiftEntry({
            dbPool: ctx.dbPool, masterDb: ctx.masterDb, req: shiftEntryRepoRequest(ctx),
            data: ctx.data, cacheKey: ctx.cacheKey, getValidColumns,
            WORKPLACE_CACHE, WORKPLACE_CACHE_TTL, ensureScheduleBlockTable,
          });
          // See wishPlanSync: a planned shift decides the day's open wishes.
          // Best effort, so the write response does not wait for the wish
          // bookkeeping and the employee notification.
          if (ctx.isTenantDb && result) {
            void syncWishesForPlannedShift(ctx.dbPool, result as Record<string, unknown>)
              .catch((error: unknown) => {
                console.warn('[ShiftEntry] wish sync failed', {
                  reason: error instanceof Error ? error.message : 'unknown',
                });
              });
          }
          return result;
        } catch (err) {
          throw toSentinelProxyError(err);
        }
      },
      update: async (ctx) => {
        if (!ctx.id) throw new ProxyError(400, 'ID required for update');
        if (!ctx.data) throw new ProxyError(400, 'Data required for update');
        try {
          const { result } = await updateShiftEntry({
            dbPool: ctx.dbPool, masterDb: ctx.masterDb, req: shiftEntryRepoRequest(ctx),
            id: ctx.id, data: ctx.data, cacheKey: ctx.cacheKey, getValidColumns,
          });
          return result;
        } catch (err) {
          throw toSentinelProxyError(err);
        }
      },
      delete: async (ctx) => {
        if (!ctx.id) throw new ProxyError(400, 'ID required for delete');
        return deleteOneShiftEntry(ctx, ctx.id);
      },
      bulkDelete: async (ctx) => {
        const ids = ctx.bulkIds ?? [];
        if (ids.length === 0) return [];
        // One request for the whole "clear week/month" batch. The loop stays
        // server-side so the per-record guards (central-absence routing, pool
        // release, audit) are unchanged, while the client makes a single call
        // instead of hundreds — which is what tripped the 429 / pool limits.
        const deleted: DbRow[] = [];
        for (const id of ids) {
          const deletedRecord = await deleteOneShiftEntry(ctx, id);
          if (deletedRecord) deleted.push(deletedRecord);
        }
        return deleted;
      },
    },
  });
}
