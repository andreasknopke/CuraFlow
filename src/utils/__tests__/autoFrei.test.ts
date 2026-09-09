import { describe, it, expect } from 'vitest';
import { getAutoFreiDate, isAutoFreiSource, findAutoFreiToCleanup, planAutoFreiPlacement } from '../autoFrei';

// Monday 2024-03-11  → next day is Tuesday 2024-03-12 (working day)
// Friday  2024-03-15 → next day is Saturday (weekend) → null
// Thursday 2024-03-14 → next day is Friday 2024-03-15 (working day)

describe('getAutoFreiDate', () => {
  it('returns the next calendar day when it is a regular working day', () => {
    expect(getAutoFreiDate('2024-03-11', () => false)).toBe('2024-03-12'); // Mon → Tue
    expect(getAutoFreiDate('2024-03-14', () => false)).toBe('2024-03-15'); // Thu → Fri
  });

  it('returns null when the next day is a Saturday', () => {
    expect(getAutoFreiDate('2024-03-15', () => false)).toBe(null); // Fri → Sat
  });

  it('returns null when the next day is a Sunday', () => {
    expect(getAutoFreiDate('2024-03-16', () => false)).toBe(null); // Sat → Sun
  });

  it('returns null when the next day is a public holiday', () => {
    // Use local date parts (getFullYear/Month/Date) to avoid UTC offset issues with toISOString
    const isHoliday = (date: Date) =>
      date.getFullYear() === 2024 && date.getMonth() === 2 && date.getDate() === 12;
    expect(getAutoFreiDate('2024-03-11', isHoliday)).toBe(null);
  });

  it('handles undefined isPublicHoliday gracefully (no holiday check)', () => {
    expect(getAutoFreiDate('2024-03-11', undefined)).toBe('2024-03-12');
  });

  it('returns null for next day being Sunday even without holidays', () => {
    expect(getAutoFreiDate('2024-03-09', () => false)).toBe(null); // Sat → Sun
  });
});

describe('isAutoFreiSource', () => {
  it.each([
    ['auto_off true', { auto_off: true }, true],
    ['auto_off false', { auto_off: false }, false],
    ['auto_off missing', {}, false],
    ['auto_off null', { auto_off: null }, false],
  ])('%s → %s', (_label, shift, expected) => {
    expect(isAutoFreiSource(shift)).toBe(expected);
  });

  it('ignores the workplace category (the removed deploy-window fallback)', () => {
    expect(isAutoFreiSource({ auto_off: false })).toBe(false);
    expect(isAutoFreiSource({ auto_off: true })).toBe(true);
  });
});

const WORKPLACES = [
  { name: 'Bereitschaftsdienst', auto_off: true },
  { name: 'CT Rotation', auto_off: false },
];

const shift = (over: Record<string, unknown> = {}) => ({
  date: '2024-03-12',
  doctor_id: 'doc-1',
  position: 'Frei',
  note: 'Autom. Freizeitausgleich',
  ...over,
});

describe('findAutoFreiToCleanup', () => {
  it('finds the generated Frei on the next day', () => {
    const found = findAutoFreiToCleanup([shift()], 'doc-1', '2024-03-11', 'Bereitschaftsdienst', WORKPLACES);
    expect(found?.date).toBe('2024-03-12');
  });

  it('returns null for a workplace without auto_off', () => {
    expect(findAutoFreiToCleanup([shift()], 'doc-1', '2024-03-11', 'CT Rotation', WORKPLACES)).toBe(null);
  });

  it('never matches a manually booked Frei (note mismatch)', () => {
    const manual = shift({ note: 'Wunsch' });
    expect(findAutoFreiToCleanup([manual], 'doc-1', '2024-03-11', 'Bereitschaftsdienst', WORKPLACES)).toBe(null);
  });

  it('does not match another doctor or another position', () => {
    expect(findAutoFreiToCleanup([shift()], 'doc-2', '2024-03-11', 'Bereitschaftsdienst', WORKPLACES)).toBe(null);
    expect(findAutoFreiToCleanup([shift({ position: 'Urlaub' })], 'doc-1', '2024-03-11', 'Bereitschaftsdienst', WORKPLACES)).toBe(null);
  });
});

describe('planAutoFreiPlacement', () => {
  const base = { doctorId: 'doc-1', dateStr: '2024-03-11', shifts: [], workplaces: WORKPLACES, isPublicHoliday: () => false };

  it('creates on the next working day for an auto-off position', () => {
    expect(planAutoFreiPlacement({ ...base, position: 'Bereitschaftsdienst' }))
      .toEqual({ kind: 'create', date: '2024-03-12' });
  });

  it('cleans up the generated Frei when it already exists', () => {
    expect(planAutoFreiPlacement({ ...base, position: 'Bereitschaftsdienst', shifts: [shift()] }))
      .toEqual({ kind: 'cleanup', shift: shift() });
  });

  it('does nothing for a position without auto_off', () => {
    expect(planAutoFreiPlacement({ ...base, position: 'CT Rotation' })).toEqual({ kind: 'none' });
  });

  it('does nothing when the next day is a weekend or holiday', () => {
    expect(planAutoFreiPlacement({ ...base, dateStr: '2024-03-15', position: 'Bereitschaftsdienst' }))
      .toEqual({ kind: 'none' });
  });
});
