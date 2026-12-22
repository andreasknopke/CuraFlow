/**
 * Route contract for reusable rotation time-window sets ("Zeitfenster-Sets").
 *
 * A set is stored once in the master DB and can be applied to any rotation
 * workplace, replacing its current timeslots in a single transaction.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { AddressInfo } from 'node:net';

const state = vi.hoisted(() => ({
  user: { sub: 'user-1', email: 'admin@example.com' } as Record<string, unknown>,
  execute: vi.fn(),
  getConnection: vi.fn(),
}));

vi.mock('../index.js', () => ({
  db: { execute: state.execute, getConnection: state.getConnection },
}));

vi.mock('../routes/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { user?: unknown }).user = state.user;
    next();
  },
}));

import rotationsRouter from '../routes/rotations.js';

let server: ReturnType<express.Express['listen']>;
let baseUrl: string;

const writeUserRow = {
  id: 'user-1',
  role: 'rotation_admin',
  allowed_rotation_groups: '[3]',
  rotation_admin_groups: '[3]',
};

const slots = [
  { label: 'Früh', start_time: '07:00', end_time: '15:00' },
  { label: 'Spät', start_time: '15:00', end_time: '23:00' },
];

function installDbAnswers(overrides: { userRow?: unknown } = {}) {
  state.execute.mockImplementation(async (sql: string) => {
    if (/FROM app_users/.test(sql)) return [[overrides.userRow || writeUserRow], []];
    if (/FROM rotation_group/.test(sql)) return [[{ id: 3, name: 'Gyn', is_active: 1 }], []];
    if (/FROM rotation_timeslot_template/.test(sql)) return [[], []];
    if (/FROM rotation_workplace/.test(sql)) return [[{ id: 'wp-1' }], []];
    return [[], []];
  });
}

function makeConnection() {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const conn = {
    execute: vi.fn(async (sql: string, params: unknown[]) => {
      calls.push({ sql: String(sql), params });
      return [{ affectedRows: 1 }, []];
    }),
    beginTransaction: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
    release: vi.fn(),
  };
  return { conn, calls };
}

beforeEach(async () => {
  state.user = { sub: 'user-1', email: 'admin@example.com' };
  state.execute.mockReset();
  state.getConnection.mockReset();
  installDbAnswers();

  const app = express();
  app.use(express.json());
  app.use('/api/rotations', rotationsRouter);

  server = app.listen(0);
  await new Promise((resolve) => { server.once('listening', resolve); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => { server.close(resolve); });
});

describe('GET /api/rotations/:groupId/timeslot-templates', () => {
  it('returns stored sets with parsed slots', async () => {
    state.execute.mockImplementation(async (sql: string) => {
      if (/FROM app_users/.test(sql)) return [[writeUserRow], []];
      if (/FROM rotation_group/.test(sql)) return [[{ id: 3, name: 'Gyn', is_active: 1 }], []];
      if (/FROM rotation_timeslot_template/.test(sql)) {
        return [[{ id: 't1', name: '7er-Set', slots_json: JSON.stringify(slots), created_at: null }], []];
      }
      return [[], []];
    });

    const response = await fetch(`${baseUrl}/api/rotations/3/timeslot-templates`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      templates: [
        {
          id: 't1',
          name: '7er-Set',
          slots: [
            { label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 0 },
            { label: 'Spät', start_time: '15:00:00', end_time: '23:00:00', order: 1 },
          ],
        },
      ],
    });
  });
});

describe('POST /api/rotations/:groupId/timeslot-templates', () => {
  it('saves a named set with normalized slot times', async () => {
    const response = await fetch(`${baseUrl}/api/rotations/3/timeslot-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: ' 7er-Set ', slots }),
    });

    expect(response.status).toBe(201);
    const body = await response.json() as { template: { name: string; slots: unknown[] } };
    expect(body.template.name).toBe('7er-Set');
    expect(body.template.slots).toEqual([
      { label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 0 },
      { label: 'Spät', start_time: '15:00:00', end_time: '23:00:00', order: 1 },
    ]);

    const insert = state.execute.mock.calls.find(([sql]) =>
      String(sql).includes('INSERT INTO rotation_timeslot_template'));
    expect(insert).toBeDefined();
    expect(insert?.[1]).toEqual([expect.any(String), '7er-Set', expect.any(String), 'admin@example.com']);
  });

  it('rejects an empty slot list', async () => {
    const response = await fetch(`${baseUrl}/api/rotations/3/timeslot-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Leer', slots: [] }),
    });

    expect(response.status).toBe(400);
  });

  it('rejects malformed times', async () => {
    const response = await fetch(`${baseUrl}/api/rotations/3/timeslot-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Kaputt',
        slots: [{ label: 'Früh', start_time: '25:00', end_time: '15:00' }],
      }),
    });

    expect(response.status).toBe(400);
  });

  it('rejects a user without write access', async () => {
    installDbAnswers({
      userRow: { id: 'user-1', role: 'user', allowed_rotation_groups: '[3]', rotation_admin_groups: null },
    });

    const response = await fetch(`${baseUrl}/api/rotations/3/timeslot-templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '7er-Set', slots }),
    });

    expect(response.status).toBe(403);
  });
});

describe('POST /api/rotations/:groupId/workplaces/:workplaceId/timeslots/apply-template', () => {
  it('replaces the workplace timeslots in a transaction and enables timeslots', async () => {
    state.execute.mockImplementation(async (sql: string) => {
      if (/FROM app_users/.test(sql)) return [[writeUserRow], []];
      if (/FROM rotation_workplace/.test(sql)) return [[{ id: 'wp-1' }], []];
      if (/FROM rotation_timeslot_template/.test(sql)) {
        return [[{ slots_json: JSON.stringify(slots) }], []];
      }
      return [[], []];
    });
    const { conn, calls } = makeConnection();
    state.getConnection.mockResolvedValue(conn);

    const response = await fetch(`${baseUrl}/api/rotations/3/workplaces/wp-1/timeslots/apply-template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: 't1' }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ success: true, count: 2 });
    expect(conn.beginTransaction).toHaveBeenCalled();
    expect(conn.commit).toHaveBeenCalled();
    expect(calls[0].sql).toContain('DELETE FROM rotation_timeslot');
    expect(calls[1].sql).toContain('INSERT INTO rotation_timeslot');
    expect(calls[2].sql).toContain('INSERT INTO rotation_timeslot');
    expect(calls[3].sql).toContain('UPDATE rotation_workplace SET timeslots_enabled = 1');
    expect(conn.release).toHaveBeenCalled();
  });

  it('rolls back when a write fails', async () => {
    state.execute.mockImplementation(async (sql: string) => {
      if (/FROM app_users/.test(sql)) return [[writeUserRow], []];
      if (/FROM rotation_workplace/.test(sql)) return [[{ id: 'wp-1' }], []];
      if (/FROM rotation_timeslot_template/.test(sql)) {
        return [[{ slots_json: JSON.stringify(slots) }], []];
      }
      return [[], []];
    });
    const { conn } = makeConnection();
    conn.execute.mockImplementation(async (sql: string) => {
      if (String(sql).includes('INSERT INTO rotation_timeslot')) throw new Error('boom');
      return [{ affectedRows: 1 }, []];
    });
    state.getConnection.mockResolvedValue(conn);

    const response = await fetch(`${baseUrl}/api/rotations/3/workplaces/wp-1/timeslots/apply-template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: 't1' }),
    });

    expect(response.status).toBe(500);
    expect(conn.rollback).toHaveBeenCalled();
    expect(conn.release).toHaveBeenCalled();
  });

  it('returns 404 when the workplace does not belong to the group', async () => {
    state.execute.mockImplementation(async (sql: string) => {
      if (/FROM app_users/.test(sql)) return [[writeUserRow], []];
      if (/FROM rotation_workplace/.test(sql)) return [[], []];
      return [[], []];
    });
    const { conn } = makeConnection();
    state.getConnection.mockResolvedValue(conn);

    const response = await fetch(`${baseUrl}/api/rotations/3/workplaces/other/timeslots/apply-template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template_id: 't1' }),
    });

    expect(response.status).toBe(404);
    expect(state.getConnection).not.toHaveBeenCalled();
  });
});
