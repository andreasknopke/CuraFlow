// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import type { Doctor } from '@/types';
import {
  splitDoctorName,
  getDoctorNameLabel,
  fitNameFontSize,
  getShiftNameDisplay,
  getInitialNameMode,
  getMultiStaffLayout,
  getMultiStaffNameDisplay,
  MIN_NAME_FONT_SIZE,
} from '../scheduleBoardHelpers';

const makeDoctor = (name: string, initials?: string): Doctor => ({
  id: `doc-${name}`,
  name,
  initials,
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 0,
  is_active: true,
  created_date: '2024-01-01',
  updated_date: '2024-01-01',
});

describe('splitDoctorName', () => {
  it('splits "Vorname Nachname" into first and last name', () => {
    expect(splitDoctorName('Sandra Müller')).toEqual({ firstName: 'Sandra', lastName: 'Müller' });
  });

  it('uses the last word as the last name for multi-part names', () => {
    expect(splitDoctorName('Anna-Lena von Muster')).toEqual({ firstName: 'Anna-Lena', lastName: 'Muster' });
    expect(splitDoctorName('Hans Peter Schmidt')).toEqual({ firstName: 'Hans', lastName: 'Schmidt' });
  });

  it('treats single-word names as last names only', () => {
    expect(splitDoctorName('Cher')).toEqual({ lastName: 'Cher' });
  });

  it('handles empty and whitespace-only names', () => {
    expect(splitDoctorName('')).toEqual({ lastName: '' });
    expect(splitDoctorName('   ')).toEqual({ lastName: '' });
  });
});

describe('getDoctorNameLabel', () => {
  const doctor = makeDoctor('Sandra Müller');

  it('returns the full name in fullName mode', () => {
    expect(getDoctorNameLabel(doctor, 'fullName')).toBe('Sandra Müller');
  });

  it('returns only the last name in lastName mode', () => {
    expect(getDoctorNameLabel(doctor, 'lastName')).toBe('Müller');
  });

  it('returns "S. Müller" in lastNameWithInitial mode', () => {
    expect(getDoctorNameLabel(doctor, 'lastNameWithInitial')).toBe('S. Müller');
  });

  it('keeps umlauts in the first-name initial', () => {
    expect(getDoctorNameLabel(makeDoctor('Änne Bäcker'), 'lastNameWithInitial')).toBe('Ä. Bäcker');
  });

  it('falls back to the whole name for single-word names', () => {
    const cher = makeDoctor('Cher');
    expect(getDoctorNameLabel(cher, 'lastName')).toBe('Cher');
    expect(getDoctorNameLabel(cher, 'lastNameWithInitial')).toBe('Cher');
  });

  it('returns an empty string for missing names', () => {
    expect(getDoctorNameLabel(undefined, 'fullName')).toBe('');
    expect(getDoctorNameLabel(makeDoctor(''), 'lastName')).toBe('');
  });
});

describe('fitNameFontSize', () => {
  it('keeps the base font size when the label fits the cell', () => {
    expect(fitNameFontSize('Kurz', 400, 14)).toBe(14);
  });

  it('shrinks long labels to fit narrow cells but never below the minimum', () => {
    const result = fitNameFontSize('Sandra Müller', 60, 14);
    expect(result).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(fitNameFontSize('Sandra Müller', null, 14)).toBe(14);
  });

  it('keeps the base font size for empty labels', () => {
    expect(fitNameFontSize('', 60, 14)).toBe(14);
  });
});

describe('getShiftNameDisplay', () => {
  const doctor = makeDoctor('Sandra Müller', 'SM');
  const base = {
    doctor,
    compactLabel: 'SM',
    isSplitModeActive: false,
    isSingleShift: true,
    cellWidth: 400,
    gridFontSize: 14,
    boxSize: 49,
  };

  it('always renders compact chips in initials mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'initials' })).toEqual({
      displayMode: 'compact',
      label: 'SM',
      fontSize: 14,
    });
  });

  it('renders the full name in adaptive mode when the cell is wide enough', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive' })).toEqual({
      displayMode: 'full',
      label: 'Sandra Müller',
      fontSize: 14,
    });
  });

  it('falls back to a chip in adaptive mode when the cell is too narrow', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive', cellWidth: 100 })).toEqual({
      displayMode: 'compact',
      label: 'SM',
      fontSize: 14,
    });
  });

  it('renders chips for multiple shifts in adaptive mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'adaptive', isSingleShift: false }).displayMode).toBe('compact');
  });

  it('always renders chips when the split view is active', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'fullName', isSplitModeActive: true }).displayMode).toBe('compact');
  });

  it('always renders full-width name bars for name modes', () => {
    for (const mode of ['fullName', 'lastName', 'lastNameWithInitial'] as const) {
      expect(getShiftNameDisplay({ ...base, mode }).displayMode).toBe('full');
    }
  });

  it('builds the correct label per name mode', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'lastName' }).label).toBe('Müller');
    expect(getShiftNameDisplay({ ...base, mode: 'lastNameWithInitial' }).label).toBe('S. Müller');
  });

  it('fits the font size to the cell width for name modes', () => {
    const result = getShiftNameDisplay({ ...base, mode: 'fullName', cellWidth: 60 });
    expect(result.displayMode).toBe('full');
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result.fontSize).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(getShiftNameDisplay({ ...base, mode: 'fullName', cellWidth: null }).fontSize).toBe(14);
  });
});

describe('getMultiStaffLayout', () => {
  const gridFontSize = 14;
  const boxSize = 49;

  it('returns stacked for a single label', () => {
    expect(getMultiStaffLayout({ labels: ['Müller'], cellWidth: 800, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns stacked when the cell width is unknown', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt'], cellWidth: null, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns stacked when the cell is too narrow for side-by-side bars', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt'], cellWidth: 120, gridFontSize, boxSize })).toBe('stacked');
  });

  it('returns side-by-side when the cell is wide enough for all labels', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', 'Schmidt', 'Bäcker'], cellWidth: 800, gridFontSize, boxSize })).toBe('side-by-side');
  });

  it('returns stacked when a long label cannot fit at the minimum font size', () => {
    expect(getMultiStaffLayout({
      labels: ['Sandra Müller-Baumgartner', 'Schmidt'],
      cellWidth: 200,
      gridFontSize,
      boxSize,
    })).toBe('stacked');
  });

  it('tolerates empty labels (missing doctor) when checking the width', () => {
    expect(getMultiStaffLayout({ labels: ['Müller', ''], cellWidth: 200, gridFontSize, boxSize })).toBe('side-by-side');
  });
});

describe('getMultiStaffNameDisplay', () => {
  const doctor = makeDoctor('Sandra Müller', 'SM');

  it('renders a full name bar with a fitted font size for wide cells', () => {
    const result = getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 });
    expect(result.displayMode).toBe('full');
    expect(result.label).toBe('Sandra Müller');
    expect(result.fontSize).toBeLessThanOrEqual(14);
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
  });

  it('builds the label per name mode', () => {
    expect(getMultiStaffNameDisplay({ doctor, mode: 'lastName', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 }).label).toBe('Müller');
    expect(getMultiStaffNameDisplay({ doctor, mode: 'lastNameWithInitial', cellWidth: 800, gridFontSize: 14, boxSize: 49, count: 2 }).label).toBe('S. Müller');
  });

  it('fits the font to the per-bar share of the row width', () => {
    const result = getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: 160, gridFontSize: 14, boxSize: 49, count: 2 });
    expect(result.displayMode).toBe('full');
    expect(result.fontSize).toBeGreaterThanOrEqual(MIN_NAME_FONT_SIZE);
    expect(result.fontSize).toBeLessThanOrEqual(14);
  });

  it('keeps the base font size when the cell width is unknown', () => {
    expect(getMultiStaffNameDisplay({ doctor, mode: 'fullName', cellWidth: null, gridFontSize: 14, boxSize: 49, count: 2 }).fontSize).toBe(14);
  });
});

describe('getInitialNameMode', () => {
  it('prefers a valid value from the user profile', () => {
    expect(getInitialNameMode('lastName', 'initials', false)).toBe('lastName');
  });

  it('falls back to a valid localStorage value', () => {
    expect(getInitialNameMode(undefined, 'fullName', false)).toBe('fullName');
  });

  it('migrates the legacy initials-only flag to initials mode', () => {
    expect(getInitialNameMode(undefined, null, true)).toBe('initials');
    expect(getInitialNameMode(undefined, null, 'true')).toBe('initials');
  });

  it('defaults to adaptive', () => {
    expect(getInitialNameMode(undefined, null, false)).toBe('adaptive');
    expect(getInitialNameMode(undefined, null, undefined)).toBe('adaptive');
  });

  it('ignores invalid stored values', () => {
    expect(getInitialNameMode('bogus', 'also-bogus', false)).toBe('adaptive');
    expect(getInitialNameMode('bogus', 'also-bogus', true)).toBe('initials');
  });
});
