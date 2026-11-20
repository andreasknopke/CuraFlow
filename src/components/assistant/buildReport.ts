/**
 * Turns an assistant answer into a prefilled bug report (ADR-0006).
 *
 * The assistant's failure mode is confident silence: a wrong answer looks like a
 * right one, and nothing is logged that would let support reconstruct it. The
 * report button is the human in that loop — but only if the report already
 * contains what makes the answer reproducible:
 *
 * - the question, exactly as typed
 * - which capability was chosen, and by which mechanism (`llm` or the alias
 *   fallback), because the two fail differently
 * - the page and the steps *as the user saw them*, not as the catalog has them
 *   now — a catalog edit between the answer and the report would otherwise make
 *   the report describe something else
 *
 * The text lands in an editable textarea, so the reporter can remove anything
 * personal. That is deliberate: the question can contain a name, and the rule
 * against logging questions applies to logs, not to a message the user chooses
 * to send and can read before sending.
 */

import type { AssistantAnswer, AssistantCapability } from '@/types';

export interface ReportPrefill {
    title: string;
    description: string;
}

/**
 * How much of the question the title quotes. The title is a ticket subject line:
 * it has to stay scannable next to a fixed prefix, and the full question is one
 * line below in the body anyway.
 */
const TITLE_MAX = 70;

function stripMarkers(step: string): string {
    return step
        .replace(/\{\{\s*(button|tab|menu|icon)\s*:\s*([^}]+?)\s*\}\}/g, (_m, kind, value) =>
            kind === 'icon' ? `[Symbol ${value}]` : `„${value}“`)
        .replace(/\*\*/g, '');
}

function describeCapability(capability: AssistantCapability): string {
    const lines = [
        `Funktion: ${capability.label}`,
        `Kennung:   ${capability.id}`,
        `Seite:     ${capability.ui ?? '— (keine Seite hinterlegt)'}`,
        `Status:    ${capability.status}`,
    ];

    if (capability.steps.length > 0) {
        lines.push('', 'Schritte, wie sie angezeigt wurden:');
        for (const [index, step] of capability.steps.entries()) {
            lines.push(`  ${index + 1}. ${stripMarkers(step)}`);
        }
    } else {
        lines.push('', 'Schritte: keine hinterlegt.');
    }

    if (capability.note) {
        lines.push('', `Hinweis: ${capability.note}`);
    }

    return lines.join('\n');
}

/**
 * Builds the report for an answer the user says is wrong.
 *
 * `matched: false` is not an error — "nichts gefunden" can be the wrong answer
 * too, and then the suggestions are what the reporter saw.
 */
export function buildAnswerReport(
    question: string,
    answer: AssistantAnswer,
    catalogVersion: number | null,
): ReportPrefill {
    const asked = question.trim();
    const shortQuestion = asked.length > TITLE_MAX ? `${asked.slice(0, TITLE_MAX - 1)}…` : asked;

    const title = answer.clarify
        // A counter-question is not a "not found": the reporter is telling us
        // the offered places were the wrong ones, and the title has to say so.
        ? `Assistent hat bei „${shortQuestion}“ die falschen Orte angeboten`
        : answer.matched && answer.capability
            ? `Falsche Assistenten-Antwort zu „${shortQuestion}“`
            : `Assistent findet „${shortQuestion}“ nicht, obwohl es die Funktion gibt`;

    const lines = [
        'Der Hilfe-Assistent hat eine falsche Antwort gegeben.',
        '',
        'Frage:',
        `  ${asked}`,
        '',
    ];

    if (answer.matched && answer.capability) {
        lines.push(describeCapability(answer.capability));
    } else if (answer.clarify) {
        // The reporter saw a question, not an answer, so an answer description
        // here would describe something they never saw.
        lines.push(
            'Ergebnis: Rückfrage statt Antwort.',
            '',
            `Gefragt wurde: ${answer.clarify.question}`,
            'Angeboten wurden:',
            ...answer.clarify.options.map((option) => `  - ${option.pageLabel}: ${option.hint} (${option.capability.id})`),
            '',
            'Der richtige Ort ist: (bitte ergänzen)',
        );
    } else {
        lines.push('Ergebnis: keine Funktion gefunden.');
        const suggestions = answer.suggestions.map((s) => `  - ${s.label} (${s.id})`);
        lines.push(
            '',
            suggestions.length > 0
                ? `Vorschläge, wie sie angezeigt wurden:\n${suggestions.join('\n')}`
                : 'Vorschläge: keine.',
            '',
            'Die richtige Funktion ist: (bitte ergänzen)',
        );
    }

    lines.push(
        '',
        '---',
        `Quelle der Antwort: ${answer.source}`,
        `Katalog-Version: ${catalogVersion ?? 'unbekannt'}`,
        '',
        'Was war falsch? (bitte ergänzen: Seite, Schritt oder Bezeichnung)',
    );

    return { title, description: lines.join('\n') };
}
