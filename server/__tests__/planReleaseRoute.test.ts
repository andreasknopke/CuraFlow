import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const saveReleaseMock = vi.hoisted(() => vi.fn());
const setMinimumMock = vi.hoisted(() => vi.fn());
const permissionMock = vi.hoisted(() => vi.fn());
const visibilityMock = vi.hoisted(() => vi.fn());
const auditMock = vi.hoisted(() => vi.fn());
const releasesMock = vi.hoisted(() => vi.fn());
const minimumMock = vi.hoisted(() => vi.fn());
const changesMock = vi.hoisted(() => vi.fn());
const actorNamesMock = vi.hoisted(() => vi.fn());

vi.mock('../index.js', () => ({ db: { execute: vi.fn() } }));
vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = { sub: 'admin-1', role: 'admin' };
    next();
  },
}));
vi.mock('../utils/permissions.js', () => ({
  checkAdminPermission: permissionMock,
  loadScheduleVisibility: visibilityMock,
}));
vi.mock('../utils/planReleaseService.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/planReleaseService.js')>(),
  savePlanRelease: saveReleaseMock,
  setMinimumReleaseStatus: setMinimumMock,
  getPlanReleases: releasesMock,
  getMinimumReleaseStatus: minimumMock,
  listPlanReleaseChanges: changesMock,
  resolvePlanReleaseActorNames: actorNamesMock,
}));
vi.mock('../utils/auditEvents.js', () => ({ logPlanChange: auditMock }));

import planReleaseRouter from '../routes/planRelease.js';

const TENANT_POOL = { name: 'tenant-pool' };
let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  vi.clearAllMocks();
  permissionMock.mockResolvedValue({ allowed: true });
  visibilityMock.mockResolvedValue({ allowed: true, isAdmin: true, doctorId: null });
  saveReleaseMock.mockResolvedValue(undefined);
  setMinimumMock.mockResolvedValue(undefined);
  auditMock.mockResolvedValue(undefined);
  releasesMock.mockResolvedValue([]);
  minimumMock.mockResolvedValue('released');
  changesMock.mockResolvedValue([]);
  actorNamesMock.mockImplementation(async (_db, changes) => changes);

  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const request = req as Request & { db?: unknown; isCustomDb?: boolean };
    const tenant = req.headers['x-tenant'] === '1';
    request.db = tenant ? TENANT_POOL : { name: 'master-pool' };
    request.isCustomDb = tenant;
    next();
  });
  app.use('/api/plan-release', planReleaseRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function request(path: string, body?: unknown, tenant = true): Promise<globalThis.Response> {
  return fetch(`${baseUrl}/api/plan-release${path}`, {
    method: body === undefined ? 'GET' : 'PUT',
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(tenant ? { 'x-tenant': '1' } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('Planfreigabe-Route', () => {
  it('verweigert den Zugriff ohne aufgelösten Mandanten', async () => {
    const response = await request('/schedule/2026-04-01/2026-04-30', undefined, false);

    expect(response.status).toBe(403);
    expect(permissionMock).not.toHaveBeenCalled();
  });

  it('verweigert Änderungen ohne das gesonderte Freigaberecht', async () => {
    permissionMock.mockResolvedValue({ allowed: false });

    const response = await request('/schedule/2026-04-01/2026-04-30', {
      planType: 'schedule', period: 'month', startDate: '2026-04-01', endDate: '2026-04-30', status: 'released',
    });

    expect(response.status).toBe(403);
    expect(saveReleaseMock).not.toHaveBeenCalled();
  });

  it('lässt berechtigte Planleser die Änderungshistorie für Zellmarker lesen', async () => {
    permissionMock.mockResolvedValue({ allowed: false });
    changesMock.mockResolvedValue([{ id: 'change-1', shift_id: 'shift-1', action: 'updated' }]);

    const response = await request('/schedule/2026-04-01/2026-04-30');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { changes: [{ id: 'change-1' }] } });
    expect(changesMock).toHaveBeenCalledOnce();
  });

  it('zeigt Admins ohne Freigaberecht Änderungen nach der Freigabe', async () => {
    permissionMock.mockResolvedValue({ allowed: false });
    changesMock.mockResolvedValue([{ id: 'change-1', shift_id: 'shift-1', action: 'updated' }]);

    const response = await request('/schedule/2026-04-01/2026-04-30');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { changes: [{ id: 'change-1' }] } });
  });

  it('ergänzt die Änderungshistorie um die Admin-Namen', async () => {
    changesMock.mockResolvedValue([{ id: 'change-1', actor_id: 'admin-1' }]);
    actorNamesMock.mockResolvedValue([{ id: 'change-1', actor_id: 'admin-1', actor_name: 'Dr. Admin' }]);

    const response = await request('/schedule/2026-04-01/2026-04-30');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { changes: [{ id: 'change-1', actor_name: 'Dr. Admin' }] },
    });
    expect(actorNamesMock).toHaveBeenCalledWith(expect.anything(), [{ id: 'change-1', actor_id: 'admin-1' }]);
  });

  it('speichert eine Monatsfreigabe und protokolliert sie', async () => {
    const response = await request('/schedule/2026-04-01/2026-04-30', {
      planType: 'schedule', period: 'month', startDate: '2026-04-01', endDate: '2026-04-30', status: 'released',
    });

    expect(response.status).toBe(200);
    expect(saveReleaseMock).toHaveBeenCalledWith(TENANT_POOL, {
      planType: 'schedule', period: 'month', startDate: '2026-04-01', endDate: '2026-04-30', status: 'released',
    }, { id: 'admin-1', email: undefined });
    expect(auditMock).toHaveBeenCalledOnce();
  });

  it('liest den mandantenweiten Mindeststatus für den Adminbereich', async () => {
    minimumMock.mockResolvedValue('review');

    const response = await request('/minimum-status');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: 'review' });
  });

  it('speichert den mandantenweiten Mindeststatus', async () => {
    const response = await request('/minimum-status', { status: 'review' });

    expect(response.status).toBe(200);
    expect(setMinimumMock).toHaveBeenCalledWith(TENANT_POOL, 'review', { id: 'admin-1', email: undefined });
  });
});
