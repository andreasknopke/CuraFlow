/**
 * The dashboard merges the employee's own tenant Dienst rows with his
 * Springerpool stints (master DB) into one chronological list. The pool stints
 * are invisible otherwise: they are not ShiftEntry rows of his tenant.
 */
import { describe, expect, it } from 'vitest';

import { buildDashboardServiceRows } from '@/utils/dashboardServiceRows';
import type { MyRotationAssignment } from '@/types';

const rotation = (overrides: Partial<MyRotationAssignment>): MyRotationAssignment => ({
  id: 'r1',
  date: '2026-12-15',
  group_id: 1,
  group_name: 'Gynäkologie Springerpool',
  workplace_id: 'w1',
  workplace_name: 'Gyn 1',
  ward_tenant_name: 'Station Gyn 1',
  timeslot_label: 'Frühdienst',
  slot_start_time: '07:00:00',
  slot_end_time: '15:00:00',
  start_time: null,
  end_time: null,
  released: false,
  ...overrides,
});

const shift = (id: string, date: string, position = 'Dienst Vordergrund') => ({ id, date, position });

describe('buildDashboardServiceRows', () => {
  it('merges local Dienst rows and pool stints in date order', () => {
    const rows = buildDashboardServiceRows(
      [shift('s2', '2026-12-14'), shift('s3', '2026-12-20')],
      [rotation({ id: 'r1', date: '2026-12-15' })],
    );

    expect(rows.map((row) => [row.kind, row.date])).toEqual([
      ['shift', '2026-12-14'],
      ['rotation', '2026-12-15'],
      ['shift', '2026-12-20'],
    ]);
  });

  it('keeps the pool assignment payload reachable for the row', () => {
    const [row] = buildDashboardServiceRows([], [rotation({ id: 'abc' })]);

    expect(row.kind).toBe('rotation');
    if (row.kind !== 'rotation') throw new Error('expected a rotation row');
    expect(row.assignment.workplace_name).toBe('Gyn 1');
    expect(row.assignment.timeslot_label).toBe('Frühdienst');
  });

  it('keeps local Dienst rows first on the same date (stable output)', () => {
    const rows = buildDashboardServiceRows(
      [shift('s1', '2026-12-15')],
      [rotation({ id: 'r1', date: '2026-12-15' })],
    );

    expect(rows.map((row) => row.kind)).toEqual(['shift', 'rotation']);
  });

  it('caps the list at ten entries', () => {
    const rotations = Array.from({ length: 12 }, (_, index) => rotation({
      id: `r${index}`,
      date: `2026-12-${String(index + 1).padStart(2, '0')}`,
    }));

    const rows = buildDashboardServiceRows([], rotations);

    expect(rows).toHaveLength(10);
    expect(rows[9]?.date).toBe('2026-12-10');
  });

  it('returns an empty list when nothing is scheduled', () => {
    expect(buildDashboardServiceRows([], [])).toEqual([]);
  });
});
