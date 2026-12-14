/**
 * Übernommene Pool-Einsätze im Desktop-Wochenplan.
 *
 * Nach der Freigabe durch eine Station verschwindet die Zeile aus
 * `visible-rotations`. Der persönliche Pfad `/my-assignments` liefert sie mit
 * `released = true`; daraus werden Board-Zeilen gebaut — ohne die Pool-Planer-
 * Zeilen zu berühren und ohne doppelte „Gyn 1“-Zeilen.
 */
import { describe, expect, it } from 'vitest';

import {
  buildReleasedRotationBoardData,
  type VisibleRotationWorkplaceLike,
} from '@/components/schedule/releasedRotationBoard';
import type { MyRotationAssignment } from '@/types';

const DAY = '2026-07-06';

const visibleWorkplace: VisibleRotationWorkplaceLike = {
  id: 'rw-gyn1',
  name: 'Gyn 1',
  canWrite: false,
  timeslots_enabled: true,
  timeslots: [
    { id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' },
    { id: 'ts-spaet', label: 'Spätdienst', start_time: '14:00:00', end_time: '22:00:00' },
  ],
};

const plannerWorkplace: VisibleRotationWorkplaceLike = {
  ...visibleWorkplace,
  canWrite: true,
};

const released = (overrides: Partial<MyRotationAssignment> = {}): MyRotationAssignment => ({
  id: 'rel-1',
  date: DAY,
  group_id: 5,
  group_name: 'Pool',
  workplace_id: 'rw-gyn1',
  workplace_name: 'Gyn 1',
  ward_tenant_name: 'Station Gyn',
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '14:00:00',
  start_time: null,
  end_time: null,
  released: true,
  ...overrides,
});

describe('buildReleasedRotationBoardData', () => {
  it('returns nothing when no stint was released', () => {
    expect(buildReleasedRotationBoardData([], [visibleWorkplace])).toEqual({
      extraWorkplaces: [],
      assignments: [],
    });
    expect(buildReleasedRotationBoardData(
      [released({ released: false })],
      [visibleWorkplace],
    )).toEqual({ extraWorkplaces: [], assignments: [] });
  });

  it('reuses the visible ward workplace and its timeslot', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [released()],
      [visibleWorkplace],
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA' },
    );

    expect(extraWorkplaces).toEqual([]);
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({
      id: 'rel-1',
      rotation_workplace_id: 'rw-gyn1',
      timeslot_id: 'ts-frueh',
      employee_id: 'doc-1',
      employee_name: 'Dr. Anna Adler',
      employee_initials: 'AA',
      released: true,
      canManage: false,
    });
  });

  it('matches the workplace by name when the id differs', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [released({ workplace_id: 'other-id' })],
      [visibleWorkplace],
    );

    expect(extraWorkplaces).toEqual([]);
    expect(assignments[0].rotation_workplace_id).toBe('rw-gyn1');
  });

  it('never places a personal stint on the pool planner grid', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [released()],
      [plannerWorkplace],
    );

    expect(assignments[0].rotation_workplace_id).toBe('released-workplace-rw-gyn1');
    expect(extraWorkplaces).toHaveLength(1);
    expect(extraWorkplaces[0]).toMatchObject({
      id: 'released-workplace-rw-gyn1',
      name: 'Gyn 1',
      canWrite: false,
      canDemand: false,
      released: true,
      timeslots_enabled: true,
    });
    expect(extraWorkplaces[0].timeslots[0]).toMatchObject({
      label: 'Frühdienst',
      start_time: '07:00:00',
      end_time: '14:00:00',
    });
  });

  it('adds a synthetic row when the workplace is not visible at all', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [released({ workplace_id: 'foreign', workplace_name: 'Gyn 2' })],
      [],
    );

    expect(extraWorkplaces.map((workplace) => workplace.name)).toEqual(['Gyn 2']);
    expect(assignments[0].rotation_workplace_id).toBe('released-workplace-foreign');
  });

  it('keeps a stint without a slot window renderable', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [released({
        workplace_id: 'foreign',
        workplace_name: 'Gyn 2',
        timeslot_label: null,
        slot_start_time: null,
        slot_end_time: null,
        start_time: '08:00:00',
        end_time: '16:00:00',
      })],
      [],
    );

    expect(extraWorkplaces[0].timeslots_enabled).toBe(false);
    expect(extraWorkplaces[0].timeslots).toEqual([]);
    expect(assignments[0].timeslot_id).toBeNull();
    expect(assignments[0].start_time).toBe('08:00:00');
  });

  it('groups several stints of one visible workplace into that row', () => {
    const { extraWorkplaces, assignments } = buildReleasedRotationBoardData(
      [
        released({ id: 'rel-1' }),
        released({ id: 'rel-2', date: '2026-07-07', timeslot_label: 'Spätdienst', slot_start_time: '14:00:00', slot_end_time: '22:00:00' }),
      ],
      [visibleWorkplace],
    );

    expect(extraWorkplaces).toEqual([]);
    expect(assignments.map((assignment) => assignment.timeslot_id)).toEqual(['ts-frueh', 'ts-spaet']);
  });
});
