/**
 * The personal dashboard must show a Springer's pool stints, which live in the
 * master `rotation_assignment` table rather than as ShiftEntry rows of his own
 * tenant. These tests pin the two decisions that make that safe:
 *
 *  - the employee is resolved from the JWT (`app_users.doctor_id`) plus his
 *    central link, never from client input, and
 *  - an assignment is matched under either id shape (tenant Doctor.id for a
 *    regular Springer, central Employee.id for a Joker a ward handed over).
 */
import { describe, expect, it, vi } from 'vitest';

import {
  loadMyRotationAssignments,
  parseAssignmentRange,
  resolveAssignmentEmployeeIds,
} from '../utils/rotationMyAssignments.js';

interface ExecuteCall {
  sql: string;
  params: unknown[];
}

/** Minimal stand-in for a mysql2 pool that answers per SQL fragment. */
function fakeDb(handlers: Array<{ match: RegExp; rows: unknown[] }>) {
  const calls: ExecuteCall[] = [];
  return {
    calls,
    execute: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      const handler = handlers.find((h) => h.match.test(sql));
      return [handler ? handler.rows : [], []];
    }),
  } as unknown as { calls: ExecuteCall[]; execute: ReturnType<typeof vi.fn> };
}

const assignmentRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'a1',
  // The master pool runs with dateStrings: true, so DATE columns arrive as text.
  date: '2026-12-15',
  employee_id: 'doctor-1',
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
  ...overrides,
});

describe('parseAssignmentRange', () => {
  it('keeps a valid range as given', () => {
    expect(parseAssignmentRange('2026-12-01', '2026-12-31')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('rejects malformed or inverted bounds instead of guessing', () => {
    expect(parseAssignmentRange('15.12.2026', '2026-12-31')).toBeNull();
    expect(parseAssignmentRange('2026-12-31', '2026-12-01')).toBeNull();
  });

  it('defaults to a one-year window when the caller omits it', () => {
    const range = parseAssignmentRange(undefined, undefined);

    expect(range).not.toBeNull();
    expect(range?.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(range?.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(range!.to > range!.from).toBe(true);
  });
});

describe('resolveAssignmentEmployeeIds', () => {
  it('includes the tenant doctor id and both central-link sources', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [{ employee_id: 'central-from-master' }] },
    ]);
    const tenant = fakeDb([
      { match: /FROM Doctor/, rows: [{ central_employee_id: 'central-from-doctor' }] },
    ]);

    const ids = await resolveAssignmentEmployeeIds({
      masterDb: master as never,
      tenantDb: tenant as never,
      doctorId: 'doctor-1',
    });

    expect(ids).toEqual(['doctor-1', 'central-from-doctor', 'central-from-master']);
  });

  it('still matches the doctor id when no central link exists', async () => {
    const master = fakeDb([]);

    const ids = await resolveAssignmentEmployeeIds({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
    });

    expect(ids).toEqual(['doctor-1']);
  });

  it('yields nothing without a staff link', async () => {
    const master = fakeDb([]);

    const ids = await resolveAssignmentEmployeeIds({
      masterDb: master as never,
      tenantDb: null,
      doctorId: '',
    });

    expect(ids).toEqual([]);
  });
});

describe('loadMyRotationAssignments', () => {
  it('returns the caller\'s stints with slot and override times', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [] },
      { match: /FROM rotation_assignment/, rows: [assignmentRow({ start_time: '08:00:00', end_time: '16:30:00' })] },
      { match: /FROM db_tokens/, rows: [{ id: 'tenant-gyn1', name: 'Station Gyn 1' }] },
    ]);

    const assignments = await loadMyRotationAssignments({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({
      id: 'a1',
      date: '2026-12-15',
      workplace_name: 'Gyn 1',
      ward_tenant_name: 'Station Gyn 1',
      group_name: 'Gynäkologie Springerpool',
      timeslot_label: 'Frühdienst',
      slot_start_time: '07:00:00',
      slot_end_time: '15:00:00',
      // The per-assignment override wins over the slot in the UI; both survive.
      start_time: '08:00:00',
      end_time: '16:30:00',
      released: false,
    });
  });

  it('queries by every resolved id inside the requested window', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [{ employee_id: 'central-1' }] },
      { match: /FROM rotation_assignment/, rows: [assignmentRow()] },
      { match: /FROM db_tokens/, rows: [] },
    ]);

    await loadMyRotationAssignments({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
      from: '2026-12-01',
      to: '2026-12-31',
    });

    const assignmentCall = master.calls.find((call) => /FROM rotation_assignment/.test(call.sql));
    expect(assignmentCall?.params).toEqual(['doctor-1', 'central-1', '2026-12-01', '2026-12-31']);
    // Nobody else's rows may be loaded — no group/allow-list based query.
    expect(assignmentCall?.sql).toContain('a.employee_id IN (?,?)');
  });

  it('flags an assignment a ward took over, so the day is not lost', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [] },
      { match: /FROM rotation_assignment/, rows: [assignmentRow({ released_at: '2026-12-10 09:00:00.000' })] },
      { match: /FROM db_tokens/, rows: [] },
    ]);

    const [assignment] = await loadMyRotationAssignments({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(assignment?.released).toBe(true);
  });

  it('includes the ward Dienst position for a released assignment', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [] },
      { match: /FROM rotation_assignment/, rows: [assignmentRow({ released_at: '2026-12-10 09:00:00.000' })] },
      { match: /FROM db_tokens/, rows: [{ id: 'tenant-gyn1', name: 'Station Gyn 1' }] },
    ]);
    const tenant = fakeDb([
      { match: /FROM ShiftEntry/, rows: [{ doctor_id: 'doctor-1', date: '2026-12-15', position: 'Notaufnahme' }] },
    ]);

    const [assignment] = await loadMyRotationAssignments({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
      from: '2026-12-01',
      to: '2026-12-31',
      destinationDeps: {
        loadTenantToken: vi.fn().mockResolvedValue({ token: 'tenant-token' }),
        withTenant: (async (_token, callback) => callback(tenant as never)) as never,
      },
    });

    expect(assignment?.released).toBe(true);
    expect(assignment?.released_position).toBe('Notaufnahme');
  });

  it('returns nothing when the employee has no stints', async () => {
    const master = fakeDb([
      { match: /EmployeeTenantAssignment/, rows: [] },
      { match: /FROM rotation_assignment/, rows: [] },
    ]);

    const assignments = await loadMyRotationAssignments({
      masterDb: master as never,
      tenantDb: null,
      doctorId: 'doctor-1',
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(assignments).toEqual([]);
    // No tenant-name lookup when there is nothing to describe.
    expect(master.calls.some((call) => /FROM db_tokens/.test(call.sql))).toBe(false);
  });
});
