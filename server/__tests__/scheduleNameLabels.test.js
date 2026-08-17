import { describe, expect, it } from 'vitest';
import {
  getScheduleNameLabel,
  isScheduleNameMode,
  SCHEDULE_NAME_MODES,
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
