/**
 * CuraFlow — planner notes ("Vermerke") for one employee on one day.
 *
 * A note is not a Dienst: it takes no part in validation, has no colour and
 * never becomes a chip. It is keyed by employee + day, so the same text is
 * available in Wochenplan, Dienstbesetzung and Mitarbeiterplan — the planner
 * writes it once and every view that shows that person on that day can reveal
 * it (hover on a chip, or the note action in the chip menu).
 *
 * @module components/schedule/useCellNotes
 */

import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { toast } from 'sonner';

import { db } from '@/api/client';
import type { StaffPlanCellNote } from '@/types';
import type { StaffPlanNoteDialogProps } from './StaffPlanNoteDialog';

/** Maps the visible rows to their note. Shared by every plan view. */
export const cellNoteKey = (doctorId: string, dateStr: string): string =>
  `${doctorId}|${String(dateStr).slice(0, 10)}`;

export interface UseCellNotesResult {
  /** Notes of the fetched range, keyed by `cellNoteKey`. */
  notesByCell: Map<string, StaffPlanCellNote>;
  /** The note of one cell, or null. Tolerates a missing employee (free text). */
  getNote: (doctorId?: string | null, dateStr?: string | null) => StaffPlanCellNote | null;
  /** Opens the editor for that cell, seeding it with the stored text. */
  openEditor: (doctorId: string, doctorName: string, dateStr: string) => void;
  /** Spread into `<StaffPlanNoteDialog {...dialogProps} />`. */
  dialogProps: StaffPlanNoteDialogProps;
}

interface CellNoteEditorState {
  doctorId: string;
  doctorName: string;
  /** ISO day, `yyyy-MM-dd`. */
  date: string;
  noteId?: string;
  initialValue: string;
}

/**
 * Loads, edits and deletes the notes of one date range.
 *
 * The query key is the same in all three plan views, so a refetch triggered by
 * one view (or by the realtime listener) reaches the others.
 */
export function useCellNotes(range: { start: string; end: string }): UseCellNotesResult {
  const queryClient = useQueryClient();
  const notesQueryKey = useMemo(
    () => ['staffPlanCellNotes', range.start, range.end] as const,
    [range.start, range.end],
  );

  const { data: cellNotes = [] } = useQuery({
    queryKey: notesQueryKey,
    queryFn: () => db.StaffPlanCellNote.filter({
      date: { $gte: range.start, $lte: range.end },
    }),
    placeholderData: keepPreviousData,
  });

  const notesByCell = useMemo(() => {
    const map = new Map<string, StaffPlanCellNote>();
    for (const note of cellNotes as StaffPlanCellNote[]) {
      if (!note.doctor_id) continue;
      map.set(cellNoteKey(note.doctor_id, note.date), note);
    }
    return map;
  }, [cellNotes]);

  const refreshNotes = () => queryClient.invalidateQueries({ queryKey: ['staffPlanCellNotes'] });

  const saveNoteMutation = useMutation({
    mutationFn: (input: { doctorId: string; date: string; content: string; noteId?: string }) =>
      input.noteId
        ? db.StaffPlanCellNote.update(input.noteId, { content: input.content })
        : db.StaffPlanCellNote.create({
          doctor_id: input.doctorId,
          date: input.date,
          content: input.content,
        }),
    onSuccess: refreshNotes,
    onError: (error: Error) => {
      console.error('Vermerk speichern fehlgeschlagen:', error);
      toast.error('Vermerk konnte nicht gespeichert werden.');
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) => db.StaffPlanCellNote.delete(noteId),
    onSuccess: refreshNotes,
    onError: (error: Error) => {
      console.error('Vermerk löschen fehlgeschlagen:', error);
      toast.error('Vermerk konnte nicht entfernt werden.');
    },
  });

  /** Cell the open dialog belongs to; null while the dialog is closed. */
  const [editor, setEditor] = useState<CellNoteEditorState | null>(null);

  const openEditor = useCallback((doctorId: string, doctorName: string, dateStr: string) => {
    const existing = notesByCell.get(cellNoteKey(doctorId, dateStr));
    setEditor({
      doctorId,
      doctorName,
      date: dateStr,
      noteId: existing?.id,
      initialValue: existing?.content ?? '',
    });
  }, [notesByCell]);

  const save = (content: string) => {
    if (!editor) return;
    saveNoteMutation.mutate({
      doctorId: editor.doctorId,
      date: editor.date,
      content,
      noteId: editor.noteId,
    });
  };

  const remove = () => {
    if (!editor?.noteId) return;
    deleteNoteMutation.mutate(editor.noteId);
  };

  const getNote = useCallback((doctorId?: string | null, dateStr?: string | null): StaffPlanCellNote | null => {
    if (!doctorId || !dateStr) return null;
    return notesByCell.get(cellNoteKey(doctorId, dateStr)) ?? null;
  }, [notesByCell]);

  return {
    notesByCell,
    getNote,
    openEditor,
    dialogProps: {
      open: editor !== null,
      onOpenChange: (open: boolean) => { if (!open) setEditor(null); },
      employeeName: editor?.doctorName ?? '',
      dateLabel: editor ? format(parseISO(editor.date), 'dd.MM.yyyy', { locale: de }) : '',
      initialValue: editor?.initialValue ?? '',
      onSave: save,
      onDelete: editor?.noteId ? remove : undefined,
    },
  };
}
