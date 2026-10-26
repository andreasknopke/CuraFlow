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

import { db } from '@/api/client';
import type { Doctor, ShiftEntry, WishRequest, Workplace, WorkplaceTimeslot } from '@/types';
import { trackDbChange } from '@/components/utils/dbTracker';
import { useShiftValidation } from '@/components/validation/useShiftValidation';
import { useOverrideValidation } from '@/components/validation/useOverrideValidation';
import { resolvePlacement } from '@/components/validation/placement/placementDecision';
import { isWishOnDate } from '@/utils/wishRange';
import { planAutoFreiPlacement } from '@/utils/autoFrei';
import { decideTimeslotPrompt } from '@/utils/serviceStaffingTimeslot';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';
import {
  applyTimeslotSelectionToCreateData,
  applyTimeslotSelectionToUpdateData,
} from './scheduleBoardHelpers';
import { buildPoolTimeslotOptions, type PoolTimeslotOption } from './poolTimeslotOptions';

/** Sentinel used by the pickers to express "remove the assignment". */
export const DELETE_ASSIGNMENT = 'DELETE';

/** Auto-generated Frei entries are recognised by this note (see utils/autoFrei). */
const AUTO_FREI_POSITION = 'Frei';
const AUTO_FREI_NOTE = 'Autom. Freizeitausgleich';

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
}: UseShiftAssignmentOptions): UseShiftAssignmentReturn {
  const queryClient = useQueryClient();
  const [timeslotDialog, setTimeslotDialog] = useState<TimeslotDialogState>(CLOSED_TIMESLOT_DIALOG);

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
   * Approves a matching pending service wish in the background. Deliberately
   * detached from the main write: a failed wish update must not roll back the
   * assignment the user just made.
   */
  const approveMatchingWishSafe = useCallback(
    (shiftLike: { doctor_id?: string | null; date?: string; position?: string }) => {
      const dateStr = shiftLike.date;
      if (!shiftLike.doctor_id || !dateStr) return;
      const matchingWish = wishes.find(
        (wish) =>
          wish.doctor_id === shiftLike.doctor_id
          && isWishOnDate(wish, dateStr)
          && wish.type === 'service'
          && wish.status === 'pending'
          && (!wish.position || wish.position === shiftLike.position),
      );
      if (!matchingWish) return;

      db.WishRequest.update(matchingWish.id, {
        status: 'approved',
        user_viewed: false,
        admin_comment: 'Automatisch genehmigt durch Diensteinteilung',
      })
        .then(() => queryClient.invalidateQueries({ queryKey: ['wishes'] }))
        .catch((error: unknown) => {
          console.error('[ShiftAssignment] Wunsch-Auto-Genehmigung fehlgeschlagen:', error);
          toast.warning(
            'Dienst wurde gespeichert, aber der zugehörige Wunsch konnte nicht automatisch genehmigt werden. Bitte manuell prüfen.',
          );
        });
    },
    [queryClient, wishes],
  );

  const createShiftMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => db.ShiftEntry.create(data),
    onSuccess: (created, data) => {
      trackDbChange();
      patchShiftList((list) => (created?.id ? [...list, created] : list));
      approveMatchingWishSafe(data);
    },
    onError: (error) => { reportError('Dienst eintragen', error); },
  });

  const updateShiftMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      db.ShiftEntry.update(id, data),
    onSuccess: (updated, { id, data }) => {
      trackDbChange();
      patchShiftList((list) =>
        list.map((shift) => {
          if (shift.id !== id) return shift;
          const merged = updated && updated.id ? updated : { ...shift, ...data };
          return { ...shift, ...merged };
        }),
      );
      const previous = shifts.find((shift) => shift.id === id);
      approveMatchingWishSafe({
        doctor_id: asString(data.doctor_id) ?? previous?.doctor_id,
        date: previous?.date,
        position: asString(data.position) ?? previous?.position,
      });
    },
    onError: (error) => { reportError('Dienst aktualisieren', error); },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (id: string) => db.ShiftEntry.delete(id),
    onSuccess: (_deleted, id) => {
      trackDbChange();
      patchShiftList((list) => list.filter((shift) => shift.id !== id));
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
    (doctorId: string, dateStr: string, position: string) => {
      const plan = planAutoFreiPlacement({
        doctorId,
        dateStr,
        position,
        shifts,
        workplaces,
        isPublicHoliday,
      });
      if (plan.kind === 'cleanup') {
        deleteShiftMutation.mutate(plan.shift.id);
      }
    },
    [deleteShiftMutation, isPublicHoliday, shifts, workplaces],
  );

  /**
   * Books the Frei on the next working day for auto-off services. Mirrors the
   * Dienstbesetzung behaviour, including the confirmation prompt when the next
   * day already holds another entry.
   */
  const applyAutoFrei = useCallback(
    (doctorId: string, dateStr: string, position: string) => {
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
        createShiftMutation.mutate({
          date: plan.date,
          position: AUTO_FREI_POSITION,
          doctor_id: doctorId,
          note: AUTO_FREI_NOTE,
        });
        return;
      }
      if (existing.position === AUTO_FREI_POSITION) return;

      const confirmed = window.confirm(
        `Für den Folgetag (${formatDay(plan.date)}) existiert bereits ein Eintrag "${existing.position}". Soll dieser durch "Frei" ersetzt werden?`,
      );
      if (!confirmed) return;
      updateShiftMutation.mutate({
        id: existing.id,
        data: { position: AUTO_FREI_POSITION, note: AUTO_FREI_NOTE },
      });
    },
    [createShiftMutation, isPublicHoliday, shifts, updateShiftMutation, workplaces],
  );

  /** Writes the placement after every check has passed. */
  const executeAssignment = useCallback(
    ({ date, position, doctorId, replaceShiftId }: AssignShiftInput, timeslotSelection: unknown) => {
      const onSuccess = () => { applyAutoFrei(doctorId, date, position); };

      if (replaceShiftId) {
        updateShiftMutation.mutate(
          {
            id: replaceShiftId,
            data: applyTimeslotSelectionToUpdateData({ position, doctor_id: doctorId }, timeslotSelection),
          },
          { onSuccess },
        );
        return;
      }

      createShiftMutation.mutate(
        applyTimeslotSelectionToCreateData(
          { date, position, doctor_id: doctorId },
          timeslotSelection,
        ),
        { onSuccess },
      );
    },
    [applyAutoFrei, createShiftMutation, updateShiftMutation],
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
                executeAssignment(input, timeslotSelection);
                return;
              }
              if (removeUnavailable && decision.removableAbsence) {
                await deleteShiftMutation.mutateAsync(decision.removableAbsence.shiftId);
              }
              if (decision.rotationShiftId) {
                deleteShiftMutation.mutate(decision.rotationShiftId);
              }
              executeAssignment(input, timeslotSelection);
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
            onConfirm: () => { executeAssignment(input, timeslotSelection); },
          });
          if (!confirmed) return;
          return;
        }

        executeAssignment(input, timeslotSelection);
      };

      const available = timeslotsFor(position, date);
      // A replaced entry keeps its place on the day, so the Zeitfenster prompt
      // only applies when a new row is created.
      const decision = decideTimeslotPrompt(!replaceShiftId, available);

      if (decision.kind === 'none') {
        void runValidation(null);
        return;
      }
      if (decision.kind === 'preset') {
        void runValidation(decision.timeslotId);
        return;
      }

      setTimeslotDialog({
        open: true,
        description: `${position} · ${formatDay(date)}`,
        options: buildPoolTimeslotOptions(available),
        onResolved: (selection) => { void runValidation(selection); },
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
      if (shift.doctor_id) {
        cleanupAutoFrei(shift.doctor_id, shift.date, shift.position);
      }
      deleteShiftMutation.mutate(shiftId);
    },
    [canEdit, cleanupAutoFrei, deleteShiftMutation, shifts],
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
  };
}
