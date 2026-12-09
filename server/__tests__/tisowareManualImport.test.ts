/**
 * Manual Tisoware import — employee selection and explicit period.
 *
 * The planner dialog may import one, several or all employees for a year, the
 * current month or a custom range. The tenant scope stays unchanged: selected
 * IDs are resolved through `EmployeeTenantAssignment`.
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

const IMPORT_RESULT = {
  imported: 5,
  skipped_existing: 1,
  resolved_conflicts: 0,
  unresolved_conflicts: 0,
  errors_count: 0,
};

interface MockDb {
  pool: Pool;
  execute: ReturnType<typeof vi.fn>;
}

const createSelectionDb = (payrollIds: Array<string | null>): MockDb => {
  const execute = vi.fn(async () => [[
    ...payrollIds.map((payroll_id) => ({ payroll_id })),
  ], []]);
  return { pool: { execute } as unknown as Pool, execute };
};

describe('refreshTenantTisowareAbsences — manual import', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(executeTisowareImport).mockResolvedValue({ ...IMPORT_RESULT });
    delete process.env.TISOWARE_REFRESH_COOLDOWN_SECONDS;
  });

  it('imports the selected employees only', async () => {
    const db = createSelectionDb(['1001', '1002']);

    const result = await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: ['doc-1', 'doc-2'],
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('eta.tenant_doctor_id IN (?, ?)'),
      [TENANT_ID, 'doc-1', 'doc-2'],
    );
    expect(executeTisowareImport).toHaveBeenCalledWith(
      db.pool,
      ['1001', '1002'],
      expect.objectContaining({ resolveConflicts: true }),
    );
    expect(result).toMatchObject({
      skipped: false,
      scope: 'selection',
      doctorId: null,
      employees: 2,
    });
  });

  it('converts the ISO period into the Tisoware YYYYMMDD format', async () => {
    const db = createSelectionDb(['1001']);

    await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: ['doc-1'],
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      db.pool,
      ['1001'],
      expect.objectContaining({ dateFrom: '20260101', dateTo: '20261231' }),
    );
  });

  it('passes an open-ended period through unchanged', async () => {
    const db = createSelectionDb(['1001']);

    await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: ['doc-1'],
      dateFrom: '2026-03-01',
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      db.pool,
      ['1001'],
      expect.objectContaining({ dateFrom: '20260301', dateTo: undefined }),
    );
  });

  it('skips when none of the selected employees is linked', async () => {
    const db = createSelectionDb([]);

    const result = await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: ['doc-unknown'],
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(result.skipped).toBe(true);
    expect(result).toMatchObject({ reason: 'no_payroll_id' });
    expect(executeTisowareImport).not.toHaveBeenCalled();
  });

  it('treats an empty selection as "all linked employees"', async () => {
    const db = createSelectionDb(['1001', '1002', '1003']);

    const result = await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: [],
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(db.execute).toHaveBeenCalledWith(
      expect.stringContaining('WHERE eta.tenant_id = ?'),
      [TENANT_ID],
    );
    expect(result).toMatchObject({ skipped: false, scope: 'all', employees: 3 });
  });

  it('keeps the cooldown per period', async () => {
    const db = createSelectionDb(['1001']);
    const store = createTisowareRefreshStore();

    const january = await refreshTenantTisowareAbsences({
      db: db.pool, tenantId: TENANT_ID, doctorIds: ['doc-1'],
      dateFrom: '2026-01-01', dateTo: '2026-01-31', store, now: 1000,
    });
    expect(january.skipped).toBe(false);

    // Same scope within the window → cooldown.
    const repeat = await refreshTenantTisowareAbsences({
      db: db.pool, tenantId: TENANT_ID, doctorIds: ['doc-1'],
      dateFrom: '2026-01-01', dateTo: '2026-01-31', store, now: 1000 + 5_000,
    });
    expect(repeat).toMatchObject({ skipped: true, reason: 'cooldown' });

    // A different period is a different scope → allowed.
    const february = await refreshTenantTisowareAbsences({
      db: db.pool, tenantId: TENANT_ID, doctorIds: ['doc-1'],
      dateFrom: '2026-02-01', dateTo: '2026-02-28', store, now: 1000 + 5_000,
    });
    expect(february.skipped).toBe(false);
    expect(executeTisowareImport).toHaveBeenCalledTimes(2);
  });

  it('expands only the linked payroll rows of the selection', async () => {
    // The linked employee reports no payroll_id → filtered out.
    const db = createSelectionDb([null, '1002']);

    const result = await refreshTenantTisowareAbsences({
      db: db.pool,
      tenantId: TENANT_ID,
      doctorIds: ['doc-1', 'doc-2'],
      store: createTisowareRefreshStore(),
      now: 1000,
    });

    expect(executeTisowareImport).toHaveBeenCalledWith(
      db.pool,
      ['1002'],
      expect.objectContaining({ resolveConflicts: true }),
    );
    expect(result).toMatchObject({ skipped: false, employees: 1 });
  });
});
