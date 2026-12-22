/**
 * Permission-based access control for Admin role-scoping.
 *
 * Admins can be restricted to specific functional areas instead of
 * having full access.  The permissions are stored as a JSON column
 * (`app_users.permissions`) in the master DB.
 *
 * A permission key that is missing, NULL, or set to `true` grants access;
 * explicitly setting a key to `false` revokes it.
 *
 * Super-admins (defined via the `SUPER_ADMINS_EMAILS` env var,
 * semicolon-separated) always have full access regardless of the stored
 * permissions object.
 */

// ─── Constants ───────────────────────────────────────────────────────────────

import { db } from '../index.js';
import { parseAllowedTenants } from './tenantAccess.js';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

export const PERMISSION_KEYS = [
  'can_manage_users',
  'can_approve_absence',
  'can_manage_master_data',
  'can_link_employees',
  'can_manage_groups',
  'can_manage_workplace_links',
  'can_manage_shift_vacation',
  'can_manage_system',
  // @deprecated CoWork is retired. The key stays listed so stored
  // `app_users.permissions` objects keep validating; no route reads it anymore.
  'can_manage_cowork',
  'can_approve_wishes',
  'can_send_schedule_emails',
  'can_assign_pool_shifts',
  'can_edit_schedule',
  'can_release_plans',
] as const;

export const OPT_IN_PERMISSION_KEYS = ['can_release_plans'] as const;
export type OptInPermissionKey = typeof OPT_IN_PERMISSION_KEYS[number];

export function isOptInPermissionKey(key: string): key is OptInPermissionKey {
  return (OPT_IN_PERMISSION_KEYS as readonly string[]).includes(key);
}

export type PermissionKey = typeof PERMISSION_KEYS[number];

/**
 * Visibility rights for non-admin accounts.
 *
 * `USER_PERMISSION_DEFAULTS` is the effective value of a key when the stored
 * `app_users.permissions` object carries no explicit boolean for it.
 * `can_view_other_schedules` ships **default-on**: every account keeps the plan
 * visibility it had before the right existed, and only an explicit `false`
 * revokes it. A future right that should be opt-in gets `false` here — the
 * record forces every key to declare its default.
 */
export const USER_PERMISSION_KEYS = [
  'can_view_other_schedules',
] as const;

export type UserPermissionKey = typeof USER_PERMISSION_KEYS[number];

const USER_PERMISSION_DEFAULTS: Record<UserPermissionKey, boolean> = {
  can_view_other_schedules: true,
};

function parsePermissionObject(stored: unknown): Record<string, unknown> | null {
  let parsed: unknown = stored;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  return isPermissionObject(parsed) ? parsed : null;
}

/**
 * Check a non-admin user right: an explicit boolean in the stored permissions
 * wins, anything else (missing key, `null`, malformed object, non-boolean
 * value) falls back to the key's declared default.
 */
export function hasUserPermission(
  user: { permissions?: unknown } | null | undefined,
  key: UserPermissionKey,
): boolean {
  if (!user) return false;
  const stored = parsePermissionObject(user.permissions)?.[key];
  return typeof stored === 'boolean' ? stored : USER_PERMISSION_DEFAULTS[key];
}

/**
 * Whether an account may see other employees' Dienstplan entries.
 * Admins always may; non-admins unless the right is explicitly revoked.
 */
export function canViewOtherSchedules(
  user: { role?: unknown; permissions?: unknown } | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return hasUserPermission(user, 'can_view_other_schedules');
}

export interface ScheduleVisibility {
  /** True for admins and for non-admins whose right is not explicitly revoked. */
  allowed: boolean;
  /** True only when the master DB role is admin; absent otherwise. */
  isAdmin?: boolean;
  /** `app_users.doctor_id` of the account, when set. */
  doctorId: string | null;
}

/**
 * Load the authoritative visibility decision + staff link from the master DB.
 *
 * Uses the DB row (not the JWT) so a demoted admin or a revoked right takes
 * effect immediately. Fails closed (`allowed: false`) on missing/inactive
 * accounts and DB errors.
 */
export async function loadScheduleVisibility(
  masterDb: Pool,
  userId: string,
): Promise<ScheduleVisibility> {
  try {
    const [rows] = await masterDb.execute(
      'SELECT role, is_active, permissions, doctor_id FROM app_users WHERE id = ? LIMIT 1',
      [String(userId)],
    ) as [Array<{ role?: unknown; is_active?: unknown; permissions?: unknown; doctor_id?: unknown }>, unknown];
    const row = rows?.[0];
    if (!row || !row.is_active) return { allowed: false, doctorId: null };
    return {
      allowed: canViewOtherSchedules({ role: row.role, permissions: row.permissions }),
      ...(row.role === 'admin' ? { isAdmin: true } : {}),
      doctorId: row.doctor_id ? String(row.doctor_id) : null,
    };
  } catch (err) {
    console.error('[permissions] loadScheduleVisibility DB error:', err instanceof Error ? err.message : String(err));
    return { allowed: false, doctorId: null };
  }
}

interface PermissionsMap {
  [key: string]: boolean | null | undefined;
}

/** Object with every permission key set to `true`. */
export const ALL_PERMISSIONS_TRUE = Object.fromEntries(
  PERMISSION_KEYS.map((key) => [key, true]),
) as Record<PermissionKey, true>;

function withOptInDefaults(permissions: Record<PermissionKey, boolean>): Record<PermissionKey, boolean> {
  const result = { ...permissions };
  for (const key of OPT_IN_PERMISSION_KEYS) result[key] = false;
  return result;
}

/** Safe inheritance baseline for ordinary admins; super-admins use ALL_PERMISSIONS_TRUE. */
export const DEFAULT_ADMIN_PERMISSIONS: Record<PermissionKey, boolean> = withOptInDefaults({
  ...ALL_PERMISSIONS_TRUE,
});

interface PermissionUserInput {
  role?: string;
  email?: string;
  permissions?: unknown;
}

function isPermissionObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Force-revoke any permission key the granter themselves lacks (F1/F2/F3).
 *
 * Used by the register / promote-to-admin paths to guarantee a granter can
 * never grant a capability they do not hold: for every key where the granter's
 * effective permissions are `false`, the clamped result is `false` regardless
 * of the incoming value. For keys the granter has, the incoming explicit choice
 * is honored. Missing keys default to `true` (lockout-safe).
 *
 * @param incoming - Requested permissions object.
 * @param granterPerms - The granter's effective permissions (from
 *   `loadPermissions`).
 * @returns A flat record of `{ permission_key: boolean }`.
 */
export function clampPermissionsToGranter(
  incoming: PermissionsMap | null | undefined,
  granterPerms: PermissionsMap,
): Record<PermissionKey, boolean> {
  const incomingRecord = isPermissionObject(incoming) ? incoming : (incoming || {});
  const clamped: Record<PermissionKey, boolean> = withOptInDefaults({
    ...ALL_PERMISSIONS_TRUE,
    ...incomingRecord,
  } as Record<PermissionKey, boolean>);
  for (const key of PERMISSION_KEYS) {
    if (isOptInPermissionKey(key)) {
      clamped[key] = granterPerms[key] === true && incomingRecord[key] === true;
    } else if (granterPerms[key] === false) {
      clamped[key] = false;
    }
  }
  return clamped;
}

/**
 * Set of permission keys explicitly denied (`false`) in a stored permissions
 * value. Keys that are absent or `null` are NOT denied — per the lockout-safe
 * semantics above they grant access.
 */
function deniedPermissionKeys(stored: unknown): Set<PermissionKey> {
  let parsed: unknown = stored;
  if (typeof stored === 'string') {
    try {
      parsed = JSON.parse(stored);
    } catch {
      parsed = null;
    }
  }
  if (!isPermissionObject(parsed)) {
    return new Set(OPT_IN_PERMISSION_KEYS);
  }
  return new Set(PERMISSION_KEYS.filter((key) => (
    isOptInPermissionKey(key) ? parsed[key] !== true : parsed[key] === false
  )));
}

/**
 * Diff two stored `app_users.permissions` values (P2 — Berechtigungsänderungen).
 *
 * A key counts as **granted** when it was denied before and is not denied
 * afterwards, and as **revoked** in the opposite case. Absent keys are treated
 * as granted, so `null → { can_manage_users: false }` reports a revocation
 * while `null → {}` reports no change.
 *
 * @param before - Stored permissions before the change (object or JSON string).
 * @param after - Stored permissions after the change (object or JSON string).
 */
export function diffPermissionChanges(
  before: unknown,
  after: unknown,
): { granted: PermissionKey[]; revoked: PermissionKey[] } {
  const beforeDenied = deniedPermissionKeys(before);
  const afterDenied = deniedPermissionKeys(after);
  return {
    granted: PERMISSION_KEYS.filter((key) => beforeDenied.has(key) && !afterDenied.has(key)),
    revoked: PERMISSION_KEYS.filter((key) => !beforeDenied.has(key) && afterDenied.has(key)),
  };
}

// ─── Super-Admin helpers ─────────────────────────────────────────────────────

/**
 * Return the list of super-admin email addresses (lowercased, trimmed)
 * from the `SUPER_ADMINS_EMAILS` environment variable.
 *
 * The env var uses **semicolons** as the delimiter (e.g.
 * `admin@example.com;super@hospital.org`).
 */
function getSuperAdminEmails(): string[] {
  const raw = process.env.SUPER_ADMINS_EMAILS || '';
  return raw
    .split(';')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns `true` if the given email belongs to a configured super-admin.
 *
 * Super-admins bypass all permission checks — they always have full access
 * and cannot be restricted via the UI.
 */
export function isSuperAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = String(email).trim().toLowerCase();
  return getSuperAdminEmails().includes(normalized);
}

// ─── Permission resolution ───────────────────────────────────────────────────

/**
 * Load the effective permissions for a user.
 *
 * Rules:
 * 1. Non-admin roles → empty object (no admin permissions).
 * 2. Super-admins → all permissions true (bypass).
 * 3. Admin with NULL/empty/malformed permissions → all true (lockout-safe).
 * 4. Admin with valid permissions object → merge over defaults (missing keys = true).
 *
 * @param user - The user row/object (must have `role` and `permissions`).
 * @returns A flat record of `{ permission_key: boolean }`.
 */
export function loadPermissions(
  user: PermissionUserInput | null | undefined,
): Record<string, boolean> {
  if (!user || user.role !== 'admin') {
    return {};
  }

  if (isSuperAdmin(user.email)) {
    return { ...ALL_PERMISSIONS_TRUE };
  }

  // Parse the stored permissions JSON
  let stored: unknown = null;
  if (user.permissions) {
    try {
      stored = typeof user.permissions === 'string'
        ? JSON.parse(user.permissions)
        : user.permissions;
    } catch {
      stored = null;
    }
  }

  // Lockout-safe: missing / empty → full access
  if (!isPermissionObject(stored)) {
    return withOptInDefaults({ ...ALL_PERMISSIONS_TRUE });
  }

  // Merge: every key defaults to `true` unless explicitly set to `false`
  const result: Record<PermissionKey, boolean> = withOptInDefaults({ ...ALL_PERMISSIONS_TRUE });
  for (const key of PERMISSION_KEYS) {
    if (isOptInPermissionKey(key)) {
      result[key] = stored[key] === true;
    } else if (stored[key] === false) {
      result[key] = false;
    }
  }
  return result;
}

/**
 * Check whether a user has a specific permission.
 *
 * @param user - User object (from `req.user` or similar).
 * @param key - One of `PERMISSION_KEYS`.
 * @returns `true` if the permission is granted.
 */
export function hasPermission(
  user: PermissionUserInput | null | undefined,
  key: PermissionKey,
): boolean {
  if (!user || user.role !== 'admin') return false;
  if (isSuperAdmin(user.email)) return true;
  const perms = loadPermissions(user);
  return perms[key] === true;
}

// ─── Express middleware ──────────────────────────────────────────────────────

interface AuthenticatedRequest extends Request {
  user: {
    sub?: string;
    email?: string;
    role?: string;
    permissions?: unknown;
  };
}

/**
 * Express middleware factory that checks for a specific admin permission.
 *
 * Usage:
 * ```js
 * import { requirePermission } from '../utils/permissions.js';
 *
 * router.post('/some-admin-endpoint',
 *   authMiddleware,
 *   requirePermission('can_manage_users'),
 *   handler);
 * ```
 *
 * The middleware expects `authMiddleware` to have populated `req.user`
 * (JWT payload with at least `sub` = user ID). It loads the current
 * permissions from the master database on every request, so that
 * permission changes take effect immediately without re-login.
 *
 * @param permissionKey - One of `PERMISSION_KEYS`.
 * @returns Express middleware.
 */
export function requirePermission(permissionKey: PermissionKey): RequestHandler {
  if (!PERMISSION_KEYS.includes(permissionKey)) {
    throw new Error(
      `Unknown permission key "${permissionKey}". `
      + `Valid keys: ${PERMISSION_KEYS.join(', ')}`,
    );
  }

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user?.sub) {
      res.status(401).json({ error: 'Nicht autorisiert' });
      return;
    }

    // The single authoritative decision: role, is_active and permissions are
    // read from the master DB row (not the JWT), so a deactivated or demoted
    // admin is denied immediately. This replaces an older inline lookup that
    // filtered `is_active = 1` in SQL and, on a missing row, fell back to
    // ALL_PERMISSIONS_TRUE — a fail-open lockout bug (Finding S7). The
    // middleware is now a thin adapter over checkAdminPermission: it only maps
    // the decision reason to an HTTP status.
    const result = await checkAdminPermission(db, authReq.user.sub, permissionKey);

    if (result.allowed) {
      console.debug('[permissions] GRANTED:', authReq.user.sub, 'key:', permissionKey, 'via:', result.reason);
      next();
      return;
    }

    if (result.reason === 'error') {
      res.status(500).json({ error: 'Fehler bei der Berechtigungsprüfung' });
      return;
    }

    console.debug('[permissions] DENIED:', authReq.user.sub, 'key:', permissionKey, 'reason:', result.reason);
    res.status(403).json({
      error: 'Ihnen fehlt die Berechtigung für diese Aktion',
      missingPermission: permissionKey,
    });
  };
}

/**
 * Middleware that restricts a route to **super-admins only** (the addresses in
 * the `SUPER_ADMINS_EMAILS` env var), regardless of any granular permission.
 *
 * Used for the highest-risk surfaces — the Tisoware DB explorer and the master
 * DB dump — where `can_manage_system` alone is too broad: those endpoints can
 * read arbitrary external HR data or dump the whole master database, so they
 * must be limited to the small set of named super-admins.
 *
 * Authoritative and fail-closed like `requirePermission`: the email is read
 * from the master DB row (not the JWT), so a demoted/deleted account cannot
 * pass on a stale token, and a DB error denies rather than grants.
 */
export function requireSuperAdmin(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user?.sub) {
      res.status(401).json({ error: 'Nicht autorisiert' });
      return;
    }

    let row: AppUserRow | undefined;
    try {
      row = await loadActorRow(authReq.user.sub);
    } catch (err) {
      console.error('[permissions] requireSuperAdmin DB error:', err instanceof Error ? err.message : String(err));
      res.status(500).json({ error: 'Fehler bei der Berechtigungsprüfung' });
      return;
    }

    if (!row || !row.is_active || !isSuperAdmin(row.email)) {
      console.debug('[permissions] DENIED (super-admin only):', authReq.user.sub);
      res.status(403).json({ error: 'Nur Super-Administratoren haben Zugriff auf diese Funktion' });
      return;
    }

    next();
  };
}

/**
 * Middleware that **denies** super-admins — the exact mirror of
 * `requireSuperAdmin`.
 *
 * Needed wherever an action would cancel a requirement that applies *because*
 * the account is a super-admin. Currently that is switching two-factor
 * authentication off: super-admins must always present the second factor at
 * login, so allowing them to disable 2FA would silently undo that for the
 * accounts with the widest access (arbitrary external HR data, master DB dump).
 * Lifting the restriction means removing the address from
 * `SUPER_ADMINS_EMAILS`, not toggling a setting.
 *
 * Fail-closed like the other gates: the email comes from the master DB row (a
 * stale JWT cannot pass), a missing/deactivated account is denied, and a
 * lookup error denies rather than grants.
 */
export function denySuperAdmin(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user?.sub) {
      res.status(401).json({ error: 'Nicht autorisiert' });
      return;
    }

    let row: AppUserRow | undefined;
    try {
      row = await loadActorRow(authReq.user.sub);
    } catch (err) {
      console.error('[permissions] denySuperAdmin DB error:', err instanceof Error ? err.message : String(err));
      res.status(500).json({ error: 'Fehler bei der Berechtigungsprüfung' });
      return;
    }

    if (!row || !row.is_active) {
      console.debug('[permissions] DENIED (inactive or unknown account):', authReq.user.email);
      res.status(403).json({ error: 'Konto ist nicht aktiv' });
      return;
    }

    if (isSuperAdmin(row.email)) {
      console.debug('[permissions] DENIED (super-admins excluded):', authReq.user.email);
      res.status(403).json({
        error: 'Für Super-Administratoren ist Zwei-Faktor verpflichtend und kann nicht deaktiviert werden.',
      });
      return;
    }

    next();
  };
}

/**
 * Read the authoritative account state for a request actor.
 *
 * Deliberately reads the database row rather than trusting the JWT: a
 * deactivated or renamed account must not be able to act on a token that is
 * still within its lifetime. `is_active` is *returned*, not filtered in SQL, so
 * a deactivated user still yields a row — filtering would hand callers a
 * silent "no such user" that the lockout-safe `loadPermissions` path treats as
 * full access (Finding S7).
 *
 * Throws on a database error so each caller can fail closed in its own way.
 */
async function loadActorRow(userId: string): Promise<AppUserRow | undefined> {
  const [rows] = await db.execute<AppUserRow[]>(
    'SELECT email, role, is_active, permissions FROM app_users WHERE id = ?',
    [userId],
  );
  return rows?.[0];
}

// ─── DB-backed enforcement helper ────────────────────────────────────────────

interface AppUserRow extends RowDataPacket {
  id: string;
  email: string;
  role: string;
  is_active: number | boolean;
  permissions: unknown;
  allowed_tenants?: unknown;
}

interface AdminPermissionResult {
  allowed: boolean;
  reason: string;
}

/**
 * Resolve the authoritative admin state for a user from the master DB and
 * check a single permission.
 *
 * This is the security-critical counterpart to `requirePermission` for inline
 * write guards (dbProxy/atomic). Unlike the older inline pattern, it reads
 * `role` and `is_active` from the DB row — **not** the JWT — so a deactivated
 * or demoted admin is denied immediately rather than for up to `TOKEN_EXPIRY`
 * (see SECURITY_REVIEW_SYSTEM.md Finding S7 / ADMIN_PERMISSIONS Finding 4).
 *
 * The query deliberately omits the `is_active = 1` *filter* and checks
 * `is_active` in code: with the filter, a deactivated user returns no row,
 * which made `loadPermissions` hit its lockout-safe branch
 * (`null` → `ALL_PERMISSIONS_TRUE`) and silently grant full access. Here a
 * missing/inactive/non-admin row is an explicit denial.
 *
 * Fail-closed: a DB error rejects (`allowed: false, reason: 'error'`) — the
 * caller's surrounding try/catch already denies on false.
 *
 * @param masterDb - Master mysql2 pool.
 * @param userId - `app_users.id` (JWT `sub`).
 * @param permissionKey - One of `PERMISSION_KEYS`.
 * @returns Permission check result.
 */
export async function checkAdminPermission(
  masterDb: Pool,
  userId: string,
  permissionKey: PermissionKey,
): Promise<AdminPermissionResult> {
  let rows: AppUserRow[];
  try {
    [rows] = await masterDb.execute<AppUserRow[]>(
      'SELECT email, role, is_active, permissions FROM app_users WHERE id = ?',
      [userId],
    );
  } catch (err) {
    console.error('[permissions] checkAdminPermission DB error:', err instanceof Error ? err.message : String(err));
    return { allowed: false, reason: 'error' };
  }

  const row = rows?.[0];
  if (!row) return { allowed: false, reason: 'no_user' };
  if (!row.is_active) return { allowed: false, reason: 'inactive' };
  if (isSuperAdmin(row.email)) return { allowed: true, reason: 'super_admin' };
  if (row.role !== 'admin') return { allowed: false, reason: 'not_admin' };

  // role from the DB row, not the JWT
  const effectiveUser = { ...row, role: row.role, permissions: row.permissions };
  return { allowed: hasPermission(effectiveUser, permissionKey), reason: 'checked' };
}

/**
 * List the ids of active admin accounts that may access `tenantId` and hold
 * the given permission. Used to pick push recipients for approval
 * notifications.
 *
 * Applies the same rules as `requirePermission`: super-admins and admins with a
 * missing permission object always qualify, an explicit `false` revokes, and
 * tenant scoping uses the fail-closed `allowed_tenants` allow-list.
 */
export async function listActiveAdminUserIdsForTenant(
  masterDb: Pool,
  tenantId: string,
  permissionKey: PermissionKey,
): Promise<string[]> {
  const [rows] = await masterDb.execute<AppUserRow[]>(
    "SELECT id, email, role, permissions, allowed_tenants FROM app_users WHERE is_active = 1 AND role = 'admin'",
  );
  return rows
    .filter((row) => {
      const { fullAccess, tenantIds } = parseAllowedTenants(row.allowed_tenants);
      if (!fullAccess && !tenantIds.includes(tenantId)) return false;
      return hasPermission(
        { role: row.role, email: row.email, permissions: row.permissions },
        permissionKey,
      );
    })
    .map((row) => String(row.id));
}
