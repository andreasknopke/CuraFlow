/**
 * Tenant access — the single owner of "which tenant is this request for, and
 * may this user touch it?".
 *
 * Before this module the `allowed_tenants` JSON column of `app_users` was
 * parsed by at least six independent copies (tenant middleware, /my-tenants,
 * /activate-tenant, /users, /db-tokens, usersShareTenantAccess) that diverged
 * on edge cases: malformed JSON was fail-open in the middleware, a 500 in the
 * auth routes, and a deny in the admin filter. This module collapses them onto
 * one fail-closed rule.
 *
 * Invariants (deliberate, tested):
 *  - `null` / `''` / `[]` ⇒ FULL ACCESS. This is how super-admin accounts are
 *    modelled today; changing it would lock out existing operators, so it is
 *    kept as an explicit, tested invariant rather than a silent default.
 *  - malformed JSON or a non-array value ⇒ NO ACCESS (fail-closed). A corrupt
 *    allow-list must never widen access in a hospital deployment.
 *  - an unresolvable tenant token or a missing/inactive user ⇒ NO ACCESS.
 */

import type { Pool, RowDataPacket } from 'mysql2/promise';

/** Result of parsing an `allowed_tenants` column value. */
export interface AllowedTenants {
  /** True when the user may access every tenant (null/''/[]). */
  fullAccess: boolean;
  /** Explicitly allowed tenant ids; empty when {@link fullAccess} is true. */
  tenantIds: string[];
}

/**
 * Parse an `allowed_tenants` value (JSON string, array, or null) into a
 * normalized allow-list. Fail-closed: malformed or non-array input yields no
 * access. `null`/`''`/`[]` yield full access (super-admin modelling).
 */
export function parseAllowedTenants(raw: unknown): AllowedTenants {
  if (raw === null || raw === undefined || raw === '') {
    return { fullAccess: true, tenantIds: [] };
  }
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      // Corrupt allow-list: deny rather than trust or crash.
      return { fullAccess: false, tenantIds: [] };
    }
  }
  if (!Array.isArray(parsed)) {
    return { fullAccess: false, tenantIds: [] };
  }
  if (parsed.length === 0) {
    return { fullAccess: true, tenantIds: [] };
  }
  return { fullAccess: false, tenantIds: parsed.map((v) => String(v)) };
}

/** Outcome of validating a tenant grant at user creation. */
export type TenantGrantCheck =
  | { ok: true; tenants: string[] }
  | { ok: false; reason: 'empty' | 'out_of_scope' };

/**
 * Validate a new user's tenant grant. Creation must assign at least one tenant
 * (empty ⇒ `'empty'`), and a restricted granter may only hand out tenants
 * inside their own allow-list (otherwise `'out_of_scope'`). A full-access
 * granter may grant any tenant. Ids are coerced to strings and blanks dropped.
 */
export function checkTenantGrant(requested: unknown, granterAllowedTenants: unknown): TenantGrantCheck {
  const tenants = Array.isArray(requested)
    ? requested.map((id) => String(id)).filter(Boolean)
    : [];
  if (tenants.length === 0) {
    return { ok: false, reason: 'empty' };
  }
  const { fullAccess, tenantIds } = parseAllowedTenants(granterAllowedTenants);
  if (!fullAccess && tenants.some((id) => !tenantIds.includes(id))) {
    return { ok: false, reason: 'out_of_scope' };
  }
  return { ok: true, tenants };
}

/**
 * Whether a restricted admin may see another user in the user list.
 *
 * - A full-access admin sees everyone.
 * - A restricted admin sees only users whose allow-list intersects their own
 *   tenants. Full-access (super-admin) accounts are HIDDEN from restricted
 *   admins — someone who only manages one department has no business seeing
 *   accounts that span every tenant.
 */
export function isUserVisibleToGranter(granterAllowedTenants: unknown, targetAllowedTenants: unknown): boolean {
  const granter = parseAllowedTenants(granterAllowedTenants);
  if (granter.fullAccess) return true;
  const target = parseAllowedTenants(targetAllowedTenants);
  if (target.fullAccess) return false;
  return target.tenantIds.some((id) => granter.tenantIds.includes(id));
}

/**
 * Resolve the db_tokens.id (VARCHAR(36) UUID) for a given raw token string.
 * Returns null when the token is absent or unknown. Canonical implementation;
 * `tenantGroups` and `rotationGroups` re-export this to avoid drift.
 */
export async function resolveTenantIdFromToken(
  masterDb: Pool,
  dbToken: string | null | undefined,
): Promise<string | null> {
  if (!dbToken) return null;
  const [rows] = await masterDb.execute<RowDataPacket[]>(
    'SELECT id FROM db_tokens WHERE token = ? LIMIT 1',
    [dbToken],
  );
  return rows.length > 0 ? String(rows[0].id) : null;
}

/** Outcome of a tenant-access decision. */
export interface TenantAccess {
  /** Resolved tenant id, or null when the token does not map to a tenant. */
  tenantId: string | null;
  /** Whether the user is authorized for that tenant. */
  authorized: boolean;
  /** Whether the user has unrestricted (all-tenant) access. */
  hasFullAccess: boolean;
}

/**
 * Decide whether `userId` may access the tenant behind `dbToken`. Fail-closed:
 * an unresolvable token, a missing/inactive user, or a corrupt allow-list all
 * deny. The caller supplies the master pool; the tenant pool itself is chosen
 * separately by `getTenantDb` (which owns the pool cache and migrations).
 */
export async function resolveTenantAccess(
  masterDb: Pool,
  dbToken: string | null | undefined,
  userId: string | null | undefined,
): Promise<TenantAccess> {
  const tenantId = await resolveTenantIdFromToken(masterDb, dbToken);
  if (!tenantId) {
    return { tenantId: null, authorized: false, hasFullAccess: false };
  }
  if (!userId) {
    return { tenantId, authorized: false, hasFullAccess: false };
  }

  const [rows] = await masterDb.execute<RowDataPacket[]>(
    'SELECT allowed_tenants FROM app_users WHERE id = ? AND is_active = 1',
    [userId],
  );
  if (rows.length === 0) {
    // Unknown or inactive user: deny rather than assume full access.
    return { tenantId, authorized: false, hasFullAccess: false };
  }

  const { fullAccess, tenantIds } = parseAllowedTenants(rows[0].allowed_tenants);
  if (fullAccess) {
    return { tenantId, authorized: true, hasFullAccess: true };
  }
  return { tenantId, authorized: tenantIds.includes(tenantId), hasFullAccess: false };
}

/** Result of listing the tenants a user may see. */
export interface AccessibleTenantTokens {
  /** True when the user may see every tenant (null/''/[] allow-list). */
  fullAccess: boolean;
  /** The raw `db_tokens` rows the user may access, ordered by name. */
  tokens: RowDataPacket[];
}

/**
 * List the `db_tokens` rows a user is allowed to see, applying the same
 * fail-closed allow-list rule as {@link resolveTenantAccess}. This is the
 * single owner of the "fetch → parse → filter tokens" sequence that was
 * previously duplicated (and diverged) across the master, auth and admin
 * routes. It returns raw rows so each caller projects what it needs (the
 * master route needs the token value to open a pool; the display routes strip
 * it). A missing/inactive user or a corrupt allow-list yields no tokens
 * (fail-closed); a database error is thrown for the caller to handle.
 */
export async function listAccessibleTenantTokens(
  masterDb: Pool,
  userId: string | null | undefined,
): Promise<AccessibleTenantTokens> {
  await masterDb.execute(`
    CREATE TABLE IF NOT EXISTS db_tokens (
      id VARCHAR(36) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      token TEXT NOT NULL,
      host VARCHAR(255),
      db_name VARCHAR(100),
      description TEXT,
      is_active BOOLEAN DEFAULT FALSE,
      created_by VARCHAR(255),
      created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  const [userRows] = await masterDb.execute<RowDataPacket[]>(
    'SELECT allowed_tenants FROM app_users WHERE id = ? AND is_active = 1',
    [userId ?? ''],
  );
  if (userRows.length === 0) {
    // Unknown or inactive user: deny rather than assume full access.
    return { fullAccess: false, tokens: [] };
  }

  const { fullAccess, tenantIds } = parseAllowedTenants(userRows[0].allowed_tenants);

  const [tokenRows] = await masterDb.execute<RowDataPacket[]>(
    'SELECT * FROM db_tokens ORDER BY name ASC',
  );
  const tokens = fullAccess
    ? tokenRows
    : tokenRows.filter((token) => tenantIds.includes(String(token.id)));

  return { fullAccess, tokens };
}
