import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const auditInserts: Array<{ sql: string; params: unknown[] }> = [];
const visibilityMock = vi.hoisted(() => vi.fn());
const filterRowsMock = vi.hoisted(() => vi.fn());
const tenantPool = { execute: vi.fn() };
const defaultTenantExecute = async (sql: string, params: unknown[] = []) => {
  if (sql.includes('FROM PlanRelease')) {
    return [[
      { id: 'release-1', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'released' },
    ], []];
  }
  if (sql.includes('INSERT INTO PlanReleaseChange')) {
    auditInserts.push({ sql, params });
  }
  return [[], []];
};

vi.mock('../index.js', () => ({ db: { execute: vi.fn() }, removeTenantPool: vi.fn() }));
vi.mock('../routes/auth.js', () => ({
  authenticateSession: vi.fn(async () => ({ ok: true, payload: { sub: 'admin-1', email: 'admin@example.test' } })),
}));
vi.mock('../utils/permissions.js', () => ({
  loadScheduleVisibility: visibilityMock,
  checkAdminPermission: vi.fn(async () => ({ allowed: true })),
}));
vi.mock('../repos/entityDescriptors.js', () => ({
  registerAllEntityDescriptors: vi.fn(),
  ensureScheduleBlockTable: vi.fn(),
}));
vi.mock('../scripts/seed-runtime-shared.js', () => ({ ensureTenantBaseTables: vi.fn() }));
vi.mock('../utils/schema.js', () => ({
  COLUMNS_CACHE: { 'tenant:tenant-base-schema:checked': true },
  clearColumnsCache: vi.fn(),
  ensureColumns: vi.fn(async () => false),
  assertValidIdentifier: vi.fn(),
  getValidColumns: vi.fn(async () => ['id', 'doctor_id', 'date', 'position', 'created_date', 'updated_date', 'created_by']),
}));
vi.mock('../utils/queryHelpers.js', () => ({
  insertRow: vi.fn(async () => {}),
  updateRow: vi.fn(async () => {}),
  deleteRow: vi.fn(async () => {}),
  selectRow: vi.fn(async () => null),
  filterRows: filterRowsMock,
  bulkInsert: vi.fn(async () => {}),
}));
vi.mock('../utils/sqlMarshal.js', () => ({ fromSqlRow: (row: Record<string, unknown>) => row }));
vi.mock('../utils/realtime.js', () => ({
  broadcastPlanUpdate: vi.fn(),
  isPlanSyncEntity: vi.fn((entity: string) => entity === 'ShiftEntry'),
  buildRealtimeScope: vi.fn(() => 'scope'),
}));
vi.mock('../utils/webPush.js', () => ({ notifyDashboardChange: vi.fn(), notifyApprovers: vi.fn() }));
vi.mock('../utils/auditLog.js', () => ({ writeAuditLog: vi.fn(), enrichAuditDetails: vi.fn(async (_db: unknown, details: unknown) => details) }));
vi.mock('../utils/rotationMirror.js', () => ({
  createMirrorOverride: vi.fn(),
  syncMirrorAfterRotationWrite: vi.fn(),
  syncMirrorAfterSettingWrite: vi.fn(),
  syncMirrorAfterShiftWrites: vi.fn(),
  toIsoDate: vi.fn((value: unknown) => String(value)),
}));

import dbProxyRouter from '../routes/dbProxy.js';

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  vi.clearAllMocks();
  auditInserts.length = 0;
  visibilityMock.mockResolvedValue({ allowed: true, isAdmin: true, doctorId: null });
  filterRowsMock.mockResolvedValue([]);
  tenantPool.execute.mockImplementation(defaultTenantExecute);
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const request = req as Request & { db?: unknown; isCustomDb?: boolean; dbToken?: string };
    request.db = tenantPool;
    request.isCustomDb = true;
    request.dbToken = 'tenant';
    next();
  });
  app.use('/api/db', dbProxyRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('generic DB proxy plan release audit', () => {
  it('records a released schedule entry changed through the legacy write route', async () => {
    const response = await fetch(`${baseUrl}/api/db`, {
      method: 'POST',
      headers: { authorization: 'Bearer token', 'content-type': 'application/json', 'x-db-token': 'tenant' },
      body: JSON.stringify({
        action: 'create',
        entity: 'ShiftEntry',
        data: { id: 'shift-1', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' },
      }),
    });

    expect(response.status).toBe(200);
    expect(auditInserts).toHaveLength(1);
    expect(auditInserts[0].params).toEqual(expect.arrayContaining(['schedule', 'shift-1', '2026-04-15', 'created', 'admin-1']));
  });

  it('filtert Nicht-Admin-Lesezugriffe nach beiden Planfreigaben', async () => {
    visibilityMock.mockResolvedValue({ allowed: true, doctorId: null });
    filterRowsMock.mockResolvedValue([
      { id: 'service', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' },
      { id: 'absence', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Urlaub' },
    ]);
    tenantPool.execute.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM PlanReleaseSetting')) return [[{ status: 'released' }], []];
      if (sql.includes('FROM PlanRelease')) {
        if (params[0] === 'service_staffing') {
          return [[{
            id: 'service-draft', plan_type: 'service_staffing', period: 'day',
            start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft',
          }], []];
        }
        return [[], []];
      }
      if (sql.includes('FROM Workplace')) return [[{ name: 'Früh' }], []];
      return [[], []];
    });

    const response = await fetch(`${baseUrl}/api/db`, {
      method: 'POST',
      headers: { authorization: 'Bearer token', 'content-type': 'application/json', 'x-db-token': 'tenant' },
      body: JSON.stringify({ action: 'list', entity: 'ShiftEntry' }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([
      expect.objectContaining({ id: 'absence' }),
    ]);
  });
});
