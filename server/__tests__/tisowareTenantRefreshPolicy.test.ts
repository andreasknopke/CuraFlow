/**
 * On-demand Tisoware refresh × tenant import policy.
 *
 * The absence module refreshes on open, so a department that switched the
 * automatic import off must not be refreshed on demand either.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

vi.mock('../utils/tisowareImport.js', () => ({
  executeTisowareImport: vi.fn(),
}));

import { executeTisowareImport } from '../utils/tisowareImport.js';
import {
  createTisowareRefreshStore,
  refreshTenantTisowareAbsences,
} from '../utils/tisowareTenantRefresh.js';

const TENANT_ID = 'tenant-1';

const createMasterPool = (payrollIds: Array<{ payroll_id: string }>): Pool => ({
  execute: vi.fn().mockResolvedValue([payrollIds, []]),
} as unknown as Pool);

const createTenantPool = (mode: string | null): Pool => ({
  execute: vi.fn().mockResolvedValue([mode === null ? [] : [{ value: mode }], []]),
} as unknown as Pool);

describe('refreshTenantTisowareAbsences — import policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(executeTisowareImport).mockResolvedValue({
      imported: 1,
      skipped_existing: 0,
      resolved_conflicts: 0,
      unresolved_conflicts: 0,
      errors_count: 0,
    });
  });

  it('skips when the department switched the import off', async () => {
    const result = await refreshTenantTisowareAbsences({
      db: createMasterPool([{ payroll_id: '1001' }]),
      tenantDb: createTenantPool('never'),
      tenantId: TENANT_ID,
      store: createTisowareRefreshStore(),
    });

    expect(result).toEqual({ skipped: true, reason: 'import_disabled' });
    expect(executeTisowareImport).not.toHaveBeenCalled();
  });

  it('refreshes when the department imports daily', async () => {
    const result = await refreshTenantTisowareAbsences({
      db: createMasterPool([{ payroll_id: '1001' }]),
      tenantDb: createTenantPool('daily'),
      tenantId: TENANT_ID,
      store: createTisowareRefreshStore(),
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      expect.anything(),
      ['1001'],
      expect.objectContaining({ resolveConflicts: true }),
    );
    expect(result.skipped).toBe(false);
  });

  it('refreshes when the tenant setting is missing (default daily)', async () => {
    const result = await refreshTenantTisowareAbsences({
      db: createMasterPool([{ payroll_id: '1001' }]),
      tenantDb: createTenantPool(null),
      tenantId: TENANT_ID,
      store: createTisowareRefreshStore(),
    });

    expect(result.skipped).toBe(false);
  });
});
