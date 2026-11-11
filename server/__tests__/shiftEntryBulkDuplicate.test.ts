import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

// The bulk-create path must never book the same doctor twice for the same day
// + workplace — neither against existing rows nor within a single batch. This
// guards the rotation→scheduler transfer against double entries. Collaborators
// are mocked so the test drives only the dedup logic through a fake pool.
vi.mock('../utils/centralAbsences.js', () => ({
  deleteCentralAbsenceById: vi.fn(),
  getShiftEntryWithCentralAbsence: vi.fn(),
  isCentralAbsencePosition: vi.fn(() => false),
  listShiftEntriesWithCentralAbsences: vi.fn(async () => []),
  writeShiftEntryToCentralAbsence: vi.fn(),
}));
vi.mock('../utils/tenantGroups.js', () => ({
  resolveTenantIdFromToken: vi.fn(async () => 'tenant-1'),
}));
vi.mock('../utils/rotationRelease.js', () => ({
  returnReleasedPoolAssignment: vi.fn(),
}));

const bulkInsert = vi.fn(async () => {});
vi.mock('../utils/queryHelpers.js', () => ({
  insertRow: vi.fn(),
  updateRow: vi.fn(),
  deleteRow: vi.fn(),
  selectRow: vi.fn(),
  bulkInsert: (...args: unknown[]) => bulkInsert(...args),
}));
vi.mock('../utils/sqlMarshal.js', () => ({
  fromSqlRow: (row: Record<string, unknown>) => row,
}));

import { bulkCreateShiftEntry } from '../repos/shiftEntryRepo.js';

/**
 * Fake pool for the tenant branch:
 *  - Doctor lookup returns no central link → rows go through the local path.
 *  - ShiftEntry duplicate lookup returns a hit only for the (date, position,
 *    doctor) tuple listed in `existingDuplicates`.
 */
function makeTenantPool(existingDuplicates: Array<{ date: string; position: string; doctor_id: string }>): Pool {
  const execute = vi.fn(async (sql: string, params: unknown[]) => {
    if (sql.includes('FROM Doctor')) {
      return [[]];
    }
    if (sql.includes('FROM ShiftEntry')) {
      const [date, position, doctorId] = params as string[];
      const hit = existingDuplicates.some(
        (d) => d.date === date && d.position === position && d.doctor_id === doctorId
      );
      return [hit ? [{ id: 'existing-1' }] : []];
    }
    return [[]];
  });
  return { execute } as unknown as Pool;
}

const baseOptions = {
  masterDb: {} as Pool,
  req: { db: {}, dbToken: 'tok', user: { email: 'user@test' } },
  cacheKey: 'cache',
  getValidColumns: vi.fn(async () => null),
  WORKPLACE_CACHE: {},
  WORKPLACE_CACHE_TTL: 60000,
};

describe('bulkCreateShiftEntry — no double-booking (tenant branch)', () => {
  it('drops a row that duplicates an existing shift for the same doctor/day/workplace', async () => {
    bulkInsert.mockClear();
    const dbPool = makeTenantPool([{ date: '2026-07-06', position: 'CT', doctor_id: 'doc-1' }]);

    const created = await bulkCreateShiftEntry({
      ...baseOptions,
      dbPool,
      rows: [{ date: '2026-07-06', position: 'CT', doctor_id: 'doc-1' }],
    });

    expect(created).toHaveLength(0);
    expect(bulkInsert).not.toHaveBeenCalled();
  });

  it('collapses two identical rows within one batch into a single insert', async () => {
    bulkInsert.mockClear();
    const dbPool = makeTenantPool([]);

    const created = await bulkCreateShiftEntry({
      ...baseOptions,
      dbPool,
      rows: [
        { date: '2026-07-06', position: 'CT', doctor_id: 'doc-1' },
        { date: '2026-07-06', position: 'CT', doctor_id: 'doc-1' },
      ],
    });

    expect(created).toHaveLength(1);
    expect(bulkInsert).toHaveBeenCalledTimes(1);
    const [, , , processed] = bulkInsert.mock.calls[0];
    expect(processed).toHaveLength(1);
  });

  it('keeps distinct doctors on the same workplace/day (allows_multiple)', async () => {
    bulkInsert.mockClear();
    const dbPool = makeTenantPool([]);

    const created = await bulkCreateShiftEntry({
      ...baseOptions,
      dbPool,
      rows: [
        { date: '2026-07-06', position: 'CT', doctor_id: 'doc-1' },
        { date: '2026-07-06', position: 'CT', doctor_id: 'doc-2' },
      ],
    });

    expect(created).toHaveLength(2);
  });
});
