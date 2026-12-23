/**
 * CuraFlow — shared "place a shift" pipeline.
 *
 * Dienstbesetzung and Mitarbeiterplan expose the same write operation from
 * different angles: the Dienstbesetzung picks *who* occupies a service/day,
 * the Mitarbeiterplan picks *which service* an employee works on a day. Both
 * must run the identical pipeline — validation, override dialog, Zeitfenster
 * prompt, auto-Frei on the next working day, and wish auto-approval. Keeping
 * one implementation here means a rule change reaches both views.
 *
 * The hook owns the mutations and the dialog state; the page only renders the
 * dialogs and passes the current shift list in.
 *
 * @module components/schedule/useShiftAssignment
 */

import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';

import { planDb } from '@/api/client';
import type { Doctor, PlanType, ShiftEntry, SystemSetting, WishRequest, Workplace, WorkplaceTimeslot } from '@/types';
import { trackDbChange } from '@/components/utils/dbTracker';
import { useShiftValidation } from '@/components/validation/useShiftValidation';
import { useOverrideValidation } from '@/components/validation/useOverrideValidation';
import { resolvePlacement } from '@/components/validation/placement/placementDecision';
import { planAutoFreiPlacement } from '@/utils/autoFrei';
import { isWishOnDate } from '@/utils/wishRange';
import { decideTimeslotPrompt } from '@/utils/serviceStaffingTimeslot';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';
import { useShiftUndoJournal } from '@/hooks/useShiftUndoJournal';
import {
  AUTO_FREI_NOTE,
  AUTO_FREI_POSITION,
  findAutoFreiReplaceRequest,
  type AutoFreiReplaceDecision,
} from './autoFreiReplace';
import { useAutoFreiReplace } from './useAutoFreiReplace';
import {
  applyTimeslotSelectionToCreateData,
  applyTimeslotSelectionToUpdateData,
} from './scheduleBoardHelpers';
import { buildPoolTimeslotOptions, type PoolTimeslotOption } from './poolTimeslotOptions';
import { invalidatePlanReleaseQueries } from '@/utils/planReleaseInvalidation';

/** Sentinel used by the pickers to express "remove the assignment". */
export const DELETE_ASSIGNMENT = 'DELETE';

/** Auto-generated Frei entries are recognised by this note (see utils/autoFrei). */

export interface AssignShiftInput {
  /** ISO day, `yyyy-MM-dd`. */
  date: string;
  /** Workplace name, which is what ShiftEntry.position stores. */
  position: string;
  /** Employee to place. */
  doctorId: string;
  /**
   * Existing entry this placement replaces, e.g. the Mitarbeiterplan
   * "Ändern" action. The row is updated instead of a second one created, and
   * the entry itself is excluded from the validation checks.
   */
  replaceShiftId?: string;
}

export interface TimeslotDialogState {
  open: boolean;
  description: string;
  options: PoolTimeslotOption[];
  onResolved: ((selection: unknown) => void) | null;
}

export interface UseShiftAssignmentOptions {
  /** Shifts currently loaded for the visible range (source of truth for checks). */
  shifts: ShiftEntry[];
  /** Employees, used to name the affected person in the override dialog. */
  doctors?: Doctor[];
  /** Cache key of that shift list, so writes can patch it immediately. */
  shiftsQueryKey: QueryKey;
  workplaces: Workplace[];
  timeslots: WorkplaceTimeslot[];
  wishes?: WishRequest[];
  /** Public holidays for the auto-Frei "next working day" check. */
  isPublicHoliday?: (date: Date) => unknown;
  /** Whether the current user may write. */
  canEdit: boolean;
  user?: { id?: string; email?: string; name?: string } | null;
  /** Tenant settings — only the auto-Frei auto-replace switch is read. */
  systemSettings?: readonly SystemSetting[];
  /** Plan domain used for dedicated plan-entry routes and release history. */
  planType?: PlanType;
}

export interface UseShiftAssignmentReturn {
  assignShift: (input: AssignShiftInput) => void;
  removeShift: (shiftId: string) => void;
  isSaving: boolean;
  timeslotDialog: TimeslotDialogState;
  closeTimeslotDialog: () => void;
  applyTimeslotSelection: (selection: unknown) => void;
  overrideDialog: ReturnType<typeof useOverrideValidation>['overrideDialog'];
  confirmOverride: ReturnType<typeof useOverrideValidation>['confirmOverride'];
  cancelOverride: ReturnType<typeof useOverrideValidation>['cancelOverride'];
  setOverrideDialogOpen: ReturnType<typeof useOverrideValidation>['setOverrideDialogOpen'];
  /** "Schritt zurück" over the last user actions, including their side effects. */
  undo: () => Promise<void>;
  canUndo: boolean;
  isUndoing: boolean;
  /** Spread into `<AutoFreiReplaceDialog>`. */
  autoFreiDialogProps: ReturnType<typeof useAutoFreiReplace>['dialogProps'];
}

const CLOSED_TIMESLOT_DIALOG: TimeslotDialogState = {
  open: false,
  description: '',
  options: [],
  onResolved: null,
};

const formatDay = (dateStr: string): string =>
  format(new Date(`${dateStr}T00:00:00`), 'dd.MM.yyyy', { locale: de });

/** Narrows a record value that may be absent or of another type. */
const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/**
 * The Zeitfenster dialog reports either a bare slot id or an edited window.
 * Only the id matters for validation here.
 */
const selectionTimeslotId = (selection: unknown): string | null => {
  if (typeof selection === 'string') return selection;
  if (selection && typeof selection === 'object' && 'timeslotId' in selection) {
    return asString(selection.timeslotId) ?? null;
  }
  return null;
};

/** Names of related employees from a cross-tenant conflict response. */
const relatedEmployeeName = (conflict: unknown): string => {
  if (conflict && typeof conflict === 'object' && 'related_employee_name' in conflict) {
    return asString(conflict.related_employee_name) ?? '';
  }
  return '';
};

/**
 * Wires the shift mutations, validation and dialogs for one shift list.
 *
 * Callers render `<TimeslotSelectionDialog>` and `<OverrideConfirmDialog>` with
 * the state returned here — the hook never renders UI itself.
 */
export function useShiftAssignment({
  shifts,
  doctors = [],
  shiftsQueryKey,
  workplaces,
  timeslots,
  wishes = [],
  isPublicHoliday,
  canEdit,
  user,
  systemSettings = [],
  planType = 'schedule',
}: UseShiftAssignmentOptions): UseShiftAssignmentReturn {
  const queryClient = useQueryClient();
  const shiftClient = planType === 'schedule' ? planDb.schedule.ShiftEntry : planDb.serviceStaffing.ShiftEntry;
  const [timeslotDialog, setTimeslotDialog] = useState<TimeslotDialogState>(CLOSED_TIMESLOT_DIALOG);
  const undoJournal = useShiftUndoJournal({ queryKey: shiftsQueryKey, planType });
  const autoFreiReplace = useAutoFreiReplace({ settings: systemSettings });

  const { validate, checkCrossTenantConflicts } = useShiftValidation(shifts, {
    workplaces,
    timeslots,
    isPublicHolidayDate: (dateStr: string) => {
      try {
        return Boolean(isPublicHoliday?.(new Date(`${dateStr}T00:00:00`)));
      } catch {
        return undefined;
      }
    },
  });

  const {
    overrideDialog,
    requestOverride,
    confirmOverride,
    cancelOverride,
    setOverrideDialogOpen,
  } = useOverrideValidation({ user: user ?? undefined, doctors });

  /**
   * Patch the cached list instead of invalidating it: a refetch would reload up
   * to 5,000 rows for a single cell edit. The realtime listener reconciles the
   * cache with the server afterwards.
   */
  const patchShiftList = useCallback(
    (updater: (list: ShiftEntry[]) => ShiftEntry[]) => {
      queryClient.setQueryData<ShiftEntry[]>(shiftsQueryKey, (old) =>
        updater(Array.isArray(old) ? old : []),
      );
    },
    [queryClient, shiftsQueryKey],
  );

  const reportError = useCallback((action: string, error: unknown) => {
    const detail = error instanceof Error && error.message ? `: ${error.message}` : '';
    console.error(`[ShiftAssignment] ${action} fehlgeschlagen:`, error);
    toast.error(`${action} fehlgeschlagen${detail}. Die Daten werden neu geladen.`, {
      description: 'Falls das Problem wiederholt auftritt, bitte einen Administrator informieren.',
    });
    void queryClient.invalidateQueries({ queryKey: ['shifts'] });
    void queryClient.invalidateQueries({ queryKey: ['wishes'] });
  }, [queryClient]);

  /**
   * A planned shift decides the day's open wishes. That rule lives on the
   * server (`server/utils/wishPlanSync.ts`) so all three plan views share it;
   * the client only refreshes afterwards — and only when the employee actually
   * had a pending wish that day. A blanket refetch reloads every wish of the
   * visible range for each cell edit.
   */
  const refreshWishesAfterWrite = useCallback((doctorId: string, dateStr: string) => {
    const affected = wishes.some(
      (wish) => wish.doctor_id === doctorId
        && wish.status === 'pending'
        && isWishOnDate(wish, dateStr),
    );
    if (affected) void queryClient.invalidateQueries({ queryKey: ['wishes'] });
  }, [queryClient, wishes]);

  const createShiftMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => shiftClient.create(data),
    onSuccess: (created, variables) => {
      trackDbChange();
      void invalidatePlanReleaseQueries(queryClient);
      patchShiftList((list) => (created?.id ? [...list, created] : list));
      undoJournal.recordCreated(created);
      refreshWishesAfterWrite(
        asString(created?.doctor_id) ?? asString(variables.doctor_id) ?? '',
        asString(created?.date) ?? asString(variables.date) ?? '',
      );
    },
    onError: (error) => { reportError('Dienst eintragen', error); },
  });

  const updateShiftMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      shiftClient.update(id, data),
    // Capture the row before the write so "Schritt zurück" can restore it.
    onMutate: ({ id }: { id: string; data: Record<string, unknown> }) =>
      ({ previous: shifts.find((shift) => shift.id === id) }),
    onSuccess: (updated, { id, data }, context) => {
      trackDbChange();
      void invalidatePlanReleaseQueries(queryClient);
      const previous = shifts.find((shift) => shift.id === id);
      patchShiftList((list) =>
        list.map((shift) => {
          if (shift.id !== id) return shift;
          const merged = updated && updated.id ? updated : { ...shift, ...data };
          return { ...shift, ...merged };
        }),
      );
      undoJournal.recordUpdated(id, context?.previous ?? previous);
      refreshWishesAfterWrite(
        asString(updated?.doctor_id) ?? asString(data.doctor_id) ?? previous?.doctor_id ?? '',
        asString(updated?.date) ?? asString(data.date) ?? previous?.date ?? '',
      );
    },
    onError: (error) => { reportError('Dienst aktualisieren', error); },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (id: string) => shiftClient.delete(id),
    onMutate: (id: string) => ({ previous: shifts.find((shift) => shift.id === id) }),
    onSuccess: (_deleted, id, context) => {
      trackDbChange();
      void invalidatePlanReleaseQueries(queryClient);
      patchShiftList((list) => list.filter((shift) => shift.id !== id));
      undoJournal.recordDeleted(context?.previous);
    },
    onError: (error) => { reportError('Dienst entfernen', error); },
  });

  const timeslotsByWorkplaceId = useMemo(() => {
    const map = new Map<string, WorkplaceTimeslot[]>();
    for (const timeslot of timeslots) {
      const list = map.get(timeslot.workplace_id) ?? [];
      list.push(timeslot);
      map.set(timeslot.workplace_id, list);
    }
    for (const [key, list] of map) {
      map.set(key, [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
    }
    return map;
  }, [timeslots]);

  /** Zeitfenster of a service on a concrete day (weekday/holiday aware). */
  const timeslotsFor = useCallback(
    (position: string, dateStr: string): WorkplaceTimeslot[] => {
      const workplace = workplaces.find((entry) => entry.name === position);
      if (!workplace?.timeslots_enabled) return [];

      let holiday: boolean | undefined;
      try {
        holiday = isPublicHoliday ? Boolean(isPublicHoliday(new Date(`${dateStr}T00:00:00`))) : undefined;
      } catch {
        holiday = undefined;
      }
      return selectTimeslotsForDate(timeslotsByWorkplaceId.get(workplace.id) ?? [], dateStr, {
        isHoliday: holiday,
      });
    },
    [isPublicHoliday, timeslotsByWorkplaceId, workplaces],
  );

  /** Removes the auto-generated Frei that belonged to a replaced/removed shift. */
  const cleanupAutoFrei = useCallback(
    async (doctorId: string, dateStr: string, position: string) => {
      const plan = planAutoFreiPlacement({
        doctorId,
        dateStr,
        position,
        shifts,
        workplaces,
        isPublicHoliday,
      });
      if (plan.kind === 'cleanup') {
        // A failed cleanup must not block the primary write.
        await deleteShiftMutation.mutateAsync(plan.shift.id).catch(() => undefined);
      }
    },
    [deleteShiftMutation, isPublicHoliday, shifts, workplaces],
  );

  /**
   * Books the Frei on the next working day for auto-off services. Whether an
   * occupied day may be replaced was already answered before the write
   * (`decideAutoFreiReplace`), so this only applies the outcome.
   */
  const applyAutoFrei = useCallback(
    async (
      doctorId: string,
      dateStr: string,
      position: string,
      decision: AutoFreiReplaceDecision,
    ) => {
      if (!decision.proceed) return;

      const plan = planAutoFreiPlacement({
        doctorId,
        dateStr,
        position,
        shifts,
        workplaces,
        isPublicHoliday,
      });
      if (plan.kind !== 'create') return;

      const existing = shifts.find(
        (shift) => shift.date === plan.date && shift.doctor_id === doctorId,
      );
      if (!existing) {
        await createShiftMutation.mutateAsync({
          date: plan.date,
          position: AUTO_FREI_POSITION,
          doctor_id: doctorId,
          note: AUTO_FREI_NOTE,
        });
        return;
      }
      if (existing.position === AUTO_FREI_POSITION || !decision.replace) return;
      await updateShiftMutation.mutateAsync({
        id: existing.id,
        data: { position: AUTO_FREI_POSITION, note: AUTO_FREI_NOTE },
      });
    },
    [createShiftMutation, isPublicHoliday, shifts, updateShiftMutation, workplaces],
  );

  /**
   * Writes the placement. The auto-Frei question is asked *before* the first
   * write, so "Abbrechen" leaves the plan untouched — every view gets that
   * ordering from here.
   */
  const executeAssignment = useCallback(
    async ({ date, position, doctorId, replaceShiftId }: AssignShiftInput, timeslotSelection: unknown) => {
      const conflict = findAutoFreiReplaceRequest({
        doctorId,
        dateStr: date,
        position,
        shifts,
        workplaces,
        isPublicHoliday,
      });
      const decision = await autoFreiReplace.decide(conflict);
      if (!decision.proceed) return;

      if (replaceShiftId) {
        await updateShiftMutation.mutateAsync({
          id: replaceShiftId,
          data: applyTimeslotSelectionToUpdateData({ position, doctor_id: doctorId }, timeslotSelection),
        });
        await applyAutoFrei(doctorId, date, position, decision);
        return;
      }

      await createShiftMutation.mutateAsync(
        applyTimeslotSelectionToCreateData(
          { date, position, doctor_id: doctorId },
          timeslotSelection,
        ),
      );
      await applyAutoFrei(doctorId, date, position, decision);
    },
    [applyAutoFrei, autoFreiReplace, createShiftMutation, isPublicHoliday, shifts, updateShiftMutation, workplaces],
  );

  const assignShift = useCallback(
    (input: AssignShiftInput) => {
      if (!canEdit) {
        toast.error('Ihnen fehlt die Berechtigung "Dienstplan bearbeiten"');
        return;
      }

      const { date, position, doctorId, replaceShiftId } = input;
      const alreadyAssigned = shifts.some(
        (shift) => shift.id !== replaceShiftId
          && shift.date === date && shift.position === position && shift.doctor_id === doctorId,
      );
      if (alreadyAssigned) {
        toast.info('Diese Person ist an diesem Tag bereits für diesen Dienst eingeteilt.');
        return;
      }

      const runValidation = async (timeslotSelection: unknown) => {
        const timeslotId = selectionTimeslotId(timeslotSelection);

        const verdict = validate(doctorId, date, position, { timeslotId, excludeShiftId: replaceShiftId });

        if (verdict.blockers.length > 0) {
          const decision = resolvePlacement(verdict, {
            doctorId,
            dateStr: date,
            doctors,
            allShifts: shifts,
            workplaces,
          });

          const { confirmed } = await requestOverride({
            blockers: decision.action === 'override' ? decision.blockers : verdict.blockers,
            warnings: verdict.warnings,
            doctorId,
            doctorName: decision.action === 'override' ? decision.doctorName : undefined,
            date: formatDay(date),
            position,
            unavailableConflict:
              decision.action === 'override' ? Boolean(decision.removableAbsence) : false,
            trainingSupervisor:
              decision.action === 'override' ? decision.supervisorName : undefined,
            onConfirm: async (removeUnavailable?: boolean) => {
              if (decision.action !== 'override') {
                await executeAssignment(input, timeslotSelection);
                return;
              }
              if (removeUnavailable && decision.removableAbsence) {
                await deleteShiftMutation.mutateAsync(decision.removableAbsence.shiftId).catch(() => undefined);
              }
              if (decision.rotationShiftId) {
                await deleteShiftMutation.mutateAsync(decision.rotationShiftId).catch(() => undefined);
              }
              await executeAssignment(input, timeslotSelection);
            },
          });
          if (!confirmed) return;
          return;
        }

        if (verdict.warnings.length > 0) {
          toast.warning(verdict.warnings.join('\n'));
        }

        const crossConflicts = await checkCrossTenantConflicts(doctorId, date);
        if (crossConflicts.length > 0) {
          const names = [
            ...new Set(crossConflicts.map(relatedEmployeeName)),
          ]
            .filter(Boolean)
            .join(', ');
          const { confirmed } = await requestOverride({
            blockers: [
              `Dienstkonflikt (mandantenübergreifend): „${names}" hat eine Beziehung mit aktiviertem Dienstkonflikt und ist am selben Tag in einem anderen Mandanten ebenfalls für einen Dienst eingeteilt.`,
            ],
            warnings: [],
            doctorId,
            date: formatDay(date),
            position,
            onConfirm: async () => { await executeAssignment(input, timeslotSelection); },
          });
          if (!confirmed) return;
          return;
        }

        await executeAssignment(input, timeslotSelection);
      };

      // One user action = one undo group, whichever dialog it passed through.
      const runAction = (selection: unknown) => {
        void undoJournal.run(() => runValidation(selection));
      };

      const available = timeslotsFor(position, date);
      // A replaced entry keeps its place on the day, so the Zeitfenster prompt
      // only applies when a new row is created.
      const decision = decideTimeslotPrompt(!replaceShiftId, available);

      if (decision.kind === 'none') {
        runAction(null);
        return;
      }
      if (decision.kind === 'preset') {
        runAction(decision.timeslotId);
        return;
      }

      setTimeslotDialog({
        open: true,
        description: `${position} · ${formatDay(date)}`,
        options: buildPoolTimeslotOptions(available),
        onResolved: runAction,
      });
    },
    [
      canEdit,
      checkCrossTenantConflicts,
      deleteShiftMutation,
      doctors,
      executeAssignment,
      requestOverride,
      shifts,
      timeslotsFor,
      undoJournal,
      validate,
      workplaces,
    ],
  );

  const removeShift = useCallback(
    (shiftId: string) => {
      if (!canEdit) {
        toast.error('Ihnen fehlt die Berechtigung "Dienstplan bearbeiten"');
        return;
      }
      const shift = shifts.find((entry) => entry.id === shiftId);
      if (!shift) return;
      void undoJournal.run(async () => {
        if (shift.doctor_id) {
          await cleanupAutoFrei(shift.doctor_id, shift.date, shift.position);
        }
        await deleteShiftMutation.mutateAsync(shiftId).catch(() => undefined);
      });
    },
    [canEdit, cleanupAutoFrei, deleteShiftMutation, shifts, undoJournal],
  );

  const closeTimeslotDialog = useCallback(() => { setTimeslotDialog(CLOSED_TIMESLOT_DIALOG); }, []);

  const applyTimeslotSelection = useCallback(
    (selection: unknown) => {
      // Close first, then continue: the validation chain may open the override
      // dialog, which must not stack on top of the Zeitfenster dialog. Reading
      // the callback outside the state updater keeps it side-effect free (React
      // may invoke updaters twice in StrictMode).
      const callback = timeslotDialog.onResolved;
      setTimeslotDialog(CLOSED_TIMESLOT_DIALOG);
      callback?.(selection);
    },
    [timeslotDialog.onResolved],
  );

  return {
    assignShift,
    removeShift,
    isSaving:
      createShiftMutation.isPending
      || updateShiftMutation.isPending
      || deleteShiftMutation.isPending,
    timeslotDialog,
    closeTimeslotDialog,
    applyTimeslotSelection,
    overrideDialog,
    confirmOverride,
    cancelOverride,
    setOverrideDialogOpen,
    undo: undoJournal.undo,
    canUndo: undoJournal.canUndo,
    isUndoing: undoJournal.isUndoing,
    autoFreiDialogProps: autoFreiReplace.dialogProps,
  };
}
