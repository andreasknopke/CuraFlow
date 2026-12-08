import { describe, expect, it } from 'vitest';

import { hasDifferingStarts, shiftStartMinutes, sortShiftsByStartTime } from '../shiftStartOrder';

interface Entry {
  id: string;
  start_time?: string | null;
  order?: number | null;
}

const startOf = (shift: Entry) => shift.start_time;

describe('shiftStartMinutes', () => {
  it('reads HH:MM and HH:MM:SS', () => {
    expect(shiftStartMinutes('07:00')).toBe(420);
    expect(shiftStartMinutes('07:30:00')).toBe(450);
    expect(shiftStartMinutes('7:05')).toBe(425);
  });

  it('rejects unusable values', () => {
    expect(shiftStartMinutes(null)).toBeNull();
    expect(shiftStartMinutes('')).toBeNull();
    expect(shiftStartMinutes('07')).toBeNull();
    expect(shiftStartMinutes('25:00')).toBeNull();
    expect(shiftStartMinutes('07:75')).toBeNull();
  });
});

describe('sortShiftsByStartTime', () => {
  it('orders Früh before Spät before Nacht', () => {
    const sorted = sortShiftsByStartTime<Entry>(
      [
        { id: 'nacht', start_time: '21:00' },
        { id: 'frueh', start_time: '06:30' },
        { id: 'spaet', start_time: '13:00' },
      ],
      startOf,
    );

    expect(sorted.map((entry) => entry.id)).toEqual(['frueh', 'spaet', 'nacht']);
  });

  it('ignores the stored insertion order once a start time exists', () => {
    const sorted = sortShiftsByStartTime<Entry>(
      [
        { id: 'later', start_time: '14:00', order: 0 },
        { id: 'earlier', start_time: '07:00', order: 9 },
      ],
      startOf,
    );

    expect(sorted.map((entry) => entry.id)).toEqual(['earlier', 'later']);
  });

  it('keeps the planner order between two entries starting together', () => {
    const sorted = sortShiftsByStartTime<Entry>(
      [
        { id: 'second', start_time: '07:00', order: 1 },
        { id: 'first', start_time: '07:00', order: 0 },
      ],
      startOf,
    );

    expect(sorted.map((entry) => entry.id)).toEqual(['first', 'second']);
  });

  it('keeps the planner order when no entry has a time', () => {
    const sorted = sortShiftsByStartTime<Entry>(
      [
        { id: 'b', order: 1 },
        { id: 'a', order: 0 },
      ],
      startOf,
    );

    expect(sorted.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('places entries without a time after the timed ones', () => {
    const sorted = sortShiftsByStartTime<Entry>(
      [
        { id: 'untimed', order: 0 },
        { id: 'timed', start_time: '09:00', order: 5 },
      ],
      startOf,
    );

    expect(sorted.map((entry) => entry.id)).toEqual(['timed', 'untimed']);
  });

  it('does not mutate the input', () => {
    const input: Entry[] = [
      { id: 'b', start_time: '14:00' },
      { id: 'a', start_time: '07:00' },
    ];

    sortShiftsByStartTime(input, startOf);

    expect(input.map((entry) => entry.id)).toEqual(['b', 'a']);
  });
});

describe('hasDifferingStarts', () => {
  it('is true when the entries span more than one start', () => {
    expect(hasDifferingStarts<Entry>(
      [{ id: 'a', start_time: '07:00' }, { id: 'b', start_time: '13:00' }],
      startOf,
    )).toBe(true);
  });

  it('is false when every entry shares the same start', () => {
    expect(hasDifferingStarts<Entry>(
      [{ id: 'a', start_time: '07:00' }, { id: 'b', start_time: '07:00:00' }],
      startOf,
    )).toBe(false);
  });

  it('is false when no entry has a resolvable start', () => {
    expect(hasDifferingStarts<Entry>(
      [{ id: 'a' }, { id: 'b', start_time: null }],
      startOf,
    )).toBe(false);
  });

  it('is true when one entry has a start and another does not', () => {
    expect(hasDifferingStarts<Entry>(
      [{ id: 'a', start_time: '07:00' }, { id: 'b' }],
      startOf,
    )).toBe(true);
  });

  it('is false for a single entry', () => {
    expect(hasDifferingStarts<Entry>([{ id: 'a', start_time: '07:00' }], startOf)).toBe(false);
  });

  it('is true without a resolver, so the badge keeps showing', () => {
    expect(hasDifferingStarts<Entry>(
      [{ id: 'a', start_time: '07:00' }, { id: 'b', start_time: '07:00' }],
      undefined,
    )).toBe(true);
  });
});
