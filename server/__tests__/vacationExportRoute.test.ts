/**
 * `POST /api/vacation/export` — the Excel export behind the Abwesenheiten
 * page's Export/Print menu.
 *
 * The route loads the tenant employees, merges the central absences through
 * `listShiftEntriesWithCentralAbsences` (mocked here), builds the employee ×
 * day matrix and returns the workbook as base64. Tests decode the workbook so
 * the scoping rules (admin vs. read-only) are verified against what the user
 * actually downloads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';

const listShiftsMock = vi.hoisted(() => vi.fn());
const logDataExportMock = vi.hoisted(() => vi.fn());
const masterExecuteMock = vi.hoisted(() => vi.fn());

vi.mock('../index.js', () => ({
  db: { execute: masterExecuteMock },
  getTenantDb: vi.fn(),
}));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    const role = req.headers['x-test-role'];
    const doctorId = req.headers['x-test-doctor'];
    (req as Request & { user?: unknown }).user = {
      sub: 'user-1',
      role: typeof role === 'string' ? role : 'admin',
      doctor_id: typeof doctorId === 'string' ? doctorId : undefined,
    };
    next();
  },
}));

vi.mock('../utils/permissions.js', () => ({
  requirePermission: () => (_req: Request, _res: Response, next: NextFunction) => next(),
  checkAdminPermission: vi.fn(async () => ({ allowed: true })),
}));

vi.mock('../utils/centralAbsences.js', () => ({
  listShiftEntriesWithCentralAbsences: listShiftsMock,
}));

vi.mock('../utils/vacationCentralAbsences.js', () => ({
  fetchCentralAbsencesForDoctor: vi.fn(),
  fetchCentralEntitlementsForTenant: vi.fn(),
  VACATION_ABSENCE_POSITIONS: ['Urlaub', 'Schichturlaub', 'Krank', 'Frei', 'Dienstreise', 'Nicht verfügbar'],
  VACATION_ABSENCE_POSITIONS_SET: new Set(['Urlaub', 'Schichturlaub', 'Krank', 'Frei', 'Dienstreise', 'Nicht verfügbar']),
}));

vi.mock('../utils/shiftVacationEntitlement.js', () => ({
  getShiftVacationEntitlement: vi.fn(),
  setShiftVacationEntitlement: vi.fn(),
  carryOverShiftVacation: vi.fn(),
  listShiftVacationDays: vi.fn(),
  setShiftVacationDay: vi.fn(),
  removeShiftVacationDay: vi.fn(),
}));

vi.mock('../utils/tisowareTenantRefresh.js', () => ({
  refreshTenantTisowareAbsences: vi.fn(),
  createTisowareRefreshStore: vi.fn(() => ({})),
}));

vi.mock('../utils/tenantGroups.js', () => ({
  resolveTenantIdFromToken: vi.fn(),
}));

vi.mock('../utils/auditEvents.js', () => ({
  logDataExport: logDataExportMock,
}));

import vacationRouter from '../routes/vacation.js';

const DOCTORS = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', order: 1, is_active: 1 },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', order: 2, is_active: 1 },
];

/** 2026-04-15 is day 104 of the year → column 2 + 104 = 106. */
const APRIL_15_COLUMN = 106;
/** 2026-04-16 → column 107. */
const APRIL_16_COLUMN = 107;

const tenantExecuteMock = vi.fn();

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  listShiftsMock.mockReset();
  logDataExportMock.mockReset();
  logDataExportMock.mockResolvedValue(undefined);
  masterExecuteMock.mockReset();
  tenantExecuteMock.mockReset();
  tenantExecuteMock.mockImplementation(async (sql: string) => {
    if (String(sql).includes('FROM Doctor')) return [DOCTORS, []];
    throw new Error(`Unmocked SQL: ${sql}`);
  });

  const app = express();
  app.use(express.json());
  // Stand-in for tenantDbMiddleware: every test runs in a tenant context.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const request = req as Request & { db?: unknown; isCustomDb?: boolean };
    request.db = { execute: tenantExecuteMock };
    request.isCustomDb = true;
    next();
  });
  app.use('/api/vacation', vacationRouter);

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function postExport(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/api/vacation/export`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function readWorkbook(base64: string): Promise<ExcelJS.Worksheet> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(base64, 'base64') as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet('Abwesenheiten');
  if (!sheet) throw new Error('Worksheet "Abwesenheiten" fehlt');
  return sheet;
}

function firstColumnValues(sheet: ExcelJS.Worksheet): string[] {
  const values: string[] = [];
  sheet.eachRow((row) => {
    const value = row.getCell(1).value;
    if (typeof value === 'string') values.push(value);
  });
  return values;
}

describe('POST /api/vacation/export', () => {
  it('rejects a missing or invalid year', async () => {
    const response = await postExport({});

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining('year'),
    });
    expect(listShiftsMock).not.toHaveBeenCalled();
  });

  it('exports employees × days with absence codes, skips services and logs the export', async () => {
    listShiftsMock.mockResolvedValue([
      { date: '2026-04-15', position: 'Urlaub', doctor_id: 'd1' },
      { date: '2026-04-15', position: 'Frühdienst', doctor_id: 'd1' },
      { date: '2026-04-16', position: 'Krank', doctor_id: 'd2' },
    ]);

    const response = await postExport({ year: 2026 });

    expect(response.status).toBe(200);
    const json = await response.json() as { file: string };
    const sheet = await readWorkbook(json.file);

    expect(sheet.getRow(2).getCell(1).value).toBe('Anna Meyer');
    expect(sheet.getRow(2).getCell(APRIL_15_COLUMN).value).toBe('U');
    expect(sheet.getRow(2).getCell(APRIL_16_COLUMN).value).toBe('');
    expect(sheet.getRow(3).getCell(1).value).toBe('Bruno Kern');
    expect(sheet.getRow(3).getCell(APRIL_15_COLUMN).value).toBe('');
    expect(sheet.getRow(3).getCell(APRIL_16_COLUMN).value).toBe('K');

    const values = firstColumnValues(sheet);
    expect(values).toContain('U = Urlaub');
    expect(values).toContain('K = Krank');
    expect(values).not.toContain('Frühdienst');

    expect(logDataExportMock).toHaveBeenCalledWith(
      expect.objectContaining({ execute: tenantExecuteMock }),
      expect.objectContaining({
        exportType: 'vacation_excel',
        format: 'xlsx',
        scope: expect.objectContaining({ year: 2026, doctorIds: ['d1', 'd2'] }),
      }),
    );
  });

  it('exports only the requested employees', async () => {
    listShiftsMock.mockResolvedValue([
      { date: '2026-04-15', position: 'Urlaub', doctor_id: 'd1' },
      { date: '2026-04-15', position: 'Krank', doctor_id: 'd2' },
    ]);

    const response = await postExport({ year: 2026, doctorIds: ['d2'] });

    expect(response.status).toBe(200);
    const { file } = await response.json() as { file: string };
    const sheet = await readWorkbook(file);

    const names = firstColumnValues(sheet).filter((value) => value === 'Anna Meyer' || value === 'Bruno Kern');
    expect(names).toEqual(['Bruno Kern']);
    expect(sheet.getRow(2).getCell(APRIL_15_COLUMN).value).toBe('K');
  });

  it('scopes a non-admin to their own employee and the positions their view offers', async () => {
    listShiftsMock.mockResolvedValue([
      { date: '2026-04-15', position: 'Urlaub', doctor_id: 'd1' },
      { date: '2026-04-16', position: 'Krank', doctor_id: 'd1' },
      { date: '2026-04-15', position: 'Krank', doctor_id: 'd2' },
    ]);

    const response = await postExport(
      { year: 2026, doctorIds: ['d2'] },
      { 'x-test-role': 'user', 'x-test-doctor': 'd1' },
    );

    expect(response.status).toBe(200);
    const { file } = await response.json() as { file: string };
    const sheet = await readWorkbook(file);

    const names = firstColumnValues(sheet).filter((value) => value === 'Anna Meyer' || value === 'Bruno Kern');
    expect(names).toEqual(['Anna Meyer']);
    expect(sheet.getRow(2).getCell(APRIL_15_COLUMN).value).toBe('U');
    // "Krank" is not part of the read-only view, so it is not exported.
    expect(sheet.getRow(2).getCell(APRIL_16_COLUMN).value).toBe('');
  });

  it('denies a non-admin without a linked employee record', async () => {
    const response = await postExport({ year: 2026 }, { 'x-test-role': 'user' });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining('Mitarbeiterprofil'),
    });
    expect(listShiftsMock).not.toHaveBeenCalled();
  });
});
