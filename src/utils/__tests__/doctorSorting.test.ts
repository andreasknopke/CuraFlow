import { describe, it, expect } from 'vitest';
import {
  readDoctorSortMode,
  sortDoctorsAlphabetically,
  sortDoctorsByLastName,
  sortDoctorsForDisplay,
  splitDoctorName,
} from '../doctorSorting';

describe('sortDoctorsAlphabetically', () => {
  it('returns a new array without mutating input', () => {
    const doctors = [{ name: 'Zimmermann', initials: 'Z' }, { name: 'Albrecht', initials: 'A' }];
    const result = sortDoctorsAlphabetically(doctors);
    expect(result).not.toBe(doctors);
    expect(doctors[0].name).toBe('Zimmermann');
  });

  it('sorts by name ascending (locale-aware)', () => {
    const doctors = [
      { name: 'Zimmermann', initials: 'Z' },
      { name: 'Albrecht', initials: 'A' },
      { name: 'Müller', initials: 'M' },
    ];
    const sorted = sortDoctorsAlphabetically(doctors);
    expect(sorted.map(d => d.name)).toEqual(['Albrecht', 'Müller', 'Zimmermann']);
  });

  it('breaks ties by initials', () => {
    const doctors = [
      { name: 'Müller', initials: 'TM' },
      { name: 'Müller', initials: 'AM' },
    ];
    const sorted = sortDoctorsAlphabetically(doctors);
    expect(sorted[0].initials).toBe('AM');
    expect(sorted[1].initials).toBe('TM');
  });

  it('handles missing name or initials gracefully', () => {
    const doctors = [
      { name: null, initials: null },
      { name: 'Albrecht', initials: 'A' },
    ];
    expect(() => sortDoctorsAlphabetically(doctors)).not.toThrow();
    expect(sortDoctorsAlphabetically(doctors)).toHaveLength(2);
  });

  it('returns empty array for empty input', () => {
    expect(sortDoctorsAlphabetically([])).toEqual([]);
  });

  it('handles undefined input (default parameter)', () => {
    expect(sortDoctorsAlphabetically()).toEqual([]);
  });
});

describe('sortDoctorsForDisplay', () => {
  const doctors = [
    { name: 'Bernd Albrecht', initials: 'BA' },
    { name: 'Anna Zimmermann', initials: 'AZ' },
  ];

  it('returns the input unchanged in team-order mode', () => {
    const result = sortDoctorsForDisplay(doctors, 'order');
    expect(result).toBe(doctors);
    expect(result.map((d) => d.name)).toEqual(['Bernd Albrecht', 'Anna Zimmermann']);
  });

  it('sorts by the stored name in fullName mode', () => {
    expect(sortDoctorsForDisplay(doctors, 'fullName').map((d) => d.name))
      .toEqual(['Anna Zimmermann', 'Bernd Albrecht']);
  });

  it('sorts by the derived last name in lastName mode', () => {
    expect(sortDoctorsForDisplay(doctors, 'lastName').map((d) => d.name))
      .toEqual(['Bernd Albrecht', 'Anna Zimmermann']);
  });

  it('does not mutate the input when sorting', () => {
    sortDoctorsForDisplay(doctors, 'lastName');
    expect(doctors[0].name).toBe('Bernd Albrecht');
  });

  it('handles undefined input (default parameter)', () => {
    expect(sortDoctorsForDisplay(undefined, 'lastName')).toEqual([]);
    expect(sortDoctorsForDisplay(undefined, 'order')).toEqual([]);
  });
});

describe('splitDoctorName', () => {
  it('splits "Vorname Nachname" into first and last name', () => {
    expect(splitDoctorName('Sandra Müller')).toEqual({ firstName: 'Sandra', lastName: 'Müller' });
  });

  it('uses the last word as the last name for multi-part names', () => {
    expect(splitDoctorName('Anna-Lena von Muster')).toEqual({ firstName: 'Anna-Lena', lastName: 'Muster' });
    expect(splitDoctorName('Hans Peter Schmidt')).toEqual({ firstName: 'Hans', lastName: 'Schmidt' });
  });

  it('reads a comma form as "Nachname, Vorname"', () => {
    expect(splitDoctorName('Müller, Sandra')).toEqual({ firstName: 'Sandra', lastName: 'Müller' });
    expect(splitDoctorName('von der Berg, Jan')).toEqual({ firstName: 'Jan', lastName: 'von der Berg' });
  });

  it('ignores the trailing part of a comma form', () => {
    expect(splitDoctorName('Müller, Sandra Dr.')).toEqual({ firstName: 'Sandra', lastName: 'Müller' });
  });

  it('treats single-word names as last names only', () => {
    expect(splitDoctorName('Cher')).toEqual({ lastName: 'Cher' });
  });

  it('handles empty and whitespace-only names', () => {
    expect(splitDoctorName('')).toEqual({ lastName: '' });
    expect(splitDoctorName('   ')).toEqual({ lastName: '' });
  });
});

describe('sortDoctorsByLastName', () => {
  it('orders by the derived last name across mixed name formats', () => {
    const doctors = [
      { name: 'Sandra Müller', initials: 'SM' },
      { name: 'Albrecht', initials: 'A' },
      { name: 'Jan Patrick Roesner', initials: 'JR' },
      { name: 'Beate Zimmer', initials: 'BZ' },
    ];
    expect(sortDoctorsByLastName(doctors).map((d) => d.name))
      .toEqual(['Albrecht', 'Sandra Müller', 'Jan Patrick Roesner', 'Beate Zimmer']);
  });

  it('places a comma-form entry by its surname instead of its first name', () => {
    const doctors = [
      { name: 'Zimmer, Beate', initials: 'BZ' },
      { name: 'Albrecht', initials: 'A' },
    ];
    expect(sortDoctorsByLastName(doctors).map((d) => d.name))
      .toEqual(['Albrecht', 'Zimmer, Beate']);
  });

  it('sorts umlauts with their base letter (German collation)', () => {
    const doctors = [
      { name: 'Zimmermann', initials: 'Z' },
      { name: 'Öztürk', initials: 'Ö' },
      { name: 'Albrecht', initials: 'A' },
    ];
    expect(sortDoctorsByLastName(doctors).map((d) => d.name))
      .toEqual(['Albrecht', 'Öztürk', 'Zimmermann']);
  });

  it('breaks a surname tie by first name', () => {
    const doctors = [
      { name: 'Beate Müller', initials: 'BM' },
      { name: 'Anna Müller', initials: 'AM' },
    ];
    expect(sortDoctorsByLastName(doctors).map((d) => d.name))
      .toEqual(['Anna Müller', 'Beate Müller']);
  });

  it('does not mutate the input', () => {
    const doctors = [{ name: 'Zimmer', initials: 'Z' }, { name: 'Albrecht', initials: 'A' }];
    sortDoctorsByLastName(doctors);
    expect(doctors[0].name).toBe('Zimmer');
  });
});

describe('readDoctorSortMode', () => {
  it('prefers an explicit mode from the user profile', () => {
    expect(readDoctorSortMode({ schedule_doctor_sort_mode: 'lastName' })).toBe('lastName');
    expect(readDoctorSortMode({ schedule_doctor_sort_mode: 'order' })).toBe('order');
  });

  it('maps the legacy boolean flag onto the new modes', () => {
    expect(readDoctorSortMode({ schedule_sort_doctors_alphabetically: true })).toBe('fullName');
    expect(readDoctorSortMode({ schedule_sort_doctors_alphabetically: false })).toBe('order');
  });

  it('defaults to the team order when nothing is set', () => {
    expect(readDoctorSortMode({})).toBe('order');
    expect(readDoctorSortMode(null)).toBe('order');
    expect(readDoctorSortMode(undefined)).toBe('order');
  });

  it('ignores an unknown mode and falls back to the legacy flag', () => {
    expect(readDoctorSortMode({ schedule_doctor_sort_mode: 'nonsense', schedule_sort_doctors_alphabetically: true })).toBe('fullName');
  });
});
