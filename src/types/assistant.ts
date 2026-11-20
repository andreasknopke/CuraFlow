/**
 * Shapes returned by the in-app assistant (ADR-0006).
 *
 * `capability` and `steps` come from the gated navigator artifact, so every
 * field here is checked by `catalog:check` before it can reach the UI. `source`
 * says which mechanism matched, which is what makes a wrong answer diagnosable
 * instead of mysterious.
 */

/**
 * Something that must exist before the steps can be followed.
 *
 * Distinct from a capability's preconditions: those are checked by a verifier
 * deciding whether an action may run. A prerequisite is setup a first-time user
 * is missing — "there has to be a Mitarbeiter to drag".
 */
export interface AssistantPrerequisite {
    /** What to have ready. Resolved from the target's label when linked. */
    text: string;
    /**
     * The capability that creates it, when one exists. Lets the widget offer the
     * follow-up question instead of leaving the user to phrase it.
     */
    capabilityId: string | null;
}

export interface AssistantCapability {
    id: string;
    label: string;
    aliases: string[];
    /** What the capability does, in English. It is what the server sends to the
     *  model, because the aliases only say how a user phrases the function. */
    summary: string;
    module: string;
    /** Page key from `pages.config.ts`, or null when no page shows it. */
    ui: string | null;
    status: string;
    /** Empty when the function needs no prior setup. */
    prerequisites: AssistantPrerequisite[];
    steps: string[];
    note: string | null;
}

export interface AssistantAnswer {
    matched: boolean;
    capability: AssistantCapability | null;
    suggestions: AssistantCapability[];
    /**
     * Set when the question names something this app has several places for.
     *
     * `matched` is false — there is no single answer — but the assistant did
     * understand the question, so the panel asks back instead of claiming it
     * found nothing.
     */
    clarify: AssistantClarifyRequest | null;
    source: 'llm' | 'alias' | 'none';
    /** Catalog the answer came from; quoted in a bug report so it is reproducible. */
    catalogVersion: number;
}

export interface AssistantClarifyOption {
    /** Page key, so the panel can show where the reader already stands. */
    ui: string;
    /** Page as the sidebar shows it. */
    pageLabel: string;
    /** The answer that follows once this place is picked. */
    capability: AssistantCapability;
    /** One line on what happens there — the choice has to be possible up front. */
    hint: string;
}

export interface AssistantClarifyRequest {
    question: string;
    options: AssistantClarifyOption[];
}
