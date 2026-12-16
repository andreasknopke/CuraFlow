/**
 * Destination details for released Springerpool assignments.
 *
 * A released assignment means "a ward took this Springer into one of its own
 * Dienste". The pool planner keeps seeing the chip in the pool row (muted
 * colour) and needs to know *where* the Springer was scheduled — the ward and
 * the Dienst it picked.
 *
 * The ward lives in its own tenant database, so the Dienst position is read
 * best-effort from that tenant's `ShiftEntry`. Failures (missing token, schema
 * drift, unreachable DB) must never break `visible-rotations`; the chip simply
 * omits the position then.
 *
 * @module utils/rotationReleasedDestinations
 */
import type { Pool } from 'mysql2/promise';

import { loadTenantTokenById, withTenantDb } from './rotationQualificationSync.js';

export interface ReleasedDestinationRow {
  id?: unknown;
  date?: unknown;
  employee_id?: unknown;
  released?: boolean;
  released_tenant_id?: unknown;
  released_tenant_name?: string | null;
  released_position?: string | null;
}

export interface ReleasedDestinationDeps {
  loadTenantToken?: (
    masterDb: Pool,
    tenantId: string | null,
  ) => Promise<Record<string, unknown> | null>;
  withTenant?: (
    token: { token: string; name?: string; id?: unknown },
    callback: (pool: Pool) => Promise<unknown>,
  ) => Promise<unknown>;
}

const dateOnly = (value: unknown): string => (value ? String(value).slice(0, 10) : '');

const clean = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * Fills `released_tenant_name` (from `db_tokens`) and `released_position`
 * (Dienst position in the receiving ward tenant) on the given rows, in place.
 */
export async function enrichReleasedDestinations(
  masterDb: Pool,
  rows: ReleasedDestinationRow[],
  deps: ReleasedDestinationDeps = {},
): Promise<void> {
  const released = rows.filter((row) => row.released && clean(row.released_tenant_id));
  if (released.length === 0) return;

  const loadTenantToken = deps.loadTenantToken ?? loadTenantTokenById;
  const withTenant = deps.withTenant ?? withTenantDb;

  const rowsByTenant = new Map<string, ReleasedDestinationRow[]>();
  for (const row of released) {
    const tenantId = clean(row.released_tenant_id) as string;
    const list = rowsByTenant.get(tenantId) ?? [];
    list.push(row);
    rowsByTenant.set(tenantId, list);
  }
  const tenantIds = [...rowsByTenant.keys()];

  // Station names (small lookup, master DB).
  const tenantNameById = new Map<string, string>();
  try {
    const placeholders = tenantIds.map(() => '?').join(',');
    const [tenantRows] = await masterDb.execute(
      `SELECT id, name FROM db_tokens WHERE id IN (${placeholders})`,
      tenantIds,
    ) as [Array<{ id?: unknown; name?: unknown }>, unknown];
    for (const tenant of tenantRows) {
      const name = clean(tenant.name);
      if (tenant.id != null && name) tenantNameById.set(String(tenant.id), name);
    }
  } catch (error) {
    console.error('[rotations] released destination tenant lookup failed:', (error as Error).message);
  }

  for (const [tenantId, tenantRows] of rowsByTenant) {
    const tenantName = tenantNameById.get(tenantId) ?? null;
    for (const row of tenantRows) {
      row.released_tenant_name = tenantName;
      row.released_position = null;
    }

    try {
      const token = await loadTenantToken(masterDb, tenantId);
      const tokenString = token && typeof (token as { token?: unknown }).token === 'string'
        ? String((token as { token?: unknown }).token)
        : null;
      if (!tokenString) continue;

      const dates = [...new Set(
        tenantRows.map((row) => dateOnly(row.date)).filter(Boolean),
      )];
      const employeeIds = [...new Set(
        tenantRows.map((row) => clean(row.employee_id)).filter((id): id is string => Boolean(id)),
      )];
      if (dates.length === 0 || employeeIds.length === 0) continue;

      const datePlaceholders = dates.map(() => '?').join(',');
      const employeePlaceholders = employeeIds.map(() => '?').join(',');
      const shiftRows = await withTenant(
        { ...(token ?? {}), token: tokenString } as { token: string; name?: string; id?: unknown },
        async (pool) => {
          const [rows] = await pool.execute(
            `SELECT doctor_id, date, position
               FROM ShiftEntry
              WHERE date IN (${datePlaceholders})
                AND doctor_id IN (${employeePlaceholders})`,
            [...dates, ...employeeIds],
          ) as [Array<{ doctor_id?: unknown; date?: unknown; position?: unknown }>, unknown];
          return rows;
        },
      ) as Array<{ doctor_id?: unknown; date?: unknown; position?: unknown }> | null;

      const positionsByKey = new Map<string, string[]>();
      for (const shift of shiftRows ?? []) {
        const position = clean(shift.position);
        if (!position) continue;
        const key = `${String(shift.doctor_id ?? '')}|${dateOnly(shift.date)}`;
        const list = positionsByKey.get(key) ?? [];
        if (!list.includes(position)) list.push(position);
        positionsByKey.set(key, list);
      }

      for (const row of tenantRows) {
        const key = `${String(row.employee_id ?? '')}|${dateOnly(row.date)}`;
        const positions = positionsByKey.get(key);
        if (positions?.length) row.released_position = positions.join(' · ');
      }
    } catch (error) {
      console.error('[rotations] released destination position lookup failed:', (error as Error).message);
    }
  }
}
