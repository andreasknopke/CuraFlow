/**
 * Trusted-device ("diesem Gerät vertrauen") service.
 *
 * After a successful second factor, a user may mark the browser as trusted so
 * the next logins from it do not ask for a code again. This is the usual
 * remember-me pattern: it trades a bounded amount of security for usability on
 * devices the user physically controls.
 *
 * ─── Why the token lives server-side ─────────────────────────────────────────
 * A flag kept only in the browser would be worthless: anyone could set it in
 * devtools and skip the second factor entirely. The browser therefore holds
 * nothing but an opaque random token, while the decision is made against a
 * database row. Like a password, the token is stored **hashed** — a leaked
 * database dump does not yield usable tokens.
 *
 * A fast hash (SHA-256) is sufficient here, unlike for passwords: the token is
 * 32 bytes of CSPRNG output, so there is no dictionary to attack. bcrypt would
 * only add latency to every login without adding security.
 *
 * ─── Lifetime and revocation ────────────────────────────────────────────────
 * A token is valid for `TRUSTED_DEVICE_DAYS` (default 30). It dies earlier when
 * the user changes their password or disables two-factor authentication —
 * otherwise a stolen laptop would stay trusted forever. Users can also revoke
 * individual devices from their account settings.
 *
 * No IP address is stored: it is not needed to recognise a device, and the
 * project's data-minimisation rules keep it out of the database. The user agent
 * is kept as a short display label so the user can tell their own devices apart.
 */
import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';

/** Name of the storage table; also created by the startup master migration. */
export const TRUSTED_DEVICE_TABLE = 'TrustedDevice';

/** Default token lifetime in days. Override via `TRUSTED_DEVICE_DAYS`. */
export const DEFAULT_TRUSTED_DEVICE_DAYS = 30;

/** How many bytes of CSPRNG output a token carries (256 bits). */
const TOKEN_BYTES = 32;

/** Longest user-agent string kept as a display label. */
const MAX_LABEL_LENGTH = 200;

interface TrustedDeviceRow extends RowDataPacket {
  id: string;
  expires_date: Date | string | null;
}

export interface TrustedDeviceSummary {
  id: string;
  label: string | null;
  created_date: string | null;
  last_used_date: string | null;
  expires_date: string | null;
}

/** Resolve the configured lifetime in days, falling back to the default. */
export function resolveTrustedDeviceDays(raw: string | undefined = process.env.TRUSTED_DEVICE_DAYS): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_TRUSTED_DEVICE_DAYS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TRUSTED_DEVICE_DAYS;
}

/**
 * Generate a new opaque device token. Exported for tests so the token shape can
 * be asserted without touching the database.
 */
export function generateTrustedDeviceToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString('base64url');
}

/** Hash a token for storage/lookup. Deterministic, so it can be indexed. */
export function hashTrustedDeviceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Reduce a user agent to a short label. Only the browser/OS hint is kept so the
 * device list stays readable; the full header is not stored.
 */
export function describeDevice(userAgent: unknown): string | null {
  if (typeof userAgent !== 'string') return null;
  const trimmed = userAgent.trim();
  if (!trimmed) return null;
  return trimmed.length > MAX_LABEL_LENGTH ? `${trimmed.slice(0, MAX_LABEL_LENGTH)}…` : trimmed;
}

/**
 * Issue a device token for a user and return the RAW token. Only the caller may
 * hand it to the browser — it is not recoverable from the database afterwards.
 */
export async function issueTrustedDeviceToken({
  pool,
  userId,
  userAgent,
  days = resolveTrustedDeviceDays(),
  now = new Date(),
}: {
  pool: Pool;
  userId: string;
  userAgent?: string | null;
  days?: number;
  now?: Date;
}): Promise<{ token: string; expiresDate: Date }> {
  const token = generateTrustedDeviceToken();
  const expiresDate = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);

  await pool.execute(
    `INSERT INTO ${TRUSTED_DEVICE_TABLE} (id, user_id, token_hash, label, created_date, last_used_date, expires_date)
     VALUES (?, ?, ?, ?, NOW(), NOW(), ?)`,
    [crypto.randomUUID(), userId, hashTrustedDeviceToken(token), describeDevice(userAgent), expiresDate],
  );

  return { token, expiresDate };
}

/**
 * True when the presented token belongs to the user and has not expired.
 *
 * Fail-closed: a missing token, an unknown hash, an expired row or a database
 * error all yield false, so the second factor is required rather than skipped.
 * On success `last_used_date` is refreshed for the device list.
 */
export async function isTrustedDeviceToken({
  pool,
  userId,
  rawToken,
  now = new Date(),
}: {
  pool: Pool;
  userId: string;
  rawToken?: unknown;
  now?: Date;
}): Promise<boolean> {
  if (typeof rawToken !== 'string' || rawToken.trim() === '') return false;

  let rows: TrustedDeviceRow[];
  try {
    [rows] = await pool.execute<TrustedDeviceRow[]>(
      `SELECT id, expires_date FROM ${TRUSTED_DEVICE_TABLE}
        WHERE user_id = ? AND token_hash = ? LIMIT 1`,
      [userId, hashTrustedDeviceToken(rawToken.trim())],
    );
  } catch (err) {
    // A missing table (migration not run yet) must not break login.
    console.warn('[trustedDevice] lookup failed:', err instanceof Error ? err.message : String(err));
    return false;
  }

  const row = rows?.[0];
  if (!row) return false;

  // Fail closed: a device row without a usable expiry is not trusted. The old
  // check only rejected an expiry it could parse, so a NULL (or corrupt) value
  // meant "never expires" — a remembered browser could skip the second factor
  // forever.
  const expires = row.expires_date ? new Date(row.expires_date) : null;
  if (!expires || Number.isNaN(expires.getTime()) || expires <= now) return false;

  try {
    await pool.execute(
      `UPDATE ${TRUSTED_DEVICE_TABLE} SET last_used_date = NOW() WHERE id = ?`,
      [row.id],
    );
  } catch {
    // Refreshing the timestamp is cosmetic; never fail the login over it.
  }

  return true;
}

/**
 * Revoke every trusted device of a user. Called when the credential basis
 * changes (password change, 2FA disabled) so stale trust cannot outlive it.
 */
export async function revokeAllTrustedDevices(pool: Pool, userId: string): Promise<void> {
  try {
    await pool.execute(`DELETE FROM ${TRUSTED_DEVICE_TABLE} WHERE user_id = ?`, [userId]);
  } catch (err) {
    console.warn('[trustedDevice] revoke-all failed:', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Revoke one device, scoped to the owner so an id alone cannot be used to
 * revoke somebody else's device. Returns true when a row was removed.
 */
export async function revokeTrustedDevice({
  pool,
  userId,
  deviceId,
}: {
  pool: Pool;
  userId: string;
  deviceId: string;
}): Promise<boolean> {
  const [result] = await pool.execute(
    `DELETE FROM ${TRUSTED_DEVICE_TABLE} WHERE id = ? AND user_id = ?`,
    [deviceId, userId],
  );
  const affected = (result as { affectedRows?: number } | undefined)?.affectedRows ?? 0;
  return affected > 0;
}

/**
 * List a user's trusted devices, newest first. Expired rows are filtered out
 * and deleted opportunistically so the list matches what actually works.
 */
export async function listTrustedDevices(pool: Pool, userId: string): Promise<TrustedDeviceSummary[]> {
  await purgeExpiredTrustedDevices(pool, userId);

  const [rows] = await pool.execute(
    `SELECT id, label, created_date, last_used_date, expires_date
       FROM ${TRUSTED_DEVICE_TABLE}
      WHERE user_id = ?
      ORDER BY COALESCE(last_used_date, created_date) DESC`,
    [userId],
  ) as [Array<Record<string, unknown>>, unknown];

  return (rows || []).map((row) => ({
    id: String(row.id),
    label: row.label === null || row.label === undefined ? null : String(row.label),
    created_date: toIsoString(row.created_date),
    last_used_date: toIsoString(row.last_used_date),
    expires_date: toIsoString(row.expires_date),
  }));
}

/** Remove this user's expired rows. Best-effort; never throws. */
export async function purgeExpiredTrustedDevices(pool: Pool, userId: string): Promise<void> {
  try {
    await pool.execute(
      `DELETE FROM ${TRUSTED_DEVICE_TABLE} WHERE user_id = ? AND expires_date IS NOT NULL AND expires_date <= NOW()`,
      [userId],
    );
  } catch {
    // Cleanup is opportunistic.
  }
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value) return value;
  return null;
}
