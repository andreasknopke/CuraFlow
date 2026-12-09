/**
 * CuraFlow — import policy for the Tisoware absence import
 *
 * The nightly cron (`tisowareCron.ts`) and the on-demand tenant refresh
 * (`tisowareTenantRefresh.ts`) both import absences from Tisoware. A tenant
 * (department) can switch that off from Admin → Einstellungen; the choice is
 * stored per tenant in `SystemSetting`, like every other tenant preference.
 *
 * Missing table or row → `daily`, i.e. the historic behaviour is the default.
 *
 * @module utils/tisowareImportSettings
 */

import type { Pool, RowDataPacket } from 'mysql2/promise';

/** `SystemSetting` key holding the tenant's automatic import policy. */
export const TISOWARE_IMPORT_MODE_KEY = 'tisoware_import_mode';

/**
 * `daily` — import every night at 01:30 (default).
 * `never` — never import automatically, and do not refresh on demand either.
 */
export type TisowareImportMode = 'daily' | 'never';

/**
 * Normalises a stored setting value. Anything unrecognised means `daily`, so a
 * corrupt value can never silently stop the import.
 */
export function parseTisowareImportMode(raw: unknown): TisowareImportMode {
  return String(raw ?? '').trim().toLowerCase() === 'never' ? 'never' : 'daily';
}

/**
 * Reads the tenant's import policy from its own `SystemSetting` table.
 *
 * A fresh tenant before migrations (or a read error) yields `daily` — the
 * import is the safety net for missing absences, so it fails open.
 */
export async function getTisowareImportMode(tenantDb: Pool): Promise<TisowareImportMode> {
  try {
    const [rows] = await tenantDb.execute<RowDataPacket[]>(
      'SELECT `value` FROM SystemSetting WHERE `key` = ? LIMIT 1',
      [TISOWARE_IMPORT_MODE_KEY]
    );
    return parseTisowareImportMode(rows[0]?.value);
  } catch {
    return 'daily';
  }
}
