/**
 * Unit tests for the trusted-device service behind the "remember this browser"
 * 2FA bypass.
 *
 * No database: a fake pool records the SQL and returns canned rows, so the
 * decision logic and the fail-closed paths can be asserted directly.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateTrustedDeviceToken,
  hashTrustedDeviceToken,
  describeDevice,
  resolveTrustedDeviceDays,
  issueTrustedDeviceToken,
  isTrustedDeviceToken,
  revokeAllTrustedDevices,
  revokeTrustedDevice,
  DEFAULT_TRUSTED_DEVICE_DAYS,
} from '../utils/trustedDevice.js';

/** Fake pool whose `execute` delegates to a per-test implementation. */
function fakePool(handler: (sql: string, params?: unknown[]) => unknown) {
  return { execute: vi.fn(async (sql: string, params?: unknown[]) => handler(sql, params)) };
}

const USER = 'user-1';

describe('generateTrustedDeviceToken', () => {
  it('produces a URL-safe, high-entropy token', () => {
    const token = generateTrustedDeviceToken();

    // 32 random bytes in base64url: 43 characters, no padding.
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('does not repeat', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateTrustedDeviceToken()));
    expect(tokens.size).toBe(200);
  });
});

describe('hashTrustedDeviceToken', () => {
  it('is deterministic and does not contain the raw token', () => {
    const token = generateTrustedDeviceToken();
    const hash = hashTrustedDeviceToken(token);

    expect(hash).toBe(hashTrustedDeviceToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });

  it('differs for different tokens', () => {
    expect(hashTrustedDeviceToken('a')).not.toBe(hashTrustedDeviceToken('b'));
  });
});

describe('resolveTrustedDeviceDays', () => {
  it('falls back to the default when unset or invalid', () => {
    expect(resolveTrustedDeviceDays(undefined)).toBe(DEFAULT_TRUSTED_DEVICE_DAYS);
    expect(resolveTrustedDeviceDays('')).toBe(DEFAULT_TRUSTED_DEVICE_DAYS);
    expect(resolveTrustedDeviceDays('abc')).toBe(DEFAULT_TRUSTED_DEVICE_DAYS);
    expect(resolveTrustedDeviceDays('0')).toBe(DEFAULT_TRUSTED_DEVICE_DAYS);
    expect(resolveTrustedDeviceDays('-5')).toBe(DEFAULT_TRUSTED_DEVICE_DAYS);
  });

  it('accepts a positive override', () => {
    expect(resolveTrustedDeviceDays('7')).toBe(7);
  });
});

describe('describeDevice', () => {
  it('returns null for missing or blank input', () => {
    expect(describeDevice(undefined)).toBeNull();
    expect(describeDevice('')).toBeNull();
    expect(describeDevice('   ')).toBeNull();
  });

  it('truncates a long user agent', () => {
    const label = describeDevice('x'.repeat(500));
    expect(label).not.toBeNull();
    expect(label!.length).toBeLessThanOrEqual(201);
    expect(label!.endsWith('…')).toBe(true);
  });
});

describe('issueTrustedDeviceToken', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stores only the hash, never the raw token', async () => {
    const pool = fakePool(() => [{}, []]);
    const now = new Date('2026-09-18T10:00:00Z');

    const { token, expiresDate } = await issueTrustedDeviceToken({
      pool: pool as never,
      userId: USER,
      userAgent: 'Mozilla/5.0 Test',
      days: 30,
      now,
    });

    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO TrustedDevice');
    expect(params[1]).toBe(USER);
    expect(params[2]).toBe(hashTrustedDeviceToken(token));
    expect(params).not.toContain(token);
    expect(params[3]).toBe('Mozilla/5.0 Test');

    // 30 days after the injected "now".
    expect(expiresDate.toISOString()).toBe('2026-10-18T10:00:00.000Z');
  });
});

describe('isTrustedDeviceToken', () => {
  beforeEach(() => vi.clearAllMocks());

  it('accepts a matching, unexpired token and refreshes last_used_date', async () => {
    const pool = fakePool((sql) => {
      if (sql.includes('SELECT')) return [[{ id: 'dev-1', expires_date: new Date('2026-10-18T00:00:00Z') }], []];
      return [{}, []];
    });

    const accepted = await isTrustedDeviceToken({
      pool: pool as never,
      userId: USER,
      rawToken: 'some-token',
      now: new Date('2026-09-18T10:00:00Z'),
    });

    expect(accepted).toBe(true);
    const updateSql = pool.execute.mock.calls.map((c) => c[0] as string).find((s) => s.includes('UPDATE'));
    expect(updateSql).toContain('last_used_date');
  });

  it('rejects an unknown token', async () => {
    const pool = fakePool((sql) => (sql.includes('SELECT') ? [[], []] : [{}, []]));

    await expect(
      isTrustedDeviceToken({ pool: pool as never, userId: USER, rawToken: 'unknown' }),
    ).resolves.toBe(false);
  });

  it('rejects an expired token', async () => {
    const pool = fakePool((sql) =>
      sql.includes('SELECT')
        ? [[{ id: 'dev-1', expires_date: new Date('2026-01-01T00:00:00Z') }], []]
        : [{}, []],
    );

    await expect(
      isTrustedDeviceToken({
        pool: pool as never,
        userId: USER,
        rawToken: 'expired',
        now: new Date('2026-09-18T10:00:00Z'),
      }),
    ).resolves.toBe(false);
  });

  it('rejects a row with a missing or unparsable expiry', async () => {
    for (const expires_date of [null, 'not-a-date']) {
      const pool = fakePool((sql) =>
        sql.includes('SELECT')
          ? [[{ id: 'dev-1', expires_date }], []]
          : [{}, []],
      );

      await expect(
        isTrustedDeviceToken({
          pool: pool as never,
          userId: USER,
          rawToken: 'token',
          now: new Date('2026-09-18T10:00:00Z'),
        }),
      ).resolves.toBe(false);
    }
  });

  it('rejects a missing or empty token without querying', async () => {
    const pool = fakePool(() => [[], []]);

    await expect(isTrustedDeviceToken({ pool: pool as never, userId: USER })).resolves.toBe(false);
    await expect(
      isTrustedDeviceToken({ pool: pool as never, userId: USER, rawToken: '   ' }),
    ).resolves.toBe(false);
    await expect(
      isTrustedDeviceToken({ pool: pool as never, userId: USER, rawToken: 42 }),
    ).resolves.toBe(false);

    expect(pool.execute).not.toHaveBeenCalled();
  });

  it('fails closed when the lookup itself throws (e.g. table missing)', async () => {
    const pool = fakePool(() => {
      throw new Error('ER_NO_SUCH_TABLE');
    });

    await expect(
      isTrustedDeviceToken({ pool: pool as never, userId: USER, rawToken: 'token' }),
    ).resolves.toBe(false);
  });

  it('scopes the lookup to the user', async () => {
    const pool = fakePool(() => [[], []]);

    await isTrustedDeviceToken({ pool: pool as never, userId: USER, rawToken: 'token' });

    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('user_id = ?');
    expect(params[0]).toBe(USER);
  });
});

describe('revocation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('revokeAllTrustedDevices deletes every row of the user', async () => {
    const pool = fakePool(() => [{}, []]);

    await revokeAllTrustedDevices(pool as never, USER);

    const [sql, params] = pool.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('DELETE FROM TrustedDevice');
    expect(params).toEqual([USER]);
  });

  it('revokeTrustedDevice scopes to the owner and reports whether it matched', async () => {
    const hit = fakePool(() => [{ affectedRows: 1 }, []]);
    await expect(
      revokeTrustedDevice({ pool: hit as never, userId: USER, deviceId: 'dev-1' }),
    ).resolves.toBe(true);

    const [sql, params] = hit.execute.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('id = ? AND user_id = ?');
    expect(params).toEqual(['dev-1', USER]);

    const miss = fakePool(() => [{ affectedRows: 0 }, []]);
    await expect(
      revokeTrustedDevice({ pool: miss as never, userId: USER, deviceId: 'other-device' }),
    ).resolves.toBe(false);
  });

  it('never throws when revocation fails', async () => {
    const pool = fakePool(() => {
      throw new Error('ER_NO_SUCH_TABLE');
    });

    await expect(revokeAllTrustedDevices(pool as never, USER)).resolves.toBeUndefined();
  });
});
