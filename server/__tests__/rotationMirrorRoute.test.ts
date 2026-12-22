/**
 * POST /api/rotation-mirror/sync — the manual/safety-net trigger for mirror
 * mode. It writes ShiftEntry rows, so it must demand a resolved tenant pool and
 * `can_edit_schedule`, and it must reject nonsensical windows.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const syncMock = vi.hoisted(() => vi.fn());
const permissionMock = vi.hoisted(() => vi.fn());
const masterExecute = vi.hoisted(() => vi.fn());
const realtimeScopeMock = vi.hoisted(() => vi.fn(() => ({ scope: 'tenant-a' })));

vi.mock('../index.js', () => ({ db: { execute: masterExecute } }));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = {
      sub: 'user-1',
      email: 'user@example.test',
      role: 'admin',
    };
    next();
  },
}));

vi.mock('../utils/permissions.js', () => ({
  checkAdminPermission: permissionMock,
}));

vi.mock('../utils/realtime.js', () => ({
  buildRealtimeScope: realtimeScopeMock,
}));

vi.mock('../utils/rotationMirror.js', () => ({
  defaultMirrorWindow: () => ({ dateFrom: '2026-01-01', dateTo: '2027-12-31' }),
  syncTrainingRotationMirror: syncMock,
}));

import rotationMirrorRouter from '../routes/rotationMirror.js';

interface TenantAwareRequest extends Request {
  db?: unknown;
  dbToken?: string;
  isCustomDb?: boolean;
}

const TENANT_POOL = { name: 'tenant-pool' };

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  syncMock.mockReset();
  syncMock.mockResolvedValue({ disabled: false, created: 2, deleted: 1 });
  permissionMock.mockReset();
  permissionMock.mockResolvedValue({ allowed: true });
  masterExecute.mockReset();
  realtimeScopeMock.mockClear();

  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const tenant = req.headers['x-tenant'] === '1';
    const request = req as TenantAwareRequest;
    request.db = tenant ? TENANT_POOL : { name: 'master-pool' };
    request.dbToken = tenant ? 'tenant-a' : undefined;
    request.isCustomDb = tenant;
    next();
  });
  app.use('/api/rotation-mirror', rotationMirrorRouter);

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function post(body: unknown, tenant = true): Promise<globalThis.Response> {
  return fetch(`${baseUrl}/api/rotation-mirror/sync`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(tenant ? { 'x-tenant': '1' } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/rotation-mirror/sync', () => {
  it('denies the sync when no tenant pool was resolved', async () => {
    const response = await post({}, false);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Mandant konnte nicht aufgelöst werden.',
    });
    expect(syncMock).not.toHaveBeenCalled();
    expect(masterExecute).not.toHaveBeenCalled();
  });

  it('denies the sync without can_edit_schedule', async () => {
    permissionMock.mockResolvedValue({ allowed: false });

    const response = await post({});

    expect(response.status).toBe(403);
    expect(syncMock).not.toHaveBeenCalled();
  });

  it('rejects a malformed date with 422', async () => {
    const response = await post({ dateFrom: '01.01.2026' });

    expect(response.status).toBe(422);
    expect(syncMock).not.toHaveBeenCalled();
  });

  it('rejects a reversed window with 422', async () => {
    const response = await post({ dateFrom: '2026-02-01', dateTo: '2026-01-01' });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: 'dateFrom darf nicht nach dateTo liegen',
    });
    expect(syncMock).not.toHaveBeenCalled();
  });

  it('rejects an excessively wide window with 422', async () => {
    const response = await post({ dateFrom: '2026-01-01', dateTo: '2030-12-31' });

    expect(response.status).toBe(422);
    expect(syncMock).not.toHaveBeenCalled();
  });

  it('syncs the default window for the tenant', async () => {
    const response = await post({});

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      data: { disabled: false, created: 2, deleted: 1 },
    });
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(syncMock.mock.calls[0][0]).toMatchObject({
      tenantDb: TENANT_POOL,
      dateFrom: '2026-01-01',
      dateTo: '2027-12-31',
      actor: { id: 'user-1', email: 'user@example.test' },
      realtimeScope: { scope: 'tenant-a' },
    });
    expect(syncMock.mock.calls[0][0].doctorId).toBeUndefined();
  });

  it('syncs the requested window and doctor', async () => {
    const response = await post({
      dateFrom: '2026-01-05',
      dateTo: '2026-01-31',
      doctorId: 'doc-1',
    });

    expect(response.status).toBe(200);
    expect(syncMock.mock.calls[0][0]).toMatchObject({
      dateFrom: '2026-01-05',
      dateTo: '2026-01-31',
      doctorId: 'doc-1',
    });
  });
});
