/**
 * CuraFlow — Auto-Frei replacement prompt
 *
 * Asked before a shift is written when the automatic "Frei" on the next working
 * day would replace an existing entry. Three answers:
 *  - Ja: write the shift and replace the next day with "Frei"
 *  - Nein: write the shift, leave the next day untouched
 *  - Abbrechen: write nothing at all
 *
 * The checkbox opts into the automatic replacement for the current session.
 *
 * @module schedule/AutoFreiReplaceDialog
 */

import { useEffect, useState } from 'react';
import { CalendarClock } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import type { AutoFreiReplaceAnswer } from './autoFreiReplace';

export interface AutoFreiReplaceDialogProps {
  open: boolean;
  /** Formatted next working day, e.g. `12.12.`. */
  dateLabel: string;
  /** The position currently stored on that day. */
  existingPosition: string;
  onAnswer: (answer: AutoFreiReplaceAnswer, rememberForSession: boolean) => void;
}

export default function AutoFreiReplaceDialog({
  open,
  dateLabel,
  existingPosition,
  onAnswer,
}: AutoFreiReplaceDialogProps) {
  const [rememberForSession, setRememberForSession] = useState(false);

  // Every prompt starts unchecked; the opt-in is a deliberate choice.
  useEffect(() => {
    if (open) setRememberForSession(false);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onAnswer('cancel', false); }}>
      <DialogContent className="max-w-md" data-testid="auto-frei-replace-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-600">
            <CalendarClock className="w-5 h-5" />
            Folgetag bereits belegt
          </DialogTitle>
          <DialogDescription>
            Für den Folgetag (<strong>{dateLabel}</strong>) existiert bereits ein Eintrag
            <strong> „{existingPosition}“</strong>. Soll dieser durch „Frei“ ersetzt werden?
          </DialogDescription>
        </DialogHeader>

        <div className="my-2 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <Checkbox
            id="auto-frei-remember-session"
            checked={rememberForSession}
            onCheckedChange={(checked) => { setRememberForSession(checked === true); }}
          />
          <Label
            htmlFor="auto-frei-remember-session"
            className="text-sm font-medium text-slate-700 cursor-pointer"
          >
            In dieser Sitzung immer automatisch „Frei“ setzen
          </Label>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="ghost"
            onClick={() => { onAnswer('cancel', false); }}
            data-testid="auto-frei-replace-cancel"
          >
            Abbrechen
          </Button>
          <Button
            variant="outline"
            onClick={() => { onAnswer('no', rememberForSession); }}
            data-testid="auto-frei-replace-no"
          >
            Nein
          </Button>
          <Button
            onClick={() => { onAnswer('yes', rememberForSession); }}
            className="bg-amber-600 hover:bg-amber-700"
            data-testid="auto-frei-replace-yes"
          >
            Ja
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
