import { describe, expect, it, vi } from 'vitest';
import {
  resolveEmployeeTargetWeeklyHours,
  syncEmployeeWorkSettingsToTenantDoctors,
} from '../utils/masterEmployeeWorkSettings.js';

function createTenantPool() {
  const calls = [];

  return {
    calls,
    async execute(sql, params = []) {
      calls.push({ sql, params });

      if (sql.includes('FROM INFORMATION_SCHEMA.COLUMNS')) {
        return [[
          { COLUMN_NAME: 'target_weekly_hours' },
          { COLUMN_NAME: 'work_time_model_id' },
        ], []];
      }

      return [{ affectedRows: 1 }, []];
    },
  };
}

/** Tenant pool mock reporting an arbitrary set of Doctor columns. */
function createPoolWithColumns(columns) {
  const calls = [];

  return {
    calls,
    async execute(sql, params = []) {
      calls.push({ sql, params });

      if (sql.includes('FROM INFORMATION_SCHEMA.COLUMNS')) {
        return [columns.map((COLUMN_NAME) => ({ COLUMN_NAME })), []];
      }

      return [{ affectedRows: 1 }, []];
    },
  };
}

describe('syncEmployeeWorkSettingsToTenantDoctors', () => {
  it('derives weekly hours from the assigned work time model when no explicit target is set', () => {
    expect(resolveEmployeeTargetWeeklyHours({ target_hours_per_week: null, model_hours_per_week: 40 })).toBe(40);
    expect(resolveEmployeeTargetWeeklyHours({ target_hours_per_week: 38.5, model_hours_per_week: 40 })).toBe(38.5);
    expect(resolveEmployeeTargetWeeklyHours({ target_hours_per_week: null, model_hours_per_week: null })).toBeNull();
  });

  it('propagates central weekly hours and work time model to linked tenant doctors', async () => {
    const tenantPool = createTenantPool();
    const token = { id: 'tenant-1', token: 'secret-token' };
    const withTenantDb = vi.fn(async (receivedToken, callback) => callback(tenantPool, receivedToken));
    const buildRealtimeScope = vi.fn(() => 'tenant:scope');
    const broadcastPlanUpdate = vi.fn();

    const result = await syncEmployeeWorkSettingsToTenantDoctors({
      employee: {
        id: 'employee-1',
        target_hours_per_week: 40,
        work_time_model_id: 'model-40h',
      },
      assignments: [
        {
          tenant_id: 'tenant-1',
          tenant_doctor_id: 'doctor-1',
        },
      ],
      tokens: [token],
      withTenantDb,
      actor: { id: 'admin-1', email: 'admin@example.com' },
      buildRealtimeScope,
      broadcastPlanUpdate,
    });

    expect(withTenantDb).toHaveBeenCalledWith(token, expect.any(Function));
    expect(tenantPool.calls).toEqual([
      {
        sql: expect.stringContaining('FROM INFORMATION_SCHEMA.COLUMNS'),
        params: [],
      },
      {
        sql: 'UPDATE Doctor SET target_weekly_hours = ?, work_time_model_id = ? WHERE id = ?',
        params: [40, 'model-40h', 'doctor-1'],
      },
    ]);
    expect(buildRealtimeScope).toHaveBeenCalledWith('secret-token');
    expect(broadcastPlanUpdate).toHaveBeenCalledWith({
      scope: 'tenant:scope',
      entity: 'Doctor',
      action: 'update',
      recordId: 'doctor-1',
      actor: { id: 'admin-1', email: 'admin@example.com' },
    });
    expect(result).toEqual({
      syncedAssignments: [
        {
          tenant_id: 'tenant-1',
          tenant_doctor_id: 'doctor-1',
          updated_fields: ['target_weekly_hours', 'work_time_model_id'],
        },
      ],
      skippedAssignments: [],
      failedAssignments: [],
    });
  });

  it('syncs model weekly hours into tenant doctors when the central employee uses only a model', async () => {
    const tenantPool = createTenantPool();
    const token = { id: 'tenant-1', token: 'secret-token' };
    const withTenantDb = vi.fn(async (receivedToken, callback) => callback(tenantPool, receivedToken));

    await syncEmployeeWorkSettingsToTenantDoctors({
      employee: {
        id: 'employee-1',
        target_hours_per_week: null,
        model_hours_per_week: 40,
        work_time_model_id: 'model-40h',
      },
      assignments: [
        {
          tenant_id: 'tenant-1',
          tenant_doctor_id: 'doctor-1',
        },
      ],
      tokens: [token],
      withTenantDb,
    });

    expect(tenantPool.calls[1]).toEqual({
      sql: 'UPDATE Doctor SET target_weekly_hours = ?, work_time_model_id = ? WHERE id = ?',
      params: [40, 'model-40h', 'doctor-1'],
    });
  });

  it('propagates central contract dates to linked tenant doctors', async () => {
    const tenantPool = createPoolWithColumns([
      'target_weekly_hours',
      'work_time_model_id',
      'contract_start_date',
      'contract_end_date',
    ]);
    const withTenantDb = vi.fn(async (token, callback) => callback(tenantPool, token));

    const result = await syncEmployeeWorkSettingsToTenantDoctors({
      employee: {
        id: 'employee-1',
        target_hours_per_week: 40,
        work_time_model_id: null,
        contract_start: '2024-03-01',
        contract_end: '2026-12-31',
      },
      assignments: [{ tenant_id: 'tenant-1', tenant_doctor_id: 'doctor-1' }],
      tokens: [{ id: 'tenant-1', token: 'secret-token' }],
      withTenantDb,
    });

    expect(tenantPool.calls[1]).toEqual({
      sql: 'UPDATE Doctor SET target_weekly_hours = ?, work_time_model_id = ?, contract_start_date = ?, contract_end_date = ? WHERE id = ?',
      params: [40, null, '2024-03-01', '2026-12-31', 'doctor-1'],
    });
    expect(result.syncedAssignments[0].updated_fields).toEqual([
      'target_weekly_hours',
      'work_time_model_id',
      'contract_start_date',
      'contract_end_date',
    ]);
  });

  it('clears a stale tenant contract_end_date when the central contract is open-ended', async () => {
    const tenantPool = createPoolWithColumns(['contract_end_date']);
    const withTenantDb = vi.fn(async (token, callback) => callback(tenantPool, token));

    await syncEmployeeWorkSettingsToTenantDoctors({
      employee: { id: 'employee-1', contract_start: null, contract_end: null },
      assignments: [{ tenant_id: 'tenant-1', tenant_doctor_id: 'doctor-1' }],
      tokens: [{ id: 'tenant-1', token: 'secret-token' }],
      withTenantDb,
    });

    expect(tenantPool.calls[1]).toEqual({
      sql: 'UPDATE Doctor SET contract_end_date = ? WHERE id = ?',
      params: [null, 'doctor-1'],
    });
  });

  it('leaves tenant contract dates untouched when the caller did not load them', async () => {
    const tenantPool = createPoolWithColumns(['target_weekly_hours', 'contract_end_date']);
    const withTenantDb = vi.fn(async (token, callback) => callback(tenantPool, token));

    await syncEmployeeWorkSettingsToTenantDoctors({
      employee: { id: 'employee-1', target_hours_per_week: 38.5 },
      assignments: [{ tenant_id: 'tenant-1', tenant_doctor_id: 'doctor-1' }],
      tokens: [{ id: 'tenant-1', token: 'secret-token' }],
      withTenantDb,
    });

    expect(tenantPool.calls[1]).toEqual({
      sql: 'UPDATE Doctor SET target_weekly_hours = ? WHERE id = ?',
      params: [38.5, 'doctor-1'],
    });
  });

  it('normalises Date objects and blank strings coming from the master DB', async () => {
    const tenantPool = createPoolWithColumns(['contract_start_date', 'contract_end_date']);
    const withTenantDb = vi.fn(async (token, callback) => callback(tenantPool, token));

    await syncEmployeeWorkSettingsToTenantDoctors({
      employee: {
        id: 'employee-1',
        contract_start: new Date(Date.UTC(2025, 0, 15)),
        contract_end: '   ',
      },
      assignments: [{ tenant_id: 'tenant-1', tenant_doctor_id: 'doctor-1' }],
      tokens: [{ id: 'tenant-1', token: 'secret-token' }],
      withTenantDb,
    });

    expect(tenantPool.calls[1]).toEqual({
      sql: 'UPDATE Doctor SET contract_start_date = ?, contract_end_date = ? WHERE id = ?',
      params: ['2025-01-15', null, 'doctor-1'],
    });
  });

  it('skips contract columns a tenant has not migrated yet', async () => {
    const tenantPool = createPoolWithColumns(['target_weekly_hours']);
    const withTenantDb = vi.fn(async (token, callback) => callback(tenantPool, token));

    const result = await syncEmployeeWorkSettingsToTenantDoctors({
      employee: { id: 'employee-1', target_hours_per_week: 40, contract_end: '2026-12-31' },
      assignments: [{ tenant_id: 'tenant-1', tenant_doctor_id: 'doctor-1' }],
      tokens: [{ id: 'tenant-1', token: 'secret-token' }],
      withTenantDb,
    });

    expect(tenantPool.calls[1].sql).toBe('UPDATE Doctor SET target_weekly_hours = ? WHERE id = ?');
    expect(result.syncedAssignments[0].updated_fields).toEqual(['target_weekly_hours']);
  });
});