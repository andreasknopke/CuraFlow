/**
 * Unit tests for TOTP verification hardening on the login path.
 *
 * Covers the two controls that make the 6-digit space non-guessable:
 * a failed-attempt counter that locks the factor, and single use of an
 * accepted time-step (replay rejection).
 *
 * No database: a fake pool records the SQL and returns canned rows.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { encryptToken } from '../utils/crypto.js';
import { encodeBase32, hotp, totp, verifyTotp } from '../utils/totp.js';
import {
  isTotpEnabled,
  verifyCurrentTotp,
  verifyLoginSecondFactor,
} from '../utils/twoFactor.js';

const USER_ID = 'user-1';
const PERIOD_SECONDS = 30;
const SECRET = encodeBase32(Buffer.from('curaflow-two-factor-test-secret', 'ascii'));

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret-for-two-factor-lockout';
});

function currentStep(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / PERIOD_SECONDS);
}

interface TotpStateRow {
  totp_secret?: string | null;
  totp_last_step?: number | null;
  totp_failed_attempts?: number | null;
  totp_locked_until?: string | Date | null;
  totp_enabled?: number | boolean;
}

function fakePool(state: TotpStateRow) {
  return {
    execute: vi.fn(async (sql: string) => {
      if (sql.includes('totp_failed_attempts = totp_failed_attempts + 1')) {
        return [{}, []];
      }
      if (sql.includes('SET totp_last_step')) {
        return [{}, []];
      }
      if (sql.includes('totp_enabled')) {
        return [[{ totp_enabled: state.totp_enabled ?? 0 }], []];
      }
      if (sql.includes('SELECT')) {
        return [[{
          totp_secret: 'totp_secret' in state ? state.totp_secret : encryptToken(SECRET),
          totp_last_step: state.totp_last_step ?? null,
          totp_failed_attempts: state.totp_failed_attempts ?? 0,
          totp_locked_until: state.totp_locked_until ?? null,
        }], []];
      }
      return [{}, []];
    }),
  };
}

const USER = { id: USER_ID, email: 'user@example.com' };

describe('verifyLoginSecondFactor (TOTP)', () => {
  it('accepts a valid code and stores the accepted step', async () => {
    const pool = fakePool({});

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: totp(SECRET) }),
    ).resolves.toBeUndefined();

    const update = pool.execute.mock.calls.find(([sql]) => String(sql).includes('SET totp_last_step'));
    expect(update).toBeDefined();
    expect((update?.[1] as unknown[])[0]).toBe(currentStep());
    expect((update?.[1] as unknown[])[1]).toBe(USER_ID);
  });

  it('counts a wrong code as a failed attempt', async () => {
    const pool = fakePool({});

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: '000000' }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'invalid_code' });

    const failure = pool.execute.mock.calls.find(([sql]) =>
      String(sql).includes('totp_failed_attempts = totp_failed_attempts + 1'));
    expect(failure).toBeDefined();
    const params = failure?.[1] as unknown[];
    expect(params).toEqual([5, 15, USER_ID]);
  });

  it('rejects every code while the factor is locked', async () => {
    const pool = fakePool({ totp_locked_until: new Date(Date.now() + 60_000) });

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: totp(SECRET) }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'totp_locked' });

    expect(pool.execute.mock.calls.some(([sql]) =>
      String(sql).includes('totp_failed_attempts = totp_failed_attempts + 1'))).toBe(false);
  });

  it('accepts codes again once the lock has expired', async () => {
    const pool = fakePool({ totp_locked_until: new Date(Date.now() - 60_000) });

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: totp(SECRET) }),
    ).resolves.toBeUndefined();
  });

  it('rejects a replayed code whose step was already accepted', async () => {
    const step = currentStep();
    const pool = fakePool({ totp_last_step: step });

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: hotp(SECRET, step) }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'invalid_code' });
  });

  it('accepts a newer step even when an older one was already used', async () => {
    const pool = fakePool({ totp_last_step: currentStep() - 1 });

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: totp(SECRET) }),
    ).resolves.toBeUndefined();
  });

  it('fails closed when the stored secret cannot be decrypted', async () => {
    const pool = fakePool({ totp_secret: 'not-a-valid-ciphertext' });

    await expect(
      verifyLoginSecondFactor({ pool: pool as never, user: USER, code: '123456' }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'invalid_code' });
  });
});

describe('isTotpEnabled', () => {
  it('is true only for a confirmed factor', async () => {
    await expect(isTotpEnabled(fakePool({ totp_enabled: 1 }) as never, USER_ID)).resolves.toBe(true);
    await expect(isTotpEnabled(fakePool({ totp_enabled: 0 }) as never, USER_ID)).resolves.toBe(false);
  });
});

describe('verifyCurrentTotp', () => {
  it('accepts a currently valid code without changing state', async () => {
    const pool = fakePool({});

    await expect(
      verifyCurrentTotp({ pool: pool as never, userId: USER_ID, code: totp(SECRET) }),
    ).resolves.toBe(true);
    expect(pool.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE'))).toBe(false);
  });

  it('rejects a wrong code', async () => {
    await expect(
      verifyCurrentTotp({ pool: fakePool({}) as never, userId: USER_ID, code: '000000' }),
    ).resolves.toBe(false);
  });

  it('rejects when no secret is stored', async () => {
    await expect(
      verifyCurrentTotp({
        pool: fakePool({ totp_secret: null }) as never,
        userId: USER_ID,
        code: totp(SECRET),
      }),
    ).resolves.toBe(false);
  });

  it('does not accept a code outside the verification window', async () => {
    const stale = totp(SECRET, Date.now() - 10 * 60_000);
    expect(verifyTotp(SECRET, stale)).toBe(false);
    await expect(
      verifyCurrentTotp({ pool: fakePool({}) as never, userId: USER_ID, code: stale }),
    ).resolves.toBe(false);
  });
});
