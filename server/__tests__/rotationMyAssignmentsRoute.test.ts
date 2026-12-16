/**
 * Route contract for the personal Springerpool read path.
 *
 * The employee must be taken from the JWT — a client-supplied employee id would
 * let anyone read a colleague's stints, and the pool roster is personnel data.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const state = vi.hoisted(() => ({
  user: { sub: 'user-1', doctor_id: 'doctor-1' } as Record<string, unknown>,
  masterExecute: vi.fn(),
}));

vi.mock('../index.js', () => ({ db: { execute: state.masterExecute } }));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = state.user;
    next();
  },
}));

import rotationsRouter from '../routes/rotations.js';

interface TenantAwareRequest extends Request {
  db?: unknown;
}

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

const assignmentRow = {
  id: 'a1',
  date: '2026-12-15',
  rotation_workplace_id: 'w1',
  workplace_name: 'Gyn 1',
  group_id: 3,
  ward_tenant_id: 'tenant-gyn1',
  group_name: 'Gynäkologie Springerpool',
  timeslot_id: 9,
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '15:00:00',
  start_time: null,
  end_time: null,
  released_at: null,
};

/** Answers master queries; the tenant pool only carries Doctor.central_employee_id. */
function installDbAnswers() {
  state.masterExecute.mockImplementation(async (sql: string) => {
    if (/EmployeeTenantAssignment/.test(sql)) return [[], []];
    if (/FROM rotation_assignment/.test(sql)) return [[assignmentRow], []];
    if (/FROM db_tokens/.test(sql)) return [[{ id: 'tenant-gyn1', name: 'Station Gyn 1' }], []];
    return [[], []];
  });
}

beforeEach(async () => {
  state.user = { sub: 'user-1', doctor_id: 'doctor-1' };
  state.masterExecute.mockReset();
  installDbAnswers();

  const app = express();
  app.use((req: Request, _res: Response, next: NextFunction) => {
    // Stand-in for tenantDbMiddleware.
    (req as TenantAwareRequest).db = { name: 'tenant-pool' };
    next();
  });
  app.use('/api/rotations', rotationsRouter);

  server = app.listen(0);
  await new Promise((resolve) => { server.once('listening', resolve); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => { server.close(resolve); });
});

describe('GET /api/rotations/my-assignments', () => {
  it('returns the caller\'s own stints with workplace, unit and times', async () => {
    const response = await fetch(`${baseUrl}/api/rotations/my-assignments?from=2026-12-01&to=2026-12-31`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      assignments: [
        {
          id: 'a1',
          date: '2026-12-15',
          workplace_name: 'Gyn 1',
          ward_tenant_name: 'Station Gyn 1',
          timeslot_label: 'Frühdienst',
          slot_start_time: '07:00:00',
          slot_end_time: '15:00:00',
        },
      ],
    });
  });

  it('ignores a client-supplied employee id and queries only the JWT identity', async () => {
    const response = await fetch(
      `${baseUrl}/api/rotations/my-assignments?from=2026-12-01&to=2026-12-31&employee_id=someone-else&doctor_id=someone-else`,
    );

    expect(response.status).toBe(200);
    const assignmentCall = state.masterExecute.mock.calls
      .map((call) => ({ sql: String(call[0]), params: call[1] as unknown[] }))
      .find((call) => /FROM rotation_assignment/.test(call.sql));

    expect(assignmentCall?.params).toEqual(['doctor-1', '2026-12-01', '2026-12-31']);
  });

  it('rejects a malformed range instead of silently returning another window', async () => {
    const response = await fetch(`${baseUrl}/api/rotations/my-assignments?from=15.12.2026&to=2026-12-31`);

    expect(response.status).toBe(400);
    expect(state.masterExecute).not.toHaveBeenCalled();
  });

  it('returns an empty list for an account without a staff link', async () => {
    state.user = { sub: 'user-1', role: 'admin' };

    const response = await fetch(`${baseUrl}/api/rotations/my-assignments`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ assignments: [] });
    expect(state.masterExecute).not.toHaveBeenCalled();
  });
});
