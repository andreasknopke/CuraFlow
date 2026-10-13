/**
 * Golden tests for the tenant-access seam (server/utils/tenantAccess.ts).
 *
 * Two levels, per the design:
 *  1. parseAllowedTenants — pure, pins the fail-closed rule and the
 *     null/''/[] = full-access invariant.
 *  2. resolveTenantAccess — against a fake master DB (mysql2-shaped execute),
 *     pinning authorized/denied/malformed/missing-user/missing-token.
 *
 * These close the gap where allowed_tenants parsing had no test coverage and
 * six copies diverged on malformed input.
 */
import { describe, expect, it } from 'vitest';

import {
  parseAllowedTenants,
  resolveTenantAccess,
  resolveTenantIdFromToken,
  listAccessibleTenantTokens,
  checkTenantGrant,
  isUserVisibleToGranter,
} from '../utils/tenantAccess.js';

// ─── 1. parseAllowedTenants (pure) ───────────────────────────────────────────

describe('parseAllowedTenants', () => {
  it('grants full access for null, undefined and empty string', () => {
    expect(parseAllowedTenants(null)).toEqual({ fullAccess: true, tenantIds: [] });
    expect(parseAllowedTenants(undefined)).toEqual({ fullAccess: true, tenantIds: [] });
    expect(parseAllowedTenants('')).toEqual({ fullAccess: true, tenantIds: [] });
  });

  it('grants full access for an empty array (super-admin modelling)', () => {
    expect(parseAllowedTenants([])).toEqual({ fullAccess: true, tenantIds: [] });
    expect(parseAllowedTenants('[]')).toEqual({ fullAccess: true, tenantIds: [] });
  });

  it('returns string ids for a populated array (array or JSON string)', () => {
    expect(parseAllowedTenants(['a', 'b'])).toEqual({ fullAccess: false, tenantIds: ['a', 'b'] });
    expect(parseAllowedTenants('["a","b"]')).toEqual({ fullAccess: false, tenantIds: ['a', 'b'] });
  });

  it('coerces numeric ids to strings', () => {
    expect(parseAllowedTenants([1, 2])).toEqual({ fullAccess: false, tenantIds: ['1', '2'] });
  });

  it('denies on malformed JSON (fail-closed)', () => {
    expect(parseAllowedTenants('{not json')).toEqual({ fullAccess: false, tenantIds: [] });
  });

  it('denies on a non-array parsed value (fail-closed)', () => {
    expect(parseAllowedTenants('{"a":1}')).toEqual({ fullAccess: false, tenantIds: [] });
    expect(parseAllowedTenants(42)).toEqual({ fullAccess: false, tenantIds: [] });
  });
});

// ─── 1b. checkTenantGrant (pure) ─────────────────────────────────────────────

describe('checkTenantGrant', () => {
  it('rejects an empty / missing selection (no account may be unrestricted)', () => {
    expect(checkTenantGrant(undefined, ['a']).ok).toBe(false);
    expect(checkTenantGrant([], null)).toEqual({ ok: false, reason: 'empty' });
    expect(checkTenantGrant([], ['a', 'b'])).toEqual({ ok: false, reason: 'empty' });
  });

  it('drops blanks and coerces ids to strings', () => {
    expect(checkTenantGrant(['a', '', 2], ['a', '2'])).toEqual({ ok: true, tenants: ['a', '2'] });
  });

  it('a full-access granter may grant any tenant', () => {
    expect(checkTenantGrant(['x', 'y'], null)).toEqual({ ok: true, tenants: ['x', 'y'] });
    expect(checkTenantGrant(['x'], [])).toEqual({ ok: true, tenants: ['x'] });
  });

  it('a restricted granter may grant only tenants they hold', () => {
    expect(checkTenantGrant(['a'], ['a', 'b'])).toEqual({ ok: true, tenants: ['a'] });
    expect(checkTenantGrant(['a', 'c'], ['a', 'b'])).toEqual({ ok: false, reason: 'out_of_scope' });
  });

  it('fails closed when the granter allow-list is corrupt', () => {
    expect(checkTenantGrant(['a'], '{not json')).toEqual({ ok: false, reason: 'out_of_scope' });
  });
});

// ─── 1c. isUserVisibleToGranter (pure) ──────────────────────────────────────

describe('isUserVisibleToGranter', () => {
  it('a full-access admin sees everyone', () => {
    expect(isUserVisibleToGranter(null, ['a'])).toBe(true);
    expect(isUserVisibleToGranter(null, null)).toBe(true);
    expect(isUserVisibleToGranter([], '["a","b"]')).toBe(true);
  });

  it('a restricted admin sees users sharing one of their tenants', () => {
    expect(isUserVisibleToGranter(['a'], ['a', 'b'])).toBe(true);
    expect(isUserVisibleToGranter(['a', 'b'], '["b"]')).toBe(true);
  });

  it('a restricted admin does not see users of untouched tenants', () => {
    expect(isUserVisibleToGranter(['a'], ['b'])).toBe(false);
  });

  it('a restricted admin never sees full-access (super-admin) accounts', () => {
    expect(isUserVisibleToGranter(['a'], null)).toBe(false);
    expect(isUserVisibleToGranter(['a'], [])).toBe(false);
  });

  it('fails closed when the granter allow-list is corrupt', () => {
    expect(isUserVisibleToGranter('{not json', ['a'])).toBe(false);
  });
});

// ─── 2. resolveTenantAccess (fake master DB) ─────────────────────────────────

/**
 * Fake master DB shaped like mysql2/promise. Routes the two queries the seam
 * issues: the db_tokens lookup and the app_users.allowed_tenants lookup.
 */
function fakeMasterDb(opts: {
  tokenToTenantId?: Record<string, string>;
  allowedTenants?: unknown;
  userExists?: boolean;
}) {
  const { tokenToTenantId = {}, allowedTenants = null, userExists = true } = opts;
  return {
    async execute(sql: string, params: unknown[] = []) {
      const norm = String(sql).replace(/\s+/g, ' ').trim();
      if (norm.includes('FROM db_tokens')) {
        const token = String(params[0]);
        const id = tokenToTenantId[token];
        return [id ? [{ id }] : [], []];
      }
      if (norm.includes('FROM app_users')) {
        return [userExists ? [{ allowed_tenants: allowedTenants }] : [], []];
      }
      return [[], []];
    },
  };
}

const TOKEN = 'tok-abc';
const TENANT = 'tenant-1';

describe('resolveTenantIdFromToken', () => {
  it('returns null for a falsy token without hitting the DB', async () => {
    const db = fakeMasterDb({});
    expect(await resolveTenantIdFromToken(db as never, null)).toBeNull();
    expect(await resolveTenantIdFromToken(db as never, '')).toBeNull();
  });

  it('resolves a known token to its tenant id', async () => {
    const db = fakeMasterDb({ tokenToTenantId: { [TOKEN]: TENANT } });
    expect(await resolveTenantIdFromToken(db as never, TOKEN)).toBe(TENANT);
  });
});

describe('resolveTenantAccess', () => {
  it('authorizes a user whose allow-list contains the tenant', async () => {
    const db = fakeMasterDb({
      tokenToTenantId: { [TOKEN]: TENANT },
      allowedTenants: JSON.stringify([TENANT, 'other']),
    });
    const access = await resolveTenantAccess(db as never, TOKEN, 'user-1');
    expect(access).toEqual({ tenantId: TENANT, authorized: true, hasFullAccess: false });
  });

  it('denies a user whose allow-list excludes the tenant', async () => {
    const db = fakeMasterDb({
      tokenToTenantId: { [TOKEN]: TENANT },
      allowedTenants: JSON.stringify(['not-this']),
    });
    const access = await resolveTenantAccess(db as never, TOKEN, 'user-1');
    expect(access.authorized).toBe(false);
    expect(access.hasFullAccess).toBe(false);
  });

  it('authorizes a full-access user (null allow-list)', async () => {
    const db = fakeMasterDb({ tokenToTenantId: { [TOKEN]: TENANT }, allowedTenants: null });
    const access = await resolveTenantAccess(db as never, TOKEN, 'user-1');
    expect(access).toEqual({ tenantId: TENANT, authorized: true, hasFullAccess: true });
  });

  it('denies on a malformed allow-list (fail-closed)', async () => {
    const db = fakeMasterDb({
      tokenToTenantId: { [TOKEN]: TENANT },
      allowedTenants: '{corrupt',
    });
    const access = await resolveTenantAccess(db as never, TOKEN, 'user-1');
    expect(access.authorized).toBe(false);
  });

  it('denies when the user is unknown or inactive', async () => {
    const db = fakeMasterDb({
      tokenToTenantId: { [TOKEN]: TENANT },
      allowedTenants: JSON.stringify([TENANT]),
      userExists: false,
    });
    const access = await resolveTenantAccess(db as never, TOKEN, 'user-1');
    expect(access.authorized).toBe(false);
  });

  it('denies when no user id is supplied', async () => {
    const db = fakeMasterDb({ tokenToTenantId: { [TOKEN]: TENANT } });
    const access = await resolveTenantAccess(db as never, TOKEN, undefined);
    expect(access).toEqual({ tenantId: TENANT, authorized: false, hasFullAccess: false });
  });

  it('denies when the token does not resolve to a tenant', async () => {
    const db = fakeMasterDb({});
    const access = await resolveTenantAccess(db as never, 'unknown-token', 'user-1');
    expect(access).toEqual({ tenantId: null, authorized: false, hasFullAccess: false });
  });
});

// ─── 3. listAccessibleTenantTokens (fake master DB) ──────────────────────────

/**
 * Fake master DB for the token-listing seam. Routes the CREATE TABLE guard,
 * the app_users.allowed_tenants lookup, and the SELECT * FROM db_tokens query.
 */
function fakeListingDb(opts: {
  tokens?: Array<{ id: string; name: string }>;
  allowedTenants?: unknown;
  userExists?: boolean;
}): { db: unknown; createdTable: () => boolean } {
  const { tokens = [], allowedTenants = null, userExists = true } = opts;
  let tableCreated = false;
  return {
    createdTable: () => tableCreated,
    db: {
      async execute(sql: string, params: unknown[] = []) {
        const norm = String(sql).replace(/\s+/g, ' ').trim();
        if (norm.startsWith('CREATE TABLE')) {
          tableCreated = true;
          return [[], []];
        }
        if (norm.includes('FROM app_users')) {
          return [userExists ? [{ allowed_tenants: allowedTenants }] : [], []];
        }
        if (norm.includes('FROM db_tokens')) {
          return [tokens, []];
        }
        return [[], []];
      },
    },
  };
}

describe('listAccessibleTenantTokens', () => {
  const ALL = [
    { id: 't1', name: 'Alpha' },
    { id: 't2', name: 'Beta' },
  ];

  it('ensures the db_tokens table exists before querying', async () => {
    const { db, createdTable } = fakeListingDb({ tokens: ALL, allowedTenants: null });
    await listAccessibleTenantTokens(db as never, 'user-1');
    expect(createdTable()).toBe(true);
  });

  it('returns every token for a full-access user (null allow-list)', async () => {
    const { db } = fakeListingDb({ tokens: ALL, allowedTenants: null });
    const result = await listAccessibleTenantTokens(db as never, 'user-1');
    expect(result.fullAccess).toBe(true);
    expect(result.tokens).toEqual(ALL);
  });

  it('filters tokens to the allow-list for a restricted user', async () => {
    const { db } = fakeListingDb({
      tokens: ALL,
      allowedTenants: JSON.stringify(['t1']),
    });
    const result = await listAccessibleTenantTokens(db as never, 'user-1');
    expect(result.fullAccess).toBe(false);
    expect(result.tokens).toEqual([{ id: 't1', name: 'Alpha' }]);
  });

  it('returns no tokens for a malformed allow-list (fail-closed)', async () => {
    const { db } = fakeListingDb({ tokens: ALL, allowedTenants: '{corrupt' });
    const result = await listAccessibleTenantTokens(db as never, 'user-1');
    expect(result.fullAccess).toBe(false);
    expect(result.tokens).toEqual([]);
  });

  it('returns no tokens for an unknown or inactive user', async () => {
    const { db } = fakeListingDb({
      tokens: ALL,
      allowedTenants: JSON.stringify(['t1']),
      userExists: false,
    });
    const result = await listAccessibleTenantTokens(db as never, 'user-1');
    expect(result.fullAccess).toBe(false);
    expect(result.tokens).toEqual([]);
  });

  it('coerces numeric allow-list ids to match string token ids', async () => {
    const { db } = fakeListingDb({
      tokens: [{ id: '7', name: 'Seven' }],
      allowedTenants: [7],
    });
    const result = await listAccessibleTenantTokens(db as never, 'user-1');
    expect(result.tokens).toEqual([{ id: '7', name: 'Seven' }]);
  });
});
