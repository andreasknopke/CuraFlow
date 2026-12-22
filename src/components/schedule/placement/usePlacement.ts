/**
 * Shift placement — the runtime half of the module.
 *
 * `decidePlacement` answers "what would this drop do?". `place` is the only
 * thing that answers it twice: it decides, asks the confirm port if the plan
 * says so, and then performs the writes exactly once. The board therefore stops
 * owning the write ordering, the undo entries and the "which delete happens
 * first" rules — those live here, next to the decision that produced them.
 *
 * The write adapter and the confirm port are injected, so the whole drop path
 * can be exercised without a drag library, a dialog or a database.
 *
 * @module schedule/placement/usePlacement
 */

import { useCallback } from 'react';
import { decidePlacement, placementCells } from './decide';
import type { PlacementCell, PlacementConfirmation, PlacementOperation, PlacementRequest, PlacementWorld } from './types';

/** What the caller may perform. The adapter owns the actual persistence. */
export interface PlacementWrites {
  /** Every plan creates in bulk, even a single shift — one code path, one undo entry. */
  createMany(data: Record<string, unknown>[]): Promise<void>;
  update(id: string, data: Record<string, unknown>): Promise<void>;
  remove(ids: string[]): Promise<void>;
  reorder(updates: { id: string; order: number; order_manual?: boolean }[]): Promise<void>;
  /**
   * Writes the answered wish statuses BEFORE the shift creates: the server
   * answers still-pending wishes automatically on create, so the explicit
   * choice has to land first.
   */
  updateWishes?(updates: { id: string; status: 'noted' | 'rejected' }[]): Promise<void>;
}

/**
 * The question the module asks before writing. It returns a decision; it never
 * invokes a callback and never renders a dialog.
 *
 * `skipOperationIds` lets an answer cancel a single planned write while the rest
 * of the plan proceeds — "Nein" on the auto-Frei question keeps the next day as
 * it is.
 */
export type ConfirmPort = (
  confirmation: PlacementConfirmation,
) => Promise<{
    proceed: boolean;
    removeAbsence?: boolean;
    skipOperationIds?: string[];
    /** Set for a pending-wish question: the status chosen for the open wishes. */
    wishDecision?: 'noted' | 'rejected';
  }>;

export type PlacementOutcome =
  | { status: 'applied'; operations: PlacementOperation[]; warnings: string[] }
  | { status: 'blocked'; reason: string }
  | { status: 'cancelled' }
  | { status: 'noop' };

export interface PlacementDeps {
  /** Built fresh per drop from the board's current queries. */
  getWorld: () => PlacementWorld;
  writes: PlacementWrites;
  confirm: ConfirmPort;
  /**
   * Claims the cells a drop touches. Every request is guarded, not only creates
   * — before this module, a second rapid drop onto the same cell could slip past
   * the lock because only the create path called it.
   */
  lockCells: (cells: PlacementCell[]) => boolean;
  /** Releases whatever `lockCells` claimed. Always called, even on failure. */
  unlockCells: (cells: PlacementCell[]) => void;
}

/** Entries the confirmation may authorize us to delete before applying. */
function preDeleteIds(confirmation: PlacementConfirmation, proceed: boolean, removeAbsence?: boolean): string[] {
  if (!proceed) return [];
  const ids: string[] = [];
  if (removeAbsence && confirmation.removableAbsenceShiftId) ids.push(confirmation.removableAbsenceShiftId);
  if (confirmation.rotationShiftId) ids.push(confirmation.rotationShiftId);
  return ids;
}

/** Runs the operations, batching deletes and creates into single round-trips. */
async function applyOperations(operations: PlacementOperation[], writes: PlacementWrites): Promise<void> {
  const deletes: string[] = [];
  const creates: Record<string, unknown>[] = [];

  for (const op of operations) {
    if (op.op === 'delete') {
      deletes.push(op.id);
    } else if (op.op === 'create') {
      creates.push(op.data);
    } else if (op.op === 'update') {
      await writes.update(op.id, op.data);
    } else {
      await writes.reorder(op.updates);
    }
  }

  if (deletes.length > 0) await writes.remove(deletes);
  if (creates.length > 0) await writes.createMany(creates);
}

/**
 * Runs one request end to end. Exported so the module's interface can be tested
 * without React: `usePlacement` is the thin hook that memoises this.
 */
export async function executePlacement(deps: PlacementDeps, request: PlacementRequest): Promise<PlacementOutcome> {
  const { getWorld, writes, confirm, lockCells, unlockCells } = deps;
  const world = getWorld();
  const cells = placementCells(world, request);
  if (cells.length > 0 && !lockCells(cells)) {
    return { status: 'blocked', reason: 'Diese Zelle wird gerade bearbeitet.' };
  }

  try {
    const plan = await decidePlacement(world, request);
    if (plan.kind === 'noop') return { status: 'noop' };
    if (plan.kind === 'blocked') return { status: 'blocked', reason: plan.reason };

    let operations = plan.operations;

    const wishUpdates = new Map<string, 'noted' | 'rejected'>();
    if (plan.kind === 'confirm') {
      const alreadyRemoved = new Set<string>();
      const skipped = new Set<string>();
      for (const confirmation of plan.confirmations) {
        const decision = await confirm(confirmation);
        if (!decision.proceed) return { status: 'cancelled' };
        for (const id of decision.skipOperationIds ?? []) skipped.add(id);
        if (confirmation.pendingWish && decision.wishDecision) {
          for (const wish of confirmation.pendingWish.wishes) {
            wishUpdates.set(wish.id, decision.wishDecision);
          }
        }
        const preDelete = preDeleteIds(confirmation, true, decision.removeAbsence);
        if (preDelete.length > 0) {
          await writes.remove(preDelete);
          for (const id of preDelete) alreadyRemoved.add(id);
        }
      }
      // The dialog may have deleted the blocking entry; drop it from the plan so
      // the same shift is never deleted twice. Only entries the user actually
      // authorized removal for may be dropped — declining to remove an absence
      // leaves it in the plan.
      operations = operations.filter((op) => {
        if (op.op === 'delete' && alreadyRemoved.has(op.id)) return false;
        if (skipped.size > 0 && 'id' in op && typeof op.id === 'string' && skipped.has(op.id)) return false;
        return true;
      });
    }

    if (wishUpdates.size > 0 && writes.updateWishes) {
      await writes.updateWishes(
        [...wishUpdates].map(([id, status]) => ({ id, status })),
      );
    }

    await applyOperations(operations, writes);
    return { status: 'applied', operations, warnings: plan.warnings };
  } finally {
    if (cells.length > 0) unlockCells(cells);
  }
}

export function usePlacement(deps: PlacementDeps) {
  const { getWorld, writes, confirm, lockCells, unlockCells } = deps;
  return useCallback(
    (request: PlacementRequest): Promise<PlacementOutcome> =>
      executePlacement({ getWorld, writes, confirm, lockCells, unlockCells }, request),
    [getWorld, writes, confirm, lockCells, unlockCells],
  );
}
