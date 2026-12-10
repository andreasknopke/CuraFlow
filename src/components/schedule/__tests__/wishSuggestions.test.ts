/**
 * Dienstwünsche als Vorschläge: die Regeln, die in allen drei Planansichten
 * gelten. Sie sind absichtlich frei von React und DOM — die Ansichten zeigen
 * nur, was hier entschieden wird.
 */
import { describe, expect, it } from 'vitest';

import {
  cellHasRoom,
  describeSuggestion,
  isSuggestionWish,
  suggestionsForEmployeeDay,
  suggestionsForServiceCell,
  type SuggestionWish,
} from '@/components/schedule/wishSuggestions';

const wish = (overrides: Partial<SuggestionWish> = {}): SuggestionWish => ({
  id: 'w1',
  doctor_id: 'doc-1',
  date: '2026-08-05',
  type: 'service',
  position: 'Früh',
  status: 'noted',
  priority: 'medium',
  ...overrides,
});

const empty = new Set<string>();

describe('isSuggestionWish', () => {
  it('accepts a noted service wish with a concrete service', () => {
    expect(isSuggestionWish(wish())).toBe(true);
  });

  it('accepts a pending service wish as well', () => {
    expect(isSuggestionWish(wish({ status: 'pending' }))).toBe(true);
  });

  it('rejects approved, rejected and cancel-requested wishes', () => {
    for (const status of ['approved', 'rejected', 'cancellation_requested', null]) {
      expect(isSuggestionWish(wish({ status }))).toBe(false);
    }
  });

  it('rejects avoidance and no-service wishes', () => {
    expect(isSuggestionWish(wish({ type: 'avoid_service' }))).toBe(false);
    expect(isSuggestionWish(wish({ type: 'no_service' }))).toBe(false);
  });

  it('rejects a wish without a service', () => {
    expect(isSuggestionWish(wish({ position: null }))).toBe(false);
  });
});

describe('cellHasRoom', () => {
  it('always allows an empty cell', () => {
    expect(cellHasRoom(0, false)).toBe(true);
  });

  it('only allows an occupied cell when the service allows multiple staff', () => {
    expect(cellHasRoom(1, false)).toBe(false);
    expect(cellHasRoom(1, true)).toBe(true);
  });
});

describe('suggestionsForServiceCell', () => {
  const params = {
    date: '2026-08-05',
    position: 'Früh',
    assignedDoctorIds: empty,
    busyDoctorIds: empty,
    allowsMultiple: false,
    occupancy: 0,
  };

  it('returns the wish that targets this cell', () => {
    expect(suggestionsForServiceCell([wish()], params).map((w) => w.id)).toEqual(['w1']);
  });

  it('ignores another service and another day', () => {
    expect(suggestionsForServiceCell([wish({ position: 'Spät' })], params)).toEqual([]);
    expect(suggestionsForServiceCell([wish({ date: '2026-08-06' })], params)).toEqual([]);
  });

  it('treats a wish range as every day it covers', () => {
    const rangeWish = wish({ date: null, range_start: '2026-08-01', range_end: '2026-08-10' });
    expect(suggestionsForServiceCell([rangeWish], params).map((w) => w.id)).toEqual(['w1']);
  });

  it('hides suggestions in an occupied cell without multiple occupancy', () => {
    expect(suggestionsForServiceCell([wish()], { ...params, occupancy: 1 })).toEqual([]);
  });

  it('keeps suggestions in an occupied cell that allows multiple staff', () => {
    expect(
      suggestionsForServiceCell([wish()], { ...params, occupancy: 1, allowsMultiple: true }),
    ).toHaveLength(1);
  });

  it('skips a doctor who is already assigned to this cell', () => {
    expect(
      suggestionsForServiceCell([wish()], { ...params, assignedDoctorIds: new Set(['doc-1']) }),
    ).toEqual([]);
  });

  it('skips a doctor who already works somewhere on that day', () => {
    expect(
      suggestionsForServiceCell([wish()], { ...params, busyDoctorIds: new Set(['doc-1']) }),
    ).toEqual([]);
  });

  it('lists every employee once, highest priority first', () => {
    const wishes = [
      wish({ id: 'low', doctor_id: 'doc-a', priority: 'low' }),
      wish({ id: 'high', doctor_id: 'doc-b', priority: 'high' }),
      wish({ id: 'dup', doctor_id: 'doc-a', priority: 'medium' }),
    ];
    expect(suggestionsForServiceCell(wishes, params).map((w) => w.id)).toEqual(['high', 'low']);
  });
});

describe('suggestionsForEmployeeDay', () => {
  it('returns the services that employee wished for that day', () => {
    const wishes = [
      wish({ id: 'a', position: 'Früh' }),
      wish({ id: 'b', position: 'Spät' }),
      wish({ id: 'other', doctor_id: 'doc-2' }),
    ];
    expect(
      suggestionsForEmployeeDay(wishes, 'doc-1', '2026-08-05').map((w) => w.position),
    ).toEqual(['Früh', 'Spät']);
  });

  it('deduplicates the same service and ignores rejected wishes', () => {
    const wishes = [
      wish({ id: 'a' }),
      wish({ id: 'b' }),
      wish({ id: 'c', status: 'rejected' }),
    ];
    expect(suggestionsForEmployeeDay(wishes, 'doc-1', '2026-08-05').map((w) => w.id)).toEqual(['a']);
  });
});

describe('describeSuggestion', () => {
  it('names the service, the status and the requested window', () => {
    const text = describeSuggestion(wish({
      requested_time_window_start: '07:00:00',
      requested_time_window_end: '15:00:00',
    }));
    expect(text).toContain('Dienstwunsch Früh');
    expect(text).toContain('vermerkt');
    expect(text).toContain('07:00–15:00 Uhr');
    expect(text).toContain('Klick: eintragen');
  });

  it('omits the window when the wish has none', () => {
    expect(describeSuggestion(wish())).not.toContain('Uhr');
  });
});
