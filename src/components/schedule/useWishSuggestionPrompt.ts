/**
 * CuraFlow — Vorschlag anklicken: erst fragen, dann schreiben
 *
 * Wochenplan, Dienstbesetzung und Mitarbeiterplan zeigen offene Dienstwünsche
 * als Vorschlag. Ein Klick darauf soll nicht sofort einen Dienst erzeugen,
 * sondern die Rückfrage „Mitarbeiter hier eintragen?“ stellen. Dieses Modul
 * besitzt die Frage und die eine Antwort, die in allen Ansichten gleich ist:
 * „Nein“ verwirft den Wunsch. Das Eintragen selbst bleibt beim Aufrufer, weil
 * jede Ansicht ihren eigenen Schreibpfad hat.
 *
 * @module components/schedule/useWishSuggestionPrompt
 */

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { db } from '@/api/client';
import type { WishSuggestionAnswer, WishSuggestionQuestion } from './wishSuggestionPrompt';
import type { WishSuggestionDialogProps } from './WishSuggestionDialog';

export interface UseWishSuggestionPromptResult {
  /**
   * Fragt nach und legt bei „Nein“ den Wunsch auf `rejected`. Der Rückgabewert
   * sagt nur noch, ob der Aufrufer jetzt eintragen soll.
   */
  confirm: (question: WishSuggestionQuestion) => Promise<boolean>;
  /** Spread into `<WishSuggestionDialog>`. */
  dialogProps: WishSuggestionDialogProps;
}

export function useWishSuggestionPrompt(): UseWishSuggestionPromptResult {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState<WishSuggestionQuestion | null>(null);
  const pendingRef = useRef<((answer: WishSuggestionAnswer) => void) | null>(null);

  const onAnswer = useCallback((answer: WishSuggestionAnswer) => {
    const resolve = pendingRef.current;
    pendingRef.current = null;
    setQuestion(null);
    resolve?.(answer);
  }, []);

  const ask = useCallback(
    (next: WishSuggestionQuestion) => new Promise<WishSuggestionAnswer>((resolve) => {
      pendingRef.current = resolve;
      setQuestion(next);
    }),
    [],
  );

  const discard = useCallback(async (wishId: string) => {
    await db.WishRequest.update(wishId, { status: 'rejected', user_viewed: false });
    // Der Vorschlag hängt an den Wünschen; ohne Refetch bliebe er stehen.
    await queryClient.invalidateQueries({ queryKey: ['wishes'] });
  }, [queryClient]);

  const confirm = useCallback(async (next: WishSuggestionQuestion): Promise<boolean> => {
    const answer = await ask(next);
    if (answer === 'insert') return true;
    if (answer === 'discard' && next.wishId) {
      try {
        await discard(next.wishId);
      } catch (error) {
        // Ein Fehler beim Verwerfen darf das Eintragen nicht verhindern — er
        // wird gemeldet, der Vorschlag bleibt dann eben stehen.
        console.error('[WishSuggestion] Wunsch konnte nicht verworfen werden:', error);
      }
    }
    return false;
  }, [ask, discard]);

  return {
    confirm,
    dialogProps: { question, onAnswer },
  };
}
