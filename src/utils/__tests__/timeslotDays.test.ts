import { describe, expect, it } from 'vitest';

import {
  ALL_DAYS_LABEL,
  HOLIDAY_TOKEN,
  isTimeslotApplicableOnDate,
  isoWeekdayFromDate,
  isWeekday,
  normalizeWeekday,
  resolveTimeslotDays,
  selectTimeslotsForDate,
  selectTimeslotsForDates,
  serializeTimeslotDays,
  timeslotDaysLabel,
  timeslotDaysLabelFor,
  weekdayLongLabel,
  weekdayShortLabel,
} from '@/utils/timeslotDays';

// 2026-10-19 is a Monday.
const MONDAY = '2026-10-19';
const WEDNESDAY = '2026-10-21';
const SATURDAY = '2026-10-24';
const SUNDAY = '2026-10-25';

const slot = (
  id: string,
  label: string,
  over: { days?: string | null; weekday?: number | null; order?: number } = {},
) => ({ id, label, order: 0, ...over });

describe('isoWeekdayFromDate', () => {
  it('maps Monday to 0 and Sunday to 6', () => {
    expect(isoWeekdayFromDate(MONDAY)).toBe(0);
    expect(isoWeekdayFromDate(WEDNESDAY)).toBe(2);
    expect(isoWeekdayFromDate(SATURDAY)).toBe(5);
    expect(isoWeekdayFromDate(SUNDAY)).toBe(6);
  });

  it('accepts ISO datetime strings', () => {
    expect(isoWeekdayFromDate(`${SATURDAY}T12:34:56.000Z`)).toBe(5);
  });

  it('returns null for missing or invalid dates', () => {
    expect(isoWeekdayFromDate(null)).toBeNull();
    expect(isoWeekdayFromDate(undefined)).toBeNull();
    expect(isoWeekdayFromDate('')).toBeNull();
    expect(isoWeekdayFromDate('24.10.2026')).toBeNull();
    expect(isoWeekdayFromDate('2026-02-31')).toBeNull();
  });
});

describe('normalizeWeekday', () => {
  it('treats missing values as all days', () => {
    expect(normalizeWeekday(null)).toBeNull();
    expect(normalizeWeekday(undefined)).toBeNull();
    expect(normalizeWeekday('')).toBeNull();
  });

  it('accepts every valid weekday and numeric strings from the API', () => {
    for (let day = 0; day <= 6; day += 1) {
      expect(normalizeWeekday(day)).toBe(day);
      expect(normalizeWeekday(String(day))).toBe(day);
    }
  });

  it('rejects values outside 0-6 instead of widening them to all days', () => {
    expect(normalizeWeekday(7)).toBeUndefined();
    expect(normalizeWeekday(-1)).toBeUndefined();
    expect(normalizeWeekday(2.5)).toBeUndefined();
    expect(normalizeWeekday('Mittwoch')).toBeUndefined();
  });

  it('isWeekday guards the documented range', () => {
    expect(isWeekday(0)).toBe(true);
    expect(isWeekday(6)).toBe(true);
    expect(isWeekday(7)).toBe(false);
    expect(isWeekday('3')).toBe(false);
  });
});

describe('weekday labels', () => {
  it('renders a short and long label', () => {
    expect(weekdayShortLabel(2)).toBe('Mi');
    expect(weekdayLongLabel(2)).toBe('Mittwoch');
    expect(weekdayShortLabel(null)).toBe(ALL_DAYS_LABEL);
    expect(weekdayLongLabel(undefined)).toBe(ALL_DAYS_LABEL);
    expect(weekdayShortLabel(9)).toBe('–');
  });
});

describe('resolveTimeslotDays', () => {
  it('treats a missing or empty days value as every day', () => {
    expect(resolveTimeslotDays({})).toEqual({ weekdays: [0, 1, 2, 3, 4, 5, 6], holiday: true, allDays: true });
    expect(resolveTimeslotDays({ days: '' })).toMatchObject({ allDays: true });
    expect(resolveTimeslotDays(null)).toMatchObject({ allDays: true });
  });

  it('parses weekday tokens and the holiday token', () => {
    expect(resolveTimeslotDays({ days: '0,1,2,3,4' })).toEqual({
      weekdays: [0, 1, 2, 3, 4],
      holiday: false,
      allDays: false,
    });
    expect(resolveTimeslotDays({ days: '5,6,holiday' })).toEqual({
      weekdays: [5, 6],
      holiday: true,
      allDays: false,
    });
  });

  it('accepts mixed spellings and drops duplicate/invalid tokens', () => {
    expect(resolveTimeslotDays({ days: ' 3, 1 ,1,9,x ' })).toEqual({
      weekdays: [1, 3],
      holiday: false,
      allDays: false,
    });
  });

  it('treats all seven weekdays plus holidays as unrestricted', () => {
    expect(resolveTimeslotDays({ days: '0,1,2,3,4,5,6,holiday' })).toMatchObject({ allDays: true });
  });

  it('keeps all seven weekdays without holidays restricted', () => {
    expect(resolveTimeslotDays({ days: '0,1,2,3,4,5,6' })).toEqual({
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      holiday: false,
      allDays: false,
    });
  });

  it('falls back to the legacy weekday column', () => {
    expect(resolveTimeslotDays({ weekday: 2 })).toEqual({ weekdays: [2], holiday: false, allDays: false });
    expect(resolveTimeslotDays({ weekday: null })).toMatchObject({ allDays: true });
  });

  it('lets days win over the legacy weekday', () => {
    expect(resolveTimeslotDays({ days: '5', weekday: 0 })).toEqual({ weekdays: [5], holiday: false, allDays: false });
  });

  it('never applies an invalid legacy weekday', () => {
    expect(resolveTimeslotDays({ weekday: 9 })).toEqual({ weekdays: [], holiday: false, allDays: false });
  });

  it('treats an unparseable days value as unrestricted', () => {
    expect(resolveTimeslotDays({ days: 'quatsch' })).toMatchObject({ allDays: true });
  });
});

describe('serializeTimeslotDays', () => {
  it('stores the canonical null for every day including holidays', () => {
    expect(serializeTimeslotDays([0, 1, 2, 3, 4, 5, 6], true)).toBeNull();
  });

  it('stores an explicit set when holidays are excluded', () => {
    expect(serializeTimeslotDays([0, 1, 2, 3, 4, 5, 6], false)).toBe('0,1,2,3,4,5,6');
    expect(serializeTimeslotDays([5, 6], true)).toBe(`5,6,${HOLIDAY_TOKEN}`);
  });

  it('sorts, de-duplicates and ignores invalid weekdays', () => {
    expect(serializeTimeslotDays([3, 1, 3, 9], false)).toBe('1,3');
  });

  it('round-trips through resolveTimeslotDays', () => {
    const days = '0,1,2,3,4';
    expect(resolveTimeslotDays({ days: serializeTimeslotDays([4, 3, 2, 1, 0], false) }))
      .toEqual(resolveTimeslotDays({ days }));
  });

  it('falls back to unrestricted for an empty selection', () => {
    expect(serializeTimeslotDays([], false)).toBeNull();
  });
});

describe('timeslotDaysLabel', () => {
  it('collapses consecutive weekdays', () => {
    expect(timeslotDaysLabel(resolveTimeslotDays({ days: '0,1,2,3,4' }))).toBe('Mo–Fr');
    expect(timeslotDaysLabel(resolveTimeslotDays({ days: '5,6' }))).toBe('Sa, So');
    expect(timeslotDaysLabel(resolveTimeslotDays({ days: '0,1' }))).toBe('Mo, Di');
  });

  it('appends the holiday label', () => {
    expect(timeslotDaysLabel(resolveTimeslotDays({ days: '5,6,holiday' }))).toBe('Sa, So · Feiertage');
    expect(timeslotDaysLabel(resolveTimeslotDays({ days: 'holiday' }))).toBe('Feiertage');
  });

  it('renders unrestricted rows as "Alle Tage"', () => {
    expect(timeslotDaysLabelFor({})).toBe(ALL_DAYS_LABEL);
    expect(timeslotDaysLabelFor({ days: '0,1,2,3,4,5,6,holiday' })).toBe(ALL_DAYS_LABEL);
  });
});

describe('selectTimeslotsForDate', () => {
  it('returns all unrestricted rows when nothing is day-specific', () => {
    const slots = [slot('frueh', 'Früh'), slot('spaet', 'Spät')];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet']);
  });

  it('falls back to the unrestricted rows on a day without specific rows', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('sa-frueh', 'Früh', { days: '5' }),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['frueh']);
  });

  it('replaces a default row with the same label on its weekday', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('sa-frueh', 'Früh', { days: '5,6' }),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['sa-frueh', 'spaet']);
  });

  it('matches labels case- and whitespace-insensitively', () => {
    const slots = [
      slot('frueh', ' Früh '),
      slot('sa-frueh', 'FRÜH', { days: '5' }),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['sa-frueh']);
  });

  it('keeps an extra weekday-only window next to the defaults', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('mi-nacht', 'Nacht', { days: '2' }),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet', 'mi-nacht']);
  });

  it('returns several applicable windows for the same day so the user can pick', () => {
    const slots = [
      slot('mi-frueh', 'Früh', { days: '2', order: 0 }),
      slot('mi-spaet', 'Spät', { days: '2', order: 1 }),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['mi-frueh', 'mi-spaet']);
  });

  it('applies a window only when its weekday is part of the set', () => {
    const slots = [slot('werktags', 'Früh', { days: '0,1,2,3,4' })];
    expect(selectTimeslotsForDate(slots, WEDNESDAY)).toHaveLength(1);
    expect(selectTimeslotsForDate(slots, SATURDAY)).toHaveLength(0);
    expect(selectTimeslotsForDate(slots, SUNDAY)).toHaveLength(0);
  });

  it('applies holiday windows only on holidays', () => {
    const slots = [slot('feiertag', 'Feiertag', { days: 'holiday' })];

    expect(selectTimeslotsForDate(slots, WEDNESDAY, { isHoliday: false })).toHaveLength(0);
    expect(selectTimeslotsForDate(slots, WEDNESDAY, { isHoliday: true })).toHaveLength(1);
  });

  it('prefers the holiday row over the weekday row with the same label', () => {
    const slots = [
      slot('alle', 'Früh'),
      slot('sa', 'Früh', { days: '5' }),
      slot('feiertag', 'Früh', { days: 'holiday' }),
    ];

    expect(selectTimeslotsForDate(slots, SATURDAY, { isHoliday: false }).map((s) => s.id))
      .toEqual(['sa']);
    expect(selectTimeslotsForDate(slots, SATURDAY, { isHoliday: true }).map((s) => s.id))
      .toEqual(['feiertag']);
  });

  it('still excludes holiday-only rows from normal days when all-day rows exist', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('feiertag', 'Feiertag', { days: 'holiday' }),
    ];

    expect(selectTimeslotsForDate(slots, MONDAY, { isHoliday: false }).map((s) => s.id))
      .toEqual(['frueh', 'spaet']);
    expect(selectTimeslotsForDate(slots, MONDAY, { isHoliday: true }).map((s) => s.id))
      .toEqual(['frueh', 'spaet', 'feiertag']);
  });

  it('ignores rows with an invalid legacy weekday', () => {
    const slots = [
      slot('frueh', 'Früh'),
      { id: 'broken', label: 'Kaputt', weekday: 9, order: 0 },
    ];
    expect(selectTimeslotsForDate(slots, MONDAY).map((s) => s.id)).toEqual(['frueh']);
  });

  it('sorts the result by display order', () => {
    const slots = [
      slot('spaet', 'Spät', { days: '5', order: 2 }),
      slot('frueh', 'Früh', { days: '5', order: 1 }),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet']);
  });

  it('does not filter when the date is unknown', () => {
    const slots = [slot('frueh', 'Früh'), slot('sa-frueh', 'Früh', { days: '5' })];
    expect(selectTimeslotsForDate(slots, null).map((s) => s.id))
      .toEqual(['frueh', 'sa-frueh']);
  });
});

describe('selectTimeslotsForDates', () => {
  const week = [MONDAY, '2026-10-20', WEDNESDAY, '2026-10-22', '2026-10-23', SATURDAY, SUNDAY];

  it('keeps only windows that are valid on every requested day', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('sa-frueh', 'Früh', { days: '5' }),
    ];
    // "Früh" is replaced on Saturday, so only "Spät" is identical all week.
    expect(selectTimeslotsForDates(slots, week).map((s) => s.id))
      .toEqual(['spaet']);
  });

  it('keeps weekday windows when the range contains no weekend', () => {
    const slots = [slot('werktags', 'Früh', { days: '0,1,2,3,4' })];
    expect(selectTimeslotsForDates(slots, week.slice(0, 5)).map((s) => s.id))
      .toEqual(['werktags']);
    expect(selectTimeslotsForDates(slots, week)).toEqual([]);
  });

  it('uses the holiday set when intersecting', () => {
    const slots = [slot('feiertag', 'Früh', { days: 'holiday' })];

    expect(selectTimeslotsForDates(slots, week, { holidayDates: new Set([WEDNESDAY]) }))
      .toEqual([]);
    expect(selectTimeslotsForDates(slots, [WEDNESDAY], { holidayDates: new Set([WEDNESDAY]) }).map((s) => s.id))
      .toEqual(['feiertag']);
  });

  it('ignores days without a date and falls back to the single date', () => {
    const slots = [slot('frueh', 'Früh'), slot('sa-frueh', 'Früh', { days: '5' })];
    expect(selectTimeslotsForDates(slots, [null, SATURDAY]).map((s) => s.id))
      .toEqual(['sa-frueh']);
    expect(selectTimeslotsForDates(slots, []).map((s) => s.id))
      .toEqual(['frueh', 'sa-frueh']);
  });

  it('returns nothing when the days have no window in common', () => {
    const slots = [
      slot('mo-frueh', 'Früh', { days: '0' }),
      slot('sa-frueh', 'Früh', { days: '5' }),
    ];
    expect(selectTimeslotsForDates(slots, week)).toEqual([]);
  });
});

describe('isTimeslotApplicableOnDate', () => {
  it('accepts unrestricted rows on every day', () => {
    expect(isTimeslotApplicableOnDate(slot('frueh', 'Früh'), SUNDAY)).toBe(true);
  });

  it('accepts weekday rows only on their weekdays', () => {
    const weekendSlot = slot('sa-frueh', 'Früh', { days: '5,6' });
    expect(isTimeslotApplicableOnDate(weekendSlot, SATURDAY)).toBe(true);
    expect(isTimeslotApplicableOnDate(weekendSlot, SUNDAY)).toBe(true);
    expect(isTimeslotApplicableOnDate(weekendSlot, WEDNESDAY)).toBe(false);
  });

  it('accepts holiday rows on holidays and rejects them on normal days', () => {
    const holidaySlot = slot('feiertag', 'Früh', { days: 'holiday' });
    expect(isTimeslotApplicableOnDate(holidaySlot, WEDNESDAY, { isHoliday: true })).toBe(true);
    expect(isTimeslotApplicableOnDate(holidaySlot, WEDNESDAY, { isHoliday: false })).toBe(false);
  });

  it('assumes a holiday row may apply when the holiday status is unknown', () => {
    expect(isTimeslotApplicableOnDate(slot('feiertag', 'Früh', { days: 'holiday' }), WEDNESDAY))
      .toBe(true);
  });

  it('rejects invalid values and missing rows', () => {
    expect(isTimeslotApplicableOnDate({ days: 'holiday', weekday: null, label: 'X' }, SATURDAY, { isHoliday: false }))
      .toBe(false);
    expect(isTimeslotApplicableOnDate(null, SATURDAY)).toBe(false);
  });
});
