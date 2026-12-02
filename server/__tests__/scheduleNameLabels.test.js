import { describe, expect, it } from 'vitest';
import {
  getScheduleNameLabel,
  getShiftTimeLabel,
  getShiftStartTime,
  compareShiftsByStartTime,
  getDemoTimeLabel,
  isScheduleNameMode,
  SCHEDULE_NAME_MODES,
  SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY,
  SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY,
  SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY,
  SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY,
  DEFAULT_SCHEDULE_EXPORT_NAME_MODE,
  DEFAULT_SCHEDULE_EXPORT_INCLUDE_TIMESLOTS,
  DEFAULT_SCHEDULE_EXPORT_NAME_LAYOUT,
  DEFAULT_SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES,
  resolveScheduleExportNameMode,
  resolveScheduleExportIncludeTimeslots,
  resolveScheduleExportNameLayout,
  resolveScheduleExportIncludeDemoTimes,
} from '../utils/scheduleNameLabels.js';

describe('isScheduleNameMode', () => {
  it('accepts all known modes', () => {
    for (const mode of SCHEDULE_NAME_MODES) {
      expect(isScheduleNameMode(mode)).toBe(true);
    }
  });

  it('rejects unknown values', () => {
    expect(isScheduleNameMode('surname')).toBe(false);
    expect(isScheduleNameMode(42)).toBe(false);
    expect(isScheduleNameMode(null)).toBe(false);
    expect(isScheduleNameMode(undefined)).toBe(false);
  });
});

describe('getScheduleNameLabel', () => {
  const doc = { name: 'Sandra Müller', initials: 'SM' };

  it('returns the Kürzel in initials mode', () => {
    expect(getScheduleNameLabel(doc, 'initials')).toBe('SM');
  });

  it('falls back to the full name when no Kürzel exists', () => {
    expect(getScheduleNameLabel({ name: 'Sandra Müller' }, 'initials')).toBe('Sandra Müller');
  });

  it('returns the full name in fullName mode', () => {
    expect(getScheduleNameLabel(doc, 'fullName')).toBe('Sandra Müller');
  });

  it('returns the full name in adaptive mode (export cells are wide)', () => {
    expect(getScheduleNameLabel(doc, 'adaptive')).toBe('Sandra Müller');
  });

  it('returns only the last name in lastName mode', () => {
    expect(getScheduleNameLabel(doc, 'lastName')).toBe('Müller');
  });

  it('returns "S. Müller" in lastNameWithInitial mode', () => {
    expect(getScheduleNameLabel(doc, 'lastNameWithInitial')).toBe('S. Müller');
  });

  it('keeps umlauts in the first-name initial', () => {
    expect(getScheduleNameLabel({ name: 'Änne Bäcker', initials: 'ÄB' }, 'lastNameWithInitial')).toBe('Ä. Bäcker');
  });

  it('uses the last word as the last name for multi-part names', () => {
    expect(getScheduleNameLabel({ name: 'Anna-Lena von Muster', initials: 'AM' }, 'lastName')).toBe('Muster');
    expect(getScheduleNameLabel({ name: 'Hans Peter Schmidt', initials: 'HS' }, 'lastNameWithInitial')).toBe('H. Schmidt');
  });

  it('treats single-word names as last names only', () => {
    const cher = { name: 'Cher', initials: 'CH' };
    expect(getScheduleNameLabel(cher, 'lastName')).toBe('Cher');
    expect(getScheduleNameLabel(cher, 'lastNameWithInitial')).toBe('Cher');
  });

  it('returns "?" when no name data exists', () => {
    expect(getScheduleNameLabel(null, 'fullName')).toBe('?');
    expect(getScheduleNameLabel({}, 'lastName')).toBe('?');
    expect(getScheduleNameLabel({ name: '   ' }, 'fullName')).toBe('?');
  });

  it('falls back to the Kürzel when the name is missing in full modes', () => {
    expect(getScheduleNameLabel({ initials: 'SM' }, 'fullName')).toBe('SM');
  });
});

describe('getShiftTimeLabel', () => {
  const timeslotById = new Map([
    ['ts-1', { id: 'ts-1', workplace_id: 'wp-1', start_time: '08:00:00', end_time: '16:00:00' }],
    ['ts-2', { id: 'ts-2', workplace_id: 'wp-2', start_time: '08:30:00', end_time: '13:00:00' }],
  ]);

  it('formats explicit start/end times on the shift', () => {
    const shift = { start_time: '08:00:00', end_time: '16:00:00' };
    expect(getShiftTimeLabel(shift, timeslotById, null)).toBe('08:00-16:00');
  });

  it('formats times from the assigned timeslot', () => {
    const shift = { timeslot_id: 'ts-2' };
    expect(getShiftTimeLabel(shift, timeslotById, null)).toBe('08:30-13:00');
  });

  it('uses the workplace default timeslot when timeslots are enabled', () => {
    const shift = { position: 'Gyn 1' };
    const workplace = { id: 'wp-2', timeslots_enabled: true };
    expect(getShiftTimeLabel(shift, timeslotById, workplace)).toBe('08:30-13:00');
  });

  it('returns null when the workplace does not enable timeslots', () => {
    const shift = { position: 'Gyn 1' };
    const workplace = { id: 'wp-2', timeslots_enabled: false };
    expect(getShiftTimeLabel(shift, timeslotById, workplace)).toBeNull();
  });

  it('returns null without any time information', () => {
    expect(getShiftTimeLabel({}, timeslotById, null)).toBeNull();
    expect(getShiftTimeLabel(null, timeslotById, null)).toBeNull();
  });

  it('returns null for a missing timeslot id', () => {
    const shift = { timeslot_id: 'does-not-exist' };
    expect(getShiftTimeLabel(shift, timeslotById, null)).toBeNull();
  });
});

describe('getShiftStartTime', () => {
  const timeslotById = new Map([
    ['ts-1', { id: 'ts-1', workplace_id: 'wp-1', start_time: '08:00:00', end_time: '16:00:00' }],
    ['ts-2', { id: 'ts-2', workplace_id: 'wp-2', start_time: '08:30:00', end_time: '13:00:00' }],
  ]);

  it('prefers the explicit start of the entry', () => {
    expect(getShiftStartTime({ start_time: '06:15:00', timeslot_id: 'ts-1' }, timeslotById, null))
      .toBe('06:15:00');
  });

  it('falls back to the timeslot start', () => {
    expect(getShiftStartTime({ timeslot_id: 'ts-2' }, timeslotById, null)).toBe('08:30:00');
  });

  it('uses the workplace default timeslot when timeslots are enabled', () => {
    expect(getShiftStartTime({}, timeslotById, { id: 'wp-1', timeslots_enabled: true }))
      .toBe('08:00:00');
  });

  it('returns null without any time information', () => {
    expect(getShiftStartTime({}, timeslotById, null)).toBeNull();
    expect(getShiftStartTime({ timeslot_id: 'nope' }, timeslotById, null)).toBeNull();
  });
});

describe('compareShiftsByStartTime', () => {
  const startOf = (shift) => shift.start_time;

  it('orders Früh → Spät → Nacht', () => {
    const shifts = [
      { id: 'nacht', start_time: '21:00:00', order: 0 },
      { id: 'frueh', start_time: '06:30:00', order: 1 },
      { id: 'spaet', start_time: '13:00:00', order: 2 },
    ];

    expect(shifts.sort(compareShiftsByStartTime(startOf)).map((s) => s.id))
      .toEqual(['frueh', 'spaet', 'nacht']);
  });

  it('keeps the stored order for equal or missing start times', () => {
    const shifts = [
      { id: 'b', start_time: '07:00:00', order: 1 },
      { id: 'a', start_time: '07:00:00', order: 0 },
      { id: 'untimed', order: -1 },
    ];

    expect(shifts.sort(compareShiftsByStartTime(startOf)).map((s) => s.id))
      .toEqual(['a', 'b', 'untimed']);
  });
});

describe('tenant-wide Excel export settings helpers', () => {
  it('exposes the expected SystemSetting keys and defaults', () => {
    expect(SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY).toBe('excel_export_name_mode');
    expect(SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY).toBe('excel_export_include_timeslots');
    expect(SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY).toBe('excel_export_name_layout');
    expect(SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY).toBe('excel_export_include_demo_times');
    expect(SCHEDULE_NAME_MODES).toContain(DEFAULT_SCHEDULE_EXPORT_NAME_MODE);
    expect(DEFAULT_SCHEDULE_EXPORT_NAME_MODE).toBe('initials');
    expect(DEFAULT_SCHEDULE_EXPORT_INCLUDE_TIMESLOTS).toBe(true);
    expect(DEFAULT_SCHEDULE_EXPORT_NAME_LAYOUT).toBe('stacked');
    expect(DEFAULT_SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES).toBe(true);
  });

  it('resolves valid stored name modes and rejects invalid ones', () => {
    expect(resolveScheduleExportNameMode('fullName')).toBe('fullName');
    expect(resolveScheduleExportNameMode('lastNameWithInitial')).toBe('lastNameWithInitial');
    expect(resolveScheduleExportNameMode(undefined)).toBeNull();
    expect(resolveScheduleExportNameMode(null)).toBeNull();
    expect(resolveScheduleExportNameMode('')).toBeNull();
    expect(resolveScheduleExportNameMode('surname')).toBeNull();
    expect(resolveScheduleExportNameMode(42)).toBeNull();
  });

  it('parses include-timeslots flags accepting strings and booleans', () => {
    expect(resolveScheduleExportIncludeTimeslots('true')).toBe(true);
    expect(resolveScheduleExportIncludeTimeslots('false')).toBe(false);
    expect(resolveScheduleExportIncludeTimeslots(true)).toBe(true);
    expect(resolveScheduleExportIncludeTimeslots(false)).toBe(false);
    expect(resolveScheduleExportIncludeTimeslots(undefined)).toBeNull();
    expect(resolveScheduleExportIncludeTimeslots(null)).toBeNull();
    expect(resolveScheduleExportIncludeTimeslots('')).toBeNull();
    expect(resolveScheduleExportIncludeTimeslots('yes')).toBeNull();
    expect(resolveScheduleExportIncludeTimeslots(1)).toBeNull();
  });

  it('resolves valid name layouts and rejects invalid ones', () => {
    expect(resolveScheduleExportNameLayout('stacked')).toBe('stacked');
    expect(resolveScheduleExportNameLayout('inline')).toBe('inline');
    expect(resolveScheduleExportNameLayout(undefined)).toBeNull();
    expect(resolveScheduleExportNameLayout(null)).toBeNull();
    expect(resolveScheduleExportNameLayout('')).toBeNull();
    expect(resolveScheduleExportNameLayout('diagonal')).toBeNull();
    expect(resolveScheduleExportNameLayout(7)).toBeNull();
  });

  it('parses include-demo-times flags accepting strings and booleans', () => {
    expect(resolveScheduleExportIncludeDemoTimes('true')).toBe(true);
    expect(resolveScheduleExportIncludeDemoTimes('false')).toBe(false);
    expect(resolveScheduleExportIncludeDemoTimes(true)).toBe(true);
    expect(resolveScheduleExportIncludeDemoTimes(false)).toBe(false);
    expect(resolveScheduleExportIncludeDemoTimes(undefined)).toBeNull();
    expect(resolveScheduleExportIncludeDemoTimes(null)).toBeNull();
    expect(resolveScheduleExportIncludeDemoTimes('')).toBeNull();
    expect(resolveScheduleExportIncludeDemoTimes('yes')).toBeNull();
    expect(resolveScheduleExportIncludeDemoTimes(1)).toBeNull();
  });
});

describe('getDemoTimeLabel', () => {
  it('formats the free-text workplace time like the week plan row header', () => {
    expect(getDemoTimeLabel({ time: '14:30' })).toBe('14:30 Uhr');
  });

  it('trims surrounding whitespace', () => {
    expect(getDemoTimeLabel({ time: ' 13:00 ' })).toBe('13:00 Uhr');
  });

  it('returns null when the workplace has no time', () => {
    expect(getDemoTimeLabel({ time: '' })).toBeNull();
    expect(getDemoTimeLabel({ time: '   ' })).toBeNull();
    expect(getDemoTimeLabel({ time: null })).toBeNull();
    expect(getDemoTimeLabel({})).toBeNull();
    expect(getDemoTimeLabel(null)).toBeNull();
    expect(getDemoTimeLabel(undefined)).toBeNull();
  });
});
