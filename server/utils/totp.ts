/**
 * Time-based One-Time Password (TOTP) implementation per RFC 6238 / RFC 4226.
 *
 * Implemented on top of Node's built-in `crypto` (HMAC-SHA1) so the feature
 * adds no third-party dependency. The algorithm is the same one used by
 * Google Authenticator, Authy, 1Password, etc.
 */
import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Number of digits in a generated/verified code. */
export const TOTP_DIGITS = 6;
/** Time step in seconds (30s is the authenticator-app standard). */
export const TOTP_PERIOD_SECONDS = 30;
/** Accepted window: current step plus this many steps on either side. */
export const TOTP_WINDOW_STEPS = 1;

/**
 * Generate a cryptographically random Base32 secret.
 * 20 bytes (160 bits) matches the RFC 4226 recommendation for HMAC-SHA1.
 */
export function generateTotpSecret(bytes = 20): string {
  return encodeBase32(crypto.randomBytes(bytes));
}

export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(input: string): Buffer {
  const cleaned = input.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid Base32 character: ${char}`);
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Compute the HOTP code for a given counter (RFC 4226, section 5.2).
 */
export function hotp(secretBase32: string, counter: number, digits = TOTP_DIGITS): string {
  const key = decodeBase32(secretBase32);
  const counterBuffer = Buffer.alloc(8);
  // Write the counter as an 8-byte big-endian unsigned integer.
  let remaining = counter;
  for (let i = 7; i >= 0; i -= 1) {
    counterBuffer[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 10 ** digits;
  return otp.toString().padStart(digits, '0');
}

/**
 * Compute the current TOTP code for a secret at a given time.
 * `nowMs` is injectable for deterministic tests.
 */
export function totp(secretBase32: string, nowMs: number = Date.now(), digits = TOTP_DIGITS): string {
  const counter = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  return hotp(secretBase32, counter, digits);
}

/**
 * Match a TOTP code and return the accepted time-step, or `null` when no step
 * in the window matches. Uses a constant-time comparison to avoid timing side
 * channels.
 *
 * `afterStep` implements single use: pass the step accepted for this account
 * last time and a replayed code (which matches an older step) is rejected.
 */
export function matchTotpStep(
  secretBase32: string,
  token: string,
  nowMs: number = Date.now(),
  windowSteps = TOTP_WINDOW_STEPS,
  afterStep?: number | null,
): number | null {
  if (!secretBase32 || !token) return null;
  const normalized = token.replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;

  const counter = Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
  const tokenBuffer = Buffer.from(normalized);

  for (let step = -windowSteps; step <= windowSteps; step += 1) {
    const candidateStep = counter + step;
    if (typeof afterStep === 'number' && candidateStep <= afterStep) continue;
    const candidate = hotp(secretBase32, candidateStep);
    const candidateBuffer = Buffer.from(candidate);
    if (
      candidateBuffer.length === tokenBuffer.length &&
      crypto.timingSafeEqual(candidateBuffer, tokenBuffer)
    ) {
      return candidateStep;
    }
  }
  return null;
}

/**
 * Verify a TOTP code, accepting codes within +/- TOTP_WINDOW_STEPS steps.
 * Uses a constant-time comparison to avoid timing side channels.
 */
export function verifyTotp(
  secretBase32: string,
  token: string,
  nowMs: number = Date.now(),
  windowSteps = TOTP_WINDOW_STEPS,
): boolean {
  return matchTotpStep(secretBase32, token, nowMs, windowSteps) !== null;
}

/**
 * Build the `otpauth://` URI that authenticator apps encode into a QR code.
 * Label format: `otpauth://totp/{issuer}:{account}?secret=...&issuer=...&digits=6&period=30`
 */
export function buildOtpauthUri({
  secret,
  accountName,
  issuer = 'CuraFlow',
  digits = TOTP_DIGITS,
  period = TOTP_PERIOD_SECONDS,
}: {
  secret: string;
  accountName: string;
  issuer?: string;
  digits?: number;
  period?: number;
}): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(digits),
    period: String(period),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
