/**
 * CuraFlow — Zustand der Rückfrage „Offener Dienstwunsch“
 *
 * Der Hook hält nur die offene Frage und liefert die Dialog-Props. Was mit der
 * Antwort passiert, entscheidet der Aufrufer (im Wochenplan das
 * Placement-Modul, das den Wunschstatus vor dem Schreiben aktualisiert).
 *
 * @module components/schedule/usePendingWishPrompt
 */

import { useCallback, useRef, useState } from 'react';

import type { PendingWishDialogProps } from './PendingWishDialog';
import type { PendingWishAnswer, PendingWishQuestion } from './pendingWishAssignment';

export interface UsePendingWishPromptResult {
  ask: (question: PendingWishQuestion) => Promise<PendingWishAnswer>;
  dialogProps: PendingWishDialogProps;
}

export function usePendingWishPrompt(): UsePendingWishPromptResult {
  const [question, setQuestion] = useState<PendingWishQuestion | null>(null);
  const pendingRef = useRef<((answer: PendingWishAnswer) => void) | null>(null);

  const ask = useCallback(
    (next: PendingWishQuestion) => new Promise<PendingWishAnswer>((resolve) => {
      pendingRef.current = resolve;
      setQuestion(next);
    }),
    [],
  );

  const onAnswer = useCallback((answer: PendingWishAnswer) => {
    const resolve = pendingRef.current;
    pendingRef.current = null;
    setQuestion(null);
    resolve?.(answer);
  }, []);

  return { ask, dialogProps: { question, onAnswer } };
}
