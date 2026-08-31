import { describe, expect, it, vi, beforeEach } from 'vitest';

// Stub the data source so importing tisowareImport does not hit real proxy code.
// runQuery is the function tisowareImport imports as `queryTisoware`.
vi.mock('../utils/tisowareDataSource.js', () => ({
  runQuery: vi.fn(),
  getConnectionStatus: vi.fn(),
  testConnection: vi.fn(),
  listTables: vi.fn(),
  listColumns: vi.fn(),
  sampleTable: vi.fn(),
  isMockMode: vi.fn(),
  generateDumpWrapper: vi.fn(),
}));

import { runQuery } from '../utils/tisowareDataSource.js';
import { fetchTisowareAbsences, resetAbwkalDateColumnCache } from '../utils/tisowareImport.js';

/**
 * Helper: collect the SQL strings passed to runQuery in call order.
 */
function sqlCalls() {
  return runQuery.mock.calls.map((c) => c[0]);
}

describe('fetchTisowareAbsences — lookback window', () => {
  beforeEach(() => {
    runQuery.mockReset();
    resetAbwkalDateColumnCache();
  });

  it('pushes a date cutoff into the WHERE clause when a date column is discoverable', async () => {
    // Discovery peek returns a row with the canonical ABWDATE column.
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        return { rows: [{ PSNR: '1', ABWDATE: '20260101', LOANR: '530' }], columns: [], rowCount: 1 };
      }
      return { rows: [], columns: [], rowCount: 0 };
    });

    await fetchTisowareAbsences(['1'], undefined, undefined, 3);

    const dataQuery = sqlCalls().find((s) => s.includes('ABWKAL.*'));
    expect(dataQuery).toBeDefined();
    // The cutoff must be applied to the discovered date column, not just filtered client-side.
    expect(dataQuery).toMatch(/AND \[ABWDATE\] >= \d{8}/);
  });

  it('computes a cutoff ~3 years before today (YYYYMMDD int)', async () => {
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        return { rows: [{ ABWDATE: '20260101' }], columns: [], rowCount: 1 };
      }
      return { rows: [], columns: [], rowCount: 0 };
    });

    await fetchTisowareAbsences(['1'], undefined, undefined, 3);

    const dataQuery = sqlCalls().find((s) => s.includes('ABWKAL.*'));
    const match = dataQuery.match(/AND \[ABWDATE\] >= (\d{8})/);
    expect(match).not.toBeNull();
    const cutoff = parseInt(match[1], 10);
    // Today is 2026-08-31 in the test environment's clock; cutoff should be ~2023-08-31.
    expect(cutoff).toBeGreaterThanOrEqual(20230101);
    expect(cutoff).toBeLessThanOrEqual(20231231);
  });

  it('omits the date filter when lookbackYears is 0', async () => {
    runQuery.mockImplementation(async () => ({ rows: [], columns: [], rowCount: 0 }));

    await fetchTisowareAbsences(['1'], undefined, undefined, 0);

    // No discovery peek should fire either.
    expect(sqlCalls().some((s) => s.includes('TOP 1'))).toBe(false);
    const dataQuery = sqlCalls().find((s) => s.includes('ABWKAL.*'));
    expect(dataQuery).not.toMatch(/ABWDATE\] >=/);
  });

  it('falls back to no SQL filter when the date column cannot be discovered', async () => {
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        // A row with no recognizable date column.
        return { rows: [{ PSNR: '1', LOANR: '530' }], columns: [], rowCount: 1 };
      }
      return { rows: [], columns: [], rowCount: 0 };
    });

    await fetchTisowareAbsences(['1'], undefined, undefined, 3);

    const dataQuery = sqlCalls().find((s) => s.includes('ABWKAL.*'));
    expect(dataQuery).not.toMatch(/>= \d{8}/);
  });

  it('caches the date-column discovery across calls (one peek for many employees)', async () => {
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        return { rows: [{ ABWDATE: '20260101' }], columns: [], rowCount: 1 };
      }
      return { rows: [], columns: [], rowCount: 0 };
    });

    await fetchTisowareAbsences(['1'], undefined, undefined, 3);
    await fetchTisowareAbsences(['2'], undefined, undefined, 3);
    await fetchTisowareAbsences(['3'], undefined, undefined, 3);

    const peekCount = sqlCalls().filter((s) => s.includes('TOP 1')).length;
    expect(peekCount).toBe(1);
  });

  it('paginates with OFFSET/FETCH so an employee with more rows than the page size is fully retrieved', async () => {
    // Default PAGE_SIZE is 500. Simulate a single employee with 1095 rows
    // (e.g. a 3-year loan = 3×365 "nicht verfügbar" days): page 1 returns a
    // full 500, page 2 returns 500, page 3 returns the remaining 95.
    const total = 1095;
    let served = 0;
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        return { rows: [{ ABWDATE: '20260101' }], columns: [], rowCount: 1 };
      }
      const remaining = total - served;
      const take = Math.min(500, remaining);
      const rows = Array.from({ length: take }, (_, k) => ({
        PSNR: '1',
        ABWDATE: String(20260101 - (served + k)),
        LOANR: '530',
      }));
      served += take;
      return { rows, columns: [], rowCount: take };
    });

    const result = await fetchTisowareAbsences(['1'], undefined, undefined, 3);

    // All 1095 rows retrieved across 3 pages.
    expect(result.length).toBe(1095);

    const dataQueries = sqlCalls().filter((s) => s.includes('ABWKAL.*'));
    expect(dataQueries.length).toBe(3);
    expect(dataQueries[0]).toMatch(/OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY/);
    expect(dataQueries[1]).toMatch(/OFFSET 500 ROWS FETCH NEXT 500 ROWS ONLY/);
    expect(dataQueries[2]).toMatch(/OFFSET 1000 ROWS FETCH NEXT 500 ROWS ONLY/);
  });

  it('orders newest-first so current absences are retained even if an outer cap truncates', async () => {
    runQuery.mockImplementation(async (sql) => {
      if (sql.includes('TOP 1')) {
        return { rows: [{ ABWDATE: '20260101' }], columns: [], rowCount: 1 };
      }
      return { rows: [], columns: [], rowCount: 0 };
    });

    await fetchTisowareAbsences(['1'], undefined, undefined, 3);

    const dataQuery = sqlCalls().find((s) => s.includes('ABWKAL.*'));
    expect(dataQuery).toMatch(/ORDER BY \[ABWDATE\] DESC, PSNR/);
  });
});
