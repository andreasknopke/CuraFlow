/**
 * Springerpool-Zeilen der Telefonansicht.
 *
 * Pool-Zuweisungen liegen in der Master-DB (`rotation_assignment`) und sind
 * keine `ShiftEntry`-Zeilen des Mandanten. In der Tagesansicht des Telefons
 * fehlten sie deshalb vollständig — auch an sonst leeren Tagen.
 */

import { describe, expect, it } from 'vitest';

import {
  assignmentMatchesDoctor,
  buildMobileRotationEntry,
  rotationEntriesForDate,
  rotationEntriesForDoctorOn,
  rotationEntryChipLabel,
  rotationEntryChipTitle,
  rotationEntryGroupsForDate,
  rotationEntryName,
  type MobileRotationAssignment,
  type MobileRotationWorkplace,
} from '@/components/schedule/mobileRotationEntries';

const DAY = '2026-07-06';

const WORKPLACE: MobileRotationWorkplace = {
  id: 'wp-1',
  name: 'Gyn 1',
  group_id: 7,
  canWrite: false,
  timeslots_enabled: true,
  timeslots: [
    { id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '15:00:00' },
    { id: 'ts-spaet', label: 'Spätdienst', start_time: '15:00:00', end_time: '23:00:00' },
  ],
};

const OTHER_WORKPLACE: MobileRotationWorkplace = {
  id: 'wp-2',
  name: 'Gyn 2',
  group_id: 7,
  timeslots_enabled: true,
  timeslots: [
    { id: 'ts-2-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '15:00:00' },
  ],
};

const assignment = (overrides: Partial<MobileRotationAssignment> = {}): MobileRotationAssignment => ({
  id: 'a-1',
  rotation_workplace_id: 'wp-1',
  date: DAY,
  employee_id: 'doc-1',
  employee_name: 'Anna Adler',
  employee_initials: 'AA',
  timeslot_id: 'ts-frueh',
  ...overrides,
});

describe('buildMobileRotationEntry', () => {
  it('uses the slot window as the default', () => {
    const entry = buildMobileRotationEntry(assignment(), WORKPLACE);

    expect(entry.slotLabel).toBe('Frühdienst');
    expect(entry.timeLabel).toBe('7–15');
    expect(entry.isDeviation).toBe(false);
  });

  it('flags a per-assignment override as a deviation', () => {
    const entry = buildMobileRotationEntry(
      assignment({ start_time: '08:00:00', end_time: '16:30:00' }),
      WORKPLACE,
    );

    expect(entry.timeLabel).toBe('8–16:30');
    expect(entry.standardLabel).toBe('7–15');
    expect(entry.isDeviation).toBe(true);
  });

  it('shows an override on a rotation without timeslots', () => {
    const entry = buildMobileRotationEntry(
      assignment({ timeslot_id: null, start_time: '09:00:00', end_time: '13:00:00' }),
      { ...WORKPLACE, timeslots_enabled: false, timeslots: [] },
    );

    expect(entry.slotLabel).toBeNull();
    expect(entry.timeLabel).toBe('9–13');
    expect(entry.isDeviation).toBe(false);
  });
});

describe('rotationEntryGroupsForDate', () => {
  it('keeps only that day and groups by workplace', () => {
    const groups = rotationEntryGroupsForDate(
      [
        assignment({ id: 'a-1' }),
        assignment({ id: 'a-2', rotation_workplace_id: 'wp-2', timeslot_id: 'ts-2-frueh' }),
        assignment({ id: 'a-3', date: '2026-07-07' }),
      ],
      [WORKPLACE, OTHER_WORKPLACE],
      DAY,
    );

    expect(groups.map((group) => group.workplace.name)).toEqual(['Gyn 1', 'Gyn 2']);
    expect(groups.flatMap((group) => group.entries.map((entry) => entry.assignment.id)))
      .toEqual(['a-1', 'a-2']);
  });

  it('sorts a workplace by shift start (Früh before Spät)', () => {
    const groups = rotationEntryGroupsForDate(
      [
        assignment({ id: 'late', timeslot_id: 'ts-spaet' }),
        assignment({ id: 'early', timeslot_id: 'ts-frueh' }),
      ],
      [WORKPLACE],
      DAY,
    );

    expect(groups[0].entries.map((entry) => entry.assignment.id)).toEqual(['early', 'late']);
  });

  it('drops assignments of workplaces the caller cannot see', () => {
    const groups = rotationEntryGroupsForDate(
      [assignment({ rotation_workplace_id: 'wp-foreign' })],
      [WORKPLACE],
      DAY,
    );

    expect(groups).toEqual([]);
  });
});

describe('rotationEntriesForDate', () => {
  it('returns a flat list of the day, across workplaces', () => {
    const entries = rotationEntriesForDate(
      [
        assignment({ id: 'a-1' }),
        assignment({ id: 'a-2', rotation_workplace_id: 'wp-2', timeslot_id: 'ts-2-frueh' }),
      ],
      [WORKPLACE, OTHER_WORKPLACE],
      DAY,
    );

    expect(entries).toHaveLength(2);
  });
});

describe('assignmentMatchesDoctor', () => {
  it('matches the tenant doctor id', () => {
    expect(assignmentMatchesDoctor(assignment(), { id: 'doc-1' })).toBe(true);
  });

  it('matches the central employee id of a Joker assignment', () => {
    expect(assignmentMatchesDoctor(
      assignment({ employee_id: 'emp-central' }),
      { id: 'doc-1', central_employee_id: 'emp-central' },
    )).toBe(true);
  });

  it('does not match a colleague', () => {
    expect(assignmentMatchesDoctor(assignment(), { id: 'doc-2' })).toBe(false);
    expect(assignmentMatchesDoctor(assignment(), null)).toBe(false);
  });
});

describe('rotationEntriesForDoctorOn', () => {
  it('returns only that person and only that day', () => {
    const entries = rotationEntriesForDoctorOn(
      [
        assignment({ id: 'mine' }),
        assignment({ id: 'colleague', employee_id: 'doc-9' }),
        assignment({ id: 'tomorrow', date: '2026-07-07' }),
      ],
      [WORKPLACE],
      { id: 'doc-1' },
      DAY,
    );

    expect(entries.map((entry) => entry.assignment.id)).toEqual(['mine']);
  });
});

describe('labels', () => {
  it('falls back to the id when no name could be resolved', () => {
    const entry = buildMobileRotationEntry(
      assignment({ employee_name: undefined, employee_initials: null, employee_id: 'doc-77' }),
      WORKPLACE,
    );

    expect(rotationEntryName(entry)).toBe('#doc-77');
  });

  // Woche/Monat zeigen eine Person: dort interessiert der Zielort, nicht der
  // eigene Name.
  it('names the destination workplace plus window on the chip', () => {
    const entry = buildMobileRotationEntry(assignment(), WORKPLACE);

    expect(rotationEntryChipLabel(entry)).toBe('Gyn 1 7–15');
  });

  it('falls back to the employee name when the workplace has none', () => {
    const entry = buildMobileRotationEntry(
      assignment(),
      { ...WORKPLACE, name: '' },
    );

    expect(rotationEntryChipLabel(entry)).toBe('Anna Adler 7–15');
  });

  it('describes destination, slot and window in the tooltip', () => {
    const entry = buildMobileRotationEntry(
      assignment({ start_time: '08:00:00', end_time: '16:30:00' }),
      WORKPLACE,
    );

    expect(rotationEntryChipTitle(entry)).toBe('Gyn 1 · Frühdienst · (8–16:30) – abweichend von 7–15');
  });
});
