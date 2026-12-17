import { describe, expect, it } from 'vitest';

import {
  describePendingWishes,
  findOpenPendingWishes,
  wishStatusForAnswer,
} from '../pendingWishAssignment';

describe('findOpenPendingWishes', () => {
  const wishes = [
    { id: 'w1', doctor_id: 'doc-1', date: '2026-09-07', type: 'service', position: 'Früh', status: 'pending' },
    { id: 'w2', doctor_id: 'doc-2', date: '2026-09-07', type: 'service', position: 'Spät', status: 'pending' },
    { id: 'w3', doctor_id: 'doc-1', date: '2026-09-07', type: 'service', position: 'Nacht', status: 'rejected' },
    { id: 'w4', doctor_id: 'doc-1', date: '2026-09-07', type: 'service', position: 'Früh', status: 'approved' },
    { id: 'w5', doctor_id: 'doc-1', date: '2026-09-07', type: 'no_service', position: null, status: 'noted' },
    {
      id: 'w6',
      doctor_id: 'doc-1',
      date: '2026-09-07',
      range_start: '2026-09-07',
      range_end: '2026-09-11',
      type: 'avoid_service',
      position: 'Früh',
      status: 'pending',
    },
  ];

  it('finds open wishes of that employee on that day', () => {
    expect(findOpenPendingWishes(wishes, 'doc-1', '2026-09-07').map((w) => w.id)).toEqual(['w1', 'w5', 'w6']);
  });

  it('includes range wishes on every day of their range', () => {
    expect(findOpenPendingWishes(wishes, 'doc-1', '2026-09-09').map((w) => w.id)).toEqual(['w6']);
    expect(findOpenPendingWishes(wishes, 'doc-1', '2026-09-12')).toEqual([]);
  });

  it('ignores other employees and days', () => {
    expect(findOpenPendingWishes(wishes, 'doc-1', '2026-09-08').map((w) => w.id)).toEqual(['w6']);
    expect(findOpenPendingWishes(wishes, 'doc-9', '2026-09-07')).toEqual([]);
  });

  it('returns nothing without input', () => {
    expect(findOpenPendingWishes(null, 'doc-1', '2026-09-07')).toEqual([]);
    expect(findOpenPendingWishes(wishes, '', '2026-09-07')).toEqual([]);
  });
});

describe('wishStatusForAnswer', () => {
  it('maps remember to noted, reject to rejected and cancel to null', () => {
    expect(wishStatusForAnswer('remember')).toBe('noted');
    expect(wishStatusForAnswer('reject')).toBe('rejected');
    expect(wishStatusForAnswer('cancel')).toBeNull();
  });
});

describe('describePendingWishes', () => {
  it('names service, avoidance and no-service wishes like the plan does', () => {
    expect(describePendingWishes([
      { id: '1', type: 'service', position: 'Frühdienst' },
      { id: '2', type: 'avoid_service', position: 'Spätdienst' },
      { id: '3', type: 'no_service', position: null },
    ])).toBe('Dienstwunsch: Frühdienst, Dienst vermeiden: Spätdienst, Kein Dienst');
  });
});
