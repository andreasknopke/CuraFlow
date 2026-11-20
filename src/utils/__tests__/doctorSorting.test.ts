// @vitest-environment happy-dom
// The order helpers read the localStorage mirror, so this file needs a DOM-like
// environment even though the sorting itself is pure.
import { describe, it, expect } from 'vitest';
import {
  CUSTOM_DOCTOR_ORDER_STORAGE_KEY,
  doctorListName,
  lastNameOf,
  moveItem,
  readCustomDoctorOrder,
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

describe('sortDoctorsForDisplay in custom mode', () => {
  const doctors = [
    { id: 'd1', name: 'Bernd Albrecht' },
    { id: 'd2', name: 'Anna Zimmermann' },
    { id: 'd3', name: 'Cem Yilmaz' },
  ];

  it('follows the planner order', () => {
    expect(sortDoctorsForDisplay(doctors, 'custom', ['d2', 'd3', 'd1']).map((d) => d.id))
      .toEqual(['d2', 'd3', 'd1']);
  });

  it('falls back to the incoming order without a stored order', () => {
    expect(sortDoctorsForDisplay(doctors, 'custom').map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
    expect(sortDoctorsForDisplay(doctors, 'custom', []).map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
  });

  it('keeps doctors missing from the stored order, after the known ones', () => {
    // d3 was added after the order was saved: it must not disappear.
    expect(sortDoctorsForDisplay(doctors, 'custom', ['d2', 'd1']).map((d) => d.id))
      .toEqual(['d2', 'd1', 'd3']);
  });

  it('ignores stored ids that no longer exist', () => {
    expect(sortDoctorsForDisplay(doctors, 'custom', ['gone', 'd3', 'd1', 'd2']).map((d) => d.id))
      .toEqual(['d3', 'd1', 'd2']);
  });

  it('does not mutate the input list', () => {
    const input = [...doctors];
    sortDoctorsForDisplay(input, 'custom', ['d3', 'd2', 'd1']);
    expect(input.map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
  });
});

describe('moveItem', () => {
  it('moves an entry downwards', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });

  it('moves an entry upwards', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });

  it('returns the same order when nothing moved', () => {
    expect(moveItem(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c']);
  });

  it('ignores out-of-range indices', () => {
    expect(moveItem(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], -1, 1)).toEqual(['a', 'b']);
    expect(moveItem([], 0, 0)).toEqual([]);
  });

  it('does not mutate the input', () => {
    const input = ['a', 'b', 'c'];
    moveItem(input, 0, 1);
    expect(input).toEqual(['a', 'b', 'c']);
  });
});

describe('readCustomDoctorOrder', () => {
  it('reads the profile field', () => {
    expect(readCustomDoctorOrder({ schedule_custom_doctor_order: ['d2', 'd1'] })).toEqual(['d2', 'd1']);
  });

  it('drops non-string entries', () => {
    expect(readCustomDoctorOrder({ schedule_custom_doctor_order: ['d1', 42, '', null] })).toEqual(['d1']);
  });

  it('falls back to the localStorage mirror', () => {
    localStorage.setItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY, JSON.stringify(['d3']));
    expect(readCustomDoctorOrder(null)).toEqual(['d3']);
    localStorage.removeItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY);
  });

  it('returns an empty list for missing or broken data', () => {
    localStorage.removeItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY);
    expect(readCustomDoctorOrder(null)).toEqual([]);
    expect(readCustomDoctorOrder(undefined)).toEqual([]);
    expect(readCustomDoctorOrder({})).toEqual([]);

    localStorage.setItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY, 'not json');
    expect(readCustomDoctorOrder(undefined)).toEqual([]);
    localStorage.removeItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY);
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

describe('doctorListName', () => {
  it('leaves the name alone unless sorting by last name', () => {
    // Under fullName the stored string is exactly what the sort used, and under
    // order the list claims no order at all.
    expect(doctorListName('Sandra Müller', 'fullName')).toBe('Sandra Müller');
    expect(doctorListName('Sandra Müller', 'order')).toBe('Sandra Müller');
    expect(doctorListName('Müller, Sandra', 'custom')).toBe('Müller, Sandra');
  });

  it('puts the last name first when sorting by last name', () => {
    expect(doctorListName('Sandra Müller', 'lastName')).toBe('Müller, Sandra');
  });

  it('keeps a single-word name as it is', () => {
    expect(doctorListName('Cher', 'lastName')).toBe('Cher');
    expect(doctorListName('  Müller  ', 'lastName')).toBe('Müller');
  });

  it('returns an existing comma form untouched', () => {
    // The stored spelling is already the target form; rewriting it could only
    // change spacing or wording the reader knows.
    expect(doctorListName('Müller, Sandra', 'lastName')).toBe('Müller, Sandra');
    expect(doctorListName('von der Berg, Jan', 'lastName')).toBe('von der Berg, Jan');
  });

  it('keeps middle names and particles instead of dropping them', () => {
    expect(doctorListName('Jan Patrick Roesner', 'lastName')).toBe('Roesner, Jan Patrick');
    expect(doctorListName('Anna-Lena von Muster', 'lastName')).toBe('Muster, Anna-Lena von');
  });

  it('handles missing names', () => {
    expect(doctorListName('', 'lastName')).toBe('');
    expect(doctorListName(null, 'lastName')).toBe('');
    expect(doctorListName(undefined, 'lastName')).toBe('');
  });

  it('displays the word the sort placed the entry under', () => {
    // The invariant behind the whole feature: sorted by surname, the first word
    // on screen must be that surname.
    for (const name of ['Sandra Müller', 'Müller, Sandra', 'Cher', 'Jan Patrick Roesner']) {
      const label = doctorListName(name, 'lastName');
      expect(label.split(',')[0].trim()).toBe(lastNameOf(name));
    }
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
