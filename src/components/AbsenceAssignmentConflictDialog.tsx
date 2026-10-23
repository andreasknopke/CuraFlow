/**
 * CuraFlow — Absence/assignment conflict reconcile dialog
 *
 * Presented to admins right after login when the nightly Tisoware import left
 * hard conflicts behind: a colleague is marked absent centrally (e.g. sick) but
 * still assigned to a workplace. Conflicts are handled one-by-one. The admin can
 * remove the assignment (delete the ShiftEntry — the central absence stays),
 * keep it (server-side acknowledgement so it never re-surfaces), or skip it for
 * now ("jetzt nicht"), which re-surfaces it on the next login.
 *
 * @module components/AbsenceAssignmentConflictDialog
 */

import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { AlertTriangle, Check, CheckCheck, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { AbsenceAssignmentConflict } from '@/hooks/useAbsenceAssignmentConflicts';

interface AbsenceAssignmentConflictDialogProps {
  open: boolean;
  current: AbsenceAssignmentConflict | null;
  total: number;
  handled: number;
  isRemoving: boolean;
  isKeeping: boolean;
  onRemove: (conflict: AbsenceAssignmentConflict) => void;
  onKeep: (conflict: AbsenceAssignmentConflict) => void;
  onSkip: (conflict: AbsenceAssignmentConflict) => void;
  /** Close the whole reconcile flow (skip the rest for this session). */
  onSkipAll: () => void;
}

function formatDate(date: string): string {
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? date : format(parsed, 'dd.MM.yyyy', { locale: de });
}

export default function AbsenceAssignmentConflictDialog({
  open,
  current,
  total,
  handled,
  isRemoving,
  isKeeping,
  onRemove,
  onKeep,
  onSkip,
  onSkipAll,
}: AbsenceAssignmentConflictDialogProps) {
  return (
    <Dialog open={open && current !== null}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600">
            <AlertTriangle className="h-5 w-5" />
            Konfliktauflösung
            <span className="ml-auto text-sm font-normal text-muted-foreground">
              {handled + 1} von {total}
            </span>
          </DialogTitle>
          <DialogDescription>
            {current && (
              <>
                <span className="font-medium text-foreground">{current.doctorName}</span> ist am{' '}
                <span className="font-medium text-foreground">{formatDate(current.date)}</span> zentral als{' '}
                <span className="font-medium text-foreground">{current.absencePosition}</span> gemeldet, aber in{' '}
                <span className="font-medium text-foreground">{current.workplace}</span> eingeteilt.
                <br />
                Möchten Sie {current.doctorName} aus dem Arbeitsplatz entfernen oder die Einteilung bewusst
                beibehalten?
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => { onSkipAll(); }} disabled={isRemoving || isKeeping}>
            <X className="mr-1 h-4 w-4" />
            Alle überspringen
          </Button>
          <div className="flex flex-1 flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => { if (current) onKeep(current); }}
              disabled={isRemoving || isKeeping}
            >
              <CheckCheck className="mr-1 h-4 w-4" />
              {isKeeping ? 'Beibehalten …' : 'Beibehalten'}
            </Button>
            <Button
              variant="outline"
              onClick={() => { if (current) onSkip(current); }}
              disabled={isRemoving || isKeeping}
            >
              Jetzt nicht
            </Button>
            <Button
              variant="destructive"
              onClick={() => { if (current) onRemove(current); }}
              disabled={isRemoving || isKeeping || current === null}
            >
              <Check className="mr-1 h-4 w-4" />
              {isRemoving ? 'Entferne …' : 'Aus Arbeitsplatz entfernen'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
