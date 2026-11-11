/**
 * Authorization tests for the destructive admin tool actions.
 *
 * `POST /api/admin/tools` used to sit above the router-wide guards with only an
 * inline JWT check, so any authenticated user reached `wipe_database`,
 * `repair`, `export_mysql_as_json` and the db-token minting actions. It is now
 * on the shared `authMiddleware` + `requirePermission('can_manage_system')`
 * chain, and the data-destroying actions additionally require a configured
 * super-admin.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { dbMock } = vi.hoisted(() => ({ dbMock: { execute: vi.fn() } }));

vi.mock('../index.js', () => ({
  db: dbMock,
  removeTenantPool: vi.fn(),
}));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Record<string, unknown>, res: unknown, next: () => void) => {
    req.user = (req as { testUser?: unknown }).testUser;
    next();
  },
}));

vi.mock('../utils/masterMigrations.js', () => ({ runMasterMigrations: vi.fn() }));
vi.mock('../utils/auditLog.js', () => ({ writeAuditLog: vi.fn() }));
vi.mock('../utils/auditEvents.js', () => ({ logAdminAction: vi.fn() }));
vi.mock('../utils/schema.js', () => ({
  isValidIdentifier: vi.fn(() => true),
  clearColumnsCache: vi.fn(),
}));
vi.mock('../utils/wishReminder.js', () => ({ checkAndSendWishReminders: vi.fn() }));
vi.mock('../utils/tenantMigrations.js', () => ({ runTenantMigrations: vi.fn() }));
vi.mock('../utils/mysqlConfig.js', () => ({ resolveMasterDbConfig: vi.fn(() => ({})) }));
vi.mock('../scripts/seed-runtime-shared.js', () => ({ ensureTenantBaseTables: vi.fn() }));

const { default: adminRouter } = await import('../routes/admin.js');

type Layer = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: (...args: unknown[]) => unknown }[] };
};

const ADMIN = {
  id: 'admin-1',
  sub: 'admin-1',
  email: 'admin@example.com',
  role: 'admin',
  is_active: 1,
  permissions: null,
  allowed_tenants: null,
};

interface CallOptions {
  user?: Record<string, unknown> | null;
  body?: Record<string, unknown>;
  /** Row returned for the actor's master-DB lookup. */
  actorRow?: Record<string, unknown> | null;
}

async function callTools({ user = ADMIN, body = {}, actorRow }: CallOptions) {
  const stack = (adminRouter as unknown as { stack: Layer[] }).stack;
  const layer = stack.find((entry) => entry.route?.path === '/tools' && entry.route.methods.post);
  if (!layer?.route) throw new Error('POST /tools handler not found');

  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      res.body = payload;
      return res;
    },
  };

  const req: Record<string, unknown> = {
    body,
    params: {},
    headers: {},
    query: {},
    testUser: user,
    db: dbMock,
  };

  const row = actorRow === undefined ? ADMIN : actorRow;
  dbMock.execute.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT email, role, is_active, permissions')) {
      return [row ? [row] : [], []];
    }
    if (sql.includes('SELECT email, is_active')) {
      return [row ? [{ email: row.email, is_active: row.is_active }] : [], []];
    }
    return [{}, []];
  });

  for (const handler of layer.route.stack) {
    let advanced = false;
    await handler.handle(req, res, () => {
      advanced = true;
    });
    if (!advanced) return res;
  }
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.SUPER_ADMINS_EMAILS = 'root@example.com';
});

describe('POST /api/admin/tools', () => {
  it('denies an anonymous caller', async () => {
    const res = await callTools({ user: null });

    expect(res.statusCode).toBe(401);
  });

  it('denies a non-admin user', async () => {
    const res = await callTools({
      user: { ...ADMIN, role: 'user' },
      actorRow: { ...ADMIN, role: 'user' },
    });

    expect(res.statusCode).toBe(403);
  });

  it('denies an admin whose can_manage_system permission is revoked', async () => {
    const res = await callTools({
      actorRow: { ...ADMIN, permissions: JSON.stringify({ can_manage_system: false }) },
      body: { action: 'wipe_database' },
    });

    expect(res.statusCode).toBe(403);
  });

  it('denies a deactivated admin', async () => {
    const res = await callTools({
      actorRow: { ...ADMIN, is_active: 0 },
      body: { action: 'wipe_database' },
    });

    expect(res.statusCode).toBe(403);
  });

  it.each(['wipe_database', 'repair', 'export_mysql_as_json', 'generate_db_token', 'encrypt_db_token'])(
    'reserves %s to a super-admin',
    async (action) => {
      const res = await callTools({ body: { action } });

      expect(res.statusCode).toBe(403);
      expect(res.body).toMatchObject({ error: expect.stringContaining('Super-Administratoren') });
    },
  );

  it('lets a configured super-admin past the super-admin gate', async () => {
    const res = await callTools({
      user: { ...ADMIN, email: 'root@example.com' },
      actorRow: { ...ADMIN, email: 'root@example.com' },
      body: { action: 'wipe_database' },
    });

    // The action itself is not exercised here — only the gate.
    expect(res.body).not.toMatchObject({ error: expect.stringContaining('Super-Administratoren') });
  });
});
