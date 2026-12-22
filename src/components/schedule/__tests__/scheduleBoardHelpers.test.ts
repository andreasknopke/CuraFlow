// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import type { Doctor } from '@/types';
import {
  getDoctorNameLabel,
  getInitialScheduleState,
  fitNameFontSize,
  getShiftNameDisplay,
  getInitialNameMode,
  getMultiStaffLayout,
  getMultiStaffNameDisplay,
  getShiftTimeWindow,
  buildTimeslotSelectionOption,
  formatWeekRangeLabel,
  MIN_NAME_FONT_SIZE,
} from '../scheduleBoardHelpers';

const makeDoctor = (name: string, initials?: string): Doctor => ({
  id: `doc-${name}`,
  name,
  initials,
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 0,
  is_active: true,
  created_date: '2024-01-01',
  updated_date: '2024-01-01',
});

describe('getDoctorNameLabel', () => {
  const doctor = makeDoctor('Sandra Müller');

  it('returns the full name in fullName mode', () => {
    expect(getDoctorNameLabel(doctor, 'fullName')).toBe('Sandra Müller');
  });

  it('returns only the last name in lastName mode', () => {
    expect(getDoctorNameLabel(doctor, 'lastName')).toBe('Müller');
  });

  it('returns "S. Müller" in lastNameWithInitial mode', () => {
    expect(getDoctorNameLabel(doctor, 'lastNameWithInitial')).toBe('S. Müller');
  });

  it('keeps umlauts in the first-name initial', () => {
    expect(getDoctorNameLabel(makeDoctor('Änne Bäcker'), 'lastNameWithInitial')).toBe('Ä. Bäcker');
  });

  it('falls back to the whole name for single-word names', () => {
    const cher = makeDoctor('Cher');
    expect(getDoctorNameLabel(cher, 'lastName')).toBe('Cher');
    expect(getDoctorNameLabel(cher, 'lastNameWithInitial')).toBe('Cher');
  });

  it('returns an empty string for missing names', () => {
    expect(getDoctorNameLabel(undefined, 'fullName')).toBe('');
    expect(getDoctorNameLabel(makeDoctor(''), 'lastName')).toBe('');
  });
});

describe('fitNameFontSize', () => {
  it('keeps the base font size when the label fits the cell', () => {
    expect(fitNameFontSize('Kurz', 400, 14)).toBe(14);
  });

  it('shrinks long labels to fit narrow cells but never below the minimum', () => {
    const result = fitNameFontSize('Sandra Müller', 60, 14);
    expect(result).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(fitNameFontSize('Sandra Müller', null, 14)).toBe(14);
  });

  it('keeps the base font size for empty labels', () => {
    expect(fitNameFontSize('', 60, 14)).toBe(14);
  });
});

describe('getShiftNameDisplay', () => {
  const doctor = makeDoctor('Sandra Müller', 'SM');
  const base = {
    doctor,
    compactLabel: 'SM',
    isSplitModeActive: false,
    isSingleShift: true,
    cellWidth: 400,
    gridFontSize: 14,
    boxSize: 49,
  };

  it('always renders compact chips in initials mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'initials' })).toEqual({
      displayMode: 'compact',
      label: 'SM',
      fontSize: 14,
    });
  });

  it('renders the full name in adaptive mode when the cell is wide enough', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive' })).toEqual({
      displayMode: 'full',
      label: 'Sandra Müller',
      fontSize: 14,
    });
  });

  it('falls back to a chip in adaptive mode when the cell is too narrow', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive', cellWidth: 100 })).toEqual({
      displayMode: 'compact',
      label: 'SM',
      fontSize: 14,
    });
  });

  it('renders chips for multiple shifts in adaptive mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive', isSingleShift: false }).displayMode).toBe('compact');
  });

  it('always renders chips when the split view is active', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'fullName', isSplitModeActive: true }).displayMode).toBe('compact');
  });

  it('always renders full-width name bars for name modes', () => {
    for (const mode of ['fullName', 'lastName', 'lastNameWithInitial'] as const) {
      expect(getShiftNameDisplay({ ...base, mode }).displayMode).toBe('full');
    }
  });

  it('builds the correct label per name mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'lastName' }).label).toBe('Müller');
    expect(getShiftNameDisplay({ ...base, mode: 'lastNameWithInitial' }).label).toBe('S. Müller');
  });

  it('fits the font size to the cell width for name modes', () => {
    const result = getShiftNameDisplay({ ...base, mode: 'fullName', cellWidth: 60 });
    expect(result.displayMode).toBe('full');
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result.fontSize).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'fullName', cellWidth: null }).fontSize).toBe(14);
  });
});

describe('getMultiStaffLayout', () => {
  const gridFontSize = 14;
  const boxSize = 49;

  it('returns stacked for a single label', () => {
    expect(getMultiStaffLayout({ labels: ['Müller'], cellWidth: 800, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns stacked when the cell width is unknown', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt'], cellWidth: null, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns stacked when the cell is too narrow for side-by-side bars', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt'], cellWidth: 120, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns side-by-side when the cell is wide enough for all labels', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt', 'Bäcker'], cellWidth: 800, gridFontSize, boxSize })).toBe('side-by-side');
  });

  it('returns stacked when a long label cannot fit at the minimum font size', () => {
    expect(getMultiStaffLayout({
      labels: ['Sandra Müller-Baumgartner', 'Schmidt'],
      cellWidth: 200,
      gridFontSize,
      boxSize,
    })).toBe('stacked');
  });

  it('tolerates empty labels (missing doctor) when checking the width', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', ''], cellWidth: 200, gridFontSize, boxSize })).toBe('side-by-side');
  });
});

describe('getMultiStaffNameDisplay', () => {
  const doctor = makeDoctor('Sandra Müller', 'SM');

  it('renders a full name bar with a fitted font size for wide cells', () => {
    const result = getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 });
    expect(result.displayMode).toBe('full');
    expect(result.label).toBe('Sandra Müller');
    expect(result.fontSize).toBeLessThanOrEqual(14);
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
  });

  it('builds the label per name mode', () => {
    expect(getMultiStaffNameDisplay({ doctor, mode: 'lastName', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 }).label).toBe('Müller');
    expect(getMultiStaffNameDisplay({ doctor, mode: 'lastNameWithInitial', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 }).label).toBe('S. Müller');
  });

  it('fits the font to the per-bar share of the row width', () => {
    const result = getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: 160, gridFontSize: 14, boxSize: 49, count: 2 });
    expect(result.displayMode).toBe('full');
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result.fontSize).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: null, gridFontSize: 14, boxSize: 49, count: 2 }).fontSize).toBe(14);
  });
});

describe('getShiftTimeWindow', () => {
  const noModels = new Map();
  const noEmployees = new Map();
  const SLOT = { id: 'ts-1', workplace_id: 'wp-gyn', label: 'Früh', start_time: '08:00:00', end_time: '16:00:00' };
  const workplace = { id: 'wp-gyn', name: 'Gyn 1', timeslots_enabled: true, work_time_percentage: 100 } as any;
  // No part-time info → the slot's own window is used as-is (the standard case).
  const window = (shift: any, slots: any[], wp: any = workplace) =>
    getShiftTimeWindow(shift, undefined, wp, slots, noModels as any, noEmployees as any);

  it('uses the explicit shift times when present', () => {
    // An individually adjusted window (e.g. 05:30 instead of the slot's 07:00).
    const shift = { id: 's1', position: 'Gyn 1', start_time: '05:30', end_time: '12:00' } as any;

    expect(window(shift, [SLOT])).toEqual({ startTime: '05:30', endTime: '12:00' });
  });

  it('resolves the standard window from the shift timeslot', () => {
    // The reported case: a standard Dienst stores no start/end on the shift.
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-1', start_time: null, end_time: null } as any;

    expect(window(shift, [SLOT])).toEqual({ startTime: '08:00', endTime: '16:00' });
  });

  it('falls back to the workplace default timeslot when the shift has none', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: null, start_time: null, end_time: null } as any;

    expect(window(shift, [SLOT])).toEqual({ startTime: '08:00', endTime: '16:00' });
  });

  it('does not substitute another slot when the referenced one is missing', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-gone', start_time: null, end_time: null } as any;

    expect(window(shift, [SLOT])).toBeNull();
  });

  it('returns null when there is nothing to resolve', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: null, start_time: null, end_time: null } as any;

    expect(window(shift, [], { id: 'wp-x', timeslots_enabled: false } as any)).toBeNull();
  });

  it('keeps an overnight slot window intact', () => {
    const night = { id: 'ts-n', workplace_id: 'wp-gyn', label: 'Nacht', start_time: '23:00:00', end_time: '07:00:00' };
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-n', start_time: null, end_time: null } as any;

    expect(window(shift, [night])).toEqual({ startTime: '23:00', endTime: '07:00' });
  });

  it('shortens the window for a part-time employee instead of using the whole slot', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-1', start_time: null, end_time: null } as any;
    const partTimer = {
      ...makeDoctor('Sandra Müller', 'SM'),
      fte: 0.8,
      part_time_model: 'reduced_daily',
      central_employee_id: 'employee-1',
    };
    const employees = new Map([['employee-1', { id: 'employee-1', target_hours_per_week: 40 }]]);

    const result = getShiftTimeWindow(shift, partTimer, workplace, [SLOT] as any, noModels as any, employees as any);

    expect(result).toEqual({ startTime: '08:00', endTime: '14:54' });
  });

  it('leaves a short Dienst untouched when the daily target is not shorter than the Dienst', () => {
    const shortSlot = { id: 'ts-short', workplace_id: 'wp-gyn', label: 'Kurz', start_time: '07:00:00', end_time: '14:00:00' };
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-short', start_time: null, end_time: null } as any;
    const fullTimer = { ...makeDoctor('Max Vollzeit', 'MV'), part_time_model: 'reduced_daily', target_weekly_hours: 40 };

    const result = getShiftTimeWindow(shift, fullTimer, workplace, [shortSlot] as any, noModels as any, noEmployees as any);

    expect(result).toEqual({ startTime: '07:00', endTime: '14:00' });
  });

  it('ignores reduced_daily for a full-time employee (FTE 1)', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-short', start_time: null, end_time: null } as any;
    const shortSlot = { id: 'ts-short', workplace_id: 'wp-gyn', label: 'Kurz', start_time: '07:00:00', end_time: '14:00:00' };
    // Full-time with the default 38.5 h contract (7.7 h/day). A 7 h Dienst
    // must stay exactly 7 h and must not be filled up to 8 h.
    const fullTimer = { ...makeDoctor('Max Vollzeit', 'MV'), fte: 1, part_time_model: 'reduced_daily' };

    const result = getShiftTimeWindow(shift, fullTimer, workplace, [shortSlot] as any, noModels as any, noEmployees as any);

    expect(result).toEqual({ startTime: '07:00', endTime: '14:00' });
  });

  it('ignores reduced_daily for a full-time employee on an 8 h Dienst', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-1', start_time: null, end_time: null } as any;
    const fullTimer = { ...makeDoctor('Max Vollzeit', 'MV'), fte: 1, part_time_model: 'reduced_daily' };

    const result = getShiftTimeWindow(shift, fullTimer, workplace, [SLOT] as any, noModels as any, noEmployees as any);
    const option = buildTimeslotSelectionOption(SLOT as any, fullTimer as any, workplace, noModels as any, noEmployees as any);

    expect(result).toEqual({ startTime: '08:00', endTime: '16:00' });
    expect(option.effectiveTimeRange).toBe('08:00-16:00');
    expect(option.customBreakMinutes).toBe(0);
  });

  it('never extends the Dienst end past the slot when a part-timer is reduced close to the slot end', () => {
    const shift = { id: 's1', position: 'Gyn 1', timeslot_id: 'ts-1', start_time: null, end_time: null } as any;
    // FTE 0.96 of 40 h → 7.7 h/day (462 min) vs 8 h slot. Adding the 30-minute
    // break would push the end to 16:12; it must stay at the slot end 16:00.
    const partTimer = {
      ...makeDoctor('Sandra Müller', 'SM'),
      fte: 0.96,
      part_time_model: 'reduced_daily',
      central_employee_id: 'employee-1',
    };
    const employees = new Map([['employee-1', { id: 'employee-1', target_hours_per_week: 40 }]]);

    const result = getShiftTimeWindow(shift, partTimer, workplace, [SLOT] as any, noModels as any, employees as any);
    const option = buildTimeslotSelectionOption(SLOT as any, partTimer as any, workplace, noModels as any, employees as any);

    expect(result).toEqual({ startTime: '08:00', endTime: '16:00' });
    expect(option.effectiveTimeRange).toBe('08:00-16:00');
    expect(option.customBreakMinutes).toBe(18);
  });
});

describe('getInitialNameMode', () => {
  it('prefers a valid value from the user profile', () => {
    expect(getInitialNameMode('lastName', 'initials', false)).toBe('lastName');
  });

  it('falls back to a valid localStorage value', () => {
    expect(getInitialNameMode(undefined, 'fullName', false)).toBe('fullName');
  });

  it('migrates the legacy initials-only flag to initials mode', () => {
    expect(getInitialNameMode(undefined, null, true)).toBe('initials');
    expect(getInitialNameMode(undefined, null, 'true')).toBe('initials');
  });

  it('defaults to adaptive', () => {
    expect(getInitialNameMode(undefined, null, false)).toBe('adaptive');
    expect(getInitialNameMode(undefined, null, undefined)).toBe('adaptive');
  });

  it('ignores invalid stored values', () => {
    expect(getInitialNameMode('bogus', 'also-bogus', false)).toBe('adaptive');
    expect(getInitialNameMode('bogus', 'also-bogus', true)).toBe('initials');
  });
});

describe('getInitialScheduleState', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts on today when no date is given', () => {
    vi.useFakeTimers().setSystemTime(new Date(2026, 6, 8, 9, 30));

    const state = getInitialScheduleState(new URLSearchParams());

    expect(format(state.currentDate, 'yyyy-MM-dd')).toBe('2026-07-08');
    expect(state.viewMode).toBe('week');
    expect(state.activeSectionTabId).toBe('main');
  });

  it('keeps today in its own month when the current week straddles a month boundary', () => {
    // 2026-12-02 is a Tuesday; its week starts on 2026-11-30. Snapping the anchor
    // to the week start would make a month view show "November 2026".
    vi.useFakeTimers().setSystemTime(new Date(2026, 11, 2, 8, 0));

    const state = getInitialScheduleState(new URLSearchParams());

    expect(format(state.currentDate, 'yyyy-MM-dd')).toBe('2026-12-02');
    expect(format(state.currentDate, 'MMMM yyyy', { locale: de })).toBe('Dezember 2026');
  });

  it('lets an explicit date and view win', () => {
    const state = getInitialScheduleState(new URLSearchParams('date=2026-07-06&view=month&sectionTab=pool'));

    expect(format(state.currentDate, 'yyyy-MM-dd')).toBe('2026-07-06');
    expect(state.viewMode).toBe('month');
    expect(state.activeSectionTabId).toBe('pool');
  });

  it('falls back to today for an unparsable date', () => {
    vi.useFakeTimers().setSystemTime(new Date(2026, 6, 8, 9, 30));

    const state = getInitialScheduleState(new URLSearchParams('date=not-a-date'));

    expect(format(state.currentDate, 'yyyy-MM-dd')).toBe('2026-07-08');
  });
});

describe('formatWeekRangeLabel', () => {
  it('always shows the year for a normal week', () => {
    expect(formatWeekRangeLabel(new Date(2026, 11, 20), new Date(2026, 11, 26)))
      .toBe('20. Dez. - 26. Dez. 2026');
  });

  it('shows both years when the week spans the turn of the year', () => {
    expect(formatWeekRangeLabel(new Date(2025, 11, 29), new Date(2026, 0, 4)))
      .toBe('29. Dez. 2025 - 4. Jan. 2026');
  });
});
