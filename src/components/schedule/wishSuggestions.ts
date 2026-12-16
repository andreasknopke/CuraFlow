/**
 * CuraFlow — Dienstwünsche als Vorschläge in den drei Planansichten
 *
 * „Merken"/„Alle merken" auf dem Dashboard setzt einen Wunsch auf `noted`, ohne
 * einen Dienst zu erzeugen. Bis der Planer entscheidet, soll der Wunsch dort
 * sichtbar sein, wo er landen würde: im Wochenplan und in der Dienstbesetzung
 * als Person in der Dienstzelle, im Mitarbeiterplan als Dienst in der Zelle des
 * Mitarbeiters.
 *
 * Ein Vorschlag ist bewusst nur ein Hinweis: er belegt keine Zelle, zählt in
 * keiner Besetzung mit und erscheint nur, wenn die Zelle ihn aufnehmen kann.
 *
 * Die Regeln liegen hier statt in den drei Seiten, damit sie gleich bleiben und
 * ohne React testbar sind.
 *
 * @module components/schedule/wishSuggestions
 */

import { isWishOnDate } from '@/utils/wishRange';

/** Wunsch-Status, die als Vorschlag erscheinen. */
export const SUGGESTION_WISH_STATUSES = ['noted', 'pending'] as const;

export type SuggestionWishStatus = (typeof SUGGESTION_WISH_STATUSES)[number];

/** Die Felder, die ein Vorschlag braucht. Akzeptiert einen vollen `WishRequest`. */
export interface SuggestionWish {
  /** Nur für stabile React-Keys nötig; die Planansichten reichen oft nur Kürzel durch. */
  id?: string | null;
  doctor_id?: string | null;
  date?: string | null;
  range_start?: string | null;
  range_end?: string | null;
  type?: string | null;
  position?: string | null;
  status?: string | null;
  priority?: string | null;
  reason?: string | null;
  requested_time_window_start?: string | null;
  requested_time_window_end?: string | null;
}

export const isSuggestionStatus = (status: string | null | undefined): boolean =>
  SUGGESTION_WISH_STATUSES.includes(status as SuggestionWishStatus);

/**
 * Nur ein positiver Dienstwunsch mit konkretem Dienst taugt als Vorschlag.
 * „Dienst vermeiden" und „Kein Dienst" sagen, was *nicht* eingetragen werden
 * soll, und ein Wunsch ohne Dienst hat keine Zielzelle.
 */
export const isSuggestionWish = (wish: SuggestionWish | null | undefined): boolean =>
  !!wish
  && wish.type === 'service'
  && !!wish.position
  && isSuggestionStatus(wish.status);

/**
 * Ob eine Zelle einen weiteren Eintrag aufnehmen kann: leer, oder der Dienst
 * erlaubt Mehrfachbesetzung (`allows_multiple`).
 */
export const cellHasRoom = (occupancy: number, allowsMultiple: boolean): boolean =>
  occupancy === 0 || allowsMultiple;

const priorityRank = (wish: SuggestionWish): number => {
  if (wish.priority === 'high') return 0;
  if (wish.priority === 'low') return 2;
  return 1;
};

/** Hohe Priorität zuerst; die Reihenfolge ist sonst stabil. */
const byPriority = (a: SuggestionWish, b: SuggestionWish): number =>
  priorityRank(a) - priorityRank(b);

export interface ServiceCellSuggestionParams {
  /** Tag der Zelle, `yyyy-MM-dd`. */
  date: string;
  /** Dienst (Arbeitsplatzname) der Zeile. */
  position: string;
  /** Mitarbeiter, die in dieser Zelle bereits eingetragen sind. */
  assignedDoctorIds: ReadonlySet<string>;
  /** Mitarbeiter, die an diesem Tag überhaupt schon einen Eintrag haben. */
  busyDoctorIds: ReadonlySet<string>;
  /** `allows_multiple` des Dienstes. */
  allowsMultiple: boolean;
  /** Aktuelle Belegung der Zelle. */
  occupancy: number;
}

/**
 * Vorschläge für eine Dienstzelle des Wochenplans bzw. der Dienstbesetzung.
 *
 * Ein Mitarbeiter erscheint höchstens einmal pro Zelle, und nur solange er an
 * dem Tag noch nichts anderes hat — ein Vorschlag soll keine zweite Schicht
 * desselben Tages anbieten.
 */
export const suggestionsForServiceCell = (
  wishes: ReadonlyArray<SuggestionWish>,
  params: ServiceCellSuggestionParams,
): SuggestionWish[] => {
  if (!cellHasRoom(params.occupancy, params.allowsMultiple)) return [];

  const seen = new Set<string>();
  return wishes
    .filter((wish) => {
      if (!isSuggestionWish(wish) || wish.position !== params.position) return false;
      if (!wish.doctor_id || !isWishOnDate(wish, params.date)) return false;
      return !params.assignedDoctorIds.has(wish.doctor_id);
    })
    .filter((wish) => {
      const doctorId = wish.doctor_id as string;
      if (params.busyDoctorIds.has(doctorId) || seen.has(doctorId)) return false;
      seen.add(doctorId);
      return true;
    })
    .sort(byPriority);
};

/**
 * Vorschläge für eine Mitarbeiterzelle (Mitarbeiterplan): die Dienste, die
 * dieser Mitarbeiter an dem Tag gewünscht hat. Der Aufrufer zeigt sie nur,
 * solange die Zelle leer ist — der Mitarbeiterplan erlaubt dort nur einen
 * Eintrag.
 */
export const suggestionsForEmployeeDay = (
  wishes: ReadonlyArray<SuggestionWish>,
  doctorId: string,
  date: string,
): SuggestionWish[] => {
  const seen = new Set<string>();
  return wishes
    .filter((wish) => {
      if (!isSuggestionWish(wish) || wish.doctor_id !== doctorId) return false;
      return isWishOnDate(wish, date);
    })
    .filter((wish) => {
      const position = wish.position as string;
      if (seen.has(position)) return false;
      seen.add(position);
      return true;
    })
    .sort(byPriority);
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'ausstehend',
  noted: 'vermerkt',
};

/**
 * Hover-Text eines Vorschlags. Nennt den Status, damit „Vorschlag" nicht mit
 * einem bereits eingetragenen Dienst verwechselt wird, und das gewünschte
 * Zeitfenster, weil das die eigentliche Information des Wunsches ist.
 */
export const describeSuggestion = (
  wish: SuggestionWish,
  options: { interactive?: boolean } = {},
): string => {
  const status = STATUS_LABELS[String(wish.status ?? '')] ?? String(wish.status ?? '');
  const start = wish.requested_time_window_start?.slice(0, 5) ?? '';
  const end = wish.requested_time_window_end?.slice(0, 5) ?? '';
  const parts = [
    `Dienstwunsch ${wish.position ?? ''}`.trim(),
    status ? `(${status})` : null,
    start && end ? `${start}–${end} Uhr` : null,
    wish.reason ? `„${wish.reason}“` : null,
    options.interactive === false ? null : 'Klick: eintragen',
  ];
  return parts.filter(Boolean).join(' · ');
};
