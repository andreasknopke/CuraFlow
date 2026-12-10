/**
 * CuraFlow — Rückfrage "Mitarbeiter hier eintragen?"
 *
 * Erscheint, wenn der Planer einen Vorschlag (offener Dienstwunsch) anklickt.
 * Ein Klick schreibt nie sofort: erst diese Frage, dann der normale
 * Zuordnungspfad der jeweiligen Ansicht.
 *
 * @module components/schedule/WishSuggestionDialog
 */

import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { Sparkles } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { canDiscardSuggestion, type WishSuggestionAnswer, type WishSuggestionQuestion } from './wishSuggestionPrompt';

export interface WishSuggestionDialogProps {
  /** The pending question; `null` keeps the dialog closed. */
  question: WishSuggestionQuestion | null;
  onAnswer: (answer: WishSuggestionAnswer) => void;
}

export default function WishSuggestionDialog({ question, onAnswer }: WishSuggestionDialogProps) {
  const dateLabel = question?.date
    ? format(new Date(`${question.date}T00:00:00`), 'EEEE, dd.MM.yyyy', { locale: de })
    : '';
  const canDiscard = question ? canDiscardSuggestion(question) : false;

  return (
    <Dialog
      open={question !== null}
      onOpenChange={(next) => { if (!next) onAnswer('cancel'); }}
    >
      <DialogContent className="max-w-md" data-testid="wish-suggestion-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-indigo-600">
            <Sparkles className="w-5 h-5" />
            Mitarbeiter hier eintragen?
          </DialogTitle>
          <DialogDescription>
            {question && (
              <>
                <strong>{question.doctorName || question.doctorId}</strong> hat
                {' '}<strong>{question.position}</strong> für
                {' '}<strong>{dateLabel}</strong> gewünscht.
                {canDiscard
                  ? ' Soll der Dienst jetzt eingetragen werden — oder soll der Wunsch verworfen werden?'
                  : ' Soll der Dienst jetzt eingetragen werden?'}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            variant="ghost"
            onClick={() => { onAnswer('cancel'); }}
            data-testid="wish-suggestion-cancel"
          >
            Abbrechen
          </Button>
          {canDiscard && (
            <Button
              variant="outline"
              onClick={() => { onAnswer('discard'); }}
              className="border-rose-300 text-rose-700 hover:bg-rose-50"
              data-testid="wish-suggestion-discard"
            >
              Nein (Wunsch verwerfen)
            </Button>
          )}
          <Button
            onClick={() => { onAnswer('insert'); }}
            data-testid="wish-suggestion-insert"
          >
            Ja
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
