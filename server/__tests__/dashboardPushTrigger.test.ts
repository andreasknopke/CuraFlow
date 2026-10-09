import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'mysql2/promise';

vi.mock('../utils/realtime.js', () => ({
  broadcastPlanUpdate: vi.fn(),
  isPlanSyncEntity: vi.fn(() => false),
}));
vi.mock('../utils/schema.js', () => ({
  getValidColumns: vi.fn(async () => ['id', 'status', 'user_viewed', 'doctor_id', 'updated_date']),
}));
vi.mock('../utils/auditLog.js', () => ({
  writeAuditLog: vi.fn(async () => {}),
  enrichAuditDetails: vi.fn(async (_db, details) => details),
}));
vi.mock('../utils/queryHelpers.js', () => ({
  insertRow: vi.fn(async () => {}),
  updateRow: vi.fn(async () => {}),
  deleteRow: vi.fn(async () => {}),
  selectRow: vi.fn(async () => ({ id: 'w1', doctor_id: 'doc-1' })),
  filterRows: vi.fn(async () => []),
  bulkInsert: vi.fn(async () => {}),
}));
vi.mock('../utils/sqlMarshal.js', () => ({
  fromSqlRow: (row: Record<string, unknown>) => row,
}));
vi.mock('../utils/webPush.js', () => ({
  notifyDashboardChange: vi.fn(),
  notifyApprovers: vi.fn(),
}));

import { dispatchEntityAction, resetEntityRegistry, type EntityContext } from '../repos/registry.js';
import { notifyApprovers, notifyDashboardChange } from '../utils/webPush.js';

const pool = {} as unknown as Pool;

function makeCtx(overrides: Partial<EntityContext> = {}): EntityContext {
  return {
    tableName: 'WishRequest',
    action: 'update',
    dbPool: pool,
    masterDb: pool,
    isTenantDb: true,
    dbToken: 'tenant-token',
    cacheKey: 'default',
    scope: 'scope',
    actor: { email: 'admin@test' },
    id: 'w1',
    ...overrides,
  };
}

beforeEach(() => {
  resetEntityRegistry();
  vi.clearAllMocks();
});

describe('dashboard push trigger in the registry', () => {
  it('notifies the wish owner when a wish status is decided', async () => {
    await dispatchEntityAction(makeCtx({ data: { status: 'approved', user_viewed: false } }));

    expect(notifyDashboardChange).toHaveBeenCalledWith(pool, 'tenant-token', 'wish_decisions', { id: 'w1', doctor_id: 'doc-1' });
  });

  it('does not notify for wish updates without a status change', async () => {
    await dispatchEntityAction(makeCtx({ data: { user_viewed: true } }));

    expect(notifyDashboardChange).not.toHaveBeenCalled();
  });

  it('notifies the planners instead of the owner when a wish is created', async () => {
    await dispatchEntityAction(makeCtx({ action: 'create', id: undefined, data: { status: 'pending', doctor_id: 'doc-1' } }));

    expect(notifyDashboardChange).not.toHaveBeenCalled();
    expect(notifyApprovers).toHaveBeenCalledWith(pool, 'tenant-token', 'wish_approvals', 'can_approve_wishes');
  });

  it('does not notify for unrelated entities', async () => {
    await dispatchEntityAction(makeCtx({ tableName: 'Workplace', data: { status: 'approved' } }));

    expect(notifyDashboardChange).not.toHaveBeenCalled();
  });

  it('notifies when a shift is created', async () => {
    await dispatchEntityAction(makeCtx({ tableName: 'ShiftEntry', action: 'create', id: undefined, data: { doctor_id: 'doc-2', status: 'x' } }));

    expect(notifyDashboardChange).toHaveBeenCalledTimes(1);
    expect(notifyDashboardChange.mock.calls[0][2]).toBe('shift_changes');
  });
});
