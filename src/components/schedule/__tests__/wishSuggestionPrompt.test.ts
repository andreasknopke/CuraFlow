/**
 * Die Auslegung der drei Antworten auf "Mitarbeiter hier eintragen?".
 *
 * Der Dialog selbst wird in den Planansichten getestet; hier steht nur die
 * Regel, damit alle drei Ansichten dieselbe Antwort gleich verstehen.
 */
import { describe, expect, it } from 'vitest';

import {
  canDiscardSuggestion,
  isSuggestionAnswer,
  resolveSuggestionAnswer,
} from '@/components/schedule/wishSuggestionPrompt';

describe('resolveSuggestionAnswer', () => {
  it('writes only on "Ja"', () => {
    expect(resolveSuggestionAnswer('insert')).toEqual({ insert: true, discard: false });
  });

  it('discards the wish on "Nein"', () => {
    expect(resolveSuggestionAnswer('discard')).toEqual({ insert: false, discard: true });
  });

  it('does nothing on "Abbrechen"', () => {
    expect(resolveSuggestionAnswer('cancel')).toEqual({ insert: false, discard: false });
  });
});

describe('canDiscardSuggestion', () => {
  it('needs the permission and a known wish', () => {
    expect(canDiscardSuggestion({ wishId: 'w1', canDiscard: true })).toBe(true);
  });

  it('offers "Nein" without the approval permission', () => {
    // "Nein" writes a decision status, which needs can_approve_wishes.
    expect(canDiscardSuggestion({ wishId: 'w1', canDiscard: false })).toBe(false);
  });

  it('offers "Nein" when the wish has no id to update', () => {
    expect(canDiscardSuggestion({ wishId: '', canDiscard: true })).toBe(false);
  });
});

describe('isSuggestionAnswer', () => {
  it('accepts the three answers', () => {
    expect(['insert', 'discard', 'cancel'].every(isSuggestionAnswer)).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isSuggestionAnswer('yes')).toBe(false);
    expect(isSuggestionAnswer(null)).toBe(false);
  });
});
