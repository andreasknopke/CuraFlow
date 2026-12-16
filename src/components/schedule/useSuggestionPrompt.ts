/**
 * CuraFlow — Vorschlag anklicken: erst fragen, dann schreiben
 *
 * Wochenplan, Dienstbesetzung und Mitarbeiterplan zeigen offene Wünsche als
 * Vorschlag. Ein Klick darauf soll nicht sofort etwas schreiben, sondern die
 * Rückfrage stellen. Dieses Modul besitzt die Frage und die eine Antwort, die
 * in allen Ansichten gleich ist:
 *
 * - Dienstwunsch: „Nein“ setzt den Wunsch auf `rejected`.
 * - Abwesenheitswunsch: „Nein“ lehnt den Antrag ab (`PATCH status=rejected`).
 *
 * „Ja“ bleibt beim Aufrufer, weil jede Ansicht ihren eigenen Schreibpfad hat.
 *
 * @module components/schedule/useSuggestionPrompt
 */

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { api, db } from '@/api/client';
import type { WishSuggestionAnswer, WishSuggestionQuestion } from './wishSuggestionPrompt';
import type { WishSuggestionDialogProps } from './WishSuggestionDialog';

export interface UseSuggestionPromptResult {
  /**
   * Fragt nach und erledigt „Nein“ bereits selbst. Der Rückgabewert sagt nur
   * noch, ob der Aufrufer jetzt übernehmen soll.
   */
  confirm: (question: WishSuggestionQuestion) => Promise<boolean>;
  /** Spread into `<WishSuggestionDialog>`. */
  dialogProps: WishSuggestionDialogProps;
}

/** Die Frage samt Antwort-Statemachine; `discard` ist der einzige Unterschied. */
function useSuggestionPrompt(
  discard: (id: string) => Promise<void>,
): UseSuggestionPromptResult {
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

  const confirm = useCallback(async (next: WishSuggestionQuestion): Promise<boolean> => {
    const answer = await ask(next);
    if (answer === 'insert') return true;
    if (answer === 'discard' && next.wishId) {
      try {
        await discard(next.wishId);
      } catch (error) {
        // Ein Fehler beim Verwerfen darf das Übernehmen nicht verhindern — er
        // wird gemeldet, der Vorschlag bleibt dann eben stehen.
        console.error('[Suggestion] Vorschlag konnte nicht verworfen werden:', error);
      }
    }
    return false;
  }, [ask, discard]);

  return { confirm, dialogProps: { question, onAnswer } };
}

/** Vorschlag aus der Wunschkiste: „Nein“ entscheidet den Wunsch negativ. */
export function useWishSuggestionPrompt(): UseSuggestionPromptResult {
  const queryClient = useQueryClient();
  const discard = useCallback(async (wishId: string) => {
    await db.WishRequest.update(wishId, { status: 'rejected', user_viewed: false });
    await queryClient.invalidateQueries({ queryKey: ['wishes'] });
  }, [queryClient]);
  return useSuggestionPrompt(discard);
}

/**
 * Vorschlag aus der Urlaubsplanung: „Nein“ lehnt den Antrag ab. Der Antrag
 * liegt in der Master-DB, deshalb der API-Aufruf statt eines Entity-Clients.
 */
export function useAbsenceSuggestionPrompt(): UseSuggestionPromptResult {
  const queryClient = useQueryClient();
  const discard = useCallback(async (requestId: string) => {
    await api.request(`/api/absence-requests/${requestId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'rejected', admin_comment: '' }),
      headers: { 'Content-Type': 'application/json' },
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['absence-requests'] }),
      queryClient.invalidateQueries({ queryKey: ['shifts'] }),
      queryClient.invalidateQueries({ queryKey: ['central-absences'] }),
    ]);
  }, [queryClient]);
  return useSuggestionPrompt(discard);
}
