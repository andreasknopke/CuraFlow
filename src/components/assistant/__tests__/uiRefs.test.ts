/**
 * Marker parsing for guide steps (ADR-0006).
 *
 * The parser is the contract between the authored guide and the rendered chip.
 * A marker that is not parsed shows up verbatim to the user, so these tests pin
 * the exact boundaries rather than only the happy path.
 */

import { describe, expect, it } from 'vitest';

import { parseUiRefs, splitStep } from '@/components/assistant/uiRefs';

describe('parseUiRefs', () => {
    it('finds every marker kind', () => {
        const refs = parseUiRefs(
            'Klicke {{button:Teammitglied hinzufügen}}, dann {{tab:Qualifikationen}}. '
            + 'Menü {{menu:Exportieren/Drucken}}, Zahnrad {{icon:Settings2}}.',
        );

        expect(refs).toEqual([
            { kind: 'button', value: 'Teammitglied hinzufügen' },
            { kind: 'tab', value: 'Qualifikationen' },
            { kind: 'menu', value: 'Exportieren/Drucken' },
            { kind: 'icon', value: 'Settings2' },
        ]);
    });

    it('returns nothing for a step without markers', () => {
        expect(parseUiRefs('Öffne **Wochenplan**.')).toEqual([]);
    });

    it('trims whitespace inside a marker', () => {
        expect(parseUiRefs('{{ button: Team }}')).toEqual([{ kind: 'button', value: 'Team' }]);
    });
});

describe('splitStep', () => {
    it('keeps the surrounding text in order', () => {
        const parts = splitStep('Klicke {{button:Team}} und speichere.');

        expect(parts).toEqual([
            { text: 'Klicke ' },
            { uiRef: { kind: 'button', value: 'Team' } },
            { text: ' und speichere.' },
        ]);
    });

    it('handles a marker at the very start and the very end', () => {
        expect(splitStep('{{icon:Plus}}')).toEqual([
            { uiRef: { kind: 'icon', value: 'Plus' } },
        ]);

        expect(splitStep('Öffne {{tab:Liste}}')).toEqual([
            { text: 'Öffne ' },
            { uiRef: { kind: 'tab', value: 'Liste' } },
        ]);
    });

    it('leaves an unknown marker as literal text so nothing disappears', () => {
        // A typo shows up on screen instead of silently vanishing — which is the
        // failure mode that makes a wrong instruction look right.
        expect(splitStep('Klicke {{knopf:X}}.')).toEqual([{ text: 'Klicke {{knopf:X}}.' }]);
    });

    it('handles two adjacent markers', () => {
        expect(splitStep('{{icon:Plus}}{{tab:A}}')).toEqual([
            { uiRef: { kind: 'icon', value: 'Plus' } },
            { uiRef: { kind: 'tab', value: 'A' } },
        ]);
    });
});
