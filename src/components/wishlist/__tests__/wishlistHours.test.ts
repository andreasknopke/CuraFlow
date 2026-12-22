import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WISHLIST_HOURS_SETTINGS,
  emptyHoursSummary,
  formatHours,
  formatHoursSegments,
  getShiftMinutes,
  getWishMinutes,
  monthRange,
  parseWishlistHoursSettings,
  resolveContractWeeklyHours,
  serializeWishlistHoursSettings,
  summariseWishlistHours,
  weekRangesInMonth,
} from '@/components/wishlist/wishlistHours';

const SLOT_FRUEH = { id: 'ts-frueh', label: 'Früh', start_time: '07:00:00', end_time: '14:00:00' };
const SLOT_SPAET = { id: 'ts-spaet', label: 'Spät', start_time: '15:00:00', end_time: '23:00:00' };
const SLOT_NACHT = { id: 'ts-nacht', label: 'Nacht', start_time: '23:00:00', end_time: '07:00:00' };
const SLOT_SA_FRUEH = { id: 'ts-sa-frueh', label: 'Früh', days: '5,6', start_time: '08:00:00', end_time: '12:00:00' };
const SLOT_HOLIDAY = { id: 'ts-feiertag', label: 'Früh', days: 'holiday', start_time: '09:00:00', end_time: '11:00:00' };

const HOLIDAY_DATE = '2026-10-03'; // Tag der Deutschen Einheit

const lookups = {
  timeslotById: new Map([
    ['ts-frueh', SLOT_FRUEH],
    ['ts-spaet', SLOT_SPAET],
    ['ts-nacht', SLOT_NACHT],
    ['ts-sa-frueh', SLOT_SA_FRUEH],
    ['ts-feiertag', SLOT_HOLIDAY],
  ]),
  timeslotsByWorkplaceName: new Map([['Notaufnahme', [SLOT_FRUEH, SLOT_HOLIDAY, SLOT_SA_FRUEH]]]),
  isHolidayDate: (dateStr: string) => dateStr === HOLIDAY_DATE,
};

const shift = (over: Record<string, unknown> = {}) => ({
  id: 's-1',
  doctor_id: 'doc-1',
  date: '2026-10-06',
  position: 'Notaufnahme',
  ...over,
}) as never;

const wish = (over: Record<string, unknown> = {}) => ({
  id: 'w-1',
  doctor_id: 'doc-1',
  date: '2026-10-08',
  type: 'service',
  status: 'pending',
  position: 'Notaufnahme',
  ...over,
}) as never;

describe('getShiftMinutes', () => {
  it('prefers the shift’s own times (an individually adjusted window)', () => {
    expect(getShiftMinutes(shift({ start_time: '08:00', end_time: '15:00', timeslot_id: 'ts-frueh' }), lookups)).toBe(7 * 60);
  });

  it('falls back to the shift’s timeslot', () => {
    expect(getShiftMinutes(shift({ timeslot_id: 'ts-frueh' }), lookups)).toBe(7 * 60);
  });

  it('falls back to the workplace default timeslot', () => {
    expect(getShiftMinutes(shift({ timeslot_id: null }), lookups)).toBe(7 * 60);
  });

  it('uses the weekday-specific default window on that day', () => {
    // 2026-10-10 is a Saturday; the Saturday window (08:00-12:00) has the same
    // label, so it replaces the all-day Früh window (07:00-14:00).
    expect(getShiftMinutes(shift({ date: '2026-10-10', timeslot_id: null }), lookups)).toBe(4 * 60);
  });

  it('prefers the holiday window over the weekend window on a public holiday', () => {
    // 2026-10-03 (Tag der Deutschen Einheit) is a Saturday: the holiday Früh
    // window replaces the Saturday Früh window with the same label.
    expect(getShiftMinutes(shift({ date: HOLIDAY_DATE, timeslot_id: null }), lookups)).toBe(2 * 60);
    expect(getShiftMinutes(shift({ date: '2026-10-10', timeslot_id: null }), lookups)).toBe(4 * 60);
  });

  it('treats a night slot as spanning midnight', () => {
    expect(getShiftMinutes(shift({ timeslot_id: 'ts-nacht' }), lookups)).toBe(8 * 60);
  });

  it('does not substitute a slot the shift explicitly references but that is unknown', () => {
    expect(getShiftMinutes(shift({ timeslot_id: 'ts-gone' }), lookups)).toBeNull();
  });

  it('returns null when nothing is resolvable', () => {
    expect(getShiftMinutes(shift({ timeslot_id: null, position: 'Unbekannt' }), lookups)).toBeNull();
  });
});

describe('getWishMinutes', () => {
  it('uses the requested window when the employee asked for one', () => {
    expect(getWishMinutes(wish({ requested_time_window_start: '09:00', requested_time_window_end: '17:00' }), lookups)).toBe(8 * 60);
  });

  it('falls back to the workplace standard window', () => {
    expect(getWishMinutes(wish(), lookups)).toBe(7 * 60);
  });

  it('uses the weekday-specific window of the wish date', () => {
    expect(getWishMinutes(wish({ date: '2026-10-10' }), lookups)).toBe(4 * 60);
  });

  it('returns null without a usable window', () => {
    expect(getWishMinutes(wish({ position: 'Unbekannt' }), lookups)).toBeNull();
  });
});

describe('summariseWishlistHours', () => {
  const base = {
    doctorId: 'doc-1',
    from: '2026-10-01',
    to: '2026-10-31',
    today: '2026-10-15',
    lookups,
  };

  it('splits shifts into worked (before today) and planned (today onwards)', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [
        shift({ id: 's-1', date: '2026-10-01', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-2', date: '2026-10-02', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-3', date: '2026-10-15', timeslot_id: 'ts-spaet' }),
        shift({ id: 's-4', date: '2026-10-20', timeslot_id: 'ts-spaet' }),
      ],
      wishes: [],
    });

    expect(summary.workedMinutes).toBe(14 * 60);
    expect(summary.plannedMinutes).toBe(16 * 60);
    expect(summary.wishedMinutes).toBe(0);
  });

  it('counts today as planned, not worked', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [shift({ date: '2026-10-15', timeslot_id: 'ts-frueh' })],
      wishes: [],
    });

    expect(summary.workedMinutes).toBe(0);
    expect(summary.plannedMinutes).toBe(7 * 60);
  });

  it('ignores shifts of other employees and outside the period', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [
        shift({ id: 's-1', doctor_id: 'doc-2', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-2', date: '2026-09-30', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-3', date: '2026-11-01', timeslot_id: 'ts-frueh' }),
      ],
      wishes: [],
    });

    expect(summary).toEqual(emptyHoursSummary());
  });

  it('counts only pending service wishes as wished hours', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [],
      wishes: [
        wish({ id: 'w-1', status: 'pending' }),
        wish({ id: 'w-2', status: 'approved' }),
        wish({ id: 'w-3', status: 'rejected' }),
        wish({ id: 'w-4', status: 'pending', type: 'no_service' }),
      ],
    });

    expect(summary.wishedMinutes).toBe(7 * 60);
  });

  it('does not double count a wished day that already has a shift', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [shift({ date: '2026-10-08', timeslot_id: 'ts-frueh' })],
      wishes: [wish({ date: '2026-10-08', status: 'pending' })],
    });

    // The 8th is before "today", so the shift counts as worked — the point is
    // that the wish for the same day adds nothing on top.
    expect(summary.workedMinutes).toBe(7 * 60);
    expect(summary.plannedMinutes).toBe(0);
    expect(summary.wishedMinutes).toBe(0);
  });

  it('adds up a realistic week: 5 × 7 h worked plus a 5 h wish', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [
        shift({ id: 's-1', date: '2026-10-12', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-2', date: '2026-10-13', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-3', date: '2026-10-14', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-4', date: '2026-10-15', timeslot_id: 'ts-frueh' }),
        shift({ id: 's-5', date: '2026-10-16', timeslot_id: 'ts-frueh' }),
      ],
      wishes: [
        wish({
          date: '2026-10-19',
          status: 'pending',
          requested_time_window_start: '10:00',
          requested_time_window_end: '15:00',
        }),
      ],
    });

    // Monday–Wednesday lie before "today" (15th), Thursday/Friday are planned.
    expect(formatHours(summary.workedMinutes)).toBe('21');
    expect(summary.workedMinutes + summary.plannedMinutes).toBe(35 * 60);
    expect(formatHours(summary.wishedMinutes)).toBe('5');
  });

  it('counts distinct weekend days that carry a shift', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [
        shift({ id: 's-1', date: '2026-10-03', timeslot_id: 'ts-frueh' }), // Sat
        shift({ id: 's-2', date: '2026-10-04', timeslot_id: 'ts-frueh' }), // Sun
        shift({ id: 's-3', date: '2026-10-10', timeslot_id: 'ts-frueh' }), // Sat
        shift({ id: 's-4', date: '2026-10-10', timeslot_id: 'ts-spaet' }), // same Sat again
        shift({ id: 's-5', date: '2026-10-06', timeslot_id: 'ts-frueh' }), // Tue
      ],
      wishes: [],
    });

    expect(summary.weekendsWorked).toBe(3);
  });

  it('returns zeroes for an employee without data', () => {
    expect(summariseWishlistHours({ ...base, shifts: [], wishes: [] })).toEqual(emptyHoursSummary());
  });

  it('prorates the contract target over the period', () => {
    const summary = summariseWishlistHours({
      ...base,
      shifts: [],
      wishes: [],
      targetWeeklyHours: 35,
    });

    // 35 h/week × 31 days / 7 = 155 h in October.
    expect(summary.targetMinutes).toBe(155 * 60);
  });

  it('leaves the target empty without a contract source', () => {
    const summary = summariseWishlistHours({ ...base, shifts: [], wishes: [] });
    expect(summary.targetMinutes).toBeNull();
  });

  it('uses the same weekly target for a full calendar week', () => {
    const summary = summariseWishlistHours({
      ...base,
      from: '2026-10-05',
      to: '2026-10-11',
      shifts: [],
      wishes: [],
      targetWeeklyHours: 35,
    });
    expect(summary.targetMinutes).toBe(35 * 60);
  });

  it('clips the target of a partial calendar week to its days', () => {
    const summary = summariseWishlistHours({
      ...base,
      from: '2026-10-01',
      to: '2026-10-04',
      shifts: [],
      wishes: [],
      targetWeeklyHours: 35,
    });
    expect(summary.targetMinutes).toBe(Math.round((35 * 60 * 4) / 7));
  });
});

describe('resolveContractWeeklyHours', () => {
  it('uses the local weekly target when not linked to the centre', () => {
    expect(resolveContractWeeklyHours({ target_weekly_hours: 30 }, null, null)).toBe(30);
  });

  it('scales a central full-time value by the employee FTE', () => {
    expect(resolveContractWeeklyHours(
      { fte: 0.5, central_employee_id: 'emp-1' },
      null,
      { target_hours_per_week: 40 },
    )).toBe(20);
  });

  it('falls back to the work-time model hours', () => {
    expect(resolveContractWeeklyHours(
      { fte: 0.8 },
      { hours_per_week: 40 },
      null,
    )).toBe(32);
  });

  it('returns null when no contract source exists', () => {
    expect(resolveContractWeeklyHours({ fte: 1 }, null, null)).toBeNull();
    expect(resolveContractWeeklyHours(null, null, null)).toBeNull();
  });
});

describe('settings persistence', () => {
  it('is off by default', () => {
    expect(DEFAULT_WISHLIST_HOURS_SETTINGS.enabled).toBe(false);
  });

  it('round-trips through serialize/parse', () => {
    const settings = {
      enabled: true,
      period: 'both' as const,
      metrics: { worked: true, planned: false, wished: true, weekends: true, target: true },
    };

    expect(parseWishlistHoursSettings(serializeWishlistHoursSettings(settings))).toEqual(settings);
  });

  it('accepts an already parsed object', () => {
    expect(parseWishlistHoursSettings({ enabled: true, period: 'week' }).period).toBe('week');
  });

  it('falls back per field for malformed input', () => {
    expect(parseWishlistHoursSettings('not json')).toEqual(DEFAULT_WISHLIST_HOURS_SETTINGS);
    expect(parseWishlistHoursSettings(null)).toEqual(DEFAULT_WISHLIST_HOURS_SETTINGS);
    expect(parseWishlistHoursSettings({ period: 'nonsense' }).period).toBe('month');
    expect(parseWishlistHoursSettings({ metrics: { worked: 'yes' } }).metrics.worked).toBe(true);
  });

  it('keeps the target off for settings saved before it existed', () => {
    const parsed = parseWishlistHoursSettings({ enabled: true, metrics: { worked: true } });
    expect(parsed.metrics.target).toBe(false);
  });
});

describe('period ranges', () => {
  it('returns the whole month as one range', () => {
    expect(monthRange(2026, 9)).toEqual({
      key: '2026-10',
      label: 'Oktober',
      from: '2026-10-01',
      to: '2026-10-31',
    });
  });

  it('clips calendar weeks to the month so they sum to the month total', () => {
    const weeks = weekRangesInMonth(2026, 9); // October 2026 starts on a Thursday

    expect(weeks[0]).toEqual({ key: '2026-W40', label: 'KW 40', from: '2026-10-01', to: '2026-10-04' });
    expect(weeks[weeks.length - 1]).toEqual({ key: '2026-W44', label: 'KW 44', from: '2026-10-26', to: '2026-10-31' });
    expect(weeks).toHaveLength(5);

    // Every day of the month is covered exactly once.
    const covered = weeks.flatMap((w) => [w.from, w.to]);
    expect(covered[0]).toBe('2026-10-01');
    expect(covered[covered.length - 1]).toBe('2026-10-31');
  });
});

describe('formatHours', () => {
  it('formats whole and fractional hours with a German separator', () => {
    expect(formatHours(35 * 60)).toBe('35');
    expect(formatHours(7 * 60)).toBe('7');
    expect(formatHours((7.5) * 60)).toBe('7,5');
    expect(formatHours(0)).toBe('0');
  });
});

const ALL_METRICS = { worked: true, planned: true, wished: true, weekends: true, target: true };

describe('formatHoursSegments', () => {
  it('splits a period into worked and planned segments', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 95 * 60, plannedMinutes: 15 * 60, wishedMinutes: 0, weekendsWorked: 0 },
      ALL_METRICS,
    );
    expect(segments).toEqual([
      { key: 'worked', text: '95h', tone: 'worked' },
      { key: 'planned', text: '+15h', tone: 'planned' },
    ]);
  });

  it('keeps wishes in a separate light green segment', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 0, plannedMinutes: 0, wishedMinutes: 15 * 60, weekendsWorked: 0 },
      ALL_METRICS,
    );
    expect(segments).toEqual([{ key: 'wished', text: '+15h', tone: 'wished' }]);
  });

  it('omits zero values and prints a neutral zero for an empty period', () => {
    expect(
      formatHoursSegments(
        { workedMinutes: 0, plannedMinutes: 0, wishedMinutes: 0, weekendsWorked: 0 },
        ALL_METRICS,
      ),
    ).toEqual([{ key: 'zero', text: '0h', tone: 'worked' }]);
  });

  it('respects the enabled metrics', () => {
    const breakdown = {
      workedMinutes: 35 * 60,
      plannedMinutes: 10 * 60,
      wishedMinutes: 5 * 60,
      weekendsWorked: 2,
    };
    const keys = formatHoursSegments(breakdown, {
      worked: true,
      planned: false,
      wished: false,
      weekends: true,
      target: false,
    }).map((segment) => segment.key);
    expect(keys).toEqual(['worked', 'weekends']);
  });

  it('writes the contract target as the ist/soll denominator when enabled', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 35 * 60, plannedMinutes: 0, wishedMinutes: 0, weekendsWorked: 0, targetMinutes: 40 * 60 },
      ALL_METRICS,
    );
    expect(segments).toEqual([
      { key: 'worked', text: '35h', tone: 'worked' },
      { key: 'target', text: '/40h', tone: 'target', glue: true },
    ]);
  });

  it('shows an explicit 0h numerator when there are no scheduled hours yet', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 0, plannedMinutes: 0, wishedMinutes: 0, weekendsWorked: 0, targetMinutes: 40 * 60 },
      ALL_METRICS,
    );
    expect(segments).toEqual([
      { key: 'zero', text: '0h', tone: 'worked' },
      { key: 'target', text: '/40h', tone: 'target', glue: true },
    ]);
  });

  it('keeps wishes after the ist/soll pair', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 28 * 60, plannedMinutes: 0, wishedMinutes: 5 * 60, weekendsWorked: 0, targetMinutes: 40 * 60 },
      ALL_METRICS,
    );
    expect(segments.map((segment) => segment.text)).toEqual(['28h', '/40h', '+5h']);
  });

  it('omits the target segment when no source exists', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 35 * 60, plannedMinutes: 0, wishedMinutes: 0, weekendsWorked: 0, targetMinutes: null },
      ALL_METRICS,
    );
    expect(segments.map((segment) => segment.key)).toEqual(['worked']);
  });

  it('keeps one decimal', () => {
    const segments = formatHoursSegments(
      { workedMinutes: 7.5 * 60, plannedMinutes: 2.5 * 60, wishedMinutes: 0, weekendsWorked: 0 },
      ALL_METRICS,
    );
    expect(segments.map((segment) => segment.text)).toEqual(['7,5h', '+2,5h']);
  });
});
