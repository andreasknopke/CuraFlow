import { describe, expect, it } from 'vitest';

import {
  buildStaffPlanMatrix,
  parseLegend,
  parsePositionLabels,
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

  it('renders positions through the label resolver when one is given', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [
        { date: '2026-10-26', position: 'Röntgen Früh', doctor_id: 'd1', order: 1 },
        { date: '2026-10-26', position: 'Urlaub', doctor_id: 'd1', order: 2 },
      ],
      labelFor,
      labelForPosition: (position) => (position === 'Röntgen Früh' ? 'RF' : 'U'),
    });

    expect(rows[0].cells[0]).toBe('RF\nU');
  });

  it('keeps the full position name when no label resolver is given', () => {
    const rows = buildStaffPlanMatrix({
      doctors: [doctor('d1', 1)],
      dates: DATES,
      shifts: [{ date: '2026-10-26', position: 'Röntgen Früh', doctor_id: 'd1' }],
      labelFor,
    });

    expect(rows[0].cells[0]).toBe('Röntgen Früh');
  });

  describe('planner notes', () => {
    it('writes a note into an otherwise empty cell', () => {
      const rows = buildStaffPlanMatrix({
        doctors: [doctor('d1', 1)],
        dates: DATES,
        shifts: [],
        notes: [{ doctor_id: 'd1', date: '2026-10-27', content: 'Kongress' }],
        labelFor,
      });

      expect(rows[0].cells).toEqual(['', 'Kongress', '']);
      expect(rows[0].isEmpty).toBe(false);
    });

    it('puts the note before the day’s positions', () => {
      const rows = buildStaffPlanMatrix({
        doctors: [doctor('d1', 1)],
        dates: DATES,
        shifts: [{ date: '2026-10-26', position: 'Spätdienst', doctor_id: 'd1' }],
        notes: [{ doctor_id: 'd1', date: '2026-10-26', content: 'nur bis 18 Uhr' }],
        labelFor,
      });

      expect(rows[0].cells[0]).toBe('nur bis 18 Uhr\nSpätdienst');
    });

    it('drops blank notes and notes of other employees', () => {
      const rows = buildStaffPlanMatrix({
        doctors: [doctor('d1', 1)],
        dates: DATES,
        shifts: [],
        notes: [
          { doctor_id: 'd1', date: '2026-10-26', content: '   ' },
          { doctor_id: 'd2', date: '2026-10-27', content: 'Kongress' },
        ],
        labelFor,
      });

      expect(rows[0].cells).toEqual(['', '', '']);
    });

    it('renders ISO date strings from the database', () => {
      const rows = buildStaffPlanMatrix({
        doctors: [doctor('d1', 1)],
        dates: DATES,
        shifts: [],
        notes: [{ doctor_id: 'd1', date: '2026-10-28T00:00:00.000Z', content: 'Kongress' }],
        labelFor,
      });

      expect(rows[0].cells[2]).toBe('Kongress');
    });
  });
});

describe('parsePositionLabels', () => {
  it('returns the requested mapping', () => {
    const labels = parsePositionLabels({ 'Röntgen Früh': 'RF', Urlaub: 'U' });

    expect(labels.get('Röntgen Früh')).toBe('RF');
    expect(labels.get('Urlaub')).toBe('U');
    expect(labels.size).toBe(2);
  });

  it('yields an empty map for anything that is not a plain object', () => {
    expect(parsePositionLabels(null).size).toBe(0);
    expect(parsePositionLabels(undefined).size).toBe(0);
    expect(parsePositionLabels('RF').size).toBe(0);
    expect(parsePositionLabels([['Urlaub', 'U']]).size).toBe(0);
  });

  it('drops entries with a non-string or blank label', () => {
    const labels = parsePositionLabels({ Urlaub: 'U', Krank: 42, Frei: '   ' });

    expect([...labels.keys()]).toEqual(['Urlaub']);
  });

  it('rejects over-long labels and positions', () => {
    const labels = parsePositionLabels({
      Urlaub: 'U'.repeat(21),
      ['x'.repeat(201)]: 'X',
      Krank: 'K',
    });

    expect([...labels.keys()]).toEqual(['Krank']);
  });

  it('caps the number of entries', () => {
    const payload: Record<string, string> = {};
    for (let index = 0; index < 600; index += 1) payload[`P${index}`] = 'X';

    expect(parsePositionLabels(payload).size).toBe(500);
  });
});

describe('parseLegend', () => {
  it('returns the given entries in order', () => {
    expect(parseLegend(['RFr = Röntgen Früh', 'U = Urlaub']))
      .toEqual(['RFr = Röntgen Früh', 'U = Urlaub']);
  });

  it('yields an empty list for anything that is not an array', () => {
    expect(parseLegend(null)).toEqual([]);
    expect(parseLegend(undefined)).toEqual([]);
    expect(parseLegend('RFr = Röntgen Früh')).toEqual([]);
    expect(parseLegend({ U: 'Urlaub' })).toEqual([]);
  });

  it('drops non-strings, blanks and over-long entries', () => {
    expect(parseLegend(['U = Urlaub', 42, '   ', 'x'.repeat(201)])).toEqual(['U = Urlaub']);
  });

  it('trims surrounding whitespace', () => {
    expect(parseLegend(['  U = Urlaub  '])).toEqual(['U = Urlaub']);
  });

  it('caps the number of entries', () => {
    const payload = Array.from({ length: 300 }, (_, index) => `P${index} = Posten ${index}`);

    expect(parseLegend(payload)).toHaveLength(200);
  });
});
