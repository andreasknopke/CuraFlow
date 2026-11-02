/**
 * Answers "where do I find this function?" from the capability catalog (ADR-0006).
 *
 * The catalog is the only source of truth here. An LLM may choose *which*
 * capability a question is about, but it never writes the answer: the label,
 * the page and the steps come from the generated navigator artifact, which is
 * gated by `catalog:check`. A model that is allowed to phrase navigation
 * instructions would invent pages and buttons, and those would be
 * indistinguishable from the real ones — the same failure ADR-0003 rules out for
 * gap handling.
 *
 * So the model's whole job is disambiguation. Its output is validated against
 * the candidate list: an id that is not in that list is treated as "no match",
 * never as an answer.
 *
 * Without a configured LLM the resolver falls back to alias matching, so the
 * feature degrades to something useful instead of disappearing. That fallback
 * is also what makes the tests deterministic.
 */

import navigatorJson from '../catalog/generated/catalog.navigator.json' with { type: 'json' };

export interface NavigatorCapability {
    id: string;
    label: string;
    aliases: string[];
    module: string;
    ui: string | null;
    status: string;
    steps: string[];
    note: string | null;
}

export interface AssistantAnswer {
    /** False when nothing plausibly matched; `suggestions` carries the nearest. */
    matched: boolean;
    capability: NavigatorCapability | null;
    suggestions: NavigatorCapability[];
    /** Which mechanism produced the match, for support and for tests. */
    source: 'llm' | 'alias' | 'none';
}

const CAPABILITIES = (navigatorJson as { capabilities: NavigatorCapability[] }).capabilities;

const REQUEST_TIMEOUT_MS = 12_000;
const MAX_SUGGESTIONS = 3;
/** Below this alias score a capability is a suggestion, not an answer. */
const MATCH_THRESHOLD = 0.5;

/**
 * Question words and filler. Dropped before scoring so "wo finde ich den
 * Dienstplan" measures the two words that carry meaning, not the six that do
 * not.
 */
const STOPWORDS = new Set([
    'wie', 'wo', 'was', 'wer', 'wann', 'warum', 'welche', 'welcher', 'welches',
    'kann', 'koennen', 'kannst', 'ich', 'man', 'wir', 'sie', 'er', 'es',
    'ein', 'eine', 'einen', 'einem', 'einer', 'eines', 'der', 'die', 'das',
    'den', 'dem', 'des', 'und', 'oder', 'ist', 'sind', 'wird', 'werden',
    'gibt', 'es', 'fuer', 'mit', 'ohne', 'zu', 'im', 'in', 'an', 'auf', 'aus',
    'bei', 'nach', 'von', 'vom', 'zum', 'zur', 'muss', 'soll', 'sollte',
    'mich', 'mir', 'mein', 'meine', 'meinen', 'mochte', 'moechte', 'haben',
    'habe', 'hat', 'bitte', 'mal', 'denn', 'auch', 'noch', 'hier',
    'finde', 'finden', 'suche', 'suchen', 'gehe', 'gehoert', 'gehort',
]);

const UMLAUTS: Record<string, string> = {
    'ä': 'a', 'ö': 'o', 'ü': 'u', 'ß': 'ss', 'é': 'e', 'è': 'e', 'á': 'a',
};

/**
 * Verbs every capability in the catalog shares ("eintragen", "ändern"…). They
 * are content words in a sentence but not discriminating here: a question that
 * only overlaps on one of these says nothing about *which* function is meant.
 * A match therefore needs at least one token outside this list.
 */
const GENERIC_VERBS = new Set([
    'eintragen', 'eintrag', 'setzen', 'aendern', 'andern', 'loeschen', 'loschen',
    'anlegen', 'erstellen', 'bearbeiten', 'oeffnen', 'offnen', 'ansehen',
    'pflegen', 'verwalten', 'zeigen', 'finden',
]);

export function normalize(text: string): string {
    return text
        .toLowerCase()
        .replace(/[äöüßéèá]/g, (ch) => UMLAUTS[ch] ?? ch)
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function meaningfulTokens(text: string): string[] {
    return normalize(text)
        .split(' ')
        .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

/** Crude stem: German inflections change the tail, rarely the first five letters. */
function stem(token: string): string {
    return token.length > 5 ? token.slice(0, token.length - 2) : token;
}

function matchesToken(token: string, haystack: string, hayTokens: Set<string>): boolean {
    if (hayTokens.has(token)) return true;

    const base = stem(token);
    if (base.length >= 4 && haystack.includes(base)) return true;

    // The question often uses a compound where the catalog uses the parts:
    // "dienstplan" against "dienst eintragen".
    return base.length >= 4 && hayTokens.size > 0
        && [...hayTokens].some((word) => word.length >= 4 && token.includes(word));
}

interface ScoreDetail {
    /** 0..1: share of the question's meaningful tokens the capability covers. */
    score: number;
    /** How many of those matches come from a discriminating word. */
    contentHits: number;
}

function scoreCapability(question: string, capability: NavigatorCapability): ScoreDetail {
    const tokens = meaningfulTokens(question);
    if (tokens.length === 0) return { score: 0, contentHits: 0 };

    const haystack = normalize(
        [capability.label, ...capability.aliases, capability.module].join(' '),
    );
    const hayTokens = new Set(haystack.split(' '));

    let hits = 0;
    let contentHits = 0;
    for (const token of tokens) {
        if (!matchesToken(token, haystack, hayTokens)) continue;
        hits += 1;
        if (!GENERIC_VERBS.has(token)) contentHits += 1;
    }

    return { score: hits / tokens.length, contentHits };
}

/** Raw overlap for one capability; exported for tests and for ranking. */
export function aliasScore(question: string, capability: NavigatorCapability): number {
    return scoreCapability(question, capability).score;
}

/**
 * The best capability the question plausibly names, or null.
 *
 * A shared generic verb is not enough: "Rechnung eintragen" overlaps 50% with
 * "Dienst eintragen" and must still answer "not found", because a wrong page is
 * worse than no page.
 */
export function bestAliasMatch(question: string): NavigatorCapability | null {
    const ranked = rankByAlias(question);
    const best = ranked[0];
    if (!best || best.score < MATCH_THRESHOLD || best.contentHits === 0) return null;
    return best.capability;
}

function rankByAlias(question: string): Array<{ capability: NavigatorCapability } & ScoreDetail> {
    return CAPABILITIES
        .map((capability) => ({ capability, ...scoreCapability(question, capability) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || b.contentHits - a.contentHits);
}

function llmConfig(): { baseUrl: string; model: string } | null {
    const baseUrl = process.env.LLM_CHAT_BASE_URL ?? process.env.LLM_VISION_BASE_URL;
    const model = process.env.LLM_CHAT_MODEL ?? process.env.LLM_VISION_MODEL;
    if (!baseUrl || !model) return null;
    return { baseUrl: baseUrl.replace(/\/$/, ''), model };
}

function buildPrompt(question: string): { system: string; user: string } {
    const list = CAPABILITIES
        .map((c) => `- ${c.id} | ${c.label} | ${c.module} | ${c.aliases.join(' / ')}`)
        .join('\n');

    return {
        system: [
            'You map a German question about a hospital scheduling application to exactly one',
            'function id from a fixed list.',
            '',
            'Answer with JSON and nothing else.',
            'Shape: {"id": "<id from the list>"} or {"id": null}.',
            '',
            'Rules:',
            '- Never invent an id. An id that is not in the list is a wrong answer.',
            '- Use null when no function plausibly answers the question. null is a valid',
            '  and expected answer, not a failure.',
            '- Choose by what the user wants to accomplish, not by shared words alone.',
            '',
            'Available functions:',
            list,
        ].join('\n'),
        user: question,
    };
}

function extractId(body: unknown): string | null {
    if (typeof body !== 'object' || body === null) return null;
    const choices = (body as { choices?: unknown }).choices;
    if (!Array.isArray(choices) || choices.length === 0) return null;

    const message = (choices[0] as { message?: { content?: unknown } }).message;
    const content = message?.content;
    if (typeof content !== 'string') return null;

    const start = content.indexOf('{');
    const end = content.lastIndexOf('}');
    if (start < 0 || end <= start) return null;

    try {
        const parsed: unknown = JSON.parse(content.slice(start, end + 1));
        if (typeof parsed !== 'object' || parsed === null) return null;
        const id = (parsed as { id?: unknown }).id;
        return typeof id === 'string' ? id : null;
    } catch {
        return null;
    }
}

/**
 * Asks the model to pick a capability. Returns null when the model is not
 * configured, unreachable, or answered with anything that is not a candidate id
 * — in which case the caller falls back to alias matching.
 */
async function chooseWithLlm(question: string): Promise<string | null> {
    const config = llmConfig();
    if (!config) return null;

    const { system, user } = buildPrompt(question);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(`${config.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
                model: config.model,
                temperature: 0,
                max_tokens: 40,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
            }),
        });

        if (!response.ok) {
            // The question itself is never logged: it can carry a name.
            console.error('[assistant] LLM beantwortete die Anfrage nicht', {
                status: response.status,
            });
            return null;
        }

        const body: unknown = await response.json();
        const id = extractId(body);
        if (!id) return null;

        // Closed-world check: an id outside the list is not a match, it is an
        // invention, and treating it as one would be the whole failure mode.
        return CAPABILITIES.some((c) => c.id === id) ? id : null;
    } catch (error) {
        console.error('[assistant] LLM-Aufruf fehlgeschlagen', {
            reason: error instanceof Error ? error.name : 'unknown',
        });
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function byId(id: string): NavigatorCapability | undefined {
    return CAPABILITIES.find((c) => c.id === id);
}

/**
 * Resolves a question to an answer. Never throws: an unreachable model, an
 * empty catalog and an unparsable question all end in `matched: false`.
 */
export async function askAssistant(question: string): Promise<AssistantAnswer> {
    const trimmed = question.trim();
    if (trimmed.length === 0 || CAPABILITIES.length === 0) {
        return { matched: false, capability: null, suggestions: [], source: 'none' };
    }

    const ranked = rankByAlias(trimmed);
    const suggestions = ranked.slice(0, MAX_SUGGESTIONS).map((entry) => entry.capability);

    const chosenId = await chooseWithLlm(trimmed);
    if (chosenId) {
        const capability = byId(chosenId);
        if (capability) {
            return { matched: true, capability, suggestions, source: 'llm' };
        }
    }

    // No model opinion: answer from aliases when one capability clearly fits.
    const matched = bestAliasMatch(trimmed);
    if (matched) {
        return { matched: true, capability: matched, suggestions, source: 'alias' };
    }

    return { matched: false, capability: null, suggestions, source: 'none' };
}
