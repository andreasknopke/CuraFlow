import type { Pool, RowDataPacket } from 'mysql2/promise';
import {
  PLAN_RELEASE_STATUSES,
  resolvePlanRelease,
  type PlanReleasePeriod,
  type PlanReleaseRecord,
  type PlanReleaseStatus,
  type PlanType,
} from './planRelease.js';

const MINIMUM_RELEASE_STATUS_ID = 'minimum_status';
export const DEFAULT_MINIMUM_RELEASE_STATUS: PlanReleaseStatus = 'released';

export interface PlanReleaseInput {
  planType: PlanType;
  period: PlanReleasePeriod;
  startDate: string;
  endDate: string;
  status: PlanReleaseStatus;
}

export interface PlanReleaseActor {
  id?: string;
  email?: string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function toPlanDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return String(value ?? '').slice(0, 10);
}

export function isPlanReleaseStatus(value: unknown): value is PlanReleaseStatus {
  return typeof value === 'string'
    && (PLAN_RELEASE_STATUSES as readonly string[]).includes(value);
}

export function parseMinimumReleaseStatus(value: unknown): PlanReleaseStatus {
  if (!isPlanReleaseStatus(value)) throw new Error('Ungültiger gespeicherter Mindeststatus');
  return value;
}

export function filterVisiblePlanEntries<T extends { date?: unknown }>(
  entries: T[],
  releases: Parameters<typeof resolvePlanRelease>[0],
  planType: PlanType,
  minimumStatus: PlanReleaseStatus,
  isAdmin: boolean,
): T[] {
  if (isAdmin) return entries;
  const minimumRank = PLAN_RELEASE_STATUSES.indexOf(minimumStatus);
  return entries.filter((entry) => {
    const status = resolvePlanRelease(releases, toPlanDate(entry.date), planType).status;
    return PLAN_RELEASE_STATUSES.indexOf(status) >= minimumRank;
  });
}

export async function filterShiftEntriesByReleaseVisibility<T extends {
  id?: unknown;
  date?: unknown;
  position?: unknown;
}>(
  dbPool: Pool,
  entries: T[],
  isAdmin: boolean,
): Promise<T[]> {
  if (isAdmin || entries.length === 0) return entries;
  const dates = entries.map((entry) => toPlanDate(entry.date));
  if (dates.some((date) => !DATE_PATTERN.test(date))) return [];
  const startDate = dates.reduce((minimum, date) => date < minimum ? date : minimum, dates[0]);
  const endDate = dates.reduce((maximum, date) => date > maximum ? date : maximum, dates[0]);
  const [scheduleReleases, serviceReleases, minimumStatus, serviceEntries] = await Promise.all([
    getPlanReleases(dbPool, startDate, endDate, 'schedule'),
    getPlanReleases(dbPool, startDate, endDate, 'service_staffing'),
    getMinimumReleaseStatus(dbPool),
    filterEntriesByPlanType(dbPool, entries, 'service_staffing'),
  ]);
  const scheduleVisible = filterVisiblePlanEntries(
    entries,
    scheduleReleases as unknown as PlanReleaseRecord[],
    'schedule',
    minimumStatus,
    false,
  );
  const serviceVisible = filterVisiblePlanEntries(
    serviceEntries,
    serviceReleases as unknown as PlanReleaseRecord[],
    'service_staffing',
    minimumStatus,
    false,
  );
  const scheduleVisibleSet = new Set(scheduleVisible);
  const serviceEntriesSet = new Set(serviceEntries);
  const serviceVisibleSet = new Set(serviceVisible);
  return entries.filter((entry) => (
    scheduleVisibleSet.has(entry)
    && (!serviceEntriesSet.has(entry) || serviceVisibleSet.has(entry))
  ));
}

export async function filterEntriesByPlanType<T extends { position?: unknown }>(
  dbPool: Pool,
  entries: T[],
  planType: PlanType,
): Promise<T[]> {
  if (planType === 'schedule') return entries;
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT name FROM Workplace
     WHERE category = 'Dienste'
        OR (category = 'Demonstrationen & Konsile' AND show_in_service_plan = TRUE)`,
  );
  const servicePositions = new Set(rows.map((row) => String(row.name)));
  return entries.filter((entry) => servicePositions.has(String(entry.position)));
}

export async function getMinimumReleaseStatus(dbPool: Pool): Promise<PlanReleaseStatus> {
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    'SELECT `status` FROM PlanReleaseSetting WHERE `id` = ? LIMIT 1',
    [MINIMUM_RELEASE_STATUS_ID],
  );
  return rows.length === 0 ? DEFAULT_MINIMUM_RELEASE_STATUS : parseMinimumReleaseStatus(rows[0].status);
}

export async function setMinimumReleaseStatus(
  dbPool: Pool,
  status: PlanReleaseStatus,
  actor: PlanReleaseActor,
): Promise<void> {
  if (!isPlanReleaseStatus(status)) throw new Error('Ungültiger Mindeststatus');
  await dbPool.execute(
    `INSERT INTO PlanReleaseSetting (id, status, updated_by, updated_date)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP(3))
     ON DUPLICATE KEY UPDATE status = VALUES(status), updated_by = VALUES(updated_by),
       updated_date = CURRENT_TIMESTAMP(3)`,
    [MINIMUM_RELEASE_STATUS_ID, status, actor.id || actor.email || 'system'],
  );
}

export async function savePlanRelease(
  dbPool: Pool,
  input: PlanReleaseInput,
  actor: PlanReleaseActor,
): Promise<void> {
  if (!DATE_PATTERN.test(input.startDate) || !DATE_PATTERN.test(input.endDate)
    || input.startDate > input.endDate) {
    throw new Error('Ungültiger Zeitraum');
  }
  if (!['day', 'week', 'month'].includes(input.period)
    || !['schedule', 'service_staffing'].includes(input.planType)
    || !isPlanReleaseStatus(input.status)) {
    throw new Error('Ungültige Planfreigabe');
  }

  await dbPool.execute(
    `INSERT INTO PlanRelease
       (id, plan_type, period, start_date, end_date, status, version, released_at, created_by, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'released' THEN CURRENT_TIMESTAMP(3) ELSE NULL END, ?, ?)
     ON DUPLICATE KEY UPDATE
       version = CASE
         WHEN PlanRelease.status = 'released' AND VALUES(status) <> 'released' THEN PlanRelease.version + 1
         WHEN PlanRelease.version = 0 AND VALUES(status) = 'released' THEN 1
         ELSE PlanRelease.version
       END,
       released_at = CASE
         WHEN VALUES(status) = 'released' AND PlanRelease.status <> 'released' THEN CURRENT_TIMESTAMP(3)
         ELSE PlanRelease.released_at
       END,
       end_date = VALUES(end_date), status = VALUES(status),
       updated_by = VALUES(updated_by), updated_date = CURRENT_TIMESTAMP(3)`,
    [crypto.randomUUID(), input.planType, input.period, input.startDate, input.endDate,
      input.status, input.status === 'released' ? 1 : 0, input.status,
      actor.id || actor.email || 'system', actor.id || actor.email || 'system'],
  );
}

export async function resolvePlanReleaseActorNames<T extends object>(
  masterDb: Pool,
  changes: T[],
): Promise<Array<T & { actor_name: string | null }>> {
  const actorId = (change: T): unknown => (change as { actor_id?: unknown }).actor_id;
  const actorIds = [...new Set(changes
    .map(actorId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0))];
  if (actorIds.length === 0) {
    return changes.map((change) => ({ ...change, actor_name: null }));
  }
  const [rows] = await masterDb.execute<RowDataPacket[]>(
    `SELECT id, full_name FROM app_users WHERE id IN (${actorIds.map(() => '?').join(', ')})`,
    actorIds,
  );
  const names = new Map(rows.map((row) => [String(row.id), String(row.full_name ?? '')]));
  return changes.map((change) => {
    const id = actorId(change);
    return {
      ...change,
      actor_name: typeof id === 'string' ? names.get(id) || null : null,
    };
  });
}

export async function getPlanRelease(
  dbPool: Pool,
  date: string,
  planType: PlanType,
): Promise<ReturnType<typeof resolvePlanRelease>> {
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT id, plan_type, period, start_date, end_date, status, version, released_at FROM PlanRelease
     WHERE plan_type = ? AND start_date <= ? AND end_date >= ?`,
    [planType, date, date],
  );
  return resolvePlanRelease(rows as unknown as PlanReleaseRecord[], date, planType);
}

export async function getPlanReleases(
  dbPool: Pool,
  startDate: string,
  endDate: string,
  planType: PlanType,
): Promise<RowDataPacket[]> {
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT id, plan_type, period, start_date, end_date, status, version, released_at,
       created_by, updated_by, created_date, updated_date FROM PlanRelease
     WHERE plan_type = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date`,
    [planType, endDate, startDate],
  );
  return rows;
}

export async function listPlanReleaseChanges(
  dbPool: Pool,
  startDate: string,
  endDate: string,
  planType: PlanType,
): Promise<RowDataPacket[]> {
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT id, plan_type, shift_id, doctor_id, date, action, actor_id, position, doctor_name, created_date
     FROM PlanReleaseChange
     WHERE plan_type = ? AND date >= ? AND date <= ? ORDER BY created_date DESC`,
    [planType, startDate, endDate],
  );
  return rows;
}

async function loadDoctorNames(
  dbPool: Pool,
  entries: Array<Record<string, unknown>>,
): Promise<Map<string, string>> {
  const doctorIds = [...new Set(entries
    .map((entry) => entry.doctor_id)
    .filter((id): id is string | number => typeof id === 'string' || typeof id === 'number')
    .map(String))];
  if (doctorIds.length === 0) return new Map();
  const [rows] = await dbPool.execute<RowDataPacket[]>(
    `SELECT id, name FROM Doctor WHERE id IN (${doctorIds.map(() => '?').join(', ')})`,
    doctorIds,
  );
  return new Map(rows.map((row) => [String(row.id), String(row.name ?? '')]));
}

export async function recordPlanReleaseChange(
  dbPool: Pool,
  input: {
    planType: PlanType;
    shiftId: string;
    doctorId?: string | null;
    date: string;
    action: 'created' | 'updated' | 'deleted';
    actor: PlanReleaseActor;
    position?: string | null;
    doctorName?: string | null;
  },
): Promise<void> {
  await dbPool.execute(
    `INSERT INTO PlanReleaseChange
       (id, plan_type, shift_id, doctor_id, date, action, actor_id, position, doctor_name, created_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))`,
    [crypto.randomUUID(), input.planType, input.shiftId, input.doctorId ?? null,
      input.date, input.action, input.actor.id || input.actor.email || 'system',
      input.position ?? null, input.doctorName ?? null],
  );
}

export async function recordReleasedPlanChanges(
  dbPool: Pool,
  entries: Array<Record<string, unknown>>,
  action: 'created' | 'updated' | 'deleted',
  actor: PlanReleaseActor,
): Promise<void> {
  if (entries.length === 0) return;
  const uniqueEntries = action === 'updated'
    ? [...new Map(entries.map((entry) => [
      `${String(entry.id)}\0${toPlanDate(entry.date)}\0${String(entry.doctor_id ?? '')}\0${String(entry.position ?? '')}`,
      entry,
    ])).values()]
    : entries;
  const dates = [...new Set(uniqueEntries.map((entry) => toPlanDate(entry.date)))].sort();
  const startDate = dates[0];
  const endDate = dates[dates.length - 1];
  const [serviceEntries, scheduleReleases, serviceReleases] = await Promise.all([
    filterEntriesByPlanType(dbPool, uniqueEntries, 'service_staffing'),
    getPlanReleases(dbPool, startDate, endDate, 'schedule'),
    getPlanReleases(dbPool, startDate, endDate, 'service_staffing'),
  ]);
  const serviceEntrySet = new Set(serviceEntries);
  const releasesByPlanType = {
    schedule: scheduleReleases as unknown as PlanReleaseRecord[],
    service_staffing: serviceReleases as unknown as PlanReleaseRecord[],
  };

  for (const domain of ['schedule', 'service_staffing'] as const) {
    const changed = uniqueEntries.filter((entry) => {
      if (domain === 'service_staffing' && !serviceEntrySet.has(entry)) return false;
      const date = toPlanDate(entry.date);
      const releases = releasesByPlanType[domain];
      const hasExplicitRelease = releases.some((release) => (
        release.plan_type === domain
        && toPlanDate(release.start_date) <= date
        && toPlanDate(release.end_date) >= date
      ));
      return hasExplicitRelease
        && resolvePlanRelease(releases, date, domain).status === 'released';
    });
    if (changed.length === 0) continue;

    const doctorNames = await loadDoctorNames(dbPool, changed);
    const values = changed.map((entry) => [
      crypto.randomUUID(), domain, String(entry.id), entry.doctor_id ?? null,
      toPlanDate(entry.date), action, actor.id || actor.email || 'system',
      entry.position ?? null,
      entry.doctor_id == null ? null : doctorNames.get(String(entry.doctor_id)) ?? null,
    ]);
    await dbPool.execute(
      `INSERT INTO PlanReleaseChange
         (id, plan_type, shift_id, doctor_id, date, action, actor_id, position, doctor_name, created_date)
       VALUES ${values.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))').join(', ')}`,
      values.flat(),
    );
  }
}
