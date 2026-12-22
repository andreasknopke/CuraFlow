/**
 * Unit tests for the session and user-administration hardening in
 * `routes/auth.ts`.
 *
 * Two regressions are pinned here:
 *  - a bearer token must stop working when the account is deactivated or its
 *    password changes (`token_version`), and a pending-2FA token is not a
 *    session at all;
 *  - `PATCH /users/:userId` must not let an admin rewrite their own role or
 *    permissions, and must not let a tenant-restricted admin widen a target's
 *    tenant scope beyond their own.
 *
 * No database: a fake master pool answers the handful of queries the handlers
 * issue, and the route handler is invoked directly from the Express router.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const { dbMock } = vi.hoisted(() => ({
  dbMock: { execute: vi.fn() },
}));

vi.mock('../index.js', () => ({
  db: dbMock,
  getTenantDb: vi.fn(),
}));

vi.mock('../utils/realtime.js', () => ({
  broadcastUserEvent: vi.fn(),
  buildRealtimeScope: vi.fn(),
  registerRealtimeClient: vi.fn(),
}));

vi.mock('../utils/auditEvents.js', () => ({
  logAuthEvent: vi.fn(),
  logPermissionChange: vi.fn(),
  logPersonalDataDeletion: vi.fn(),
  requestContext: vi.fn(() => ({})),
}));

vi.mock('../utils/auditLog.js', () => ({
  writeAuditLog: vi.fn(),
}));

vi.mock('../utils/tenantGroups.js', () => ({
  loadUserGroupContext: vi.fn(async () => null),
  listUserGroups: vi.fn(async () => []),
}));

const JWT_SECRET = 'test-secret-for-session-hardening';
process.env.JWT_SECRET = JWT_SECRET;

// Imported after the secret is set: `auth.ts` captures it at module load.
const { invalidateSessionState, authenticateSession, default: router } =
  await import('../routes/auth.js');

type Row = Record<string, unknown>;

interface DbQuestions {
  /** Row returned by the session-state query and the admin-permission query. */
  actor: Row;
  /** Row returned by `loadManageableTarget`. */
  target?: Row;
  /** Raw `allowed_tenants` value of the acting admin. */
  granterTenants?: unknown;
  /** Throws instead of answering, to exercise the fail-closed path. */
  fail?: boolean;
}

function installDb({ actor, target, granterTenants = null, fail = false }: DbQuestions) {
  dbMock.execute.mockImplementation(async (sql: string) => {
    if (fail) throw new Error('master DB unavailable');
    if (sql.includes('SELECT is_active, token_version')) {
      return [[{ is_active: actor.is_active, token_version: actor.token_version ?? 0 }], []];
    }
    if (sql.includes('SELECT email, role, is_active, permissions')) {
      return [[actor], []];
    }
    if (sql.includes('SELECT allowed_tenants FROM app_users')) {
      return [[{ allowed_tenants: granterTenants }], []];
    }
    if (sql.includes('SELECT id, email, role, allowed_tenants FROM app_users')) {
      return [target ? [target] : [], []];
    }
    if (sql.includes('SELECT role, permissions, is_active FROM app_users')) {
      return [[{ role: 'user', permissions: null, is_active: 1 }], []];
    }
    if (sql.includes('SELECT * FROM app_users')) {
      return [[{ ...(target ?? actor), id: target?.id ?? actor.id }], []];
    }
    return [{}, []];
  });
}

function signToken(payload: Row, options: { expiresIn?: string } = {}): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: options.expiresIn ?? '1h' });
}

const ACTOR = {
  id: 'admin-1',
  email: 'admin@example.com',
  role: 'admin',
  is_active: 1,
  token_version: 0,
  permissions: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  invalidateSessionState(String(ACTOR.id));
  invalidateSessionState('target-1');
  delete process.env.SUPER_ADMINS_EMAILS;
});

describe('authenticateSession', () => {
  it('rejects a missing token', async () => {
    await expect(authenticateSession(undefined)).resolves.toMatchObject({ ok: false, status: 401 });
  });

  it('rejects a token with a bad signature', async () => {
    const token = jwt.sign({ sub: ACTOR.id }, 'a-different-secret');
    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: false, status: 401 });
  });

  it('does not treat a pending 2FA token as a session', async () => {
    installDb({ actor: ACTOR });
    const token = signToken({ sub: ACTOR.id, twofactor_pending: true });

    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: false, status: 401 });
    expect(dbMock.execute).not.toHaveBeenCalled();
  });

  it('rejects the token of a deactivated account', async () => {
    installDb({ actor: { ...ACTOR, is_active: 0 } });
    const token = signToken({ sub: ACTOR.id, tv: 0 });

    const result = await authenticateSession(token);
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(result).toMatchObject({ error: expect.stringContaining('deaktiviert') });
  });

  it('rejects a token issued before the last password change', async () => {
    installDb({ actor: { ...ACTOR, token_version: 3 } });
    const token = signToken({ sub: ACTOR.id, tv: 2 });

    const result = await authenticateSession(token);
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(result).toMatchObject({ error: expect.stringContaining('Sitzung abgelaufen') });
  });

  it('accepts a token whose version matches the account', async () => {
    installDb({ actor: { ...ACTOR, token_version: 3 } });
    const token = signToken({ sub: ACTOR.id, tv: 3 });

    await expect(authenticateSession(token)).resolves.toMatchObject({
      ok: true,
      payload: { sub: ACTOR.id },
    });
  });

  it('fails closed when the revocation lookup errors', async () => {
    installDb({ actor: ACTOR, fail: true });
    const token = signToken({ sub: ACTOR.id, tv: 0 });

    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: false, status: 503 });
  });

  it('caches state and re-reads it after invalidation', async () => {
    installDb({ actor: ACTOR });
    const token = signToken({ sub: ACTOR.id, tv: 0 });
    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: true });

    // Deactivation is invisible until the cache entry is dropped.
    installDb({ actor: { ...ACTOR, is_active: 0 } });
    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: true });

    invalidateSessionState(String(ACTOR.id));
    await expect(authenticateSession(token)).resolves.toMatchObject({ ok: false, status: 401 });
  });
});

type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
};

function routeHandler(path: string, method: 'patch') {
  const stack = (router as unknown as { stack: Layer[] }).stack;
  const layer = stack.find((entry) => entry.route?.path === path && entry.route.methods[method]);
  if (!layer?.route) throw new Error(`${method.toUpperCase()} ${path} handler not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle as (
    req: unknown,
    res: unknown,
    next: unknown,
  ) => Promise<void>;
}

function patchUserHandler() {
  return routeHandler('/users/:userId', 'patch');
}

function fakeRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

async function patchUser(data: Row, actorPayload: Row = { sub: ACTOR.id, role: 'admin' }) {
  const res = fakeRes();
  const req = {
    params: { userId: 'target-1' },
    body: { data },
    headers: {},
    query: {},
    user: actorPayload,
  };
  await patchUserHandler()(req, res, vi.fn());
  return res;
}

const TARGET = {
  id: 'target-1',
  email: 'target@example.com',
  role: 'user',
  allowed_tenants: '["tenant-a"]',
};

describe('PATCH /users/:userId', () => {
  it('refuses to change the actor\'s own role', async () => {
    installDb({ actor: ACTOR, target: { ...TARGET, id: ACTOR.id }, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ role: 'user' });

    expect(res.statusCode).toBe(403);
    expect(dbMock.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE app_users'))).toBe(false);
  });

  it('refuses to change the actor\'s own permissions', async () => {
    installDb({ actor: ACTOR, target: { ...TARGET, id: ACTOR.id }, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ permissions: { can_manage_system: true } });

    expect(res.statusCode).toBe(403);
  });

  it('refuses to hand out a tenant outside the actor\'s scope', async () => {
    installDb({ actor: ACTOR, target: TARGET, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ allowed_tenants: ['tenant-a', 'tenant-b'] });

    expect(res.statusCode).toBe(403);
    expect(dbMock.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE app_users'))).toBe(false);
  });

  it('refuses an empty tenant grant, which would mean full access', async () => {
    installDb({ actor: ACTOR, target: TARGET, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ allowed_tenants: [] });

    expect(res.statusCode).toBe(422);
  });

  it('refuses to touch a target outside the actor\'s tenant scope', async () => {
    installDb({
      actor: ACTOR,
      target: { ...TARGET, allowed_tenants: '["tenant-z"]' },
      granterTenants: '["tenant-a"]',
    });

    const res = await patchUser({ full_name: 'Renamed' });

    expect(res.statusCode).toBe(403);
  });

  it('refuses to touch a super-admin account', async () => {
    process.env.SUPER_ADMINS_EMAILS = 'root@example.com';
    installDb({
      actor: ACTOR,
      target: { ...TARGET, email: 'root@example.com' },
      granterTenants: null,
    });

    const res = await patchUser({ full_name: 'Renamed' });

    expect(res.statusCode).toBe(403);
  });

  it('returns 404 for an unknown target', async () => {
    installDb({ actor: ACTOR, target: undefined, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ full_name: 'Renamed' });

    expect(res.statusCode).toBe(404);
  });

  it('does not grant plan-release permission when the granter disappears during promotion', async () => {
    installDb({
      actor: { ...ACTOR, is_active: 0 },
      target: TARGET,
      granterTenants: '["tenant-a"]',
    });

    const res = await patchUser({ role: 'admin' });

    expect(res.statusCode).toBe(200);
    const update = dbMock.execute.mock.calls.find(([sql]) => String(sql).includes('UPDATE app_users'));
    const permissions = update?.[1].find((value) => typeof value === 'string' && value.includes('can_release_plans'));
    expect(JSON.parse(String(permissions)).can_release_plans).toBe(false);
  });

  it('applies an in-scope field update', async () => {
    installDb({ actor: ACTOR, target: TARGET, granterTenants: '["tenant-a"]' });

    const res = await patchUser({ full_name: 'Renamed' });

    expect(res.statusCode).toBe(200);
    const update = dbMock.execute.mock.calls.find(([sql]) => String(sql).includes('UPDATE app_users'));
    expect(update?.[1]).toEqual(['Renamed', 'target-1']);
  });
});

async function patchMe(data: Row) {
  const res = fakeRes();
  const req = {
    params: {},
    body: { data },
    headers: {},
    query: {},
    user: { sub: ACTOR.id, role: 'admin' },
  };
  await routeHandler('/me', 'patch')(req, res, vi.fn());
  return res;
}

describe('PATCH /me', () => {
  it('persists the Mitarbeiterplan chip label on the profile', async () => {
    installDb({ actor: { ...ACTOR, staff_plan_chip_label_mode: 'abbreviation' } });

    const res = await patchMe({ staff_plan_chip_label_mode: 'timeslot' });

    expect(res.statusCode).toBe(200);
    const update = dbMock.execute.mock.calls.find(([sql]) => String(sql).includes('UPDATE app_users'));
    expect(String(update?.[0])).toContain('`staff_plan_chip_label_mode` = ?');
    expect(update?.[1]).toEqual(['timeslot', ACTOR.id]);
  });

  it('rejects an unknown chip label without writing', async () => {
    installDb({ actor: ACTOR });

    const res = await patchMe({ staff_plan_chip_label_mode: 'duration' });

    expect(res.statusCode).toBe(400);
    expect(dbMock.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE app_users'))).toBe(false);
  });

  it('stores the per-page view state as JSON', async () => {
    installDb({ actor: ACTOR });

    const res = await patchMe({ view_preferences: { staffPlan: { granularity: 'month' } } });

    expect(res.statusCode).toBe(200);
    const update = dbMock.execute.mock.calls.find(([sql]) => String(sql).includes('UPDATE app_users'));
    expect(update?.[1]).toEqual([JSON.stringify({ staffPlan: { granularity: 'month' } }), ACTOR.id]);
  });

  it('rejects a view state for an unknown page without writing', async () => {
    installDb({ actor: ACTOR });

    const res = await patchMe({ view_preferences: { dashboard: { tab: 'x' } } });

    expect(res.statusCode).toBe(400);
    expect(dbMock.execute.mock.calls.some(([sql]) => String(sql).includes('UPDATE app_users'))).toBe(false);
  });
});

function postHandler(path: string) {
  const stack = (router as unknown as { stack: Layer[] }).stack;
  const layer = stack.find((entry) => entry.route?.path === path && entry.route.methods.post);
  if (!layer?.route) throw new Error(`POST ${path} handler not found`);
  return layer.route.stack[layer.route.stack.length - 1].handle as (
    req: unknown,
    res: unknown,
    next: unknown,
  ) => Promise<void>;
}

async function post2faSetup(body: Row) {
  const res = fakeRes();
  const req = {
    params: {},
    body,
    headers: {},
    query: {},
    user: { sub: 'target-1', email: 'target@example.com' },
  };
  await postHandler('/2fa/setup')(req, res, vi.fn());
  return res;
}

describe('POST /2fa/setup', () => {  it('requires the current code before re-binding an enabled factor', async () => {
    dbMock.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('totp_enabled')) return [[{ totp_enabled: 1 }], []];
      return [{}, []];
    });

    const res = await post2faSetup({});

    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ requiresCurrentCode: true });
    // Only the "is a factor already enabled?" probe may run — nothing writes.
    const statements = dbMock.execute.mock.calls.map(([sql]) => String(sql));
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('totp_enabled');
  });

  it('rejects a wrong current code', async () => {
    dbMock.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('totp_enabled')) return [[{ totp_enabled: 1 }], []];
      if (sql.includes('SELECT totp_secret')) {
        return [[{ totp_secret: null, totp_last_step: null, totp_failed_attempts: 0, totp_locked_until: null }], []];
      }
      return [{}, []];
    });

    const res = await post2faSetup({ code: '123456' });

    expect(res.statusCode).toBe(401);
  });

  it('sets up a first factor without a code', async () => {
    dbMock.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('totp_enabled')) return [[{ totp_enabled: 0 }], []];
      return [{}, []];
    });

    const res = await post2faSetup({});

    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ data: { secret: expect.any(String), otpauthUri: expect.any(String) } });
  });
});

describe('POST /change-password', () => {
  const OLD_PASSWORD = 'Alte-Passwort-1!';
  const NEW_PASSWORD = 'Neue-Passwort-2!';

  async function changePassword(tokenVersion = 4) {
    const passwordHash = await bcrypt.hash(OLD_PASSWORD, 12);
    dbMock.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SET password_hash')) return [{}, []];
      if (sql.includes('SELECT token_version FROM app_users')) {
        return [[{ token_version: tokenVersion + 1 }], []];
      }
      if (sql.includes('SELECT * FROM app_users')) {
        return [[{ id: 'target-1', password_hash: passwordHash, token_version: tokenVersion }], []];
      }
      return [{}, []];
    });

    const res = fakeRes();
    const req = {
      params: {},
      body: { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
      headers: {},
      query: {},
      user: { sub: 'target-1', email: 'target@example.com', role: 'admin', doctor_id: null, tv: tokenVersion },
    };
    await postHandler('/change-password')(req, res, vi.fn());
    return res;
  }

  it('revokes the old session and returns a usable replacement', async () => {
    const res = await changePassword(4);

    expect(res.statusCode).toBe(200);
    const token = (res.body as { token?: string }).token;
    expect(typeof token).toBe('string');

    installDb({ actor: { ...ACTOR, id: 'target-1', token_version: 5 } });
    await expect(authenticateSession(token)).resolves.toMatchObject({
      ok: true,
      payload: { sub: 'target-1', tv: 5 },
    });
  });

  it('rejects a wrong current password without changing the session generation', async () => {
    const passwordHash = await bcrypt.hash(OLD_PASSWORD, 12);
    dbMock.execute.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT * FROM app_users')) {
        return [[{ id: 'target-1', password_hash: passwordHash, token_version: 4 }], []];
      }
      return [{}, []];
    });

    const res = fakeRes();
    await postHandler('/change-password')({
      params: {},
      body: { currentPassword: 'falsch', newPassword: NEW_PASSWORD },
      headers: {},
      query: {},
      user: { sub: 'target-1' },
    }, res, vi.fn());

    expect(res.statusCode).toBe(401);
    expect(dbMock.execute.mock.calls.some(([sql]) => String(sql).includes('token_version = token_version + 1'))).toBe(false);
  });
});
