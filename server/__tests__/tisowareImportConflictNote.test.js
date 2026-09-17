/**
 * Tests for `executeTisowareImport` conflict resolution notes.
 *
 * Regression: a conflict resolved as "central wins" (central position has the
 * higher ABSENCE_PRIORITY) used to be skipped WITHOUT writing the [TISO:CODE]
 * marker into the note. Because past-date absences without that marker are
 * hidden in the Abwesenheiten planner (and excluded from the balances), the
 * resolved day silently disappeared from the absence calendar while still
 * showing up in the weekly board (which folds 'Schichturlaub' → 'Urlaub').
 *
 * The import's documented contract is that the [TISO:...] marker is written
 * for every day it confirms — a "match" when the type agrees, or the resolved
 * Tisoware reason on conflict. This test pins the central-wins case.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';

// Stub the data source so importing tisowareImport does not hit real proxy code.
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
import { executeTisowareImport, resetAbwkalDateColumnCache } from '../utils/tisowareImport.js';

const EMPLOYEE_ID = 'emp-1';
const PSPERSNR = '1001';
const PSNR = '1';
const CONFLICT_DATES = ['2026-02-02', '2026-02-03', '2026-02-04'];

/** Fake master DB pool capturing UPDATE statements. */
function createMasterDb({ existingByDate, updates, employeeExists = true }) {
  return {
    execute: vi.fn(async (sql, params) => {
      const text = String(sql);
      if (text.includes('CREATE TABLE IF NOT EXISTS')) return [[], []];

      if (text.includes('FROM Employee')) {
        return employeeExists
          ? [[{
              id: EMPLOYEE_ID,
              payroll_id: PSPERSNR,
              last_name: 'Test',
              first_name: 'Anna',
              is_active: 1,
            }], []]
          : [[], []];
      }

      if (text.includes('FROM CentralAbsenceEntry')) {
        const date = String(params?.[1] ?? '');
        const row = existingByDate[date];
        return row ? [[{ id: row.id, position: row.position, note: row.note }], []] : [[], []];
      }

      if (text.includes('UPDATE CentralAbsenceEntry')) {
        updates.push({ sql: text, params });
        return [{}, []];
      }

      return [[], []];
    }),
  };
}

/** Stub Tisoware so one PSPERSNR resolves to LOANR 505 ('Urlaub') on `dates`. */
function stubTisoware({ dates, loanr = '505' }) {
  runQuery.mockImplementation(async (sql) => {
    const text = String(sql);
    if (text.includes('FROM dbo.PERSTAMM')) {
      return {
        rows: [{
          PSNR,
          PSPERSNR,
          PSVORNA: 'Anna',
          PSNACHNA: 'Test',
          PSEINDAT: null,
          PSAUSDAT: 0,
          PGNR: null,
          QALNR: null,
          KSTNR: null,
        }],
        columns: [],
        rowCount: 1,
      };
    }
    if (text.includes('FROM dbo.LOASTAMM')) {
      return { rows: [{ LOANR: loanr, LOATEXT1: 'Urlaub' }], columns: [], rowCount: 1 };
    }
    if (text.includes('DISTINCT LOANR')) {
      return { rows: [{ LOANR: loanr }], columns: [], rowCount: 1 };
    }
    if (text.includes('TOP 1')) {
      return { rows: [{ PSNR, ABWDATE: '20260101', LOANR: loanr }], columns: [], rowCount: 1 };
    }
    if (text.includes('FROM dbo.ABWKAL')) {
      const rows = dates.map((d) => ({ PSNR, ABWDATE: d.replace(/-/g, ''), LOANR: loanr }));
      return { rows, columns: [], rowCount: rows.length };
    }
    return { rows: [], columns: [], rowCount: 0 };
  });
}

/** Existing central rows: 'Schichturlaub' (priority 25) beats Tisoware 'Urlaub' (20). */
function existingShiftVacationRows() {
  const byDate = {};
  for (const d of CONFLICT_DATES) {
    byDate[d] = { id: `ca-${d}`, position: 'Schichturlaub', note: null };
  }
  return byDate;
}

describe('executeTisowareImport — central-wins conflict resolution', () => {
  beforeEach(() => {
    runQuery.mockReset();
    resetAbwkalDateColumnCache();
  });

  it('records the Tisoware marker in the note while keeping the central position', async () => {
    const updates = [];
    const masterDb = createMasterDb({ existingByDate: existingShiftVacationRows(), updates });
    stubTisoware({ dates: CONFLICT_DATES });

    const result = await executeTisowareImport(masterDb, [PSPERSNR], { resolveConflicts: true });

    expect(result.resolved_conflicts).toBe(3);
    expect(result.skipped_existing).toBe(0);
    expect(result.unresolved_conflicts).toBe(0);

    expect(updates).toHaveLength(3);
    for (const update of updates) {
      // Position must NOT be overwritten — only the note is annotated.
      expect(update.sql).toContain('SET note = ?');
      expect(update.sql).not.toContain('SET position');
      expect(update.params[0]).toContain('[TISO:505]');
      expect(update.params[0]).toContain('Urlaub');
      expect(String(update.params[1])).toMatch(/^ca-2026-02-0[234]$/);
    }
  });

  it('appends the marker to an existing non-Tisoware note instead of overwriting it', async () => {
    const updates = [];
    const existingByDate = existingShiftVacationRows();
    existingByDate[CONFLICT_DATES[0]].note = 'Resturlaub aus 2025';
    const masterDb = createMasterDb({ existingByDate, updates });
    stubTisoware({ dates: [CONFLICT_DATES[0]] });

    await executeTisowareImport(masterDb, [PSPERSNR], { resolveConflicts: true });

    expect(updates).toHaveLength(1);
    expect(updates[0].params[0]).toContain('[TISO:505]');
    expect(updates[0].params[0]).toContain('Resturlaub aus 2025');
  });

  it('does not rewrite a row that is already Tisoware-confirmed (idempotent)', async () => {
    const updates = [];
    const existingByDate = existingShiftVacationRows();
    for (const d of CONFLICT_DATES) {
      existingByDate[d].note = '[TISO:505] Urlaub';
    }
    const masterDb = createMasterDb({ existingByDate, updates });
    stubTisoware({ dates: CONFLICT_DATES });

    const result = await executeTisowareImport(masterDb, [PSPERSNR], { resolveConflicts: true });

    expect(result.resolved_conflicts).toBe(3);
    expect(updates).toHaveLength(0);
  });

  it('leaves the conflict unresolved and unwritten when resolveConflicts is off', async () => {
    const updates = [];
    const masterDb = createMasterDb({ existingByDate: existingShiftVacationRows(), updates });
    stubTisoware({ dates: CONFLICT_DATES });

    const result = await executeTisowareImport(masterDb, [PSPERSNR], { resolveConflicts: false });

    expect(result.unresolved_conflicts).toBe(3);
    expect(result.resolved_conflicts).toBe(0);
    expect(updates).toHaveLength(0);
  });
});
