import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PUSH_PREFERENCES,
  isValidPushPreferences,
  normalizePushPreferences,
  wantsPush,
} from '../utils/pushPreferences.js';

describe('normalizePushPreferences', () => {
  it('returns the defaults for missing, null or empty values', () => {
    expect(normalizePushPreferences(undefined)).toEqual(DEFAULT_PUSH_PREFERENCES);
    expect(normalizePushPreferences(null)).toEqual(DEFAULT_PUSH_PREFERENCES);
    expect(normalizePushPreferences('')).toEqual(DEFAULT_PUSH_PREFERENCES);
    expect(normalizePushPreferences('not json')).toEqual(DEFAULT_PUSH_PREFERENCES);
  });

  it('parses a JSON string and keeps explicit booleans', () => {
    expect(normalizePushPreferences('{"shift_changes":false,"wish_decisions":true}')).toEqual({
      ...DEFAULT_PUSH_PREFERENCES,
      shift_changes: false,
    });
  });

  it('accepts an object and fills missing categories with the defaults', () => {
    expect(normalizePushPreferences({ shift_changes: false })).toEqual({
      ...DEFAULT_PUSH_PREFERENCES,
      shift_changes: false,
    });
  });

  it('ignores unknown keys and non-boolean values', () => {
    expect(normalizePushPreferences({ shift_changes: 'no', other: true })).toEqual(DEFAULT_PUSH_PREFERENCES);
  });
});

describe('wantsPush', () => {
  it('reflects the stored flag per category', () => {
    const preferences = { shift_changes: false, wish_decisions: true };
    expect(wantsPush(preferences, 'shift_changes')).toBe(false);
    expect(wantsPush(preferences, 'wish_decisions')).toBe(true);
  });
});

describe('isValidPushPreferences', () => {
  it('accepts a plain object of known boolean categories', () => {
    expect(isValidPushPreferences({ shift_changes: false })).toBe(true);
    expect(isValidPushPreferences({ shift_changes: false, wish_decisions: true })).toBe(true);
    expect(isValidPushPreferences({})).toBe(true);
  });

  it('rejects non-objects, unknown keys and non-boolean values', () => {
    expect(isValidPushPreferences(null)).toBe(false);
    expect(isValidPushPreferences('shift_changes')).toBe(false);
    expect(isValidPushPreferences([])).toBe(false);
    expect(isValidPushPreferences({ unknown: true })).toBe(false);
    expect(isValidPushPreferences({ shift_changes: 'yes' })).toBe(false);
  });
});
