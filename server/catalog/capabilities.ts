/**
 * The capability catalog — single authored source of truth (ADR-0002, ADR-0003).
 *
 * Everything under `server/catalog/generated/` is produced from this file by
 * `npm run catalog:generate`. Never edit the generated artifacts by hand.
 *
 * Two rules govern this file, both from ADR-0003:
 *
 * 1. THE CATALOG SITS BELOW THE CODE. Every `ruleId` must name a rule in
 *    `src/components/validation/rules/index.ts`, and every entry in
 *    `endpoints` must name a route that exists. `npm run catalog:check` and
 *    `src/components/validation/__tests__/catalogFidelity.test.ts` enforce
 *    both. A capability that has not been checked against those sources is
 *    `status: 'draft'`.
 *
 * 2. A PRECONDITION IS EITHER STRUCTURAL OR A VALIDATION RULE. A structural
 *    precondition decides whether the capability applies at all and carries no
 *    severity. A validation precondition cites a real rule and carries that
 *    rule's severity. Collapsing the two is what made v1 false about the code.
 *
 * `unmodelledRules` records validation rules that demonstrably apply to the
 * capability but cannot be expressed as a fact predicate — max consecutive
 * days, service limits, staffing minimums. They are listed rather than forced
 * into a predicate that would misdescribe them, so the gap stays countable.
 */

/** Predicate vocabulary. Deliberately small and closed (ADR-0003). */
export type PreconditionOp = 'requires' | 'forbids';

export type FactName = 'qualified' | 'absent' | 'shift' | 'wish' | 'wishApproved';

export interface StructuralPrecondition {
    kind: 'structural';
    op: PreconditionOp;
    fact: FactName;
    args: Record<string, string>;
    gloss: string;
}

export interface ValidationPrecondition {
    kind: 'validation';
    op: PreconditionOp;
    fact: FactName;
    args: Record<string, string>;
    /** Must exist in `RULES`; checked by catalog:check and the fidelity test. */
    ruleId: string;
    /** Must equal the rule's own severity; checked by the fidelity test. */
    severity: 'blocker' | 'warning';
    gloss: string;
}

export type Precondition = StructuralPrecondition | ValidationPrecondition;

export type EffectOp = 'add' | 'remove';

export interface Effect {
    op: EffectOp;
    fact: FactName;
    args: Record<string, string>;
}

export type TenantScope = 'tenant' | 'cross-tenant' | 'global';
export type CapabilityStatus = 'verified' | 'draft' | 'gap';

export interface Capability {
    id: string;
    /** English. The project's lingua franca is English (AGENTS.md). */
    summary: string;
    /** German surface vocabulary, for matching ticket and process language. */
    aliases: string[];
    /** Grouping key for the target-flow projection and coverage statistics. */
    module: string;
    status: CapabilityStatus;
    /**
     * Commit at which the preconditions were last checked against the rule
     * registry. Cleared automatically when the code moves (ADR-0003).
     */
    verifiedAt?: string;
    /**
     * The rule ids that `catalogFidelity.test.ts` actually exercises for this
     * capability. Required when `status` is `verified`: the check refuses a
     * verified capability whose modelled preconditions are not all listed.
     */
    verifiedRules?: string[];
    tenantScope: TenantScope;
    /** Must be a `PERMISSION_KEYS` value; checked by catalog:check. */
    requiredPermission?: string;
    params: string[];
    preconditions: Precondition[];
    effects: Effect[];
    /** Routes this capability is reached through. Checked by catalog:check. */
    endpoints: string[];
    /**
     * For capabilities reached through `/api/db`: the entity and action the
     * caller dispatches. The proxy declares one `POST /api/db` for every
     * table, so the route alone does not identify the capability.
     */
    dispatch?: string;
    /** Rules that apply but cannot be expressed as a fact predicate. */
    unmodelledRules?: string[];
}

export const catalogVersion = 1;

export const capabilities: Capability[] = [
    {
        id: 'staff.qualify',
        summary: 'Record that a doctor holds a qualification for a position.',
        aliases: ['Qualifikation erteilen', 'Qualifikation zuweisen', 'Mitarbeiter qualifizieren'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['doctor', 'position'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'qualified',
                args: { doctor: 'doctor', position: 'position' },
                gloss: 'Doctor does not hold the qualification already.',
            },
        ],
        effects: [
            { op: 'add', fact: 'qualified', args: { doctor: 'doctor', position: 'position' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Doctor, action update',
    },
    {
        id: 'shift.assign',
        summary: 'Place a doctor into a position on a date.',
        aliases: [
            'Dienst eintragen',
            'Mitarbeiter einteilen',
            'Mitarbeiter auf Arbeitsplatz ziehen',
            'Dienst zuweisen',
            'Besetzung',
        ],
        module: 'schedule',
        status: 'verified',
        verifiedAt: 'a08ac0b',
        verifiedRules: ['qualification_requirements', 'absence_conflict', 'timeslot_overlap'],
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date', 'position'],
        preconditions: [
            {
                kind: 'validation',
                op: 'requires',
                fact: 'qualified',
                args: { doctor: 'doctor', position: 'position' },
                ruleId: 'qualification_requirements',
                severity: 'blocker',
                gloss: 'Doctor holds the mandatory qualification for this position.',
            },
            {
                kind: 'validation',
                op: 'forbids',
                fact: 'absent',
                args: { doctor: 'doctor', date: 'date' },
                ruleId: 'absence_conflict',
                severity: 'blocker',
                gloss: 'Doctor is not marked absent (Frei / Nicht verfügbar) that day.',
            },
            {
                kind: 'validation',
                op: 'forbids',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'date' },
                ruleId: 'timeslot_overlap',
                severity: 'blocker',
                gloss: 'Doctor has no overlapping shift on the same timeslot.',
            },
        ],
        // These apply to the same capability but describe counts and periods,
        // which a boolean fact cannot represent without misdescribing them.
        unmodelledRules: [
            'consecutive_days',
            'service_limits',
            'staffing_minimums',
            'vacation_overshoot',
            'service_rotation_conflict',
            'relationship_conflict',
        ],
        effects: [
            { op: 'add', fact: 'shift', args: { doctor: 'doctor', date: 'date', position: 'position' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action create',
    },
    {
        id: 'shift.move',
        summary: "Move a doctor's existing shift from one date to another.",
        aliases: ['Dienst verschieben', 'Dienst umbuchen', 'Eintrag umtragen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'fromDate', 'toDate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'fromDate' },
                gloss: 'Doctor holds a shift on the origin date.',
            },
            {
                kind: 'validation',
                op: 'forbids',
                fact: 'absent',
                args: { doctor: 'doctor', date: 'toDate' },
                ruleId: 'absence_conflict',
                severity: 'blocker',
                gloss: 'Doctor is not marked absent on the destination date.',
            },
            {
                kind: 'validation',
                op: 'forbids',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'toDate' },
                ruleId: 'timeslot_overlap',
                severity: 'blocker',
                gloss: 'Doctor has no overlapping shift on the destination date.',
            },
        ],
        unmodelledRules: [
            'consecutive_days',
            'service_limits',
            'staffing_minimums',
            'vacation_overshoot',
            'service_rotation_conflict',
            'relationship_conflict',
        ],
        effects: [
            { op: 'remove', fact: 'shift', args: { doctor: 'doctor', date: 'fromDate' } },
            { op: 'add', fact: 'shift', args: { doctor: 'doctor', date: 'toDate' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action update',
    },
    {
        id: 'shift.delete',
        summary: "Remove a doctor's shift from a date.",
        aliases: ['Dienst löschen', 'Dienst entfernen', 'Eintrag austragen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'Doctor holds a shift on that date.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'shift', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action delete',
    },
    {
        id: 'rotation.apply',
        summary: 'Apply a recurring rotation, placing the doctor into a position.',
        aliases: ['Rotation anwenden', 'Rotation eintragen', 'Turnus übernehmen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date', 'position'],
        preconditions: [
            {
                kind: 'validation',
                op: 'requires',
                fact: 'qualified',
                args: { doctor: 'doctor', position: 'position' },
                ruleId: 'qualification_requirements',
                severity: 'blocker',
                gloss: 'Doctor holds the mandatory qualification for this position.',
            },
            {
                kind: 'validation',
                op: 'forbids',
                fact: 'absent',
                args: { doctor: 'doctor', date: 'date' },
                ruleId: 'absence_conflict',
                severity: 'blocker',
                gloss: 'Doctor is not marked absent that day.',
            },
        ],
        unmodelledRules: ['service_rotation_conflict', 'timeslot_overlap', 'consecutive_days'],
        effects: [
            { op: 'add', fact: 'shift', args: { doctor: 'doctor', date: 'date', position: 'position' } },
        ],
        endpoints: ['POST /api/rotations'],
    },
    {
        id: 'absence.create',
        summary: 'Record that a doctor is absent on a date.',
        aliases: ['Abwesenheit eintragen', 'Krankmeldung erfassen', 'Frei eintragen', 'Urlaub eintragen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_approve_absence',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'absent',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'Doctor is not already marked absent that day.',
            },
        ],
        effects: [
            { op: 'add', fact: 'absent', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['POST /api/absence-requests'],
    },
    {
        id: 'absence.cancel',
        summary: 'Clear a recorded absence for a doctor on a date.',
        aliases: ['Abwesenheit stornieren', 'Krankmeldung zurücknehmen', 'Frei austragen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_approve_absence',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'absent',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'Doctor is in fact absent that day.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'absent', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['DELETE /api/absence-requests/:id'],
    },
    {
        id: 'wish.create',
        summary: "Record a doctor's wish for a date.",
        aliases: ['Wunsch eintragen', 'Wunsch erfassen', 'Wunschkiste befüllen'],
        module: 'wish',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'wish',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'No wish is recorded for that date yet.',
            },
        ],
        effects: [
            { op: 'add', fact: 'wish', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity WishRequest, action create',
    },
    {
        id: 'wish.approve',
        summary: "Approve a doctor's wish for a date.",
        aliases: ['Wunsch genehmigen', 'Wunsch bestätigen', 'Wunsch zusagen'],
        module: 'wish',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_approve_wishes',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'wish',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'A wish is recorded for that date.',
            },
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'wishApproved',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'The wish is not approved already.',
            },
        ],
        effects: [
            { op: 'add', fact: 'wishApproved', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity WishRequest, action update',
    },
    {
        id: 'wish.deny',
        summary: "Discard a doctor's wish for a date.",
        aliases: ['Wunsch ablehnen', 'Wunsch verwerfen', 'Wunsch absagen'],
        module: 'wish',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_approve_wishes',
        params: ['doctor', 'date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'wish',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'A wish is recorded for that date.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'wish', args: { doctor: 'doctor', date: 'date' } },
            // An approved wish must not outlive its wish. The closed effect
            // vocabulary has no way to state that as an invariant, so the
            // cascade is written out literally instead (ADR-0003).
            { op: 'remove', fact: 'wishApproved', args: { doctor: 'doctor', date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity WishRequest, action delete',
    },
];
