import { describe, expect, it } from 'vitest';

import {
  resolveOwnScheduleScopeIds,
  scopeAssignmentsToOwn,
  scopeDoctorsToOwn,
  scopePoolShiftsToOwn,
  scopeShiftsToOwn,
} from '@/components/schedule/scheduleScope';

const doctors = [
  { id: 'doc-1', central_employee_id: 'emp-1' },
  { id: 'doc-2', central_employee_id: 'emp-2' },
];

describe('resolveOwnScheduleScopeIds', () => {
  it('returns null for admins and for users without a revoked right (unrestricted)', () => {
    expect(resolveOwnScheduleScopeIds(doctors, { role: 'admin' })).toBeNull();
    expect(resolveOwnScheduleScopeIds(doctors, { role: 'user' })).toBeNull();
    expect(resolveOwnScheduleScopeIds(doctors, {
      role: 'user',
      permissions: { can_view_other_schedules: true },
    })).toBeNull();
  });

  it('returns the linked doctor + central ids once the right is revoked', () => {
    expect([...resolveOwnScheduleScopeIds(doctors, {
      role: 'user',
      doctor_id: 'doc-1',
      permissions: { can_view_other_schedules: false },
    })!]).toEqual(['doc-1', 'emp-1']);
  });

  it('returns an empty set when a restricted user has no linked doctor', () => {
    expect(resolveOwnScheduleScopeIds(doctors, {
      role: 'user',
      permissions: { can_view_other_schedules: false },
    })).toEqual(new Set());
    expect(resolveOwnScheduleScopeIds(doctors, null)).toEqual(new Set());
  });
});

describe('scope helpers', () => {
  const scope = new Set(['doc-1', 'emp-1']);

  it('scopes doctors to the linked row', () => {
    expect(scopeDoctorsToOwn(doctors, scope).map((d) => d.id)).toEqual(['doc-1']);
  });

  it('scopes shifts by tenant doctor or central employee id', () => {
    const shifts = [
      { id: 's1', doctor_id: 'doc-1' },
      { id: 's2', doctor_id: 'emp-1' },
      { id: 's3', doctor_id: 'doc-2' },
    ];
    expect(scopeShiftsToOwn(shifts, scope).map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('scopes rotation assignments by employee id', () => {
    const assignments = [
      { id: 'a1', employee_id: 'doc-1' },
      { id: 'a2', employee_id: 'emp-1' },
      { id: 'a3', employee_id: 'doc-2' },
    ];
    expect(scopeAssignmentsToOwn(assignments, scope).map((a) => a.id)).toEqual(['a1', 'a2']);
  });

  it('scopes cross-tenant pool shifts by employee id', () => {
    const shifts = [
      { employee_id: 'doc-1' },
      { employee_id: 'doc-2' },
    ];
    expect(scopePoolShiftsToOwn(shifts, scope)).toEqual([{ employee_id: 'doc-1' }]);
  });

  it('leaves everything untouched when unrestricted (null scope)', () => {
    expect(scopeDoctorsToOwn(doctors, null)).toEqual(doctors);
    expect(scopeShiftsToOwn([{ doctor_id: 'doc-2' }], null)).toEqual([{ doctor_id: 'doc-2' }]);
    expect(scopeAssignmentsToOwn([{ employee_id: 'doc-2' }], null)).toEqual([{ employee_id: 'doc-2' }]);
    expect(scopePoolShiftsToOwn([{ employee_id: 'doc-2' }], null)).toEqual([{ employee_id: 'doc-2' }]);
  });
});
