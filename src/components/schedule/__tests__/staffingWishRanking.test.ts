import { describe, expect, it } from 'vitest';

import {
  resolveStaffingWishRanking,
  sortByStaffingWishRank,
  type StaffingWishLike,
} from '../staffingWishRanking';

const wish = (over: Partial<StaffingWishLike>): StaffingWishLike => ({
  type: 'service', position: 'Station A', status: 'pending', ...over,
});

describe('resolveStaffingWishRanking', () => {
  it('marks a wish for exactly this service as a green match', () => {
    const r = resolveStaffingWishRanking([wish({ position: 'Station A' })], 'Station A');
    expect(r.tone).toBe('matches');
    expect(r.itemClassName).toContain('bg-emerald-100');
  });

  it('marks an explicit "no service" wish as a red contradiction', () => {
    const r = resolveStaffingWishRanking([wish({ type: 'no_service', position: null })], 'Station A');
    expect(r.tone).toBe('contradicts');
    expect(r.rank).toBe(4);
    expect(r.itemClassName).toContain('bg-rose-100');
    expect(r.label).toBe('Kein Dienst');
  });

  it('marks an avoid-wish for this service as a red contradiction', () => {
    const r = resolveStaffingWishRanking([wish({ type: 'avoid_service', position: 'Station A' })], 'Station A');
    expect(r.tone).toBe('contradicts');
    expect(r.itemClassName).toContain('bg-rose-100');
  });

  it('marks an avoid-wish for another service as available (blue)', () => {
    const r = resolveStaffingWishRanking([wish({ type: 'avoid_service', position: 'Röntgen' })], 'Station A');
    expect(r.tone).toBe('available');
    expect(r.itemClassName).toContain('bg-sky-50');
  });

  it('marks a wish for another service as elsewhere (amber)', () => {
    const r = resolveStaffingWishRanking([wish({ position: 'Röntgen' })], 'Station A');
    expect(r.tone).toBe('elsewhere');
    expect(r.itemClassName).toContain('bg-amber-50');
  });

  it('returns none for an empty list and for rejected wishes only', () => {
    expect(resolveStaffingWishRanking([], 'Station A').tone).toBe('none');
    const onlyRejected = resolveStaffingWishRanking(
      [wish({ type: 'no_service', status: 'rejected' })], 'Station A',
    );
    expect(onlyRejected.tone).toBe('none');
    expect(onlyRejected.itemClassName).toBe('');
  });

  it('lets the best-fitting wish win when several are open', () => {
    const r = resolveStaffingWishRanking(
      [wish({ position: 'Station A' }), wish({ type: 'no_service', position: null })],
      'Station A',
    );
    expect(r.tone).toBe('matches');
  });

  it('still reports the contradiction when it is the only open wish', () => {
    const r = resolveStaffingWishRanking(
      [wish({ position: 'Röntgen', status: 'rejected' }), wish({ type: 'no_service', position: null })],
      'Station A',
    );
    expect(r.tone).toBe('contradicts');
  });

  it('ignores rejected wishes when a weaker open wish decides', () => {
    const r = resolveStaffingWishRanking(
      [wish({ type: 'no_service', status: 'rejected' }), wish({ position: 'Station A' })],
      'Station A',
    );
    expect(r.tone).toBe('matches');
  });
});

describe('sortByStaffingWishRank', () => {
  it('sorts stably by rank only, keeping the incoming order within a rank', () => {
    const entries = ['b', 'a', 'c'];
    const rankOf: Record<string, number> = { b: 4, a: 4, c: 0 };
    const sorted = sortByStaffingWishRank(entries, (e) => ({
      rank: rankOf[e], tone: 'none', wish: null, label: null, itemClassName: '',
    }));
    expect(sorted).toEqual(['c', 'b', 'a']);
  });
});
