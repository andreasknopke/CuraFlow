import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const listMock = vi.hoisted(() => vi.fn());
const releasesMock = vi.hoisted(() => vi.fn());
const minimumMock = vi.hoisted(() => vi.fn());
const accessMock = vi.hoisted(() => vi.fn());
const permissionMock = vi.hoisted(() => vi.fn());
const dispatchMock = vi.hoisted(() => vi.fn());
const recordChangesMock = vi.hoisted(() => vi.fn());
const planTypeFilterMock = vi.hoisted(() => vi.fn());

vi.mock('../index.js', () => ({ db: { execute: vi.fn() } }));
vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = {
      sub: 'user-1',
      role: req.headers['x-test-admin'] === '1' ? 'admin' : 'user',
    };
    next();
  },
}));
vi.mock('../utils/permissions.js', () => ({
  loadScheduleVisibility: accessMock,
  checkAdminPermission: permissionMock,
}));
vi.mock('../repos/registry.js', () => ({ dispatchEntityAction: dispatchMock }));
vi.mock('../repos/entityDescriptors.js', () => ({ registerAllEntityDescriptors: vi.fn() }));
vi.mock('../utils/planReleaseService.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/planReleaseService.js')>(),
  getPlanReleases: releasesMock,
  getMinimumReleaseStatus: minimumMock,
  recordReleasedPlanChanges: recordChangesMock,
  filterEntriesByPlanType: planTypeFilterMock,
}));
vi.mock('../utils/centralAbsences.js', () => ({ listShiftEntriesWithCentralAbsences: listMock }));

import planEntriesRouter from '../routes/planEntries.js';

const TENANT_POOL = { name: 'tenant-pool' };
let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  vi.clearAllMocks();
  accessMock.mockResolvedValue({ allowed: true, doctorId: null, isAdmin: false });
  permissionMock.mockResolvedValue({ allowed: true });
  dispatchMock.mockImplementation(async (context) => context.data);
  listMock.mockResolvedValue([
    { id: 'draft', date: '2026-04-15' },
    { id: 'released', date: '2026-04-16' },
  ]);
  releasesMock.mockResolvedValue([
    { id: 'draft', plan_type: 'schedule', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft' },
  ]);
  minimumMock.mockResolvedValue('review');
  planTypeFilterMock.mockImplementation(async (_pool, entries) => entries);

  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const request = req as Request & { db?: unknown; isCustomDb?: boolean };
    request.db = TENANT_POOL;
    request.isCustomDb = true;
    next();
  });
  app.use('/api/plan-entries', planEntriesRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('Plan-Eintrags-Endpunkt', () => {
  it('filtert nicht freigegebene Tage für Nicht-Admins serverseitig', async () => {
    const response = await fetch(`${baseUrl}/api/plan-entries/schedule?startDate=2026-04-15&endDate=2026-04-16`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { entries: [{ id: 'released', date: '2026-04-16' }] },
    });
    expect(listMock).toHaveBeenCalledWith(expect.objectContaining({
      tenantDb: TENANT_POOL,
      filters: { date: { $gte: '2026-04-15', $lte: '2026-04-16' } },
    }));
  });

  it('wendet beim Dienstplanmodul die Freigaben der Dienstbesetzung an', async () => {
    listMock.mockResolvedValue([
      { id: 'service', date: '2026-04-15', position: 'Früh' },
      { id: 'absence', date: '2026-04-16', position: 'Urlaub' },
    ]);
    planTypeFilterMock.mockImplementation(async (_pool, entries) => entries.filter((entry) => entry.position === 'Früh'));
    releasesMock.mockResolvedValue([
      { id: 'service-draft', plan_type: 'service_staffing', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft' },
    ]);

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing?startDate=2026-04-15&endDate=2026-04-16`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { entries: [], planType: 'service_staffing' } });
    expect(planTypeFilterMock).toHaveBeenCalledWith(TENANT_POOL, expect.any(Array), 'service_staffing');
    expect(releasesMock).toHaveBeenCalledWith(TENANT_POOL, '2026-04-15', '2026-04-16', 'service_staffing');
  });

  it('verbirgt Diensteintraege, wenn auch der Gesamtplan nicht freigegeben ist', async () => {
    listMock.mockResolvedValue([
      { id: 'service', date: '2026-04-15', position: 'Früh' },
    ]);
    planTypeFilterMock.mockImplementation(async (_pool, entries, planType) => (
      planType === 'service_staffing' ? entries.filter((entry) => entry.position === 'Früh') : entries
    ));
    releasesMock.mockImplementation(async (_pool, _startDate, _endDate, planType) => (
      planType === 'schedule'
        ? [{ id: 'schedule-draft', plan_type: 'schedule', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft' }]
        : [{ id: 'service-released', plan_type: 'service_staffing', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'released' }]
    ));

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing?startDate=2026-04-15&endDate=2026-04-15`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { entries: [] } });
  });

  it('verbirgt Diensteinträge im Gesamtplan, wenn die Dienstbesetzung nicht freigegeben ist', async () => {
    listMock.mockResolvedValue([
      { id: 'service', date: '2026-04-15', position: 'Früh' },
    ]);
    planTypeFilterMock.mockImplementation(async (_pool, entries, planType) => (
      planType === 'service_staffing' ? entries.filter((entry) => entry.position === 'Früh') : entries
    ));
    releasesMock.mockImplementation(async (_pool, _startDate, _endDate, planType) => (
      planType === 'schedule'
        ? [{ id: 'schedule-released', plan_type: 'schedule', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'released' }]
        : [{ id: 'service-draft', plan_type: 'service_staffing', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft' }]
    ));

    const response = await fetch(`${baseUrl}/api/plan-entries/schedule?startDate=2026-04-15&endDate=2026-04-15`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { entries: [] } });
  });

  it('beachtet das Limit nach der Freigabefilterung', async () => {
    listMock.mockResolvedValue([
      { id: 'first', date: '2026-04-16', position: 'Früh' },
      { id: 'second', date: '2026-04-17', position: 'Spät' },
    ]);
    releasesMock.mockResolvedValue([]);

    const response = await fetch(`${baseUrl}/api/plan-entries/schedule?startDate=2026-04-16&endDate=2026-04-17&limit=1`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { entries: [{ id: 'first', date: '2026-04-16' }] },
    });
  });

  it('behält die eigene-Dienst-Regel für Nicht-Admins bei', async () => {
    accessMock.mockResolvedValue({ allowed: false, doctorId: 'doctor-1', isAdmin: false });

    await fetch(`${baseUrl}/api/plan-entries/schedule?startDate=2026-04-15&endDate=2026-04-16`);

    expect(listMock.mock.calls[0][0].filters).toMatchObject({ doctor_id: 'doctor-1' });
  });

  it('behandelt ein per JWT als Admin markiertes, in der Datenbank degradiertes Konto als Nicht-Admin', async () => {
    accessMock.mockResolvedValue({ allowed: true, doctorId: null, isAdmin: false });

    const response = await fetch(`${baseUrl}/api/plan-entries/schedule?startDate=2026-04-15&endDate=2026-04-16`, {
      headers: { 'x-test-admin': '1' },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { entries: [{ id: 'released', date: '2026-04-16' }] },
    });
  });

  it('akzeptiert zusätzliche Planeintrag-Felder beim Aktualisieren und delegiert an die Registry', async () => {
    const previous = { id: 'shift-1', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' };
    listMock.mockResolvedValue([previous]);
    dispatchMock.mockImplementation(async (context) => {
      if (context.action === 'get') return previous;
      return { ...previous, ...context.data };
    });

    const response = await fetch(`${baseUrl}/api/plan-entries/schedule/shift-1`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ timeslot_id: 'timeslot-2', notes: 'nach Freigabe geändert' }),
    });

    expect(response.status).toBe(200);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      action: 'update',
      id: 'shift-1',
      data: { timeslot_id: 'timeslot-2', notes: 'nach Freigabe geändert' },
    }));
    expect(recordChangesMock).toHaveBeenCalledOnce();
  });

  it('protokolliert Bulk-Erzeugungen nach der Freigabe', async () => {
    dispatchMock.mockImplementation(async (context) => context.bulkData);

    const response = await fetch(`${baseUrl}/api/plan-entries/schedule/bulk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: [
        { doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' },
        { doctor_id: 'doctor-2', date: '2026-04-16', position: 'Spät' },
      ] }),
    });

    expect(response.status).toBe(201);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({ action: 'bulkCreate' }));
    expect(recordChangesMock).toHaveBeenCalledWith(TENANT_POOL, expect.any(Array), 'created', expect.any(Object));
  });

  it('protokolliert Bulk-Löschungen nach der Freigabe', async () => {
    dispatchMock.mockResolvedValue([{ id: 'shift-1', date: '2026-04-15', position: 'Früh' }]);

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing/bulk`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['shift-1'] }),
    });

    expect(response.status).toBe(204);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({ action: 'bulkDelete', bulkIds: ['shift-1'] }));
    expect(recordChangesMock).toHaveBeenCalledWith(TENANT_POOL, expect.any(Array), 'deleted', expect.any(Object));
  });

  it('verweigert das Löschen eines Nicht-Dienst-Eintrags über den Dienstbesetzungs-Endpunkt', async () => {
    listMock.mockResolvedValue([{ id: 'shift-1', date: '2026-04-15', position: 'Urlaub' }]);
    planTypeFilterMock.mockImplementation(async (_pool, entries) => entries.filter((entry) => entry.position === 'Früh'));

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing/shift-1`, { method: 'DELETE' });

    expect(response.status).toBe(422);
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('verweigert das Massenlöschen fremder Planarten vor der Registry', async () => {
    listMock.mockResolvedValue([{ id: 'shift-1', date: '2026-04-15', position: 'Urlaub' }]);
    planTypeFilterMock.mockImplementation(async (_pool, entries) => entries.filter((entry) => entry.position === 'Früh'));
    dispatchMock.mockResolvedValue([]);

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing/bulk`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['shift-1'] }),
    });

    expect(response.status).toBe(422);
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('verweigert Nicht-Dienst-Einträge über den Dienstbesetzungs-Endpunkt', async () => {
    planTypeFilterMock.mockImplementation(async (_pool, entries) => (
      entries.filter((entry) => entry.position === 'Früh')
    ));

    const response = await fetch(`${baseUrl}/api/plan-entries/service_staffing`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        doctor_id: 'doctor-1', date: '2026-04-15', position: 'Urlaub',
      }),
    });

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Planeintrag passt nicht zur Planart',
    });
    expect(dispatchMock).not.toHaveBeenCalled();
  });

  it('delegiert Plan-Schreibzugriffe vollständig an die Entity-Registry', async () => {
    const response = await fetch(`${baseUrl}/api/plan-entries/schedule`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        doctor_id: 'doctor-1',
        date: '2026-04-15',
        position: 'Früh',
        timeslot_id: 'timeslot-1',
        notes: 'beim Admin geändert',
      }),
    });

    expect(response.status).toBe(201);
    expect(dispatchMock).toHaveBeenCalledWith(expect.objectContaining({
      tableName: 'ShiftEntry',
      action: 'create',
      dbPool: TENANT_POOL,
      isTenantDb: true,
      data: expect.objectContaining({ timeslot_id: 'timeslot-1', notes: 'beim Admin geändert' }),
    }));
  });
});
