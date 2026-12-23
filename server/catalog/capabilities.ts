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

export type FactName = 'qualified' | 'qualification' | 'absent' | 'shift' | 'wish' | 'wishApproved'
    | 'doctor' | 'certificate' | 'rotation' | 'workplace' | 'vacationEntitlement';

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
    /**
     * Page key from `src/pages.config.ts` that shows this capability, for the
     * chatbot's navigator projection. Checked by catalog:check against the real
     * route registry, so an anchor cannot rot silently (ADR-0005). Absent when
     * no page shows it — a gap is not a place.
     */
    ui?: string;
}

export const catalogVersion = 1;

export const capabilities: Capability[] = [
    {
        id: 'staff.qualify',
        ui: 'Staff',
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
        id: 'qualification.list',
        ui: 'Staff',
        summary: 'Open the qualification manager and browse the qualifications defined for the tenant.',
        aliases: [
            'Qualifikations-Manager finden',
            'Qualifikationen verwalten',
            'Qualifikationsliste anzeigen',
            'Qualifikationen einsehen',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Qualification, action list',
    },
    {
        id: 'qualification.create',
        ui: 'Staff',
        summary: 'Define a new qualification with name, short label, category and badge colour.',
        aliases: [
            'Neue Qualifikation anlegen',
            'Qualifikation erstellen',
            'Qualifikation hinzufügen',
            'Qualifikation definieren',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['qualification'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'qualification',
                args: { qualification: 'qualification' },
                gloss: 'No qualification with that name exists yet.',
            },
        ],
        effects: [
            { op: 'add', fact: 'qualification', args: { qualification: 'qualification' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Qualification, action create',
    },
    {
        id: 'qualification.update',
        ui: 'Staff',
        summary: 'Edit a qualification, including whether it requires a certificate and how long that certificate is valid.',
        aliases: [
            'Qualifikation bearbeiten',
            'Zertifikatspflicht festlegen',
            // How long a certificate counts as valid is decided here, not on the
            // uploaded file. Without these a question about a validity period
            // matched "Zertifikat" in five capabilities and none of them won.
            'Gültigkeit von Zertifikaten festlegen',
            'Zertifikat nur für einen bestimmten Zeitraum',
            'Zertifikatslaufzeit festlegen',
            'Zertifikat für Qualifikation erforderlich',
            'Qualifikation ändern',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['qualification'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'qualification',
                args: { qualification: 'qualification' },
                gloss: 'The qualification exists.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Qualification, action update',
    },
    {
        id: 'qualification.delete',
        ui: 'Staff',
        summary: 'Delete a qualification together with its assignments to employees and workplaces.',
        aliases: [
            'Qualifikation löschen',
            'Qualifikation entfernen',
            'Qualifikation streichen',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['qualification'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'qualification',
                args: { qualification: 'qualification' },
                gloss: 'The qualification exists.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'qualification', args: { qualification: 'qualification' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Qualification, action delete',
    },
    {
        id: 'shift.assign',
        ui: 'Schedule',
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
        verifiedAt: '23fb4927',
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
                gloss: 'Doctor has no overlapping shift on the same timeslot. Demo and Konsil workplaces are workplace-neutral and never count as an overlap.',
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
        ui: 'Schedule',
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
        ui: 'Schedule',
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
        ui: 'Training',
        summary: 'Apply a recurring rotation, placing the doctor into a position.',
        aliases: ['Rotation anwenden', 'Rotation eintragen', 'Turnus übernehmen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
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
        ui: 'Vacation',
        summary: 'Record that a doctor is absent on a date.',
        aliases: ['Abwesenheit eintragen', 'Krankmeldung erfassen', 'Frei eintragen', 'Urlaub eintragen', 'krankschreiben', 'krankmelden'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        // No permission key guards this: the route lets an admin record for
        // anyone and restricts everyone else to their own record. That rule is
        // inline in the handler, so claiming `can_approve_absence` here — as an
        // earlier version did — would overstate the requirement.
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
        ui: 'Vacation',
        summary: 'Clear a recorded absence for a doctor on a date.',
        aliases: ['Abwesenheit stornieren', 'Krankmeldung zurücknehmen', 'Frei austragen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        // Same inline rule as absence.create: your own pending request only,
        // unless you are an admin. No permission key is checked.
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
        id: 'absence.approve',
        ui: 'Vacation',
        summary: 'Approve or reject an absence request.',
        aliases: ['Abwesenheit genehmigen', 'Krankmeldung genehmigen', 'Urlaubsantrag genehmigen', 'Abwesenheit ablehnen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        // The only absence route that really checks a permission — which is why
        // the review found `can_approve_absence` attached to the two entries
        // that do not use it, while the route that does went unclaimed.
        requiredPermission: 'can_approve_absence',
        params: ['absenceRequest'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'absent',
                args: { absenceRequest: 'absenceRequest' },
                gloss: 'An absence request is waiting for a decision.',
            },
        ],
        effects: [
            { op: 'add', fact: 'absent', args: { absenceRequest: 'absenceRequest' } },
        ],
        endpoints: ['PATCH /api/absence-requests/:id'],
    },
    {
        id: 'wish.create',
        ui: 'WishList',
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
        ui: 'WishList',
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
        ui: 'WishList',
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

    /* ── Staff ─────────────────────────────────────────────────────────────
     * No rule registry covers master data, so these rest on route coverage and
     * hand-authoring — weaker than the schedule capabilities, and recorded as
     * such by staying `draft` (ADR-0003, "what none of this covers").
     */

    {
        id: 'staff.create',
        ui: 'Staff',
        summary: 'Create a new employee record.',
        // 'Teammitglied' is the word the Team page prints on its own button.
        aliases: ['Mitarbeiter anlegen', 'Mitarbeiter hinzufügen', 'Neuen Mitarbeiter erfassen', 'Teammitglied hinzufügen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['doctor'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'No employee with that identity exists yet.',
            },
        ],
        effects: [
            { op: 'add', fact: 'doctor', args: { doctor: 'doctor' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Doctor, action create',
    },
    {
        id: 'staff.bulk_login',
        ui: 'Staff',
        summary: 'Create user accounts for employees that have an email address but no login yet.',
        // Without this entry "Wie lege ich einen Login an?" answered with
        // auth.login — i.e. with the login screen, the opposite of the question.
        aliases: ['Logins anlegen', 'Login anlegen', 'Zugänge für Mitarbeiter anlegen', 'Teammitglied einladen'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_users',
        params: ['doctor', 'password'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/register'],
    },
    {
        id: 'staff.update',
        ui: 'Staff',
        summary: "Change an employee's stored details.",
        aliases: ['Mitarbeiter bearbeiten', 'Mitarbeiterdaten ändern', 'Stammdaten pflegen', 'Teammitglied bearbeiten'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['doctor'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The employee exists.',
            },
        ],
        effects: [
            { op: 'add', fact: 'doctor', args: { doctor: 'doctor' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Doctor, action update',
    },
    {
        id: 'staff.staffing_plan',
        ui: 'Staff',
        summary: 'Set an employee\'s monthly staffing share (FTE) or a status code in the Stellenplan.',
        aliases: [
            'Stellenplan bearbeiten',
            'Stellenanteil eintragen',
            'Stellenanteil ändern',
            'Teilzeitstelle eintragen',
            'Teilzeit im Stellenplan',
            'Halbe Stelle eintragen',
            'Vollzeitstelle eintragen',
            'FTE eintragen',
            'Stellenanteil pro Monat',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['doctor', 'year', 'month', 'value'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The employee exists and is shown in the Stellenplan.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/atomic'],
        dispatch: 'operation upsertStaffing, entity StaffingPlanEntry',
    },
    {
        id: 'staff.role_settings',
        ui: 'Staff',
        summary: 'Define the team roles (Funktionen) and which permissions each one carries.',
        aliases: [
            'Funktionen verwalten',
            'Team-Funktionen verwalten',
            'Rollen verwalten',
            'Rolle anlegen',
            'Berechtigungen je Rolle festlegen',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['role'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity TeamRole, action update',
    },
    {
        id: 'staff.link_central',
        ui: 'Staff',
        summary: 'Link a local employee to their central employee record.',
        aliases: ['Mitarbeiter verknüpfen', 'Zentrale Verknüpfung herstellen', 'Mitarbeiter zuordnen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_link_employees',
        params: ['doctor', 'centralEmployee'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The local employee exists.',
            },
        ],
        effects: [
            {
                op: 'add',
                fact: 'doctor',
                args: { doctor: 'doctor', centralEmployee: 'centralEmployee' },
            },
        ],
        endpoints: ['POST /api/staff/central-link'],
    },
    {
        id: 'certificate.upload',
        ui: 'Staff',
        summary: 'Upload a qualification certificate for an employee.',
        aliases: ['Zertifikat hochladen', 'Qualifikationsnachweis hochladen', 'Nachweis erfassen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['doctor', 'certificate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The employee exists.',
            },
        ],
        effects: [
            {
                op: 'add',
                fact: 'certificate',
                args: { doctor: 'doctor', certificate: 'certificate' },
            },
        ],
        endpoints: ['POST /api/certificates/upload'],
    },
    {
        id: 'certificate.expiring',
        ui: 'Staff',
        summary: 'List qualification certificates that expire soon.',
        aliases: ['Ablaufende Zertifikate', 'Qualifikationen laufen ab', 'Nachweise prüfen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/certificates/expiring'],
    },

    /* ── Schedule, roster operations ──────────────────────────────────────── */

    {
        id: 'schedule.export',
        ui: 'Schedule',
        summary: 'Export the duty roster as a file.',
        aliases: ['Dienstplan exportieren', 'Plan herunterladen', 'Dienstplan als Datei'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['fromDate', 'toDate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'fromDate' },
                gloss: 'The exported period contains at least one shift.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/schedule/export'],
    },
    {
        id: 'schedule.email_roster',
        ui: 'ServiceStaffing',
        summary: 'Email each employee their assigned duties for a month.',
        aliases: ['Dienstplan versenden', 'Dienstplan per E-Mail senden', 'Plan per E-Mail schicken', 'E-Mails senden'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_send_schedule_emails',
        params: ['year', 'month'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'year' },
                gloss: 'The month contains at least one assigned duty.',
            },
        ],
        effects: [],
        // The real endpoint: `POST /api/schedule/notify` exists but is a
        // placeholder stub, so pointing at it would describe nothing.
        endpoints: ['POST /api/staff/schedule-notifications'],
    },
    {
        id: 'workplace.create',
        ui: 'Schedule',
        summary: 'Create a workplace that shifts can be assigned to.',
        // The dialog opens on the section tabs, so someone who wants a rotation
        // configured asks for the tab they see, not for a workplace.
        aliases: [
            'Arbeitsplatz anlegen',
            'Dienst anlegen',
            'Position erstellen',
            // The dialog's trigger tooltip is built from the section names, so
            // a reader quotes "Demonstrationen & Konsile" or "Dienste" plus
            // "definieren"/"konfigurieren".
            //
            // Deliberately no alias built on the bare word "Rotationen": its
            // stem is "Rotation", so it made this entry tie with the
            // Rotationsplaner on "Rotation anlegen" and left that question
            // unanswered. A question that names "Demonstrationen" still reaches
            // this entry through the two section names.
            'Demonstrationen und Konsile definieren',
            'Demonstrationen und Konsile konfigurieren',
            'Dienste definieren und konfigurieren',
            'Dienste konfigurieren',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['workplace'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'workplace',
                args: { workplace: 'workplace' },
                gloss: 'No workplace with that name exists yet.',
            },
        ],
        effects: [
            { op: 'add', fact: 'workplace', args: { workplace: 'workplace' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Workplace, action create',
    },
    {
        id: 'workplace.update',
        ui: 'Schedule',
        summary: 'Edit a workplace or duty, including the short name the staff plan shows.',
        aliases: [
            'Kürzel ändern',
            'Kürzel festlegen',
            'Arbeitsplatz bearbeiten',
            'Dienst bearbeiten',
            'Diensteinstellungen ändern',
            'Arbeitszeit-Anteil ändern',
            'Pauschale setzen',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['workplace'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'workplace',
                args: { workplace: 'workplace' },
                gloss: 'The workplace exists.',
            },
        ],
        effects: [
            { op: 'add', fact: 'workplace', args: { workplace: 'workplace' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Workplace, action update',
    },

    /* ── Wochenplan: Werkzeuge ────────────────────────────────────────────── *
     * The actions a planner takes on the board itself, as opposed to editing a
     * single entry. Every one of these is a write through the generic proxy, so
     * `dispatch` says which entity and action the caller sends — the route alone
     * does not identify the operation (ADR-0002).
     */

    {
        id: 'schedule.autofill',
        ui: 'Schedule',
        summary: 'Generate filling suggestions for the open duties of a period.',
        aliases: ['Auto-Fill', 'Vorschläge generieren', 'Plan automatisch füllen', 'Dienste vorschlagen lassen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'category'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'date' },
                gloss: 'The period has at least one duty that is not filled yet.',
            },
        ],
        effects: [],
        // The engine runs in the browser; nothing is written until the planner
        // accepts the preview.
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action bulkCreate',
    },
    {
        id: 'schedule.preview_confirm',
        ui: 'Schedule',
        summary: 'Accept or discard the generated filling suggestions.',
        aliases: ['Vorschläge übernehmen', 'Vorschläge verwerfen', 'Auto-Fill bestätigen', 'Vorschläge annehmen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'date' },
                gloss: 'A preview with suggestions is showing.',
            },
        ],
        effects: [
            { op: 'add', fact: 'shift', args: { date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action bulkCreate',
    },
    {
        id: 'schedule.undo',
        ui: 'Schedule',
        summary: 'Undo the last change to the board.',
        aliases: ['Rückgängig', 'Letzte Änderung zurücknehmen', 'Rückgängig machen', 'Undo'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: [],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: {},
                gloss: 'The session has at least one undoable change.',
            },
        ],
        effects: [],
        // The undo stack is client-side; the inverse write goes through the proxy.
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action update',
    },
    {
        id: 'schedule.block_cell',
        ui: 'Schedule',
        summary: 'Lock a cell so no one can be planned into it, with a reason.',
        aliases: ['Zelle sperren', 'Arbeitsplatz sperren', 'Zelle blockieren', 'Sperrung eintragen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'position', 'reason'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ScheduleBlock, action create (type block)',
    },
    {
        id: 'schedule.unblock_cell',
        ui: 'Schedule',
        summary: 'Remove a lock from a cell.',
        aliases: ['Sperrung aufheben', 'Zelle entsperren', 'Sperre entfernen', 'Blockierung lösen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'position'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'date' },
                gloss: 'The cell is locked.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ScheduleBlock, action delete',
    },
    {
        id: 'schedule.info_add',
        ui: 'Schedule',
        summary: 'Attach a short informational note to a cell.',
        aliases: ['Info hinterlegen', 'Zellinfo eintragen', 'Hinweis in Zelle', 'Info an Zelle'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'position', 'text'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ScheduleBlock, action create (type info)',
    },
    {
        id: 'schedule.clear_day',
        ui: 'Schedule',
        summary: 'Remove every entry of one day in a row.',
        aliases: ['Tag leeren', 'Tag freiräumen', 'Alle Einträge des Tages löschen', 'Tag zurücksetzen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'position'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'date' },
                gloss: 'The day holds at least one entry in that row.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'shift', args: { date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action bulkDelete',
    },
    {
        id: 'schedule.clear_row',
        ui: 'Schedule',
        summary: 'Remove every entry of one row across the visible period.',
        aliases: ['Zeile leeren', 'Arbeitsplatz leeren', 'Ganze Zeile freiräumen', 'Zeile zurücksetzen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['position'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { position: 'position' },
                gloss: 'The row holds at least one entry.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'shift', args: { position: 'position' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action bulkDelete',
    },
    {
        id: 'schedule.clear_week',
        ui: 'Schedule',
        summary: 'Remove every entry of the displayed week.',
        aliases: ['Woche leeren', 'Wochenplan leeren', 'Ganze Woche freiräumen', 'Woche zurücksetzen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'date' },
                gloss: 'The week holds at least one entry.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'shift', args: { date: 'date' } },
        ],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action bulkDelete',
    },
    {
        id: 'schedule.note',
        ui: 'Schedule',
        summary: 'Write a free-text note into a cell of the "Sonstiges" row.',
        // "Notiz schreiben" is deliberately absent: "schreiben" sits inside
        // "krankschreiben", and the token matcher would then treat a sick-leave
        // question as a note question, turning a clear answer into a tie.
        aliases: ['Notiz erfassen', 'Freitext eintragen', 'Bemerkung erfassen', 'Hinweis in Sonstiges'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['date', 'text'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ScheduleNote, action create',
    },
    {
        id: 'schedule.conflict_check',
        ui: 'Schedule',
        summary: 'Check the visible period against the validation rules.',
        aliases: ['Regelprüfung', 'Regelkonformität prüfen', 'Konflikte prüfen', 'Plan auf Fehler prüfen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        // Reads the visible plan and runs ShiftValidator in the browser; the
        // findings come from the rule registry the catalog already cites.
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },
    {
        id: 'schedule.view_switch',
        ui: 'Schedule',
        summary: 'Switch the board between day, week and month view.',
        aliases: ['Ansicht wechseln', 'Tagesansicht', 'Wochenansicht', 'Monatsansicht', 'Ansicht ändern'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['view'],
        preconditions: [],
        effects: [],
        // A client-side preference; no write and no permission.
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },
    {
        id: 'schedule.time_display',
        ui: 'Schedule',
        summary: 'Choose whether a plan cell shows no time, the exact time or the timeslot name.',
        // No bare "Ansicht anpassen": the eye menu exists on four pages, so that
        // phrasing alone cannot pick one. Each page's entry names its page
        // instead; a bare question stays ambiguous and is answered with
        // suggestions rather than a guess.
        aliases: ['Zeitkonten-Information', 'Arbeitszeit anzeigen', 'Uhrzeit im Plan anzeigen', 'Zeitfenster anzeigen', 'Ansicht anpassen im Wochenplan'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },
    {
        id: 'schedule.doctor_sort',
        ui: 'Schedule',
        summary: 'Order the staff list of the Wochenplan by team order, name or surname.',
        // The same menu exists on four pages. Every alias here names this page,
        // because the control name alone belongs to all four.
        aliases: [
            'Sortierung im Wochenplan ändern',
            'Mitarbeiter im Wochenplan sortieren',
            'Wochenplan nach Nachname sortieren',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'staff.doctor_sort',
        ui: 'Staff',
        summary: 'Order the employee list of the Team page by team order, name or surname.',
        aliases: [
            'Sortierung im Team ändern',
            'Mitarbeiter im Team sortieren',
            'Team nach Nachname sortieren',
            'Reihenfolge der Mitarbeiter im Team ändern',
            // On Team the eye menu holds nothing but the sort section, so the
            // menu's own name is a correct way to ask for it here.
            'Ansicht anpassen im Team',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'staff_plan.doctor_sort',
        ui: 'StaffPlan',
        summary: 'Order the employee rows of the Mitarbeiterplan by team order, name or surname.',
        aliases: [
            'Sortierung im Mitarbeiterplan ändern',
            'Mitarbeiter im Mitarbeiterplan sortieren',
            'Mitarbeiterplan nach Nachname sortieren',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'service_staffing.doctor_sort',
        ui: 'ServiceStaffing',
        summary: 'Order the employee list of the Dienstbesetzung by team order, name or surname.',
        aliases: [
            'Sortierung in der Dienstbesetzung ändern',
            'Mitarbeiter in der Dienstbesetzung sortieren',
            'Dienstbesetzung nach Nachname sortieren',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'staff_plan.view_options',
        ui: 'StaffPlan',
        summary: 'Choose which entries the Mitarbeiterplan cells offer, such as rotations next to services.',
        aliases: [
            'Ansicht anpassen im Mitarbeiterplan',
            'Einstellungen im Mitarbeiterplan',
            'Rotationen im Mitarbeiterplan anzeigen',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['option'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'service_staffing.view_options',
        ui: 'ServiceStaffing',
        summary: 'Choose how the Dienstbesetzung shows working times and names.',
        aliases: [
            'Ansicht anpassen in der Dienstbesetzung',
            'Namensdarstellung in der Dienstbesetzung',
            'Arbeitszeiten in der Dienstbesetzung anzeigen',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['option'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'service_staffing.workplace_config',
        ui: 'ServiceStaffing',
        summary: 'Create and edit duties and workplaces from the Dienstbesetzung toolbar.',
        // The same dialog sits behind the gear on the Wochenplan and the
        // Mitarbeiterplan, so the page has to be part of the wording. A user
        // who asks "Wie lege ich einen Dienst in der Dienstbesetzung an?" was
        // told there is no such function.
        aliases: [
            'Dienst anlegen in der Dienstbesetzung',
            'Arbeitsplatz anlegen in der Dienstbesetzung',
            'Dienste konfigurieren in der Dienstbesetzung',
            'Zahnrad in der Dienstbesetzung',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Workplace, action create',
    },
    {
        id: 'service_staffing.colors',
        ui: 'ServiceStaffing',
        summary: 'Recolour roles and duties from the Dienstbesetzung toolbar.',
        // Same dialog as `schedule.colors` behind the palette, so the page has
        // to be in the wording — otherwise the Dienstbesetzung question was
        // answered with the view options, which is a different menu.
        aliases: [
            'Farben anpassen in der Dienstbesetzung',
            'Farbeinstellungen in der Dienstbesetzung',
            'Farben in der Dienstbesetzung ändern',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['category', 'name', 'color'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity SystemSetting, action update',
    },
    {
        id: 'service_staffing.export',
        ui: 'ServiceStaffing',
        summary: 'Export or print the Dienstbesetzung for the shown month.',
        // The same ExportPrintMenu sits on all three plan pages. Without this
        // entry, "Wie exportiere ich die Dienstbesetzung?" found nothing at all —
        // the page's other entries are about configuration, not output.
        aliases: [
            'Dienstbesetzung exportieren',
            'Dienstbesetzung drucken',
            'Exportieren in der Dienstbesetzung',
            'Dienstbesetzung als Datei',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['fromDate', 'toDate'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/schedule/export'],
    },
    {
        id: 'staff_plan.workplace_config',
        ui: 'StaffPlan',
        summary: 'Create and edit duties and workplaces from the Mitarbeiterplan toolbar.',
        // The Mitarbeiterplan renders the same gear as the Wochenplan, only with
        // the "Dienste" tab preselected. Without its own entry, "Dienst anlegen
        // im Mitarbeiterplan" found nothing — the page's only other entry is
        // about the period switch.
        aliases: [
            'Dienst anlegen im Mitarbeiterplan',
            'Arbeitsplatz anlegen im Mitarbeiterplan',
            'Dienste konfigurieren im Mitarbeiterplan',
            'Zahnrad im Mitarbeiterplan',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Workplace, action create',
    },
    {
        id: 'staff_plan.colors',
        ui: 'StaffPlan',
        summary: 'Recolour roles and duties from the Mitarbeiterplan toolbar.',
        aliases: [
            'Farben anpassen im Mitarbeiterplan',
            'Farbeinstellungen im Mitarbeiterplan',
            'Farben im Mitarbeiterplan ändern',
        ],
        // Without this entry the question landed on the view options: the only
        // entry on the page that mentioned colours at all.
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['category', 'name', 'color'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity SystemSetting, action update',
    },
    {
        id: 'schedule.colors',
        ui: 'Schedule',
        summary: 'Recolour roles, workplaces, rotations, absences and sections for the whole tenant.',
        aliases: ['Farben anpassen', 'Farbeinstellungen', 'Farben ändern', 'Farben zuweisen', 'Farbe für Arbeitsplatz'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        // Tenant-wide appearance, not a planning action: the colours are stored
        // as system settings and every user of the tenant sees them.
        requiredPermission: 'can_edit_schedule',
        params: ['category', 'name', 'color'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ColorSetting, action update',
    },
    {
        id: 'schedule.sections',
        ui: 'Schedule',
        summary: 'Rename, reorder and show or hide the panel sections of the board.',
        aliases: ['Panel-Konfiguration', 'Bereiche anpassen', 'Abschnitte sortieren', 'Bereiche umbenennen', 'Bereiche ausblenden'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        // The section names are also what the sidebar and the assistant call a
        // page — renaming here renames them everywhere.
        requiredPermission: 'can_edit_schedule',
        params: ['section', 'order'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity SystemSetting, action update (section_config)',
    },

    /* ── Plan entries and releases ───────────────────────────────────────── */

    {
        id: 'schedule.entries_read',
        ui: 'Schedule',
        summary: 'Read visible schedule and service staffing entries for a date range.',
        aliases: ['Plan anzeigen', 'Planeinträge anzeigen', 'Einsatzplan anzeigen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['planType', 'startDate', 'endDate'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/plan-entries/:planType'],
    },
    {
        id: 'schedule.entries_write',
        ui: 'Schedule',
        summary: 'Create, update, move or delete schedule and service staffing entries.',
        aliases: ['Planeintrag ändern', 'Dienst ändern', 'Einsatzplan ändern', 'Mehrere Dienste ändern'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['planType', 'id', 'data', 'ids'],
        preconditions: [],
        effects: [],
        endpoints: [
            'POST /api/plan-entries/:planType',
            'POST /api/plan-entries/:planType/bulk',
            'PUT /api/plan-entries/:planType/:id',
            'DELETE /api/plan-entries/:planType/:id',
            'DELETE /api/plan-entries/:planType/bulk',
        ],
    },
    {
        id: 'schedule.release_read',
        ui: 'Schedule',
        summary: 'Read plan release statuses, the tenant minimum status and post-release changes.',
        aliases: ['Freigabestatus anzeigen', 'Planänderungen anzeigen', 'Änderungen nach Freigabe', 'Mindeststatus anzeigen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['planType', 'date', 'startDate', 'endDate'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/plan-release/:planType/:date',
            'GET /api/plan-release/:planType/:startDate/:endDate',
            'GET /api/plan-release/minimum-status',
        ],
    },
    {
        id: 'schedule.release_set',
        ui: 'Schedule',
        summary: 'Set the release status of a day, week or month plan.',
        aliases: ['Plan freigeben', 'Freigabestatus ändern', 'Einsatzplan freigeben'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_release_plans',
        params: ['planType', 'period', 'startDate', 'endDate', 'status'],
        preconditions: [],
        effects: [],
        endpoints: ['PUT /api/plan-release/:planType/:startDate/:endDate'],
    },
    {
        id: 'schedule.release_minimum',
        ui: 'Admin',
        summary: 'Set the tenant-wide minimum release status required for non-admin plan visibility.',
        aliases: ['Mindeststatus festlegen', 'Sichtbarkeit für Nicht-Admins', 'Planfreigaben einstellen'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_release_plans',
        params: ['status'],
        preconditions: [],
        effects: [],
        endpoints: ['PUT /api/plan-release/minimum-status'],
    },

    /* ── Vacation ─────────────────────────────────────────────────────────── */

    {
        id: 'vacation.export',
        ui: 'Vacation',
        summary: 'Export or print the absence plan as Excel, PDF or paper.',
        aliases: [
            'Abwesenheiten exportieren',
            'Abwesenheitsplan exportieren',
            'Abwesenheiten drucken',
            'Abwesenheiten als PDF',
            'Abwesenheiten als Excel',
            'Jahresübersicht Abwesenheiten exportieren',
            'Exportieren und Drucken bei den Abwesenheiten',
        ],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        // The menu sits outside `!isReadOnly`: read-only users export only
        // their own record and the positions their view offers. The server
        // route enforces that scope; no permission key is checked.
        params: ['year', 'doctorIds'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/vacation/export'],
    },
    {
        id: 'vacation.settings',
        ui: 'Vacation',
        summary: 'Open the general settings of the absences page, including conflict rules and display options.',
        aliases: [
            'Einstellungen der Abwesenheiten',
            'Allgemeine Einstellungen',
            'Abwesenheits-Einstellungen ändern',
            'Schulferien anzeigen einstellen',
        ],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_master_data',
        params: ['key', 'value'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity SystemSetting, action update',
    },
    {
        id: 'vacation.entitlement.set',
        ui: 'Vacation',
        summary: 'Set the vacation entitlement of an employee for a year.',
        aliases: ['Urlaubsanspruch setzen', 'Urlaubstage festlegen', 'Anspruch pflegen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_shift_vacation',
        params: ['doctor', 'year'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The employee exists.',
            },
        ],
        effects: [
            {
                op: 'add',
                fact: 'vacationEntitlement',
                args: { doctor: 'doctor', year: 'year' },
            },
        ],
        endpoints: ['PUT /api/vacation/shift-entitlement'],
    },

    /* ── Auth & account ──────────────────────────────────────────────────── *
     * These rest on `authMiddleware` alone, not a permission key: they act on
     * the caller's own session or data. `tenantScope: 'global'` because a
     * session precedes tenant context (login) or spans every tenant (logout,
     * password, 2FA).
     */

    {
        id: 'auth.login',
        ui: 'AuthLogin',
        summary: 'Sign in with email address and password.',
        aliases: ['Anmelden', 'Einloggen', 'Login', 'Anmeldung'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['email', 'password'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/login'],
    },
    {
        id: 'auth.logout',
        ui: 'Home',
        summary: 'End the current session and return to the login screen.',
        aliases: ['Abmelden', 'Ausloggen', 'Logout'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/logout'],
    },
    {
        id: 'auth.change_password',
        ui: 'Home',
        summary: 'Change your own account password.',
        aliases: ['Passwort ändern', 'Passwort wechseln', 'Passwort erneuern'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['currentPassword', 'newPassword'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/change-password'],
    },
    {
        id: 'auth.setup_2fa',
        ui: 'Home',
        summary: 'Enable two-factor authentication for your account.',
        aliases: ['Zwei-Faktor einrichten', '2FA aktivieren', 'Zwei-Faktor-Authentifizierung'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/2fa/setup'],
    },
    {
        id: 'data.issue_report',
        ui: 'Home',
        summary: "Report incorrect personal data to the current tenant's administrators.",
        aliases: ['Datenfehler melden', 'Datenproblem melden', 'Fehlerhafte Daten melden'],
        module: 'privacy',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['description'],
        preconditions: [],
        effects: [],
        // No permission key: any authenticated user may report their own data.
        endpoints: ['POST /api/auth/report-data-issue'],
    },

    /* ── Admin ───────────────────────────────────────────────────────────── *
     * The whole admin router sits behind `requirePermission('can_manage_system')`
     * (except the two entries below that read `can_manage_users` from the auth
     * router). Both are master-DB operations, so `tenantScope: 'global'`.
     */

    {
        id: 'admin.list_users',
        ui: 'Admin',
        summary: 'List the application users and their roles.',
        aliases: ['Benutzer verwalten', 'Benutzer anzeigen', 'Benutzer & Rollen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/users'],
    },
    {
        id: 'admin.reset_password',
        ui: 'Admin',
        summary: "Reset another user's password.",
        aliases: ['Passwort zurücksetzen', 'Benutzerpasswort zurücksetzen', 'Passwort neu setzen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_users',
        params: ['userId'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/users/:userId/reset-password'],
    },
    {
        id: 'admin.db_backup',
        ui: 'Admin',
        summary: 'Create a backup of the database.',
        aliases: ['Backup erstellen', 'Datenbank sichern', 'Datenbank-Backup'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/database/backup'],
    },
    {
        id: 'admin.run_migrations',
        ui: 'Admin',
        summary: 'Apply pending database migrations.',
        aliases: ['Migrationen ausführen', 'Datenbank aktualisieren', 'Schema aktualisieren'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/run-migrations'],
    },
    {
        id: 'admin.db_token',
        ui: 'Admin',
        summary: 'Create an access token for a tenant database.',
        aliases: ['DB-Token erstellen', 'Datenbank-Zugang anlegen', 'Datenbank-Token'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/db-tokens'],
    },
    {
        id: 'admin.settings',
        ui: 'Admin',
        summary: 'Change central system settings.',
        aliases: ['Einstellungen ändern', 'Systemeinstellungen', 'Einstellungen speichern'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['key', 'value'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/settings'],
    },

    /* ── Certificates (continued) ────────────────────────────────────────── *
     * The certificate router checks `authMiddleware` only; the upload/analysis/
     * reminder actions are gated by the fact they operate on the tenant's own
     * certificates, not by a permission key.
     */

    {
        id: 'certificate.analyze',
        ui: 'Staff',
        summary: 'Extract the validity period and metadata from an uploaded certificate.',
        aliases: ['Zertifikat analysieren', 'Laufzeit erkennen', 'Zertifikat auswerten'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['certificate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'certificate',
                args: { certificate: 'certificate' },
                gloss: 'The certificate has been uploaded.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/certificates/:id/analyze'],
    },
    {
        id: 'certificate.remind',
        ui: 'Staff',
        summary: 'Send expiry reminders for certificates that run out soon.',
        aliases: ['Zertifikats-Erinnerung senden', 'Ablauf erinnern', 'Erinnerungen versenden'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/certificates/reminders/send'],
    },

    /* ── Vacation (continued) ────────────────────────────────────────────── */

    {
        id: 'vacation.carry_over',
        ui: 'Vacation',
        summary: 'Carry leftover vacation days over into the next year.',
        aliases: ['Urlaub übertragen', 'Resturlaub übertragen', 'Urlaubstage übernehmen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_shift_vacation',
        params: ['doctor', 'year'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'vacationEntitlement',
                args: { doctor: 'doctor', year: 'year' },
                gloss: 'The employee has vacation entitlement for the year.',
            },
        ],
        effects: [
            {
                op: 'add',
                fact: 'vacationEntitlement',
                args: { doctor: 'doctor', year: 'nextYear' },
            },
        ],
        endpoints: ['POST /api/vacation/shift-entitlement/carry-over'],
    },
    {
        id: 'vacation.record_shift_days',
        ui: 'Vacation',
        summary: 'Mark a day as shift vacation, consuming shift-vacation entitlement.',
        aliases: ['Schichturlaub eintragen', 'Schichttag markieren', 'Schichturlaub erfassen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_shift_vacation',
        params: ['doctor', 'date'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/vacation/shift-days'],
    },

    /* ── Verbünde (cross-department pools) ───────────────────────────────── */

    {
        id: 'group.create',
        ui: 'Admin',
        summary: 'Create a cross-department pool (Verbund) of tenants, dienst or rotation.',
        // One dialog, one button: the type card inside decides whether the
        // result is a Dienst-Verbund or a Rotationsverbund. The rotation words
        // belong here rather than in an entry of their own — listing the same
        // button under both vocabulary sets made the probe sheet ask one
        // question twice and answer it with two different paths.
        aliases: ['Verbund anlegen', 'Verbund erstellen', 'Rotationsverbund anlegen', 'Rotationsverbund erstellen', 'Turnus definieren', 'Gruppe anlegen', 'Pool erstellen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        // Two tables behind one dialog: the type card decides whether the row
        // lands in `groups` or in `rotation_groups`.
        endpoints: ['POST /api/groups', 'POST /api/rotations'],
    },
    {
        id: 'group.assign_pool_shift',
        ui: 'ServiceStaffing',
        summary: 'Assign a pool shift to an employee across tenants.',
        aliases: ['Pool-Dienst eintragen', 'Verbund-Dienst zuweisen', 'Gruppendienst zuweisen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_assign_pool_shifts',
        params: ['doctor', 'date', 'position'],
        preconditions: [],
        effects: [
            { op: 'add', fact: 'shift', args: { doctor: 'doctor', date: 'date', position: 'position' } },
        ],
        endpoints: ['POST /api/groups/:groupId/shifts'],
    },

    /* ── Workplace links ─────────────────────────────────────────────────── */

    {
        id: 'workplace.link',
        ui: 'Admin',
        summary: 'Link a workplace between two tenants so they share one position.',
        aliases: ['Arbeitsplatz verknüpfen', 'Arbeitsplatz-Link erstellen', 'Arbeitsplätze verknüpfen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['workplace', 'tenant'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'workplace',
                args: { workplace: 'workplace' },
                gloss: 'The workplace is not linked already.',
            },
        ],
        effects: [
            { op: 'add', fact: 'workplace', args: { workplace: 'workplace', tenant: 'tenant' } },
        ],
        endpoints: ['POST /api/workplace-links'],
    },

    /* ── Staff (continued) ───────────────────────────────────────────────── */

    {
        id: 'staff.unlink_central',
        ui: 'Staff',
        summary: 'Unlink a local employee from their central employee record.',
        aliases: ['Verknüpfung aufheben', 'Mitarbeiter-Verknüpfung lösen', 'Zentrale Verknüpfung trennen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_link_employees',
        params: ['doctor'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The local employee is linked to a central record.',
            },
        ],
        effects: [
            {
                op: 'remove',
                fact: 'doctor',
                args: { doctor: 'doctor', centralEmployee: 'centralEmployee' },
            },
        ],
        endpoints: ['POST /api/staff/central-unlink'],
    },

    /* ── Schedule (continued) ────────────────────────────────────────────── */

    {
        id: 'schedule.export_staff_plan',
        ui: 'StaffPlan',
        summary: 'Export the staff plan (Mitarbeiterplan) as a file.',
        aliases: [
            'Mitarbeiterplan exportieren',
            'Personalplan herunterladen',
            'Mitarbeiterplan als Datei',
            // The menu is called „Exportieren/Drucken“ on both plan pages, so the
            // page has to be named for the right entry to win.
            'Exportieren und Drucken im Mitarbeiterplan',
            'Mitarbeiterplan drucken',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        // The export route checks `authMiddleware` only, like its sibling
        // `schedule.export`. No permission key is enforced on the route.
        params: ['fromDate', 'toDate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { date: 'fromDate' },
                gloss: 'The exported period contains at least one entry.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/schedule/export-staff-plan'],
    },
    {
        id: 'schedule.staff_plan_period',
        ui: 'StaffPlan',
        summary: "Choose whether the staff plan's columns span a day, a week or a month.",
        // "Monatsansicht" alone belongs to the Wochenplan, so every alias names
        // the page. Without that, "ganzen Monat sehen" reached the Wochenplan
        // entry and the answer pointed at the wrong screen.
        aliases: [
            // First because it is the label the answer shows, and because "die
            // Ansicht" is the word a reader uses for day/week/month. The
            // Wochenplan's eye menu is also called "Ansicht anpassen", so the
            // page has to be in the label for the tie to break here.
            'Mitarbeiterplan Ansicht wechseln',
            'Zeitraum im Mitarbeiterplan wechseln',
            'Monat im Mitarbeiterplan anzeigen',
            'Mitarbeiterplan Monatsansicht',
            'Mitarbeiterplan Tag Woche Monat',
        ],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['granularity'],
        preconditions: [],
        effects: [],
        // A client-side column span; nothing is written.
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },

    /* ── Holidays ────────────────────────────────────────────────────────── */

    {
        id: 'holiday.list',
        ui: 'Schedule',
        summary: 'List the public and school holidays of a year.',
        aliases: ['Feiertage anzeigen', 'Ferien anzeigen', 'Feiertagskalender'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'global',
        params: ['year'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/holidays'],
    },

    /* ── Absence conflicts ───────────────────────────────────────────────── */

    {
        id: 'absence.conflict_scan',
        summary: 'List hard conflicts between a central absence and an existing assignment.',
        aliases: ['Abwesenheitskonflikte anzeigen', 'Abwesenheitskonflikte scannen', 'Krank trotz Dienst'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/absence-conflicts'],
    },
    {
        id: 'absence.conflict_acknowledge',
        summary: 'Keep an assignment despite the conflicting central absence.',
        aliases: ['Konflikt beibehalten', 'Dienst trotz Krankheit behalten', 'Konflikt bestätigen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date', 'position', 'workplace'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'The doctor is assigned that day, conflicting with a central absence.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/absence-conflicts/acknowledge'],
    },

    /* ── Web push notifications ──────────────────────────────────────────── */

    {
        id: 'push.config',
        ui: 'Home',
        summary: 'Read whether web push is configured and whether the account is staff-linked.',
        aliases: ['Benachrichtigungskonfiguration', 'Push-Einstellungen prüfen', 'Benachrichtigungen einrichten'],
        module: 'notifications',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/push/config'],
    },
    {
        id: 'push.subscribe',
        ui: 'Home',
        summary: 'Register this device to receive web push notifications.',
        aliases: ['Push aktivieren', 'Benachrichtigungen aktivieren', 'Gerät anmelden'],
        module: 'notifications',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['subscription'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/push/subscriptions'],
    },
    {
        id: 'push.unsubscribe',
        ui: 'Home',
        summary: 'Remove this device from web push notifications.',
        aliases: ['Push deaktivieren', 'Benachrichtigungen deaktivieren', 'Push für dieses Gerät abschalten'],
        module: 'notifications',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['endpoint'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/push/subscriptions'],
    },

    /* ── Verbünde (continued) ────────────────────────────────────────────── */

    {
        id: 'group.edit',
        ui: 'Admin',
        summary: 'Rename or reconfigure a cross-department pool (Verbund).',
        // The screen calls it a Verbund even when its members are stations and
        // its workplaces are rotation rows, so a questioner who says "Rotation"
        // here is using the word the app does not. Kept as an alias because
        // people do say it — but the label stays the button's word.
        aliases: ['Verbund bearbeiten', 'Verbund umbenennen', 'Rotationsverbund umbenennen', 'Rotationsverbund bearbeiten', 'Gruppe bearbeiten'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/groups/:groupId', 'PATCH /api/rotations/:groupId'],
    },
    {
        id: 'group.delete',
        ui: 'Admin',
        summary: 'Delete a cross-department pool (Verbund).',
        aliases: ['Verbund löschen', 'Verbund entfernen', 'Rotationsverbund löschen', 'Gruppe löschen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/:groupId', 'DELETE /api/rotations/:groupId'],
    },
    {
        id: 'group.central_wishes_create',
        ui: 'WishList',
        summary: 'Record a wish for a cross-tenant pool service.',
        aliases: ['Verbund-Wunsch eintragen', 'Pool-Wunsch erfassen', 'Zentralen Wunsch erstellen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['employee', 'date', 'type'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/groups/central-wishes'],
    },
    {
        id: 'group.central_wishes_approve',
        ui: 'WishList',
        summary: 'Approve or reject a cross-tenant pool wish.',
        aliases: ['Verbund-Wunsch genehmigen', 'Pool-Wunsch entscheiden', 'Zentralen Wunsch bearbeiten'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_approve_wishes',
        params: ['wish'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/groups/central-wishes/:id'],
    },

    /* ── Vacation (continued) ────────────────────────────────────────────── */

    {
        id: 'vacation.central_absences',
        ui: 'Vacation',
        summary: 'Read the central absence rows of an employee for a year.',
        aliases: ['Zentrale Abwesenheiten anzeigen', 'Abwesenheiten einsehen', 'Zentralen Urlaub anzeigen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor', 'year'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/vacation/central-absences'],
    },

    /* ── Staff (continued) ───────────────────────────────────────────────── */

    {
        id: 'staff.list',
        ui: 'Staff',
        summary: 'List every employee of the current tenant.',
        aliases: ['Mitarbeiterliste', 'Mitarbeiter anzeigen', 'Personalübersicht'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/staff'],
    },
    {
        id: 'staff.central_employees',
        ui: 'Staff',
        summary: 'Browse the central employee directory to link a local employee.',
        aliases: ['Zentrale Mitarbeiter durchsuchen', 'Zentrale Mitarbeiterliste anzeigen', 'Zentrale Stammdaten anzeigen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['costCenter'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/staff/central-employees'],
    },

    /* ── Certificates (continued) ────────────────────────────────────────── */

    {
        id: 'certificate.check',
        ui: 'Staff',
        summary: 'Validate a certificate file before it is uploaded.',
        aliases: ['Zertifikat prüfen', 'Nachweis validieren', 'Zertifikatsprüfung'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['certificate'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/certificates/check'],
    },
    {
        id: 'certificate.list',
        ui: 'Staff',
        summary: 'List the qualification certificates of the current tenant.',
        aliases: ['Zertifikate anzeigen', 'Nachweise auflisten', 'Zertifikatsübersicht'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/certificates'],
    },

    /* ── Auth (continued) ────────────────────────────────────────────────── */

    {
        id: 'auth.register_user',
        ui: 'Admin',
        summary: 'Create a new application user.',
        aliases: ['Benutzer anlegen', 'Benutzerkonto erstellen', 'Neuen Benutzer erfassen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_users',
        params: ['email', 'role'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/register'],
    },
    {
        id: 'auth.trusted_devices',
        ui: 'Home',
        summary: 'List the devices trusted for the current account.',
        aliases: ['Vertrauenswürdige Geräte', 'Geräte anzeigen', 'Angemeldete Geräte'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/trusted-devices'],
    },
    {
        id: 'auth.disable_2fa',
        ui: 'Home',
        summary: 'Turn off two-factor authentication for your account.',
        aliases: ['Zwei-Faktor deaktivieren', '2FA deaktivieren', 'Zwei-Faktor-Authentifizierung ausschalten'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/2fa/disable'],
    },

    /* ── Auth & account (continued) ──────────────────────────────────────── */

    {
        id: 'auth.view_profile',
        ui: 'Home',
        summary: 'Read your own account profile.',
        aliases: ['Eigenes Profil anzeigen', 'Mein Profil', 'Kontodaten anzeigen'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/me'],
    },
    {
        id: 'auth.update_profile',
        ui: 'Home',
        summary: 'Change your own account profile.',
        aliases: ['Eigenes Profil bearbeiten', 'Profil ändern', 'Kontodaten ändern'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['fields'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },
    {
        id: 'auth.read_personal_data',
        ui: 'Home',
        summary: 'Export the personal data stored about you.',
        aliases: ['Eigene Daten einsehen', 'Persönliche Daten anzeigen', 'Datenauskunft'],
        module: 'privacy',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/my-personal-data'],
    },
    {
        id: 'auth.remove_trusted_device',
        ui: 'Home',
        summary: 'Remove a device trusted for your account.',
        aliases: ['Gerät entfernen', 'Vertrauenswürdiges Gerät löschen', 'Gerät abmelden'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['device'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/auth/trusted-devices/:deviceId'],
    },
    {
        id: 'auth.update_user',
        ui: 'Admin',
        summary: "Change another user's details or role.",
        aliases: ['Benutzer bearbeiten', 'Benutzerdaten ändern', 'Rolle zuweisen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_users',
        params: ['userId'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/users/:userId'],
    },
    {
        id: 'auth.delete_user',
        ui: 'Admin',
        summary: 'Delete an application user.',
        aliases: ['Benutzer löschen', 'Benutzerkonto entfernen', 'Benutzer deaktivieren'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_users',
        params: ['userId'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/auth/users/:userId'],
    },

    /* ── Admin (continued) ───────────────────────────────────────────────── */

    {
        id: 'admin.read_settings',
        ui: 'Admin',
        summary: 'Read the central system settings.',
        aliases: ['Einstellungen anzeigen', 'Systemeinstellungen lesen', 'Konfiguration anzeigen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/admin/settings'],
    },
    {
        id: 'admin.database_stats',
        ui: 'Admin',
        summary: 'Read the size and usage statistics of the database.',
        aliases: ['Datenbankstatistik', 'Datenbankgröße anzeigen', 'Datenbank-Auslastung'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/admin/database/stats'],
    },
    {
        id: 'admin.view_logs',
        ui: 'Admin',
        summary: 'Read the master-database audit log.',
        aliases: ['Protokolle anzeigen', 'Logs einsehen', 'Aktivitäten prüfen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/admin/logs'],
    },

    /* ── Vacation (continued) ────────────────────────────────────────────── */

    {
        id: 'vacation.read_central_entitlement',
        ui: 'Vacation',
        summary: 'Read the central annual vacation entitlement of every linked employee of the tenant.',
        aliases: ['Jahresurlaubsanspruch anzeigen', 'Zentralen Urlaubsanspruch einsehen', 'Urlaubsanspruch aus Tisoware'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/vacation/entitlements'],
    },
    {
        id: 'vacation.read_entitlement',
        ui: 'Vacation',
        summary: 'Read the shift-vacation entitlement of an employee for a year.',
        aliases: ['Schichturlaubsanspruch anzeigen', 'Urlaubskonto einsehen', 'Anspruch abfragen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor', 'year'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/vacation/shift-entitlement'],
    },
    {
        id: 'vacation.remove_shift_day',
        ui: 'Vacation',
        summary: 'Clear a marked shift-vacation day.',
        aliases: ['Schichturlaubstag entfernen', 'Schichttag austragen', 'Schichturlaub zurücknehmen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_shift_vacation',
        params: ['doctor', 'date'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/vacation/shift-days'],
    },
    {
        id: 'vacation.tisoware_refresh',
        ui: 'Vacation',
        summary: 'Trigger an on-demand refresh of central absences from Tisoware.',
        aliases: ['Tisoware-Abgleich anstoßen', 'Abwesenheiten aktualisieren', 'Import erneut ausführen', 'Tisoware-Import starten', 'Abwesenheiten manuell importieren'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctorIds', 'dateFrom', 'dateTo'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/vacation/tisoware-refresh'],
    },

    /* ── Staff (continued) ───────────────────────────────────────────────── */

    {
        id: 'staff.notify',
        ui: 'ServiceStaffing',
        summary: 'Send a notification to selected employees.',
        aliases: ['Mitarbeiter benachrichtigen', 'Mitteilung senden', 'Nachricht an Mitarbeiter'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_send_schedule_emails',
        params: ['staffIds', 'message'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/staff/notify'],
    },
    {
        id: 'staff.send_email',
        ui: 'ServiceStaffing',
        summary: 'Send a free-form email to a recipient.',
        aliases: ['E-Mail senden', 'Nachricht versenden', 'E-Mail verfassen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_send_schedule_emails',
        params: ['to', 'subject'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/staff/send-email'],
    },

    /* ── Certificates (continued) ────────────────────────────────────────── */

    {
        id: 'certificate.download',
        ui: 'Staff',
        summary: 'Download an uploaded qualification certificate.',
        aliases: ['Zertifikat herunterladen', 'Nachweis öffnen', 'Zertifikat anzeigen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['certificate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'certificate',
                args: { certificate: 'certificate' },
                gloss: 'The certificate has been uploaded.',
            },
        ],
        effects: [],
        endpoints: ['GET /api/certificates/:id/download'],
    },
    {
        id: 'certificate.delete',
        ui: 'Staff',
        summary: 'Delete an uploaded qualification certificate.',
        aliases: ['Zertifikat löschen', 'Nachweis entfernen', 'Zertifikat entfernen'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['certificate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'certificate',
                args: { certificate: 'certificate' },
                gloss: 'The certificate has been uploaded.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'certificate', args: { certificate: 'certificate' } },
        ],
        endpoints: ['DELETE /api/certificates/:id'],
    },
    {
        id: 'certificate.update',
        ui: 'Staff',
        summary: 'Change the dates, note or evidence role of an uploaded certificate.',
        aliases: ['Zertifikat bearbeiten', 'Nachweis anpassen', 'Laufzeit korrigieren'],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['certificate'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'certificate',
                args: { certificate: 'certificate' },
                gloss: 'The certificate has been uploaded.',
            },
        ],
        effects: [],
        endpoints: ['PATCH /api/certificates/:id'],
    },

    /* ── Verbünde (continued) ────────────────────────────────────────────── */

    {
        id: 'group.list',
        ui: 'Admin',
        summary: 'List the cross-department pools (Verbünde) you can access.',
        // One list holds both kinds — the badge on each row says „Dienst“ or
        // „Rotation“ — so this entry answers for either word.
        aliases: ['Verbünde anzeigen', 'Rotationen anzeigen', 'Rotationsverbünde anzeigen', 'Turnusse anzeigen', 'Gruppen auflisten', 'Pools anzeigen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups', 'GET /api/rotations'],
    },
    {
        id: 'group.central_absences',
        ui: 'ServiceStaffing',
        summary: 'List central absences across all tenants of your pools.',
        aliases: ['Verbund-Abwesenheiten anzeigen', 'Pool-Abwesenheiten', 'Zentrale Abwesenheiten des Verbunds'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/central-absences'],
    },
    {
        id: 'group.central_wishes_list',
        ui: 'WishList',
        summary: 'List the cross-tenant pool wishes.',
        aliases: ['Verbund-Wünsche anzeigen', 'Pool-Wünsche anzeigen', 'Zentrale Wünsche anzeigen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/central-wishes'],
    },

    /* ── Workplace links (continued) ─────────────────────────────────────── */

    {
        id: 'workplace.links_list',
        ui: 'Admin',
        summary: 'List the workplace links between tenants.',
        aliases: ['Arbeitsplatz-Links anzeigen', 'Verknüpfungen anzeigen', 'Arbeitsplatz-Verknüpfungen auflisten'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/workplace-links'],
    },

    /* ── Absence requests (continued) ────────────────────────────────────── */

    {
        id: 'absence_request.list',
        ui: 'MyDashboard',
        summary: 'List absence requests for the current tenant.',
        // Not "Anträge anzeigen": a standalone "Anträge" is a substring of the
        // verb "beantrage", so it made "Wie beantrage ich Urlaub?" resolve here
        // — the opposite of what the user asked. A compound avoids the clash.
        aliases: ['Abwesenheitsanträge anzeigen', 'Eingegangene Abwesenheitsanträge', 'Urlaubsanträge einsehen'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['year'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/absence-requests'],
    },
    {
        id: 'absence_request.mark_viewed',
        ui: 'MyDashboard',
        summary: 'Mark an absence request as viewed.',
        aliases: ['Antrag als gesehen markieren', 'Antrag gelesen', 'Antrag als erledigt markieren'],
        module: 'absence',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['request'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/absence-requests/:id/viewed'],
    },
    {
        id: 'dashboard.wish_decision',
        ui: 'MyDashboard',
        summary: 'Decide a pending wish from the task list: enter it, note it or reject it.',
        // Same state change as wish.approve/wish.deny, but the control lives on
        // another page — so it needs its own entry, otherwise the page filter
        // hides the WishList entries and the dashboard answers nothing.
        aliases: [
            'Wunsch im Dashboard entscheiden',
            'Wunsch im Dashboard eintragen',
            'Wunsch merken im Dashboard',
            'Wunsch im Dashboard ablehnen',
            'Alle Wünsche eines Mitarbeiters entscheiden',
            'Storno-Anfrage ablehnen',
            'Dienst am gewünschten Tag eintragen',
        ],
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
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity WishRequest, action update',
    },
    {
        id: 'dashboard.wish_delete',
        ui: 'MyDashboard',
        summary: 'Delete a wish from the dashboard without notifying the employee.',
        aliases: [
            'Wunsch im Dashboard löschen',
            'Ohne Benachrichtigung löschen',
            'Storno-Anfrage bestätigen',
        ],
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
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity WishRequest, action delete',
    },
    {
        id: 'dashboard.notifications_ack',
        ui: 'MyDashboard',
        summary: 'Acknowledge plan changes, one at a time or all at once.',
        aliases: [
            'Benachrichtigungen im Dashboard abhaken',
            'Alles abhaken',
            'Planänderungen abhaken',
        ],
        module: 'notification',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['notification'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftNotification, action update',
    },
    {
        id: 'dashboard.email_alerts',
        ui: 'MyDashboard',
        summary: 'Switch the notification emails for the selected employee on or off.',
        aliases: [
            'E-Mail Alerts im Dashboard',
            'E-Mail Benachrichtigungen einschalten',
            'Benachrichtigungs-E-Mails abschalten',
        ],
        module: 'staff',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'doctor',
                args: { doctor: 'doctor' },
                gloss: 'The employee has an email address on record.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity Doctor, action update',
    },

    /* ── Tenant groups (continued) ───────────────────────────────────────── */

    {
        id: 'group.members_list',
        ui: 'Admin',
        summary: 'List the tenants of a pool group together with their role.',
        aliases: ['Verbund-Mitglieder anzeigen', 'Mandanten des Verbunds auflisten', 'Verbund-Teilnehmer einsehen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/:groupId/members', 'GET /api/rotations/:groupId/members'],
    },
    {
        id: 'group.member_add',
        ui: 'Admin',
        summary: 'Add a tenant to a pool group as member or observer.',
        // The same card renders for both kinds; a rotation group adds its
        // stations with role „Station“ and its pool with role „Springerpool“.
        aliases: ['Mandant zum Verbund hinzufügen', 'Verbund erweitern', 'Rotationsteilnehmer hinzufügen', 'Mandanten zur Rotation hinzufügen', 'Tenant aufnehmen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group', 'tenant', 'role'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/groups/:groupId/members', 'POST /api/rotations/:groupId/members'],
    },
    {
        id: 'group.member_remove',
        ui: 'Admin',
        summary: 'Remove a tenant from a pool group.',
        aliases: ['Mandant aus Verbund entfernen', 'Verbund verkleinern', 'Rotationsteilnehmer entfernen', 'Mandanten aus Rotation entfernen', 'Tenant austragen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group', 'tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/:groupId/members/:tenantId', 'DELETE /api/rotations/:groupId/members/:tenantId'],
    },
    {
        id: 'group.shared_workplace_create',
        ui: 'Admin',
        summary: 'Create a shared workplace inside a pool group.',
        aliases: ['Gemeinsamen Arbeitsplatz anlegen', 'Verbund-Arbeitsplatz erstellen', 'Pool-Arbeitsplatz hinzufügen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/groups/:groupId/workplaces'],
    },
    {
        id: 'group.shared_workplace_edit',
        ui: 'Admin',
        summary: 'Rename or reconfigure a shared workplace of a pool group.',
        aliases: ['Gemeinsamen Arbeitsplatz ändern', 'Verbund-Arbeitsplatz bearbeiten', 'Pool-Arbeitsplatz umbenennen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/groups/:groupId/workplaces/:workplaceId'],
    },
    {
        id: 'group.shared_workplace_delete',
        ui: 'Admin',
        summary: 'Delete a shared workplace from a pool group.',
        aliases: ['Gemeinsamen Arbeitsplatz löschen', 'Verbund-Arbeitsplatz entfernen', 'Pool-Arbeitsplatz streichen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/:groupId/workplaces/:workplaceId'],
    },
    {
        id: 'group.shared_workplace_qualifications',
        ui: 'Admin',
        summary: 'Require or exclude qualification names on a shared workplace.',
        aliases: ['Qualifikationen für Arbeitsplatz festlegen', 'Pflichtqualifikationen im Verbund', 'Ausschlussqualifikationen pflegen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/groups/:groupId/workplaces/:workplaceId/qualifications',
            'PUT /api/groups/:groupId/workplaces/:workplaceId/qualifications',
        ],
    },
    {
        id: 'group.shared_workplace_quotas',
        summary: 'Read and replace the staffing quotas of a shared workplace.',
        aliases: ['Stellenplan für Arbeitsplatz pflegen', 'Sollbesetzung im Verbund', 'Quoten setzen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/groups/:groupId/workplaces/:workplaceId/quotas',
            'PUT /api/groups/:groupId/workplaces/:workplaceId/quotas',
        ],
    },
    {
        id: 'group.shared_workplace_timeslots',
        ui: 'Admin',
        summary: 'Manage the timeslots a shared workplace offers.',
        aliases: ['Zeitfenster im Verbund pflegen', 'Arbeitsplatz-Zeiten festlegen', 'Dienstzeiten hinzufügen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace', 'timeslot'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/groups/:groupId/workplaces/:workplaceId/timeslots',
            'POST /api/groups/:groupId/workplaces/:workplaceId/timeslots',
            'PATCH /api/groups/:groupId/workplaces/:workplaceId/timeslots/:timeslotId',
            'DELETE /api/groups/:groupId/workplaces/:workplaceId/timeslots/:timeslotId',
        ],
    },
    {
        id: 'group.eligible_staff',
        summary: 'List the group employees whose qualifications satisfy a shared workplace.',
        aliases: ['Geeignete Mitarbeiter anzeigen', 'Qualifizierte Besetzung im Verbund', 'Passende Mitarbeiter suchen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/:groupId/workplaces/:workplaceId/eligible-staff'],
    },
    {
        id: 'group.qualification_names',
        ui: 'Admin',
        summary: 'List the qualification names used across the tenants of a pool group.',
        aliases: ['Qualifikationsnamen des Verbunds', 'Qualifikationen auflisten', 'Qualifikationsauswahl anzeigen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/:groupId/qualifications'],
    },
    {
        id: 'group.schedule',
        ui: 'ServiceStaffing',
        summary: 'Read the pool shifts a group shares for a date range.',
        aliases: ['Verbund-Dienstplan anzeigen', 'Pool-Dienste lesen', 'Geteilte Dienste einsehen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/:groupId/schedule'],
    },
    {
        id: 'group.visible_shifts',
        ui: 'ServiceStaffing',
        summary: 'Read the shared shift entries that belong on the active tenant schedule.',
        aliases: ['Geteilte Dienste anzeigen', 'Pool-Dienste im Plan', 'Verbund-Dienste einblenden'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups/visible-shifts'],
    },
    {
        id: 'group.pool_shift_create',
        ui: 'ServiceStaffing',
        summary: 'Create a pool shift for one day and workplace in a group.',
        // The dashed plus in the cell. Without it the catalog only described
        // entering, changing and deleting pool shifts — never creating one.
        aliases: ['Pool-Dienst anlegen', 'Geteilten Dienst anlegen', 'Verbund-Dienst erstellen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_assign_pool_shifts',
        params: ['group', 'date', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/groups/:groupId/shifts'],
    },
    {
        id: 'group.pool_shift_edit',
        ui: 'ServiceStaffing',
        summary: 'Change a pool shift in a group, such as its timeslot or note.',
        aliases: ['Pool-Dienst ändern', 'Geteilten Dienst umtragen', 'Verbund-Dienst bearbeiten'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_assign_pool_shifts',
        params: ['group', 'shift'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/groups/:groupId/shifts/:shiftId'],
    },
    {
        id: 'group.pool_shift_delete',
        ui: 'ServiceStaffing',
        summary: 'Delete a pool shift from a group.',
        aliases: ['Pool-Dienst löschen', 'Geteilten Dienst entfernen', 'Verbund-Dienst streichen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_assign_pool_shifts',
        params: ['group', 'shift'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/:groupId/shifts/:shiftId'],
    },
    {
        id: 'group.central_wish_delete',
        ui: 'WishList',
        summary: 'Delete a cross-tenant wish of the group.',
        aliases: ['Zentralen Wunsch löschen', 'Verbund-Wunsch entfernen', 'Wunsch im Verbund streichen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_approve_wishes',
        params: ['wish'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/central-wishes/:id'],
    },

    /* ── Rotations (continued) ───────────────────────────────────────────── */

    {
        id: 'rotation.workplace_list',
        ui: 'Admin',
        summary: 'List the rotation workplaces of a group.',
        aliases: ['Rotationsplätze anzeigen', 'Rotationszeilen auflisten', 'Rotationen des Verbunds'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/rotations/:groupId/workplaces'],
    },
    {
        id: 'rotation.workplace_create',
        ui: 'Admin',
        summary: 'Add a rotation workplace (a station row such as "Gyn 1") to a rotation group.',
        // "Rotationsplatz" is what the row is; the button inside the group says
        // "Rotation anlegen", but that phrasing is declared ambiguous in
        // `ambiguities.ts` — asking back is cheaper than guessing between the
        // calendar and the row.
        aliases: ['Rotationsplatz anlegen', 'Rotationszeile erstellen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/:groupId/workplaces'],
    },
    {
        id: 'rotation.workplace_edit',
        ui: 'Admin',
        summary: 'Rename a rotation workplace or point it at another ward tenant.',
        // Not "Rotation bearbeiten": that phrasing is declared ambiguous in
        // `ambiguities.ts`, and a catalog that both claims the phrase and asks
        // which place is meant would resolve by code order, not by data.
        aliases: ['Rotationsplatz ändern', 'Rotationszeile bearbeiten', 'Zielmandant der Rotation setzen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/rotations/:groupId/workplaces/:workplaceId'],
    },
    {
        id: 'rotation.workplace_delete',
        ui: 'Admin',
        summary: 'Delete a rotation workplace from a group.',
        aliases: ['Rotationsplatz löschen', 'Rotationszeile streichen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/rotations/:groupId/workplaces/:workplaceId'],
    },
    {
        id: 'rotation.workplace_timeslots',
        ui: 'Admin',
        summary: 'Manage the Früh-, Mittel- and Spätdienst timeslots of a rotation workplace.',
        aliases: ['Rotationsdienste pflegen', 'Frühdienst-Zeiten der Rotation', 'Zeitfenster der Rotation'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace', 'timeslot'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/rotations/:groupId/workplaces/:workplaceId/timeslots',
            'POST /api/rotations/:groupId/workplaces/:workplaceId/timeslots',
            'PATCH /api/rotations/:groupId/workplaces/:workplaceId/timeslots/:timeslotId',
            'DELETE /api/rotations/:groupId/workplaces/:workplaceId/timeslots/:timeslotId',
        ],
    },
    {
        id: 'rotation.timeslot_templates',
        ui: 'Admin',
        summary: 'List, create and delete reusable timeslot sets (Zeitfenster-Sets) for rotation workplaces.',
        aliases: ['Zeitfenster-Sets anzeigen', 'Zeitfenster-Set speichern', 'Zeitfenster-Set löschen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'template'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/rotations/:groupId/timeslot-templates',
            'POST /api/rotations/:groupId/timeslot-templates',
            'DELETE /api/rotations/:groupId/timeslot-templates/:templateId',
        ],
    },
    {
        id: 'rotation.workplace_apply_template',
        ui: 'Admin',
        summary: 'Replace a rotation workplace\'s timeslots with a stored timeslot set.',
        aliases: ['Zeitfenster-Set anwenden', 'Zeitfenster der Rotation übernehmen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace', 'template'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/:groupId/workplaces/:workplaceId/timeslots/apply-template'],
    },
    {
        id: 'rotation.mirror_sync',
        ui: 'Schedule',
        summary: 'Reconcile the materialized mirror rows of training rotations in the scheduler for a date window.',
        aliases: ['Rotationsspiegel synchronisieren', 'Spiegelmodus aktualisieren'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['dateFrom', 'dateTo', 'doctor'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotation-mirror/sync'],
    },
    {
        id: 'rotation.demand_create',
        ui: 'Schedule',
        summary: 'Request a Springer for a rotation workplace on a date.',
        aliases: ['Springer anfordern', 'Bedarfsanmeldung stellen', 'Rotation besetzen anfragen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['workplace', 'date', 'timeslot'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/demands'],
    },
    {
        id: 'rotation.demand_list',
        ui: 'Schedule',
        summary: 'List rotation demands for a date range and status.',
        aliases: ['Bedarfsanmeldungen anzeigen', 'Springer-Anfragen auflisten', 'Rotation-Bedarf einsehen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to', 'status'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/rotations/demands'],
    },
    {
        id: 'rotation.demand_cancel',
        ui: 'Schedule',
        summary: 'Cancel or reject a rotation demand.',
        aliases: ['Bedarfsanmeldung zurückziehen', 'Springer-Anfrage ablehnen', 'Rotation-Bedarf stornieren'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['demand'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/rotations/demands/:id'],
    },
    {
        id: 'rotation.visible',
        ui: 'Schedule',
        summary: 'Read the rotation workplaces, assignments and demands visible to the active tenant.',
        aliases: ['Sichtbare Rotationen anzeigen', 'Rotationsplan lesen', 'Springer-Einsätze einsehen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/rotations/visible-rotations'],
    },
    {
        id: 'rotation.my_assignments',
        ui: 'Schedule',
        summary: 'Read the rotation assignments (Springerpool stints) the signed-in employee owns.',
        aliases: ['Eigene Einsätze sehen', 'Meine Springer-Einsätze'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/rotations/my-assignments'],
    },
    {
        id: 'rotation.assignment_release',
        ui: 'Schedule',
        summary: 'Release a Springer assignment from the ward side so the pool stops offering it.',
        aliases: ['Springer freigeben', 'Einsatz freimelden', 'Rotationseinsatz zurückgeben'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'assignment'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/:groupId/assignments/:assignmentId/release'],
    },
    {
        id: 'rotation.assignment_create',
        ui: 'Schedule',
        summary: 'Assign a Springer to a rotation workplace on a date.',
        aliases: ['Springer einteilen', 'Rotationseinsatz vergeben', 'Springer zuordnen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'workplace', 'date', 'employee'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/:groupId/assignments'],
    },
    {
        id: 'rotation.assignment_edit',
        ui: 'Schedule',
        summary: 'Change a Springer assignment, such as its timeslot, note or time window.',
        aliases: ['Springer umplanen', 'Einsatz ändern', 'Springer-Einteilung bearbeiten'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'assignment'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/rotations/:groupId/assignments/:assignmentId'],
    },
    {
        id: 'rotation.assignment_delete',
        ui: 'Schedule',
        summary: 'Remove a Springer assignment from a rotation workplace.',
        aliases: ['Springer entfernen', 'Einsatz streichen', 'Einteilung aufheben'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['group', 'assignment'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/rotations/:groupId/assignments/:assignmentId'],
    },

    /* ── Workplace links (continued) ─────────────────────────────────────── */

    {
        id: 'workplace.link_edit',
        ui: 'Admin',
        summary: 'Change a workplace link between two tenant workplaces.',
        aliases: ['Arbeitsplatz-Link ändern', 'Verknüpfung bearbeiten', 'Partner-Arbeitsplatz anpassen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['link'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/workplace-links/:groupId'],
    },
    {
        id: 'workplace.link_delete',
        ui: 'Admin',
        summary: 'Delete a workplace link.',
        aliases: ['Arbeitsplatz-Link löschen', 'Verknüpfung entfernen', 'Partner-Arbeitsplatz trennen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['link'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/workplace-links/:groupId'],
    },
    {
        id: 'workplace.link_member_add',
        ui: 'Admin',
        summary: 'Add a tenant workplace as a participating side of a link.',
        aliases: ['Arbeitsplatz als Link-Seite hinzufügen', 'Seite zum Link hinzufügen', 'Partner-Arbeitsplatz aufnehmen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['link', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/workplace-links/:groupId/members'],
    },
    {
        id: 'workplace.link_member_remove',
        ui: 'Admin',
        summary: 'Remove a workplace from a link.',
        aliases: ['Arbeitsplatz aus Link entfernen', 'Arbeitsplatz aus Link lösen', 'Partner-Arbeitsplatz austragen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['link', 'workplace'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/workplace-links/:groupId/members/:memberId'],
    },
    {
        id: 'workplace.tenant_workplaces',
        ui: 'Admin',
        summary: 'List the workplaces of a tenant for the link dropdown.',
        aliases: ['Arbeitsplätze eines Mandanten anzeigen', 'Arbeitsplatz-Auswahl laden', 'Mandanten-Arbeitsplätze auflisten'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_workplace_links',
        params: ['tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/workplace-links/tenant-workplaces/:tenantId'],
    },
    {
        id: 'workplace.visible_links',
        ui: 'Schedule',
        summary: 'Read the staffing of linked partner workplaces for a date range.',
        aliases: ['Partner-Besetzung anzeigen', 'Verknüpfte Arbeitsplätze einsehen', 'Link-Besetzung lesen'],
        module: 'workplace',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: ['from', 'to'],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/workplace-links/visible-links'],
    },

    /* ── Auth (continued) ────────────────────────────────────────────────── */

    {
        id: 'auth.verify_session',
        ui: 'Home',
        summary: 'Check whether the current session token is still valid.',
        aliases: ['Sitzung prüfen', 'Anmeldung verifizieren', 'Sitzung verifizieren'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/verify'],
    },
    {
        id: 'auth.my_tenants',
        ui: 'Home',
        summary: 'List the tenants the current user may access.',
        aliases: ['Meine Mandanten anzeigen', 'Mandantenauswahl laden', 'Zugängliche Mandanten'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/my-tenants'],
    },
    {
        id: 'auth.activate_tenant',
        ui: 'Home',
        summary: 'Activate one of the user tenants and receive a tenant token.',
        aliases: ['Mandant aktivieren', 'Mandant wechseln', 'Mandanten-Token holen'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/activate-tenant/:tokenId'],
    },
    {
        id: 'auth.my_groups',
        ui: 'Home',
        summary: 'List the pool groups the current user may view.',
        // NOT "Meine Verbünde anzeigen": stop words drop the "meine", which left
        // exactly the words of the Admin list ("Verbünde anzeigen") and made the
        // two entries indistinguishable — the alias path refused both. This is a
        // bootstrap fetch with no screen of its own, so the account wording is
        // the honest one anyway.
        aliases: ['Verbünde des Benutzers', 'Gruppen des Benutzers', 'Verbund-Auswahl laden'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/auth/my-groups'],
    },
    {
        id: 'auth.verify_2fa_login',
        ui: 'AuthLogin',
        summary: 'Exchange a pending two-factor token plus a valid second factor for a session.',
        aliases: ['Zweiten Faktor bestätigen', '2FA-Anmeldung abschließen', 'Einmalcode eingeben'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['code'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/2fa/verify-login'],
    },
    {
        id: 'auth.send_2fa_email_code',
        ui: 'AuthLogin',
        summary: 'Send a one-time login code to the user email address.',
        aliases: ['Einmalcode per E-Mail senden', '2FA-Code zusenden', 'Bestätigungscode anfordern'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/2fa/send-email-code'],
    },
    {
        id: 'auth.confirm_2fa_setup',
        ui: 'Home',
        summary: 'Confirm the scanned TOTP secret and switch two-factor authentication on.',
        aliases: ['2FA-Einrichtung abschließen', 'Authenticator bestätigen', 'Zwei-Faktor aktivieren'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['code'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/2fa/verify-setup'],
    },
    {
        id: 'auth.force_change_password',
        ui: 'Home',
        summary: 'Set a new password when the account is flagged as must-change.',
        aliases: ['Passwortwechsel erzwingen', 'Neues Passwort setzen', 'Pflicht-Passwortänderung'],
        module: 'auth',
        status: 'draft',
        tenantScope: 'global',
        params: ['password'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/auth/force-change-password'],
    },

    /* ── Admin (continued) ───────────────────────────────────────────────── */

    {
        id: 'admin.db_token_list',
        ui: 'Admin',
        summary: 'Read the stored tenant database tokens, including the active one.',
        aliases: ['Datenbank-Token anzeigen', 'Mandanten-Token auflisten', 'Aktives Token einsehen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/admin/db-tokens',
            'GET /api/admin/db-tokens/:id',
            'GET /api/admin/db-tokens/active/current',
        ],
    },
    {
        id: 'admin.db_token_update',
        ui: 'Admin',
        summary: 'Update the connection details stored in a database token.',
        aliases: ['Datenbank-Token ändern', 'Mandanten-Verbindung bearbeiten', 'Token aktualisieren'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: ['PUT /api/admin/db-tokens/:id'],
    },
    {
        id: 'admin.db_token_delete',
        ui: 'Admin',
        summary: 'Delete a stored database token.',
        aliases: ['Datenbank-Token löschen', 'Mandanten-Verbindung entfernen', 'Token streichen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/admin/db-tokens/:id'],
    },
    {
        id: 'admin.db_token_activate',
        ui: 'Admin',
        summary: 'Switch the application to a stored database token, or back to the default database.',
        aliases: ['Token aktivieren', 'Auf Mandanten-Datenbank wechseln', 'Zur Standarddatenbank zurück'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: [
            'POST /api/admin/db-tokens/:id/activate',
            'POST /api/admin/db-tokens/deactivate-all',
        ],
    },
    {
        id: 'admin.db_token_test',
        ui: 'Admin',
        summary: 'Test a database token connection and whether its database exists and is empty.',
        aliases: ['Datenbank-Verbindung testen', 'Token prüfen', 'Datenbank-Status abfragen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: [
            'POST /api/admin/db-tokens/test',
            'POST /api/admin/db-tokens/check-database',
        ],
    },
    {
        id: 'admin.database_create',
        ui: 'Admin',
        summary: 'Create the database behind a database token.',
        aliases: ['Datenbank anlegen', 'Mandanten-Datenbank erstellen', 'Neue Datenbank einrichten'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['token'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/db-tokens/create-database'],
    },
    {
        id: 'admin.migration_status',
        ui: 'Admin',
        summary: 'Read the pending and applied migrations of the master and the active tenant database.',
        aliases: ['Migrationsstatus anzeigen', 'Ausstehende Migrationen prüfen', 'Datenbank-Version einsehen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: [
            'GET /api/admin/migration-status',
            'GET /api/admin/timeslot-migration-status',
        ],
    },
    {
        id: 'admin.rename_position',
        // The rename happens in the Wochenplan's workplace dialog, not in the
        // admin area — the route is `/api/admin/...`, but the anchor must name
        // the page the user actually stands on.
        ui: 'Schedule',
        summary: 'Rename a workplace or position across the shifts and rotations of the active tenant.',
        aliases: ['Arbeitsplatz umbenennen', 'Position umbenennen', 'Dienstbezeichnung ändern'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_system',
        params: ['oldName', 'newName'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/rename-position'],
    },
    {
        id: 'admin.resolve_log_names',
        ui: 'Admin',
        summary: 'Resolve the opaque ids of the audit log to employee names, super-admins only.',
        aliases: ['Namen in Logs auflösen', 'Log-IDs zuordnen', 'Beteiligte ermitteln'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'global',
        requiredPermission: 'can_manage_system',
        params: ['ids'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/admin/logs/resolve-names'],
    },

    {
        // Admin → Einstellungen → „Täglich automatisch importieren“. Writes the
        // tenant's own `SystemSetting` row through `/api/db`, not the global
        // settings route, which is why it carries its own entry.
        id: 'admin.tisoware_import_policy',
        ui: 'Admin',
        summary: 'Switch the tenant Tisoware absence import between daily and never.',
        aliases: ['Tisoware-Import abschalten', 'Import deaktivieren', 'Tisoware-Import täglich', 'Abwesenheitsimport stoppen'],
        module: 'admin',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_manage_system',
        params: ['mode'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity SystemSetting, action update',
    },

    /* ── Appearance ─────────────────────────────────────────────────────── */

    {
        // Two entry points, one function: the header sun/moon control
        // (`ThemeToggle`) switches light/dark and is browser-local, and the
        // sidebar entry „Design wählen“ (`ThemeSelector`) picks the colour
        // theme and stores it on the profile. They are one entry because the
        // header control has no server call at all — the schema requires a
        // route, and `PATCH /api/auth/me` is the one that actually persists a
        // design choice. The guide names both paths separately.
        id: 'theme.select',
        ui: 'Schedule',
        summary: 'Switch the interface between light, dark and system, dim the day palette, or pick a colour theme from the profile.',
        aliases: [
            'Design wählen',
            'Design auswählen',
            'Farbschema wählen',
            'Farbpalette wählen',
            'Theme wechseln',
            'Dunkelmodus einschalten',
            'Hellen Modus',
            'Helligkeit anpassen',
            'Nachtmodus',
        ],
        module: 'theme',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['mode', 'brightness', 'theme'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/auth/me'],
    },

    /* ── Statistics ─────────────────────────────────────────────────────── */

    {
        id: 'statistics.absence_history',
        ui: 'Statistics',
        summary: "Open a doctor's five-year Krank/Dienstreise history chart from the Fehlzeiten report.",
        aliases: ['Fehlzeiten-Verlauf', 'Krankheitsverlauf anzeigen', '5-Jahres-Verlauf', 'Abwesenheitshistorie'],
        module: 'statistics',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },

    /* ── Plan annotations ───────────────────────────────────────────────── */

    {
        id: 'shift.marker',
        ui: 'Schedule',
        summary: 'Attach an emoji marker (sick leave, holiday, congress, …) to a shift chip.',
        aliases: ['Marker setzen', 'Emoji an den Dienst', 'Dienst markieren', 'Dienst-Marker'],
        module: 'shift',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date', 'position', 'marker'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'shift',
                args: { doctor: 'doctor', date: 'date' },
                gloss: 'A shift chip exists in the cell.',
            },
        ],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action update',
    },
    {
        // The note hangs on employee + day (`StaffPlanCellNote`), not on a
        // shift, so it is shared by all three plan views.
        id: 'schedule.planner_note',
        ui: 'Schedule',
        summary: 'Write a planner note for one employee and day; the note is shared by all three plan views.',
        aliases: ['Vermerk hinzufügen', 'Vermerk bearbeiten', 'Planungsnotiz', 'Vermerk für den Mitarbeiter'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        requiredPermission: 'can_edit_schedule',
        params: ['doctor', 'date', 'text'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity StaffPlanCellNote, action create',
    },
    {
        // Client-only: double-click on an employee rings that person's chips
        // red. Nothing is written, so the entry cites the route the chips are
        // read from — the same anchor `schedule.time_display` uses.
        id: 'schedule.highlight_employee',
        ui: 'Schedule',
        summary: 'Highlight every chip of one employee with a red ring by double-clicking their name.',
        aliases: ['Mitarbeiter hervorheben', 'Mitarbeiter im Plan hervorheben', 'Chips hervorheben', 'Mitarbeiter markieren'],
        module: 'schedule',
        status: 'draft',
        tenantScope: 'tenant',
        params: ['doctor'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/db'],
        dispatch: 'entity ShiftEntry, action list',
    },
];
