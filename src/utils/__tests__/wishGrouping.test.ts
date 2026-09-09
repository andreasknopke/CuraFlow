import { describe, expect, it } from 'vitest';
import { groupWishesByDoctor, type GroupableWish } from '@/utils/wishGrouping';
import type { Doctor } from '@/types';

const makeDoctor = (id: string, name: string): Doctor => ({
  id,
  name,
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 0,
  is_active: true,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
});

const makeWish = (
  id: string,
  doctorId: string | null,
  date?: string,
  rangeStart?: string,
  rangeEnd?: string,
): GroupableWish => ({
  id,
  doctor_id: doctorId ?? undefined,
  ...(date ? { date } : {}),
  ...(rangeStart ? { range_start: rangeStart } : {}),
  ...(rangeEnd ? { range_end: rangeEnd } : {}),
});

describe('groupWishesByDoctor', () => {
  it('groups wishes by doctor_id preserving per-group order', () => {
    const doctors = [makeDoctor('doc-1', 'Anna'), makeDoctor('doc-2', 'Bernd')];
    const wishes = [
      makeWish('w1', 'doc-1'),
      makeWish('w2', 'doc-1'),
      makeWish('w3', 'doc-2'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups).toHaveLength(2);
    expect(groups[0].doctor?.name).toBe('Anna');
    expect(groups[0].wishes.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(groups[1].doctor?.name).toBe('Bernd');
    expect(groups[1].wishes.map((w) => w.id)).toEqual(['w3']);
  });

  it('sorts groups by doctor name', () => {
    const doctors = [makeDoctor('doc-z', 'Zoe'), makeDoctor('doc-a', 'Anna')];
    const wishes = [makeWish('w1', 'doc-z'), makeWish('w2', 'doc-a')];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups.map((g) => g.doctor?.name)).toEqual(['Anna', 'Zoe']);
  });

  it('collects wishes with unknown doctor ids into one group with doctor null', () => {
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [makeWish('w1', 'unknown-id'), makeWish('w2', 'unknown-id')];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups).toHaveLength(1);
    expect(groups[0].doctor).toBeNull();
    expect(groups[0].wishes).toHaveLength(2);
  });

  it('groups wishes without doctor_id as unknown', () => {
    const wishes = [makeWish('w1', null), makeWish('w2', 'doc-1')];
    const doctors = [makeDoctor('doc-1', 'Anna')];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.doctor === null)?.wishes.map((w) => w.id)).toEqual(['w1']);
  });

  it('sorts the unknown group last', () => {
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [makeWish('w1', 'missing-doctor'), makeWish('w2', 'doc-1')];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups.map((g) => g.doctor?.name ?? null)).toEqual(['Anna', null]);
  });

  it('returns an empty array for no wishes', () => {
    expect(groupWishesByDoctor([], [makeDoctor('doc-1', 'Anna')])).toEqual([]);
  });

  it('matches doctor ids regardless of string/number representation', () => {
    const doctors = [makeDoctor('42', 'Klaus')];
    const wishes: GroupableWish[] = [{ id: 'w1', doctor_id: 42 }];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].doctor?.name).toBe('Klaus');
  });

  it('orders wishes inside a group chronologically regardless of input order', () => {
    // The DB returns wishes ordered by `id`, and ids are random UUIDs, so the
    // input order is effectively random. The group must still read as a
    // chronological list (the dashboard renders one box per date).
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [
      makeWish('w-late-1', 'doc-1', '2026-10-02'),
      makeWish('w-early-1', 'doc-1', '2026-10-01'),
      makeWish('w-late-2', 'doc-1', '2026-10-02'),
      makeWish('w-early-2', 'doc-1', '2026-10-01'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].wishes.map((w) => w.date)).toEqual([
      '2026-10-01',
      '2026-10-01',
      '2026-10-02',
      '2026-10-02',
    ]);
  });

  it('keeps the caller order for wishes that share a date (stable sort)', () => {
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [
      makeWish('w-b', 'doc-1', '2026-10-01'),
      makeWish('w-a', 'doc-1', '2026-10-01'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].wishes.map((w) => w.id)).toEqual(['w-b', 'w-a']);
  });

  it('orders by range_start when a wish spans a date range', () => {
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [
      makeWish('w-range-late', 'doc-1', undefined, '2026-10-05', '2026-10-08'),
      makeWish('w-range-early', 'doc-1', undefined, '2026-10-01', '2026-10-03'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].wishes.map((w) => w.id)).toEqual(['w-range-early', 'w-range-late']);
  });

  it('sorts wishes without any date last, preserving their relative order', () => {
    const doctors = [makeDoctor('doc-1', 'Anna')];
    const wishes = [
      makeWish('w-nodate-1', 'doc-1'),
      makeWish('w-dated', 'doc-1', '2026-10-01'),
      makeWish('w-nodate-2', 'doc-1'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].wishes.map((w) => w.id)).toEqual(['w-dated', 'w-nodate-1', 'w-nodate-2']);
  });

  it('orders each group independently', () => {
    const doctors = [makeDoctor('doc-1', 'Anna'), makeDoctor('doc-2', 'Bernd')];
    const wishes = [
      makeWish('w-anna-late', 'doc-1', '2026-10-02'),
      makeWish('w-bernd-late', 'doc-2', '2026-10-02'),
      makeWish('w-anna-early', 'doc-1', '2026-10-01'),
      makeWish('w-bernd-early', 'doc-2', '2026-10-01'),
    ];

    const groups = groupWishesByDoctor(wishes, doctors);

    expect(groups[0].wishes.map((w) => w.id)).toEqual(['w-anna-early', 'w-anna-late']);
    expect(groups[1].wishes.map((w) => w.id)).toEqual(['w-bernd-early', 'w-bernd-late']);
  });

  it('keeps the collapsed dashboard layout stable for any input order', () => {
    // Pins the e2e contract in wishlist-workflows.spec.ts:465: the dashboard
    // slices a group to its first three wishes and renders one box per date.
    // Whatever order the DB returns (random UUIDs), the first box must hold
    // the earlier date's two wishes and the second box the later date's one.
    const doctors = [makeDoctor('doctor-clara', 'Clara Conrad')];
    const inputOrders = [
      ['2026-10-01', '2026-10-01', '2026-10-02', '2026-10-02'],
      ['2026-10-02', '2026-10-02', '2026-10-01', '2026-10-01'],
      ['2026-10-02', '2026-10-01', '2026-10-02', '2026-10-01'],
      ['2026-10-01', '2026-10-02', '2026-10-02', '2026-10-01'],
      ['2026-10-02', '2026-10-01', '2026-10-01', '2026-10-02'],
    ];

    for (const order of inputOrders) {
      const wishes = order.map((date, index) => makeWish(`w${index}`, 'doctor-clara', date));
      const [group] = groupWishesByDoctor(wishes, doctors);
      const visible = group.wishes.slice(0, 3);

      expect(visible.filter((w) => w.date === '2026-10-01')).toHaveLength(2);
      expect(visible.filter((w) => w.date === '2026-10-02')).toHaveLength(1);
    }
  });
});
