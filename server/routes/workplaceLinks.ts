import type { RowDataPacket } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';
/**
 * Routes for workplace_link_group (read-only cross-tenant staffing mirror).
 *
 * Use case: a "CT" workplace in the Radiology tenant and "CT1"/"CT2"
 * workplaces in the MTR tenant are the same physical room. This feature
 * lets one tenant's day view show a read-only staffing summary (name +
 * time range) of the linked workplace(s) in the other tenant(s) — no
 * shared storage, no writing across tenants.
 *
 * Permission model:
 *  - link management (CRUD groups/members) → master admin only
 *  - reading the partner staffing feed (/visible-links) → any authenticated
 *    user of a tenant that participates in a link. There is no per-user
 *    allow-list: visibility is entirely scoped by which links a master
 *    admin has configured, and only the linked workplace's name + the
 *    assigned person's name/time range are exposed (nothing else).
 */
import express from 'express';
import crypto from 'crypto';
import { db } from '../index.js';
import { authMiddleware } from './auth.js';
import { requirePermission, loadScheduleVisibility } from '../utils/permissions.js';
import { resolveTenantIdFromToken } from '../utils/tenantGroups.js';
import {
  listWorkplaceLinkGroups,
  loadLinkedWorkplacesForTenant,
  loadTenantTokenById,
  loadPartnerRoleColors,
  withTenantDb,
  fetchPartnerShifts,
  type RoleColorRow,
  type TokenRow,
} from '../utils/workplaceLinks.js';

const router = express.Router();

router.use(authMiddleware);

type ExtendedRequest = Request & {
  user?: { sub?: string; role?: string; doctor_id?: string; [key: string]: unknown };
};

function handleError(res: Response, error: unknown): void {
  if (error && (error as { status?: number }).status) {
    res.status((error as { status: number }).status).json({ error: (error as Error).message });
    return;
  }
  console.error('[workplace-links]', error);
  res.status(500).json({ error: 'Interner Fehler' });
}

/**
 * Fetch the distinct Workplace names of a tenant — used by the admin UI to
 * offer a dropdown instead of free-text entry.
 */
async function fetchTenantWorkplaceNames(token: TokenRow): Promise<string[]> {
  return withTenantDb(token, async (pool) => {
    try {
      const [rows] = await pool.execute('SELECT name FROM Workplace WHERE is_active = 1 ORDER BY name ASC') as [RowDataPacket[], unknown];
      return rows.map((r) => String(r.name));
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') return [];
      throw err;
    }
  });
}

// ============================================================
//  READ-ONLY PARTNER STAFFING FEED (any authenticated tenant user)
// ============================================================

// GET /visible-links?from=&to=
// Returns, for every own workplace that participates in a link, the linked
// partner workplace(s) (other tenant) with their staffing in the date range.
router.get('/visible-links', async (req: Request, res: Response): Promise<void> => {
  try {
    const activeTenantId = await resolveTenantIdFromToken(db, req.headers['x-db-token'] as string | undefined);
    if (!activeTenantId) {
      res.json({ linkedWorkplaces: {}, tenantId: null, partnerRoleColors: {} });
      return;
    }

    const linksByOwnName = await loadLinkedWorkplacesForTenant(db, activeTenantId);
    if (linksByOwnName.size === 0) {
      res.json({ linkedWorkplaces: {}, tenantId: activeTenantId, partnerRoleColors: {} });
      return;
    }

    const { from, to } = req.query as Record<string, unknown>;
    const visibility = await loadScheduleVisibility(db, String((req as ExtendedRequest).user?.sub ?? ''));
    const isAdmin = visibility.isAdmin === true;

    // Group partner workplace names by tenant to minimize DB connections.
    const namesByTenant = new Map<string, Set<string>>();
    for (const partners of linksByOwnName.values()) {
      for (const partner of partners) {
        const set = namesByTenant.get(partner.tenant_id) || new Set<string>();
        set.add(partner.workplace_name);
        namesByTenant.set(partner.tenant_id, set);
      }
    }

    type PartnerShiftItem = { date: string | null; doctor_name: string; doctor_role: string | null; start_time: string | null; end_time: string | null };
    const shiftsByTenant = new Map<string, Map<string, PartnerShiftItem[]>>(); // tenantId -> Map(workplaceName -> shifts[])
    const roleColorsByTenant = new Map<string, RoleColorRow[]>(); // tenantId -> configured role colours
    for (const [tenantId, namesSet] of namesByTenant.entries()) {
      const byName = new Map<string, PartnerShiftItem[]>();
      let roleColors: RoleColorRow[] = [];
      try {
        const token = await loadTenantTokenById(db, tenantId);
        if (token) {
          const rows = await fetchPartnerShifts(token, [...namesSet], from as string | undefined, to as string | undefined, isAdmin);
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
          roleColors = await loadPartnerRoleColors(token);
        }
      } catch (err) {
        console.error(`[workplace-links] Failed to load partner shifts for tenant ${tenantId}:`, (err as Error).message);
      }
      shiftsByTenant.set(tenantId, byName);
      roleColorsByTenant.set(tenantId, roleColors);
    }

    const linkedWorkplaces: Record<string, Record<string, unknown>[]> = {};
    for (const [ownName, partners] of linksByOwnName.entries()) {
      linkedWorkplaces[ownName] = partners.map((partner) => ({
        tenant_id: partner.tenant_id,
        tenant_name: partner.tenant_name,
        workplace_name: partner.workplace_name,
        shifts: shiftsByTenant.get(partner.tenant_id)?.get(partner.workplace_name) || [],
      }));
    }

    res.json({ linkedWorkplaces, tenantId: activeTenantId, partnerRoleColors: Object.fromEntries(roleColorsByTenant) });
  } catch (err) {
    handleError(res, err);
  }
});

// ============================================================
//  ADMIN CRUD (master admin only)
// ============================================================

router.get('/', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    const groups = await listWorkplaceLinkGroups(db);
    res.json({ groups });
  } catch (err) {
    handleError(res, err);
  }
});

router.post('/', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { name, description } = body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Name ist erforderlich' });
      return;
    }
    const [result] = await db.execute(
      'INSERT INTO workplace_link_group (name, description) VALUES (?, ?)',
      [name.trim(), description ? String(description).trim() : null]
    ) as [{ insertId: number }, unknown];
    res.status(201).json({
      group: {
        id: Number(result.insertId),
        name: name.trim(),
        description: description ? String(description).trim() : null,
        is_active: true,
        members: [],
      },
    });
  } catch (err) {
    handleError(res, err);
  }
});

router.patch('/:groupId', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { name, description, is_active } = body;
    const fields: string[] = [];
    const params: (string | number)[] = [];
    if (name !== undefined) { fields.push('name = ?'); params.push(String(name).trim()); }
    if (description !== undefined) { fields.push('description = ?'); params.push(description ? String(description).trim() : ''); }
    if (is_active !== undefined) { fields.push('is_active = ?'); params.push(is_active ? 1 : 0); }
    if (fields.length === 0) { res.status(400).json({ error: 'Keine Änderungen angegeben' }); return; }
    params.push(req.params.groupId as string);
    await db.execute(`UPDATE workplace_link_group SET ${fields.join(', ')} WHERE id = ?`, params as (string | number)[]);
    res.json({ success: true });
  } catch (err) {
    handleError(res, err);
  }
});

router.delete('/:groupId', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    await db.execute('DELETE FROM workplace_link_group WHERE id = ?', [req.params.groupId]);
    res.status(204).end();
  } catch (err) {
    handleError(res, err);
  }
});

router.post('/:groupId/members', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { tenant_id, workplace_name } = body;
    if (!tenant_id || !workplace_name || !String(workplace_name).trim()) {
      res.status(400).json({ error: 'tenant_id und workplace_name sind erforderlich' });
      return;
    }
    const id = crypto.randomUUID();
    await db.execute(
      `INSERT INTO workplace_link_member (id, link_group_id, tenant_id, workplace_name)
       VALUES (?, ?, ?, ?)`,
      [id, req.params.groupId, String(tenant_id), String(workplace_name).trim()]
    );
    res.status(201).json({ id });
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      res.status(409).json({ error: 'Dieser Arbeitsplatz ist in diesem Verbund bereits verknüpft' });
      return;
    }
    handleError(res, err);
  }
});

router.delete('/:groupId/members/:memberId', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    await db.execute(
      'DELETE FROM workplace_link_member WHERE id = ? AND link_group_id = ?',
      [req.params.memberId, req.params.groupId]
    );
    res.status(204).end();
  } catch (err) {
    handleError(res, err);
  }
});

// GET /tenant-workplaces/:tenantId — convenience lookup for the admin UI
// dropdown (lists the tenant's own Workplace names).
router.get('/tenant-workplaces/:tenantId', requirePermission('can_manage_workplace_links'), async (req: Request, res: Response): Promise<void> => {
  try {
    const token = await loadTenantTokenById(db, req.params.tenantId as string);
    if (!token) { res.status(404).json({ error: 'Mandant nicht gefunden' }); return; }
    const names = await fetchTenantWorkplaceNames(token);
    res.json({ names });
  } catch (err) {
    handleError(res, err);
  }
});

export default router;
