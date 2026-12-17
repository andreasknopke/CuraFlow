/**
 * Rotation mirror mode (Spiegelmodus) — sync engine.
 *
 * When the tenant-wide SystemSetting `training_rotation_mirror` is 'true', the
 * scheduler shows the workplaces assigned in the training rotation planner as
 * materialized `ShiftEntry` rows flagged `rotation_mirror = 1`. The rotation
 * plan stays the source of truth: the pure planner (rotationMirrorPlan.ts)
 * derives the desired rows, this module loads the inputs and reconciles them
 * (insert missing, delete stale) in one transaction.
 *
 * Mirrored rows are derived data: every lifecycle change is server-owned by
 * the triggers below. A client delete of a mirror row records an override
 * (explicit "remove from workplace"); a client edit converts the row to a
 * manual row (the edit wins until the manual row is gone again).
 *
 * @module utils/rotationMirror
 */

import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { ABSENCE_RULE_DEFAULTS } from './absenceAssignmentConflicts.js';
import { broadcastPlanUpdate } from './realtime.js';
import type { AvailabilityDoctor, AvailabilityPlanEntry } from './staffingAvailability.js';
import {
  cellDateKey,
  doctorDateKey,
  mirrorKey,
  planRotationMirrorRows,
  type CentralAbsenceRow,
  type MirrorRow,
  type RotationRow,
  type ShiftRow,
  type WorkplaceCategoryRow,
  type WorkplaceRow,
} from './rotationMirrorPlan.js';

export { cellDateKey, doctorDateKey, mirrorKey, planRotationMirrorRows, workplaceAllowsMultiple } from './rotationMirrorPlan.js';
export type {
  CentralAbsenceRow,
  MirrorRow,
  PlanInput,
  RotationRow,
  ShiftRow,
  WorkplaceCategoryRow,
  WorkplaceRow,
} from './rotationMirrorPlan.js';

export const ROTATION_MIRROR_SETTING_KEY = 'training_rotation_mirror';
export const MIRROR_CREATED_BY = 'rotation-mirror';
export const MIRROR_OVERRIDE_TABLE = 'TrainingRotationMirrorOverride';

export interface SyncOptions {
  tenantDb: Pool;
  /** Master pool, needed to read CentralAbsenceEntry for linked doctors. */
  masterDb?: Pool;
  actor?: { id?: string; email?: string };
  dateFrom: string;
  dateTo: string;
  /** Restrict the reconcile to one doctor (manual endpoint only). */
  doctorId?: string;
  realtimeScope?: string;
  isPublicHoliday?: (date: Date) => boolean;
}

export interface SyncResult {
  disabled: boolean;
  created: number;
  deleted: number;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function logMirrorError(context: string, error: unknown): void {
  const err = error as { message?: string; code?: string; sqlMessage?: string };
  console.error(
    '[rotationMirror] ' +
      JSON.stringify({
        context,
        message: err?.message ?? String(error),
        code: err?.code ?? null,
        sqlMessage: err?.sqlMessage ?? null,
      }),
  );
}

export function toIsoDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === 'string' && value.length >= 10) return value.slice(0, 10);
  return null;
}

function collectRowDates(rows: Array<Record<string, unknown>>): string[] {
  const dates = new Set<string>();
  for (const row of rows) {
    const iso = toIsoDate(row?.date);
    if (iso) dates.add(iso);
  }
  return [...dates].sort();
}

/** Default safety-net window: today through the end of the next year. */
export function defaultMirrorWindow(): { dateFrom: string; dateTo: string } {
  const now = new Date();
  return {
    dateFrom: now.toISOString().slice(0, 10),
    dateTo: `${now.getUTCFullYear() + 1}-12-31`,
  };
}

// ─── Settings & data access ────────────────────────────────────────────────

async function readSystemSettings(tenantDb: Pool, keys: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  try {
    const placeholders = keys.map(() => '?').join(',');
    const [rows] = await tenantDb.execute<RowDataPacket[]>(
      `SELECT \`key\`, \`value\` FROM SystemSetting WHERE \`key\` IN (${placeholders})`,
      keys,
    );
    for (const row of rows) {
      result.set(String(row.key), row.value === null || row.value === undefined ? '' : String(row.value));
    }
  } catch (error) {
    if ((error as { code?: string })?.code !== 'ER_NO_SUCH_TABLE') {
      logMirrorError('readSystemSettings', error);
    }
  }
  return result;
}

export async function isMirrorEnabled(tenantDb: Pool): Promise<boolean> {
  const settings = await readSystemSettings(tenantDb, [ROTATION_MIRROR_SETTING_KEY]);
  return settings.get(ROTATION_MIRROR_SETTING_KEY) === 'true';
}

function parseAbsenceRules(value: string | undefined): Record<string, boolean> {
  if (!value) return { ...ABSENCE_RULE_DEFAULTS };
  try {
    const parsed = JSON.parse(value) as Record<string, boolean>;
    return { ...ABSENCE_RULE_DEFAULTS, ...parsed };
  } catch {
    return { ...ABSENCE_RULE_DEFAULTS };
  }
}

function parseWorkplaceCategories(rawValue: string | undefined): WorkplaceCategoryRow[] {
  if (!rawValue) return [];
  try {
    const parsed: unknown = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    const categories: WorkplaceCategoryRow[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'string' && entry.trim() !== '') {
        categories.push({ name: entry.trim(), allows_multiple: true });
        continue;
      }
      if (entry && typeof entry === 'object') {
        const row = entry as { name?: unknown; allows_multiple?: unknown };
        if (typeof row.name === 'string' && row.name.trim() !== '') {
          categories.push({
            name: row.name.trim(),
            allows_multiple:
              row.allows_multiple === undefined || row.allows_multiple === null
                ? undefined
                : Boolean(row.allows_multiple),
          });
        }
      }
    }
    return categories;
  } catch {
    return [];
  }
}

interface MirrorContext {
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
}

async function loadMirrorContext(
  tenantDb: Pool,
  masterDb: Pool | undefined,
  dateFrom: string,
  dateTo: string,
  doctorId: string | undefined,
): Promise<MirrorContext> {
  const settings = await readSystemSettings(tenantDb, ['absence_blocking_rules', 'workplace_categories']);
  const absenceRules = parseAbsenceRules(settings.get('absence_blocking_rules'));
  const workplaceCategories = parseWorkplaceCategories(settings.get('workplace_categories'));

  const rotationSql = doctorId
    ? 'SELECT doctor_id, modality, start_date, end_date FROM TrainingRotation WHERE doctor_id = ? AND end_date >= ? AND start_date <= ?'
    : 'SELECT doctor_id, modality, start_date, end_date FROM TrainingRotation WHERE end_date >= ? AND start_date <= ?';
  const rotationParams = doctorId ? [doctorId, dateFrom, dateTo] : [dateFrom, dateTo];
  const [rotationRows] = await tenantDb.execute<RowDataPacket[]>(rotationSql, rotationParams);
  const rotations: RotationRow[] = rotationRows.map((r) => ({
    doctor_id: String(r.doctor_id),
    modality: r.modality === null || r.modality === undefined ? null : String(r.modality),
    start_date: toIsoDate(r.start_date) ?? '',
    end_date: toIsoDate(r.end_date) ?? '',
  }));

  const doctorIds = [...new Set(rotations.map((r) => r.doctor_id))];
  const doctorFilter = doctorIds.length > 0 ? ` WHERE id IN (${doctorIds.map(() => '?').join(',')})` : '';
  const emptyRows: [RowDataPacket[], unknown] = [[], undefined];

  const [workplaceRows, doctorRows, shiftRows, overrideRows, blockRows] = await Promise.all([
    tenantDb.execute<RowDataPacket[]>(
      'SELECT name, category, active_days, allows_multiple, allows_absence_overlap FROM Workplace',
    ),
    doctorIds.length > 0
      ? tenantDb.execute<RowDataPacket[]>(
          `SELECT id, fte, contract_start_date, contract_end_date, central_employee_id FROM Doctor${doctorFilter}`,
          doctorIds,
        )
      : Promise.resolve(emptyRows),
    tenantDb.execute<RowDataPacket[]>(
      `SELECT doctor_id, date, position, rotation_mirror FROM ShiftEntry WHERE date >= ? AND date <= ?${doctorId ? ' AND doctor_id = ?' : ''}`,
      doctorId ? [dateFrom, dateTo, doctorId] : [dateFrom, dateTo],
    ),
    tenantDb.execute<RowDataPacket[]>(
      `SELECT doctor_id, date, position FROM ${MIRROR_OVERRIDE_TABLE} WHERE date >= ? AND date <= ?${doctorId ? ' AND doctor_id = ?' : ''}`,
      doctorId ? [dateFrom, dateTo, doctorId] : [dateFrom, dateTo],
    ),
    tenantDb.execute<RowDataPacket[]>('SELECT date, position FROM ScheduleBlock WHERE date >= ? AND date <= ?', [
      dateFrom,
      dateTo,
    ]),
  ]);

  const workplaces: WorkplaceRow[] = workplaceRows[0].map((w) => ({
    name: String(w.name),
    category: String(w.category),
    active_days: w.active_days as string | null,
    allows_multiple: w.allows_multiple as number | null,
    allows_absence_overlap: w.allows_absence_overlap as number | null,
  }));
  const doctors = doctorRows[0].map((d) => ({
    id: String(d.id),
    fte: d.fte as number | null,
    contract_start_date: toIsoDate(d.contract_start_date),
    contract_end_date: toIsoDate(d.contract_end_date),
    central_employee_id: d.central_employee_id ? String(d.central_employee_id) : null,
  }));
  const shifts: ShiftRow[] = shiftRows[0].map((s) => ({
    doctor_id: s.doctor_id ? String(s.doctor_id) : null,
    date: toIsoDate(s.date) ?? '',
    position: String(s.position),
    rotation_mirror: s.rotation_mirror as number | null,
  }));
  const overrides = new Set(
    overrideRows[0].map((o) => mirrorKey(String(o.doctor_id), toIsoDate(o.date) ?? '', String(o.position))),
  );
  const scheduleBlocks = new Set(blockRows[0].map((b) => cellDateKey(toIsoDate(b.date) ?? '', String(b.position))));

  // Staffing-plan entries for the years in scope.
  const years = [...new Set(rotations.flatMap((r) => [Number(r.start_date.slice(0, 4)), Number(r.end_date.slice(0, 4))]))];
  const staffingPlanEntries: AvailabilityPlanEntry[] = [];
  if (years.length > 0 && doctorIds.length > 0) {
    const [planRows] = await tenantDb.execute<RowDataPacket[]>(
      `SELECT doctor_id, year, month, value, status_start_day, status_end_day FROM StaffingPlanEntry WHERE year IN (${years.map(() => '?').join(',')}) AND doctor_id IN (${doctorIds.map(() => '?').join(',')})`,
      [...years, ...doctorIds],
    );
    for (const p of planRows) {
      staffingPlanEntries.push({
        doctor_id: String(p.doctor_id),
        year: Number(p.year),
        month: Number(p.month),
        value: p.value as string | null,
        status_start_day: p.status_start_day as number | null,
        status_end_day: p.status_end_day as number | null,
      });
    }
  }

  // Central absences for linked doctors (master DB).
  const centralAbsences: CentralAbsenceRow[] = [];
  if (masterDb) {
    const linkedEmployeeIds = doctors.map((d) => d.central_employee_id).filter((id): id is string => Boolean(id));
    if (linkedEmployeeIds.length > 0) {
      const [absenceRows] = await masterDb.execute<RowDataPacket[]>(
        `SELECT employee_id, date, position FROM CentralAbsenceEntry WHERE date >= ? AND date <= ? AND employee_id IN (${linkedEmployeeIds.map(() => '?').join(',')})`,
        [dateFrom, dateTo, ...linkedEmployeeIds],
      );
      for (const a of absenceRows) {
        centralAbsences.push({
          employee_id: String(a.employee_id),
          date: toIsoDate(a.date) ?? '',
          position: String(a.position),
        });
      }
    }
  }

  return {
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
  };
}

// ─── Reconcile ──────────────────────────────────────────────────────────────

async function reconcileMirrorRows(
  tenantDb: Pool,
  desired: MirrorRow[],
  dateFrom: string,
  dateTo: string,
  doctorId: string | undefined,
  createdBy: string,
): Promise<{ created: number; deleted: number }> {
  const desiredKeys = new Set(desired.map((d) => mirrorKey(d.doctor_id, d.date, d.position)));
  const connection = await tenantDb.getConnection();
  let created = 0;
  let deleted = 0;
  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.execute<RowDataPacket[]>(
      `SELECT id, doctor_id, date, position FROM ShiftEntry WHERE rotation_mirror = 1 AND date >= ? AND date <= ?${doctorId ? ' AND doctor_id = ?' : ''} FOR UPDATE`,
      doctorId ? [dateFrom, dateTo, doctorId] : [dateFrom, dateTo],
    );

    const toDelete: string[] = [];
    const existingKeys = new Set<string>();
    for (const row of existingRows) {
      const key = mirrorKey(String(row.doctor_id), toIsoDate(row.date) ?? '', String(row.position));
      existingKeys.add(key);
      if (!desiredKeys.has(key)) toDelete.push(String(row.id));
    }

    const createdAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
    for (const d of desired) {
      const key = mirrorKey(d.doctor_id, d.date, d.position);
      if (existingKeys.has(key)) continue;
      await connection.execute(
        `INSERT INTO ShiftEntry (id, date, doctor_id, position, \`order\`, rotation_mirror, created_date, updated_date, created_by)
         VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?)`,
        [crypto.randomUUID(), d.date, d.doctor_id, d.position, createdAt, createdAt, createdBy],
      );
      created += 1;
    }

    for (const id of toDelete) {
      await connection.execute('DELETE FROM ShiftEntry WHERE id = ?', [id]);
      deleted += 1;
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return { created, deleted };
}

/** Delete every materialized mirror row (used when the mode is switched off). */
async function deleteAllMirrorRows(tenantDb: Pool): Promise<number> {
  const [result] = await tenantDb.execute('DELETE FROM ShiftEntry WHERE rotation_mirror = 1');
  return (result as { affectedRows?: number }).affectedRows ?? 0;
}

function broadcastMirrorChange(
  realtimeScope: string | undefined,
  changed: number,
  actor: { id?: string; email?: string } | undefined,
): void {
  if (!realtimeScope || changed <= 0) return;
  broadcastPlanUpdate({
    scope: realtimeScope,
    entity: 'ShiftEntry',
    action: 'bulkUpdate',
    recordCount: changed,
    actor: actor ?? null,
  });
}

// ─── Public API ─────────────────────────────────────────────────────────────

/**
 * Reconcile the materialized mirror rows for a window. Idempotent and safe to
 * call repeatedly; the whole reconcile runs in one transaction.
 */
export async function syncTrainingRotationMirror(opts: SyncOptions): Promise<SyncResult> {
  const { tenantDb, masterDb, actor, dateFrom, dateTo, doctorId, realtimeScope, isPublicHoliday } = opts;

  if (!(await isMirrorEnabled(tenantDb))) {
    const deleted = await deleteAllMirrorRows(tenantDb);
    broadcastMirrorChange(realtimeScope, deleted, actor);
    return { disabled: true, created: 0, deleted };
  }

  const context = await loadMirrorContext(tenantDb, masterDb, dateFrom, dateTo, doctorId);
  const desired = planRotationMirrorRows({
    ...context,
    dateFrom,
    dateTo,
    doctorId,
    isPublicHoliday,
  });
  const createdBy = actor?.email || MIRROR_CREATED_BY;
  const { created, deleted } = await reconcileMirrorRows(tenantDb, desired, dateFrom, dateTo, doctorId, createdBy);

  broadcastMirrorChange(realtimeScope, created + deleted, actor);
  return { disabled: false, created, deleted };
}

/**
 * Trigger a mirror sync after ShiftEntry writes (manual placement, absence
 * placement, un-Frei, edits, bulk edits). Reconciles the whole window (all
 * doctors) because a manual row in a cell displaces another doctor's mirror.
 * Never throws — drift is corrected by the safety-net endpoint.
 */
export async function syncMirrorAfterShiftWrites(opts: {
  tenantDb: Pool;
  masterDb?: Pool;
  rows: Array<Record<string, unknown>>;
  actor?: { id?: string; email?: string };
  realtimeScope?: string;
}): Promise<void> {
  const { tenantDb, masterDb, rows, actor, realtimeScope } = opts;
  try {
    if (!(await isMirrorEnabled(tenantDb))) return;
    const dates = collectRowDates(rows);
    if (dates.length === 0) return;
    await syncTrainingRotationMirror({
      tenantDb,
      masterDb,
      actor,
      dateFrom: dates[0],
      dateTo: dates[dates.length - 1],
      realtimeScope,
    });
  } catch (error) {
    logMirrorError('sync after shift write', error);
  }
}

/**
 * Trigger a mirror sync when the `training_rotation_mirror` setting is written.
 * Enabling materializes the current rotations; disabling removes every mirror
 * row. Other settings are ignored.
 */
export async function syncMirrorAfterSettingWrite(opts: {
  tenantDb: Pool;
  masterDb?: Pool;
  settingKey?: string;
  actor?: { id?: string; email?: string };
  realtimeScope?: string;
}): Promise<void> {
  const { tenantDb, masterDb, settingKey, actor, realtimeScope } = opts;
  if (settingKey !== ROTATION_MIRROR_SETTING_KEY) return;
  try {
    const { dateFrom, dateTo } = defaultMirrorWindow();
    await syncTrainingRotationMirror({ tenantDb, masterDb, actor, dateFrom, dateTo, realtimeScope });
  } catch (error) {
    logMirrorError('sync after setting write', error);
  }
}

async function loadRotationBounds(
  tenantDb: Pool,
  doctorId: string | undefined,
): Promise<{ dateFrom: string; dateTo: string } | null> {
  const sql = doctorId
    ? 'SELECT MIN(start_date) AS min_start, MAX(end_date) AS max_end FROM TrainingRotation WHERE doctor_id = ?'
    : 'SELECT MIN(start_date) AS min_start, MAX(end_date) AS max_end FROM TrainingRotation';
  const [rows] = await tenantDb.execute<RowDataPacket[]>(sql, doctorId ? [doctorId] : []);
  const row = rows[0];
  const min = row ? toIsoDate(row.min_start) : null;
  const max = row ? toIsoDate(row.max_end) : null;
  if (!min || !max) return null;
  return { dateFrom: min, dateTo: max };
}

/**
 * Trigger a mirror sync when the rotation plan changes. A rotation change is
 * the new source of truth, so manual removals (overrides) for the affected
 * doctor/window are cleared and the mirror is re-derived for the whole window.
 */
export async function syncMirrorAfterRotationWrite(opts: {
  tenantDb: Pool;
  masterDb?: Pool;
  doctorId?: string;
  dateFrom?: string;
  dateTo?: string;
  clearOverrides?: boolean;
  actor?: { id?: string; email?: string };
  realtimeScope?: string;
}): Promise<void> {
  const { tenantDb, masterDb, doctorId, actor, realtimeScope } = opts;
  try {
    let dateFrom = opts.dateFrom;
    let dateTo = opts.dateTo;
    if (!dateFrom || !dateTo) {
      const bounds = await loadRotationBounds(tenantDb, doctorId);
      const window = bounds ?? defaultMirrorWindow();
      dateFrom = window.dateFrom;
      dateTo = window.dateTo;
    }
    if (doctorId && opts.clearOverrides !== false) {
      await tenantDb.execute(
        'DELETE FROM TrainingRotationMirrorOverride WHERE doctor_id = ? AND date >= ? AND date <= ?',
        [doctorId, dateFrom, dateTo],
      );
    }
    await syncTrainingRotationMirror({ tenantDb, masterDb, actor, dateFrom, dateTo, realtimeScope });
  } catch (error) {
    logMirrorError('sync after rotation write', error);
  }
}

/**
 * Record a mirror override for a (doctor, date, position) tuple so the sync
 * does not re-create a row the planner explicitly removed from the workplace.
 * Idempotent (INSERT IGNORE on the unique tuple). Called from the registry when
 * a client delete removes a materialized mirror row.
 */
export async function createMirrorOverride(tenantDb: Pool, row: Record<string, unknown>): Promise<void> {
  const doctorId = row.doctor_id;
  const date = toIsoDate(row.date);
  const position = row.position;
  if (typeof doctorId !== 'string' || !doctorId) return;
  if (!date) return;
  if (typeof position !== 'string' || !position) return;
  await tenantDb.execute(
    `INSERT IGNORE INTO ${MIRROR_OVERRIDE_TABLE} (id, doctor_id, date, position) VALUES (?, ?, ?, ?)`,
    [crypto.randomUUID(), doctorId, date, position],
  );
}
