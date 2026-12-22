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
  buildReleasedRotationEntry,
  mergeRotationGroupsByName,
  releasedRotationEntriesForDate,
  releasedRotationGroupsForDate,
  rotationEntriesForDate,
  rotationEntriesForDoctorOn,
  rotationEntryChipLabel,
  rotationEntryChipTitle,
  rotationEntryGroupsForDate,
  rotationEntryName,
  type MobileRotationAssignment,
  type MobileRotationWorkplace,
} from '@/components/schedule/mobileRotationEntries';
import type { MyRotationAssignment } from '@/types';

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

const releasedAssignment = (overrides: Partial<MyRotationAssignment> = {}): MyRotationAssignment => ({
  id: 'rel-1',
  date: DAY,
  group_id: 7,
  group_name: 'Gynäkologie Springerpool',
  workplace_id: 'wp-1',
  workplace_name: 'Gyn 1',
  ward_tenant_name: 'Gynäkologie',
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '15:00:00',
  start_time: null,
  end_time: null,
  released: true,
  ...overrides,
});

describe('buildReleasedRotationEntry', () => {
  it('turns a ward-owned stint into a destination chip with its window', () => {
    const entry = buildReleasedRotationEntry(releasedAssignment());

    expect(entry.released).toBe(true);
    expect(entry.slotLabel).toBe('Frühdienst');
    expect(rotationEntryChipLabel(entry)).toBe('Gyn 1 7–15');
  });

  it('shows a deviating ward window as the deviation', () => {
    const entry = buildReleasedRotationEntry(
      releasedAssignment({ start_time: '08:00:00', end_time: '16:30:00' }),
    );

    expect(entry.timeLabel).toBe('8–16:30');
    expect(entry.standardLabel).toBe('7–15');
    expect(entry.isDeviation).toBe(true);
  });

  it('keeps working without a slot', () => {
    const entry = buildReleasedRotationEntry(
      releasedAssignment({
        timeslot_label: null,
        slot_start_time: null,
        slot_end_time: null,
        start_time: '09:00:00',
        end_time: '13:00:00',
      }),
    );

    expect(entry.slotLabel).toBeNull();
    expect(entry.timeLabel).toBe('9–13');
  });

  it('names the ward Dienst and window when the position is known', () => {
    const entry = buildReleasedRotationEntry(
      releasedAssignment({ released_position: 'Notaufnahme' }),
    );

    expect(rotationEntryChipLabel(entry)).toBe('Notaufnahme 7–15');
    expect(rotationEntryChipTitle(entry)).toBe(
      'Gyn 1 · Frühdienst · (7–15) – übernommen: Notaufnahme · Gynäkologie',
    );
  });
});

describe('releasedRotationEntriesForDate', () => {
  it('keeps only released stints of that day', () => {
    const entries = releasedRotationEntriesForDate(
      [
        releasedAssignment({ id: 'mine' }),
        releasedAssignment({ id: 'back-in-pool', released: false }),
        releasedAssignment({ id: 'tomorrow', date: '2026-07-07' }),
      ],
      DAY,
    );

    expect(entries.map((entry) => entry.assignment.id)).toEqual(['mine']);
  });

  it('is empty without own released stints', () => {
    expect(releasedRotationEntriesForDate(undefined, DAY)).toEqual([]);
    expect(releasedRotationEntriesForDate([], DAY)).toEqual([]);
  });

  it('skips stints that are already on screen', () => {
    const entries = releasedRotationEntriesForDate(
      [releasedAssignment({ id: 'mine' })],
      DAY,
      ['mine'],
    );

    expect(entries).toEqual([]);
  });
});

describe('releasedRotationGroupsForDate', () => {
  it('groups the day by workplace like a board row', () => {
    const groups = releasedRotationGroupsForDate(
      [
        releasedAssignment({ id: 'a', workplace_id: 'wp-2', workplace_name: 'Gyn 2' }),
        releasedAssignment({ id: 'b' }),
        releasedAssignment({ id: 'c', date: '2026-07-07' }),
      ],
      DAY,
    );

    expect(groups.map((group) => group.workplace.name)).toEqual(['Gyn 1', 'Gyn 2']);
    expect(groups.flatMap((group) => group.entries.map((entry) => entry.assignment.id)))
      .toEqual(['b', 'a']);
  });

  it('does not leak a stint whose workplace differs from the visible rows', () => {
    // Freigegebene Einsätze kommen aus dem persönlichen Pfad, nie aus
    // `visible-rotations` — eigene synthetische Zeilen-IDs verhindern die
    // Vermischung mit den Zeilen des Boards.
    const groups = releasedRotationGroupsForDate([releasedAssignment()], DAY);

    expect(groups[0].workplace.id).toBe('released-workplace-wp-1');
    expect(groups[0].entries[0].released).toBe(true);
  });
});

describe('mergeRotationGroupsByName', () => {
  const visibleGroup = () => ({
    workplace: WORKPLACE,
    entries: [buildMobileRotationEntry(assignment({ timeslot_id: 'ts-spaet' }), WORKPLACE)],
  });

  it('adds the released entry to the existing row of the same name', () => {
    const merged = mergeRotationGroupsByName(
      [visibleGroup()],
      releasedRotationGroupsForDate([releasedAssignment()], DAY),
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].workplace.id).toBe(WORKPLACE.id);
    // Früh (released, 7–15) vor Spät (15–23).
    expect(merged[0].entries.map((entry) => entry.assignment.id)).toEqual(['rel-1', 'a-1']);
  });

  it('keeps a separate row when the workplace is not visible', () => {
    const merged = mergeRotationGroupsByName(
      [visibleGroup()],
      releasedRotationGroupsForDate(
        [releasedAssignment({ workplace_name: 'Gyn 2', workplace_id: 'wp-2' })],
        DAY,
      ),
    );

    expect(merged.map((group) => group.workplace.name)).toEqual(['Gyn 1', 'Gyn 2']);
  });

  it('leaves the input groups untouched', () => {
    const groups = [visibleGroup()];

    mergeRotationGroupsByName(groups, releasedRotationGroupsForDate([releasedAssignment()], DAY));

    expect(groups[0].entries).toHaveLength(1);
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

    expect(rotationEntryChipTitle(entry)).toBe('Gyn 1 · Frühdienst · Gewünschtes Zeitfenster: 8–16:30');
  });

  it('marks an over-taken stint as taken over by the ward', () => {
    const entry = buildReleasedRotationEntry(releasedAssignment());

    expect(rotationEntryChipTitle(entry)).toBe(
      'Gyn 1 · Frühdienst · (7–15) – übernommen: Gynäkologie',
    );
  });

  it('keeps a released assignment from visible-rotations flagged with its destination', () => {
    const entry = buildMobileRotationEntry(
      assignment({
        released: true,
        released_tenant_name: 'Station Gyn',
        released_position: 'Notaufnahme',
      }),
      WORKPLACE,
    );

    expect(entry.released).toBe(true);
    expect(entry.released_tenant_name).toBe('Station Gyn');
    expect(entry.released_position).toBe('Notaufnahme');
    // Kein Hover auf dem Telefon: der Chip nennt den Dienst und das Zeitfenster.
    expect(rotationEntryChipLabel(entry)).toBe('Notaufnahme 7–15');
    expect(rotationEntryChipTitle(entry)).toBe(
      'Gyn 1 · Frühdienst · (7–15) – übernommen: Notaufnahme · Station Gyn',
    );
  });

  it('falls back to the workplace name for a released stint without a position', () => {
    const entry = buildMobileRotationEntry(
      assignment({ released: true, released_tenant_name: 'Station Gyn' }),
      WORKPLACE,
    );

    expect(rotationEntryChipLabel(entry)).toBe('Gyn 1 7–15');
  });
});
