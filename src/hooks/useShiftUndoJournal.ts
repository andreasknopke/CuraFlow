/**
 * CuraFlow — Session-scoped undo journal for shift writes
 *
 * The Dienstbesetzung module writes more than one row per user action: the
 * assignment itself, the automatic "Frei" on the next day, and sometimes a
 * released rotation or absence. Undo therefore has to restore a *group* of
 * rows, not a single shift.
 *
 * The journal records the inverse of every write between `begin()` and
 * `commit()` (row snapshots, not SQL), keeps the last three groups and replays
 * them on demand. It is intentionally session-scoped: after a reload the
 * history is gone, matching the scheduler's undo behaviour.
 *
 * @module hooks/useShiftUndoJournal
 */

import { useCallback, useRef, useState } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { planDb } from '@/api/client';
import type { PlanType } from '@/types';

/** A full shift row, kept as a restore point. */
export type ShiftSnapshot = Record<string, unknown> & { id: string };

/** One user action, stored as the inverse of everything it wrote. */
export interface ShiftUndoEntry {
  /** Rows created by the action — undo deletes them. */
  created: ShiftSnapshot[];
  /** Rows updated by the action — undo restores `previous`. */
  updated: { id: string; previous: ShiftSnapshot }[];
  /** Rows deleted by the action — undo recreates them. */
  deleted: ShiftSnapshot[];
}

/** How many user actions stay undoable. */
export const MAX_UNDO_ENTRIES = 3;

function emptyEntry(): ShiftUndoEntry {
  return { created: [], updated: [], deleted: [] };
}

function isEmptyEntry(entry: ShiftUndoEntry): boolean {
  return entry.created.length === 0 && entry.updated.length === 0 && entry.deleted.length === 0;
}

function isShiftRow(row: unknown): row is ShiftSnapshot {
  return typeof row === 'object'
    && row !== null
    && 'id' in row
    && typeof (row as { id?: unknown }).id === 'string';
}

/** Copy the row so later cache mutations cannot alter the restore point. */
function snapshot(row: unknown): ShiftSnapshot | null {
  if (!isShiftRow(row)) return null;
  return { ...row };
}

/** Write payload without the primary key and the server-managed stamps. */
function toWritePayload(row: ShiftSnapshot): Record<string, unknown> {
  const { id: _id, created_date: _created, updated_date: _updated, created_by: _by, ...rest } = row;
  return rest;
}

export interface UseShiftUndoJournalResult {
  canUndo: boolean;
  isUndoing: boolean;
  /** Open a new group. Writes recorded before are ignored. */
  begin: () => void;
  /** Close the group and make it undoable (empty groups are dropped). */
  commit: () => void;
  /** Close the group without keeping it (action cancelled or failed). */
  discard: () => void;
  /**
   * Runs one user action as one undo group, so callers never open and close the
   * group by hand. Every view gets the same grouping from this.
   */
  run: (action: () => Promise<void>) => Promise<void>;
  recordCreated: (row: unknown) => void;
  recordUpdated: (id: string, previous: unknown) => void;
  recordDeleted: (row: unknown) => void;
  undo: () => Promise<void>;
}

/**
 * @param queryKey - cache key of the shift list the caller renders; the undo
 *   patches it in place instead of triggering the full refetch.
 */
export function useShiftUndoJournal({
  queryKey,
  maxEntries = MAX_UNDO_ENTRIES,
  planType = 'schedule',
}: {
  queryKey: QueryKey;
  maxEntries?: number;
  planType?: PlanType;
}): UseShiftUndoJournalResult {
  const queryClient = useQueryClient();
  const shiftClient = planType === 'schedule' ? planDb.schedule.ShiftEntry : planDb.serviceStaffing.ShiftEntry;
  const [stack, setStack] = useState<ShiftUndoEntry[]>([]);
  const [isUndoing, setIsUndoing] = useState(false);
  const currentRef = useRef<ShiftUndoEntry | null>(null);

  const begin = useCallback(() => {
    currentRef.current = emptyEntry();
  }, []);

  const discard = useCallback(() => {
    currentRef.current = null;
  }, []);

  const commit = useCallback(() => {
    const entry = currentRef.current;
    currentRef.current = null;
    if (!entry || isEmptyEntry(entry)) return;
    setStack((prev) => [...prev, entry].slice(-maxEntries));
  }, [maxEntries]);

  const run = useCallback(async (action: () => Promise<void>) => {
    begin();
    try {
      await action();
    } finally {
      commit();
    }
  }, [begin, commit]);

  const recordCreated = useCallback((row: unknown) => {
    const copy = snapshot(row);
    if (copy) currentRef.current?.created.push(copy);
  }, []);

  const recordUpdated = useCallback((id: string, previous: unknown) => {
    const copy = snapshot(previous);
    if (copy) currentRef.current?.updated.push({ id, previous: copy });
  }, []);

  const recordDeleted = useCallback((row: unknown) => {
    const copy = snapshot(row);
    if (copy) currentRef.current?.deleted.push(copy);
  }, []);

  /** Patch the cached list so the board reflects the restored rows at once. */
  const applyToCache = useCallback((entry: ShiftUndoEntry) => {
    queryClient.setQueryData(queryKey, (old: unknown) => {
      let list: ShiftSnapshot[] = Array.isArray(old) ? old.filter(isShiftRow) : [];

      const createdIds = new Set(entry.created.map((row) => row.id));
      list = list.filter((row) => !createdIds.has(row.id));

      for (const { id, previous } of entry.updated) {
        list = list.map((row) => (row.id === id ? { ...row, ...previous } : row));
      }

      const knownIds = new Set(list.map((row) => row.id));
      for (const row of entry.deleted) {
        if (!knownIds.has(row.id)) list.push(row);
      }

      return list;
    });
  }, [queryClient, queryKey]);

  const undo = useCallback(async () => {
    const entry = stack[stack.length - 1];
    if (!entry || isUndoing) return;
    setIsUndoing(true);
    try {
      for (const row of entry.created) {
        await shiftClient.delete(row.id);
      }
      for (const { id, previous } of entry.updated) {
        await shiftClient.update(id, toWritePayload(previous));
      }
      if (entry.deleted.length === 1) {
        await shiftClient.create(toWritePayload(entry.deleted[0]));
      } else if (entry.deleted.length > 1) {
        await shiftClient.bulkCreate(entry.deleted.map(toWritePayload));
      }

      applyToCache(entry);
      setStack((prev) => prev.slice(0, -1));
      toast.success('Letzte Aktion rückgängig gemacht');
    } catch (error) {
      toast.error('Rückgängig fehlgeschlagen: '
        + (error instanceof Error ? error.message : 'Unbekannter Fehler'));
    } finally {
      setIsUndoing(false);
    }
  }, [applyToCache, isUndoing, stack]);

  return {
    canUndo: stack.length > 0,
    isUndoing,
    begin,
    commit,
    discard,
    run,
    recordCreated,
    recordUpdated,
    recordDeleted,
    undo,
  };
}
