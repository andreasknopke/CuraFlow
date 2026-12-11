/**
 * CuraFlow — Rückfrage vor dem Übernehmen eines Vorschlags
 *
 * Ein Vorschlag (offener Dienstwunsch oder offener Abwesenheitswunsch) ist nur
 * ein Hinweis. Ein Klick darf deshalb nicht sofort schreiben, sondern fragt
 * zuerst:
 *  - Ja:            übernehmen (der Aufrufer nutzt seinen normalen Pfad)
 *  - Nein:          Vorschlag verwerfen (Dienstwunsch → `rejected`,
 *                   Abwesenheitswunsch → Antrag ablehnen)
 *  - Abbrechen:     nichts tun
 *
 * Die Regeln liegen hier ohne React, damit alle Planansichten dieselbe Frage
 * stellen und die Antwort gleich auslegen.
 *
 * @module components/schedule/wishSuggestionPrompt
 */

/** Um welche Art von Vorschlag es geht; nur der Text unterscheidet sich. */
export type SuggestionKind = 'service' | 'absence';

/** Die drei Antworten der Rückfrage. */
export type WishSuggestionAnswer = 'insert' | 'discard' | 'cancel';

/** Was der Dialog anzeigen darf und was die Antwort auslöst. */
export interface WishSuggestionQuestion {
  /** Art des Vorschlags; steuert Titel und Beschriftung. */
  kind?: SuggestionKind;
  /** `WishRequest.id` bzw. `AbsenceRequest.id` — wird beim Verwerfen geschrieben. */
  wishId: string;
  doctorId: string;
  /** Anzeigename der Person; ohne Namen bleibt die id. */
  doctorName: string;
  /** Dienst (Arbeitsplatzname) bzw. Abwesenheit, um die es geht. */
  position: string;
  /** Tag im Format `yyyy-MM-dd`. */
  date: string;
  /**
   * Ob „Nein“ angeboten wird. Das Schreiben eines Entscheids verlangt eine
   * Berechtigung (`can_approve_wishes` bzw. `can_approve_absence`); wer nur den
   * Plan bearbeiten darf, bekommt die Option gar nicht erst angezeigt.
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

/**
 * Titel und Antworttexte der Rückfrage. Ein Abwesenheitswunsch wird
 * *entschieden* (genehmigen/ablehnen), ein Dienstwunsch *eingetragen* — die
 * Rückfrage soll das benennen, damit niemand versehentlich einen Urlaubsantrag
 * genehmigt, weil er nur einen Dienst eintragen wollte.
 */
export interface SuggestionQuestionTexts {
  title: string;
  /** Beschriftung des „Nein“-Buttons; `null` blendet ihn aus. */
  discardLabel: string | null;
}

export const describeSuggestionQuestion = (
  question: Pick<WishSuggestionQuestion, 'kind' | 'wishId' | 'canDiscard'>,
): SuggestionQuestionTexts => {
  const isAbsence = question.kind === 'absence';
  return {
    title: isAbsence ? 'Abwesenheit eintragen?' : 'Mitarbeiter hier eintragen?',
    discardLabel: canDiscardSuggestion(question)
      ? (isAbsence ? 'Nein (Antrag ablehnen)' : 'Nein (Wunsch verwerfen)')
      : null,
  };
};
