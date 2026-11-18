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

export type FactName = 'qualified' | 'absent' | 'shift' | 'wish' | 'wishApproved'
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
        verifiedAt: '71465b0',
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
        aliases: ['Mitarbeiter anlegen', 'Mitarbeiter hinzufügen', 'Neuen Mitarbeiter erfassen'],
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
        id: 'staff.update',
        ui: 'Staff',
        summary: "Change an employee's stored details.",
        aliases: ['Mitarbeiter bearbeiten', 'Mitarbeiterdaten ändern', 'Stammdaten pflegen'],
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
        aliases: ['Dienstplan versenden', 'Mitarbeiter benachrichtigen', 'Plan per E-Mail schicken', 'E-Mails senden'],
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
        aliases: ['Arbeitsplatz anlegen', 'Dienst anlegen', 'Position erstellen'],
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
        aliases: ['Zeitkonten-Information', 'Arbeitszeit anzeigen', 'Uhrzeit im Plan anzeigen', 'Zeitfenster anzeigen'],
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

    /* ── Rotation ─────────────────────────────────────────────────────────── */

    {
        id: 'rotation.define',
        ui: 'Training',
        summary: 'Define a rotation group with its workplaces and members.',
        aliases: ['Rotation anlegen', 'Turnus definieren', 'Rotationsgruppe erstellen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['rotation'],
        preconditions: [
            {
                kind: 'structural',
                op: 'forbids',
                fact: 'rotation',
                args: { rotation: 'rotation' },
                gloss: 'No rotation group with that name exists yet.',
            },
        ],
        effects: [
            { op: 'add', fact: 'rotation', args: { rotation: 'rotation' } },
        ],
        endpoints: ['POST /api/rotations'],
    },

    /* ── Vacation ─────────────────────────────────────────────────────────── */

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
        endpoints: ['GET /api/admin/users'],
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
        summary: 'Create a cross-department pool (Verbund) of tenants.',
        aliases: ['Verbund anlegen', 'Verbund erstellen', 'Gruppe anlegen', 'Pool erstellen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/groups'],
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
        aliases: ['Mitarbeiterplan exportieren', 'Personalplan herunterladen', 'Mitarbeiterplan als Datei'],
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
        aliases: ['Abwesenheitskonflikte anzeigen', 'Konflikte prüfen', 'Krank trotz Dienst'],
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
        aliases: ['Push deaktivieren', 'Benachrichtigungen deaktivieren', 'Gerät abmelden'],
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
        aliases: ['Verbund bearbeiten', 'Verbund umbenennen', 'Gruppe bearbeiten'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['PATCH /api/groups/:groupId'],
    },
    {
        id: 'group.delete',
        ui: 'Admin',
        summary: 'Delete a cross-department pool (Verbund).',
        aliases: ['Verbund löschen', 'Verbund entfernen', 'Gruppe löschen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['group'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/groups/:groupId'],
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

    /* ── Rotation (continued) ────────────────────────────────────────────── */

    {
        id: 'rotation.add_member',
        ui: 'Training',
        summary: 'Add a tenant to a rotation group.',
        aliases: ['Rotationsteilnehmer hinzufügen', 'Mandanten zur Rotation hinzufügen', 'Turnus erweitern'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['rotation', 'tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['POST /api/rotations/:groupId/members'],
    },
    {
        id: 'rotation.remove_member',
        ui: 'Training',
        summary: 'Remove a tenant from a rotation group.',
        aliases: ['Rotationsteilnehmer entfernen', 'Mandanten aus Rotation entfernen', 'Turnus verkleinern'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['rotation', 'tenant'],
        preconditions: [],
        effects: [],
        endpoints: ['DELETE /api/rotations/:groupId/members/:tenantId'],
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
        aliases: ['Zentrale Mitarbeiter durchsuchen', 'Mitarbeiter verknüpfen', 'Zentrale Stammdaten anzeigen'],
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
        aliases: ['Datenbank-Statistik', 'Datenbankgröße anzeigen', 'Datenbank-Auslastung'],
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
        aliases: ['Tisoware-Abgleich anstoßen', 'Abwesenheiten aktualisieren', 'Import erneut ausführen'],
        module: 'vacation',
        status: 'draft',
        tenantScope: 'tenant',
        params: [],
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

    /* ── Verbünde (continued) ────────────────────────────────────────────── */

    {
        id: 'group.list',
        ui: 'Admin',
        summary: 'List the cross-department pools (Verbünde) you can access.',
        aliases: ['Verbünde anzeigen', 'Gruppen auflisten', 'Pools anzeigen'],
        module: 'groups',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/groups'],
    },
    {
        id: 'group.central_absences',
        ui: 'ServiceStaffing',
        summary: 'List central absences across all tenants of your pools.',
        aliases: ['Zentrale Abwesenheiten anzeigen', 'Verbund-Abwesenheiten', 'Pool-Abwesenheiten'],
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

    /* ── Rotation (continued) ────────────────────────────────────────────── */

    {
        id: 'rotation.list',
        ui: 'Training',
        summary: 'List the rotation groups you can access.',
        aliases: ['Rotationen anzeigen', 'Turnusse anzeigen', 'Rotationsgruppen auflisten'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        params: [],
        preconditions: [],
        effects: [],
        endpoints: ['GET /api/rotations'],
    },
    {
        id: 'rotation.delete',
        ui: 'Training',
        summary: 'Delete a rotation group.',
        aliases: ['Rotation löschen', 'Turnus entfernen', 'Rotationsgruppe löschen'],
        module: 'rotation',
        status: 'draft',
        tenantScope: 'cross-tenant',
        requiredPermission: 'can_manage_groups',
        params: ['rotation'],
        preconditions: [
            {
                kind: 'structural',
                op: 'requires',
                fact: 'rotation',
                args: { rotation: 'rotation' },
                gloss: 'The rotation group exists.',
            },
        ],
        effects: [
            { op: 'remove', fact: 'rotation', args: { rotation: 'rotation' } },
        ],
        endpoints: ['DELETE /api/rotations/:groupId'],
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
        aliases: ['Abwesenheitsanträge anzeigen', 'Anträge anzeigen', 'Urlaubsanträge einsehen'],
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
];
