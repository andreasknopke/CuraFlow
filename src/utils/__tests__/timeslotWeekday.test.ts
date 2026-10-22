import { describe, expect, it } from 'vitest';

import {
  ALL_DAYS_LABEL,
  isTimeslotApplicableOnDate,
  isoWeekdayFromDate,
  isWeekday,
  normalizeWeekday,
  selectTimeslotsForDate,
  selectTimeslotsForDates,
  weekdayLongLabel,
  weekdayShortLabel,
} from '@/utils/timeslotWeekday';

// 2026-10-19 is a Monday.
const MONDAY = '2026-10-19';
const WEDNESDAY = '2026-10-21';
const SATURDAY = '2026-10-24';
const SUNDAY = '2026-10-25';

const slot = (
  id: string,
  label: string,
  weekday: number | null = null,
  order = 0,
) => ({ id, label, weekday, order });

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

describe('selectTimeslotsForDate', () => {
  it('returns all unrestricted rows when nothing is weekday-specific', () => {
    const slots = [slot('frueh', 'Früh'), slot('spaet', 'Spät')];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet']);
  });

  it('falls back to the unrestricted rows on a day without specific rows', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('sa-frueh', 'Früh', 5),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['frueh']);
  });

  it('replaces a default row with the same label on its weekday', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('sa-frueh', 'Früh', 5),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['sa-frueh', 'spaet']);
  });

  it('matches labels case- and whitespace-insensitively', () => {
    const slots = [
      slot('frueh', ' Früh '),
      slot('sa-frueh', 'FRÜH', 5),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['sa-frueh']);
  });

  it('keeps an extra weekday-only window next to the defaults', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('mi-nacht', 'Nacht', 2),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet', 'mi-nacht']);
  });

  it('returns several applicable windows for the same day so the user can pick', () => {
    const slots = [
      slot('mi-frueh', 'Früh', 2, 0),
      slot('mi-spaet', 'Spät', 2, 1),
    ];
    expect(selectTimeslotsForDate(slots, WEDNESDAY).map((s) => s.id))
      .toEqual(['mi-frueh', 'mi-spaet']);
  });

  it('ignores rows with an invalid weekday', () => {
    const slots = [
      slot('frueh', 'Früh'),
      { id: 'broken', label: 'Kaputt', weekday: 9, order: 0 },
    ];
    expect(selectTimeslotsForDate(slots, MONDAY).map((s) => s.id)).toEqual(['frueh']);
  });

  it('sorts the result by display order', () => {
    const slots = [
      slot('spaet', 'Spät', 5, 2),
      slot('frueh', 'Früh', 5, 1),
    ];
    expect(selectTimeslotsForDate(slots, SATURDAY).map((s) => s.id))
      .toEqual(['frueh', 'spaet']);
  });

  it('does not filter when the date is unknown', () => {
    const slots = [slot('frueh', 'Früh'), slot('sa-frueh', 'Früh', 5)];
    expect(selectTimeslotsForDate(slots, null).map((s) => s.id))
      .toEqual(['frueh', 'sa-frueh']);
  });
});

describe('isTimeslotApplicableOnDate', () => {
  it('accepts unrestricted rows on every day', () => {
    expect(isTimeslotApplicableOnDate(slot('frueh', 'Früh'), SUNDAY)).toBe(true);
  });

  it('accepts weekday rows only on their weekday', () => {
    const saturdaySlot = slot('sa-frueh', 'Früh', 5);
    expect(isTimeslotApplicableOnDate(saturdaySlot, SATURDAY)).toBe(true);
    expect(isTimeslotApplicableOnDate(saturdaySlot, SUNDAY)).toBe(false);
  });

  it('rejects invalid values and missing rows', () => {
    expect(isTimeslotApplicableOnDate({ label: 'X', weekday: 7 }, SATURDAY)).toBe(false);
    expect(isTimeslotApplicableOnDate(null, SATURDAY)).toBe(false);
  });
});

describe('selectTimeslotsForDates', () => {
  const week = [MONDAY, '2026-10-20', WEDNESDAY, '2026-10-22', '2026-10-23', SATURDAY, SUNDAY];

  it('keeps only windows that are valid on every requested day', () => {
    const slots = [
      slot('frueh', 'Früh'),
      slot('spaet', 'Spät'),
      slot('sa-frueh', 'Früh', 5),
    ];
    // "Früh" is replaced on Saturday, so only "Spät" is identical all week.
    expect(selectTimeslotsForDates(slots, week).map((s) => s.id))
      .toEqual(['spaet']);
  });

  it('ignores days without a date and falls back to the single date', () => {
    const slots = [slot('frueh', 'Früh'), slot('sa-frueh', 'Früh', 5)];
    expect(selectTimeslotsForDates(slots, [null, SATURDAY]).map((s) => s.id))
      .toEqual(['sa-frueh']);
    expect(selectTimeslotsForDates(slots, []).map((s) => s.id))
      .toEqual(['frueh', 'sa-frueh']);
  });

  it('returns nothing when the days have no window in common', () => {
    const slots = [
      slot('mo-frueh', 'Früh', 0),
      slot('sa-frueh', 'Früh', 5),
    ];
    expect(selectTimeslotsForDates(slots, week)).toEqual([]);
  });
});
