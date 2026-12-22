/**
 * Entity registry for the `/api/db` dispatch (Phase 2, PR 2.6).
 *
 * The registry is the deep module behind the dbProxy seam: the router resolves
 * `tableName` → descriptor and calls `dispatchEntityAction(ctx)`; everything a
 * write needs — column filtering, audit logging, realtime broadcast, duplicate
 * retry hooks — is owned HERE, once, instead of being repeated per dispatch
 * branch in the route. Adapters are HTTP-free: they receive an `EntityContext`
 * and return results (or throw `ProxyError`); translating to `res.json` /
 * status codes is the router's only job.
 *
 * Testability: this module imports NO route and NO `server/index.ts`, so unit
 * tests drive it with a fake pool — the seam has two adapters (MySQL in prod,
 * in-memory fakes in tests).
 *
 * Scope: the default adapter replicates the generic dispatch for
 * list/filter/get/create/update/delete/bulkCreate EXACTLY (including the
 * table-not-exist → `[]` fallback and the Workplace duplicate-name retry via
 * descriptor hooks). Per-entity behavior (Qualification/WishRequest/Doctor
 * delete audits, Doctor conflicts, ShiftEntry central-absence routing +
 * sentinel/auto-time, and the write-permission guards) lives in descriptors
 * registered by the route; the route's inline if-blocks are gone.
 */

import crypto from 'crypto';
import type { Pool } from 'mysql2/promise';

import { broadcastPlanUpdate, isPlanSyncEntity } from '../utils/realtime.js';
import {
  createMirrorOverride,
  syncMirrorAfterRotationWrite,
  syncMirrorAfterSettingWrite,
  syncMirrorAfterShiftWrites,
  toIsoDate,
} from '../utils/rotationMirror.js';
import { getValidColumns } from '../utils/schema.js';
import { writeAuditLog, enrichAuditDetails } from '../utils/auditLog.js';
import { insertRow, updateRow, deleteRow, selectRow, filterRows, bulkInsert } from '../utils/queryHelpers.js';
import { fromSqlRow } from '../utils/sqlMarshal.js';
import { notifyApprovers, notifyDashboardChange } from '../utils/webPush.js';
import { recordReleasedPlanChanges } from '../utils/planReleaseService.js';

type SqlRow = Record<string, unknown>;

interface CuraDbError extends Error {
  code?: string;
  status?: number;
}

export type EntityAction = 'list' | 'filter' | 'get' | 'create' | 'update' | 'delete' | 'bulkCreate' | 'bulkDelete';

/**
 * Everything an adapter needs, resolved by the router. The pool is the
 * request-scoped (tenant or master) pool — adapters never import a pool.
 */
export interface EntityContext {
  tableName: string;
  action: EntityAction;
  dbPool: Pool;
  /**
   * Master (central) pool. Only entities that route writes to the central
   * store (ShiftEntry central absences) need it; the router always provides it.
   */
  masterDb: Pool;
  /** True when `dbPool` is a tenant pool (`req.db` set) rather than the master pool. */
  isTenantDb: boolean;
  /** Raw tenant DB token from the request (`req.dbToken`), for tenant-id resolution. */
  dbToken?: string;
  cacheKey: string;
  scope: string;
  /** Broadcast actor (email defaults to 'system', matching the router). */
  actor: { id?: string; email: string };
  /** Raw JWT email; audit entries fall back to 'unknown' (preserved). */
  userEmail?: string;
  /** Requesting tab (`x-realtime-client-id`), echoed back with the plan update. */
  originClientId?: string | null;
  data?: SqlRow;
  /** Row array for bulkCreate (kept separate from `data` so single-row code is untouched). */
  bulkData?: SqlRow[];
  /** Id array for bulkDelete (one request for a whole "clear week/month" batch). */
  bulkIds?: string[];
  /** Dedicated plan routes record their own previous rows; generic proxy writes use this hook. */
  recordPlanReleaseChanges?: boolean;
  id?: string;
  filters?: SqlRow;
  sort?: string;
  limit?: string | number;
  skip?: string | number;
}

/** HTTP-free per-entity operations. Missing methods fall back to the default adapter. */
export interface EntityAdapter {
  list?: (ctx: EntityContext) => Promise<unknown>;
  get?: (ctx: EntityContext) => Promise<unknown>;
  create?: (ctx: EntityContext) => Promise<unknown>;
  update?: (ctx: EntityContext) => Promise<unknown>;
  delete?: (ctx: EntityContext) => Promise<unknown>;
  bulkCreate?: (ctx: EntityContext) => Promise<unknown>;
  bulkDelete?: (ctx: EntityContext) => Promise<unknown>;
}

/**
 * Per-entity configuration behind the seam:
 * - `guard`: runs before the action; throw `ProxyError` to deny (PRs 2.7+ move
 *   the route's pre-action permission guards here).
 * - `afterCreate`: post-create side effect (e.g. Workplace default timeslot).
 * - `afterUpdate`: post-update side effect (e.g. P5 plan-change protocol).
 * - `onCreateDuplicate`: handle an insert failure (e.g. Workplace name retry);
 *   must rethrow when not handled.
 * - `audit`: delete-audit style. `enriched` (generic path: doctor name +
 *   summary), `plain` (repo path: id-only message), `none`.
 */
export interface EntityDescriptor {
  adapter?: EntityAdapter;
  guard?: (ctx: EntityContext) => Promise<void>;
  afterCreate?: (ctx: EntityContext, result: unknown) => Promise<void>;
  afterUpdate?: (ctx: EntityContext, result: unknown) => Promise<void>;
  onCreateDuplicate?: (ctx: EntityContext, err: unknown, retry: () => Promise<unknown>) => Promise<unknown>;
  audit?: 'enriched' | 'plain' | 'none';
}

/** HTTP-shaped error the router's error handler translates via `err.status`. */
export class ProxyError extends Error {
  status: number;
  /**
   * Optional extra response fields merged into the error JSON by the central
   * error handler (e.g. the Doctor 409 conflict `{ field: 'name' }`). Only
   * ProxyError instances set this, so no DB error can leak extra fields.
   */
  body?: Record<string, unknown>;
  constructor(status: number, message: string, body?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

const entityRegistry = new Map<string, EntityDescriptor>();

export function registerEntity(tableName: string, descriptor: EntityDescriptor): void {
  entityRegistry.set(tableName, descriptor);
}

/** Test seam: inspect/replace registrations without importing the route. */
export function getEntityDescriptor(tableName: string): EntityDescriptor | undefined {
  return entityRegistry.get(tableName);
}

export function resetEntityRegistry(): void {
  entityRegistry.clear();
}

const isTableMissing = (err: unknown): boolean =>
  (err as Error).message?.includes("doesn't exist") || (err as CuraDbError).code === 'ER_NO_SUCH_TABLE';

/**
 * The generic CRUD adapter — the former generic dispatch sections of
 * dbProxy.ts, behavior preserved exactly.
 */
export const defaultAdapter: EntityAdapter = {
  async list(ctx) {
    try {
      const rows = await filterRows(ctx.dbPool, ctx.tableName, {
        filters: ctx.filters ?? {},
        sort: ctx.sort,
        limit: ctx.limit,
        skip: ctx.skip,
      });
      return rows.map(fromSqlRow);
    } catch (err) {
      console.error('List Execute Error:', (err as Error).message, 'table:', ctx.tableName);
      if (isTableMissing(err)) {
        console.warn(`Table ${ctx.tableName} doesn't exist, returning empty array`);
        return [];
      }
      throw err;
    }
  },

  async get(ctx) {
    if (!ctx.id) return null;
    const row = await selectRow(ctx.dbPool, ctx.tableName, ctx.id);
    return row ? fromSqlRow(row) : null;
  },

  async create(ctx) {
    const data = ctx.data;
    if (!data) throw new ProxyError(400, 'Data required for create');
    if (!data.id) data.id = crypto.randomUUID();
    data.created_date = new Date();
    data.updated_date = new Date();
    data.created_by = ctx.actor.email;

    const validColumns = await getValidColumns(ctx.dbPool, ctx.tableName, ctx.cacheKey);
    let keys = Object.keys(data);
    if (validColumns && validColumns.length > 0) {
      keys = keys.filter((k) => validColumns.includes(k));
    }
    if (keys.length === 0) {
      console.error(`CREATE failed: No valid columns for ${ctx.tableName}. Data keys:`, Object.keys(data), 'Valid columns:', validColumns);
      throw new ProxyError(500, `No valid columns found for table ${ctx.tableName}`);
    }

    await insertRow(ctx.dbPool, ctx.tableName, keys, data);
    return data;
  },

  async update(ctx) {
    if (!ctx.id) throw new ProxyError(400, 'ID required for update');
    const data = ctx.data;
    if (!data) throw new ProxyError(400, 'Data required for update');
    data.updated_date = new Date();

    const validColumns = await getValidColumns(ctx.dbPool, ctx.tableName, ctx.cacheKey);
    let keys = Object.keys(data).filter((k) => k !== 'id');
    if (validColumns) {
      keys = keys.filter((k) => validColumns.includes(k));
    }
    if (keys.length === 0) return { success: true };

    await updateRow(ctx.dbPool, ctx.tableName, keys, data, ctx.id);
    const row = await selectRow(ctx.dbPool, ctx.tableName, ctx.id);
    return row ? fromSqlRow(row) : null;
  },

  async delete(ctx) {
    if (!ctx.id) throw new ProxyError(400, 'ID required for delete');
    const existing = await selectRow(ctx.dbPool, ctx.tableName, ctx.id);
    const deletedRecord = existing ? fromSqlRow(existing) : null;
    await deleteRow(ctx.dbPool, ctx.tableName, ctx.id);
    return deletedRecord;
  },

  /**
   * Generic bulk insert (the former route bulkCreate generic branch, behavior
   * preserved): stamp id/dates/created_by on each row, filter the union of keys
   * through `getValidColumns`, then a single atomic `bulkInsert`. The
   * ShiftEntry-specific sentinel/auto-time branches do NOT live here — the
   * ShiftEntry descriptor overrides `bulkCreate` for those.
   */
  async bulkCreate(ctx) {
    const rows = ctx.bulkData;
    if (!rows || rows.length === 0) return [];

    const processed = rows.map((item) => {
      if (!item.id) item.id = crypto.randomUUID();
      item.created_date = new Date();
      item.updated_date = new Date();
      item.created_by = ctx.actor.email;
      return item;
    });

    const allKeys = new Set<string>();
    processed.forEach((item) => Object.keys(item).forEach((k) => allKeys.add(k)));
    let keys = Array.from(allKeys);

    const validColumns = await getValidColumns(ctx.dbPool, ctx.tableName, ctx.cacheKey);
    if (validColumns) {
      keys = keys.filter((k) => validColumns.includes(k));
    }
    if (keys.length === 0) {
      const err = new Error('No valid columns found for insert') as Error & { status: number };
      err.status = 400;
      throw err;
    }

    await bulkInsert(ctx.dbPool, ctx.tableName, keys, processed);
    return processed;
  },
};

/** Tables whose previous row matters to the mirror-mode triggers. */
const MIRROR_PREVIOUS_ROW_TABLES = new Set(['ShiftEntry', 'TrainingRotation', 'SystemSetting']);

async function loadPreviousMirrorRow(ctx: EntityContext): Promise<SqlRow | null> {
  if (!ctx.id || !MIRROR_PREVIOUS_ROW_TABLES.has(ctx.tableName)) return null;
  try {
    return (await selectRow(ctx.dbPool, ctx.tableName, ctx.id)) as SqlRow | null;
  } catch {
    return null;
  }
}

/** Reconcile the rotation mirror after ShiftEntry writes. */
async function notifyMirrorAfterShiftWrites(ctx: EntityContext, rows: unknown): Promise<void> {
  if (ctx.tableName !== 'ShiftEntry') return;
  const list = (Array.isArray(rows) ? rows : [rows]).filter(
    (row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object',
  );
  if (list.length === 0) return;
  await syncMirrorAfterShiftWrites({
    tenantDb: ctx.dbPool,
    masterDb: ctx.masterDb,
    rows: list,
    actor: ctx.actor,
    realtimeScope: ctx.scope,
  });
}

/** Reconcile the rotation mirror after TrainingRotation writes. */
async function notifyMirrorAfterRotationWrites(ctx: EntityContext, records: unknown[]): Promise<void> {
  if (ctx.tableName !== 'TrainingRotation') return;
  const doctorIds = new Set<string>();
  const dates: string[] = [];
  for (const record of records) {
    if (!record || typeof record !== 'object') continue;
    const row = record as SqlRow;
    if (typeof row.doctor_id === 'string' && row.doctor_id) doctorIds.add(row.doctor_id);
    for (const key of ['start_date', 'end_date']) {
      const iso = toIsoDate(row[key]);
      if (iso) dates.push(iso);
    }
  }
  dates.sort();
  await syncMirrorAfterRotationWrite({
    tenantDb: ctx.dbPool,
    masterDb: ctx.masterDb,
    doctorId: doctorIds.size === 1 ? [...doctorIds][0] : undefined,
    dateFrom: dates.length > 0 ? dates[0] : undefined,
    dateTo: dates.length > 0 ? dates[dates.length - 1] : undefined,
    actor: ctx.actor,
    realtimeScope: ctx.scope,
  });
}

/** Reconcile the rotation mirror after a SystemSetting write (only the mirror key). */
async function notifyMirrorAfterSettingWrite(ctx: EntityContext, key: unknown): Promise<void> {
  if (ctx.tableName !== 'SystemSetting') return;
  await syncMirrorAfterSettingWrite({
    tenantDb: ctx.dbPool,
    masterDb: ctx.masterDb,
    settingKey: typeof key === 'string' ? key : undefined,
    actor: ctx.actor,
    realtimeScope: ctx.scope,
  });
}

async function recordGenericPlanReleaseAudit(
  ctx: EntityContext,
  action: 'created' | 'updated' | 'deleted',
  entries: unknown[],
): Promise<void> {
  if (!ctx.recordPlanReleaseChanges || ctx.tableName !== 'ShiftEntry') return;
  const rows = entries.filter((entry): entry is Record<string, unknown> => (
    typeof entry === 'object' && entry !== null
    && typeof (entry as Record<string, unknown>).id === 'string'
    && (entry as Record<string, unknown>).date !== undefined
  ));
  if (rows.length === 0) return;
  await recordReleasedPlanChanges(ctx.dbPool, rows, action, ctx.actor);
}

/**
 * The single dispatch path: guard → adapter action → core-owned post-effects
 * (audit, broadcast, afterCreate). Returns the value the router sends as JSON.
 */
export async function dispatchEntityAction(ctx: EntityContext): Promise<unknown> {
  const descriptor = entityRegistry.get(ctx.tableName);
  // Merge over the default adapter so a partial descriptor adapter (e.g. Doctor
  // overrides only create/update) still inherits list/get/delete/bulkCreate.
  const adapter: EntityAdapter = { ...defaultAdapter, ...descriptor?.adapter };

  if (descriptor?.guard) await descriptor.guard(ctx);

  const impl = ctx.action === 'filter' ? adapter.list : adapter[ctx.action];
  if (!impl) throw new ProxyError(400, 'Unknown action');

  if (ctx.action === 'create') {
    let result: unknown;
    try {
      result = await impl(ctx);
    } catch (err) {
      if (!descriptor?.onCreateDuplicate) throw err;
      result = await descriptor.onCreateDuplicate(ctx, err, () => impl(ctx));
    }
    if (isPlanSyncEntity(ctx.tableName)) {
      broadcastPlanUpdate({
        scope: ctx.scope,
        entity: ctx.tableName,
        action: 'create',
        recordId: ((result as SqlRow | undefined)?.id as string | undefined) ?? (ctx.data?.id as string | undefined) ?? null,
        actor: ctx.actor,
        originClientId: ctx.originClientId,
      });
    }
    if (ctx.tableName === 'ShiftEntry') notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'shift_changes', result);
    // A new wish lands in the approval queue, so notify the planners.
    if (ctx.tableName === 'WishRequest') {
      notifyApprovers(ctx.masterDb, ctx.dbToken, 'wish_approvals', 'can_approve_wishes');
    }
    if (descriptor?.afterCreate) await descriptor.afterCreate(ctx, result);
    await notifyMirrorAfterShiftWrites(ctx, ctx.data);
    await notifyMirrorAfterRotationWrites(ctx, [result, ctx.data]);
    await notifyMirrorAfterSettingWrite(ctx, ctx.data?.key);
    await recordGenericPlanReleaseAudit(ctx, 'created', [result]);
    return result;
  }

  if (ctx.action === 'update') {
    const previous = await loadPreviousMirrorRow(ctx);
    // Mirror rows are derived: editing one converts it into a manual row so
    // the user's edit wins; the sync then re-derives the untouched tuple.
    if (ctx.tableName === 'ShiftEntry' && previous && previous.rotation_mirror && ctx.data) {
      ctx.data.rotation_mirror = 0;
    }
    const result = await impl(ctx);
    if (ctx.tableName === 'ShiftEntry') notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'shift_changes', result, ctx.data);
    // Only a status decision matters to the user, not flags like user_viewed.
    if (ctx.tableName === 'WishRequest' && ctx.data && 'status' in ctx.data) {
      notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'wish_decisions', result);
    }
    if (descriptor?.afterUpdate) await descriptor.afterUpdate(ctx, result);
    if (isPlanSyncEntity(ctx.tableName)) {
      broadcastPlanUpdate({
        scope: ctx.scope,
        entity: ctx.tableName,
        action: 'update',
        recordId: ctx.id ?? null,
        actor: ctx.actor,
        originClientId: ctx.originClientId,
      });
    }
    await notifyMirrorAfterShiftWrites(ctx, [previous, result]);
    await notifyMirrorAfterRotationWrites(ctx, [previous, result, ctx.data]);
    await notifyMirrorAfterSettingWrite(ctx, ctx.data?.key ?? previous?.key);
    await recordGenericPlanReleaseAudit(ctx, 'updated', [previous, result]);
    return result;
  }

  if (ctx.action === 'delete') {
    const deletedRecord = await impl(ctx);
    // Explicit "remove from workplace": a client delete of a materialized mirror
    // row records an override so the sync does not re-create it. Derived-data
    // removals (absence/displacement) never delete mirror rows client-side.
    if (ctx.tableName === 'ShiftEntry' && deletedRecord && (deletedRecord as SqlRow).rotation_mirror) {
      await createMirrorOverride(ctx.dbPool, deletedRecord as SqlRow);
    }
    const audit = descriptor?.audit ?? 'enriched';
    if (audit !== 'none') {
      // The actor is identified by internal user id, never by e-mail address
      // (Abschnitt 3.3 Nr. 3 des Protokollierungskonzepts). The previous
      // message embedded the raw JWT e-mail in every delete audit entry.
      const actorId = ctx.actor.id;
      const actorLabel = actorId ? `Benutzer ${actorId}` : 'system';
      const timestamp = new Date().toISOString();
      const baseDetails: SqlRow = { table: ctx.tableName, record_id: ctx.id, deleted_data: deletedRecord, timestamp };
      let message: string;
      let details: unknown = baseDetails;
      if (audit === 'enriched') {
        const enriched = (await enrichAuditDetails(ctx.dbPool, baseDetails)) as SqlRow | null;
        details = enriched;
        message = enriched?.summary
          ? `${ctx.tableName} gelöscht: ${enriched.summary} von ${actorLabel}`
          : `${ctx.tableName} gelöscht von ${actorLabel} (ID: ${ctx.id})`;
      } else {
        message = `${ctx.tableName} gelöscht von ${actorLabel} (ID: ${ctx.id})`;
      }
      await writeAuditLog(ctx.dbPool, {
        level: 'audit',
        source: 'Löschung',
        message,
        details,
        actorId,
      });
    }
    if (ctx.tableName === 'ShiftEntry') notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'shift_changes', deletedRecord);
    if (isPlanSyncEntity(ctx.tableName)) {
      broadcastPlanUpdate({
        scope: ctx.scope,
        entity: ctx.tableName,
        action: 'delete',
        recordId: ctx.id ?? null,
        actor: ctx.actor,
        originClientId: ctx.originClientId,
      });
    }
    await notifyMirrorAfterShiftWrites(ctx, deletedRecord);
    await notifyMirrorAfterRotationWrites(ctx, [deletedRecord]);
    await notifyMirrorAfterSettingWrite(ctx, (deletedRecord as SqlRow | null)?.key);
    await recordGenericPlanReleaseAudit(ctx, 'deleted', [deletedRecord]);
    return { success: true };
  }

  if (ctx.action === 'bulkCreate') {
    const result = await impl(ctx);
    // Broadcast only for a non-empty batch: the old route returned `[]` early
    // (before the broadcast) for empty input and for a ShiftEntry batch that
    // the sentinel filtered down to nothing.
    if (ctx.tableName === 'ShiftEntry' && Array.isArray(result)) notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'shift_changes', result);
    if (Array.isArray(result) && result.length > 0 && isPlanSyncEntity(ctx.tableName)) {
      broadcastPlanUpdate({
        scope: ctx.scope,
        entity: ctx.tableName,
        action: 'bulkCreate',
        recordCount: result.length,
        actor: ctx.actor,
        originClientId: ctx.originClientId,
      });
    }
    await notifyMirrorAfterShiftWrites(ctx, result);
    await notifyMirrorAfterRotationWrites(ctx, Array.isArray(result) ? result : []);
    await recordGenericPlanReleaseAudit(ctx, 'created', Array.isArray(result) ? result : []);
    return result;
  }

  if (ctx.action === 'bulkDelete') {
    const result = await impl(ctx);
    // One dashboard nudge and one plan broadcast for the whole batch instead of
    // one per record — the single-request counterpart to N sequential deletes.
    if (ctx.tableName === 'ShiftEntry' && Array.isArray(result)) {
      notifyDashboardChange(ctx.masterDb, ctx.dbToken, 'shift_changes', result);
      // Explicit "remove from workplace" for each deleted mirror row.
      for (const row of result as Array<Record<string, unknown>>) {
        if (row.rotation_mirror) await createMirrorOverride(ctx.dbPool, row);
      }
    }
    if (Array.isArray(result) && result.length > 0 && isPlanSyncEntity(ctx.tableName)) {
      broadcastPlanUpdate({
        scope: ctx.scope,
        entity: ctx.tableName,
        action: 'delete',
        recordCount: result.length,
        actor: ctx.actor,
        originClientId: ctx.originClientId,
      });
    }
    await notifyMirrorAfterShiftWrites(ctx, result);
    await notifyMirrorAfterRotationWrites(ctx, Array.isArray(result) ? result : []);
    await recordGenericPlanReleaseAudit(ctx, 'deleted', Array.isArray(result) ? result : []);
    return result;
  }

  return impl(ctx);
}
