/**
 * Two-factor authentication service.
 *
 * Ties together the TOTP crypto (totp.ts), the email login-code fallback
 * (twoFactorEmail.ts) and the master-DB persistence on `app_users`. Route
 * handlers stay thin and delegate here.
 *
 * The TOTP secret is stored encrypted at rest (AES-256-GCM via crypto.ts).
 * `totp_secret` may hold a *pending* (not yet confirmed) secret while the user
 * is scanning the QR code; `totp_enabled` only flips to 1 after the first
 * valid code confirms ownership.
 */
import type { Pool } from 'mysql2/promise';
import { encryptToken, decryptToken } from './crypto.js';
import { generateTotpSecret, buildOtpauthUri, verifyTotp } from './totp.js';
import { issueEmailLoginCode, verifyEmailLoginCode } from './twoFactorEmail.js';

export interface TwoFactorUserRow {
  id: string;
  email: string;
  full_name?: string;
  two_factor_enabled?: number | boolean | null;
  totp_secret?: string | null;
  totp_enabled?: number | boolean | null;
}

export interface TwoFactorStatus {
  enabled: boolean;
  totpEnabled: boolean;
  emailFallbackAvailable: boolean;
}

function truthy(value: unknown): boolean {
  return value === 1 || value === true || value === '1';
}

/** Summarise a user's 2FA state for the login flow and settings UI. */
export function getTwoFactorStatus(user: TwoFactorUserRow): TwoFactorStatus {
  const totpEnabled = truthy(user.totp_enabled) && !!user.totp_secret;
  return {
    enabled: truthy(user.two_factor_enabled) && totpEnabled,
    totpEnabled,
    emailFallbackAvailable: totpEnabled,
  };
}

/**
 * May this account skip the second factor at login?
 *
 * The bypasses exist for convenience: the hospital LAN is treated as trusted,
 * and a browser that already passed the second factor may be remembered. Both
 * are deliberately withheld from **super-admins**, who are the accounts able to
 * read arbitrary external HR data (`/api/master/tisoware/query`) or dump the
 * whole master database. For them the second factor is unconditional.
 *
 * Pure and separate from the route so the policy itself is testable — a
 * security rule buried in a handler is a rule that only gets verified by hand.
 */
export function maySkipSecondFactor({
  isPrivileged,
  trustedNetwork,
  trustedDevice,
}: {
  /** Account is a super-admin (see `isSuperAdmin`). */
  isPrivileged: boolean;
  /** Client IP is inside `TRUSTED_NETWORKS`. */
  trustedNetwork: boolean;
  /** Browser presented a valid, unexpired device token. */
  trustedDevice: boolean;
}): boolean {
  if (isPrivileged) return false;
  return trustedNetwork || trustedDevice;
}

/**
 * Begin TOTP enrolment: generate + persist an encrypted *pending* secret and
 * return the otpauth URI (for the QR code) plus the raw secret (manual entry).
 */
export async function startTotpSetup({
  pool,
  userId,
  accountName,
}: {
  pool: Pool;
  userId: string;
  accountName: string;
}): Promise<{ secret: string; otpauthUri: string }> {
  const secret = generateTotpSecret();
  const encrypted = encryptToken(secret);
  await pool.execute('UPDATE app_users SET totp_secret = ? WHERE id = ?', [encrypted, userId]);
  return { secret, otpauthUri: buildOtpauthUri({ secret, accountName }) };
}

/**
 * Confirm enrolment by validating the first code against the pending secret.
 * On success, 2FA is enabled. Throws a coded error on a wrong code.
 */
export async function confirmTotpSetup({
  pool,
  userId,
  code,
}: {
  pool: Pool;
  userId: string;
  code: string;
}): Promise<void> {
  const secret = await loadTotpSecret(pool, userId);
  if (!secret) {
    throw createTwoFactorError('Kein 2FA-Setup ausstehend.', 400, 'no_pending_setup');
  }
  if (!verifyTotp(secret, code)) {
    throw createTwoFactorError('Code ungueltig oder abgelaufen.', 401, 'invalid_code');
  }
  await pool.execute(
    `UPDATE app_users
        SET two_factor_enabled = 1, totp_enabled = 1, totp_confirmed_at = NOW()
      WHERE id = ?`,
    [userId],
  );
}

/**
 * Disable 2FA. Requires a currently-valid TOTP code so a hijacked session
 * cannot silently turn the second factor off.
 */
export async function disableTwoFactor({
  pool,
  userId,
  code,
}: {
  pool: Pool;
  userId: string;
  code: string;
}): Promise<void> {
  const secret = await loadTotpSecret(pool, userId);
  if (!secret || !verifyTotp(secret, code)) {
    throw createTwoFactorError('Code ungueltig oder abgelaufen.', 401, 'invalid_code');
  }
  await pool.execute(
    `UPDATE app_users
        SET two_factor_enabled = 0, totp_enabled = 0, totp_secret = NULL, totp_confirmed_at = NULL
      WHERE id = ?`,
    [userId],
  );
}

/** Send an email login code (fallback factor). */
export async function sendLoginEmailCode({
  pool,
  user,
}: {
  pool: Pool;
  user: TwoFactorUserRow;
}): Promise<void> {
  await issueEmailLoginCode({ pool, userId: user.id, email: user.email, fullName: user.full_name });
}

/**
 * Verify the second factor during login. Tries TOTP first, then the email
 * code. Throws a coded error when neither matches.
 */
export async function verifyLoginSecondFactor({
  pool,
  user,
  code,
  method = 'totp',
}: {
  pool: Pool;
  user: TwoFactorUserRow;
  code: string;
  method?: 'totp' | 'email';
}): Promise<void> {
  if (method === 'email') {
    const result = await verifyEmailLoginCode({ pool, userId: user.id, code });
    if (!result.ok) {
      throw createTwoFactorError('Code ungueltig oder abgelaufen.', 401, 'invalid_code');
    }
    return;
  }

  const secret = await loadTotpSecret(pool, user.id);
  if (!secret || !verifyTotp(secret, code)) {
    throw createTwoFactorError('Code ungueltig oder abgelaufen.', 401, 'invalid_code');
  }
}

async function loadTotpSecret(pool: Pool, userId: string): Promise<string | null> {
  const [rows] = await pool.execute(
    'SELECT totp_secret FROM app_users WHERE id = ? LIMIT 1',
    [userId],
  ) as [Record<string, unknown>[], unknown];
  const encrypted = rows[0]?.totp_secret;
  if (!encrypted) return null;
  try {
    return decryptToken(encrypted as string);
  } catch {
    return null;
  }
}

function createTwoFactorError(message: string, statusCode: number, code: string): Error {
  const error = new Error(message);
  (error as unknown as Record<string, unknown>).statusCode = statusCode;
  (error as unknown as Record<string, unknown>).code = code;
  return error;
}
