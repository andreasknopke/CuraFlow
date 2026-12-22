/**
 * Helpers for workplace_link_group (cross-tenant read-only staffing mirror).
 *
 * Use case: a "CT" workplace in the Radiology tenant and "CT1"/"CT2"
 * workplaces in the MTR tenant describe the same physical room, staffed by
 * different professions in separate tenants. A workplace_link_group bundles
 * these named workplaces (each identified by tenant_id + workplace_name) so
 * that the day view of one tenant can show a read-only staffing summary of
 * the linked workplace(s) in the other tenant(s).
 *
 * This is intentionally NOT built on tenant_group / shared_workplace: there
 * is no shared shift storage and no cross-tenant writing. Each tenant keeps
 * planning its own workplace exactly as before; this feature only reads
 * `ShiftEntry` rows from the linked tenant's DB on demand.
 *
 * All link definitions live in the master DB. Management is master-admin
 * only (no per-user JSON permission columns, unlike tenant_group/rotation_group).
 */

import { createPool } from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { parseDbToken } from './crypto.js';
import { filterShiftEntriesByReleaseVisibility } from './planReleaseService.js';

interface LinkGroup extends RowDataPacket {
  id: string;
  name: string;
  description: string | null;
  is_active: number | boolean;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

interface LinkMember extends RowDataPacket {
  id: string;
  link_group_id: string;
  tenant_id: string;
  workplace_name: string;
  created_at: Date | string | null;
  tenant_name: string;
  own_workplace_name?: string;
}

interface LinkedWorkplace {
  tenant_id: string;
  tenant_name: string;
  workplace_name: string;
  link_group_id: string;
}

interface LinkedWorkplaceRow extends RowDataPacket, LinkedWorkplace {}

interface LinkGroupWithMembers extends LinkGroup {
  is_active: boolean;
  members: LinkMember[];
}

/**
 * Load every active link group, each with its member workplaces
 * (tenant_id + workplace_name), joined with the tenant name for display.
 */
export async function listWorkplaceLinkGroups(masterDb: Pool): Promise<LinkGroupWithMembers[]> {
  const [groups] = await masterDb.execute<LinkGroup[]>(
    `SELECT id, name, description, is_active, created_at, updated_at
       FROM workplace_link_group
      ORDER BY name ASC`
  );
  if (groups.length === 0) return [];

  const [members] = await masterDb.execute<LinkMember[]>(
    `SELECT m.id, m.link_group_id, m.tenant_id, m.workplace_name, m.created_at,
            t.name AS tenant_name
       FROM workplace_link_member m
       JOIN db_tokens t ON t.id = m.tenant_id
      ORDER BY t.name ASC, m.workplace_name ASC`
  );

  const membersByGroup = new Map<string, LinkMember[]>();
  for (const member of members) {
    const list = membersByGroup.get(member.link_group_id) || [];
    list.push(member);
    membersByGroup.set(member.link_group_id, list);
  }

  return groups.map((group) => ({
    ...group,
    is_active: Boolean(group.is_active),
    members: membersByGroup.get(group.id) || [],
  }));
}

/**
 * Load the members of every ACTIVE link group that includes the given
 * tenant + workplace name (case-sensitive exact match, matching Workplace.name).
 * Returns the "partner" members only (i.e. excludes the queried tenant's own
 * row), grouped is irrelevant to the caller — a workplace could in theory
 * belong to more than one group, so we return a flat list of partner members
 * plus which group they came from.
 */
export async function loadLinkedWorkplacesFor(masterDb: Pool, tenantId: string | null | undefined, workplaceName: string | null | undefined): Promise<LinkedWorkplace[]> {
  if (!tenantId || !workplaceName) return [];

  const [rows] = await masterDb.execute<LinkedWorkplaceRow[]>(
    `SELECT m2.tenant_id, m2.workplace_name, m2.link_group_id, t.name AS tenant_name
       FROM workplace_link_member m1
       JOIN workplace_link_group g ON g.id = m1.link_group_id AND g.is_active = 1
       JOIN workplace_link_member m2 ON m2.link_group_id = m1.link_group_id
       JOIN db_tokens t ON t.id = m2.tenant_id
      WHERE m1.tenant_id = ? AND m1.workplace_name = ?
        AND NOT (m2.tenant_id = m1.tenant_id AND m2.workplace_name = m1.workplace_name)`,
    [String(tenantId), String(workplaceName)]
  );
  return rows;
}

/**
 * Load ALL partner members for EVERY workplace of the given tenant in one
 * query — used by the schedule day view to avoid N+1 lookups per row.
 * Returns a Map keyed by the tenant's own workplace_name -> array of partner
 * members ({ tenant_id, tenant_name, workplace_name, link_group_id }).
 */
export async function loadLinkedWorkplacesForTenant(masterDb: Pool, tenantId: string | null | undefined): Promise<Map<string, LinkedWorkplace[]>> {
  if (!tenantId) return new Map();

  const [rows] = await masterDb.execute<LinkMember[]>(
    `SELECT m1.workplace_name AS own_workplace_name,
            m2.tenant_id, m2.workplace_name, m2.link_group_id, t.name AS tenant_name
       FROM workplace_link_member m1
       JOIN workplace_link_group g ON g.id = m1.link_group_id AND g.is_active = 1
       JOIN workplace_link_member m2 ON m2.link_group_id = m1.link_group_id
       JOIN db_tokens t ON t.id = m2.tenant_id
      WHERE m1.tenant_id = ?
        AND NOT (m2.tenant_id = m1.tenant_id AND m2.workplace_name = m1.workplace_name)`,
    [String(tenantId)]
  );

  const map = new Map<string, LinkedWorkplace[]>();
  for (const row of rows) {
    const list = map.get(row.own_workplace_name || '') || [];
    list.push({
      tenant_id: row.tenant_id,
      tenant_name: row.tenant_name,
      workplace_name: row.workplace_name,
      link_group_id: row.link_group_id,
    });
    map.set(row.own_workplace_name || '', list);
  }
  return map;
}

// ============================================================
//  PARTNER SHIFT FETCHING (cross-tenant, read-only)
// ============================================================

export interface TokenRow extends RowDataPacket {
  id: string;
  name?: string;
  token: string;
}

interface PartnerShiftRow {
  id: string;
  doctor_id?: string | null;
  date: string;
  position: string;
  start_time: string | null;
  end_time: string | null;
  doctor_name: string | null;
  doctor_role: string | null;
  timeslot_id?: string | null;
}

interface PartnerShiftResult {
  date: string | null;
  position: string;
  start_time: string | null;
  end_time: string | null;
  doctor_name: string;
  doctor_role: string | null;
}

interface TimeslotRow extends RowDataPacket {
  id: string;
  start_time?: string;
  end_time?: string;
}

export interface LinkedWorkplaceShift {
  date: string | null;
  doctor_name: string;
  /** Role of the assigned person in the PARTNER tenant (e.g. "Azubi"). */
  doctor_role: string | null;
  start_time: string | null;
  end_time: string | null;
}

export interface LinkedWorkplacePartnerShifts {
  tenant_id: string;
  tenant_name: string;
  workplace_name: string;
  shifts: LinkedWorkplaceShift[];
}

function createHttpError(status: number, message: string): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

/**
 * Load a tenant's db_tokens row (id, name, token) from the master DB.
 */
export async function loadTenantTokenById(masterDb: Pool, tenantId: string): Promise<TokenRow | null> {
  const [rows] = await masterDb.execute('SELECT * FROM db_tokens WHERE id = ? LIMIT 1', [String(tenantId)]) as [TokenRow[], unknown];
  return rows[0] || null;
}

/**
 * Open a short-lived pool for a tenant (from its db_tokens token), run the
 * callback, and always close the pool again.
 */
export async function withTenantDb<T>(token: TokenRow, callback: (pool: Pool, token: TokenRow) => Promise<T>): Promise<T> {
  let pool: Pool | null = null;
  try {
    const config = parseDbToken(token.token);
    if (!config || !config.host || !config.database) {
      throw createHttpError(422, `Ungültige Mandanten-Konfiguration für ${token.name || token.id}`);
    }
    pool = createPool({
      host: config.host as string,
      port: parseInt(String(config.port || '3306'), 10),
      user: config.user as string,
      password: config.password as string,
      database: config.database as string,
      ssl: (config.ssl as Record<string, unknown>) || undefined,
      waitForConnections: true,
      connectionLimit: 2,
      queueLimit: 0,
      dateStrings: true,
      timezone: '+00:00',
      connectTimeout: 10000,
    });
    return await callback(pool, token);
  } finally {
    if (pool) {
      await pool.end().catch(() => {});
    }
  }
}

/**
 * Load ShiftEntry rows for the given workplace names (by exact position
 * match) from a partner tenant, joined with the local Doctor name.
 * Resolves start_time/end_time from WorkplaceTimeslot when ShiftEntry's
 * own columns are NULL (timeslot-based schedules), using a separate
 * lookup query instead of a LEFT JOIN to avoid issues when the
 * WorkplaceTimeslot table does not exist in the partner tenant.
 * Read-only, no employee ids or other fields are exposed.
 */
export async function fetchPartnerShifts(
  token: TokenRow,
  workplaceNames: string[],
  from: string | undefined,
  to: string | undefined,
  isAdmin = false
): Promise<PartnerShiftResult[]> {
  if (workplaceNames.length === 0) return [];
  return withTenantDb(token, async (pool) => {
    const placeholders = workplaceNames.map(() => '?').join(',');
    const params: (string | number)[] = [...workplaceNames];
    const dateFilter: string[] = [];
    if (from) { dateFilter.push('s.date >= ?'); params.push(from); }
    if (to) { dateFilter.push('s.date <= ?'); params.push(to); }
    const dateWhere = dateFilter.length > 0 ? `AND ${dateFilter.join(' AND ')}` : '';

    const [rows] = await pool.execute(
      `SELECT s.id, s.doctor_id, s.date, s.position, s.start_time, s.end_time, s.timeslot_id, d.name AS doctor_name, d.role AS doctor_role
         FROM ShiftEntry s
         LEFT JOIN Doctor d ON d.id = s.doctor_id
        WHERE s.position IN (${placeholders})
          ${dateWhere}
        ORDER BY s.date ASC`,
      params as (string | number)[]
    ) as [(PartnerShiftRow & RowDataPacket)[], unknown];
    const visibleRows = await filterShiftEntriesByReleaseVisibility(pool, rows, isAdmin);

    // Collect distinct timeslot_ids that need time resolution
    const timeslotIds = visibleRows
      .filter((r) => !r.start_time && r.timeslot_id)
      .map((r) => String(r.timeslot_id))
      .filter(Boolean);
    const uniqueTsIds = [...new Set(timeslotIds)];

    // Look up timeslot times in a separate query (safe — no JOIN = no crash on missing table)
    const timeslotMap = new Map<string, TimeslotRow>();
    if (uniqueTsIds.length > 0) {
      try {
        const tsPlaceholders = uniqueTsIds.map(() => '?').join(',');
        const [tsRows] = await pool.execute(
          `SELECT id, start_time, end_time FROM WorkplaceTimeslot WHERE id IN (${tsPlaceholders})`,
          uniqueTsIds
        ) as [TimeslotRow[], unknown];
        for (const ts of tsRows) {
          timeslotMap.set(String(ts.id), ts);
        }
      } catch {
        // WorkplaceTimeslot table does not exist — no times to resolve
      }
    }

    // Fill in missing start_time/end_time from the timeslot lookup
    return visibleRows.map((r) => {
      let startTime: string | null = r.start_time;
      let endTime: string | null = r.end_time;
      if (!startTime && r.timeslot_id && timeslotMap.has(String(r.timeslot_id))) {
        const ts = timeslotMap.get(String(r.timeslot_id))!;
        if (ts.start_time) startTime = ts.start_time;
        if (ts.end_time) endTime = ts.end_time;
      }
      return {
        date: r.date,
        position: r.position,
        start_time: startTime,
        end_time: endTime,
        doctor_name: r.doctor_name || '',
        doctor_role: r.doctor_role ?? null,
      };
    });
  });
}

/** A single configured colour row for one role name. */
export interface RoleColorRow {
  name: string;
  bg_color: string | null;
  text_color: string | null;
}

interface RoleColorDbRow extends RowDataPacket {
  name: string;
  bg_color: string | null;
  text_color: string | null;
}

/**
 * Load all `role` category rows from a partner tenant's ColorSetting table.
 * Used by the day view so that person chips can be coloured exactly like they
 * appear inside the partner tenant — e.g. an "Azubi" chip shows blue when the
 * MTR tenant has configured a blue Azubi colour. Returns an empty array if the
 * table does not exist or no roles are configured.
 */
export async function loadPartnerRoleColors(token: TokenRow): Promise<RoleColorRow[]> {
  return withTenantDb(token, async (pool) => {
    try {
      const [rows] = await pool.execute(
        'SELECT name, bg_color, text_color FROM ColorSetting WHERE category = ?',
        ['role']
      ) as [RoleColorDbRow[], unknown];
      return rows.map((r) => ({
        name: String(r.name),
        bg_color: r.bg_color ? String(r.bg_color) : null,
        text_color: r.text_color ? String(r.text_color) : null,
      }));
    } catch (err) {
      // Table may not exist in older tenants — treat as "no custom colours".
      if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') return [];
      throw err;
    }
  });
}

/**
 * Load the staffing of every linked partner workplace for all workplaces of
 * the given tenant in one pass — used by the Excel export to mirror the
 * day view's inline linked-workplace panel. Partners that live in the
 * requesting tenant itself are skipped (they are already regular rows in
 * the export). One short-lived pool is opened per partner tenant. A tenant
 * whose DB cannot be reached yields empty shifts for its partners instead
 * of failing the whole export.
 */
export async function loadLinkedWorkplaceShiftsForTenant(
  masterDb: Pool,
  tenantId: string | null | undefined,
  from: string | undefined,
  to: string | undefined,
  isAdmin = false
): Promise<Map<string, LinkedWorkplacePartnerShifts[]>> {
  const linksByOwnName = await loadLinkedWorkplacesForTenant(masterDb, tenantId);
  if (linksByOwnName.size === 0) return new Map();

  // Group partner workplace names by tenant to minimize DB connections.
  const namesByTenant = new Map<string, Set<string>>();
  for (const partners of linksByOwnName.values()) {
    for (const partner of partners) {
      if (String(partner.tenant_id) === String(tenantId)) continue;
      const set = namesByTenant.get(partner.tenant_id) || new Set<string>();
      set.add(partner.workplace_name);
      namesByTenant.set(partner.tenant_id, set);
    }
  }

  const shiftsByTenant = new Map<string, Map<string, LinkedWorkplaceShift[]>>();
  for (const [partnerTenantId, namesSet] of namesByTenant.entries()) {
    const byName = new Map<string, LinkedWorkplaceShift[]>();
    try {
      const token = await loadTenantTokenById(masterDb, partnerTenantId);
      if (token) {
        const rows = await fetchPartnerShifts(token, [...namesSet], from, to, isAdmin);
        for (const row of rows) {
          const list = byName.get(row.position) || [];
          list.push({
            date: row.date ? String(row.date).slice(0, 10) : null,
            doctor_name: row.doctor_name || 'Unbekannt',
            doctor_role: row.doctor_role ?? null,
            start_time: row.start_time,
            end_time: row.end_time,
          });
          byName.set(row.position, list);
        }
      }
    } catch (err) {
      console.error(`[workplace-links] Failed to load partner shifts for tenant ${partnerTenantId}:`, (err as Error).message);
    }
    shiftsByTenant.set(partnerTenantId, byName);
  }

  const result = new Map<string, LinkedWorkplacePartnerShifts[]>();
  for (const [ownName, partners] of linksByOwnName.entries()) {
    const visible = partners
      .filter((partner) => String(partner.tenant_id) !== String(tenantId))
      .map((partner) => ({
        tenant_id: partner.tenant_id,
        tenant_name: partner.tenant_name,
        workplace_name: partner.workplace_name,
        shifts: shiftsByTenant.get(partner.tenant_id)?.get(partner.workplace_name) || [],
      }));
    if (visible.length > 0) result.set(ownName, visible);
  }
  return result;
}

/**
 * Format one partner workplace's shifts for one date as plain text lines
 * for an export cell column, e.g. `Dr. X (07:00–15:00)` or `nicht besetzt`.
 * The partner workplace name is NOT included — it is the column header,
 * mirroring the day view's split panel where each partner has its own
 * name column beside the chips.
 */
export function buildLinkedWorkplaceShiftLines(
  partner: LinkedWorkplacePartnerShifts | undefined,
  dateStr: string,
  includeTimes: boolean
): string[] {
  if (!partner) return [];
  const shifts = partner.shifts.filter((s) => s.date === dateStr);
  if (shifts.length === 0) return ['nicht besetzt'];
  return shifts.map((s) => {
    let timePart = '';
    if (includeTimes && s.start_time && s.end_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)}–${String(s.end_time).slice(0, 5)})`;
    } else if (includeTimes && s.start_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)})`;
    }
    return `${s.doctor_name}${timePart}`;
  });
}

export interface LinkedExportColumn {
  tenant_id: string;
  workplace_name: string;
  /** Column header: workplace name, tenant-qualified when names collide. */
  header: string;
}

/**
 * Derive the stable set of linked-workplace export columns from the
 * per-workplace partner map: one column per distinct (tenant, workplace)
 * partner, sorted by name. Workplace names used by more than one tenant
 * are disambiguated in the header with the tenant name.
 */
export function buildLinkedExportColumns(
  linksByOwnName: Map<string, LinkedWorkplacePartnerShifts[]>
): LinkedExportColumn[] {
  const seen = new Map<string, LinkedExportColumn & { nameCount: number }>();
  const nameCounts = new Map<string, number>();
  for (const partners of linksByOwnName.values()) {
    for (const partner of partners) {
      const key = `${partner.tenant_id}|${partner.workplace_name}`;
      if (!seen.has(key)) {
        seen.set(key, { tenant_id: partner.tenant_id, workplace_name: partner.workplace_name, header: partner.workplace_name, nameCount: 0 });
        nameCounts.set(partner.workplace_name, (nameCounts.get(partner.workplace_name) || 0) + 1);
      }
    }
  }
  const columns = [...seen.values()];
  for (const column of columns) {
    if ((nameCounts.get(column.workplace_name) || 0) > 1) {
      const tenantName = [...linksByOwnName.values()].flat().find((p) => String(p.tenant_id) === String(column.tenant_id) && p.workplace_name === column.workplace_name)?.tenant_name;
      column.header = tenantName ? `${column.workplace_name} (${tenantName})` : column.workplace_name;
    }
  }
  return columns.sort((a, b) => a.header.localeCompare(b.header));
}
