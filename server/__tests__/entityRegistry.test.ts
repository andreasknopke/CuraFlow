import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Pool } from 'mysql2/promise';

// The registry must be testable WITHOUT importing the route or server/index.ts
// (which resolves MySQL config at module load). These mocks keep the seam's
// side-effect collaborators observable without a live DB.
vi.mock('../utils/realtime.js', () => ({
  broadcastPlanUpdate: vi.fn(),
  isPlanSyncEntity: vi.fn((entity: string) => entity === 'ShiftEntry'),
}));
vi.mock('../utils/schema.js', () => ({
  getValidColumns: vi.fn(async () => ['id', 'name', 'created_date', 'updated_date', 'created_by']),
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

import {
  registerEntity,
  getEntityDescriptor,
  resetEntityRegistry,
  dispatchEntityAction,
  ProxyError,
  type EntityContext,
} from '../repos/registry.js';
import { broadcastPlanUpdate } from '../utils/realtime.js';
import { writeAuditLog } from '../utils/auditLog.js';
import { insertRow, filterRows, bulkInsert } from '../utils/queryHelpers.js';

const pool = {} as unknown as Pool;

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
});

describe('dispatchEntityAction — default adapter', () => {
  it('list returns mapped rows', async () => {
    vi.mocked(filterRows).mockResolvedValueOnce([{ id: '1', name: 'a' }]);
    const result = await dispatchEntityAction(makeCtx({ action: 'list' }));
    expect(result).toEqual([{ id: '1', name: 'a' }]);
  });

  it('list returns [] when the table does not exist (fallback preserved)', async () => {
    vi.mocked(filterRows).mockRejectedValueOnce(
      Object.assign(new Error("Table 'X' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' }),
    );
    const result = await dispatchEntityAction(makeCtx({ action: 'filter' }));
    expect(result).toEqual([]);
  });

  it('create injects id/dates/created_by and broadcasts for a plan-sync entity', async () => {
    const data: Record<string, unknown> = { name: 'x' };
    const result = (await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'create', data }),
    )) as Record<string, unknown>;

    expect(result.id).toBeTruthy();
    expect(result.created_by).toBe('user@test');
    expect(insertRow).toHaveBeenCalledTimes(1);
    expect(broadcastPlanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ entity: 'ShiftEntry', action: 'create' }),
    );
  });

  it('echoes the requesting tab id with the plan update (own-echo suppression)', async () => {
    await dispatchEntityAction(
      makeCtx({
        tableName: 'ShiftEntry',
        action: 'create',
        data: { name: 'x' },
        originClientId: 'tab-42',
      }),
    );

    expect(broadcastPlanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ entity: 'ShiftEntry', originClientId: 'tab-42' }),
    );
  });

  it('create throws ProxyError(500) when no valid columns remain', async () => {
    const { getValidColumns } = await import('../utils/schema.js');
    // Column list that excludes every injected key (id/dates/created_by) and
    // the data key → filtered keys empty → 500.
    vi.mocked(getValidColumns).mockResolvedValueOnce(['name']);
    await expect(
      dispatchEntityAction(makeCtx({ action: 'create', data: { unknown_col: 1 } })),
    ).rejects.toThrow(ProxyError);
  });

  it('update without id throws ProxyError(400)', async () => {
    await expect(
      dispatchEntityAction(makeCtx({ action: 'update', data: { name: 'x' } })),
    ).rejects.toThrow(/ID required for update/);
  });

  it('delete writes an audit entry and returns { success: true }', async () => {
    const result = await dispatchEntityAction(
      makeCtx({ action: 'delete', id: 'abc', userEmail: 'admin@test' }),
    );
    expect(result).toEqual({ success: true });
    expect(writeAuditLog).toHaveBeenCalledTimes(1);
  });
});

describe('dispatchEntityAction — descriptor hooks', () => {
  it('guard runs before the action and can deny', async () => {
    registerEntity('Guarded', {
      guard: async () => {
        throw new ProxyError(403, 'forbidden');
      },
    });
    await expect(
      dispatchEntityAction(makeCtx({ tableName: 'Guarded', action: 'list' })),
    ).rejects.toThrow(/forbidden/);
    expect(filterRows).not.toHaveBeenCalled();
  });

  it('afterCreate runs post-create for a registered entity', async () => {
    const afterCreate = vi.fn(async () => {});
    registerEntity('Widget', { afterCreate });
    await dispatchEntityAction(makeCtx({ tableName: 'Widget', action: 'create', data: { name: 'w' } }));
    expect(afterCreate).toHaveBeenCalledTimes(1);
  });

  it('onCreateDuplicate retries (Workplace name-increment pattern)', async () => {
    registerEntity('Workplace', {
      onCreateDuplicate: async (ctx, err, retry) => {
        if ((err as { code?: string }).code !== 'ER_DUP_ENTRY') throw err;
        ctx.data!.name = `${ctx.data!.name} 2`;
        return retry();
      },
    });
    vi.mocked(insertRow)
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'ER_DUP_ENTRY' }))
      .mockResolvedValueOnce(undefined);

    const result = (await dispatchEntityAction(
      makeCtx({ tableName: 'Workplace', action: 'create', data: { name: 'Station' } }),
    )) as Record<string, unknown>;

    expect(result.name).toBe('Station 2');
    expect(insertRow).toHaveBeenCalledTimes(2);
  });

  it('audit: "plain" skips enrichment', async () => {
    const { enrichAuditDetails } = await import('../utils/auditLog.js');
    registerEntity('Plain', { audit: 'plain' });
    await dispatchEntityAction(makeCtx({ tableName: 'Plain', action: 'delete', id: 'x' }));
    expect(enrichAuditDetails).not.toHaveBeenCalled();
    expect(writeAuditLog).toHaveBeenCalledTimes(1);
  });

  it('audit: "plain" uses the id-only message (Qualification delete path)', async () => {
    registerEntity('Qualification', { audit: 'plain' });
    await dispatchEntityAction(
      makeCtx({
        tableName: 'Qualification',
        action: 'delete',
        id: 'q-1',
        actor: { id: 'admin-1', email: 'admin@test' },
        userEmail: 'admin@test',
      }),
    );
    // The actor is recorded by internal user id, never by e-mail address
    // (Abschnitt 3.3 Nr. 3 des Protokollierungskonzepts).
    expect(writeAuditLog).toHaveBeenCalledWith(
      pool,
      expect.objectContaining({
        level: 'audit',
        source: 'Löschung',
        message: 'Qualification gelöscht von Benutzer admin-1 (ID: q-1)',
        actorId: 'admin-1',
      }),
    );
    const entry = vi.mocked(writeAuditLog).mock.calls.at(-1)![1];
    expect(entry.message).not.toContain('admin@test');
    expect(JSON.stringify(entry)).not.toContain('admin@test');
  });

  it('delete audit falls back to "system" when no actor id is present', async () => {
    registerEntity('Plain2', { audit: 'plain' });
    await dispatchEntityAction(makeCtx({ tableName: 'Plain2', action: 'delete', id: 'x-1' }));
    expect(writeAuditLog).toHaveBeenCalledWith(
      pool,
      expect.objectContaining({
        message: 'Plain2 gelöscht von system (ID: x-1)',
        actorId: undefined,
      }),
    );
  });

  it('audit: "none" writes no audit entry', async () => {
    registerEntity('Silent', { audit: 'none' });
    await dispatchEntityAction(makeCtx({ tableName: 'Silent', action: 'delete', id: 'x' }));
    expect(writeAuditLog).not.toHaveBeenCalled();
  });
});

describe('dispatchEntityAction — bulkDelete', () => {
  it('rejects bulkDelete when no descriptor implements it (other tables stay safe)', async () => {
    await expect(
      dispatchEntityAction(makeCtx({ tableName: 'Widget', action: 'bulkDelete', bulkIds: ['a'] })),
    ).rejects.toMatchObject({ status: 400, message: 'Unknown action' });
  });

  it('passes the id batch to the descriptor adapter once', async () => {
    const bulkDelete = vi.fn(async () => [{ id: 'a' }, { id: 'b' }]);
    registerEntity('ShiftEntry', { adapter: { bulkDelete } });

    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkDelete', bulkIds: ['a', 'b'] }),
    );

    expect(bulkDelete).toHaveBeenCalledTimes(1);
    expect(bulkDelete.mock.calls[0][0].bulkIds).toEqual(['a', 'b']);
    expect(result).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('broadcasts once for the whole batch, not per record', async () => {
    registerEntity('ShiftEntry', { adapter: { bulkDelete: async () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } });

    await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkDelete', bulkIds: ['a', 'b', 'c'] }),
    );

    expect(vi.mocked(broadcastPlanUpdate).mock.calls).toHaveLength(1);
    expect(broadcastPlanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'delete', recordCount: 3, entity: 'ShiftEntry' }),
    );
  });

  it('skips the broadcast when the adapter deleted nothing', async () => {
    registerEntity('ShiftEntry', { adapter: { bulkDelete: async () => [] } });

    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkDelete', bulkIds: ['missing'] }),
    );

    expect(result).toEqual([]);
    expect(broadcastPlanUpdate).not.toHaveBeenCalled();
  });
});

describe('dispatchEntityAction — bulkCreate (PR 4)', () => {
  it('empty batch returns [] without inserting or broadcasting', async () => {
    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkCreate', bulkData: [] }),
    );
    expect(result).toEqual([]);
    expect(bulkInsert).not.toHaveBeenCalled();
    expect(broadcastPlanUpdate).not.toHaveBeenCalled();
  });

  it('default adapter stamps fields, filters keys and broadcasts for a plan-sync entity', async () => {
    const rows = [{ name: 'a' }, { id: 'keep', name: 'b' }];
    const result = (await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkCreate', bulkData: rows, actor: { email: 'user@test' } }),
    )) as Record<string, unknown>[];

    expect(bulkInsert).toHaveBeenCalledTimes(1);
    const [, tableArg, keysArg, rowsArg] = vi.mocked(bulkInsert).mock.calls[0];
    expect(tableArg).toBe('ShiftEntry');
    // Union of keys, filtered through the mocked valid columns (id/name/dates/created_by).
    expect(new Set(keysArg)).toEqual(new Set(['id', 'name', 'created_date', 'updated_date', 'created_by']));
    expect(rowsArg).toHaveLength(2);
    expect(result[0].id).toBeTruthy(); // id stamped
    expect(result[1].id).toBe('keep'); // existing id preserved
    expect(result[0].created_by).toBe('user@test');
    expect(broadcastPlanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'bulkCreate', recordCount: 2, entity: 'ShiftEntry' }),
    );
  });

  it('throws 400 when no valid columns remain after filtering', async () => {
    const { getValidColumns } = await import('../utils/schema.js');
    vi.mocked(getValidColumns).mockResolvedValueOnce(['unrelated_column']);
    await expect(
      dispatchEntityAction(makeCtx({ tableName: 'Widget', action: 'bulkCreate', bulkData: [{ name: 'a' }] })),
    ).rejects.toMatchObject({ status: 400, message: 'No valid columns found for insert' });
    expect(bulkInsert).not.toHaveBeenCalled();
  });

  it('descriptor adapter can override bulkCreate (ShiftEntry central split)', async () => {
    const bulkCreate = vi.fn(async () => [{ id: 'x' }]);
    registerEntity('ShiftEntry', { adapter: { bulkCreate } });
    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkCreate', bulkData: [{ position: 'Frueh' }] }),
    );
    expect(bulkCreate).toHaveBeenCalledTimes(1);
    expect(bulkInsert).not.toHaveBeenCalled(); // default adapter not used
    expect(result).toEqual([{ id: 'x' }]);
    expect(broadcastPlanUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'bulkCreate', recordCount: 1 }),
    );
  });

  it('broadcast is skipped when the adapter returns an empty array (sentinel filtered all)', async () => {
    registerEntity('ShiftEntry', { adapter: { bulkCreate: async () => [] } });
    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'ShiftEntry', action: 'bulkCreate', bulkData: [{ position: 'Frueh' }] }),
    );
    expect(result).toEqual([]);
    expect(broadcastPlanUpdate).not.toHaveBeenCalled();
  });

  it('a partial descriptor adapter still inherits bulkCreate from the default adapter', async () => {
    // Regression: Doctor registers only {create, update}; list/get/delete/bulkCreate
    // must fall back to the default adapter, not throw "Unknown action".
    registerEntity('Doctor', { adapter: { create: async () => ({}) } });
    const result = await dispatchEntityAction(
      makeCtx({ tableName: 'Doctor', action: 'bulkCreate', bulkData: [{ name: 'a' }] }),
    );
    expect(bulkInsert).toHaveBeenCalledTimes(1);
    expect(Array.isArray(result)).toBe(true);
  });
});

describe('entity registry', () => {
  it('registerEntity/getEntityDescriptor round-trip', () => {
    const descriptor = { audit: 'none' as const };
    registerEntity('Thing', descriptor);
    expect(getEntityDescriptor('Thing')).toBe(descriptor);
    expect(getEntityDescriptor('Missing')).toBeUndefined();
  });

  it('ProxyError carries status and optional response body (Doctor 409 field)', () => {
    const err = new ProxyError(409, 'Konflikt', { field: 'initials' });
    expect(err.status).toBe(409);
    expect(err.body).toEqual({ field: 'initials' });
    expect(new ProxyError(400, 'x').body).toBeUndefined();
  });
});
