/**
 * Offene Abwesenheitswünsche: dieselben Regeln wie bei den Dienstwünschen, aber
 * eine eigene Datenquelle (Master-DB) und ein anderer „Platz"-Begriff — eine
 * Abwesenheitszeile nimmt beliebig viele Personen auf.
 */
import { describe, expect, it } from 'vitest';

import {
  absenceRequestByDoctorForDate,
  describeAbsenceRequestMarker,
  describeAbsenceSuggestion,
  isAbsenceSuggestion,
  normalizeAbsenceSuggestion,
  normalizeAbsenceSuggestions,
  suggestionsForAbsenceCell,
  suggestionsForEmployeeDay,
  type AbsenceSuggestion,
} from '@/components/schedule/absenceSuggestions';

const entry = (overrides: Partial<AbsenceSuggestion> = {}): AbsenceSuggestion => ({
  id: 'ar-1',
  doctorId: 'doc-1',
  date: '2026-08-05',
  position: 'Urlaub',
  status: 'pending',
  ...overrides,
});

const empty = new Set<string>();

describe('normalizeAbsenceSuggestion', () => {
  it('maps the API row to the plan shape', () => {
    expect(normalizeAbsenceSuggestion({
      id: 'ar-1',
      source_tenant_doctor_id: 'doc-1',
      date: '2026-08-05',
      position: 'Urlaub',
      status: 'pending',
      reason: 'Hochzeit',
    })).toEqual({
      id: 'ar-1',
      doctorId: 'doc-1',
      date: '2026-08-05',
      position: 'Urlaub',
      status: 'pending',
      reason: 'Hochzeit',
    });
  });

  it('truncates a timestamp to the day', () => {
    expect(normalizeAbsenceSuggestion({
      id: 'ar-1', source_tenant_doctor_id: 'd', date: '2026-08-05T00:00:00.000Z', position: 'Frei',
    })?.date).toBe('2026-08-05');
  });

  it('falls back to the local doctor id the API may send instead', () => {
    expect(normalizeAbsenceSuggestion({
      id: 'ar-1', doctor_id: 'doc-9', date: '2026-08-05', position: 'Frei',
    })?.doctorId).toBe('doc-9');
  });

  it('drops a request that cannot be decided (no id, doctor or day)', () => {
    expect(normalizeAbsenceSuggestion({ date: '2026-08-05', position: 'Urlaub' })).toBeNull();
    expect(normalizeAbsenceSuggestion({ id: 'x', position: 'Urlaub' })).toBeNull();
    expect(normalizeAbsenceSuggestion(null)).toBeNull();
  });
});

describe('isAbsenceSuggestion', () => {
  it('accepts a pending request for a requestable absence', () => {
    expect(isAbsenceSuggestion(entry())).toBe(true);
    expect(isAbsenceSuggestion(entry({ position: 'Frei' }))).toBe(true);
    expect(isAbsenceSuggestion(entry({ position: 'Dienstreise' }))).toBe(true);
  });

  it('accepts a noted request — merken is not a decision', () => {
    expect(isAbsenceSuggestion(entry({ status: 'noted' }))).toBe(true);
  });

  it('rejects decided requests', () => {
    expect(isAbsenceSuggestion(entry({ status: 'approved' }))).toBe(false);
    expect(isAbsenceSuggestion(entry({ status: 'rejected' }))).toBe(false);
  });

  it('rejects an absence that cannot be requested', () => {
    expect(isAbsenceSuggestion(entry({ position: 'Krank' }))).toBe(false);
    expect(isAbsenceSuggestion(null)).toBe(false);
  });
});

describe('normalizeAbsenceSuggestions', () => {
  it('keeps only the open, requestable rows', () => {
    const rows = [
      { id: 'a', source_tenant_doctor_id: 'd1', date: '2026-08-05', position: 'Urlaub', status: 'pending' },
      { id: 'b', source_tenant_doctor_id: 'd1', date: '2026-08-06', position: 'Urlaub', status: 'approved' },
      { id: 'c', source_tenant_doctor_id: 'd1', date: '2026-08-07', position: 'Krank', status: 'pending' },
      { id: 'd', source_tenant_doctor_id: 'd1', date: '2026-08-08', position: 'Frei', status: 'noted' },
    ];
    expect(normalizeAbsenceSuggestions(rows).map((r) => r.id)).toEqual(['a', 'd']);
    expect(normalizeAbsenceSuggestions(null)).toEqual([]);
  });
});

describe('suggestionsForAbsenceCell', () => {
  const params = {
    date: '2026-08-05',
    position: 'Urlaub',
    assignedDoctorIds: empty,
    busyDoctorIds: empty,
  };

  it('returns every open request for that absence and day', () => {
    const entries = [entry(), entry({ id: 'ar-2', doctorId: 'doc-2' })];
    expect(suggestionsForAbsenceCell(entries, params)).toHaveLength(2);
  });

  it('ignores another absence and another day', () => {
    expect(suggestionsForAbsenceCell([entry({ position: 'Frei' })], params)).toEqual([]);
    expect(suggestionsForAbsenceCell([entry({ date: '2026-08-06' })], params)).toEqual([]);
  });

  it('skips a person already standing in that row', () => {
    expect(suggestionsForAbsenceCell([entry()], { ...params, assignedDoctorIds: new Set(['doc-1']) }))
      .toEqual([]);
  });

  it('skips a person who already works that day', () => {
    expect(suggestionsForAbsenceCell([entry()], { ...params, busyDoctorIds: new Set(['doc-1']) }))
      .toEqual([]);
  });

  it('lists a person once', () => {
    const entries = [entry(), entry({ id: 'ar-2' })];
    expect(suggestionsForAbsenceCell(entries, params).map((r) => r.id)).toEqual(['ar-1']);
  });
});

describe('suggestionsForEmployeeDay', () => {
  it('returns the absence that person requested on that day', () => {
    const entries = [
      entry(),
      entry({ id: 'ar-2', doctorId: 'doc-2' }),
      entry({ id: 'ar-3', position: 'Frei' }),
    ];
    expect(suggestionsForEmployeeDay(entries, 'doc-1', '2026-08-05').map((r) => r.id))
      .toEqual(['ar-1', 'ar-3']);
  });

  it('is empty for another day', () => {
    expect(suggestionsForEmployeeDay([entry()], 'doc-1', '2026-08-06')).toEqual([]);
  });
});

describe('absenceRequestByDoctorForDate', () => {
  it('maps the open request per person for one day', () => {
    const entries = [
      entry(),
      entry({ id: 'ar-2', doctorId: 'doc-2', position: 'Dienstreise' }),
      entry({ id: 'ar-3', doctorId: 'doc-3', date: '2026-08-06' }),
    ];
    const map = absenceRequestByDoctorForDate(entries, '2026-08-05');
    expect(map.get('doc-1')?.position).toBe('Urlaub');
    expect(map.get('doc-2')?.position).toBe('Dienstreise');
    expect(map.has('doc-3')).toBe(false);
  });
});

describe('describeAbsenceRequestMarker / describeAbsenceSuggestion', () => {
  it('names the requested absence in the picker', () => {
    expect(describeAbsenceRequestMarker({ position: 'Urlaub' })).toBe('Urlaub beantragt');
  });

  it('explains the chip including the reason', () => {
    const text = describeAbsenceSuggestion(entry({ reason: 'Hochzeit' }));
    expect(text).toContain('Urlaub beantragt');
    expect(text).toContain('offen');
    expect(text).toContain('Hochzeit');
    expect(text).toContain('entscheiden');
  });

  it('omits the call to action in a read-only view', () => {
    expect(describeAbsenceSuggestion(entry(), { interactive: false })).not.toContain('entscheiden');
  });
});
