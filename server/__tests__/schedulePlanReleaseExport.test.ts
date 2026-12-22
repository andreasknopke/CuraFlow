import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';

const listMock = vi.hoisted(() => vi.fn());
const visibilityMock = vi.hoisted(() => vi.fn());

vi.mock('../index.js', () => ({ db: { execute: vi.fn() } }));
vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = { sub: 'user-1', role: 'user' };
    next();
  },
}));
vi.mock('../utils/centralAbsences.js', () => ({ listShiftEntriesWithCentralAbsences: listMock }));
vi.mock('../utils/permissions.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/permissions.js')>(),
  loadScheduleVisibility: visibilityMock,
}));
vi.mock('../utils/auditEvents.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/auditEvents.js')>(),
  logDataExport: vi.fn(),
}));

import scheduleRouter from '../routes/schedule.js';

const tenantPool = {
  execute: vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('FROM PlanReleaseSetting')) return [[{ status: 'released' }], []];
    if (sql.includes('FROM PlanRelease')) {
      if (params[0] === 'service_staffing') {
        return [[{
          id: 'service-draft', plan_type: 'service_staffing', period: 'day',
          start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft',
        }], []];
      }
      return [[{
        id: 'schedule-released', plan_type: 'schedule', period: 'day',
        start_date: '2026-04-15', end_date: '2026-04-15', status: 'released',
      }], []];
    }
    if (sql.includes('FROM Doctor')) return [[
      { id: 'doctor-1', name: 'Dr. Export', initials: 'DE' },
      { id: 'doctor-2', name: 'Dr. Other', initials: 'DO' },
    ], []];
    if (sql.includes('FROM Workplace')) return [[{ name: 'Früh', category: 'Dienste', order: 1 }], []];
    return [[], []];
  }),
};

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;
let useTenant = true;

beforeEach(async () => {
  vi.clearAllMocks();
  useTenant = true;
  visibilityMock.mockResolvedValue({ allowed: true, doctorId: null });
  listMock.mockResolvedValue([{
    id: 'service-1', doctor_id: 'doctor-1', doctor_name: 'Dr. Export',
    date: '2026-04-15', position: 'Früh',
  }]);

  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const request = req as Request & { db?: unknown; isCustomDb?: boolean };
    request.db = useTenant ? tenantPool : undefined;
    request.isCustomDb = useTenant;
    next();
  });
  app.use('/api/schedule', scheduleRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function exportedText(response: Awaited<ReturnType<typeof fetch>>): Promise<string> {
  expect(response.status).toBe(200);
  const body = await response.json() as { file: string };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(body.file, 'base64'));
  const values: string[] = [];
  workbook.eachSheet((sheet) => {
    sheet.eachRow((row) => {
      row.eachCell((cell) => values.push(String(cell.value ?? '')));
    });
  });
  return values.join('\n');
}

describe('Planfreigabe in Excel-Exporten', () => {
  it('verweigert Exporte ohne aufgelösten Mandanten statt Daten ungefiltert auszugeben', async () => {
    useTenant = false;
    const response = await fetch(`${baseUrl}/api/schedule/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Mandant konnte nicht aufgelöst werden.',
    });
    expect(listMock).not.toHaveBeenCalled();
  });

  it('enthält einen nicht freigegebenen Diensteintrag nicht im Export', async () => {
    const response = await fetch(`${baseUrl}/api/schedule/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    expect(await exportedText(response)).not.toContain('Dr. Export');
  });

  it('beschränkt Exporte ohne Fremdsicht auf die eigene Dienstperson', async () => {
    visibilityMock.mockResolvedValue({ allowed: false, doctorId: 'doctor-1', isAdmin: false });
    listMock.mockResolvedValue([
      { id: 'own', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Spät' },
      { id: 'other', doctor_id: 'doctor-2', date: '2026-04-15', position: 'Spät' },
    ]);

    const response = await fetch(`${baseUrl}/api/schedule/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    const text = await exportedText(response);
    expect(text).toContain('Dr. Export');
    expect(text).not.toContain('Dr. Other');
  });

  it('beschränkt auch den Mitarbeiterplan-Export auf die eigene Dienstperson', async () => {
    visibilityMock.mockResolvedValue({ allowed: false, doctorId: 'doctor-1', isAdmin: false });
    listMock.mockResolvedValue([
      { id: 'own', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Spät' },
      { id: 'other', doctor_id: 'doctor-2', date: '2026-04-15', position: 'Spät' },
    ]);

    const response = await fetch(`${baseUrl}/api/schedule/export-staff-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    const text = await exportedText(response);
    expect(text).toContain('Dr. Export');
    expect(text).not.toContain('Dr. Other');
  });

  it('lässt Admins auch nicht freigegebene Mitarbeiterplan-Einträge exportieren', async () => {
    visibilityMock.mockResolvedValue({ allowed: true, doctorId: null, isAdmin: true });
    const response = await fetch(`${baseUrl}/api/schedule/export-staff-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    expect(await exportedText(response)).toContain('Früh');
  });

  it('filtert dieselben Einträge auch im Mitarbeiterplan-Export', async () => {
    const response = await fetch(`${baseUrl}/api/schedule/export-staff-plan`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: '2026-04-15', endDate: '2026-04-15', nameMode: 'fullName' }),
    });

    expect(await exportedText(response)).not.toContain('Früh');
  });
});
