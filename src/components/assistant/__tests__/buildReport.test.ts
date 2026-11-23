/**
 * The pre-filled bug report (ADR-0006).
 *
 * The report is only useful if support can reproduce the answer from it. These
 * tests pin the fields that make that possible — the question, the chosen
 * capability, the mechanism, the catalog version — and the property that the
 * text is a starting point rather than a verdict: it must say what is missing.
 */

import { describe, expect, it } from 'vitest';

import { buildAnswerReport } from '@/components/assistant/buildReport';
import type { AssistantAnswer, AssistantCapability } from '@/types';

const CAPABILITY: AssistantCapability = {
    id: 'shift.assign',
    label: 'Dienst eintragen',
    aliases: ['Dienst eintragen', 'Mitarbeiter einteilen'],
    summary: 'Place a doctor into a position on a date.',
    module: 'schedule',
    ui: 'Schedule',
    status: 'verified',
    audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
    prerequisites: [],
    steps: [
        'Öffne **Wochenplan**.',
        'Klicke {{button:Teammitglied hinzufügen}}.',
        'Ziehe einen Mitarbeiter {{icon:Settings}} in die Zelle.',
    ],
    note: 'Dienstwünsche werden automatisch genehmigt.',
};

const MATCHED: AssistantAnswer = {
    matched: true,
    capability: CAPABILITY,
    suggestions: [],
    clarify: null,
    source: 'llm',
    catalogVersion: 3,
};

const NOT_MATCHED: AssistantAnswer = {
    matched: false,
    capability: null,
    suggestions: [{ ...CAPABILITY, id: 'wish.create', label: 'Wunsch eintragen' }],
    clarify: null,
    source: 'none',
    catalogVersion: 3,
};

describe('buildAnswerReport', () => {
    it('puts the question in the title so the inbox is sortable', () => {
        const { title } = buildAnswerReport('Wo trage ich einen Dienst ein?', MATCHED, 3);

        expect(title).toContain('Wo trage ich einen Dienst ein?');
        expect(title.startsWith('Falsche Assistenten-Antwort')).toBe(true);
    });

    it('truncates a long question in the title but keeps it whole in the body', () => {
        const long = `Wie ${'sehr '.repeat(40)}lange Frage`;

        const { title, description } = buildAnswerReport(long, MATCHED, 3);

        expect(title.length).toBeLessThan(120);
        expect(title.endsWith('…“')).toBe(true);
        expect(description).toContain(long.trim());
    });

    it('names the capability, its page and its status', () => {
        const { description } = buildAnswerReport('Wo trage ich einen Dienst ein?', MATCHED, 3);

        expect(description).toContain('shift.assign');
        expect(description).toContain('Dienst eintragen');
        expect(description).toContain('Schedule');
        expect(description).toContain('verified');
    });

    it('quotes the steps as the user saw them, with markers resolved', () => {
        const { description } = buildAnswerReport('Wo trage ich einen Dienst ein?', MATCHED, 3);

        expect(description).toContain('1. Öffne Wochenplan.');
        // A button marker becomes its label, an icon marker a described symbol —
        // support must not have to decode the guide syntax.
        expect(description).toContain('„Teammitglied hinzufügen“');
        expect(description).toContain('[Symbol Settings]');
        expect(description).not.toContain('{{');
        expect(description).not.toContain('**');
    });

    it('includes the note when the answer showed one', () => {
        const { description } = buildAnswerReport('Wo trage ich einen Dienst ein?', MATCHED, 3);

        expect(description).toContain('Dienstwünsche werden automatisch genehmigt.');
    });

    it('records the mechanism and the catalog version', () => {
        const { description } = buildAnswerReport('Wo trage ich einen Dienst ein?', MATCHED, 3);

        expect(description).toContain('Quelle der Antwort: llm');
        expect(description).toContain('Katalog-Version: 3');
    });

    it('says the version is unknown rather than inventing one', () => {
        const { description } = buildAnswerReport('Frage', MATCHED, null);

        expect(description).toContain('Katalog-Version: unbekannt');
    });

    it('turns a no-match answer into a report that asks for the right function', () => {
        const { title, description } = buildAnswerReport('Wie beantrage ich Urlaub?', NOT_MATCHED, 3);

        expect(title).toContain('nicht');
        expect(description).toContain('keine Funktion gefunden');
        expect(description).toContain('wish.create');
        expect(description).toContain('Die richtige Funktion ist: (bitte ergänzen)');
    });

    it('always leaves a place for the reporter to say what was wrong', () => {
        for (const answer of [MATCHED, NOT_MATCHED]) {
            const { description } = buildAnswerReport('Frage', answer, 1);
            expect(description).toContain('Was war falsch?');
        }
    });
});
