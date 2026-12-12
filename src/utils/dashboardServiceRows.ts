/**
 * Rows for the "Nächste Dienste" card on the personal dashboard.
 *
 * Two sources feed that list: the employee's own `ShiftEntry` rows of the active
 * tenant, and his Springerpool stints, which live in the master DB
 * (`rotation_assignment`) and never appear as a ShiftEntry. Both are merged
 * here, chronologically, so the card does not need to know where a row came
 * from to keep the ordering right.
 *
 * @module utils/dashboardServiceRows
 */

import type { MyRotationAssignment } from '@/types';

/** Minimal shape of a local shift row the dashboard already filtered. */
export interface DashboardShiftLike {
  id: string;
  date: string;
  position: string;
}

export type DashboardServiceRow =
  | { kind: 'shift'; key: string; date: string; shift: DashboardShiftLike }
  | { kind: 'rotation'; key: string; date: string; assignment: MyRotationAssignment };

/**
 * Merges both sources into one ascending list.
 *
 * Callers pass already filter-and-scoped input (upcoming local Dienst rows and
 * the caller's own assignments), so this stays a pure ordering step. Equal dates
 * keep the input order (local Dienst first), which makes the output stable.
 */
export function buildDashboardServiceRows(
  shifts: DashboardShiftLike[],
  rotations: MyRotationAssignment[],
  limit = 10,
): DashboardServiceRow[] {
  const rows: DashboardServiceRow[] = [
    ...shifts.map<DashboardServiceRow>((shift) => ({
      kind: 'shift',
      key: `shift-${shift.id}`,
      date: shift.date,
      shift,
    })),
    ...rotations.map<DashboardServiceRow>((assignment) => ({
      kind: 'rotation',
      key: `rotation-${assignment.id}`,
      date: assignment.date,
      assignment,
    })),
  ];

  return rows
    .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0))
    .slice(0, limit);
}
