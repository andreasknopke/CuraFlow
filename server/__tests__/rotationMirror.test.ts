/**
 * Unit tests for the rotation-mirror planning core (server/utils/rotationMirrorPlan).
 *
 * `planRotationMirrorRows` is pure, so these drive it with literal inputs and
 * assert the desired (date, doctor_id, position) tuples — no DB, no clock.
 */
import { describe, it, expect } from 'vitest';
import {
  planRotationMirrorRows,
  mirrorKey,
  doctorDateKey,
  cellDateKey,
  workplaceAllowsMultiple,
  type PlanInput,
} from '../utils/rotationMirrorPlan.js';

const STATION = { name: 'Station 1', category: 'Rotationen', active_days: [1, 2, 3, 4, 5], allows_absence_overlap: 0 };

const BASE_RULES: Record<string, boolean> = {
  Urlaub: true,
  Schichturlaub: true,
  Krank: true,
  Frei: true,
  Dienstreise: false,
  'Nicht verfügbar': true,
};

/** A Monday-to-Friday rotation week in Jan 2026 (2026-01-05 is a Monday). */
function makeInput(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    rotations: [{ doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-05', end_date: '2026-01-09' }],
    workplaces: [STATION],
    workplaceCategories: [],
    doctors: [{ id: 'doc-1', fte: 1.0 }],
    staffingPlanEntries: [],
    shifts: [],
    centralAbsences: [],
    overrides: new Set<string>(),
    scheduleBlocks: new Set<string>(),
    absenceRules: { ...BASE_RULES },
    dateFrom: '2026-01-01',
    dateTo: '2026-01-31',
    ...overrides,
  };
}

describe('mirrorKey', () => {
  it('joins doctor, date and position with a pipe', () => {
    expect(mirrorKey('doc-1', '2026-01-05', 'Station 1')).toBe('doc-1|2026-01-05|Station 1');
  });
});

describe('doctorDateKey / cellDateKey', () => {
  it('builds the doctor-date key', () => {
    expect(doctorDateKey('doc-1', '2026-01-05')).toBe('doc-1|2026-01-05');
  });

  it('builds the cell key', () => {
    expect(cellDateKey('2026-01-05', 'Station 1')).toBe('2026-01-05|Station 1');
  });
});

describe('workplaceAllowsMultiple', () => {
  it('defaults rotation workplaces to multiple occupancy', () => {
    expect(workplaceAllowsMultiple(STATION, [])).toBe(true);
  });

  it('honours the workplace override', () => {
    expect(workplaceAllowsMultiple({ ...STATION, allows_multiple: 0 }, [])).toBe(false);
  });

  it('uses the built-in category default before a configured category', () => {
    expect(
      workplaceAllowsMultiple(STATION, [{ name: 'Rotationen', allows_multiple: false }]),
    ).toBe(true);
  });

  it('honours a configured custom category', () => {
    const custom = { ...STATION, category: 'Eigene Rotation' };
    expect(
      workplaceAllowsMultiple(custom, [{ name: 'Eigene Rotation', allows_multiple: false }]),
    ).toBe(false);
  });

  it('defaults custom categories to multiple occupancy', () => {
    const custom = { ...STATION, category: 'Eigene Rotation' };
    expect(workplaceAllowsMultiple(custom, [])).toBe(true);
  });
});

describe('planRotationMirrorRows', () => {
  it('materializes one row per active weekday in the rotation range', () => {
    const rows = planRotationMirrorRows(makeInput());
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.date)).toEqual([
      '2026-01-05',
      '2026-01-06',
      '2026-01-07',
      '2026-01-08',
      '2026-01-09',
    ]);
    expect(rows.every((r) => r.doctor_id === 'doc-1' && r.position === 'Station 1')).toBe(true);
  });

  it('skips a date the planner explicitly removed (override)', () => {
    const input = makeInput({ overrides: new Set([mirrorKey('doc-1', '2026-01-06', 'Station 1')]) });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-06');
    expect(rows).toHaveLength(4);
  });

  it('skips a date when the doctor is manually assigned elsewhere', () => {
    const input = makeInput({
      shifts: [{ doctor_id: 'doc-1', date: '2026-01-07', position: 'Notaufnahme', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-07');
  });

  it('skips a date when the cell is manually occupied by another doctor and only one doctor fits', () => {
    const input = makeInput({
      workplaces: [{ ...STATION, allows_multiple: 0 }],
      shifts: [{ doctor_id: 'doc-2', date: '2026-01-08', position: 'Station 1', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-08');
  });

  it('keeps the mirror row when the cell is occupied but the workplace allows multiple doctors', () => {
    const input = makeInput({
      shifts: [{ doctor_id: 'doc-2', date: '2026-01-08', position: 'Station 1', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).toContain('2026-01-08');
  });

  it('skips a date with a blocking absence (Frei) on the doctor', () => {
    const input = makeInput({
      shifts: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Frei', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-06');
  });

  it('keeps the mirror row when the absence position is non-blocking (Dienstreise)', () => {
    const input = makeInput({
      shifts: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Dienstreise', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).toContain('2026-01-06');
  });

  it('skips a date with a blocking central absence for a linked doctor', () => {
    const input = makeInput({
      doctors: [{ id: 'doc-1', fte: 1.0, central_employee_id: 'emp-1' }],
      centralAbsences: [{ employee_id: 'emp-1', date: '2026-01-07', position: 'Krank' }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-07');
  });

  it('keeps the mirror row over an absence when the workplace allows overlap', () => {
    const input = makeInput({
      workplaces: [{ ...STATION, allows_absence_overlap: 1 }],
      shifts: [{ doctor_id: 'doc-1', date: '2026-01-06', position: 'Frei', rotation_mirror: 0 }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).toContain('2026-01-06');
  });

  it('skips a date when the doctor is unavailable per the staffing plan (KO)', () => {
    const input = makeInput({
      staffingPlanEntries: [{ doctor_id: 'doc-1', year: 2026, month: 1, value: 'KO' }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows).toHaveLength(0);
  });

  it('skips a date whose cell is blocked by a ScheduleBlock', () => {
    const input = makeInput({
      scheduleBlocks: new Set([cellDateKey('2026-01-06', 'Station 1')]),
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-06');
  });

  it('produces nothing when the modality is not a rotation workplace', () => {
    const input = makeInput({
      rotations: [{ doctor_id: 'doc-1', modality: 'Dienste', start_date: '2026-01-05', end_date: '2026-01-09' }],
    });
    const rows = planRotationMirrorRows(input);
    expect(rows).toHaveLength(0);
  });

  it('skips inactive weekdays (weekend) for a Mon-Fri workplace', () => {
    // 2026-01-10/11 are Sat/Sun; extend the rotation to cover them.
    const input = makeInput({
      rotations: [{ doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-09', end_date: '2026-01-12' }],
    });
    const rows = planRotationMirrorRows(input);
    const dates = rows.map((r) => r.date);
    expect(dates).toContain('2026-01-09'); // Friday
    expect(dates).not.toContain('2026-01-10'); // Saturday
    expect(dates).not.toContain('2026-01-11'); // Sunday
    expect(dates).toContain('2026-01-12'); // Monday
  });

  it('treats a public holiday like Sunday (inactive for a Mon-Fri workplace)', () => {
    const input = makeInput({
      isPublicHoliday: (d) => d.getUTCDate() === 6, // 2026-01-06 is a "holiday"
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).not.toContain('2026-01-06');
  });

  it('clips the rotation to the requested window', () => {
    const input = makeInput({ dateFrom: '2026-01-06', dateTo: '2026-01-07' });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).toEqual(['2026-01-06', '2026-01-07']);
  });

  it('plans dates before the current day when inside the window', () => {
    // The window is the only lower bound — the planner no longer hides past days.
    const input = makeInput({ dateFrom: '2026-01-05', dateTo: '2026-01-09' });
    const rows = planRotationMirrorRows(input);
    expect(rows.map((r) => r.date)).toContain('2026-01-05');
  });

  it('restricts to a single doctor when doctorId is set', () => {
    const input = makeInput({
      rotations: [
        { doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-05', end_date: '2026-01-09' },
        { doctor_id: 'doc-2', modality: 'Station 1', start_date: '2026-01-05', end_date: '2026-01-09' },
      ],
      doctors: [{ id: 'doc-1', fte: 1.0 }, { id: 'doc-2', fte: 1.0 }],
      doctorId: 'doc-2',
    });
    const rows = planRotationMirrorRows(input);
    expect(rows.every((r) => r.doctor_id === 'doc-2')).toBe(true);
    expect(rows).toHaveLength(5);
  });

  it('deduplicates overlapping rotations for the same tuple', () => {
    const input = makeInput({
      rotations: [
        { doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-05', end_date: '2026-01-09' },
        { doctor_id: 'doc-1', modality: 'Station 1', start_date: '2026-01-06', end_date: '2026-01-07' },
      ],
    });
    const rows = planRotationMirrorRows(input);
    const keys = rows.map((r) => mirrorKey(r.doctor_id, r.date, r.position));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
