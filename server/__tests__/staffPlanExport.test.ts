import { describe, expect, it } from 'vitest';

import {
  buildStaffPlanMatrix,
  toExportDateKey,
} from '../utils/staffPlanExport.js';

const DATES = ['2026-10-26', '2026-10-27', '2026-10-28'];

const doctor = (id: string, order: number, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Doc ${id}`,
  order,
  is_active: true,
  ...extra,
});

const labelFor = (entry: { name?: string | null }): string => entry.name ?? '';

describe('toExportDateKey', () => {
  it('normalises ISO strings and Date objects to yyyy-MM-dd', () => {
    expect(toExportDateKey('2026-10-26T00:00:00.000Z')).toBe('2026-10-26');
    expect(toExportDateKey(new Date(2026, 9, 6))).toBe('2026-10-06');
  });

  it('returns an empty key for missing values', () => {
    expect(toExportDateKey(null)).toBe('');
    expect(toExportDateKey(undefined)).toBe('');
  });
});

describe('buildStaffPlanMatrix', () => {
  it('renders one row per employee and one column per day', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1), doctor('d2', 2)],
      dates: DATES,
      shifts: [
        { date: '2026-10-26', position: 'Röntgen Früh', doctor_id: 'd1' },
        { date: '2026-10-27', position: 'Spätdienst', doctor_id: 'd2' },
      ],
      labelFor,
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ label: 'Doc d1', cells: ['Röntgen Früh', '', ''], isEmpty: false });
    expect(rows[1]).toMatchObject({ label: 'Doc d2', cells: ['', 'Spätdienst', ''], isEmpty: false });
  });

  it('stacks several positions of one day in their stored order', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-10-26', position: 'Rotation', doctor_id: 'd1', order: 2 },
        { date: '2026-10-26', position: 'Röntgen Früh', doctor_id: 'd1', order: 1 },
      ],
      labelFor,
    });

    expect(rows[0].cells[0]).toBe('Röntgen Früh\nRotation');
  });

  it('keeps the incoming team order', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d2', 2, { name: 'Zimmer' }), doctor('d1', 1, { name: 'Albers' })],
      dates: DATES,
      shifts: [],
      labelFor,
    });

    expect(rows.map((row) => row.label)).toEqual(['Zimmer', 'Albers']);
  });

  it('hides an inactive employee without entries but keeps one that still has entries', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [
        doctor('d1', 1, { is_active: false }),
        doctor('d2', 2, { is_active: false }),
        doctor('d3', 3),
      ],
      dates: DATES,
      shifts: [{ date: '2026-10-27', position: 'Urlaub', doctor_id: 'd2' }],
      labelFor,
    });

    expect(rows.map((row) => row.label)).toEqual(['Doc d2', 'Doc d3']);
  });

  it('ignores entries without an employee', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [{ date: '2026-10-26', position: 'Urlaub', doctor_id: null }],
      labelFor,
    });

    expect(rows[0].cells).toEqual(['', '', '']);
    expect(rows[0].isEmpty).toBe(true);
  });

  it('ignores entries outside the exported days', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [{ date: '2026-11-15', position: 'Spätdienst', doctor_id: 'd1' }],
      labelFor,
    });

    expect(rows[0].cells).toEqual(['', '', '']);
  });

  it('drops blank positions instead of writing empty lines', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-10-26', position: '  ', doctor_id: 'd1' },
        { date: '2026-10-26', position: 'Spätdienst', doctor_id: 'd1' },
      ],
      labelFor,
    });

    expect(rows[0].cells[0]).toBe('Spätdienst');
  });
});
