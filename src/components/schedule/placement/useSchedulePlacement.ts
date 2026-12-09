/**
 * Shift placement — the board-side adapter.
 *
 * Binds the module's two ports to the things the board already has: the TanStack
 * mutations (which keep owning optimistic updates, undo entries, notifications
 * and wish auto-approval) and the override dialog. Everything the board used to
 * decide for itself — write ordering, which delete happens first, when to ask —
 * is decided inside `place`.
 *
 * `place` also owns the user-facing half of an outcome: a blocked plan or a
 * warning the plan carries becomes a toast, so no caller has to remember.
 *
 * @module schedule/placement/useSchedulePlacement
 */

import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import type { ShiftEntry, SystemSetting } from '@/types';
import { usePlacement, type ConfirmPort, type PlacementWrites, type PlacementOutcome } from './usePlacement';
import { useAutoFreiReplace } from '../useAutoFreiReplace';
import type { PlacementCell, PlacementRequest, PlacementWorld } from './types';

type Mutator<TArgs, TResult> = {
  mutateAsync(args: TArgs): Promise<TResult>;
};

export interface SchedulePlacementDeps {
  getWorld: () => PlacementWorld;
  createShifts: Mutator<Partial<ShiftEntry>[], ShiftEntry[]>;
  updateShift: Mutator<{ id: string; data: Partial<ShiftEntry> }, ShiftEntry>;
  bulkDelete: Mutator<string[], unknown>;
  /** Tenant settings — only the auto-Frei auto-replace switch is read. */
  systemSettings?: readonly SystemSetting[];
  /** Claims the cells for the duration of the drop. False means someone is there. */
  lockCells: (cells: PlacementCell[]) => boolean;
  unlockCells: (cells: PlacementCell[]) => void;
  requestOverride: (params: {
    blockers: string[];
    warnings: string[];
    doctorId: string;
    doctorName?: string;
    date: string;
    position: string;
    unavailableConflict?: boolean;
    trainingSupervisor?: string;
    onConfirm?: (removeUnavailable?: boolean) => void;
  }) => Promise<{ confirmed: boolean }>;
}

/** Turns an outcome into the message the user needs, if any. */
function report(outcome: PlacementOutcome): void {
  if (outcome.status === 'blocked') {
    toast.error(outcome.reason);
    return;
  }
  if (outcome.status === 'applied' && outcome.warnings.length > 0) {
    toast.warning(outcome.warnings.join('\n'));
  }
}

export function useSchedulePlacement(deps: SchedulePlacementDeps) {
  const writes = useMemo<PlacementWrites>(
    () => ({
      createMany: (data) => deps.createShifts.mutateAsync(data).then(() => undefined),
      update: (id, data) => deps.updateShift.mutateAsync({ id, data }).then(() => undefined),
      remove: (ids) => deps.bulkDelete.mutateAsync(ids).then(() => undefined),
      reorder: (updates) =>
        Promise.all(updates.map((u) => deps.updateShift.mutateAsync({
          id: u.id,
          // `order_manual` marks the cell as hand-ordered; omitted on plain
          // order rewrites so it is not clobbered accidentally.
          data: u.order_manual === undefined
            ? { order: u.order }
            : { order: u.order, order_manual: u.order_manual },
        }))).then(() => undefined),
    }),
    [deps.createShifts, deps.updateShift, deps.bulkDelete],
  );

  const autoFreiReplace = useAutoFreiReplace({ settings: deps.systemSettings });

  const confirm = useMemo<ConfirmPort>(
    () => async (confirmation) => {
      // The auto-Frei next-day question is the same one the Dienstbesetzung and
      // the Mitarbeiterplan ask, so it goes through the shared prompt instead of
      // the generic override dialog.
      if (confirmation.autoFreiReplace) {
        const decision = await autoFreiReplace.decide({
          date: confirmation.date,
          position: confirmation.autoFreiReplace.existingPosition,
        });
        if (!decision.proceed) return { proceed: false };
        return decision.replace
          ? { proceed: true }
          : { proceed: true, skipOperationIds: [confirmation.autoFreiReplace.replaceShiftId] };
      }

      let removeAbsence = false;
      const { confirmed } = await deps.requestOverride({
        blockers: confirmation.blockers,
        warnings: confirmation.warnings,
        doctorId: confirmation.doctorId,
        doctorName: confirmation.doctorName,
        date: confirmation.date,
        position: confirmation.position,
        unavailableConflict: Boolean(confirmation.removableAbsenceShiftId),
        trainingSupervisor: confirmation.supervisorName,
        onConfirm: (removeUnavailable) => {
          removeAbsence = Boolean(removeUnavailable);
        },
      });
      return { proceed: confirmed, removeAbsence };
    },
    [autoFreiReplace, deps.requestOverride],
  );

  const place = usePlacement({
    getWorld: deps.getWorld,
    writes,
    confirm,
    lockCells: deps.lockCells,
    unlockCells: deps.unlockCells,
  });

  const placeRequest = useCallback(
    async (request: PlacementRequest): Promise<PlacementOutcome> => {
      const outcome = await place(request);
      report(outcome);
      return outcome;
    },
    [place],
  );

  return {
    place: placeRequest,
    /** Render `<AutoFreiReplaceDialog {...autoFreiDialogProps} />` next to the board. */
    autoFreiDialogProps: autoFreiReplace.dialogProps,
  };
}
