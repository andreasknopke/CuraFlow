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

const makeWish = (id: string, doctorId: string | null): GroupableWish => ({
  id,
  doctor_id: doctorId ?? undefined,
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
});
