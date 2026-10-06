import { describe, expect, it } from 'vitest';
import { formatRotationTime, getRotationTimeDisplay } from '@/components/schedule/rotationTimeDisplay';

const SLOT = { start_time: '07:00:00', end_time: '14:00:00' };

describe('formatRotationTime', () => {
  it('drops the minutes on a full hour', () => {
    expect(formatRotationTime('07:00:00')).toBe('7');
    expect(formatRotationTime('23:00')).toBe('23');
  });

  it('keeps minutes otherwise', () => {
    expect(formatRotationTime('07:30:00')).toBe('7:30');
    expect(formatRotationTime('15:45')).toBe('15:45');
  });

  it('returns null for missing or malformed values', () => {
    expect(formatRotationTime(null)).toBeNull();
    expect(formatRotationTime(undefined)).toBeNull();
    expect(formatRotationTime('')).toBeNull();
    expect(formatRotationTime('07')).toBeNull();
  });
});

describe('getRotationTimeDisplay', () => {
  it('shows the slot window when the assignment has no override', () => {
    expect(getRotationTimeDisplay({ start_time: null, end_time: null }, SLOT)).toEqual({
      label: '7–14',
      standardLabel: '7–14',
      isDeviation: false,
    });
  });

  it('flags a window that differs from the slot', () => {
    // The reported case: an hour later, so 7–14 no longer applies.
    expect(getRotationTimeDisplay({ start_time: '08:00:00', end_time: '15:00:00' }, SLOT)).toEqual({
      label: '8–15',
      standardLabel: '7–14',
      isDeviation: true,
    });
  });

  it('flags a shortened window', () => {
    expect(getRotationTimeDisplay({ start_time: '08:00:00', end_time: '12:00:00' }, SLOT)).toEqual({
      label: '8–12',
      standardLabel: '7–14',
      isDeviation: true,
    });
  });

  it('flags a deviation in either bound only', () => {
    expect(getRotationTimeDisplay({ start_time: '07:00:00', end_time: '16:30:00' }, SLOT).isDeviation).toBe(true);
    expect(getRotationTimeDisplay({ start_time: '06:00:00', end_time: '14:00:00' }, SLOT).isDeviation).toBe(true);
  });

  it('does not flag an override that matches the slot', () => {
    // e.g. a previously edited assignment set back to the slot's own times.
    expect(getRotationTimeDisplay({ start_time: '07:00:00', end_time: '14:00:00' }, SLOT)).toEqual({
      label: '7–14',
      standardLabel: '7–14',
      isDeviation: false,
    });
  });

  it('does not flag when there is no slot to compare against', () => {
    expect(getRotationTimeDisplay({ start_time: '09:30:00', end_time: '17:15:00' }, null)).toEqual({
      label: '9:30–17:15',
      standardLabel: null,
      isDeviation: false,
    });
  });

  it('shows nothing when neither side has a window', () => {
    expect(getRotationTimeDisplay({}, null)).toEqual({
      label: null,
      standardLabel: null,
      isDeviation: false,
    });
  });

  it('falls back to the slot when the override is incomplete', () => {
    expect(getRotationTimeDisplay({ start_time: '08:00:00', end_time: null }, SLOT)).toEqual({
      label: '7–14',
      standardLabel: '7–14',
      isDeviation: false,
    });
  });

  it('ignores an overnight slot window in the comparison', () => {
    const night = { start_time: '23:00:00', end_time: '07:00:00' };
    expect(getRotationTimeDisplay({ start_time: '23:00:00', end_time: '07:00:00' }, night).isDeviation).toBe(false);
    expect(getRotationTimeDisplay({ start_time: '22:00:00', end_time: '06:00:00' }, night).isDeviation).toBe(true);
  });
});
