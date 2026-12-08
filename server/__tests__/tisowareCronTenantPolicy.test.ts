/**
 * Nightly Tisoware import × tenant import policy.
 *
 * A department can switch the automatic import off (`tisoware_import_mode =
 * 'never'` in its own SystemSetting). Its employees are then left out of the
 * nightly run — unless they are also linked to a department that still
 * imports, because that department needs the absence.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

vi.mock('../utils/tisowareImport.js', () => ({
  executeTisowareImport: vi.fn(),
}));

import { executeTisowareImport } from '../utils/tisowareImport.js';
import { runNightlyTisowareImport } from '../utils/tisowareCron.js';

const IMPORT_RESULT = {
  imported: 3,
  skipped_existing: 0,
  resolved_conflicts: 0,
  unresolved_conflicts: 0,
  errors_count: 0,
};

interface MasterRoutes {
  /** Rows of the active-`Employee` query (payroll_id list). */
  employees: Array<{ payroll_id: string }>;
  /** Rows of the paused-tenants query (`tenant_id IN (…)`). */
  pausedPayrolls?: Array<{ payroll_id: string }>;
  /** Rows of the importing-tenants query (`tenant_id NOT IN (…)`). */
  activePayrolls?: Array<{ payroll_id: string }>;
  /** Rows of the `db_tokens` query. */
  tenants?: Array<{ id: string; name: string; token: string }>;
}

const createMasterPool = (routes: MasterRoutes): { pool: Pool; execute: ReturnType<typeof vi.fn> } => {
  const execute = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM db_tokens')) return [routes.tenants ?? [], []];
    if (sql.includes('FROM Employee WHERE is_active = 1')) return [routes.employees, []];
    if (sql.includes('eta.tenant_id NOT IN')) return [routes.activePayrolls ?? [], []];
    if (sql.includes('eta.tenant_id IN')) return [routes.pausedPayrolls ?? [], []];
    throw new Error(`unexpected query: ${sql}`);
  });

  return { pool: { execute } as unknown as Pool, execute };
};

const createTenantPool = (mode: string | null): Pool => ({
  execute: vi.fn().mockResolvedValue([mode === null ? [] : [{ value: mode }], []]),
} as unknown as Pool);

describe('runNightlyTisowareImport — tenant policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(executeTisowareImport).mockResolvedValue({ ...IMPORT_RESULT });
  });

  it('imports everyone when every department imports daily', async () => {
    const { pool } = createMasterPool({
      employees: [{ payroll_id: '1001' }, { payroll_id: '1002' }],
      tenants: [
        { id: 't-a', name: 'Klinik A', token: 'token-a' },
        { id: 't-b', name: 'Klinik B', token: 'token-b' },
      ],
    });

    const result = await runNightlyTisowareImport(pool, {
      getTenantDb: () => createTenantPool('daily'),
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      pool,
      ['1001', '1002'],
      expect.objectContaining({ resolveConflicts: true }),
    );
    expect(result.skipped).toBe(false);
  });

  it('leaves out employees of a paused department', async () => {
    const { pool } = createMasterPool({
      employees: [{ payroll_id: '1001' }, { payroll_id: '1002' }, { payroll_id: '1003' }],
      tenants: [{ id: 't-a', name: 'Klinik A', token: 'token-a' }],
      pausedPayrolls: [{ payroll_id: '1001' }],
      activePayrolls: [{ payroll_id: '1002' }],
    });

    await runNightlyTisowareImport(pool, {
      getTenantDb: () => createTenantPool('never'),
    });

    // 1001 is paused, 1002 imports via another department, 1003 has no tenant link.
    expect(executeTisowareImport).toHaveBeenCalledWith(
      pool,
      ['1002', '1003'],
      expect.objectContaining({ resolveConflicts: true }),
    );
  });

  it('keeps an employee who is also linked to an importing department', async () => {
    const { pool } = createMasterPool({
      employees: [{ payroll_id: '1001' }],
      tenants: [{ id: 't-a', name: 'Klinik A', token: 'token-a' }],
      pausedPayrolls: [{ payroll_id: '1001' }],
      activePayrolls: [{ payroll_id: '1001' }],
    });

    await runNightlyTisowareImport(pool, {
      getTenantDb: () => createTenantPool('never'),
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      pool,
      ['1001'],
      expect.objectContaining({ resolveConflicts: true }),
    );
  });

  it('skips the run when every employee belongs to a paused department', async () => {
    const { pool } = createMasterPool({
      employees: [{ payroll_id: '1001' }],
      tenants: [{ id: 't-a', name: 'Klinik A', token: 'token-a' }],
      pausedPayrolls: [{ payroll_id: '1001' }],
      activePayrolls: [],
    });

    const result = await runNightlyTisowareImport(pool, {
      getTenantDb: () => createTenantPool('never'),
    });

    expect(result).toEqual({ skipped: true, reason: 'all_imports_disabled' });
    expect(executeTisowareImport).not.toHaveBeenCalled();
  });

  it('keeps the import enabled when a tenant cannot be read', async () => {
    const { pool } = createMasterPool({
      employees: [{ payroll_id: '1001' }],
      tenants: [{ id: 't-a', name: 'Klinik A', token: 'token-a' }],
    });

    await runNightlyTisowareImport(pool, {
      getTenantDb: () => {
        throw new Error('connection refused');
      },
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      pool,
      ['1001'],
      expect.objectContaining({ resolveConflicts: true }),
    );
  });
});
