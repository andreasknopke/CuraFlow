import type { Pool } from 'mysql2/promise';
import { sql } from 'kysely';
import { createKysely } from './db.js';

/** Shared column-list cache (keyed by `${cacheKey}:${tableName}`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const COLUMNS_CACHE: Record<string, any> = {};

const IDENTIFIER_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/**
 * Validate a SQL identifier (table or column name) before interpolating it
 * into a backtick-quoted identifier context.
 *
 * Returns the cleaned name (string) when valid, `false` for non-strings, or
 * `null` for empty/invalid input.
 */
export function isValidIdentifier(name: unknown): string | false | null {
  if (typeof name !== 'string') return false;
  const cleaned = name.trim();
  if (!cleaned) return null;
  const segments = cleaned.split('.');
  if (segments.length === 0 || segments.length > 2) return null;
  for (const segment of segments) {
    if (!IDENTIFIER_SEGMENT.test(segment)) return null;
  }
  return cleaned;
}

/**
 * Assert a table/identifier is valid; throw an HTTP-shaped 400 error if not.
 */
export function assertValidIdentifier(name: unknown, label = 'Table'): string {
  const valid = isValidIdentifier(name);
  if (!valid) {
    const err = new Error(`Ungültiger ${label}-Bezeichner`);
    (err as Error & { status: number }).status = 400;
    throw err;
  }
  return valid;
}

export function clearColumnsCache(tableNames: string[] | null = null, cacheKey: string | null = null): void {
  if (!tableNames) {
    for (const key in COLUMNS_CACHE) {
      delete COLUMNS_CACHE[key];
    }
    console.log('[dbProxy] Cleared entire columns cache');
    return;
  }

  for (const key in COLUMNS_CACHE) {
    const matchesTable = tableNames.some((tableName) => key.endsWith(`:${tableName}`));
    const matchesCacheKey = !cacheKey || key.startsWith(`${cacheKey}:`);
    if (matchesTable && matchesCacheKey) {
      delete COLUMNS_CACHE[key];
      console.log(`[dbProxy] Cleared cache for: ${key}`);
    }
  }
}

export async function hasTable(dbPool: Pool, tableName: string): Promise<boolean> {
  const [rows] = await dbPool.execute(
    `SELECT COUNT(*) AS cnt
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tableName]
  );

  return Number((rows as Record<string, unknown>[])[0]?.cnt || 0) > 0;
}

export async function hasColumn(dbPool: Pool, tableName: string, columnName: string): Promise<boolean> {
  const [rows] = await dbPool.execute(
    `SELECT COUNT(*) AS cnt
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );

  return Number((rows as Record<string, unknown>[])[0]?.cnt || 0) > 0;
}

export async function addColumnIfMissing(
  dbPool: Pool,
  tableName: string,
  columnName: string,
  definition: string,
): Promise<boolean> {
  if (await hasColumn(dbPool, tableName, columnName)) {
    return false;
  }

  assertValidIdentifier(tableName, 'Tabelle');
  assertValidIdentifier(columnName, 'Spalte');
  await dbPool.execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
  return true;
}

export async function ensureColumns(
  dbPool: Pool,
  tableName: string,
  columnDefinitions: [string, string][],
): Promise<boolean> {
  let changed = false;

  for (const [columnName, definition] of columnDefinitions) {
    const added = await addColumnIfMissing(dbPool, tableName, columnName, definition);
    changed = changed || added;
  }

  return changed;
}

/**
 * Get valid columns for a table (multi-tenant aware). (Phase 2, PR 2.6 —
 * moved verbatim from `routes/dbProxy.ts` so the entity registry and the
 * route share one implementation without importing the route.)
 *
 * Routed through Kysely (Phase 1, PR 1.0) so the table identifier is escaped
 * centrally via sql.id() instead of hand-interpolated into a backtick string.
 * This is the structural fix for the S1 injection class: a backtick in
 * tableName can no longer break out of the identifier context. The generated
 * SQL is identical to the previous `SHOW COLUMNS FROM \`{tableName}\`` — only
 * the escaping path changed, so behavior (cache, error handling, return shape)
 * is preserved.
 *
 * assertValidIdentifier(tableName) at the route entry remains as
 * defence-in-depth; Kysely is now the primary control.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getValidColumns = async (dbPool: Pool, tableName: string, cacheKey: any): Promise<string[] | null> => {
  const fullCacheKey = `${cacheKey}:${tableName}`;
  if (COLUMNS_CACHE[fullCacheKey]) return COLUMNS_CACHE[fullCacheKey];

  try {
    const kysely = createKysely(dbPool);
    const { rows } = await sql`SHOW COLUMNS FROM ${sql.id(tableName)}`.execute(kysely);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const columns = rows.map((r: any) => r.Field ?? r.field ?? r.COLUMN_NAME);
    COLUMNS_CACHE[fullCacheKey] = columns;
    return columns;
  } catch (e) {
    console.error(`Failed to fetch columns for ${tableName}:`, (e as Error).message);
    if ((e as Error).message.includes("doesn't exist") || (e as { code?: string }).code === 'ER_NO_SUCH_TABLE') {
      return [];
    }
    return null;
  }
};

