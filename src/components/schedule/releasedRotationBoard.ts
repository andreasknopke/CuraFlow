/**
 * Released pool stints on the desktop Wochenplan.
 *
 * As soon as a ward takes a Springer out of the shared pool into one of its own
 * Dienste, the assignment is soft-released and disappears from
 * `visible-rotations`. The employee sits in another tenant he cannot open, so
 * without the personal `/my-assignments` path his own Wochenplan would lose the
 * day completely.
 *
 * This module reshapes those personal rows into board rows (workplace + cell
 * assignment) the same cell renderer already understands. Existing visible
 * rotation rows are reused by name/id so the stint lands in its familiar row
 * instead of a duplicate; only when the row is not visible (e.g. a Joker from a
 * tenant outside the rotation group) a synthetic non-writable row is added to
 * "Pool-Rotationen".
 *
 * @module components/schedule/releasedRotationBoard
 */

import type { MyRotationAssignment } from '@/types';

export interface ReleasedRotationBoardTimeslot {
  id: string;
  label: string;
  start_time: string | null;
  end_time: string | null;
}

export interface ReleasedRotationBoardWorkplace {
  id: string;
  name: string;
  group_id: number | string;
  timeslots_enabled: boolean;
  timeslots: ReleasedRotationBoardTimeslot[];
  canWrite: false;
  canDemand: false;
  released: true;
}

export interface ReleasedRotationBoardAssignment {
  id: string;
  rotation_workplace_id: string;
  group_id: number | string;
  date: string;
  employee_id: string;
  employee_name?: string;
  employee_initials?: string | null;
  timeslot_id: string | null;
  start_time: string | null;
  end_time: string | null;
  note: null;
  workplace_name: string;
  canManage: false;
  released: true;
  released_tenant_id?: string | null;
  released_tenant_name?: string | null;
  released_position?: string | null;
}

export interface ReleasedRotationCaller {
  id?: string | null;
  name?: string | null;
  initials?: string | null;
}

/** The slice of a `visible-rotations` workplace this helper reads. */
export interface VisibleRotationWorkplaceLike {
  id: string | number;
  name?: string | null;
  canWrite?: boolean | null;
  timeslots_enabled?: boolean | null;
  timeslots?: Array<{
    id: string | number;
    label?: string | null;
    start_time?: string | null;
    end_time?: string | null;
  }>;
}

const normalize = (value: unknown): string => String(value ?? '').trim().toLocaleLowerCase('de');

const sameTime = (left: unknown, right: unknown): boolean =>
  normalize(String(left ?? '').slice(0, 5)) === normalize(String(right ?? '').slice(0, 5));

/**
 * Finds the visible workplace row a released stint belongs to. Planner rows
 * (`canWrite = true`) are skipped on purpose — the released row is personal and
 * must not appear on the pool planner's grid.
 */
function findVisibleWardWorkplace(
  assignment: MyRotationAssignment,
  visibleWorkplaces: VisibleRotationWorkplaceLike[],
): VisibleRotationWorkplaceLike | null {
  const candidates = visibleWorkplaces.filter((workplace) => workplace.canWrite !== true);
  return candidates.find((workplace) => String(workplace.id) === String(assignment.workplace_id))
    ?? candidates.find((workplace) => normalize(workplace.name) === normalize(assignment.workplace_name))
    ?? null;
}

/** Picks the timeslot of the visible workplace matching the assignment's slot. */
function findVisibleTimeslotId(
  assignment: MyRotationAssignment,
  workplace: VisibleRotationWorkplaceLike,
): string | null {
  const slots = workplace.timeslots ?? [];
  const byLabelAndTime = slots.find((slot) => (
    normalize(slot.label) === normalize(assignment.timeslot_label)
    && sameTime(slot.start_time, assignment.slot_start_time)
    && sameTime(slot.end_time, assignment.slot_end_time)
  ));
  if (byLabelAndTime) return String(byLabelAndTime.id);
  const byLabel = slots.find((slot) => normalize(slot.label) === normalize(assignment.timeslot_label));
  if (byLabel) return String(byLabel.id);
  return null;
}

const hasSlotWindow = (assignment: MyRotationAssignment): boolean => Boolean(
  assignment.timeslot_label || assignment.slot_start_time || assignment.slot_end_time,
);

/**
 * Builds the board additions for the caller's own released stints.
 *
 * Returns only the *extra* synthetic workplaces (visible rows are reused) plus
 * the assignment rows keyed by the workplace id they will render in.
 */
export function buildReleasedRotationBoardData(
  assignments: MyRotationAssignment[] | null | undefined,
  visibleWorkplaces: VisibleRotationWorkplaceLike[],
  caller: ReleasedRotationCaller | null | undefined = null,
): {
  extraWorkplaces: ReleasedRotationBoardWorkplace[];
  assignments: ReleasedRotationBoardAssignment[];
} {
  const released = (assignments ?? []).filter((assignment) => assignment.released);
  if (released.length === 0) return { extraWorkplaces: [], assignments: [] };

  const syntheticWorkplaces = new Map<string, ReleasedRotationBoardWorkplace>();
  const rows: ReleasedRotationBoardAssignment[] = [];

  for (const assignment of released) {
    const visible = findVisibleWardWorkplace(assignment, visibleWorkplaces);
    let workplaceId: string;
    let timeslotId: string | null;

    if (visible) {
      workplaceId = String(visible.id);
      timeslotId = findVisibleTimeslotId(assignment, visible);
    } else {
      const syntheticId = `released-workplace-${assignment.workplace_id}`;
      workplaceId = syntheticId;
      const hasSlot = hasSlotWindow(assignment);
      timeslotId = hasSlot ? `released-slot-${assignment.id}` : null;
      if (!syntheticWorkplaces.has(syntheticId)) {
        syntheticWorkplaces.set(syntheticId, {
          id: syntheticId,
          name: assignment.workplace_name,
          group_id: assignment.group_id ?? '',
          timeslots_enabled: hasSlot,
          timeslots: hasSlot
            ? [{
              id: timeslotId ?? `released-slot-${assignment.id}`,
              label: assignment.timeslot_label ?? '',
              start_time: assignment.slot_start_time,
              end_time: assignment.slot_end_time,
            }]
            : [],
          canWrite: false,
          canDemand: false,
          released: true,
        });
      }
    }

    rows.push({
      id: assignment.id,
      rotation_workplace_id: workplaceId,
      group_id: assignment.group_id ?? '',
      date: assignment.date,
      employee_id: caller?.id ?? '',
      employee_name: caller?.name ?? undefined,
      employee_initials: caller?.initials ?? null,
      timeslot_id: timeslotId,
      start_time: assignment.start_time,
      end_time: assignment.end_time,
      note: null,
      workplace_name: assignment.workplace_name,
      canManage: false,
      released: true,
      released_tenant_id: null,
      released_tenant_name: assignment.ward_tenant_name,
      released_position: null,
    });
  }

  return { extraWorkplaces: [...syntheticWorkplaces.values()], assignments: rows };
}
