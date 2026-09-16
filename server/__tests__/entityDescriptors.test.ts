import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Pool } from 'mysql2/promise';

// PR 5: the per-entity descriptors live in repos/entityDescriptors.ts, which
// imports NO route and NO server/index.ts. This test proves they are now
// unit-testable through dispatchEntityAction with a fake pool — the same seam
// the default adapter uses — without the index.js mock the old route-based
// descriptors required. Collaborators are mocked to keep the behaviors
// observable without a live DB.
vi.mock('../utils/realtime.js', () => ({
  broadcastPlanUpdate: vi.fn(),
  isPlanSyncEntity: vi.fn((entity: string) => entity === 'ShiftEntry'),
}));
vi.mock('../utils/schema.js', () => ({
  getValidColumns: vi.fn(async () => ['id', 'name', 'created_date', 'updated_date', 'created_by']),
  COLUMNS_CACHE: {},
  ensureColumns: vi.fn(async () => false),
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
// permissions.ts imports `db` from server/index.ts; entityDescriptors loads it
// with a dynamic import() so the module stays loadable. Mock it here so the
// permission decision is deterministic and no real index.ts is ever evaluated.
vi.mock('../utils/permissions.js', () => ({
  checkAdminPermission: vi.fn(async () => ({ allowed: false, reason: 'denied' })),
}));
// The ShiftEntry/Doctor repos are the collaborators the adapters delegate to;
// mock them to assert the adapter wiring in isolation.
vi.mock('../repos/shiftEntryRepo.js', () => ({
  createShiftEntry: vi.fn(async () => ({ result: { id: 'se-1' } })),
  updateShiftEntry: vi.fn(async () => ({ result: { id: 'se-1' } })),
  deleteShiftEntry: vi.fn(async () => ({ central: false, deletedRecord: { id: 'se-1' } })),
  getShiftEntry: vi.fn(async () => ({ id: 'se-1' })),
  listShiftEntries: vi.fn(async () => [{ id: 'se-1' }]),
  bulkCreateShiftEntry: vi.fn(async () => [{ id: 'se-1' }]),
}));
vi.mock('../repos/doctorConflicts.js', () => ({
  buildDoctorConflictResponse: vi.fn(async () => null),
}));

import {
  getEntityDescriptor,
  resetEntityRegistry,
  dispatchEntityAction,
  ProxyError,
  type EntityContext,
} from '../repos/registry.js';
import { registerAllEntityDescriptors } from '../repos/entityDescriptors.js';
import { buildDoctorConflictResponse } from '../repos/doctorConflicts.js';
import { listShiftEntries } from '../repos/shiftEntryRepo.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { filterRows } from '../utils/queryHelpers.js';
import { writeAuditLog } from '../utils/auditLog.js';

const pool = {
  execute: vi.fn(async () => [[] as unknown[], [] as unknown[]]),
} as unknown as Pool;

function makeCtx(overrides: Partial<EntityContext> = {}): EntityContext {
  return {
    tableName: 'SomeTable',
    action: 'list',
    dbPool: pool,
    masterDb: pool,
    isTenantDb: false,
    cacheKey: 'default',
    scope: 'scope',
    actor: { email: 'user@test' },
    ...overrides,
  };
}

beforeEach(() => {
  resetEntityRegistry();
  vi.clearAllMocks();
  registerAllEntityDescriptors();
});

describe('registerAllEntityDescriptors (PR 5)', () => {
  it('registers every migrated entity descriptor', () => {
    for (const table of ['Workplace', 'Qualification', 'WishRequest', 'Doctor', 'ShiftEntry']) {
      expect(getEntityDescriptor(table)).toBeDefined();
    }
  });

  it('Qualification uses the plain delete audit', () => {
    expect(getEntityDescriptor('Qualification')?.audit).toBe('plain');
  });

  it('ShiftEntry registers a full adapter and a guard', () => {
    const d = getEntityDescriptor('ShiftEntry');
    expect(d?.audit).toBe('none');
    expect(typeof d?.guard).toBe('function');
    expect(typeof d?.adapter?.bulkCreate).toBe('function');
  });
});

describe('Doctor descriptor adapter (PR 5)', () => {
  it('create throws ProxyError(409) with field when a conflict is found', async () => {
    vi.mocked(buildDoctorConflictResponse).mockResolvedValueOnce({
      status: 409,
      payload: { error: 'Name bereits vergeben', field: 'name' },
    } as never);
    await expect(
      dispatchEntityAction(makeCtx({ tableName: 'Doctor', action: 'create', data: { name: 'X' } })),
    ).rejects.toMatchObject({ status: 409, body: { field: 'name' } });
  });

  it('create falls through to the default adapter when there is no conflict', async () => {
    await dispatchEntityAction(makeCtx({ tableName: 'Doctor', action: 'create', data: { name: 'X' } }));
    expect(buildDoctorConflictResponse).toHaveBeenCalled();
  });
});

describe('ShiftEntry descriptor adapter (PR 5)', () => {
  it('list on the master pool falls back to the generic dispatch', async () => {
    vi.mocked(filterRows).mockResolvedValueOnce([{ id: 'g-1' }] as never);
    const result = await dispatchEntityAction(makeCtx({ tableName: 'ShiftEntry', action: 'list', isTenantDb: false }));
    expect(result).toEqual([{ id: 'g-1' }]);
    expect(listShiftEntries).not.toHaveBeenCalled();
  });

  it('list on a tenant pool delegates to the repo', async () => {
    const result = await dispatchEntityAction(makeCtx({ tableName: 'ShiftEntry', action: 'list', isTenantDb: true }));
    expect(listShiftEntries).toHaveBeenCalled();
    expect(result).toEqual([{ id: 'se-1' }]);
  });
});

describe('ShiftEntry guard (PR 5)', () => {
  it('denies a Dienste create without can_edit_schedule', async () => {
    // isServicePosition reads Workplace.category; return a Dienste row.
    const dbPool = {
      execute: vi.fn(async (sql: string) => {
        if (String(sql).includes('FROM Workplace')) return [[{ category: 'Dienste' }], []];
        return [[], []];
      }),
    } as unknown as Pool;
    vi.mocked(checkAdminPermission).mockResolvedValueOnce({ allowed: false } as never);
    await expect(
      dispatchEntityAction(makeCtx({ tableName: 'ShiftEntry', action: 'create', dbPool, data: { position: 'Fruehdienst' } })),
    ).rejects.toBeInstanceOf(ProxyError);
  });

  it('allows a non-Dienste create without a permission lookup', async () => {
    const dbPool = {
      execute: vi.fn(async (sql: string) => {
        if (String(sql).includes('FROM Workplace')) return [[{ category: 'Sprechstunde' }], []];
        return [[], []];
      }),
    } as unknown as Pool;
    await dispatchEntityAction(makeCtx({ tableName: 'ShiftEntry', action: 'create', dbPool, data: { position: 'Sprech' } }));
    expect(checkAdminPermission).not.toHaveBeenCalled();
  });
});

describe('WishRequest plan-change protocol (P5)', () => {
  const planCalls = () =>
    vi.mocked(writeAuditLog).mock.calls.filter((call) => call[1].level === 'plan');

  it('records a created wish as a plan change', async () => {
    await dispatchEntityAction(
      makeCtx({
        tableName: 'WishRequest',
        action: 'create',
        actor: { id: 'user-4', email: 'user@test' },
        data: { doctor_id: 'doc-1', date: '2026-03-12', type: 'service', position: 'CT', status: 'pending' },
      }),
    );

    const calls = planCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({
      level: 'plan',
      source: 'Dienstwünsche',
      actorId: 'user-4',
      message: 'Dienstwünsche: WishRequest erstellt – 2026-03-12 · Dienst: CT',
    });
  });

  it('records a status update as a plan change', async () => {
    vi.mocked(checkAdminPermission).mockResolvedValueOnce({ allowed: true, reason: 'checked' } as never);
    await dispatchEntityAction(
      makeCtx({
        tableName: 'WishRequest',
        action: 'update',
        id: 'wish-2',
        actor: { id: 'admin-1', email: 'user@test' },
        data: { status: 'approved', date: '2026-03-12', type: 'service', position: 'CT' },
      }),
    );

    const calls = planCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({
      source: 'Dienstwünsche',
      actorId: 'admin-1',
      message: 'Dienstwünsche: WishRequest geändert – 2026-03-12 · Dienst: CT',
    });
  });

  it('does NOT record a pure user_viewed bookkeeping update', async () => {
    await dispatchEntityAction(
      makeCtx({
        tableName: 'WishRequest',
        action: 'update',
        id: 'wish-3',
        data: { user_viewed: true },
      }),
    );

    expect(planCalls()).toHaveLength(0);
  });
});
