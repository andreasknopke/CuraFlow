/**
 * CuraFlow — Wunsch-Status: Labels und Einordnung
 *
 * `pending`, `noted`, `approved` und `rejected` werden an mehreren Stellen
 * angezeigt (Wunschkiste, Monatsübersicht, Dashboard, Neuigkeiten). Die
 * Zuordnung Status → Text gehört deshalb hierher und nicht in jede Ansicht.
 *
 * `noted` heißt „für die Planung vorgemerkt“: der Planer hat den Wunsch gesehen
 * und will ihn im Blick behalten, aber noch nichts eingetragen. Es ist keine
 * Entscheidung im Sinne von „genehmigt“ oder „abgelehnt“.
 *
 * @module utils/wishStatus
 */

export type WishStatusValue = 'pending' | 'noted' | 'approved' | 'rejected' | 'cancellation_requested';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Ausstehend',
  noted: 'Vermerkt',
  approved: 'Genehmigt',
  rejected: 'Abgelehnt',
  cancellation_requested: 'Stornierung angefragt',
};

/** Status values arrive as `unknown` from the DB proxy; normalise defensively. */
const normalizeStatus = (status: unknown): string => (
  typeof status === 'string' ? status.toLowerCase() : ''
);

/** German label for a stored wish status. Unknown values fall back to the raw value. */
export function resolveWishStatusLabel(status: unknown): string {
  if (typeof status !== 'string') return '';
  return STATUS_LABELS[status.toLowerCase()] ?? status;
}

/** Statuses that count as a planner decision (not "still open"). */
export const WISH_DECIDED_STATUSES: ReadonlyArray<WishStatusValue> = ['noted', 'approved', 'rejected'];

export const isWishDecided = (status: unknown): boolean => (
  (WISH_DECIDED_STATUSES as ReadonlyArray<string>).includes(normalizeStatus(status))
);

/**
 * True while the planner still has to act. A cancellation request is open as
 * well: someone has to accept or reject the withdrawal.
 */
export const isWishOpen = (status: unknown): boolean => {
  const key = normalizeStatus(status);
  return key === 'pending' || key === 'cancellation_requested';
};
