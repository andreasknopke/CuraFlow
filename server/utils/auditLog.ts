/**
 * Audit-log helpers (Phase 2, PR 2.6).
 *
 * Extracted verbatim from `server/routes/dbProxy.ts` so that `admin.ts`,
 * `atomic.ts` and the dbProxy entity registry share ONE audit path without
 * importing the route module — importing dbProxy pulls in `server/index.ts`,
 * which resolves MySQL config at module load time and blocks unit tests.
 *
 * Behavior is preserved exactly: audit failures never break the main
 * operation, and `enrichAuditDetails` resolves doctor names / builds the
 * ShiftEntry summary the same way the route did.
 */

import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';

export interface AuditEntry {
  level?: string;
  source: string;
  message: string;
  details?: unknown;
  /**
   * Opaque actor identifier (`app_users.id`). Preferred over `userEmail`:
   * the logging concept requires actors to be identified by internal id, not
   * by e-mail address (Abschnitt 3.3 Nr. 3).
   */
  actorId?: string;
  userEmail?: string;
}

/**
 * Resolve a doctor_id to a human-readable name.
 * Returns null if the doctor cannot be found.
 */
const resolveDoctorName = async (dbPool: Pool, doctorId: unknown): Promise<string | null> => {
  if (!doctorId) return null;
  try {
    const [rows] = await dbPool.execute('SELECT name FROM Doctor WHERE id = ? LIMIT 1', [doctorId]) as unknown as [RowDataPacket[], RowDataPacket[]];
    return rows[0]?.name ?? null;
  } catch {
    return null;
  }
};

/**
 * Enrich audit log details with human-readable context (doctor name, date, position)
 * so that admins can understand audit entries without looking up cryptic IDs.
 *
 * Overloads preserve the original tolerant behavior (null/undefined in → same
 * out) while giving callers that pass a real object a non-null return.
 */
export async function enrichAuditDetails(
  dbPool: Pool,
  details: Record<string, unknown>,
): Promise<Record<string, unknown>>;
export async function enrichAuditDetails(
  dbPool: Pool,
  details: Record<string, unknown> | null | undefined,
): Promise<Record<string, unknown> | null | undefined>;
export async function enrichAuditDetails(
  dbPool: Pool,
  details: Record<string, unknown> | null | undefined,
): Promise<Record<string, unknown> | null | undefined> {
  if (!details || typeof details !== 'object') return details ?? null;
  const enriched: Record<string, unknown> = { ...details };
  const record = (details.deleted_data || details.data) as Record<string, unknown> | undefined;
  if (record && record.doctor_id) {
    const doctorName = await resolveDoctorName(dbPool, record.doctor_id);
    if (doctorName) {
      enriched.doctor_name = doctorName;
    }
  }
  // Build a human-readable summary for ShiftEntry records
  if (details.table === 'ShiftEntry' && record) {
    const parts: string[] = [];
    if (enriched.doctor_name) parts.push(String(enriched.doctor_name));
    if (record.date) parts.push(`am ${record.date}`);
    if (record.position) parts.push(`(${record.position})`);
    if (parts.length > 0) enriched.summary = parts.join(' ');
  }
  return enriched;
};

// Writes an audit entry to the SystemLog table for UI visibility
export const writeAuditLog = async (
  dbPool: Pool,
  { level = 'audit', source, message, details, actorId, userEmail }: AuditEntry,
): Promise<void> => {
  try {
    const id = crypto.randomUUID();
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    await dbPool.execute(
      `INSERT INTO SystemLog (id, level, source, message, details, created_date, updated_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, level, source, message, typeof details === 'string' ? details : JSON.stringify(details), now, now, actorId || userEmail || 'system']
    );
  } catch (err) {
    // Don't let audit logging failures break the main operation
    console.error('[AUDIT] Failed to write audit log to SystemLog table:', (err as Error).message);
  }
};
