import { describe, expect, it } from 'vitest';
import { formatNewsDate } from '../newsFeedFormat';

describe('formatNewsDate', () => {
  it('formats an ISO date as a German short date', () => {
    expect(formatNewsDate('2026-03-12')).toBe('12.03.2026');
  });

  it('handles a full ISO timestamp', () => {
    expect(formatNewsDate('2026-03-12T09:30:00.000Z')).toBe('12.03.2026');
  });

  it('returns null for missing or invalid values', () => {
    expect(formatNewsDate(null)).toBeNull();
    expect(formatNewsDate(undefined)).toBeNull();
    expect(formatNewsDate('')).toBeNull();
    expect(formatNewsDate('not-a-date')).toBeNull();
  });
});
