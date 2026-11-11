import { describe, expect, it, vi } from 'vitest';

import {
  buildAssignmentMessage,
  resolveWishDecisions,
  toIsoDay,
} from '../utils/wishPlanSync.js';
import { syncWishesForPlannedShift } from '../utils/wishPlanSync.js';

describe('resolveWishDecisions', () => {
  it('fulfils a service wish for the planned position', () => {
    const [decision] = resolveWishDecisions(
      [{ id: 'w1', type: 'service', position: 'Frühschicht' }],
      'Frühschicht',
    );

    expect(decision).toMatchObject({
      id: 'w1',
      status: 'approved',
      outcome: 'fulfilled',
      label: 'Dienstwunsch: Frühschicht',
    });
  });

  it('rejects a service wish for another position — the day is planned', () => {
    const [decision] = resolveWishDecisions(
      [{ id: 'w1', type: 'service', position: 'Frühschicht' }],
      'Spätschicht',
    );

    expect(decision).toMatchObject({ status: 'rejected', outcome: 'not_fulfilled' });
  });

  it('accepts a service wish without a position for any service', () => {
    const [decision] = resolveWishDecisions(
      [{ id: 'w1', type: 'service', position: null }],
      'Nachtdienst',
    );

    expect(decision).toMatchObject({ status: 'approved', outcome: 'fulfilled' });
  });

  it('rejects an avoidance wish for exactly the planned service', () => {
    const [decision] = resolveWishDecisions(
      [{ id: 'w1', type: 'avoid_service', position: 'Frühschicht' }],
      'Frühschicht',
    );

    expect(decision).toMatchObject({
      status: 'rejected',
      outcome: 'not_fulfilled',
      label: 'Dienst vermeiden: Frühschicht',
    });
  });

  it('fulfils an avoidance wish when another service was planned', () => {
    const [decision] = resolveWishDecisions(
      [{ id: 'w1', type: 'avoid_service', position: 'Frühschicht' }],
      'Spätschicht',
    );

    expect(decision).toMatchObject({ status: 'approved', outcome: 'fulfilled' });
  });

  it('never fulfils "kein Dienst" when the person is working', () => {
    const [decision] = resolveWishDecisions([{ id: 'w1', type: 'no_service' }], 'Frühschicht');

    expect(decision).toMatchObject({
      status: 'rejected',
      outcome: 'not_fulfilled',
      label: 'Kein Dienst',
    });
  });

  it('decides every wish of the day independently', () => {
    const decisions = resolveWishDecisions(
      [
        { id: 'w1', type: 'service', position: 'Frühschicht' },
        { id: 'w2', type: 'avoid_service', position: 'Frühschicht' },
      ],
      'Frühschicht',
    );

    expect(decisions.map((decision) => decision.status)).toEqual(['approved', 'rejected']);
  });

  it('ignores a call without a planned position', () => {
    expect(resolveWishDecisions([{ id: 'w1', type: 'service', position: 'Früh' }], '')).toEqual([]);
  });
});

describe('buildAssignmentMessage', () => {
  const wishes = new Map([['w1', { id: 'w1', type: 'service', position: 'Frühschicht' }]]);

  it('only reports the placement when there was no wish', () => {
    expect(buildAssignmentMessage('2026-11-12', 'Frühschicht', [], new Map()))
      .toBe('Eingeteilt am 12.11.2026: Frühschicht');
  });

  it('states that the wish is fulfilled', () => {
    const decisions = resolveWishDecisions([...wishes.values()], 'Frühschicht');
    expect(buildAssignmentMessage('2026-11-12', 'Frühschicht', decisions, wishes))
      .toBe('Eingeteilt am 12.11.2026: Frühschicht – Dienstwunsch: Frühschicht ist damit erfüllt.');
  });

  it('states that the wish is not fulfilled', () => {
    const decisions = resolveWishDecisions([...wishes.values()], 'Spätschicht');
    expect(buildAssignmentMessage('2026-11-12', 'Spätschicht', decisions, wishes))
      .toBe('Eingeteilt am 12.11.2026: Spätschicht – Dienstwunsch: Frühschicht ist damit nicht erfüllt.');
  });

  it('lists several wishes of the same day', () => {
    const two = [
      { id: 'w1', type: 'service' as const, position: 'Frühschicht' },
      { id: 'w2', type: 'no_service' as const, position: null },
    ];
    const map = new Map(two.map((wish) => [wish.id, wish]));
    const decisions = resolveWishDecisions(two, 'Frühschicht');

    expect(buildAssignmentMessage('2026-11-12', 'Frühschicht', decisions, map))
      .toContain('Kein Dienst ist damit nicht erfüllt');
  });
});

describe('toIsoDay', () => {
  it('normalises the date shapes the repo passes through', () => {
    expect(toIsoDay('2026-11-12')).toBe('2026-11-12');
    expect(toIsoDay('2026-11-12T00:00:00.000Z')).toBe('2026-11-12');
    expect(toIsoDay(new Date('2026-11-12T00:00:00.000Z'))).toBe('2026-11-12');
    expect(toIsoDay(null)).toBeNull();
    expect(toIsoDay('kein Datum')).toBeNull();
  });
});

/** Minimal pool double: records the statements and the parameters. */
function createPool(rows: Record<string, unknown>[] = [], options: { failWishes?: boolean } = {}) {
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  return {
    statements,
    execute: vi.fn(async (sql: string, params: unknown[] = []) => {
      statements.push({ sql, params });
      if (sql.includes('FROM WishRequest')) {
        if (options.failWishes) throw new Error('tenant DB unavailable');
        return [rows, []];
      }
      return [{}, []];
    }),
  };
}

describe('syncWishesForPlannedShift', () => {
  const shift = {
    id: 'shift-1',
    doctor_id: 'doc-1',
    date: '2026-11-12',
    position: 'Frühschicht',
  };

  it('closes the open wishes of the day and notifies the employee once', async () => {
    const pool = createPool([{ id: 'w1', type: 'service', position: 'Frühschicht' }]);

    const result = await syncWishesForPlannedShift(pool as never, shift);

    expect(result.decided).toBe(1);
    const update = pool.statements.find(({ sql }) => sql.includes('UPDATE WishRequest'));
    expect(update?.params).toEqual([
      'approved',
      'Durch die Diensteinteilung erfüllt',
      'w1',
    ]);

    const notification = pool.statements.find(({ sql }) => sql.includes('INSERT INTO ShiftNotification'));
    expect(notification).toBeDefined();
    expect(notification?.params).toContain('doc-1');
    expect(notification?.params).toContain('2026-11-12');
    expect(String(notification?.params)).toContain('Eingeteilt am 12.11.2026: Frühschicht');
  });

  it('does nothing for an absence — "Urlaub" is not a placement', async () => {
    const pool = createPool([]);

    const result = await syncWishesForPlannedShift(pool as never, { ...shift, position: 'Urlaub' });

    expect(result.decided).toBe(0);
    expect(pool.statements).toHaveLength(0);
  });

  it('does nothing without a doctor or a date', async () => {
    const pool = createPool([]);

    expect((await syncWishesForPlannedShift(pool as never, { ...shift, doctor_id: null })).decided).toBe(0);
    expect((await syncWishesForPlannedShift(pool as never, { ...shift, date: '' })).decided).toBe(0);
    expect(pool.statements).toHaveLength(0);
  });

  it('never throws when the tenant DB fails — the shift is already written', async () => {
    const pool = createPool([], { failWishes: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(syncWishesForPlannedShift(pool as never, shift)).resolves.toEqual({ decided: 0 });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('can skip the notification (bulk imports, tests)', async () => {
    const pool = createPool([{ id: 'w1', type: 'no_service', position: null }]);

    await syncWishesForPlannedShift(pool as never, shift, { notify: false });

    expect(pool.statements.some(({ sql }) => sql.includes('INSERT INTO ShiftNotification'))).toBe(false);
  });
});
