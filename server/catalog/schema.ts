/**
 * Runtime shape of the catalog artifacts (ADR-0002, ADR-0005).
 *
 * `capabilities.ts` declares the authoring types; this module declares the same
 * shape as a validator, which the types cannot do — a `severity` that disagrees
 * with its `ruleId`, or a `status` outside the three allowed values, is
 * well-typed and still wrong. Two things use it:
 *
 * - `scripts/catalog-check.mjs` validates the generated artifact, so the schema
 *   is enforced rather than decoration.
 * - `scripts/catalog-generate.mjs` writes `catalog.schema.json` from the same
 *   definition, so the published schema and the enforced schema cannot drift.
 *
 * Zod ships with the server, so this adds no dependency.
 */

import { z } from 'zod';

export const CATALOG_VERSION_SCHEMA = z.number().int().positive();

export const PRECONDITION_OP_SCHEMA = z.enum(['requires', 'forbids']);
export const SEVERITY_SCHEMA = z.enum(['blocker', 'warning']);
export const TENANT_SCOPE_SCHEMA = z.enum(['tenant', 'cross-tenant', 'global']);
export const CAPABILITY_STATUS_SCHEMA = z.enum(['verified', 'draft', 'gap']);

/**
 * Closed fact vocabulary (ADR-0003). Adding a name is a schema change on
 * purpose: it forces the new fact to be considered rather than spelled ad hoc.
 */
export const FACT_NAME_SCHEMA = z.enum([
    'qualified',
    'qualification',
    'absent',
    'shift',
    'wish',
    'wishApproved',
    'doctor',
    'certificate',
    'rotation',
    'workplace',
    'vacationEntitlement',
]);

const argsSchema = z.record(z.string(), z.string());

export const STRUCTURAL_PRECONDITION_SCHEMA = z.object({
    kind: z.literal('structural'),
    op: PRECONDITION_OP_SCHEMA,
    fact: FACT_NAME_SCHEMA,
    args: argsSchema,
    gloss: z.string().min(1),
});

export const VALIDATION_PRECONDITION_SCHEMA = z.object({
    kind: z.literal('validation'),
    op: PRECONDITION_OP_SCHEMA,
    fact: FACT_NAME_SCHEMA,
    args: argsSchema,
    ruleId: z.string().min(1),
    severity: SEVERITY_SCHEMA,
    gloss: z.string().min(1),
});

export const EFFECT_SCHEMA = z.object({
    op: z.enum(['add', 'remove']),
    fact: FACT_NAME_SCHEMA,
    args: argsSchema,
});

export const CAPABILITY_SCHEMA = z.object({
    id: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/, 'id must be dot.separated.lowercase'),
    summary: z.string().min(1),
    aliases: z.array(z.string().min(1)).min(1),
    module: z.string().min(1),
    status: CAPABILITY_STATUS_SCHEMA,
    verifiedAt: z.string().min(1).nullable(),
    verifiedRules: z.array(z.string()),
    tenantScope: TENANT_SCOPE_SCHEMA,
    requiredPermission: z.string().nullable(),
    /** Page key from `src/pages.config.ts`; null when no page shows it. */
    ui: z.string().min(1).nullable(),
    params: z.array(z.string().min(1)),
    preconditions: z.array(
        z.discriminatedUnion('kind', [STRUCTURAL_PRECONDITION_SCHEMA, VALIDATION_PRECONDITION_SCHEMA]),
    ),
    effects: z.array(EFFECT_SCHEMA),
    endpoints: z.array(z.string().min(1)).min(1),
    dispatch: z.string().min(1).nullable(),
    unmodelledRules: z.array(z.string()),
});

export const CATALOG_SCHEMA = z.object({
    catalogVersion: CATALOG_VERSION_SCHEMA,
    capabilities: z.array(CAPABILITY_SCHEMA),
});

/** JSON Schema for the published artifact, derived from the validator above. */
export function catalogJsonSchema(): Record<string, unknown> {
    return z.toJSONSchema(CATALOG_SCHEMA, { target: 'draft-2020-12' }) as Record<string, unknown>;
}
