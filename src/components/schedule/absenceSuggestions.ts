/**
 * CuraFlow — offene Abwesenheitswünsche als Vorschlag in den Plänen
 *
 * Ein `AbsenceRequest` ist das Gegenstück zum Dienstwunsch: Urlaub, Frei oder
 * Dienstreise, beantragt von der Person und noch nicht entschieden. Anders als
 * beim Dienstwunsch gibt es keinen Zwischenzustand — `pending` ist bereits der
 * Vorschlag. Entschieden wird über `approved` (daraus entsteht die Abwesenheit)
 * oder `rejected`.
 *
 * Die Pläne zeigen den Antrag deshalb dort, wo die Abwesenheit landen würde:
 * im Wochenplan in der Zeile der Abwesenheit, im Mitarbeiterplan in der Zelle
 * der Person und in der Dienstbesetzung als Vermerk im Personen-Picker. Ein
 * Vorschlag belegt nichts — er ist ein Hinweis, bis jemand entscheidet.
 *
 * Die Regeln liegen hier ohne React, damit alle Ansichten gleich entscheiden.
 *
 * @module components/schedule/absenceSuggestions
 */

import { OPEN_ABSENCE_REQUEST_STATUSES } from '@/components/vacation/absenceRequestUtils';

/** Abwesenheiten, die beantragt werden können (siehe `REQUEST_ABSENCE_POSITIONS`). */
export const ABSENCE_REQUEST_POSITIONS = ['Urlaub', 'Frei', 'Dienstreise'] as const;

export type AbsenceRequestPosition = (typeof ABSENCE_REQUEST_POSITIONS)[number];

/** Was die Pläne über einen Antrag wissen müssen. */
export interface AbsenceSuggestion {
  /** `AbsenceRequest.id`. */
  id: string;
  /** Mandanten-Mitarbeiter (aus `source_tenant_doctor_id`). */
  doctorId: string;
  /** ISO-Tag, `yyyy-MM-dd`. */
  date: string;
  position: string;
  status: string;
  reason?: string | null;
}

/** Eine Zeile aus `GET /api/absence-requests`; die Felder heißen dort anders. */
export interface AbsenceRequestLike {
  id?: string | null;
  /** Master-DB verknüpft den Antrag über diesen beiden Feldern. */
  source_tenant_doctor_id?: string | null;
  doctor_id?: string | null;
  date?: string | null;
  position?: string | null;
  status?: string | null;
  reason?: string | null;
}

/** Tagesteil eines DB-Wertes (`Date`/Timestamp → `yyyy-MM-dd`). */
const toDateOnly = (value: unknown): string => {
  if (!value) return '';
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${value.getFullYear()}-${month}-${day}`;
  }
  const text = String(value);
  const match = /^\d{4}-\d{2}-\d{2}/.exec(text);
  return match ? match[0] : '';
};

/**
 * Normalisiert eine API-Zeile. Ein Antrag ohne id, Mitarbeiter oder Tag kann in
 * keiner Zelle erscheinen und fällt hier heraus — lieber nichts anzeigen als
 * einen Vorschlag, der sich nicht entscheiden lässt.
 */
export const normalizeAbsenceSuggestion = (row: AbsenceRequestLike | null | undefined): AbsenceSuggestion | null => {
  const id = row?.id ? String(row.id) : '';
  const doctorId = String(row?.source_tenant_doctor_id ?? row?.doctor_id ?? '');
  const date = toDateOnly(row?.date);
  const position = String(row?.position ?? '');
  if (!id || !doctorId || !date || !position) return null;
  return {
    id,
    doctorId,
    date,
    position,
    status: String(row?.status ?? 'pending'),
    reason: row?.reason ?? null,
  };
};

/** Nur ein offener Antrag auf eine der beantragbaren Abwesenheiten ist ein Vorschlag. */
export const isAbsenceSuggestion = (entry: AbsenceSuggestion | null | undefined): boolean =>
  !!entry
  && OPEN_ABSENCE_REQUEST_STATUSES.includes(entry.status as typeof OPEN_ABSENCE_REQUEST_STATUSES[number])
  && (ABSENCE_REQUEST_POSITIONS as readonly string[]).includes(entry.position);

export const normalizeAbsenceSuggestions = (
  rows: ReadonlyArray<AbsenceRequestLike> | null | undefined,
): AbsenceSuggestion[] =>
  (rows ?? [])
    .map(normalizeAbsenceSuggestion)
    .filter((entry): entry is AbsenceSuggestion => isAbsenceSuggestion(entry));

export interface AbsenceCellSuggestionParams {
  /** Tag der Zelle, `yyyy-MM-dd`. */
  date: string;
  /** Abwesenheit der Zeile (Urlaub, Frei, Dienstreise). */
  position: string;
  /** Personen, die in dieser Zeile an dem Tag schon stehen. */
  assignedDoctorIds: ReadonlySet<string>;
  /** Personen, die an dem Tag überhaupt schon einen Eintrag haben. */
  busyDoctorIds: ReadonlySet<string>;
}

/**
 * Vorschläge für eine Abwesenheitszeile des Wochenplans.
 *
 * Eine Abwesenheitszeile nimmt beliebig viele Personen auf — Urlaub ist keine
 * Zelle mit einem Platz. Begrenzt wird deshalb nur durch die Person selbst:
 * höchstens ein Vorschlag pro Person und Zeile, und keiner für jemanden, der an
 * dem Tag schon verplant ist.
 */
export const suggestionsForAbsenceCell = (
  entries: ReadonlyArray<AbsenceSuggestion>,
  params: AbsenceCellSuggestionParams,
): AbsenceSuggestion[] => {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (entry.position !== params.position || entry.date !== params.date) return false;
    if (params.assignedDoctorIds.has(entry.doctorId)) return false;
    if (params.busyDoctorIds.has(entry.doctorId)) return false;
    if (seen.has(entry.doctorId)) return false;
    seen.add(entry.doctorId);
    return true;
  });
};

/**
 * Vorschläge für eine Personenzelle (Mitarbeiterplan): die beantragte
 * Abwesenheit dieser Person an dem Tag. Der Aufrufer zeigt sie nur in einer
 * leeren Zelle — der Mitarbeiterplan hält einen Eintrag pro Tag.
 */
export const suggestionsForEmployeeDay = (
  entries: ReadonlyArray<AbsenceSuggestion>,
  doctorId: string,
  date: string,
): AbsenceSuggestion[] => {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (entry.doctorId !== doctorId || entry.date !== date) return false;
    if (seen.has(entry.position)) return false;
    seen.add(entry.position);
    return true;
  });
};

/**
 * Offener Antrag je Person für einen Tag — der Vermerk im Personen-Picker der
 * Dienstbesetzung. Die Person bleibt auswählbar: ob sie eingeteilt wird, ist
 * eine eigene Entscheidung des Planers und lehnt den Antrag nicht ab.
 */
export const absenceRequestByDoctorForDate = (
  entries: ReadonlyArray<AbsenceSuggestion>,
  date: string,
): Map<string, AbsenceSuggestion> => {
  const map = new Map<string, AbsenceSuggestion>();
  for (const entry of entries) {
    if (entry.date !== date) continue;
    if (!map.has(entry.doctorId)) map.set(entry.doctorId, entry);
  }
  return map;
};

/** Text für den Picker-Vermerk, z. B. "Urlaub beantragt". */
export const describeAbsenceRequestMarker = (entry: Pick<AbsenceSuggestion, 'position'>): string =>
  `${entry.position} beantragt`;

/**
 * Hover-Text eines Vorschlags. Nennt die Abwesenheit, den Status und — falls
 * vorhanden — die Begründung, damit „Vorschlag" nicht mit einer bereits
 * eingetragenen Abwesenheit verwechselt wird.
 */
export const describeAbsenceSuggestion = (
  entry: AbsenceSuggestion,
  options: { interactive?: boolean } = {},
): string => {
  const parts = [
    `${entry.position} beantragt`,
    '(offen)',
    entry.reason ? `„${entry.reason}“` : null,
    options.interactive === false ? null : 'Klick: entscheiden',
  ];
  return parts.filter(Boolean).join(' · ');
};
