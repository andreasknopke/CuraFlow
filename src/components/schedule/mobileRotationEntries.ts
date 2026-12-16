/**
 * Springerpool rows for the mobile Wochenplan.
 *
 * The desktop board renders pool rotations as their own matrix rows
 * (`rotation_assignment` in the master DB). The phone view works from
 * `ShiftEntry` rows of the active tenant instead, so a pool stint used to be
 * invisible there — no row, no cell, nothing to show in "Tag".
 *
 * This module turns the same `visible-rotations` data the desktop board already
 * loads into mobile-sized entries: one per assignment, carrying the workplace
 * name, the slot label and the effective time window (including a per-assignment
 * override and whether it deviates from the slot).
 *
 * @module components/schedule/mobileRotationEntries
 */

import type { MyRotationAssignment } from '@/types';
import { releasedDestinationLabel } from './releasedChipDisplay';
import { getRotationTimeDisplay } from './rotationTimeDisplay';

/** The slice of a rotation workplace the phone view needs. */
export interface MobileRotationWorkplace {
  id: string;
  name: string;
  group_id: string | number;
  /** Pool planner; false for the ward that only sees its own row. */
  canWrite?: boolean;
  timeslots_enabled?: boolean;
  timeslots?: MobileRotationTimeslot[];
}

export interface MobileRotationTimeslot {
  id: string;
  label: string;
  start_time?: string | null;
  end_time?: string | null;
}

/** The slice of a rotation assignment the phone view needs. */
export interface MobileRotationAssignment {
  id: string;
  rotation_workplace_id: string;
  date: string;
  employee_id: string;
  employee_name?: string;
  /** Kürzel, resolved server-side from the pool tenant's Doctor row. */
  employee_initials?: string | null;
  group_id?: string | number;
  timeslot_id?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  /** A ward took this Springer into one of its own Dienste. */
  released?: boolean;
  released_tenant_name?: string | null;
  released_position?: string | null;
}

/** One assignment, ready to render on a phone. */
export interface MobileRotationEntry {
  assignment: MobileRotationAssignment;
  workplace: MobileRotationWorkplace;
  /** Slot name, e.g. "Frühdienst". */
  slotLabel: string | null;
  /** Effective window, e.g. "7–14" (override wins over the slot). */
  timeLabel: string | null;
  /** The slot's own window — the reference for `isDeviation`. */
  standardLabel: string | null;
  isDeviation: boolean;
  /**
   * A ward took this Springer into one of its own Dienste. Released rows are
   * absent from `visible-rotations` for ward tenants, so they reach the phone
   * through the personal `/my-assignments` path instead (or through
   * `visible-rotations.releasedAssignments` for the pool planner).
   */
  released?: boolean;
  /** Station that took the Springer over (for visible text, no hover on phone). */
  released_tenant_name?: string | null;
  /** Dienst in the receiving station, when resolvable. */
  released_position?: string | null;
}

/** The identity fields used to decide whether an assignment is "mine". */
export interface RotationMatchableDoctor {
  id: string;
  central_employee_id?: string | null;
}

const dateOnly = (value: unknown): string => (value ? String(value).slice(0, 10) : '');

/** `HH:MM[:SS]` → minutes since midnight; null when unparsable. */
const startMinutes = (value: unknown): number | null => {
  if (!value) return null;
  const [hours, minutes] = String(value).split(':');
  const parsedHours = Number.parseInt(hours, 10);
  const parsedMinutes = Number.parseInt(minutes ?? '0', 10);
  if (!Number.isFinite(parsedHours) || !Number.isFinite(parsedMinutes)) return null;
  return parsedHours * 60 + parsedMinutes;
};

/**
 * Resolves the slot referenced by an assignment. Assignments created before a
 * rotation had timeslots carry `timeslot_id = null` — they keep a null slot and
 * show only an override window, if any.
 */
const findTimeslot = (
  workplace: MobileRotationWorkplace,
  assignment: MobileRotationAssignment,
): MobileRotationTimeslot | null => {
  if (!assignment.timeslot_id) return null;
  return workplace.timeslots?.find(
    (slot) => String(slot.id) === String(assignment.timeslot_id),
  ) ?? null;
};

/** Builds the render-ready entry for one assignment. */
export function buildMobileRotationEntry(
  assignment: MobileRotationAssignment,
  workplace: MobileRotationWorkplace,
): MobileRotationEntry {
  const slot = findTimeslot(workplace, assignment);
  const display = getRotationTimeDisplay(assignment, slot);
  return {
    assignment,
    workplace,
    slotLabel: slot?.label ?? null,
    timeLabel: display.label,
    standardLabel: display.standardLabel,
    isDeviation: display.isDeviation,
    ...(assignment.released ? {
      released: true,
      released_tenant_name: assignment.released_tenant_name ?? null,
      released_position: assignment.released_position ?? null,
    } : {}),
  };
}

/** Assignment ids an employee may be stored under (tenant Doctor id, central id). */
const employeeIdsOf = (doctor: RotationMatchableDoctor | null | undefined): string[] => {
  if (!doctor) return [];
  const ids = [String(doctor.id)];
  if (doctor.central_employee_id) ids.push(String(doctor.central_employee_id));
  return ids;
};

/** True when the assignment belongs to that employee. */
export function assignmentMatchesDoctor(
  assignment: MobileRotationAssignment,
  doctor: RotationMatchableDoctor | null | undefined,
): boolean {
  if (!doctor) return false;
  return employeeIdsOf(doctor).includes(String(assignment.employee_id));
}

/** Effective start in minutes, so a workplace's entries run Früh → Spät. */
const entryStartMinutes = (entry: MobileRotationEntry): number | null => (
  startMinutes(entry.assignment.start_time)
    ?? startMinutes(
      entry.workplace.timeslots?.find(
        (slot) => String(slot.id) === String(entry.assignment.timeslot_id),
      )?.start_time,
    )
);

const compareEntriesByStart = (left: MobileRotationEntry, right: MobileRotationEntry): number => {
  const leftStart = entryStartMinutes(left);
  const rightStart = entryStartMinutes(right);
  // Without a window the entry cannot be placed in the day — keep it last.
  if (leftStart === null && rightStart === null) return 0;
  if (leftStart === null) return 1;
  if (rightStart === null) return -1;
  return leftStart - rightStart;
};

/**
 * All entries of one day, grouped by rotation workplace in the order the board
 * shows them (workplace name), each group sorted by shift start.
 *
 * Workplaces without an assignment for that day are omitted: an empty rotation
 * row on a phone would be noise.
 */
export function rotationEntryGroupsForDate(
  assignments: MobileRotationAssignment[],
  workplaces: MobileRotationWorkplace[],
  date: string,
): Array<{ workplace: MobileRotationWorkplace; entries: MobileRotationEntry[] }> {
  const target = dateOnly(date);
  const byWorkplace = new Map<string, MobileRotationEntry[]>();

  for (const assignment of assignments) {
    if (dateOnly(assignment.date) !== target) continue;
    const workplace = workplaces.find(
      (candidate) => String(candidate.id) === String(assignment.rotation_workplace_id),
    );
    // An assignment whose workplace is not visible (other ward) must not leak.
    if (!workplace) continue;
    const list = byWorkplace.get(String(workplace.id)) ?? [];
    list.push(buildMobileRotationEntry(assignment, workplace));
    byWorkplace.set(String(workplace.id), list);
  }

  return [...byWorkplace.values()]
    .map((entries) => entries.sort(compareEntriesByStart))
    .sort((left, right) => left[0].workplace.name.localeCompare(
      right[0].workplace.name,
      'de',
      { sensitivity: 'base' },
    ))
    .map((entries) => ({ workplace: entries[0].workplace, entries }));
}

/** Flat list of all entries of one day. */
export function rotationEntriesForDate(
  assignments: MobileRotationAssignment[],
  workplaces: MobileRotationWorkplace[],
  date: string,
): MobileRotationEntry[] {
  return rotationEntryGroupsForDate(assignments, workplaces, date).flatMap((group) => group.entries);
}

/**
 * That employee's own pool stints on one day — the week and month views show a
 * single person, so only his assignments belong there.
 */
export function rotationEntriesForDoctorOn(
  assignments: MobileRotationAssignment[],
  workplaces: MobileRotationWorkplace[],
  doctor: RotationMatchableDoctor | null | undefined,
  date: string,
): MobileRotationEntry[] {
  const target = dateOnly(date);
  const entries: MobileRotationEntry[] = [];
  for (const assignment of assignments) {
    if (dateOnly(assignment.date) !== target) continue;
    if (!assignmentMatchesDoctor(assignment, doctor)) continue;
    const workplace = workplaces.find(
      (candidate) => String(candidate.id) === String(assignment.rotation_workplace_id),
    );
    if (!workplace) continue;
    entries.push(buildMobileRotationEntry(assignment, workplace));
  }
  return entries.sort(compareEntriesByStart);
}

/** Who is in this cell; falls back to the id when no name could be resolved. */
export function rotationEntryName(entry: MobileRotationEntry): string {
  return entry.assignment.employee_name?.trim()
    || entry.assignment.employee_initials?.trim()
    || `#${entry.assignment.employee_id}`;
}

/**
 * Short label for week/month chips.
 *
 * Those views show a single person, so the employee's own name carries no
 * information — the chip has to answer "where do I have to go?". The workplace
 * (the rotation row, e.g. "Gyn 1") plus the window stays readable at ~40px.
 */
export function rotationEntryChipLabel(entry: MobileRotationEntry): string {
  const destination = (entry.released ? entry.released_position?.trim() : null)
    || entry.workplace.name?.trim()
    || entry.released_tenant_name?.trim()
    || entry.assignment.employee_name?.trim()
    || `#${entry.assignment.employee_id}`;
  return entry.timeLabel ? `${destination} ${entry.timeLabel}` : destination;
}

/** Full description for a chip's tooltip: where, which slot, which window. */
export function rotationEntryChipTitle(entry: MobileRotationEntry): string {
  const parts = [
    entry.workplace.name,
    entry.slotLabel,
    entry.timeLabel ? `(${entry.timeLabel})` : null,
  ].filter(Boolean);
  const base = parts.join(' · ');
  const deviation = entry.isDeviation && entry.standardLabel
    ? ` – abweichend von ${entry.standardLabel}`
    : '';
  if (!entry.released) return `${base}${deviation}`;
  const destination = releasedDestinationLabel(entry);
  return destination
    ? `${base}${deviation} – übernommen: ${destination}`
    : `${base}${deviation} – von der Station übernommen`;
}

/**
 * Reshapes a released stint (personal `/my-assignments` payload) into a mobile
 * entry.
 *
 * `/my-assignments` returns flat slot fields instead of a workplace with a
 * timeslot list, and its rows are never part of `visible-rotations` once a ward
 * took the Springer over. Without this path the employee would lose the day
 * completely — the receiving Dienst lives in a tenant they cannot see.
 */
export function buildReleasedRotationEntry(
  assignment: MyRotationAssignment,
): MobileRotationEntry {
  const hasSlot = Boolean(
    assignment.timeslot_label || assignment.slot_start_time || assignment.slot_end_time,
  );
  const slotId = `released-slot-${assignment.id}`;
  const workplace: MobileRotationWorkplace = {
    id: `released-workplace-${assignment.workplace_id}`,
    name: assignment.workplace_name,
    group_id: assignment.group_id ?? '',
    timeslots_enabled: hasSlot,
    timeslots: hasSlot
      ? [{
        id: slotId,
        label: assignment.timeslot_label ?? '',
        start_time: assignment.slot_start_time,
        end_time: assignment.slot_end_time,
      }]
      : [],
  };

  const entry = buildMobileRotationEntry(
    {
      id: assignment.id,
      rotation_workplace_id: workplace.id,
      date: assignment.date,
      employee_id: '',
      group_id: assignment.group_id ?? undefined,
      timeslot_id: hasSlot ? slotId : null,
      start_time: assignment.start_time,
      end_time: assignment.end_time,
    },
    workplace,
  );

  return {
    ...entry,
    released: true,
    released_tenant_name: assignment.ward_tenant_name ?? null,
    released_position: assignment.released_position ?? null,
  };
}

/**
 * The caller's ward-owned stints on one day — the week and month views show a
 * single person, and `/my-assignments` is already scoped to that person.
 *
 * `excludeIds` drops stints that are already on screen: a ward that took him
 * over may still have his row in its own grid, and a chip must not appear
 * twice.
 */
export function releasedRotationEntriesForDate(
  assignments: MyRotationAssignment[] | null | undefined,
  date: string,
  excludeIds: Iterable<string> = [],
): MobileRotationEntry[] {
  const target = dateOnly(date);
  const excluded = new Set([...excludeIds].map(String));
  return (assignments ?? [])
    .filter((assignment) => assignment.released
      && dateOnly(assignment.date) === target
      && !excluded.has(String(assignment.id)))
    .map(buildReleasedRotationEntry)
    .sort(compareEntriesByStart);
}

/**
 * The same stints grouped per rotation workplace — the shape the day view
 * renders (one block row per workplace, like the desktop board's ward rows).
 * The synthetic workplace ids keep them apart from the rows the board loads
 * from `visible-rotations`.
 */
export function releasedRotationGroupsForDate(
  assignments: MyRotationAssignment[] | null | undefined,
  date: string,
): Array<{ workplace: MobileRotationWorkplace; entries: MobileRotationEntry[] }> {
  const byWorkplace = new Map<string, MobileRotationEntry[]>();
  for (const entry of releasedRotationEntriesForDate(assignments, date)) {
    const key = String(entry.workplace.id);
    const list = byWorkplace.get(key) ?? [];
    list.push(entry);
    byWorkplace.set(key, list);
  }
  return [...byWorkplace.values()]
    .map((entries) => ({ workplace: entries[0].workplace, entries }))
    .sort((left, right) => left.workplace.name.localeCompare(
      right.workplace.name,
      'de',
      { sensitivity: 'base' },
    ));
}

const groupKey = (workplace: MobileRotationWorkplace): string =>
  workplace.name?.trim().toLocaleLowerCase('de') || String(workplace.id);

/**
 * Appends entries into the row they belong to, instead of adding a second row
 * with the same name.
 *
 * The day view already has one block per visible rotation workplace. A released
 * stint belongs to such a row when the caller's own tenant is the ward that
 * took him — merging keeps that a single "Gyn 1" block.
 */
export function mergeRotationGroupsByName(
  groups: Array<{ workplace: MobileRotationWorkplace; entries: MobileRotationEntry[] }>,
  extra: Array<{ workplace: MobileRotationWorkplace; entries: MobileRotationEntry[] }>,
): Array<{ workplace: MobileRotationWorkplace; entries: MobileRotationEntry[] }> {
  if (extra.length === 0) return groups;
  const merged = groups.map((group) => ({ ...group, entries: [...group.entries] }));
  for (const group of extra) {
    const key = groupKey(group.workplace);
    const existing = merged.find((candidate) => groupKey(candidate.workplace) === key);
    if (existing) {
      existing.entries = [...existing.entries, ...group.entries].sort(compareEntriesByStart);
      continue;
    }
    merged.push({ workplace: group.workplace, entries: [...group.entries] });
  }
  return merged;
}
