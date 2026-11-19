/**
 * Shapes returned by the in-app assistant (ADR-0006).
 *
 * `capability` and `steps` come from the gated navigator artifact, so every
 * field here is checked by `catalog:check` before it can reach the UI. `source`
 * says which mechanism matched, which is what makes a wrong answer diagnosable
 * instead of mysterious.
 */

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
    steps: string[];
    note: string | null;
}

export interface AssistantAnswer {
    matched: boolean;
    capability: AssistantCapability | null;
    suggestions: AssistantCapability[];
    source: 'llm' | 'alias' | 'none';
    /** Catalog the answer came from; quoted in a bug report so it is reproducible. */
    catalogVersion: number;
}
