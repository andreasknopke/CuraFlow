import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

import {
  buildAutomaticDecisions,
  isStammdatAutoImportEnabled,
  runNightlyStammdatImport,
} from '../utils/stammdatCron.js';

// Mock the masterImport module to avoid real DB calls
vi.mock('../utils/masterImport.js', () => ({
  analyzeStammdatImport: vi.fn(),
  executeStammdatImport: vi.fn(),
}));

vi.mock('../utils/auditEvents.js', () => ({
  logAdminAction: vi.fn().mockResolvedValue(undefined),
}));

import { analyzeStammdatImport, executeStammdatImport } from '../utils/masterImport.js';
import { logAdminAction } from '../utils/auditEvents.js';

const stammdatConfig = {
  host: 'localhost',
  port: 3306,
  user: 'user',
  password: 'pw',
  database: 'mitarbeiter',
};

function makeEntry(stammdatId: number, overrides: Record<string, unknown> = {}) {
  return {
    stammdat_id: stammdatId,
    personalnummer: 1000 + stammdatId,
    last_name: 'Mustermann',
    first_name: 'Max',
    ...overrides,
  };
}

function makeAnalysis(overrides: Record<string, unknown[]> = {}) {
  return {
    total_source_employees: 0,
    total_source_rows: 0,
    exact_matches: [],
    ambiguous: [],
    no_match: [],
    unmatched_in_curaflow: [],
    ...overrides,
  } as Awaited<ReturnType<typeof analyzeStammdatImport>>;
}

describe('buildAutomaticDecisions', () => {
  it('creates apply decisions for exact matches with their existing employee id', () => {
    const analysis = makeAnalysis({
      exact_matches: [makeEntry(1, { existing_employee_id: 'emp-1' })],
    });
    expect(buildAutomaticDecisions(analysis)).toEqual([
      { stammdat_id: 1, action: 'apply', existing_employee_id: 'emp-1' },
    ]);
  });

  it('creates apply decisions without employee id for no_match entries (auto-create)', () => {
    const analysis = makeAnalysis({
      no_match: [makeEntry(2), makeEntry(3)],
    });
    expect(buildAutomaticDecisions(analysis)).toEqual([
      { stammdat_id: 2, action: 'apply' },
      { stammdat_id: 3, action: 'apply' },
    ]);
  });

  it('never creates decisions for ambiguous entries', () => {
    const analysis = makeAnalysis({
      ambiguous: [makeEntry(4, { candidates: [{ id: 'a' }, { id: 'b' }] })],
    });
    expect(buildAutomaticDecisions(analysis)).toEqual([]);
  });

  it('combines exact matches and no_match entries', () => {
    const analysis = makeAnalysis({
      exact_matches: [makeEntry(1, { existing_employee_id: 'emp-1' })],
      ambiguous: [makeEntry(4)],
      no_match: [makeEntry(2)],
    });
    const decisions = buildAutomaticDecisions(analysis);
    expect(decisions.map((d) => d.stammdat_id)).toEqual([1, 2]);
  });
});

describe('isStammdatAutoImportEnabled', () => {
  const originalEnv = process.env.STAMMDAT_AUTO_IMPORT;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.STAMMDAT_AUTO_IMPORT;
    } else {
      process.env.STAMMDAT_AUTO_IMPORT = originalEnv;
    }
  });

  it('returns true when env var is not set (default)', () => {
    delete process.env.STAMMDAT_AUTO_IMPORT;
    expect(isStammdatAutoImportEnabled()).toBe(true);
  });

  it('returns false when env var is "false"', () => {
    process.env.STAMMDAT_AUTO_IMPORT = 'false';
    expect(isStammdatAutoImportEnabled()).toBe(false);
  });

  it('returns false when env var is "0"', () => {
    process.env.STAMMDAT_AUTO_IMPORT = '0';
    expect(isStammdatAutoImportEnabled()).toBe(false);
  });

  it('is case-insensitive', () => {
    process.env.STAMMDAT_AUTO_IMPORT = 'FALSE';
    expect(isStammdatAutoImportEnabled()).toBe(false);
  });
});

describe('runNightlyStammdatImport', () => {
  const mockPool = { execute: vi.fn() } as never;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips when there is nothing to migrate automatically', async () => {
    analyzeStammdatImport.mockResolvedValue(
      makeAnalysis({ ambiguous: [makeEntry(4)] })
    );

    const result = await runNightlyStammdatImport(mockPool, stammdatConfig);

    expect(result).toEqual({ skipped: true, reason: 'no_automatic_decisions' });
    expect(executeStammdatImport).not.toHaveBeenCalled();
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it('applies only unambiguous decisions with the cron actor', async () => {
    analyzeStammdatImport.mockResolvedValue(
      makeAnalysis({
        exact_matches: [makeEntry(1, { existing_employee_id: 'emp-1' })],
        ambiguous: [makeEntry(4)],
        no_match: [makeEntry(2)],
      })
    );
    executeStammdatImport.mockResolvedValue({
      dry_run: false,
      created: 1,
      updated: 1,
      skipped: 0,
      errors: [],
      details: [
        { stammdat_id: 1, action: 'updated', employee_id: 'emp-1' },
        { stammdat_id: 2, action: 'created', employee_id: 'emp-2' },
      ],
    });

    const result = await runNightlyStammdatImport(mockPool, stammdatConfig);

    expect(executeStammdatImport).toHaveBeenCalledWith(
      mockPool,
      [
        { stammdat_id: 1, action: 'apply', existing_employee_id: 'emp-1' },
        { stammdat_id: 2, action: 'apply' },
      ],
      'system:stammdat-cron',
      stammdatConfig
    );
    expect(result.skipped).toBe(false);
    expect(result.created).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.ambiguous_pending).toBe(1);
    expect(result.errors_count).toBe(0);
  });

  it('logs an admin action with the result summary', async () => {
    analyzeStammdatImport.mockResolvedValue(
      makeAnalysis({ no_match: [makeEntry(2)] })
    );
    executeStammdatImport.mockResolvedValue({
      dry_run: false,
      created: 1,
      updated: 0,
      skipped: 0,
      errors: [],
      details: [{ stammdat_id: 2, action: 'created', employee_id: 'emp-2' }],
    });

    await runNightlyStammdatImport(mockPool, stammdatConfig);

    expect(logAdminAction).toHaveBeenCalledWith(
      mockPool,
      expect.objectContaining({
        actorId: 'system:stammdat-cron',
        action: 'masterdata.stammdat_import_cron',
      })
    );
  });

  it('propagates touched employees to tenants via the injected sync callback', async () => {
    analyzeStammdatImport.mockResolvedValue(
      makeAnalysis({
        exact_matches: [makeEntry(1, { existing_employee_id: 'emp-1' })],
      })
    );
    executeStammdatImport.mockResolvedValue({
      dry_run: false,
      created: 0,
      updated: 1,
      skipped: 0,
      errors: [],
      details: [{ stammdat_id: 1, action: 'updated', employee_id: 'emp-1' }],
    });
    const syncMasterData = vi.fn().mockResolvedValue({ synced: 1, failed: 0 });

    await runNightlyStammdatImport(mockPool, stammdatConfig, syncMasterData);

    expect(syncMasterData).toHaveBeenCalledWith(
      'system:stammdat-cron',
      ['emp-1'],
      { id: 'system:stammdat-cron' }
    );
  });

  it('does not fail the run when tenant sync throws', async () => {
    analyzeStammdatImport.mockResolvedValue(
      makeAnalysis({ no_match: [makeEntry(2)] })
    );
    executeStammdatImport.mockResolvedValue({
      dry_run: false,
      created: 1,
      updated: 0,
      skipped: 0,
      errors: [],
      details: [{ stammdat_id: 2, action: 'created', employee_id: 'emp-2' }],
    });
    const syncMasterData = vi.fn().mockRejectedValue(new Error('tenant down'));

    const result = await runNightlyStammdatImport(mockPool, stammdatConfig, syncMasterData);

    expect(result.skipped).toBe(false);
    expect(result.created).toBe(1);
  });
});
