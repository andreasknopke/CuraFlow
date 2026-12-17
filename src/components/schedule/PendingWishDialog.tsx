/**
 * CuraFlow — Rückfrage bei offenem Dienstwunsch vor dem Eintragen
 *
 * Erscheint im Wochenplan, wenn eine Person an einem Tag mit offenem
 * Dienstwunsch eingetragen wird. Statt den Wunsch automatisch zu beantworten,
 * entscheidet der Planer:
 *  - „Mitarbeiter eintragen und Dienstwunsch merken“ → Wunsch wird `noted`
 *  - „Dienstwunsch ablehnen“ → Wunsch wird `rejected`, Person wird ebenfalls
 *    eingetragen
 *  - „Abbrechen“ → weder Dienst noch Wunsch werden geschrieben
 *
 * @module components/schedule/PendingWishDialog
 */

import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { BookmarkPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  describePendingWishes,
  type PendingWishAnswer,
  type PendingWishQuestion,
} from './pendingWishAssignment';

export interface PendingWishDialogProps {
  question: PendingWishQuestion | null;
  onAnswer: (answer: PendingWishAnswer) => void;
}

export default function PendingWishDialog({ question, onAnswer }: PendingWishDialogProps) {
  const dateLabel = question?.date
    ? format(new Date(`${question.date}T00:00:00`), 'EEEE, dd.MM.yyyy', { locale: de })
    : '';
  const wishText = question ? describePendingWishes(question.wishes) : '';
  const doctorName = question?.doctorName || question?.doctorId || '';

  return (
    <Dialog
      open={question !== null}
      onOpenChange={(next) => { if (!next) onAnswer('cancel'); }}
    >
      <DialogContent className="max-w-lg" data-testid="pending-wish-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-indigo-600">
            <BookmarkPlus className="w-5 h-5" />
            Offener Dienstwunsch
          </DialogTitle>
          <DialogDescription>
            {question && (
              <>
                <strong>{doctorName}</strong> hat für <strong>{dateLabel}</strong> einen offenen
                Dienstwunsch ({wishText}). Der Mitarbeiter wird eingetragen — soll der Wunsch dabei
                vermerkt bleiben oder abgelehnt werden?
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="flex-wrap gap-2 sm:justify-end">
          <Button
            variant="ghost"
            onClick={() => { onAnswer('cancel'); }}
            data-testid="pending-wish-cancel"
          >
            Abbrechen
          </Button>
          <Button
            variant="outline"
            onClick={() => { onAnswer('reject'); }}
            className="border-rose-300 text-rose-700 hover:bg-rose-50"
            data-testid="pending-wish-reject"
          >
            Dienstwunsch ablehnen
          </Button>
          <Button
            onClick={() => { onAnswer('remember'); }}
            data-testid="pending-wish-remember"
          >
            Mitarbeiter eintragen und Dienstwunsch merken
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
