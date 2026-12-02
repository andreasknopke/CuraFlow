import { describe, expect, it } from 'vitest';

import { buildShiftHoverTitle } from '../shiftHoverTitle';

describe('buildShiftHoverTitle', () => {
  it('puts the Kürzel, the Zeitfenster and the time on one line', () => {
    expect(buildShiftHoverTitle({
      position: 'Röntgen Früh',
      abbreviation: 'RFr',
      timeslotLabel: 'Früh',
      timeRange: '7-14',
    })).toBe('RFr · Früh · 7-14');
  });

  it('adds the full service name where the chip is the service', () => {
    expect(buildShiftHoverTitle({
      position: 'Röntgen Früh',
      abbreviation: 'RFr',
      timeslotLabel: 'Früh',
      timeRange: '7-14',
    }, { includeFullName: true })).toBe('Röntgen Früh (RFr) · Früh · 7-14');
  });

  it('never repeats a name that already is the abbreviation', () => {
    expect(buildShiftHoverTitle(
      { position: 'CT', abbreviation: 'CT' },
      { includeFullName: true },
    )).toBe('CT');
  });

  it('falls back to the full name when no abbreviation is known', () => {
    expect(buildShiftHoverTitle({ position: 'Spätdienst' })).toBe('Spätdienst');
  });

  it('drops missing parts instead of leaving separators', () => {
    expect(buildShiftHoverTitle({ abbreviation: 'RF', timeRange: '7-14' })).toBe('RF · 7-14');
    expect(buildShiftHoverTitle({ abbreviation: 'RF' })).toBe('RF');
    expect(buildShiftHoverTitle({})).toBe('');
  });

  it('names an absence instead of printing its code', () => {
    expect(buildShiftHoverTitle({
      position: 'Urlaub',
      abbreviation: 'U',
    }, { includeFullName: true })).toBe('Urlaub');

    expect(buildShiftHoverTitle({ position: 'Krank', abbreviation: 'K' })).toBe('Krank');
  });

  it('treats the derivation placeholder "?" as no abbreviation', () => {
    expect(buildShiftHoverTitle({ position: 'Röntgen', abbreviation: '?' })).toBe('Röntgen');
  });

  it('trims values and ignores blanks', () => {
    expect(buildShiftHoverTitle({
      abbreviation: '  RFr  ',
      timeslotLabel: '   ',
      timeRange: ' 7-14 ',
    })).toBe('RFr · 7-14');
  });
});
