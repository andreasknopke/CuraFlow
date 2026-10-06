import { describe, expect, it } from 'vitest';
import { isValidTimeOfDay, normalizeTimeOfDay } from '../utils/timeOfDay.js';

describe('isValidTimeOfDay', () => {
  it('accepts HH:MM and HH:MM:SS', () => {
    expect(isValidTimeOfDay('07:00')).toBe(true);
    expect(isValidTimeOfDay('23:59')).toBe(true);
    expect(isValidTimeOfDay('00:00')).toBe(true);
    expect(isValidTimeOfDay('07:00:00')).toBe(true);
    expect(isValidTimeOfDay('23:59:59')).toBe(true);
  });

  it('accepts surrounding whitespace', () => {
    expect(isValidTimeOfDay('  07:00 ')).toBe(true);
  });

  it('rejects out-of-range and malformed values', () => {
    expect(isValidTimeOfDay('24:00')).toBe(false);
    expect(isValidTimeOfDay('07:60')).toBe(false);
    expect(isValidTimeOfDay('7:00')).toBe(false);
    expect(isValidTimeOfDay('')).toBe(false);
    expect(isValidTimeOfDay('ab:cd')).toBe(false);
    expect(isValidTimeOfDay('07:00:00.000')).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isValidTimeOfDay(null)).toBe(false);
    expect(isValidTimeOfDay(undefined)).toBe(false);
    expect(isValidTimeOfDay(700)).toBe(false);
    expect(isValidTimeOfDay({})).toBe(false);
  });
});

describe('normalizeTimeOfDay', () => {
  it('pads a bare HH:MM to the MySQL form', () => {
    expect(normalizeTimeOfDay('07:00')).toBe('07:00:00');
    expect(normalizeTimeOfDay('9:30')).toBeNull();
    expect(normalizeTimeOfDay('17:15')).toBe('17:15:00');
  });

  it('keeps an existing seconds component', () => {
    expect(normalizeTimeOfDay('07:00:30')).toBe('07:00:30');
  });

  it('returns null for invalid input', () => {
    expect(normalizeTimeOfDay('25:00')).toBeNull();
    expect(normalizeTimeOfDay(null)).toBeNull();
    expect(normalizeTimeOfDay('')).toBeNull();
  });
});
