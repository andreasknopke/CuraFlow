/**
 * Visibility scoping for non-admin accounts on the Dienstplan views.
 *
 * A regular user sees the whole plan: the right `can_view_other_schedules`
 * ("Dienste anderer Mitarbeiter sichtbar") is granted by default and an admin
 * has to revoke it explicitly to reduce the account to its own schedule. Admins
 * always see everyone.
 *
 * These helpers are pure so every plan view (Wochenplan, Mitarbeiterplan,
 * Dienstbesetzung, mobile) applies the same rule.
 *
 * @module components/schedule/scheduleScope
 */

import { canViewOtherSchedules, type UserRightsViewer } from '@/lib/permissions';

export interface ScopedDoctor {
  id: string;
  central_employee_id?: string | null;
}

export interface ScopedShift {
  doctor_id?: string | null;
}

export interface ScopedAssignment {
  employee_id?: string | null;
}

export interface ScopedPoolShift {
  employee_id?: string | null;
}

/**
 * Ids that identify the viewer's own entries, or `null` when no restriction
 * applies (admin, or a user whose `can_view_other_schedules` is not revoked).
 *
 * Both the tenant `Doctor.id` and, when linked, the central employee id are
 * included — shifts/assignments may be stored under either shape.
 */
export function resolveOwnScheduleScopeIds(
  doctors: ReadonlyArray<ScopedDoctor>,
  user: UserRightsViewer | null | undefined,
): Set<string> | null {
  if (canViewOtherSchedules(user)) return null;

  const ids = new Set<string>();
  const ownDoctorId = typeof user?.doctor_id === 'string' ? user.doctor_id.trim() : '';
  if (!ownDoctorId) return ids;

  ids.add(ownDoctorId);
  const ownDoctor = doctors.find((doctor) => String(doctor.id) === ownDoctorId);
  const centralId = ownDoctor?.central_employee_id;
  if (centralId) ids.add(String(centralId));
  return ids;
}

/** Filters the doctor rows visible on a plan. `null` scope = unrestricted. */
export function scopeDoctorsToOwn<T extends ScopedDoctor>(
  doctors: ReadonlyArray<T>,
  scopeIds: Set<string> | null,
): T[] {
  if (scopeIds === null) return [...doctors];
  return doctors.filter((doctor) => scopeIds.has(String(doctor.id)));
}

/** Filters shift entries to the viewer's own (when restricted). */
export function scopeShiftsToOwn<T extends ScopedShift>(
  shifts: ReadonlyArray<T>,
  scopeIds: Set<string> | null,
): T[] {
  if (scopeIds === null) return [...shifts];
  return shifts.filter((shift) => scopeIds.has(String(shift.doctor_id ?? '')));
}

/** Filters rotation assignments to the viewer's own (when restricted). */
export function scopeAssignmentsToOwn<T extends ScopedAssignment>(
  assignments: ReadonlyArray<T>,
  scopeIds: Set<string> | null,
): T[] {
  if (scopeIds === null) return [...assignments];
  return assignments.filter((assignment) => scopeIds.has(String(assignment.employee_id ?? '')));
}

/** Filters cross-tenant pool shifts to the viewer's own (when restricted). */
export function scopePoolShiftsToOwn<T extends ScopedPoolShift>(
  shifts: ReadonlyArray<T>,
  scopeIds: Set<string> | null,
): T[] {
  if (scopeIds === null) return [...shifts];
  return shifts.filter((shift) => scopeIds.has(String(shift.employee_id ?? '')));
}
