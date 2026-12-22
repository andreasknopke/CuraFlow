/**
 * Security guard for the generic DB-proxy endpoints (`/api/db`, `/api/atomic`).
 *
 * These endpoints perform generic CRUD against whatever pool the
 * `tenantDbMiddleware` resolved onto the request. When no valid `x-db-token` is
 * present, that pool is the **master** database, which holds the account and
 * authentication tables (`app_users`, `db_tokens`, ...). A generic CRUD surface
 * on the master DB lets any authenticated tenant user escalate to admin
 * (`update app_users set role='admin'`) or read other tenants' DB credentials
 * (`list db_tokens`). The browser must never reach the account/auth layer.
 *
 * CuraFlow runs strictly multi-tenant: every legitimate generic DB-proxy
 * request carries a tenant token, and the master DB holds only account/auth
 * data. We therefore (a) reject any generic DB-proxy request that is not bound
 * to a tenant pool, and (b) as defence-in-depth, hard-block the account/auth
 * tables by name regardless of the resolved pool.
 */

// Account/auth tables that must never be reachable through the generic DB
// proxy, even if a future code path accidentally resolves the master pool.
// Compared case-insensitively against the requested entity/table name.
const ACCOUNT_LEVEL_TABLES = new Set([
  'app_users',
  'db_tokens',
]);

const PLAN_RELEASE_TABLES = new Set([
  'planrelease',
  'planreleasechange',
  'planreleasesetting',
]);

/**
 * True when `tableName` names an account/auth table that the generic DB proxy
 * must never touch. Matching is case-insensitive so `App_Users` etc. are caught.
 */
export function isAccountLevelTable(tableName: unknown): boolean {
  return typeof tableName === 'string' && ACCOUNT_LEVEL_TABLES.has(tableName.toLowerCase());
}

/**
 * Decide whether a generic DB-proxy request must be denied.
 *
 * @param tableName  the requested entity/table name
 * @param isCustomDb whether the request resolved to a tenant (custom) pool,
 *                   i.e. a valid `x-db-token` was present. When false the pool
 *                   is the master DB and the request is denied.
 * @returns a denial reason string, or `null` when the request is allowed.
 */
export function dbProxyDenialReason(
  tableName: unknown,
  isCustomDb: boolean | undefined,
  _data?: unknown,
): string | null {
  if (isAccountLevelTable(tableName)) {
    return 'Zugriff auf diese Tabelle ist über den generischen Datenbank-Endpunkt nicht erlaubt.';
  }
  if (typeof tableName === 'string' && PLAN_RELEASE_TABLES.has(tableName.toLowerCase())) {
    return 'Planfreigaben werden über den eigenen API-Endpunkt verwaltet.';
  }
  if (!isCustomDb) {
    return 'Der generische Datenbank-Endpunkt ist nur mit aktivem Mandanten-Token erlaubt.';
  }
  return null;
}
