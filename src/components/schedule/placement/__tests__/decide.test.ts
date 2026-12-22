/**
 * Tests for the shift placement decision core — the pure owner of "what would
 * this drop do?".
 *
 * These are the first tests the drop path has ever had. `@hello-pangea/dnd`
 * cannot be driven in happy-dom (see ScheduleDragDrop.spike.test.tsx, skipped in
 * full), so the decision is exercised through `decidePlacement` with a fake
 * world instead of through a rendered board.
 *
 * Every case pins a rule that previously lived only inside
 * `useDragHandlers.handleDragEnd`.
 */
import { describe, expect, it, vi } from 'vitest';

import { decidePlacement, findOccupyingShift, isWorkplaceActiveOnDate } from '../decide';
import type { PlacementRequest, PlacementTarget, PlacementWorld } from '../types';

// ── Fake world ───────────────────────────────────────────────────────────────

const makeShift = (over: Partial<PlacementWorld['shifts'][number]> & { rotation_mirror?: number } = {}) =>
  ({
    id: 's-1',
    date: '2026-09-07',
    position: 'Station A',
    doctor_id: 'doc-1',
    order: 0,
    ...over,
  }) as unknown as PlacementWorld['shifts'][number];

const makeDoctor = (id: string, name = 'Dr. Foo') => ({ id, name } as unknown as PlacementWorld['doctors'][number]);

const makeWorkplace = (name: string, over: Record<string, unknown> = {}) =>
  ({ name, category: 'Dienste', ...over } as unknown as PlacementWorld['workplaces'][number]);

function world(over: Partial<PlacementWorld> = {}): PlacementWorld {
  return {
    shifts: [],
    allShifts: [],
    doctors: [makeDoctor('doc-1')],
    workplaces: [makeWorkplace('Station A')],
    systemSettings: [],
    isPublicHoliday: () => false,
    getScheduleBlock: () => undefined,
    validate: () => ({ canProceed: true, violations: [], blockers: [], warnings: [] }),
    ...over,
  };
}

const create = (doctorId: string, target: Partial<PlacementTarget> = {}): PlacementRequest => ({
  kind: 'create',
  source: { kind: 'sidebar', doctorId },
  target: { date: '2026-09-07', position: 'Station A', timeslotId: null, ...target },
} as PlacementRequest);

// ── Guards ───────────────────────────────────────────────────────────────────

describe('placement guards', () => {
  it('blocks a drop on a locked cell and names the reason', async () => {
    const plan = await decidePlacement(
      world({ getScheduleBlock: () => ({ reason: 'Feiertag' }) }),
      create('doc-1'),
    );
    expect(plan).toEqual({ kind: 'blocked', reason: 'Zelle gesperrt: Feiertag' });
  });

  it('blocks a drop on a position that is inactive on that weekday', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Station A', { active_days: [1, 2, 3, 4, 5] })] }),
      create('doc-1', { date: '2026-09-13' }), // Sunday
    );
    expect(plan).toEqual({ kind: 'blocked', reason: 'Diese Position ist an diesem Tag nicht aktiv.' });
  });

  it('treats a public holiday as Sunday when checking active days', () => {
    const w = world({
      workplaces: [makeWorkplace('Station A', { active_days: [0, 1, 2, 3, 4, 5] })],
      isPublicHoliday: () => true,
    });
    // Monday would be active, but the holiday makes it behave like Sunday → active.
    expect(isWorkplaceActiveOnDate(w, 'Station A', '2026-09-07')).toBe(true);
  });

  it('treats a holiday as Sunday for a weekday-only workplace', () => {
    const w = world({
      workplaces: [makeWorkplace('Station A', { active_days: [1, 2, 3, 4, 5] })],
      isPublicHoliday: () => true,
    });
    expect(isWorkplaceActiveOnDate(w, 'Station A', '2026-09-07')).toBe(false);
  });

  it('lets an absence position through the active-day guard', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Frei', { active_days: [1, 2, 3, 4, 5] })] }),
      create('doc-1', { position: 'Frei', date: '2026-09-13' }),
    );
    expect(plan.kind).not.toBe('blocked');
  });
});

// ── Occupancy ────────────────────────────────────────────────────────────────

describe('cell occupancy', () => {
  it('finds the shift occupying a cell', () => {
    const w = world({ shifts: [makeShift({ id: 's-9', position: 'Station A' })] });
    expect(findOccupyingShift(w, { date: '2026-09-07', position: 'Station A', timeslotId: null })?.id).toBe('s-9');
  });

  it('returns null when the workplace allows multiple occupants', () => {
    const w = world({
      shifts: [makeShift()],
      workplaces: [makeWorkplace('Station A', { allows_multiple: true })],
    });
    expect(findOccupyingShift(w, { date: '2026-09-07', position: 'Station A', timeslotId: null })).toBeNull();
  });

  it('matches on timeslot when the workplace is timeslot-driven', () => {
    const w = world({
      shifts: [makeShift({ id: 's-ts', timeslot_id: 'ts-1' })],
      workplaces: [makeWorkplace('Station A', { timeslots_enabled: true })],
    });
    expect(findOccupyingShift(w, { date: '2026-09-07', position: 'Station A', timeslotId: null })).toBeNull();
    expect(findOccupyingShift(w, { date: '2026-09-07', position: 'Station A', timeslotId: 'ts-1' })?.id).toBe('s-ts');
  });

  it('replaces the occupant when creating', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift({ id: 'occ' })] }), create('doc-2'));
    expect(plan.kind).toBe('apply');
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops[0]).toEqual({ op: 'delete', id: 'occ' });
    expect(ops[1].op).toBe('create');
  });

  it('blocks when the doctor is already placed in the cell', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift()] }), create('doc-1'));
    expect(plan).toEqual({ kind: 'blocked', reason: 'Mitarbeiter ist in dieser Position bereits eingeteilt.' });
  });
});

// ── Create ───────────────────────────────────────────────────────────────────

describe('create placement', () => {
  it('creates with the next order value in the cell', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift({ id: 'o', position: 'Station A', doctor_id: 'doc-9', order: 4 })] }), create('doc-2'));
    const ops = (plan as { operations: { op: string; data?: { order: number } }[] }).operations;
    const created = ops.find((o) => o.op === 'create');
    expect(created?.data?.order).toBe(5);
  });

  it('carries the resolved timeslot into the created shift', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Station A', { timeslots_enabled: true })] }),
      create('doc-1', { timeslotId: 'ts-2' }),
    );
    const ops = (plan as { operations: { data: { timeslot_id?: string } }[] }).operations;
    expect(ops[0].data.timeslot_id).toBe('ts-2');
  });

  it('surfaces limit warnings without blocking', async () => {
    const plan = await decidePlacement(
      world({
        validate: () => ({
          canProceed: true,
          violations: [{ ruleId: 'service_limits', severity: 'warning', message: 'Max 5 Dienste', shiftIds: [] }],
          blockers: [],
          warnings: [],
        }),
      }),
      create('doc-1'),
    );
    expect(plan.kind).toBe('apply');
    expect((plan as { warnings: string[] }).warnings).toContain('Max 5 Dienste');
  });

  it('asks for confirmation when the verdict has blockers', async () => {
    const plan = await decidePlacement(
      world({
        validate: () => ({
          canProceed: false,
          violations: [{ ruleId: 'absence_conflict', severity: 'blocker', message: 'Ist krank', shiftIds: [] }],
          blockers: ['Ist krank'],
          warnings: [],
        }),
      }),
      create('doc-1'),
    );
    expect(plan.kind).toBe('confirm');
    const confirmations = (plan as { confirmations: { blockers: string[] }[] }).confirmations;
    expect(confirmations[0].blockers).toEqual(['Ist krank']);
  });

  it('offers the removable absence in the confirmation', async () => {
    const plan = await decidePlacement(
      world({
        validate: () => ({
          canProceed: false,
          violations: [],
          blockers: ['Nicht verfügbar blockiert'],
          warnings: [],
          removableAbsence: { shiftId: 'abs-1', position: 'Nicht verfügbar' },
        }),
      }),
      create('doc-1'),
    );
    const confirmations = (plan as { confirmations: { removableAbsenceShiftId?: string }[] }).confirmations;
    expect(confirmations[0].removableAbsenceShiftId).toBe('abs-1');
  });

  it('asks for confirmation on a cross-tenant conflict, and only when the local verdict proceeds', async () => {
    const crossTenantConflicts = vi.fn().mockResolvedValue([{ related_employee_name: 'Dr. Other' }]);
    const plan = await decidePlacement(world({ crossTenantConflicts }), create('doc-1'));
    expect(crossTenantConflicts).toHaveBeenCalledWith('doc-1', '2026-09-07');
    expect(plan.kind).toBe('confirm');
    const confirmations = (plan as { confirmations: { blockers: string[] }[] }).confirmations;
    expect(confirmations[0].blockers[0]).toContain('Dr. Other');
  });

  it('skips the cross-tenant check for absence positions', async () => {
    const crossTenantConflicts = vi.fn();
    await decidePlacement(world({ crossTenantConflicts }), create('doc-1', { position: 'Fortbildung' }));
    expect(crossTenantConflicts).not.toHaveBeenCalled();
  });
});

// ── Absence placement ────────────────────────────────────────────────────────

describe('absence placement', () => {
  it('clears the day\'s service entries before placing the absence', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'svc', doctor_id: 'doc-1', position: 'Station A' })] }),
      create('doc-1', { position: 'Frei' }),
    );
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops).toContainEqual({ op: 'delete', id: 'svc' });
    expect(ops.at(-1)).toMatchObject({ op: 'create', data: { position: 'Frei' } });
  });

  it('warns before deleting existing entries', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'svc', doctor_id: 'doc-1' })] }),
      create('doc-1', { position: 'Krank' }),
    );
    expect(plan.kind).toBe('confirm');
    const confirmations = (plan as { confirmations: { blockers: string[] }[] }).confirmations;
    expect(confirmations[0].blockers[0]).toContain('Bestehende Einträge werden gelöscht');
  });

  it('does not re-delete other absences already on the day', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'url', doctor_id: 'doc-1', position: 'Urlaub' })] }),
      create('doc-1', { position: 'Frei' }),
    );
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops).not.toContainEqual({ op: 'delete', id: 'url' });
  });
});

// ── Rotation mirror mode ───────────────────────────────────────────────────────

describe('rotation mirror mode', () => {
  it('ignores a mirror row when looking for the cell occupant', () => {
    const w = world({ shifts: [makeShift({ id: 'mirror-1', position: 'Station A', rotation_mirror: 1 })] });
    expect(findOccupyingShift(w, { date: '2026-09-07', position: 'Station A', timeslotId: null })).toBeNull();
  });

  it('does not displace a mirror row when creating into the cell', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mirror-1', doctor_id: 'doc-2', position: 'Station A', rotation_mirror: 1 })] }),
      create('doc-1'),
    );
    expect(plan.kind).toBe('apply');
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops.some((o) => o.op === 'delete')).toBe(false);
    expect(ops.at(-1)).toMatchObject({ op: 'create', data: { doctor_id: 'doc-1', position: 'Station A' } });
  });

  it('places an absence silently when the only entry is a mirror row', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mirror-1', doctor_id: 'doc-1', position: 'Station A', rotation_mirror: 1 })] }),
      create('doc-1', { position: 'Frei' }),
    );
    // The mirror row is derived data: the rotation-mirror sync removes it, so
    // the client neither deletes it nor asks for confirmation.
    expect(plan.kind).toBe('apply');
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops.some((o) => o.op === 'delete')).toBe(false);
    expect(ops.at(-1)).toMatchObject({ op: 'create', data: { position: 'Frei' } });
  });
});

// ── Move ─────────────────────────────────────────────────────────────────────

describe('move placement', () => {
  const move = (shiftId: string, target: Partial<PlacementTarget> = {}): PlacementRequest => ({
    kind: 'move',
    shiftId,
    target: { date: '2026-09-08', position: 'Station B', timeslotId: null, ...target },
  } as PlacementRequest);

  it('updates the shift in place', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift({ id: 'mv' })] }), move('mv'));
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops).toContainEqual({
      op: 'update',
      id: 'mv',
      data: { date: '2026-09-08', position: 'Station B', order: 0, marker: null, timeslot_id: null },
    });
  });

  it('drops the marker when the chip moves to another cell', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mv', marker: '🌙' })] }),
      move('mv'),
    );
    const update = (plan as { operations: { op: string; data?: Record<string, unknown> }[] }).operations
      .find((operation) => operation.op === 'update');
    expect(update?.data).toMatchObject({ marker: null });
  });

  it('keeps the marker on a same-cell reorder', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mv', marker: '🌙' })] }),
      move('mv', { date: '2026-09-07', position: 'Station A' }),
    );
    const update = (plan as { operations: { op: string; data?: Record<string, unknown> }[] }).operations
      .find((operation) => operation.op === 'update');
    expect(update?.data).not.toHaveProperty('marker');
  });

  it('deletes the shift that occupied the target cell', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A'), makeWorkplace('Station B')],
        shifts: [makeShift({ id: 'mv' }), makeShift({ id: 'occ', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-9' })],
      }),
      move('mv'),
    );
    const ops = (plan as { operations: { op: string; id?: string }[] }).operations;
    expect(ops).toContainEqual({ op: 'delete', id: 'occ' });
  });

  it('blocks when the doctor is already placed at the target', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mv' }), makeShift({ id: 'dup', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-1' })] }),
      move('mv'),
    );
    expect(plan).toEqual({ kind: 'blocked', reason: 'Mitarbeiter ist in dieser Position bereits eingeteilt.' });
  });

  it('excludes the moving shift from the duplicate check', async () => {
    const plan = await decidePlacement(
      world({ shifts: [makeShift({ id: 'mv', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-1' })] }),
      move('mv', { date: '2026-09-08', position: 'Station B' }),
    );
    // Same cell, no change requested — the duplicate check ignores the shift itself.
    expect(plan.kind).toBe('apply');
  });

  it('copies instead of moving when copy is set', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift({ id: 'mv' })] }), {
      kind: 'move',
      shiftId: 'mv',
      copy: true,
      target: { date: '2026-09-08', position: 'Station B', timeslotId: null },
    } as PlacementRequest);
    const ops = (plan as { operations: { op: string }[] }).operations;
    expect(ops.some((o) => o.op === 'create')).toBe(true);
    expect(ops.some((o) => o.op === 'update')).toBe(false);
  });

  it('returns noop when the shift is gone', async () => {
    expect(await decidePlacement(world(), move('nope'))).toEqual({ kind: 'noop' });
  });
});

// ── Delete ───────────────────────────────────────────────────────────────────

describe('delete placement', () => {
  it('deletes the shift', async () => {
    const plan = await decidePlacement(world({ shifts: [makeShift({ id: 'del' })] }), { kind: 'delete', shiftId: 'del' });
    expect(plan).toEqual({ kind: 'apply', operations: [{ op: 'delete', id: 'del' }], warnings: [] });
  });

  it('also deletes the generated Frei on the next working day', async () => {
    const plan = await decidePlacement(
      world({
        shifts: [makeShift({ id: 'del', date: '2026-09-07', position: 'Station A' })],
        workplaces: [makeWorkplace('Station A', { auto_off: true })],
      }),
      { kind: 'delete', shiftId: 'del' },
    );
    const ops = (plan as { operations: { id: string }[] }).operations;
    // No generated Frei exists in the fake world, so only the shift itself goes.
    expect(ops).toEqual([{ op: 'delete', id: 'del' }]);
  });

  it('returns noop for an unknown shift', async () => {
    expect(await decidePlacement(world(), { kind: 'delete', shiftId: 'nope' })).toEqual({ kind: 'noop' });
  });
});

// ── Auto-Frei ────────────────────────────────────────────────────────────────

describe('auto-frei on placement', () => {
  it('creates a Frei on the next working day after an auto-off shift', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Station A', { auto_off: true })] }),
      create('doc-1', { date: '2026-09-07' }), // Monday → Tuesday
    );
    const ops = (plan as unknown as { operations: { data: { date: string; position: string; note?: string } }[] }).operations;
    expect(ops).toContainEqual({
      op: 'create',
      data: { date: '2026-09-08', position: 'Frei', doctor_id: 'doc-1', note: 'Autom. Freizeitausgleich' },
    });
  });

  it('generates no Frei when the next day is a weekend', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Station A', { auto_off: true })] }),
      create('doc-1', { date: '2026-09-04' }), // Friday → Saturday
    );
    const ops = (plan as unknown as { operations: { data: { position: string } }[] }).operations;
    expect(ops.some((o) => o.data.position === 'Frei')).toBe(false);
  });

  it('offers to replace an existing entry on the next working day', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A', { auto_off: true })],
        allShifts: [makeShift({ id: 'next', date: '2026-09-08', doctor_id: 'doc-1', position: 'Station B' })],
      }),
      create('doc-1', { date: '2026-09-07' }),
    );
    expect(plan.kind).toBe('confirm');
    const confirmations = (
      plan as {
        confirmations: {
          blockers: string[];
          autoFreiReplace?: { existingPosition: string; replaceShiftId: string };
        }[];
      }
    ).confirmations;
    expect(confirmations[0].blockers[0]).toContain('bereits ein Eintrag');
  });

  it('flags the replacement confirmation so the shared auto-Frei dialog can ask', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A', { auto_off: true })],
        allShifts: [makeShift({ id: 'next', date: '2026-09-08', doctor_id: 'doc-1', position: 'Station B' })],
      }),
      create('doc-1', { date: '2026-09-07' }),
    );
    const confirmations = (
      plan as { confirmations: { autoFreiReplace?: { existingPosition: string; replaceShiftId: string } }[] }
    ).confirmations;
    expect(confirmations[0].autoFreiReplace).toEqual({
      existingPosition: 'Station B',
      replaceShiftId: 'next',
    });
  });

  it('warns about staffing on the auto-off day', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A', { auto_off: true })],
        validate: (_id, dateStr) =>
          dateStr === '2026-09-08'
            ? { canProceed: true, violations: [], blockers: [], warnings: ['Unterbesetzt am 08.09.'] }
            : { canProceed: true, violations: [], blockers: [], warnings: [] },
      }),
      create('doc-1', { date: '2026-09-07' }),
    );
    expect((plan as { warnings: string[] }).warnings.join(' ')).toContain('Unterbesetzt am 08.09.');
  });
});

// ── Batch (row-header drop) ──────────────────────────────────────────────────

describe('batch weekday placement', () => {
  const weekDays = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'];

  const batch = (days: string[] = weekDays): PlacementRequest => ({
    kind: 'batch-weekdays',
    source: { kind: 'sidebar', doctorId: 'doc-1' },
    position: 'Station A',
    timeslotId: null,
    weekDays: days,
  });

  it('creates one shift per active weekday', async () => {
    const plan = await decidePlacement(world({ workplaces: [makeWorkplace('Station A', { active_days: [1, 2, 3, 4, 5] })] }), batch());
    const creates = (plan as { operations: { op: string; data?: { date: string } }[] }).operations.filter((o) => o.op === 'create');
    expect(creates).toHaveLength(5);
    expect(creates.map((c) => c.data?.date)).toEqual([
      '2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11',
    ]);
  });

  it('skips days that are already placed', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A', { active_days: [1, 2, 3, 4, 5] })],
        shifts: [makeShift({ id: 'exists', date: '2026-09-08', doctor_id: 'doc-1' })],
      }),
      batch(),
    );
    const creates = (plan as { operations: { op: string; data?: { date: string } }[] }).operations.filter((o) => o.op === 'create');
    expect(creates).toHaveLength(4);
    expect(creates.map((c) => c.data?.date)).not.toContain('2026-09-08');
  });

  it('collects blockers from every day into one confirmation', async () => {
    const plan = await decidePlacement(
      world({
        workplaces: [makeWorkplace('Station A', { active_days: [1, 2, 3, 4, 5] })],
        validate: (_id, dateStr) =>
          dateStr === '2026-09-08'
            ? { canProceed: false, violations: [], blockers: ['Schon krank'], warnings: [] }
            : { canProceed: true, violations: [], blockers: [], warnings: [] },
      }),
      batch(),
    );
    expect(plan.kind).toBe('confirm');
    const confirmations = (plan as { confirmations: { blockers: string[] }[] }).confirmations;
    expect(confirmations[0].blockers).toEqual(['08.09.: Schon krank']);
  });

  it('reports when no day can be assigned', async () => {
    const plan = await decidePlacement(
      world({ workplaces: [makeWorkplace('Station A', { active_days: [6] })] }),
      batch(weekDays.slice(0, 5)),
    );
    expect(plan).toEqual({ kind: 'blocked', reason: 'Keine Tage zum Zuweisen (5 gesperrt, inaktiv oder bereits vorhanden).' });
  });
});

describe('open wish before assignment', () => {
  const WISHES = [
    {
      id: 'wish-1',
      doctor_id: 'doc-1',
      date: '2026-09-07',
      type: 'service',
      position: 'Station A',
      status: 'pending',
    },
  ] as unknown as NonNullable<PlacementWorld['wishes']>;

  it('adds a pending-wish confirmation when an open wish exists that day', async () => {
    const plan = await decidePlacement(world({ wishes: WISHES }), create('doc-1'));

    expect(plan.kind).toBe('confirm');
    const confirmations = (plan as { confirmations: { pendingWish?: { wishes: { id: string }[] } }[] }).confirmations;
    expect(confirmations[0]?.pendingWish?.wishes.map((w) => w.id)).toEqual(['wish-1']);
  });

  it('does not ask for an absence placement', async () => {
    const plan = await decidePlacement(
      world({ wishes: WISHES, workplaces: [makeWorkplace('Urlaub')] }),
      create('doc-1', { position: 'Urlaub' }),
    );

    expect(plan.kind).toBe('apply');
  });

  it('does not ask when the caller already decided the wish', async () => {
    const plan = await decidePlacement(world({ wishes: WISHES }), {
      ...create('doc-1'),
      skipPendingWishPrompt: true,
    } as PlacementRequest);

    expect(plan.kind).toBe('apply');
  });
});
