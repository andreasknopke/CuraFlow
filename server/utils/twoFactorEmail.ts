/**
 * Email one-time-code helper for two-factor login fallback.
 *
 * Codes are 6-digit, cryptographically random, stored only as a SHA-256 hash
 * in the TwoFactorCode table, expire quickly, and are single-use with a small
 * attempt budget to blunt brute-force guessing.
 */
import crypto from 'crypto';
import type { Pool } from 'mysql2/promise';
import { sendEmail, getEmailProviderInfo, escapeEmailHtml } from './email.js';

const CODE_LENGTH = 6;
const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

function generateNumericCode(): string {
  // crypto.randomInt is uniform and avoids modulo bias.
  return crypto.randomInt(0, 10 ** CODE_LENGTH).toString().padStart(CODE_LENGTH, '0');
}

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

/**
 * Create and persist a fresh login code for a user, invalidating any prior
 * pending codes, then email it. Throws if no email provider is configured.
 */
export async function issueEmailLoginCode({
  pool,
  userId,
  email,
  fullName,
}: {
  pool: Pool;
  userId: string;
  email: string;
  fullName?: string;
}): Promise<void> {
  const provider = getEmailProviderInfo();
  if (!provider.configured) {
    const error = new Error('E-Mail-Fallback nicht verfuegbar: kein E-Mail-Provider konfiguriert.');
    (error as unknown as Record<string, unknown>).statusCode = 503;
    throw error;
  }

  const code = generateNumericCode();
  const codeHash = hashCode(code);
  const id = crypto.randomUUID();

  // Invalidate previous pending codes so only the newest is usable.
  await pool.execute(
    "UPDATE TwoFactorCode SET status = 'expired' WHERE user_id = ? AND purpose = 'login' AND status = 'pending'",
    [userId],
  );

  await pool.execute(
    `INSERT INTO TwoFactorCode (id, user_id, code_hash, purpose, status, attempts, expires_date)
     VALUES (?, ?, ?, 'login', 'pending', 0, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))`,
    [id, userId, codeHash, CODE_TTL_MINUTES],
  );

  const displayName = (fullName || '').trim() || 'CuraFlow';
  await sendEmail({
    to: email,
    subject: 'CuraFlow: Ihr Anmeldecode',
    text: [
      `Hallo ${displayName},`,
      '',
      `Ihr CuraFlow-Anmeldecode lautet: ${code}`,
      '',
      `Der Code ist ${CODE_TTL_MINUTES} Minuten gueltig und kann nur einmal verwendet werden.`,
      'Falls Sie sich nicht angemeldet haben, ignorieren Sie diese E-Mail.',
    ].join('\n'),
    html: `
      <p>Hallo ${escapeEmailHtml(displayName)},</p>
      <p>Ihr CuraFlow-Anmeldecode lautet:</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:4px;">${code}</p>
      <p>Der Code ist ${CODE_TTL_MINUTES} Minuten gueltig und kann nur einmal verwendet werden.</p>
      <p>Falls Sie sich nicht angemeldet haben, ignorieren Sie diese E-Mail.</p>
    `,
  });
}

interface VerifyResult {
  ok: boolean;
  reason?: 'not_found' | 'expired' | 'attempts_exceeded' | 'invalid';
}

/**
 * Verify a submitted login code. Marks the code used on success and enforces
 * the attempt budget / expiry on failure.
 */
export async function verifyEmailLoginCode({
  pool,
  userId,
  code,
}: {
  pool: Pool;
  userId: string;
  code: string;
}): Promise<VerifyResult> {
  const normalized = (code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) {
    return { ok: false, reason: 'invalid' };
  }

  const [rows] = await pool.execute(
    `SELECT id, code_hash, attempts, expires_date
       FROM TwoFactorCode
      WHERE user_id = ? AND purpose = 'login' AND status = 'pending'
      ORDER BY created_date DESC
      LIMIT 1`,
    [userId],
  ) as [Record<string, unknown>[], unknown];

  const record = rows[0];
  if (!record) return { ok: false, reason: 'not_found' };

  if (record.expires_date && new Date(record.expires_date as string).getTime() < Date.now()) {
    await pool.execute("UPDATE TwoFactorCode SET status = 'expired' WHERE id = ?", [record.id]);
    return { ok: false, reason: 'expired' };
  }

  if (Number(record.attempts) >= MAX_ATTEMPTS) {
    await pool.execute("UPDATE TwoFactorCode SET status = 'expired' WHERE id = ?", [record.id]);
    return { ok: false, reason: 'attempts_exceeded' };
  }

  const submittedHash = hashCode(normalized);
  if (submittedHash !== record.code_hash) {
    await pool.execute('UPDATE TwoFactorCode SET attempts = attempts + 1 WHERE id = ?', [record.id]);
    return { ok: false, reason: 'invalid' };
  }

  await pool.execute("UPDATE TwoFactorCode SET status = 'used' WHERE id = ?", [record.id]);
  return { ok: true };
}
