import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { format, isSameDay } from 'date-fns';
import VacationOverview from '@/components/vacation/VacationOverview';
import type { Doctor, ShiftEntry } from '@/types';

/**
 * The Tisoware display rule (mirrors DoctorYearView.getShiftStatus):
 * past/today dates only show absences confirmed by Tisoware ([TISO: marker
 * in the note). Future dates always show. These tests pin that behaviour
 * for the multi-doctor overview grid and its sticky counts column.
 */

const doctor: Doctor & { vacation_days?: number } = {
  id: 'doc-1',
  name: 'Dr. Anna Adler',
  initials: 'AA',
  role: 'Facharzt',
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 1,
  is_active: true,
  created_date: new Date().toISOString(),
  updated_date: new Date().toISOString(),
  vacation_days: 30,
};

function addDaysSafe(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function isWorkday(d: Date): boolean {
  const day = d.getDay();
  return day !== 0 && day !== 6;
}

/** The last `count` workdays strictly before `today`, within the same year. */
function pastWorkdays(today: Date, count: number): Date[] {
  const out: Date[] = [];
  let d = addDaysSafe(today, -1);
  while (out.length < count && d.getFullYear() === today.getFullYear()) {
    if (isWorkday(d)) out.push(d);
    d = addDaysSafe(d, -1);
  }
  return out;
}

/** The first workday strictly after `today`, within the same year. */
function futureWorkday(today: Date): Date | null {
  let d = addDaysSafe(today, 1);
  while (d.getFullYear() === today.getFullYear()) {
    if (isWorkday(d)) return d;
    d = addDaysSafe(d, 1);
  }
  return null;
}

const today = new Date();
const year = today.getFullYear();
const pastDates = pastWorkdays(today, 2); // [0] = nearest past workday, [1] = one more back
const future = futureWorkday(today);
const skip = future === null || pastDates.length < 2;

describe('VacationOverview — Tisoware display rule', () => {
  function renderOverview(shifts: ShiftEntry[]) {
    return render(
      <VacationOverview
        year={year}
        doctors={[doctor]}
        shifts={shifts}
        entitlementByDoctorId={{ 'doc-1': 30 }}
        isSchoolHoliday={() => false}
        isPublicHoliday={() => false}
        onToggle={vi.fn()}
        onRangeSelect={vi.fn()}
        monthsPerRow={12}
      />
    );
  }

  it.skipIf(skip)('shows confirmed past + future Urlaub cells, hides unconfirmed past ones', () => {
    const pastHidden = format(pastDates[0], 'yyyy-MM-dd');
    const pastShown = format(pastDates[1], 'yyyy-MM-dd');
    const futureStr = format(future!, 'yyyy-MM-dd');

    renderOverview([
      // Past, not Tisoware-confirmed → hidden.
      { id: 's-1', date: pastHidden, doctor_id: 'doc-1', position: 'Urlaub', is_free_text: false, order: 1 } as ShiftEntry,
      // Past, Tisoware-confirmed → shown, tooltip shows the Tisoware description.
      { id: 's-2', date: pastShown, doctor_id: 'doc-1', position: 'Urlaub', is_free_text: false, order: 1, note: '[TISO:900] match' } as ShiftEntry,
      // Future, no marker yet → shown, tooltip falls back to the absence type.
      { id: 's-3', date: futureStr, doctor_id: 'doc-1', position: 'Urlaub', is_free_text: false, order: 1 } as ShiftEntry,
    ]);

    // The confirmed past cell shows the Tisoware description as tooltip,
    // the future cell without a description falls back to the type.
    expect(screen.getByTitle('match')).toBeInTheDocument();
    expect(screen.getAllByTitle('Urlaub')).toHaveLength(1);

    // The sticky counts column counts exactly those two countable days.
    expect(screen.getByText('/2')).toBeInTheDocument();
    expect(screen.queryByText('/3')).not.toBeInTheDocument();
  });

  it.skipIf(skip)('shows the Tisoware description on a confirmed absence, falls back to the type otherwise', () => {
    const pastShown = format(pastDates[0], 'yyyy-MM-dd');
    const futureStr = format(future!, 'yyyy-MM-dd');

    renderOverview([
      // Past, confirmed with a subtype description.
      { id: 's-1', date: pastShown, doctor_id: 'doc-1', position: 'Krank', is_free_text: false, order: 1, note: '[TISO:530] Krank ohne AU-Bescheinigung' } as ShiftEntry,
      // Future, no Tisoware description yet → falls back to the type label.
      { id: 's-2', date: futureStr, doctor_id: 'doc-1', position: 'Urlaub', is_free_text: false, order: 1 } as ShiftEntry,
    ]);

    expect(screen.getByTitle('Krank ohne AU-Bescheinigung')).toBeInTheDocument();
    expect(screen.queryByTitle('Krank')).not.toBeInTheDocument();
    expect(screen.getAllByTitle('Urlaub')).toHaveLength(1);
  });

  it.skipIf(skip)('hides a lone unconfirmed past Urlaub and shows /0 in the counts column', () => {
    const pastHidden = format(pastDates[0], 'yyyy-MM-dd');

    renderOverview([
      { id: 's-1', date: pastHidden, doctor_id: 'doc-1', position: 'Urlaub', is_free_text: false, order: 1 } as ShiftEntry,
    ]);

    expect(screen.queryAllByTitle('Urlaub')).toHaveLength(0);
    expect(screen.getByText('/0')).toBeInTheDocument();
  });
});

describe('VacationOverview — school holiday marking', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function renderWithSchoolHoliday(isSchoolHoliday: (d: Date) => boolean) {
    return render(
      <VacationOverview
        year={year}
        doctors={[doctor]}
        shifts={[]}
        entitlementByDoctorId={{ 'doc-1': 30 }}
        isSchoolHoliday={isSchoolHoliday}
        isPublicHoliday={() => false}
        onToggle={vi.fn()}
        onRangeSelect={vi.fn()}
        monthsPerRow={12}
      />
    );
  }

  it('marks the last day of a school holiday range (midnight-only calculator match)', () => {
    // A weekday target so only the Ferien marking is under test.
    const target = new Date(year, 4, 15);
    while (target.getDay() === 0 || target.getDay() === 6) {
      target.setDate(target.getDate() + 1);
    }

    // Pin the clock to a non-midnight time. The central calculator stores a
    // school holiday range's last day at local midnight and matches with
    // `time <= end`, so a day built from `new Date()` (carrying the current
    // time-of-day) would fall outside the range on its last day.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(year, 0, 10, 14, 30, 0));

    const isMidnight = (d: Date) =>
      d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0;

    renderWithSchoolHoliday((d) => isSameDay(d, target) && isMidnight(d));

    const cell = screen.getByTitle('Ferien');
    expect(cell.className).toContain('bg-green-200/50');
  });
});
