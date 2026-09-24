import { describe, it, expect } from 'vitest';

import { findWithdrawableRequests, READ_ONLY_ABSENCE_POSITIONS } from '../absenceRequestUtils';

function request(
  id: string,
  date: string,
  status: string,
  position = 'Urlaub',
) {
  return { id, date, status, position };
}

describe('findWithdrawableRequests', () => {
  it('returns pending and rejected requests matching the given dates', () => {
    const requests = [
      request('r1', '2026-06-10', 'pending'),
      request('r2', '2026-06-11', 'rejected'),
    ];

    expect(findWithdrawableRequests(requests, ['2026-06-10', '2026-06-11'])).toEqual(requests);
  });

  it('ignores approved requests', () => {
    const requests = [request('r1', '2026-06-10', 'approved')];

    expect(findWithdrawableRequests(requests, ['2026-06-10'])).toEqual([]);
  });

  it('ignores requests outside the given dates', () => {
    const requests = [request('r1', '2026-06-12', 'pending')];

    expect(findWithdrawableRequests(requests, ['2026-06-10'])).toEqual([]);
  });

  it('returns an empty array when no dates are given', () => {
    const requests = [request('r1', '2026-06-10', 'pending')];

    expect(findWithdrawableRequests(requests, [])).toEqual([]);
  });

  it('preserves request order when dates repeat', () => {
    const requests = [
      request('r1', '2026-06-10', 'pending'),
      request('r2', '2026-06-11', 'pending'),
    ];

    expect(findWithdrawableRequests(requests, ['2026-06-11', '2026-06-10', '2026-06-11'])).toEqual(
      requests,
    );
  });

  it('does not mutate the input array', () => {
    const requests = [request('r1', '2026-06-10', 'pending')];
    const snapshot = [...requests];

    findWithdrawableRequests(requests, ['2026-06-10']);

    expect(requests).toEqual(snapshot);
  });
});

describe('READ_ONLY_ABSENCE_POSITIONS', () => {
  it('matches the requestable positions', () => {
    expect([...READ_ONLY_ABSENCE_POSITIONS]).toEqual(['Urlaub', 'Frei', 'Dienstreise']);
  });
});
