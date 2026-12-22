import { describe, expect, it, beforeEach, vi } from 'vitest';

// permissions.js imports the master pool (`db`) from index.js, which in turn
// imports express (not installed in this environment). Mock the index module
// before importing the unit under test. The functions under test take their DB
// as a parameter, so the stub never runs.
vi.mock('../index.js', () => ({ db: { execute: async () => [[], []] }, getTenantDb: () => ({}), removeTenantPool: () => {} }));

import { checkAdminPermission, clampPermissionsToGranter, loadPermissions, requirePermission, requireSuperAdmin, denySuperAdmin, listActiveAdminUserIdsForTenant } from '../utils/permissions.js';
import { db } from '../index.js';

/**
 * Mock master DB whose execute() returns the given rows. Mirrors the
 * `dbWith(rows)` pattern in tenantGroups.test.js.
 */
function dbWith(rows) {
  return { async execute() { return [rows, []]; } };
}

/** Stub DB whose execute() throws — simulates a transient master-DB error. */
function dbThatThrows(message = 'boom') {
  return { async execute() { throw new Error(message); } };
}

beforeEach(() => {
  // No super-admin env leaks across tests; the super-admin branch is exercised
  // explicitly below with a configured env.
  delete process.env.SUPER_ADMINS_EMAILS;
});

describe('can_release_plans — separate opt-in release right', () => {
  it('is not granted to an existing admin by default', () => {
    expect(loadPermissions({ role: 'admin', permissions: null }).can_release_plans).toBe(false);
    expect(loadPermissions({ role: 'admin', permissions: {} }).can_release_plans).toBe(false);
  });

  it('is granted only by an explicit permission or super-admin status', async () => {
    const admin = { email: 'a@x.de', role: 'admin', is_active: 1, permissions: JSON.stringify({ can_release_plans: true }) };
    await expect(checkAdminPermission(dbWith([admin]), 'u-1', 'can_release_plans'))
      .resolves.toEqual({ allowed: true, reason: 'checked' });

    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    await expect(checkAdminPermission(dbWith([{ ...admin, email: 'boss@x.de', permissions: null }]), 'u-1', 'can_release_plans'))
      .resolves.toEqual({ allowed: true, reason: 'super_admin' });
  });
});

describe('checkAdminPermission — DB-backed admin/permission resolution (S7 / F4)', () => {
  const USER_ID = 'u-1';

  it('denies when the user row is missing', async () => {
    const result = await checkAdminPermission(dbWith([]), USER_ID, 'can_edit_schedule');
    expect(result).toEqual({ allowed: false, reason: 'no_user' });
  });

  it('denies when the user is deactivated (is_active = 0)', async () => {
    // Regression for the F4 root cause: the OLD guard filtered `is_active = 1`
    // in the WHERE clause, so a deactivated user returned no row, the
    // permission lookup yielded null, and loadPermissions() fell back to
    // ALL_PERMISSIONS_TRUE — granting full access. Here the denial is explicit.
    const result = await checkAdminPermission(
      dbWith([{ email: 'a@x.de', role: 'admin', is_active: 0, permissions: null }]),
      USER_ID,
      'can_edit_schedule',
    );
    expect(result).toEqual({ allowed: false, reason: 'inactive' });
  });

  it('denies when the DB role is no longer admin (demotion)', async () => {
    // Regression for F4: role is read from the DB row, not the JWT, so a
    // demoted admin is denied even while their 24h JWT still says 'admin'.
    const result = await checkAdminPermission(
      dbWith([{ email: 'a@x.de', role: 'user', is_active: 1, permissions: null }]),
      USER_ID,
      'can_edit_schedule',
    );
    expect(result).toEqual({ allowed: false, reason: 'not_admin' });
  });

  it('denies when the admin lacks the requested permission', async () => {
    const result = await checkAdminPermission(
      dbWith([{
        email: 'a@x.de',
        role: 'admin',
        is_active: 1,
        permissions: JSON.stringify({ can_edit_schedule: false }),
      }]),
      USER_ID,
      'can_edit_schedule',
    );
    expect(result.allowed).toBe(false);
  });

  it('allows when the admin holds the requested permission', async () => {
    const result = await checkAdminPermission(
      dbWith([{
        email: 'a@x.de',
        role: 'admin',
        is_active: 1,
        permissions: JSON.stringify({ can_edit_schedule: true }),
      }]),
      USER_ID,
      'can_edit_schedule',
    );
    expect(result).toEqual({ allowed: true, reason: 'checked' });
  });

  it('treats an active admin with null/empty permissions as full-access (lockout-safe)', async () => {
    // The lockout-safe default still applies — but only to an ACTIVE admin row,
    // never to a missing/deactivated one (the F4 fix narrows the blast radius).
    const result = await checkAdminPermission(
      dbWith([{ email: 'a@x.de', role: 'admin', is_active: 1, permissions: null }]),
      USER_ID,
      'can_manage_system',
    );
    expect(result).toEqual({ allowed: true, reason: 'checked' });
  });

  it('bypasses for a configured super-admin email', async () => {
    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    const result = await checkAdminPermission(
      dbWith([{ email: 'boss@x.de', role: 'admin', is_active: 1, permissions: null }]),
      USER_ID,
      'can_manage_system',
    );
    expect(result).toEqual({ allowed: true, reason: 'super_admin' });
  });

  it('is fail-closed on a transient DB error', async () => {
    // A DB error during the permission lookup must deny, never allow.
    const result = await checkAdminPermission(dbThatThrows(), USER_ID, 'can_edit_schedule');
    expect(result).toEqual({ allowed: false, reason: 'error' });
  });
});

describe('requirePermission — thin HTTP adapter over checkAdminPermission', () => {
  /** Run the middleware with a stubbed master DB and a fake req. */
  async function runMiddleware(rows, req) {
    const prev = db.execute;
    db.execute = async () => [rows, []];
    const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let nextCalled = false;
    try {
      await requirePermission('can_edit_schedule')(req, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    return { res, nextCalled };
  }

  it('returns 401 when there is no authenticated user', async () => {
    const { res, nextCalled } = await runMiddleware([], {});
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('denies a deactivated admin with 403 (closes the fail-open lockout bug)', async () => {
    // The OLD middleware filtered `is_active = 1` in SQL; a deactivated admin
    // returned no row → null permissions → ALL_PERMISSIONS_TRUE → granted.
    // Now the decision routes through checkAdminPermission, which denies.
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'a@x.de', role: 'admin', is_active: 0, permissions: null }],
      { user: { sub: 'u-1', email: 'a@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('grants an active admin holding the permission', async () => {
    const { nextCalled } = await runMiddleware(
      [{ email: 'a@x.de', role: 'admin', is_active: 1, permissions: JSON.stringify({ can_edit_schedule: true }) }],
      { user: { sub: 'u-1', email: 'a@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(true);
  });

  it('returns 500 on a DB error (fail-closed)', async () => {
    const prev = db.execute;
    db.execute = async () => { throw new Error('boom'); };
    const res = { statusCode: 0, status(c) { this.statusCode = c; return this; }, json() { return this; } };
    let nextCalled = false;
    try {
      await requirePermission('can_edit_schedule')({ user: { sub: 'u-1', email: 'a@x.de', role: 'admin' } }, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(500);
  });
});

describe('requireSuperAdmin — super-admin-only gate (Tisoware / master DB dump)', () => {
  /** Run the middleware with a stubbed master DB and a fake req. */
  async function runMiddleware(rows, req) {
    const prev = db.execute;
    db.execute = async () => [rows, []];
    const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let nextCalled = false;
    try {
      await requireSuperAdmin()(req, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    return { res, nextCalled };
  }

  it('returns 401 when there is no authenticated user', async () => {
    const { res, nextCalled } = await runMiddleware([], {});
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('denies an active admin holding can_manage_system (not a super-admin)', async () => {
    // Regression: these endpoints used to be gated on can_manage_system, which
    // any system admin had. They must now be super-admin-only.
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'a@x.de', role: 'admin', is_active: 1, permissions: JSON.stringify({ can_manage_system: true }) }],
      { user: { sub: 'u-1', email: 'a@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('denies a deactivated super-admin (is_active = 0)', async () => {
    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'boss@x.de', role: 'admin', is_active: 0, permissions: null }],
      { user: { sub: 'u-1', email: 'boss@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('grants an active configured super-admin', async () => {
    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    const { nextCalled } = await runMiddleware(
      [{ email: 'boss@x.de', role: 'admin', is_active: 1, permissions: null }],
      { user: { sub: 'u-1', email: 'boss@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(true);
  });

  it('returns 500 on a DB error (fail-closed)', async () => {
    const prev = db.execute;
    db.execute = async () => { throw new Error('boom'); };
    const res = { statusCode: 0, status(c) { this.statusCode = c; return this; }, json() { return this; } };
    let nextCalled = false;
    try {
      await requireSuperAdmin()({ user: { sub: 'u-1', email: 'boss@x.de', role: 'admin' } }, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(500);
  });
});

describe('clampPermissionsToGranter — granter cannot grant what they lack (F1/F2/F3)', () => {
  it('force-revokes every key the granter lacks, even if incoming sets it true', () => {
    const granterPerms = {
      can_manage_users: true,
      can_manage_system: false,
      can_edit_schedule: false,
    };
    const incoming = {
      can_manage_users: true,
      can_manage_system: true, // attempted escalation
      can_edit_schedule: true, // attempted escalation
    };
    const result = clampPermissionsToGranter(incoming, granterPerms);
    expect(result.can_manage_users).toBe(true); // granter has it → honored
    expect(result.can_manage_system).toBe(false); // granter lacks → revoked
    expect(result.can_edit_schedule).toBe(false); // granter lacks → revoked
  });

  it('honors an explicit revocation of a key the granter has', () => {
    const granterPerms = { can_manage_users: true, can_manage_system: true };
    const incoming = { can_manage_users: false };
    const result = clampPermissionsToGranter(incoming, granterPerms);
    expect(result.can_manage_users).toBe(false);
  });

  it('defaults keys absent from incoming to true (only granter-lacking → false)', () => {
    const granterPerms = { can_manage_system: false };
    const result = clampPermissionsToGranter({}, granterPerms);
    expect(result.can_manage_system).toBe(false);
    // A key the granter has and the client omitted stays true (default-allow).
    expect(result.can_manage_users).toBe(true);
  });

  it('preserves a full-access granter (no key revoked)', () => {
    const granterPerms = {}; // no key is false → granter has everything
    const incoming = { can_manage_system: true };
    const result = clampPermissionsToGranter(incoming, granterPerms);
    expect(result.can_manage_system).toBe(true);
  });
});

describe('denySuperAdmin — gate that excludes super-admins (2FA disable)', () => {
  /** Run the middleware with a stubbed master DB and a fake req. */
  async function runMiddleware(rows, req) {
    const prev = db.execute;
    db.execute = async () => [rows, []];
    const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let nextCalled = false;
    try {
      await denySuperAdmin()(req, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    return { res, nextCalled };
  }

  it('returns 401 when there is no authenticated user', async () => {
    const { res, nextCalled } = await runMiddleware([], {});
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(401);
  });

  it('allows an active, non-super-admin admin', async () => {
    const { nextCalled } = await runMiddleware(
      [{ email: 'admin@x.de', role: 'admin', is_active: 1, permissions: null }],
      { user: { sub: 'u-1', email: 'admin@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(true);
  });

  it('allows a normal user (only super-admins are excluded)', async () => {
    const { nextCalled } = await runMiddleware(
      [{ email: 'user@x.de', role: 'user', is_active: 1, permissions: null }],
      { user: { sub: 'u-1', email: 'user@x.de', role: 'user' } },
    );
    expect(nextCalled).toBe(true);
  });

  it('denies an active super-admin with an explanatory message', async () => {
    // Super-admins must always present the second factor, so they may not
    // switch 2FA off — that would cancel the requirement itself.
    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'boss@x.de', role: 'admin', is_active: 1, permissions: null }],
      { user: { sub: 'u-1', email: 'boss@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toContain('Super-Administratoren');
  });

  it('reads the email from the DB, not the JWT, so a stale token cannot pass', async () => {
    // The token still carries the old non-super address while the DB row shows
    // the account was promoted to super-admin.
    process.env.SUPER_ADMINS_EMAILS = 'boss@x.de';
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'boss@x.de', role: 'admin', is_active: 1, permissions: null }],
      { user: { sub: 'u-1', email: 'someone-else@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('denies a deactivated account rather than passing on a live token', async () => {
    const { res, nextCalled } = await runMiddleware(
      [{ email: 'admin@x.de', role: 'admin', is_active: 0, permissions: null }],
      { user: { sub: 'u-1', email: 'admin@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('denies an unknown account', async () => {
    const { res, nextCalled } = await runMiddleware(
      [],
      { user: { sub: 'u-ghost', email: 'ghost@x.de', role: 'admin' } },
    );
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(403);
  });

  it('returns 500 on a DB error (fail-closed)', async () => {
    const prev = db.execute;
    db.execute = async () => { throw new Error('boom'); };
    const res = { statusCode: 0, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let nextCalled = false;
    try {
      await denySuperAdmin()({ user: { sub: 'u-1', email: 'a@x.de' } }, res, () => { nextCalled = true; });
    } finally {
      db.execute = prev;
    }
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(500);
  });
});

describe('listActiveAdminUserIdsForTenant — push recipient resolution', () => {
  const TENANT = 'tenant-1';

  it('returns admins that hold the permission and may access the tenant', async () => {
    const rows = [
      { id: 'a1', email: 'a1@x.de', role: 'admin', permissions: null, allowed_tenants: null },
      { id: 'a2', email: 'a2@x.de', role: 'admin', permissions: null, allowed_tenants: JSON.stringify([TENANT]) },
      { id: 'a3', email: 'a3@x.de', role: 'admin', permissions: null, allowed_tenants: JSON.stringify(['other']) },
    ];

    await expect(listActiveAdminUserIdsForTenant(dbWith(rows), TENANT, 'can_approve_wishes'))
      .resolves.toEqual(['a1', 'a2']);
  });

  it('excludes admins that explicitly denied the permission', async () => {
    const rows = [
      { id: 'a1', email: 'a1@x.de', role: 'admin', permissions: JSON.stringify({ can_approve_wishes: false }), allowed_tenants: null },
      { id: 'a2', email: 'a2@x.de', role: 'admin', permissions: JSON.stringify({ can_approve_wishes: true }), allowed_tenants: null },
    ];

    await expect(listActiveAdminUserIdsForTenant(dbWith(rows), TENANT, 'can_approve_wishes'))
      .resolves.toEqual(['a2']);
  });

  it('returns an empty list when no admin qualifies', async () => {
    await expect(listActiveAdminUserIdsForTenant(dbWith([]), TENANT, 'can_approve_absence'))
      .resolves.toEqual([]);
  });
});
