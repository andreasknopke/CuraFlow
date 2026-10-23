/**
 * The absence/assignment conflict scan reads tenant tables (Doctor, Workplace,
 * ShiftEntry). After login the client can call this endpoint before a tenant
 * token is active; without the guard below tenantDbMiddleware leaves the master
 * pool on the request, the scan hits tables that only exist per tenant, and the
 * resulting SQL error is reported to the user as a "Datenbankproblem" toast.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const scanMock = vi.hoisted(() => vi.fn());
const masterExecute = vi.hoisted(() => vi.fn());

vi.mock('../index.js', () => ({ db: { execute: masterExecute } }));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = { sub: 'user-1', role: 'admin' };
    next();
  },
}));

vi.mock('../utils/permissions.js', () => ({
  checkAdminPermission: vi.fn(async () => ({ allowed: true })),
}));

vi.mock('../utils/absenceAssignmentConflicts.js', () => ({
  scanAbsenceAssignmentConflicts: scanMock,
}));

import absenceConflictsRouter from '../routes/absenceConflicts.js';

interface TenantAwareRequest extends Request {
  db?: unknown;
  isCustomDb?: boolean;
}

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

beforeEach(async () => {
  scanMock.mockReset();
  scanMock.mockResolvedValue([]);
  masterExecute.mockReset();

  const app = express();
  // Stand-in for tenantDbMiddleware: the header decides whether a tenant pool
  // was resolved (isCustomDb), exactly like the real middleware.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const tenant = req.headers['x-tenant'] === '1';
    const request = req as TenantAwareRequest;
    request.db = tenant ? { name: 'tenant-pool' } : { name: 'master-pool' };
    request.isCustomDb = tenant;
    next();
  });
  app.use('/api/absence-conflicts', absenceConflictsRouter);

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('GET /api/absence-conflicts', () => {
  it('denies the scan when no tenant pool was resolved', async () => {
    const response = await fetch(`${baseUrl}/api/absence-conflicts`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Mandant konnte nicht aufgelöst werden.',
    });
    // Critically: no tenant query may run against the master pool.
    expect(scanMock).not.toHaveBeenCalled();
    expect(masterExecute).not.toHaveBeenCalled();
  });

  it('scans the tenant when a tenant pool was resolved', async () => {
    const response = await fetch(`${baseUrl}/api/absence-conflicts`, {
      headers: { 'x-tenant': '1' },
    });

    expect(response.status).toBe(200);
    expect(scanMock).toHaveBeenCalledTimes(1);
    expect(scanMock.mock.calls[0][0]).toEqual({ name: 'tenant-pool' });
  });
});
