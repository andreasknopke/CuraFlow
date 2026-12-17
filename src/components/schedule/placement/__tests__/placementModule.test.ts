/**
 * Tests for the placement module's real interface: `executePlacement`.
 *
 * `decidePlacement` answers "what would this drop do?" — those rules are pinned
 * in decide.test.ts. This file pins the other half: that a plan is turned into
 * writes exactly once, in the right order, behind the cell lock, and that the
 * confirm port is the only thing that can authorize a pre-delete.
 *
 * The board is not involved. Fake writes record calls, a scripted confirm port
 * stands in for the override dialog, and the world is the same fake the decision
 * tests use. This is the test the drag path never had: `@hello-pangea/dnd` cannot
 * be driven in happy-dom, so the whole drop used to be verified only by hand.
 */
import { describe, expect, it, vi } from 'vitest';

import type { RuleViolation } from '@/components/validation/rules/ValidationRule';
import { executePlacement } from '../usePlacement';
import type { ConfirmPort, PlacementWrites } from '../usePlacement';
import type { PlacementCell, PlacementConfirmation, PlacementRequest, PlacementWorld } from '../types';

// ── Fakes ────────────────────────────────────────────────────────────────────

const makeShift = (over: Partial<PlacementWorld['shifts'][number]> = {}) =>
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

/** A violation for a fake verdict — only `ruleId`, `severity` and `message` are read. */
const violation = (ruleId: string, severity: 'blocker' | 'warning', message: string): RuleViolation => ({
  ruleId,
  severity,
  message,
  shiftIds: [],
});

const cell = (over: Partial<PlacementCell> = {}): PlacementCell => ({
  date: '2026-09-07',
  position: 'Station A',
  timeslotId: null,
  ...over,
});

const create = (target: Partial<PlacementCell> = {}, data?: Record<string, unknown>): PlacementRequest => ({
  kind: 'create',
  source: { kind: 'sidebar', doctorId: 'doc-1' },
  target: cell(target),
  ...(data ? { data } : {}),
});

/** The writes the module performs, as spies, so a test can assert on payload and count. */
function spies() {
  return {
    createMany: vi.fn(async (_data: Record<string, unknown>[]) => {}),
    update: vi.fn(async (_id: string, _data: Record<string, unknown>) => {}),
    remove: vi.fn(async (_ids: string[]) => {}),
    reorder: vi.fn(async (_updates: { id: string; order: number }[]) => {}),
    updateWishes: vi.fn(async (_updates: { id: string; status: 'noted' | 'rejected' }[]) => {}),
  };
}

function writesFrom(s: ReturnType<typeof spies>): PlacementWrites {
  return {
    createMany: s.createMany,
    update: s.update,
    remove: s.remove,
    reorder: s.reorder,
    updateWishes: s.updateWishes,
  };
}

/** A confirm port that answers a scripted sequence and records what it was asked. */
function confirmPort(
  ...answers: Array<{ proceed: boolean; removeAbsence?: boolean; wishDecision?: 'noted' | 'rejected' }>
) {
  const asked: PlacementConfirmation[] = [];
  const port: ConfirmPort = async (confirmation) => {
    asked.push(confirmation);
    return answers[asked.length - 1] ?? { proceed: true };
  };
  return { port, asked };
}

function deps(over: {
  world?: PlacementWorld;
  writes?: PlacementWrites;
  confirm?: ConfirmPort;
  locked?: boolean;
} = {}) {
  const s = spies();
  const lockCells = vi.fn((_cells: PlacementCell[]): boolean => over.locked ?? true);
  const unlockCells = vi.fn();
  return {
    spies: s,
    writes: over.writes ?? writesFrom(s),
    lockCells,
    unlockCells,
    getWorld: (): PlacementWorld => over.world ?? world(),
    confirm: over.confirm ?? (async () => ({ proceed: true })),
  };
}

/** The cells a `lockCells` spy claimed on its first call. */
function claimed(d: ReturnType<typeof deps>): PlacementCell[] {
  return d.lockCells.mock.calls[0]?.[0] ?? [];
}

// ── The lock ─────────────────────────────────────────────────────────────────

describe('placement module — cell lock', () => {
  it('refuses a drop whose cell is already claimed and writes nothing', async () => {
    const d = deps({ locked: false });
    const outcome = await executePlacement(d, create());

    expect(outcome).toEqual({ status: 'blocked', reason: 'Diese Zelle wird gerade bearbeitet.' });
    expect(d.spies.createMany).not.toHaveBeenCalled();
    // Nothing was claimed, so nothing may be released.
    expect(d.unlockCells).not.toHaveBeenCalled();
  });

  it('claims the target cell for the duration of the drop', async () => {
    const d = deps();
    await executePlacement(d, create());

    expect(d.lockCells).toHaveBeenCalledWith([cell()]);
    expect(d.unlockCells).toHaveBeenCalledWith([cell()]);
  });

  it('claims the source cell of a move, not only the target', async () => {
    const d = deps({
      world: world({ shifts: [makeShift({ id: 's-9', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-1' })] }),
    });
    await executePlacement(d, { kind: 'move', shiftId: 's-9', target: cell() });

    const cells = claimed(d);
    expect(cells).toContainEqual({ date: '2026-09-08', position: 'Station B', timeslotId: null });
    expect(cells).toContainEqual(cell());
  });

  it('claims every day of a weekday batch', async () => {
    const d = deps();
    await executePlacement(d, {
      kind: 'batch-weekdays',
      source: { kind: 'sidebar', doctorId: 'doc-1' },
      position: 'Station A',
      timeslotId: null,
      weekDays: ['2026-09-07', '2026-09-08', '2026-09-09'],
    });

    expect(claimed(d)).toHaveLength(3);
  });

  it('releases the lock when a write fails', async () => {
    const s = spies();
    s.createMany = vi.fn(async () => { throw new Error('db down'); });
    const d = deps({ writes: writesFrom(s) });

    await expect(executePlacement(d, create())).rejects.toThrow('db down');
    expect(d.unlockCells).toHaveBeenCalledWith([cell()]);
  });
});

// ── Applying a plan ──────────────────────────────────────────────────────────

describe('placement module — applying a plan', () => {
  it('applies a plain create as one bulk write', async () => {
    const outcome = await executePlacement(deps(), create());

    expect(outcome.status).toBe('applied');
    expect(outcome).toMatchObject({ operations: [{ op: 'create' }] });
  });

  it('writes the resolved timeslot window carried by the request', async () => {
    const d = deps();
    await executePlacement(d, create({}, { start_time: '07:00', end_time: '15:00' }));

    const data = (d.spies.createMany.mock.calls[0] ?? [])[0]?.[0];
    expect(data).toMatchObject({ start_time: '07:00', end_time: '15:00', doctor_id: 'doc-1', position: 'Station A' });
  });

  it('moves a shift as an update, not a delete plus create', async () => {
    const d = deps({
      world: world({ shifts: [makeShift({ id: 's-9', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-1' })] }),
    });
    const outcome = await executePlacement(d, { kind: 'move', shiftId: 's-9', target: cell() });

    expect(d.spies.update).toHaveBeenCalledWith('s-9', expect.objectContaining({ date: '2026-09-07', position: 'Station A' }));
    expect(d.spies.remove).not.toHaveBeenCalled();
    expect(outcome.status).toBe('applied');
  });

  it('copies a shift as a create and leaves the source alone', async () => {
    const d = deps({
      world: world({ shifts: [makeShift({ id: 's-9', date: '2026-09-08', position: 'Station B', doctor_id: 'doc-1' })] }),
    });
    await executePlacement(d, { kind: 'move', shiftId: 's-9', target: cell(), copy: true });

    expect(d.spies.update).not.toHaveBeenCalled();
    expect(d.spies.createMany).toHaveBeenCalled();
  });

  it('deletes a shift and its generated auto-frei in one round-trip', async () => {
    const d = deps({
      world: world({
        shifts: [
          makeShift({ id: 's-1', position: 'Station A', doctor_id: 'doc-1' }),
          makeShift({ id: 'frei-1', position: 'Frei', doctor_id: 'doc-1' }),
        ],
      }),
    });
    await executePlacement(d, { kind: 'delete', shiftId: 's-1' });

    expect(d.spies.remove).toHaveBeenCalledTimes(1);
    expect(d.spies.remove).toHaveBeenCalledWith(expect.arrayContaining(['s-1']));
  });

  it('reorders through the reorder write, never a delete', async () => {
    const d = deps();
    await executePlacement(d, { kind: 'reorder', updates: [{ id: 's-1', order: 0 }, { id: 's-2', order: 1 }] });

    expect(d.spies.reorder).toHaveBeenCalledWith([{ id: 's-1', order: 0 }, { id: 's-2', order: 1 }]);
    expect(d.spies.remove).not.toHaveBeenCalled();
  });

  it('reports a reorder with nothing to change as a noop', async () => {
    const outcome = await executePlacement(deps(), { kind: 'reorder', updates: [] });
    expect(outcome).toEqual({ status: 'noop' });
  });

  it('reports a delete of a shift that is gone as a noop', async () => {
    const d = deps();
    const outcome = await executePlacement(d, { kind: 'delete', shiftId: 'missing' });

    expect(outcome).toEqual({ status: 'noop' });
    expect(d.spies.remove).not.toHaveBeenCalled();
  });

  it('creates one shift per active weekday of a batch', async () => {
    const d = deps();
    const outcome = await executePlacement(d, {
      kind: 'batch-weekdays',
      source: { kind: 'sidebar', doctorId: 'doc-1' },
      position: 'Station A',
      timeslotId: null,
      weekDays: ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-12'],
    });

    expect(outcome.status).toBe('applied');
    expect(d.spies.createMany).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ date: '2026-09-07' }),
      expect.objectContaining({ date: '2026-09-08' }),
    ]));
  });

  it('surfaces the plan warnings with the applied outcome', async () => {
    const d = deps({
      world: world({
        validate: () => ({
          canProceed: true,
          violations: [violation('service_limits', 'warning', 'Wochenhöchstgrenze erreicht')],
          blockers: [],
          warnings: [],
        }),
      }),
    });
    const outcome = await executePlacement(d, create());

    expect(outcome.status).toBe('applied');
    expect(outcome).toMatchObject({ warnings: ['Wochenhöchstgrenze erreicht'] });
  });
});

// ── The confirm port ─────────────────────────────────────────────────────────

describe('placement module — pending wish before assignment', () => {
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

  it('asks about an open wish and writes the chosen status before creating the shift', async () => {
    const { port, asked } = confirmPort({ proceed: true, wishDecision: 'noted' });
    const d = deps({ world: world({ wishes: WISHES }), confirm: port });

    const outcome = await executePlacement(d, create());

    expect(asked).toHaveLength(1);
    expect(asked[0]?.pendingWish?.wishes).toEqual([
      { id: 'wish-1', type: 'service', position: 'Station A' },
    ]);
    expect(d.spies.updateWishes).toHaveBeenCalledWith([{ id: 'wish-1', status: 'noted' }]);
    expect(d.spies.updateWishes.mock.invocationCallOrder[0])
      .toBeLessThan(d.spies.createMany.mock.invocationCallOrder[0]);
    expect(outcome.status).toBe('applied');
  });

  it('writes rejected when the user rejects the wish', async () => {
    const { port } = confirmPort({ proceed: true, wishDecision: 'rejected' });
    const d = deps({ world: world({ wishes: WISHES }), confirm: port });

    await executePlacement(d, create());

    expect(d.spies.updateWishes).toHaveBeenCalledWith([{ id: 'wish-1', status: 'rejected' }]);
    expect(d.spies.createMany).toHaveBeenCalled();
  });

  it('writes neither shift nor wish when the user cancels', async () => {
    const { port } = confirmPort({ proceed: false });
    const d = deps({ world: world({ wishes: WISHES }), confirm: port });

    const outcome = await executePlacement(d, create());

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(d.spies.updateWishes).not.toHaveBeenCalled();
    expect(d.spies.createMany).not.toHaveBeenCalled();
  });

  it('skips the prompt when the caller already decided the wish', async () => {
    const confirm = vi.fn(async () => ({ proceed: true }));
    const d = deps({ world: world({ wishes: WISHES }), confirm });

    const outcome = await executePlacement(d, {
      ...(create() as Extract<PlacementRequest, { kind: 'create' }>),
      skipPendingWishPrompt: true,
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(outcome.status).toBe('applied');
  });
});

describe('placement module — confirm port', () => {
  const blockedWorld = (): PlacementWorld =>
    world({
      validate: () => ({ canProceed: false, violations: [], blockers: ['Schichtkonflikt'], warnings: [] }),
    });

  it('asks the port before writing when the verdict has blockers', async () => {
    const { port, asked } = confirmPort({ proceed: true });
    const d = deps({ world: blockedWorld(), confirm: port });

    const outcome = await executePlacement(d, create());

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ blockers: ['Schichtkonflikt'], doctorId: 'doc-1', position: 'Station A' });
    expect(outcome.status).toBe('applied');
  });

  it('writes nothing when the user dismisses the dialog', async () => {
    const { port } = confirmPort({ proceed: false });
    const d = deps({ world: blockedWorld(), confirm: port });

    const outcome = await executePlacement(d, create());

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(d.spies.createMany).not.toHaveBeenCalled();
    expect(d.unlockCells).toHaveBeenCalledWith([cell()]);
  });

  it('deletes the blocking absence only when the user opted to remove it', async () => {
    const { port } = confirmPort({ proceed: true, removeAbsence: true });
    const d = deps({
      world: world({
        shifts: [makeShift({ id: 'abs-1', position: 'Nicht verfügbar', doctor_id: 'doc-1' })],
        validate: () => ({
          canProceed: false,
          violations: [],
          blockers: ['Verfügbarkeit'],
          warnings: [],
          removableAbsence: { shiftId: 'abs-1', position: 'Nicht verfügbar' },
        }),
      }),
      confirm: port,
    });

    const outcome = await executePlacement(d, create());

    expect(outcome.status).toBe('applied');
    expect(d.spies.remove).toHaveBeenCalledWith(['abs-1']);
    // The pre-delete happened, so the plan must not delete the same shift twice.
    const ops = (outcome as { operations: { op: string; id?: string }[] }).operations;
    expect(ops.filter((op) => op.op === 'delete' && op.id === 'abs-1')).toHaveLength(0);
  });

  it('leaves the blocking absence untouched when the user declined to remove it', async () => {
    const { port } = confirmPort({ proceed: true, removeAbsence: false });
    const d = deps({
      world: world({
        shifts: [makeShift({ id: 'abs-1', position: 'Nicht verfügbar', doctor_id: 'doc-1' })],
        validate: () => ({
          canProceed: false,
          violations: [],
          blockers: ['Verfügbarkeit'],
          warnings: [],
          removableAbsence: { shiftId: 'abs-1', position: 'Nicht verfügbar' },
        }),
      }),
      confirm: port,
    });

    const outcome = await executePlacement(d, create());

    // Declining must not silently delete the entry the user wanted to keep.
    expect(d.spies.remove).not.toHaveBeenCalled();
    expect(outcome.status).toBe('applied');
  });

  it('asks once per confirmation of a batch and applies after the last yes', async () => {
    const { port, asked } = confirmPort({ proceed: true }, { proceed: true });
    const d = deps({
      world: world({
        validate: (_doctorId, dateStr) => ({
          canProceed: dateStr !== '2026-09-08',
          violations: [],
          blockers: dateStr === '2026-09-08' ? ['Konflikt'] : [],
          warnings: [],
        }),
      }),
      confirm: port,
    });

    const outcome = await executePlacement(d, {
      kind: 'batch-weekdays',
      source: { kind: 'sidebar', doctorId: 'doc-1' },
      position: 'Station A',
      timeslotId: null,
      weekDays: ['2026-09-07', '2026-09-08'],
    });

    expect(asked).toHaveLength(1);
    expect(outcome.status).toBe('applied');
  });

  it('stops a batch the moment the user says no', async () => {
    const { port } = confirmPort({ proceed: false });
    const d = deps({
      world: world({ validate: () => ({ canProceed: false, violations: [], blockers: ['Konflikt'], warnings: [] }) }),
      confirm: port,
    });

    const outcome = await executePlacement(d, {
      kind: 'batch-weekdays',
      source: { kind: 'sidebar', doctorId: 'doc-1' },
      position: 'Station A',
      timeslotId: null,
      weekDays: ['2026-09-07', '2026-09-08'],
    });

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(d.spies.createMany).not.toHaveBeenCalled();
  });

  it('never asks the port when the verdict proceeds', async () => {
    const confirm = vi.fn(async () => ({ proceed: true }));
    const d = deps({ confirm });
    await executePlacement(d, create());

    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks for a cross-tenant conflict even when the local verdict is clean', async () => {
    const { port, asked } = confirmPort({ proceed: true });
    const d = deps({
      world: world({ crossTenantConflicts: async () => [{ related_employee_name: 'Anna B.' }] }),
      confirm: port,
    });
    const outcome = await executePlacement(d, create());

    expect(asked[0]?.blockers[0]).toContain('Anna B.');
    expect(outcome.status).toBe('applied');
  });

  it('skips the cross-tenant question for absence positions', async () => {
    const crossTenantConflicts = vi.fn(async () => [{ related_employee_name: 'Anna B.' }]);
    const confirm = vi.fn(async () => ({ proceed: true }));
    const d = deps({ world: world({ crossTenantConflicts }), confirm });

    await executePlacement(d, create({ position: 'Krank' }));

    expect(crossTenantConflicts).not.toHaveBeenCalled();
  });
});
