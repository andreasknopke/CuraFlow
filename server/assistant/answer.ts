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
import { ambiguities } from '../catalog/ambiguities.js';

export interface NavigatorPrerequisite {
    text: string;
    /** The capability that creates it, or null for data with no function of its own. */
    capabilityId: string | null;
}

export interface NavigatorAudience {
    kind: 'admin' | 'everyone' | 'rotation-admin';
    /** The German sentence the panel shows. */
    label: string;
}

export interface NavigatorCapability {
    id: string;
    label: string;
    aliases: string[];
    /** What the capability does, in English. Used by the model prompt only. */
    summary: string;
    module: string;
    ui: string | null;
    /**
     * The page label as the sidebar shows it ("Wochenplan", "Team", …), or null
     * when no page shows the capability.
     *
     * Load-bearing, not decoration: the same control exists on several pages
     * under the same name, so the name alone cannot decide. "Ansicht anpassen"
     * is a dropdown on the Wochenplan, on the Mitarbeiterplan, on Team and in
     * the Dienstbesetzung — a question that names the page has to be answered
     * from that page's entry.
     */
    pageLabel: string | null;
    status: string;
    /**
     * Who can find and use this.
     *
     * Load-bearing for the answer, not decoration: a correct path to a control
     * the reader cannot see is still a wrong answer, and the reader cannot tell
     * which kind of wrong it is. Null only while an entry is being authored —
     * `catalog:check` refuses an entry without one.
     */
    audience: NavigatorAudience | null;
    /** Setup a first-time user is missing. Not sent to the model. */
    prerequisites: NavigatorPrerequisite[];
    steps: string[];
    note: string | null;
}

export interface AssistantAnswer {
    /** False when nothing plausibly matched; `suggestions` carries the nearest. */
    matched: boolean;
    capability: NavigatorCapability | null;
    suggestions: NavigatorCapability[];
    /**
     * Set when the question names a thing this app has several places for.
     *
     * Not a failure: `matched` is false because there is no single answer, but
     * the assistant did understand the question — so the UI asks back instead of
     * claiming it found nothing.
     */
    clarify: ClarifyRequest | null;
    /** Which mechanism produced the match, for support and for tests. */
    source: 'llm' | 'alias' | 'none';
    /**
     * The catalog this answer came from. A bug report is only reproducible if it
     * says which catalog produced it, and the catalog changes on every deploy.
     */
    catalogVersion: number;
}

export interface ClarifyOption {
    /** Page key, so the widget can highlight where the reader stands. */
    ui: string;
    /** Page as the sidebar shows it. */
    pageLabel: string;
    /** The entry that will answer once this option is picked. */
    capability: NavigatorCapability;
    /** One line on what happens there. */
    hint: string;
}

/** A counter-question with the places the thing can be changed. */
export interface ClarifyRequest {
    question: string;
    options: ClarifyOption[];
}

const NAVIGATOR = navigatorJson as { catalogVersion?: number; capabilities: NavigatorCapability[] };
const CAPABILITIES = NAVIGATOR.capabilities;
const CATALOG_VERSION = NAVIGATOR.catalogVersion ?? 0;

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

function rawTokens(text: string): string[] {
    return normalize(text).split(' ').filter((token) => token.length > 0);
}

/**
 * Particles that German verbs split off and leave at the end of the clause.
 *
 * Written without umlauts because `normalize` has already replaced them.
 */
const SEPARABLE_PARTICLES = new Set([
    'an', 'ab', 'auf', 'aus', 'ein', 'mit', 'vor', 'zu', 'weg', 'los', 'fest',
    'nach', 'um', 'bei', 'her', 'hin', 'zuruck', 'wieder',
]);

/**
 * The joined spellings of a question's verbs.
 *
 * German splits separable verbs: "melde ich mich an", "logge ich mich ein",
 * "trage ich einen Dienst ein". The particle is a stop word and stands apart
 * from the verb, so neither half meets the alias spelling "Anmelden" /
 * "Einloggen" — and "Wie melde ich mich an?" was answered with the data-error
 * report ("Datenfehler melden"), which shares only the bare verb.
 *
 * Both orders are offered and the matcher decides: the synonym question has no
 * reliable way to tell "an|melden" from "melden an", and a joined form only
 * counts when it meets a word an entry actually uses.
 */
function compoundsByToken(text: string): Map<string, string[]> {
    const tokens = rawTokens(text);
    const particles = tokens.filter((token) => SEPARABLE_PARTICLES.has(token));
    const compounds = new Map<string, string[]>();

    if (particles.length === 0) return compounds;

    for (const token of tokens) {
        if (STOPWORDS.has(token) || token.length < 3) continue;
        const forms: string[] = [];
        for (const particle of particles) {
            forms.push(`${token}${particle}`, `${particle}${token}`);
        }
        compounds.set(token, forms);
    }
    return compounds;
}

/**
 * German inflection changes the tail, rarely the stem: "Dienst"/"Dienste",
 * "tragen"/"trage", "ändern"/"ändere". Strip the usual endings rather than
 * truncating blindly, which turned "ändere" into the prefix of "ändern" and
 * let a generic verb match unrelated words.
 *
 * One extra rule for the verbs whose stem ends in a liquid: German inserts an
 * `e` in the first person ("wechseln" → ich "wechsle", "ändern" → ich "ändere").
 * Stripping only the ending leaves "wechsel" against "wechsl", which do not
 * meet, so "Wie wechsle ich die Ansicht?" missed the entry whose alias says
 * "Ansicht wechseln". Dropping that inserted `e` makes the two agree.
 */
const INFLECTIONS = ['en', 'er', 'em', 'es', 'e', 'n', 's'];

export function stem(token: string): string {
    // Verbs in -eln/-ern take only `n` in the infinitive: "wechseln" is
    // "wechsel" + n, and the first person is "wechsle". Stripping `en` there
    // would leave "wechse", which meets neither spelling.
    if (/(?:el|er)n$/.test(token) && token.length - 1 >= 4) {
        return withoutInsertedE(token.slice(0, -1));
    }

    for (const ending of INFLECTIONS) {
        if (token.length - ending.length >= 4 && token.endsWith(ending)) {
            return withoutInsertedE(token.slice(0, -ending.length));
        }
    }
    return withoutInsertedE(token);
}

/**
 * Drops the `e` German inserts before a final liquid in the first person.
 *
 * "wechseln" → "wechsel" → "wechsl", and "wechsle" → "wechsl", so both spellings
 * of the same verb meet. The `e` is the second-to-last character, not the last:
 * removing the final letter would drop the `l`/`r` the word is built on.
 * Only applied when something is left to compare.
 */
function withoutInsertedE(base: string): string {
    if (base.length <= 4 || !/e[lrmn]$/.test(base)) return base;
    return `${base.slice(0, -2)}${base.slice(-1)}`;
}

/**
 * Whole word or same stem — the strong form of a match.
 *
 * Kept apart from containment because the two are not the same evidence. An
 * alias that literally contains "krankschreiben" is a better answer to "kann
 * ich jemanden krankschreiben?" than one that merely contains "Krank".
 */
function exactMatch(token: string, hayTokens: Set<string>): boolean {
    if (hayTokens.has(token)) return true;

    const base = stem(token);
    for (const word of hayTokens) {
        if (stem(word) === base) return true;
    }
    return false;
}

function matchesToken(token: string, hayTokens: Set<string>): boolean {
    if (exactMatch(token, hayTokens)) return true;

    for (const word of hayTokens) {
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
    /** Matches by whole word or stem, not merely by containment. */
    strongHits: number;
    /** Matches that only exist because a split verb was joined. */
    compoundHits: number;
}

/**
 * How many capabilities a token matches at all. A word that matches most of the
 * catalog ("mitarbeiter", "dienst") says nothing about which function is meant,
 * and measuring that replaces guessing at a list of words to ignore.
 *
 * Not `matchesToken`: that would also count an entry as a match when the
 * *question* word merely contains a word from the entry. "Rotationsverbund"
 * contains "rotation" and "verbund", so it measured 45 of 180 entries — more
 * than "rotation" itself — and the most specific word in "Wie erstelle ich
 * einen Rotationsverbund?" was thrown away as noise, leaving the question
 * unanswerable. Only the other direction counts: a hay word that contains the
 * question token ("krank" ⊂ "krankschreiben") still separates those entries.
 */
function documentFrequency(token: string): number {
    const base = stem(token);
    let count = 0;
    for (const capability of CAPABILITIES) {
        for (const word of hayTokensOf(capability)) {
            if (word === token || stem(word) === base) {
                count += 1;
                break;
            }
            if (token.length >= 4 && word.includes(token)) {
                count += 1;
                break;
            }
        }
    }
    return count;
}

/**
 * A token is evidence when it narrows the catalog rather than covering it.
 *
 * The cutoff has to scale with the catalog. When this was a fixed 4, it was
 * calibrated against 21 capabilities; at 36 the word „arbeitsplatz" appeared in
 * five of them — one label and four passing alias mentions — and was dropped as
 * noise, which silently made „Wie lege ich einen Arbeitsplatz an?" unanswerable.
 *
 * A proportion alone would be too loose for a small catalog, and an absolute
 * number alone breaks as the catalog grows, so both bounds apply: at least 4, and
 * at least 15 % of the entries. That separates the two words that matter —
 * „arbeitsplatz" (5 of 36, 14 %) is evidence, „mitarbeiter" (6 of 36, 17 %) is
 * not, because half the catalog mentions employees in passing.
 */
const MIN_INFORMATIVE_DF = 4;
const INFORMATIVE_DF_RATIO = 0.15;

function informativeDfLimit(): number {
    return Math.max(MIN_INFORMATIVE_DF, CAPABILITIES.length * INFORMATIVE_DF_RATIO);
}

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
    compounds: Map<string, string[]> = new Map(),
): ScoreDetail {
    if (tokens.length === 0) return { score: 0, contentHits: 0, strongHits: 0, compoundHits: 0 };

    const hayTokens = hayTokensOf(capability);
    let hits = 0;
    let contentHits = 0;
    let strongHits = 0;
    let compoundHits = 0;

    for (const token of tokens) {
        const strong = exactMatch(token, hayTokens);
        const exact = strong || matchesToken(token, hayTokens);
        // Only a fallback: an entry that already spells the split half strongly
        // must not collect a second hit for the joined spelling.
        const joined = strong
            ? false
            : (compounds.get(token) ?? []).some((form) => exactMatch(form, hayTokens));
        if (!exact && !joined) continue;

        hits += 1;
        if (joined) compoundHits += 1;
        if (strong) strongHits += 1;
        if (!genericTokens.has(token)) contentHits += 1;
    }

    return { score: hits / tokens.length, contentHits, strongHits, compoundHits };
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
    strongHits: number;
    compoundHits: number;
}

const pageLabelCache = new Map<string, Set<string>>();

/** Content tokens of one page label, e.g. "Mein Dashboard" → {"dashboard"}. */
function pageLabelTokens(capability: NavigatorCapability): Set<string> {
    const cached = pageLabelCache.get(capability.ui ?? '');
    if (cached) return cached;

    const tokens = new Set(meaningfulTokens(capability.pageLabel ?? ''));
    if (capability.ui) pageLabelCache.set(capability.ui, tokens);
    return tokens;
}

/**
 * The pages a question names, as page keys.
 *
 * A question like "Sortierung im Team ändern" names a place, and that is
 * stronger evidence than any shared verb: the same control exists on several
 * pages under the same name, so the place is the only thing that decides which
 * one is meant. Without this, "Ansicht anpassen" answered with the Wochenplan
 * entry for every page — a user asking about Team was sent across the app.
 *
 * Matching is by whole word or stem, never by containment: `team` must not
 * match inside a longer word, and the page labels are short enough that
 * containment would produce false places ("plan" inside "Dienstplan").
 *
 * A label's content tokens are OR-ed, so "Dashboard" alone names "Mein
 * Dashboard". Stop words ("mein") carry no signal and are dropped by
 * `meaningfulTokens`.
 */
export function namedPageKeys(question: string): Set<string> {
    const tokens = meaningfulTokens(question);
    const keys = new Set<string>();
    if (tokens.length === 0) return keys;

    for (const capability of CAPABILITIES) {
        if (!capability.ui) continue;
        const labelTokens = pageLabelTokens(capability);
        if (labelTokens.size === 0) continue;
        if (tokens.some((token) => exactMatch(token, labelTokens))) keys.add(capability.ui);
    }
    return keys;
}

/**
 * The part of a question that can discriminate between entries.
 *
 * A page name is a filter, not evidence: every candidate on that page carries
 * it, so scoring it inflates them all equally — and worse, gives a *strong* hit
 * to whichever entry happens to spell the page name in an alias ("Team nach
 * Nachname sortieren"), which beat the real answer for "Wie lege ich einen
 * Mitarbeiter im Team an?".
 *
 * Returns null when the question names no page, so the caller can keep the
 * ordinary scoring path untouched.
 */
function discriminatingTokens(question: string): string[] | null {
    const pages = namedPageKeys(question);
    if (pages.size === 0) return null;

    const pageTokens = new Set<string>();
    for (const capability of CAPABILITIES) {
        if (!capability.ui || !pages.has(capability.ui)) continue;
        for (const token of pageLabelTokens(capability)) pageTokens.add(token);
    }

    return meaningfulTokens(question)
        .filter((token) => ![...pageTokens].some((pageToken) => exactMatch(token, new Set([pageToken]))));
}

function rankByAlias(question: string): Ranked[] {
    // Inside a named page the page word has already done its work, so only the
    // remaining words may score.
    const scoped = discriminatingTokens(question);
    // A question that names nothing *but* the page ("Wo finde ich die
    // Wunschkiste?") would lose all its words here. Falling back to the page
    // word keeps such a question answerable by what the page itself is called.
    const tokens = scoped && scoped.length > 0 ? scoped : meaningfulTokens(question);
    if (tokens.length === 0) return [];

    // When the question names a page, only that page's entries are candidates.
    // A near-miss on another page is not a weaker answer, it is a wrong one:
    // the user asked about Team and would be told about the Wochenplan.
    const pool = candidatesFor(question);
    if (pool.length === 0) return [];

    // Words that describe the catalog rather than one entry are dropped from
    // the score: they inflate every candidate equally and drown the signal.
    const limit = informativeDfLimit();
    const genericTokens = new Set(
        tokens.filter((token) => {
            const head = stem(token);
            if (GENERIC_VERB_STEMS.has(head)) return true;
            const df = documentFrequency(token);
            return df === 0 || df > limit;
        }),
    );

    return pool
        .map((capability) => ({
            capability,
            ...scoreCapability(capability, tokens, genericTokens, compoundsByToken(question)),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
}

/**
 * The entry whose alias the question repeats word for word.
 *
 * Aliases are written by hand for the phrasings users type, so an exact repeat
 * is the strongest evidence the catalog can hold — stronger than any count of
 * shared words. "Dienst anlegen in der Dienstbesetzung" matched both the
 * workplace configuration and "Pool-Dienst anlegen" on every content word; only
 * the first spells the whole question.
 *
 * Stop words are dropped before comparing, so "Wie lege ich einen Dienst an?"
 * still meets "Dienst anlegen" once the verb is joined.
 */
function exactPhraseMatch(
    question: string,
    pool: NavigatorCapability[],
): NavigatorCapability | null {
    const asked = meaningfulTokens(question);
    if (asked.length === 0) return null;

    // A lone noun is not a sentence. "Monatsansicht" is spelled in one page's
    // alias, but both plan pages offer a month view — the exact phrase proves
    // nothing there, and the widget must offer both instead of picking one.
    if (asked.length === 1 && namedPageKeys(question).size === 0) return null;

    const phrase = asked.join(' ');
    const matches = pool.filter((capability) =>
        capability.aliases.some((alias) => meaningfulTokens(alias).join(' ') === phrase),
    );
    return matches.length === 1 ? matches[0] : null;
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
    const phrase = exactPhraseMatch(question, candidatesFor(question));
    if (phrase) return phrase;

    const ranked = rankByAlias(question);
    const best = ranked[0];

    // Inside a named page the ratio is measured against the remaining words, so
    // a single content hit out of three is stronger evidence than it looks: the
    // page already narrowed the field. "Wie kann ich den ganzen Monat im
    // Mitarbeiterplan sehen?" hits one of three leftover words and is correct.
    const pageNamed = namedPageKeys(question).size > 0;
    if (!best || best.contentHits === 0) return null;
    if (pageNamed ? best.score <= 0 : best.score < MATCH_THRESHOLD) return null;

    const tied = ranked.filter(
        (entry) => entry.score === best.score && entry.capability.id !== best.capability.id,
    );
    if (tied.length === 0) return best.capability;

    // Before asking "which label does the question name?", ask "which candidate
    // matched by whole word rather than by being contained in a longer one?".
    // "Wie kann ich jemanden krankschreiben?" ties at 0.50 between recording an
    // absence (alias "krankschreiben") and the conflict list ("Krank trotz
    // Dienst"); only the first matched exactly. A unique winner here is not a
    // matter of taste, so it needs no score floor.
    const candidates = [best, ...tied];

    // More informative words wins before word-form quality does. Naming the page
    // makes every entry on that page match it, so "Wie lege ich einen
    // Mitarbeiter im Team an?" ties two entries on two shared words — but only
    // one of them matched an informative word ("legen"), the other matched only
    // "mitarbeiter", which describes the whole catalog. The entry that survived
    // the generic-word filter carries the real evidence.
    const topContent = Math.max(...candidates.map((entry) => entry.contentHits));
    const contentWinners = candidates.filter((entry) => entry.contentHits === topContent);
    if (contentWinners.length === 1) return contentWinners[0].capability;

    // Then: which candidate needed the split verb to be joined? "Wie melde ich
    // mich an?" is one content word, so a dozen entries match it by containment
    // — but only some spell the joined form ("Anmelden", "Benachrichtigungen
    // anmelden"). The rest are dropped rather than decided on a later rung: an
    // entry that matches the verb's *particle* too is not a weaker answer than
    // one that matched the bare verb, it is a different one.
    const topCompound = Math.max(...candidates.map((entry) => entry.compoundHits));
    const compoundWinners = candidates.filter((entry) => entry.compoundHits === topCompound);
    if (topCompound > 0) {
        if (compoundWinners.length === 1) return compoundWinners[0].capability;
        candidates.length = 0;
        candidates.push(...compoundWinners);
    }

    // Then: which candidate matched by whole word rather than by being
    // contained in a longer one? "Wie kann ich jemanden krankschreiben?" ties at
    // 0.50 between recording an absence (alias "krankschreiben") and the
    // conflict list ("Krank trotz Dienst"); only the first matched exactly. A
    // unique winner here is not a matter of taste, so it needs no score floor.
    const topStrong = Math.max(...candidates.map((entry) => entry.strongHits));
    const strongWinners = candidates.filter((entry) => entry.strongHits === topStrong);
    if (topStrong > 0 && strongWinners.length === 1) return strongWinners[0].capability;

    // A tie on an incidental mention in an alias is not a tie on the canonical
    // name: "Arbeitsplatz anlegen" is the workplace capability's own label,
    // while "Arbeitsplatz" merely appears in a shift alias. Only trusted when
    // the overlap is strong — at 0.50 the tie reflects genuine ambiguity.
    if (best.score < LABEL_TIEBREAK_MIN_SCORE) return null;

    const tokens = meaningfulTokens(question);

    // The label rungs below compare single words, so they need the same joined
    // spellings the scorer used: "Wie lege ich eine Rotation an?" must be able to
    // meet the label "Rotation anlegen", otherwise every label looks half
    // covered and the tie survives to the end.
    const compounds = compoundsByToken(question);
    const matchesLabelWord = (token: string, word: string) =>
        matchesToken(token, new Set([word]))
        || (compounds.get(token) ?? []).some((form) => exactMatch(form, new Set([word])));

    // A question that names a function *without* its scope qualifier means the
    // unqualified one. "Wie lege ich einen Arbeitsplatz an?" ties between
    // "Arbeitsplatz anlegen" and the Verbund variants "Gemeinsamen Arbeitsplatz
    // anlegen" / "Arbeitsplatz als Link-Seite hinzufügen", because the shared
    // words are all it has. Only the unqualified label is fully covered by the
    // question's words; the others need a word the user did not say.
    const fullyNamed = candidates.filter((entry) => {
        const label = hayTokensOfLabel(entry.capability);
        if (label.size === 0) return false;
        return [...label].every((word) => tokens.some((token) => matchesLabelWord(token, word)));
    });
    if (fullyNamed.length === 1) return fullyNamed[0].capability;

    const labelMatch = candidates.filter((entry) => {
        const label = hayTokensOfLabel(entry.capability);
        return tokens.some((token) => [...label].some((word) => matchesLabelWord(token, word)));
    });
    if (labelMatch.length === 1) return labelMatch[0].capability;

    // Two labels can both be covered when one of them was only reached by
    // containment: "Rotation anlegen" is hit by "Rotationsverbund" (the group's
    // label starts with the same word), "Rotation anlegen" is also its own label.
    // Whichever label is built from the question's *exact* words is the one the
    // user is naming — a shared prefix is the wider subject, not this function.
    const strongNamed = labelMatch.filter((entry) => {
        const label = hayTokensOfLabel(entry.capability);
        return [...label].every((word) =>
            tokens.some((token) => exactMatch(token, new Set([word]))
                || (compounds.get(token) ?? []).some((form) => exactMatch(form, new Set([word])))));
    });
    return strongNamed.length === 1 ? strongNamed[0].capability : null;
}

const labelCache = new Map<string, Set<string>>();

function hayTokensOfLabel(capability: NavigatorCapability): Set<string> {
    const cached = labelCache.get(capability.id);
    if (cached) return cached;

    const tokens = new Set(normalize(capability.label).split(' '));
    labelCache.set(capability.id, tokens);
    return tokens;
}

/**
 * The counter-question, when the phrasing names a thing rather than a place.
 *
 * Only the authored list can decide this. The matcher cannot: "Rotation ändern"
 * and "Dienst eintragen" look the same to it — a noun the catalog uses
 * everywhere plus a verb it uses everywhere — yet the first has three places
 * that mean different things and the second has one obvious answer. That
 * difference is domain knowledge, so it lives in `ambiguities.ts` and this
 * function only resolves the declared places against the catalog.
 *
 * A question that names a page is never asked back: the reader already said
 * where they are, and the page-scoped path answers from there.
 */
export function clarifyOptions(question: string): ClarifyRequest | null {
    if (namedPageKeys(question).size > 0) return null;

    const tokens = meaningfulTokens(question);
    if (tokens.length === 0) return null;

    const asked = (phrase: string): boolean => {
        const words = meaningfulTokens(phrase);
        if (words.length === 0) return false;

        // Compared against the question's words *and* the joined spellings of
        // its split verbs: a German clause puts the particle at the end, so
        // "Wie lege ich eine Rotation an?" carries "anleg" nowhere. Without the
        // compounds this phrase would never match, and the question would fall
        // through to a guess.
        const hay = new Set(tokens);
        for (const forms of compoundsByToken(question).values()) {
            for (const form of forms) hay.add(form);
        }
        // Stem comparison, never containment: "Rotationsverbund" must not count
        // as "Rotation", or the compound reintroduces the ambiguity it resolves.
        return words.every((word) => exactMatch(word, hay));
    };

    const ambiguity = ambiguities.find((entry) => entry.phrases.some(asked));
    if (!ambiguity) return null;

    const options: ClarifyOption[] = [];
    for (const option of ambiguity.options) {
        const capability = CAPABILITIES.find((c) => c.id === option.capability);
        // A declared place without a page cannot be offered: the widget has no
        // button to put it behind.
        if (!capability?.ui || !capability.pageLabel) continue;
        options.push({
            ui: capability.ui,
            pageLabel: capability.pageLabel,
            capability,
            hint: option.hint,
        });
    }

    return options.length >= 2 ? { question: ambiguity.question, options } : null;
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

/**
 * The entries a question may be answered from.
 *
 * When the question names a page, that page decides — the same control exists
 * on several pages, so a candidate from elsewhere is a wrong answer, not a
 * weaker one. Shared by the alias ranker, the model prompt and the closed-world
 * check, so the three can never disagree about what was on offer.
 */
function candidatesFor(question: string): NavigatorCapability[] {
    const pages = namedPageKeys(question);
    if (pages.size === 0) return CAPABILITIES;
    return CAPABILITIES.filter((capability) => capability.ui !== null && pages.has(capability.ui));
}

function buildPrompt(question: string): { system: string; user: string } {
    // When the question names a page, the model must choose from that page only.
    // Handing it the whole catalog would let it return the same-named control
    // from a different page — the model was never the problem here, the list was.
    const candidates = candidatesFor(question);

    // The summary is included because the aliases alone describe how a user
    // phrases a function, not what it does. "Wie lange gilt ein Zertifikat?"
    // shares only the word "Zertifikat" with five capabilities, and the one
    // that decides the validity period says so only in its summary.
    //
    // The page label is included for the same reason the resolver needs it: the
    // same control exists on several pages, so "which screen am I on" is part
    // of identifying the function.
    const list = candidates
        .map((c) => `- ${c.id} | ${c.label} | ${c.module} | ${c.pageLabel ?? '-'} | ${c.summary} | ${c.aliases.join(' / ')}`)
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
            '- The page column names the screen. The same control exists on several pages;',
            '  when the question names a page, only that page is offered here.',
            '',
            'Each line is: id | label | module | page | what the function does | other names.',
            '',
            'Available functions:',
            list,
        ].join('\n'),
        user: question,
    };
}

interface ParseResult {
    id: string | null;
    /** Why the id is null. Empty when it is not. */
    detail: string;
}

/**
 * Parses the chat-completion body into a candidate id, saying why when it
 * cannot.
 *
 * There are four distinct ways to fail here — no choices, empty `content`, no
 * JSON object in `content`, JSON without a string `id` — and collapsing them
 * into one `null` is what made the first production failure undiagnosable. The
 * snippet in `detail` is the difference between "the model misbehaved" and a
 * fixable report.
 *
 * Nothing user-supplied can reach `detail` on the probe path: it asks a fixed
 * question about the catalog.
 */
function extractId(body: unknown): ParseResult {
    if (typeof body !== 'object' || body === null) {
        return { id: null, detail: 'Antwort war kein JSON-Objekt.' };
    }

    const choices = (body as { choices?: unknown }).choices;
    if (!Array.isArray(choices) || choices.length === 0) {
        return { id: null, detail: 'Keine choices in der Antwort.' };
    }

    const choice = choices[0] as {
        message?: { content?: unknown; reasoning_content?: unknown };
        finish_reason?: unknown;
    };
    const finish = typeof choice.finish_reason === 'string' ? choice.finish_reason : 'unbekannt';
    const content = choice.message?.content;

    // Empty content is its own case: either the budget ran out, or the model
    // put everything in reasoning_content, which is a different fix.
    if (typeof content !== 'string' || content.trim() === '') {
        const reasoning = choice.message?.reasoning_content;
        const hasReasoning = typeof reasoning === 'string' && reasoning.trim() !== '';
        return {
            id: null,
            detail: `content ist leer (finish_reason: ${finish}`
                + `${hasReasoning ? ', Inhalt steckt in reasoning_content' : ''}).`,
        };
    }

    const start = content.indexOf('{');
    const end = content.lastIndexOf('}');
    if (start < 0 || end <= start) {
        return {
            id: null,
            detail: `kein JSON-Objekt in content (finish_reason: ${finish}): ${content.slice(0, 120)}`,
        };
    }

    try {
        const parsed: unknown = JSON.parse(content.slice(start, end + 1));
        if (typeof parsed !== 'object' || parsed === null) {
            return { id: null, detail: `JSON war kein Objekt: ${content.slice(0, 120)}` };
        }
        const id = (parsed as { id?: unknown }).id;
        if (typeof id !== 'string') {
            return { id: null, detail: `JSON ohne string-"id": ${content.slice(0, 120)}` };
        }
        return { id, detail: '' };
    } catch {
        // Almost always truncation: the closing brace is missing because
        // finish_reason was "length".
        return {
            id: null,
            detail: `JSON nicht lesbar (finish_reason: ${finish}): ${content.slice(0, 120)}`,
        };
    }
}

/**
 * What happened when the model was asked.
 *
 * The resolver used to return `null` for every failure, which made a wrong base
 * URL, an invalid key and a timeout indistinguishable from "the model had no
 * opinion" — all three fell back to aliases and answered 200. Naming the
 * outcomes is what lets `GET /api/assistant/status` tell the operator which of
 * them they are looking at.
 */
export type ModelOutcome =
    | { kind: 'disabled' }
    | { kind: 'ok'; id: string }
    | { kind: 'no-opinion' }
    | { kind: 'http'; status: number }
    | { kind: 'network'; reason: string }
    | { kind: 'timeout' }
    | { kind: 'unparsable'; detail: string }
    | { kind: 'unknown-id'; id: string };

function configSummary(): { configured: boolean; baseUrl: string | null; model: string | null; hasKey: boolean } {
    const config = llmConfig();
    return {
        configured: config !== null,
        // The base URL is not a secret, and it is the thing most likely to be
        // typo'd. The model name likewise. The key is never returned.
        baseUrl: config?.baseUrl ?? null,
        model: config?.model ?? null,
        hasKey: Boolean(config?.apiKey),
    };
}

/**
 * Asks the model to pick a capability, and says why when it could not.
 */
export async function askModel(question: string): Promise<ModelOutcome> {
    const config = llmConfig();
    if (!config) return { kind: 'disabled' };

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
                // 40 was a guess and truncated answers that begin with a short
                // preamble, which then failed to parse. The task is one id out
                // of a closed list; a few hundred tokens is generous and still
                // cheap.
                max_tokens: 256,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
            }),
        });

        if (!response.ok) {
            // The question itself is never logged: it can carry a name.
            const detail = await response.text().catch(() => '');
            console.error('[assistant] LLM beantwortete die Anfrage nicht', {
                status: response.status,
                body: detail.slice(0, 300),
            });
            return { kind: 'http', status: response.status };
        }

        const body: unknown = await response.json();
        const parsed = extractId(body);
        if (!parsed.id) return { kind: 'unparsable', detail: parsed.detail };

        // Closed-world check: an id outside the offered list is not a match, it
        // is an invention, and treating it as one would be the whole failure
        // mode. The list here is the restricted one the prompt showed.
        if (!candidatesFor(question).some((c) => c.id === parsed.id)) {
            return { kind: 'unknown-id', id: parsed.id };
        }
        return { kind: 'ok', id: parsed.id };
    } catch (error) {
        const name = error instanceof Error ? error.name : 'unknown';
        console.error('[assistant] LLM-Aufruf fehlgeschlagen', { reason: name });
        if (name === 'AbortError' || name === 'TimeoutError') return { kind: 'timeout' };
        return { kind: 'network', reason: error instanceof Error ? error.message : name };
    } finally {
        clearTimeout(timer);
    }
}

export interface ModelProbe {
    configured: boolean;
    baseUrl: string | null;
    model: string | null;
    hasKey: boolean;
    ok: boolean;
    /** Plain-language cause when `ok` is false. Never contains the key. */
    reason: string | null;
    /**
     * Verbatim parser complaint when the answer was unreadable: finish_reason
     * plus a snippet of what came back. Null otherwise.
     */
    raw: string | null;
    /** Round trip, useful for telling slowness from failure. */
    latencyMs: number;
    answeredId: string | null;
}

/**
 * A live probe for the operator. A fixed question with a known answer, so a
 * green result proves the whole path — URL, key, model name, response shape —
 * rather than only that something answered.
 */
export async function probeModel(): Promise<ModelProbe> {
    const summary = configSummary();
    const startedAt = Date.now();
    const outcome = await askModel('Wo lade ich ein Zertifikat hoch?');
    const latencyMs = Date.now() - startedAt;

    const reasonOf = (): string | null => {
        switch (outcome.kind) {
            case 'ok':
                return null;
            case 'disabled':
                return 'Kein Modell konfiguriert (LLM_CHAT_BASE_URL / LLM_CHAT_MODEL). '
                    + 'Der Assistent antwortet nur über Alias-Abgleich.';
            case 'no-opinion':
                return 'Das Modell hat keine Funktion genannt.';
            case 'http':
                if ((outcome.status === 401 || outcome.status === 403) && !summary.hasKey) {
                    // Nothing was sent, so "check the key" would send the
                    // operator looking for a rejected credential that was never
                    // configured. The variable did not reach this process,
                    // which is a deployment problem, not a wrong value.
                    return `Zugriff abgelehnt (HTTP ${outcome.status}), und es wurde kein API-Key `
                        + 'gesendet: LLM_CHAT_API_KEY erreicht diesen Prozess nicht. Variable am '
                        + 'Backend-Service setzen (nicht am Frontend) und neu deployen.';
                }
                if (outcome.status === 401 || outcome.status === 403) {
                    return `Zugriff abgelehnt (HTTP ${outcome.status}). Der Key wurde gesendet, `
                        + 'aber abgelehnt — LLM_CHAT_API_KEY prüfen (gültig? richtiger Anbieter?).';
                }
                if (outcome.status === 402) {
                    return 'HTTP 402 — Guthaben des Anbieters aufgebraucht.';
                }
                if (outcome.status === 404) {
                    return 'HTTP 404 — Basis-URL oder Modellname stimmt nicht. Manche Anbieter '
                        + 'erwarten ein /v1 am Ende (OpenAI, vLLM), andere nicht (DeepSeek: '
                        + 'https://api.deepseek.com). Auch prüfen, ob LLM_CHAT_MODEL dort existiert.';
                }
                return `Modell antwortete mit HTTP ${outcome.status}.`;
            case 'timeout':
                return `Zeitüberschreitung nach ${REQUEST_TIMEOUT_MS} ms.`;
            case 'network':
                return `Nicht erreichbar: ${outcome.reason}`;
            case 'unparsable':
                return `Antwort war kein JSON mit {"id": …}: ${outcome.detail}`;
            case 'unknown-id':
                return `Modell nannte "${outcome.id}", das nicht im Katalog steht.`;
        }
    };

    return {
        ...summary,
        ok: outcome.kind === 'ok',
        reason: reasonOf(),
        raw: outcome.kind === 'unparsable' ? outcome.detail : null,
        latencyMs,
        answeredId: outcome.kind === 'ok' ? outcome.id : null,
    };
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
        return {
            matched: false, capability: null, suggestions: [], clarify: null, source: 'none',
            catalogVersion: CATALOG_VERSION,
        };
    }

    // A phrasing this app has several places for is answered with a
    // counter-question *before* the model is asked. The model has no information
    // the catalog does not have, so it would pick one of the places and be
    // confidently wrong — and it would cost a round trip to get there.
    const clarify = clarifyOptions(trimmed);
    if (clarify) {
        return {
            matched: false, capability: null, suggestions: [], clarify,
            source: 'none', catalogVersion: CATALOG_VERSION,
        };
    }

    const ranked = rankByAlias(trimmed);
    const suggestions = ranked.slice(0, MAX_SUGGESTIONS).map((entry) => entry.capability);

    const outcome = await askModel(trimmed);
    if (outcome.kind === 'ok') {
        const capability = byId(outcome.id);
        if (capability) {
            return {
                matched: true, capability, suggestions, clarify: null,
                source: 'llm', catalogVersion: CATALOG_VERSION,
            };
        }
    }

    // No usable model opinion: answer from aliases when one capability clearly
    // fits. `source` stays 'alias' so the caller can tell the two paths apart.
    const matched = bestAliasMatch(trimmed);
    if (matched) {
        return {
            matched: true, capability: matched, suggestions, clarify: null,
            source: 'alias', catalogVersion: CATALOG_VERSION,
        };
    }

    return {
        matched: false, capability: null, suggestions, clarify: null,
        source: 'none', catalogVersion: CATALOG_VERSION,
    };
}
