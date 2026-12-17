/**
 * Tests for the rotation-mirror sync engine with an in-memory tenant pool.
 * The DB is faked at the `execute` level so the tests observe the reconcile
 * decision (inserted/deleted rows, overrides, broadcasts) without MySQL.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const broadcastMock = vi.hoisted(() => vi.fn());

vi.mock('../utils/realtime.js', () => ({ broadcastPlanUpdate: broadcastMock }));

import {
  createMirrorOverride,
  defaultMirrorWindow,
  syncMirrorAfterRotationWrite,
  syncMirrorAfterSettingWrite,
  syncMirrorAfterShiftWrites,
  syncTrainingRotationMirror,
  toIsoDate,
} from '../utils/rotationMirror.js';
import type { Pool, RowDataPacket } from 'mysql2/promise';

interface FakeDbState {
  settings: Record<string, string>;
  rotations: Array<Record<string, unknown>>;
  workplaces: Array<Record<string, unknown>>;
  doctors: Array<Record<string, unknown>>;
  shifts: Array<Record<string, unknown>>;
  overrides: Array<Record<string, unknown>>;
  existingMirror: Array<Record<string, unknown>>;
  inserted: Array<Record<string, unknown>>;
  deletedIds: string[];
  executed: Array<{ sql: string; params: unknown[] }>;
}

function createState(overrides: Partial<FakeDbState> = {}): FakeDbState {
  return {
    settings: { training_rotation_mirror: 'true' },
    rotations: [],
    workplaces: [],
    doctors: [],
    shifts: [],
    overrides: [],
    existingMirror: [],
    inserted: [],
    deletedIds: [],
    executed: [],
    ...overrides,
  };
}

function createFakePool(state: FakeDbState): Pool {
  const header = (affectedRows: number) => ({ affectedRows }) as unknown as RowDataPacket[];
  const execute = async (sql: string, params: unknown[] = []): Promise<[RowDataPacket[], unknown]> => {
    state.executed.push({ sql, params });

    if (sql.includes('FROM SystemSetting')) {
      const keys = params.map(String);
      const rows = Object.entries(state.settings)
        .filter(([key]) => keys.includes(key))
        .map(([key, value]) => ({ key, value }));
      return [rows as RowDataPacket[], undefined];
    }
    if (sql.includes('MIN(start_date)')) {
      const dates = state.rotations.map((r) => String(r.start_date)).sort();
      const ends = state.rotations.map((r) => String(r.end_date)).sort();
      return [
        [{ min_start: dates[0] ?? null, max_end: ends[ends.length - 1] ?? null }] as RowDataPacket[],
        undefined,
      ];
    }
    if (sql.startsWith('INSERT INTO ShiftEntry')) {
      state.inserted.push({ date: params[1], doctor_id: params[2], position: params[3] });
      return [header(1), undefined];
    }
    if (sql.startsWith('DELETE FROM ShiftEntry WHERE id = ?')) {
      state.deletedIds.push(String(params[0]));
      return [header(1), undefined];
    }
    if (sql.startsWith('DELETE FROM ShiftEntry WHERE rotation_mirror = 1')) {
      return [header(state.existingMirror.length), undefined];
    }
    if (sql.includes('INSERT IGNORE INTO TrainingRotationMirrorOverride')) {
      state.overrides.push({
        doctor_id: params[1],
        date: params[2],
        position: params[3],
      });
      return [header(1), undefined];
    }
    if (sql.includes('DELETE FROM TrainingRotationMirrorOverride')) {
      const [doctorId, from, to] = params;
      state.overrides = state.overrides.filter(
        (o) => !(o.doctor_id === doctorId && String(o.date) >= String(from) && String(o.date) <= String(to)),
      );
      return [header(1), undefined];
    }
    if (sql.includes('FROM TrainingRotationMirrorOverride')) {
      return [state.overrides as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM TrainingRotation')) {
      return [state.rotations as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM Workplace')) {
      return [state.workplaces as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM Doctor')) {
      return [state.doctors as RowDataPacket[], undefined];
    }
    if (sql.includes('rotation_mirror = 1') && sql.includes('SELECT')) {
      return [state.existingMirror as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM ShiftEntry')) {
      return [state.shifts as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM ScheduleBlock')) {
      return [[] as RowDataPacket[], undefined];
    }
    if (sql.includes('FROM StaffingPlanEntry')) {
      return [[] as RowDataPacket[], undefined];
    }
    return [[] as RowDataPacket[], undefined];
  };

  const connection = {
    execute,
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    release: vi.fn(),
  };

  return {
    execute,
    getConnection: async () => connection,
  } as unknown as Pool;
}

const STATION = {
  name: 'Station 1',
  category: 'Rotationen',
  active_days: '[1,2,3,4,5]',
  allows_multiple: 1,
  allows_absence_overlap: 0,
};

function baseState(overrides: Partial<FakeDbState> = {}): FakeDbState {
  return createState({
    rotations: [
      { doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-05', end_date: '2026-01-09' },
    ],
    workplaces: [STATION],
    doctors: [{ id: 'doc-1', fte: 1.0 }],
    ...overrides,
  });
}

beforeEach(() => {
  broadcastMock.mockReset();
});

describe('toIsoDate', () => {
  it('truncates a Date to an ISO day', () => {
    expect(toIsoDate(new Date('2026-01-05T15:00:00.000Z'))).toBe('2026-01-05');
  });

  it('passes through an ISO string prefix and rejects invalid input', () => {
    expect(toIsoDate('2026-01-05T00:00:00.000Z')).toBe('2026-01-05');
    expect(toIsoDate(null)).toBeNull();
    expect(toIsoDate(42)).toBeNull();
  });
});

describe('defaultMirrorWindow', () => {
  it('spans today through the end of next year', () => {
    const { dateFrom, dateTo } = defaultMirrorWindow();
    expect(dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dateTo).toBe(`${new Date().getUTCFullYear() + 1}-12-31`);
  });
});

describe('syncTrainingRotationMirror', () => {
  it('deletes every mirror row and reports disabled when the setting is off', async () => {
    const state = baseState({
      settings: {},
      existingMirror: [{ id: 'm-1', doctor_id: 'doc-1', date: '2026-01-05', position: 'Station 1' }],
    });
    const pool = createFakePool(state);

    const result = await syncTrainingRotationMirror({
      tenantDb: pool,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      actor: { id: 'u-1', email: 'a@b.test' },
      realtimeScope: 'tenant-a',
    });

    expect(result).toEqual({ disabled: true, created: 0, deleted: 1 });
    expect(state.inserted).toHaveLength(0);
    expect(broadcastMock).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'tenant-a', entity: 'ShiftEntry', action: 'bulkUpdate', recordCount: 1 }),
    );
  });

  it('creates one mirror row per active weekday when enabled', async () => {
    const state = baseState();
    const pool = createFakePool(state);

    const result = await syncTrainingRotationMirror({
      tenantDb: pool,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      realtimeScope: 'tenant-a',
    });

    expect(result).toEqual({ disabled: false, created: 5, deleted: 0 });
    expect(state.inserted.map((r) => r.date)).toEqual([
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
    ]);
    expect(broadcastMock).toHaveBeenCalledTimes(1);
  });

  it('deletes stale mirror rows and keeps existing ones', async () => {
    const state = baseState({
      existingMirror: [
        { id: 'keep', doctor_id: 'doc-1', date: '2026-01-05', position: 'Station 1' },
        { id: 'stale', doctor_id: 'doc-1', date: '2026-01-12', position: 'Station 1' },
      ],
    });
    const pool = createFakePool(state);

    const result = await syncTrainingRotationMirror({
      tenantDb: pool,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    });

    expect(result).toEqual({ disabled: false, created: 4, deleted: 1 });
    expect(state.deletedIds).toEqual(['stale']);
  });

  it('does not re-create a row the planner explicitly removed (override)', async () => {
    const state = baseState({
      overrides: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1' }],
    });
    const pool = createFakePool(state);

    const result = await syncTrainingRotationMirror({
      tenantDb: pool,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    });

    expect(result).toEqual({ disabled: false, created: 4, deleted: 0 });
    expect(state.inserted.map((r) => r.date)).not.toContain('2026-01-06');
  });

  it('does not broadcast when nothing changed', async () => {
    const state = baseState({ rotations: [] });
    const pool = createFakePool(state);

    await syncTrainingRotationMirror({
      tenantDb: pool,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
      realtimeScope: 'tenant-a',
    });

    expect(broadcastMock).not.toHaveBeenCalled();
  });
});

describe('trigger helpers', () => {
  it('syncMirrorAfterShiftWrites returns early when the mode is off', async () => {
    const state = baseState({ settings: {} });
    const pool = createFakePool(state);

    await syncMirrorAfterShiftWrites({
      tenantDb: pool,
      rows: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Frei' }],
    });

    expect(state.inserted).toHaveLength(0);
    expect(state.executed.some((e) => e.sql.startsWith('DELETE FROM ShiftEntry'))).toBe(false);
  });

  it('syncMirrorAfterShiftWrites syncs the date span of the written rows', async () => {
    const state = baseState();
    const pool = createFakePool(state);

    await syncMirrorAfterShiftWrites({
      tenantDb: pool,
      rows: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1' }],
    });

    const shiftQuery = state.executed.find((e) => e.sql.includes('FROM ShiftEntry WHERE date >= ?'));
    expect(shiftQuery?.params).toEqual(['2026-01-06', '2026-01-06']);
  });

  it('syncMirrorAfterSettingWrite reacts only to the mirror setting', async () => {
    const state = baseState();
    const pool = createFakePool(state);

    await syncMirrorAfterSettingWrite({ tenantDb: pool, settingKey: 'vacation_months_per_row' });
    expect(state.executed).toHaveLength(0);

    await syncMirrorAfterSettingWrite({ tenantDb: pool, settingKey: 'training_rotation_mirror' });
    expect(state.executed.length).toBeGreaterThan(0);
  });

  it('syncMirrorAfterRotationWrite clears overrides for the doctor and re-syncs', async () => {
    const state = baseState({
      overrides: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1' }],
    });
    const pool = createFakePool(state);

    await syncMirrorAfterRotationWrite({
      tenantDb: pool,
      doctorId: 'doc-1',
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    });

    expect(state.overrides).toHaveLength(0);
    expect(state.inserted.map((r) => r.date)).toContain('2026-01-06');
  });

  it('syncMirrorAfterRotationWrite derives the window from the rotation bounds', async () => {
    const state = baseState();
    const pool = createFakePool(state);

    await syncMirrorAfterRotationWrite({ tenantDb: pool, doctorId: 'doc-1' });

    const shiftQuery = state.executed.find((e) => e.sql.includes('FROM ShiftEntry WHERE date >= ?'));
    expect(shiftQuery?.params).toEqual(['2026-01-05', '2026-01-09']);
  });
});

describe('createMirrorOverride', () => {
  it('inserts an override for a valid row', async () => {
    const state = createState();
    const pool = createFakePool(state);

    await createMirrorOverride(pool, {
      doctor_id: 'doc-1',
      date: new Date('2026-01-06T00:00:00.000Z'),
      position: 'Station 1',
    });

    expect(state.overrides).toEqual([
      { doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1' },
    ]);
  });

  it('ignores rows missing a usable tuple', async () => {
    const state = createState();
    const pool = createFakePool(state);

    await createMirrorOverride(pool, { doctor_id: '', date: '2026-01-06', position: 'Station 1' });
    await createMirrorOverride(pool, { doctor_id: 'doc-1', date: null, position: 'Station 1' });
    await createMirrorOverride(pool, { doctor_id: 'doc-1', date: '2026-01-06', position: 7 });

    expect(state.executed).toHaveLength(0);
  });
});
