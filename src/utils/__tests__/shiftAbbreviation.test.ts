import { describe, expect, it } from 'vitest';

import {
  absenceAbbreviation,
  createShiftAbbreviationLookup,
  deriveShiftAbbreviation,
  isAbsencePosition,
  resolveShiftAbbreviation,
} from '@/utils/shiftAbbreviation';

describe('deriveShiftAbbreviation', () => {
  it('uses the word initials for multi-word names', () => {
    expect(deriveShiftAbbreviation('Röntgen Früh')).toBe('RF');
  });

  it('drops the meaningless "Dienst" prefix', () => {
    expect(deriveShiftAbbreviation('Dienst Hintergrund')).toBe('HI');
  });

  it('uses the first two letters for a single word', () => {
    expect(deriveShiftAbbreviation('Spätdienst')).toBe('SP');
  });

  it('splits hyphenated names into their initials', () => {
    expect(deriveShiftAbbreviation('Onko-Konsil')).toBe('OK');
  });

  it('returns a placeholder for an empty name', () => {
    expect(deriveShiftAbbreviation('   ')).toBe('?');
  });

  it('never returns more than two characters', () => {
    expect(deriveShiftAbbreviation('a b c d e')).toHaveLength(2);
  });
});

describe('absenceAbbreviation', () => {
  it('maps the known absence positions to their code', () => {
    expect(absenceAbbreviation('Urlaub')).toBe('U');
    expect(absenceAbbreviation('Krank')).toBe('K');
    expect(absenceAbbreviation('Frei')).toBe('F');
    expect(absenceAbbreviation('Dienstreise')).toBe('D');
    expect(absenceAbbreviation('Nicht verfügbar')).toBe('NV');
    expect(absenceAbbreviation('Schichturlaub')).toBe('SU');
  });

  it('returns null for a service position', () => {
    expect(absenceAbbreviation('Röntgen Früh')).toBeNull();
  });
});

describe('isAbsencePosition', () => {
  it('recognizes absence positions only', () => {
    expect(isAbsencePosition('Urlaub')).toBe(true);
    expect(isAbsencePosition('Röntgen Früh')).toBe(false);
    expect(isAbsencePosition('')).toBe(false);
  });
});

describe('resolveShiftAbbreviation', () => {
  it('prefers the configured short name', () => {
    expect(resolveShiftAbbreviation({ name: 'Röntgen Früh', short_name: 'RFr' })).toBe('RFr');
  });

  it('ignores a blank short name and derives instead', () => {
    expect(resolveShiftAbbreviation({ name: 'Röntgen Früh', short_name: '   ' })).toBe('RF');
  });

  it('truncates overly long configured labels', () => {
    expect(resolveShiftAbbreviation({ name: 'Röntgen', short_name: 'RÖNTGEN' })).toBe('RÖNT');
  });

  it('uses the absence code regardless of a configured short name', () => {
    expect(resolveShiftAbbreviation({ name: 'Urlaub', short_name: 'XX' })).toBe('U');
  });

  it('falls back to the position name when the workplace is unknown', () => {
    expect(resolveShiftAbbreviation(null, 'Spätdienst')).toBe('SP');
  });
});

describe('createShiftAbbreviationLookup', () => {
  it('resolves known workplaces by name', () => {
    const lookup = createShiftAbbreviationLookup([{ name: 'Röntgen Früh', short_name: 'RFr' }]);
    expect(lookup('Röntgen Früh')).toBe('RFr');
  });

  it('derives a label for a position without a workplace', () => {
    const lookup = createShiftAbbreviationLookup([]);
    expect(lookup('Onko-Konsil')).toBe('OK');
  });

  it('keeps the absence code for absence positions', () => {
    const lookup = createShiftAbbreviationLookup([]);
    expect(lookup('Urlaub')).toBe('U');
  });
});
