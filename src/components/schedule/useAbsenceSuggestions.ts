/**
 * CuraFlow — offene Abwesenheitswünsche für die Planansichten
 *
 * Anträge liegen in der Master-DB und kommen über `GET /api/absence-requests`.
 * Die drei Pläne brauchen dieselbe Liste, deshalb gibt es einen Query-Key und
 * diesen Hook: derselbe Schlüssel wie im Dashboard
 * (`['absence-requests', 'pending']`), damit eine Entscheidung dort und hier
 * dieselbe Aktualisierung auslöst.
 *
 * @module components/schedule/useAbsenceSuggestions
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/api/client';
import {
  normalizeAbsenceSuggestions,
  type AbsenceRequestLike,
  type AbsenceSuggestion,
} from './absenceSuggestions';
import { OPEN_ABSENCE_REQUEST_STATUSES } from '@/components/vacation/absenceRequestUtils';

/**
 * Eigener Query-Key des Plans: Er liest **offene** Anträge (`pending,noted`),
 * das Dashboard daneben nur `pending`. Beide teilen sich den Schlüssel nicht —
 * sonst überschreibt das Ergebnis der einen Abfrage den Cache der anderen, und
 * ein gemerkter Antrag verschwände aus dem Plan, sobald das Dashboard neu lädt.
 *
 * Invalidierungen laufen über das gemeinsame Präfix `['absence-requests']` und
 * treffen damit weiterhin beide Abfragen.
 */
export const OPEN_ABSENCE_REQUESTS_KEY = ['absence-requests', 'open'] as const;

interface AbsenceRequestsResponse {
  requests?: AbsenceRequestLike[];
}

/**
 * Offene Abwesenheitswünsche des Mandanten — `pending` und `noted`, denn
 * „gemerkt“ ist genauso offen wie „ausstehend“. Beide Status kommen in einer
 * Anfrage (der Server akzeptiert eine kommaseparierte Liste).
 *
 * `enabled` ist der Anzeige-Schalter: ohne eingeschaltete Vorschläge lädt die
 * Ansicht die Anträge nicht — ein reiner Anzeige-Wunsch soll keine zusätzliche
 * Anfrage auslösen.
 */
export function useAbsenceSuggestions(enabled: boolean): AbsenceSuggestion[] {
  const { data } = useQuery({
    queryKey: OPEN_ABSENCE_REQUESTS_KEY,
    queryFn: async (): Promise<AbsenceRequestLike[]> => {
      const response = await api.request(
        `/api/absence-requests?status=${OPEN_ABSENCE_REQUEST_STATUSES.join(',')}`,
      ) as AbsenceRequestsResponse;
      return Array.isArray(response?.requests) ? response.requests : [];
    },
    enabled,
    staleTime: 30 * 1000,
  });

  return useMemo(() => normalizeAbsenceSuggestions(data), [data]);
}
