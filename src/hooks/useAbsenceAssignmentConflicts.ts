/**
 * CuraFlow — Absence/assignment conflict reconciliation hook
 *
 * Loads the unresolved hard conflicts between central absences (written by the
 * nightly Tisoware import) and tenant shift assignments, and exposes the
 * actions the reconcile dialog needs: remove the conflicting assignment,
 * keep it (server-side acknowledgement so it never re-surfaces), or skip it
 * for now.
 *
 * Skipping is intentionally session-scoped ("jetzt nicht"): the conflict is
 * remembered only for the current login so it reappears next time until it is
 * actually resolved. Nothing is persisted — the live scan is the source of
 * truth, so a conflict that stops being a conflict (e.g. after a rule-matrix
 * change) never lingers. Keeping is persisted server-side in the tenant's
 * AbsenceConflictAck table.
 *
 * The tenant can switch the whole check off in the admin area
 * (`absence_conflicts_show_unavailable` SystemSetting). When it is off, the
 * query never runs and no dialog is shown.
 *
 * @module hooks/useAbsenceAssignmentConflicts
 */

import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, db } from '@/api/client';
import type { SystemSetting } from '@/types';

/** SystemSetting key: tenant opt-out for the post-login conflict check. */
const CONFLICT_CHECK_SETTING_KEY = 'absence_conflicts_show_unavailable';

/** One unresolved hard conflict, mirroring the backend scan shape. */
export interface AbsenceAssignmentConflict {
  doctorId: string;
  doctorName: string;
  employeeId: string;
  date: string;
  absencePosition: string;
  workplace: string;
  shiftId: string;
}

export interface UseAbsenceAssignmentConflictsResult {
  /** Conflicts still open this session (skipped ones removed). */
  conflicts: AbsenceAssignmentConflict[];
  /** The conflict currently being presented, or null when none remain. */
  current: AbsenceAssignmentConflict | null;
  /** Total conflicts found before skipping (for the progress indicator). */
  total: number;
  /** How many have been resolved or skipped this session. */
  handled: number;
  isLoading: boolean;
  isRemoving: boolean;
  isKeeping: boolean;
  /** Remove the assignment behind the given conflict (delete the ShiftEntry). */
  remove: (conflict: AbsenceAssignmentConflict) => void;
  /** Keep the assignment; acknowledged server-side so it never re-surfaces. */
  keep: (conflict: AbsenceAssignmentConflict) => void;
  /** Mark the conflict as "not now" for this session. */
  skip: (conflict: AbsenceAssignmentConflict) => void;
}

/** The api client returns `unknown`; narrow once at this single boundary. */
function asConflicts(value: unknown): AbsenceAssignmentConflict[] {
  if (value && typeof value === 'object' && 'data' in value) {
    const data = (value as Record<string, unknown>).data;
    if (Array.isArray(data)) return data as AbsenceAssignmentConflict[];
  }
  return [];
}

/**
 * @param enabled - true only for an authenticated admin with a resolved tenant.
 */
export function useAbsenceAssignmentConflicts(
  enabled: boolean
): UseAbsenceAssignmentConflictsResult {
  const queryClient = useQueryClient();
  const [skippedIds, setSkippedIds] = useState<Set<string>>(new Set());
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());

  // Shared cache key with the admin settings page. Wait for the setting to
  // settle so a disabled check never fires; while it loads (or on error) the
  // default applies and the check runs.
  const { data: systemSettings, isPending: settingsPending } = useQuery<SystemSetting[]>({
    queryKey: ['systemSettings'],
    queryFn: () => db.SystemSetting.list(),
    enabled,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const conflictChecksDisabled =
    systemSettings?.find((s) => s.key === CONFLICT_CHECK_SETTING_KEY)?.value === 'false';

  const { data, isLoading } = useQuery({
    queryKey: ['absenceAssignmentConflicts'],
    queryFn: async (): Promise<AbsenceAssignmentConflict[]> => {
      const result = await api.getAbsenceAssignmentConflicts();
      return asConflicts(result);
    },
    enabled: enabled && !settingsPending && !conflictChecksDisabled,
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  const allConflicts = useMemo(() => data ?? [], [data]);

  const conflicts = useMemo(
    () => allConflicts.filter((c) => !skippedIds.has(c.shiftId) && !resolvedIds.has(c.shiftId)),
    [allConflicts, skippedIds, resolvedIds]
  );

  const current = conflicts.length > 0 ? conflicts[0] : null;
  const handled = allConflicts.length - conflicts.length;

  const removeMutation = useMutation({
    mutationFn: (shiftId: string) => db.ShiftEntry.delete(shiftId),
    onSuccess: (_data, shiftId) => {
      setResolvedIds((prev) => {
        const next = new Set(prev);
        next.add(shiftId);
        return next;
      });
      // Drop the stale entry from the schedule cache so the board is correct
      // when the admin navigates to it.
      void queryClient.invalidateQueries({ queryKey: ['shifts'] });
    },
  });

  const keepMutation = useMutation({
    mutationFn: (conflict: AbsenceAssignmentConflict) =>
      api.acknowledgeAbsenceAssignmentConflict({
        doctorId: conflict.doctorId,
        date: conflict.date,
        absencePosition: conflict.absencePosition,
        workplace: conflict.workplace,
      }),
    onSuccess: (_data, conflict) => {
      setResolvedIds((prev) => {
        const next = new Set(prev);
        next.add(conflict.shiftId);
        return next;
      });
    },
  });

  const remove = useCallback(
    (conflict: AbsenceAssignmentConflict) => {
      removeMutation.mutate(conflict.shiftId);
    },
    [removeMutation]
  );

  const keep = useCallback(
    (conflict: AbsenceAssignmentConflict) => {
      keepMutation.mutate(conflict);
    },
    [keepMutation]
  );

  const skip = useCallback((conflict: AbsenceAssignmentConflict) => {
    setSkippedIds((prev) => {
      const next = new Set(prev);
      next.add(conflict.shiftId);
      return next;
    });
  }, []);

  return {
    conflicts,
    current,
    total: allConflicts.length,
    handled,
    isLoading,
    isRemoving: removeMutation.isPending,
    isKeeping: keepMutation.isPending,
    remove,
    keep,
    skip,
  };
}
