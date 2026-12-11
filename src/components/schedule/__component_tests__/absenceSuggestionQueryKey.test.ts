/**
 * Der Plan liest **offene** Abwesenheitsanträge (`pending,noted`), das Dashboard
 * daneben nur `pending`. Beide dürfen sich keinen Query-Key teilen: sonst
 * überschreibt das Ergebnis der einen Abfrage den Cache der anderen, und ein
 * gemerkter Antrag verschwindet aus dem Plan, sobald das Dashboard neu lädt.
 *
 * Invalidierungen laufen über das gemeinsame Präfix `['absence-requests']` und
 * treffen weiterhin beide Abfragen.
 */
import { describe, expect, it } from 'vitest';

import { OPEN_ABSENCE_REQUESTS_KEY } from '@/components/schedule/useAbsenceSuggestions';

/** Der Schlüssel, den die Dashboard-Karte „Urlaubsanträge“ benutzt. */
const DASHBOARD_KEY = ['absence-requests', 'pending'];

describe('OPEN_ABSENCE_REQUESTS_KEY', () => {
  it('does not collide with the dashboard query', () => {
    expect(OPEN_ABSENCE_REQUESTS_KEY).not.toEqual(DASHBOARD_KEY);
  });

  it('shares the cache prefix, so one invalidation refreshes both', () => {
    expect(OPEN_ABSENCE_REQUESTS_KEY[0]).toBe(DASHBOARD_KEY[0]);
  });

  it('names the wider filter it actually requests', () => {
    // `pending` wäre irreführend: der Plan holt auch gemerkte Anträge.
    expect(OPEN_ABSENCE_REQUESTS_KEY).toEqual(['absence-requests', 'open']);
  });
});
