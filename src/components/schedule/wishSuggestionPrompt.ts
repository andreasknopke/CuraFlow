/**
 * CuraFlow — Rückfrage vor dem Übernehmen eines Dienstwunsch-Vorschlags
 *
 * Ein Vorschlag ist nur ein Hinweis. Ein Klick darf deshalb nicht sofort einen
 * Dienst schreiben, sondern fragt zuerst:
 *  - Ja:            eintragen (der Aufrufer nutzt seinen normalen Schreibpfad)
 *  - Nein:          Wunsch verwerfen (Status `rejected`)
 *  - Abbrechen:     nichts tun
 *
 * Die Regeln liegen hier ohne React, damit alle drei Planansichten dieselbe
 * Frage stellen und die Antwort gleich auslegen.
 *
 * @module components/schedule/wishSuggestionPrompt
 */

/** Die drei Antworten der Rückfrage. */
export type WishSuggestionAnswer = 'insert' | 'discard' | 'cancel';

/** Was der Dialog anzeigen darf und was die Antwort auslöst. */
export interface WishSuggestionQuestion {
  /** `WishRequest.id` — wird beim Verwerfen geschrieben. */
  wishId: string;
  doctorId: string;
  /** Anzeigename der Person; ohne Namen bleibt die id. */
  doctorName: string;
  /** Dienst (Arbeitsplatzname), um den es geht. */
  position: string;
  /** Tag im Format `yyyy-MM-dd`. */
  date: string;
  /**
   * Ob „Nein (Wunsch verwerfen)“ angeboten wird. Das Schreiben von `rejected`
   * verlangt `can_approve_wishes` — wer nur den Plan bearbeiten darf, bekommt
   * die Option gar nicht erst angezeigt.
   */
  canDiscard: boolean;
}

/**
 * Was der Aufrufer nach der Antwort tun darf.
 *
 * `discard` hat seinen Schreibvorgang bereits im Hook erledigt (er ist in allen
 * Ansichten identisch); der Aufrufer schreibt nur noch bei `insert`.
 */
export interface WishSuggestionOutcome {
  insert: boolean;
  discard: boolean;
}

export const resolveSuggestionAnswer = (answer: WishSuggestionAnswer): WishSuggestionOutcome => ({
  insert: answer === 'insert',
  discard: answer === 'discard',
});

/** Ob die Antwort überhaupt nach dem Dialog gefragt ist. */
export const isSuggestionAnswer = (value: unknown): value is WishSuggestionAnswer =>
  value === 'insert' || value === 'discard' || value === 'cancel';

/**
 * Der Vorschlag identifiziert sich über Person + Dienst + Tag; die `wishId`
 * ist nur für das Verwerfen nötig. Fehlt sie (z. B. ein zentraler Wunsch ohne
 * lokale id), bleibt „verwerfen“ außen vor.
 */
export const canDiscardSuggestion = (question: Pick<WishSuggestionQuestion, 'wishId' | 'canDiscard'>): boolean =>
  question.canDiscard && Boolean(question.wishId);
