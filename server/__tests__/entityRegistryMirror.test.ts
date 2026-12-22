/**
 * Mirror-mode triggers in the entity registry: every write path (create,
 * update, delete, bulk) that can change a rotation, a shift or the mirror
 * setting must notify the sync engine.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Pool } from 'mysql2/promise';

const syncAfterShiftWrites = vi.hoisted(() => vi.fn(async () => {}));
const syncAfterRotationWrite = vi.hoisted(() => vi.fn(async () => {}));
const syncAfterSettingWrite = vi.hoisted(() => vi.fn(async () => {}));
const createOverride = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('../utils/realtime.js', () => ({
  broadcastPlanUpdate: vi.fn(),
  isPlanSyncEntity: vi.fn((entity: string) => entity === 'ShiftEntry'),
}));
vi.mock('../utils/schema.js', () => ({
  getValidColumns: vi.fn(async () => [
    'id',
    'name',
    'key',
    'value',
    'doctor_id',
    'date',
    'position',
    'rotation_mirror',
    'start_date',
    'end_date',
    'modality',
    'created_date',
    'updated_date',
    'created_by',
  ]),
}));
vi.mock('../utils/auditLog.js', () => ({
  writeAuditLog: vi.fn(async () => {}),
  enrichAuditDetails: vi.fn(async (_db, details) => details),
}));
vi.mock('../utils/queryHelpers.js', () => ({
  insertRow: vi.fn(async () => {}),
  updateRow: vi.fn(async () => {}),
  deleteRow: vi.fn(async () => {}),
  selectRow: vi.fn(async () => null),
  filterRows: vi.fn(async () => []),
  bulkInsert: vi.fn(async () => {}),
}));
vi.mock('../utils/sqlMarshal.js', () => ({
  fromSqlRow: (row: Record<string, unknown>) => row,
}));
vi.mock('../utils/webPush.js', () => ({
  notifyDashboardChange: vi.fn(async () => {}),
  notifyApprovers: vi.fn(async () => {}),
}));
vi.mock('../utils/rotationMirror.js', () => ({
  syncMirrorAfterShiftWrites: syncAfterShiftWrites,
  syncMirrorAfterRotationWrite: syncAfterRotationWrite,
  syncMirrorAfterSettingWrite: syncAfterSettingWrite,
  createMirrorOverride: createOverride,
  toIsoDate: (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : value ?? null),
}));

import { dispatchEntityAction, resetEntityRegistry, type EntityContext } from '../repos/registry.js';
import { selectRow, deleteRow } from '../utils/queryHelpers.js';

const pool = { name: 'tenant-pool' } as unknown as Pool;

function makeCtx(overrides: Partial<EntityContext> = {}): EntityContext {
  return {
    tableName: 'ShiftEntry',
    action: 'create',
    dbPool: pool,
    masterDb: pool,
    isTenantDb: true,
    cacheKey: 'default',
    scope: 'tenant-a',
    actor: { email: 'user@test' },
    ...overrides,
  };
}

beforeEach(() => {
  resetEntityRegistry();
  vi.clearAllMocks();
});

describe('mirror triggers — ShiftEntry', () => {
  it('syncs after a shift create', async () => {
    const data: Record<string, unknown> = { doctor_id: 'doc-1', date: '2026-01-06', position: 'Frei' };
    await dispatchEntityAction(makeCtx({ action: 'create', data }));

    expect(syncAfterShiftWrites).toHaveBeenCalledTimes(1);
    expect(syncAfterShiftWrites).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantDb: pool,
        rows: [expect.objectContaining({ doctor_id: 'doc-1', date: '2026-01-06' })],
        realtimeScope: 'tenant-a',
      }),
    );
  });

  it('converts an edited mirror row into a manual row and syncs both states', async () => {
    const previous = { id: 'shift-1', doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1', rotation_mirror: 1 };
    vi.mocked(selectRow).mockResolvedValue(previous as never);
    const data: Record<string, unknown> = { doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 2' };

    await dispatchEntityAction(makeCtx({ action: 'update', id: 'shift-1', data }));

    expect(data.rotation_mirror).toBe(0);
    expect(syncAfterShiftWrites).toHaveBeenCalledTimes(1);
    expect(syncAfterShiftWrites.mock.calls[0][0].rows).toEqual([
      expect.objectContaining({ id: 'shift-1', rotation_mirror: 1 }),
      expect.objectContaining({ id: 'shift-1' }),
    ]);
  });

  it('does not touch manual rows on update', async () => {
    vi.mocked(selectRow).mockResolvedValue(
      { id: 'shift-2', rotation_mirror: 0 } as never,
    );
    const data: Record<string, unknown> = { position: 'Station 2' };

    await dispatchEntityAction(makeCtx({ action: 'update', id: 'shift-2', data }));

    expect(data.rotation_mirror).toBeUndefined();
  });

  it('records an override when a mirror row is deleted', async () => {
    const mirrorRow = { id: 'shift-3', doctor_id: 'doc-1', date: '2026-01-06', position: 'Station 1', rotation_mirror: 1 };
    vi.mocked(selectRow).mockResolvedValue(mirrorRow as never);

    await dispatchEntityAction(makeCtx({ action: 'delete', id: 'shift-3' }));

    expect(createOverride).toHaveBeenCalledWith(pool, mirrorRow);
    expect(deleteRow).toHaveBeenCalledTimes(1);
    expect(syncAfterShiftWrites).toHaveBeenCalledWith(
      expect.objectContaining({ rows: [mirrorRow] }),
    );
  });

  it('does not record an override when a manual row is deleted', async () => {
    vi.mocked(selectRow).mockResolvedValue(
      { id: 'shift-4', doctor_id: 'doc-1', date: '2026-01-06', position: 'Frei', rotation_mirror: 0 } as never,
    );

    await dispatchEntityAction(makeCtx({ action: 'delete', id: 'shift-4' }));

    expect(createOverride).not.toHaveBeenCalled();
  });
});

describe('mirror triggers — TrainingRotation', () => {
  it('syncs after a rotation create with the doctor and date bounds', async () => {
    const data: Record<string, unknown> = {
      doctor_id: 'doc-1',
      modality: 'Station 1',
      start_date: '2026-01-05',
      end_date: '2026-01-09',
    };
    await dispatchEntityAction(makeCtx({ tableName: 'TrainingRotation', action: 'create', data }));

    expect(syncAfterRotationWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        doctorId: 'doc-1',
        dateFrom: '2026-01-05',
        dateTo: '2026-01-09',
      }),
    );
  });

  it('syncs after a rotation delete as well', async () => {
    vi.mocked(selectRow).mockResolvedValue(
      {
        id: 'rot-1',
        doctor_id: 'doc-1',
        start_date: '2026-02-01',
        end_date: '2026-02-28',
      } as never,
    );

    await dispatchEntityAction(makeCtx({ tableName: 'TrainingRotation', action: 'delete', id: 'rot-1' }));

    expect(syncAfterRotationWrite).toHaveBeenCalledWith(
      expect.objectContaining({ doctorId: 'doc-1', dateFrom: '2026-02-01', dateTo: '2026-02-28' }),
    );
  });
});

describe('mirror triggers — SystemSetting', () => {
  it('notifies the setting trigger with the written key', async () => {
    const data: Record<string, unknown> = { key: 'training_rotation_mirror', value: 'true' };
    await dispatchEntityAction(makeCtx({ tableName: 'SystemSetting', action: 'create', data }));

    expect(syncAfterSettingWrite).toHaveBeenCalledWith(
      expect.objectContaining({ settingKey: 'training_rotation_mirror' }),
    );
  });

  it('falls back to the previous key on update when the key is not sent', async () => {
    vi.mocked(selectRow).mockResolvedValue({ id: 'set-1', key: 'training_rotation_mirror' } as never);

    await dispatchEntityAction(
      makeCtx({ tableName: 'SystemSetting', action: 'update', id: 'set-1', data: { value: 'false' } }),
    );

    expect(syncAfterSettingWrite).toHaveBeenCalledWith(
      expect.objectContaining({ settingKey: 'training_rotation_mirror' }),
    );
  });

  it('still calls the setting trigger for unrelated keys (the helper filters)', async () => {
    const data: Record<string, unknown> = { key: 'vacation_months_per_row', value: '3' };
    await dispatchEntityAction(makeCtx({ tableName: 'SystemSetting', action: 'create', data }));

    expect(syncAfterSettingWrite).toHaveBeenCalledWith(
      expect.objectContaining({ settingKey: 'vacation_months_per_row' }),
    );
  });
});
