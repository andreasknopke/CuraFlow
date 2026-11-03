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
 * Verbs that recur across the catalog ("eintragen", "ändern"…). They are
 * content words in a sentence but carry no information about *which* function
 * is meant, so they cannot establish a match on their own. The closed-world
 * problem is handled by document frequency below; this list only covers the
 * ones that are frequent but not literally shared, like "ändern".
 *
 * Compared by stem, so "ändere", "ändern" and "geändert" all resolve to it.
 */
const GENERIC_VERB_STEMS = new Set([
    'eintrag', 'setz', 'ander', 'loesch', 'anleg', 'erstell', 'bearbeit',
    'oeffn', 'offn', 'anseh', 'pfleg', 'verwalt', 'zeig', 'find', 'such',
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

/**
 * German inflection changes the tail, rarely the stem: "Dienst"/"Dienste",
 * "tragen"/"trage", "ändern"/"ändere". Strip the usual endings rather than
 * truncating blindly, which turned "ändere" into the prefix of "ändern" and
 * let a generic verb match unrelated words.
 */
const INFLECTIONS = ['en', 'er', 'em', 'es', 'e', 'n', 's'];

export function stem(token: string): string {
    for (const ending of INFLECTIONS) {
        if (token.length - ending.length >= 4 && token.endsWith(ending)) {
            return token.slice(0, -ending.length);
        }
    }
    return token;
}

/**
 * Whole word, same stem, or a compound either way round ("dienstplan" contains
 * "dienst", "hoch" is the head of "hochladen"). Deliberately not a substring
 * test: that matched on four-character coincidences.
 */
function matchesToken(token: string, hayTokens: Set<string>): boolean {
    if (hayTokens.has(token)) return true;

    const base = stem(token);
    for (const word of hayTokens) {
        if (stem(word) === base) return true;
        if (word.length >= 4 && token.includes(word)) return true;
        if (token.length >= 4 && word.includes(token)) return true;
    }
    return false;
}

interface ScoreDetail {
    /** 0..1: share of the question's meaningful tokens the capability covers. */
    score: number;
    /** Matches from a word that is not a generic verb. */
    contentHits: number;
}

/**
 * How many capabilities a token matches at all. A word that matches most of the
 * catalog ("mitarbeiter", "dienst") says nothing about which function is meant,
 * and measuring that replaces guessing at a list of words to ignore.
 */
function documentFrequency(token: string): number {
    let count = 0;
    for (const capability of CAPABILITIES) {
        if (matchesToken(token, hayTokensOf(capability))) count += 1;
    }
    return count;
}

/** A token is evidence when it narrows the catalog rather than covering it. */
const MAX_INFORMATIVE_DF = 4;

const hayCache = new Map<string, Set<string>>();

function hayTokensOf(capability: NavigatorCapability): Set<string> {
    const cached = hayCache.get(capability.id);
    if (cached) return cached;

    const tokens = new Set(
        normalize([capability.label, ...capability.aliases, capability.module].join(' '))
            .split(' '),
    );
    hayCache.set(capability.id, tokens);
    return tokens;
}

function scoreCapability(
    capability: NavigatorCapability,
    tokens: string[],
    genericTokens: Set<string>,
): ScoreDetail {
    if (tokens.length === 0) return { score: 0, contentHits: 0 };

    const hayTokens = hayTokensOf(capability);
    let hits = 0;
    let contentHits = 0;

    for (const token of tokens) {
        if (!matchesToken(token, hayTokens)) continue;
        hits += 1;
        if (!genericTokens.has(token)) contentHits += 1;
    }

    return { score: hits / tokens.length, contentHits };
}

/** Raw overlap for one capability; exported for tests and for ranking. */
export function aliasScore(question: string, capability: NavigatorCapability): number {
    const tokens = meaningfulTokens(question);
    return scoreCapability(capability, tokens, new Set()).score;
}

interface Ranked {
    capability: NavigatorCapability;
    score: number;
    contentHits: number;
}

function rankByAlias(question: string): Ranked[] {
    const tokens = meaningfulTokens(question);
    if (tokens.length === 0) return [];

    // Words that describe the catalog rather than one entry are dropped from
    // the score: they inflate every candidate equally and drown the signal.
    const genericTokens = new Set(
        tokens.filter((token) => {
            const head = stem(token);
            if (GENERIC_VERB_STEMS.has(head)) return true;
            const df = documentFrequency(token);
            return df === 0 || df > MAX_INFORMATIVE_DF;
        }),
    );

    return CAPABILITIES
        .map((capability) => ({
            capability,
            ...scoreCapability(capability, tokens, genericTokens),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
}

/**
 * The one capability the question plausibly names, or null.
 *
 * Two guards, both learned from questions that used to produce confident wrong
 * answers:
 *
 * - At least one match must come from an informative word. "Wo kündige ich
 *   einen Mitarbeiter?" matches five capabilities on "mitarbeiter" alone, and
 *   answering any of them would be a guess dressed as an answer.
 * - The top score must be unique. "Wie beantrage ich Urlaub?" scores 0.50 for
 *   both recording an absence and setting an entitlement; picking the first is
 *   a coin flip. Ties become suggestions instead.
 */
/** Below this score a tie is not worth breaking: the evidence is too thin. */
const LABEL_TIEBREAK_MIN_SCORE = 0.75;

export function bestAliasMatch(question: string): NavigatorCapability | null {
    const ranked = rankByAlias(question);
    const best = ranked[0];
    if (!best || best.score < MATCH_THRESHOLD || best.contentHits === 0) return null;

    const tied = ranked.filter(
        (entry) => entry.score === best.score && entry.capability.id !== best.capability.id,
    );
    if (tied.length === 0) return best.capability;

    // A tie on an incidental mention in an alias is not a tie on the canonical
    // name: "Arbeitsplatz anlegen" is the workplace capability's own label,
    // while "Arbeitsplatz" merely appears in a shift alias. Only trusted when
    // the overlap is strong — at 0.50 the tie reflects genuine ambiguity.
    if (best.score < LABEL_TIEBREAK_MIN_SCORE) return null;

    const tokens = meaningfulTokens(question);
    const labelMatch = [best, ...tied].filter((entry) => {
        const label = hayTokensOfLabel(entry.capability);
        return tokens.some((token) => matchesToken(token, label));
    });
    return labelMatch.length === 1 ? labelMatch[0].capability : null;
}

const labelCache = new Map<string, Set<string>>();

function hayTokensOfLabel(capability: NavigatorCapability): Set<string> {
    const cached = labelCache.get(capability.id);
    if (cached) return cached;

    const tokens = new Set(normalize(capability.label).split(' '));
    labelCache.set(capability.id, tokens);
    return tokens;
}


interface LlmConfig {
    baseUrl: string;
    model: string;
    /** Null for a local endpoint that has no auth, such as vLLM on the LAN. */
    apiKey: string | null;
}

function llmConfig(): LlmConfig | null {
    const baseUrl = process.env.LLM_CHAT_BASE_URL ?? process.env.LLM_VISION_BASE_URL;
    const model = process.env.LLM_CHAT_MODEL ?? process.env.LLM_VISION_MODEL;
    if (!baseUrl || !model) return null;

    const apiKey = (process.env.LLM_CHAT_API_KEY ?? process.env.LLM_VISION_API_KEY ?? '').trim();
    return { baseUrl: baseUrl.replace(/\/$/, ''), model, apiKey: apiKey || null };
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
        // The key is optional: a local vLLM takes no Authorization header, and
        // sending an empty one is worse than sending none.
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

        const response = await fetch(`${config.baseUrl}/chat/completions`, {
            method: 'POST',
            headers,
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
