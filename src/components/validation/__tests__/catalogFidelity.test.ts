/**
 * Runtime fidelity of the capability catalog (ADR-0003, mechanism 2).
 *
 * The catalog is a derived view of the code, so it is tested against behaviour,
 * not against documentation. Each case builds the minimum state that should
 * violate a capability's precondition, runs the real `ShiftValidator`, and
 * asserts that the violation appears with the `ruleId` and `severity` the
 * catalog claims.
 *
 * If a rule's severity or behaviour changes, these tests fail until the catalog
 * follows. That is the point: it is the only check that catches semantic drift.
 *
 * The catalog is read from the generated artifact, so this file also proves the
 * generator produced something the runtime agrees with.
 */

import { describe, expect, it } from 'vitest';

import catalog from '../../../../server/catalog/generated/catalog.json';
import { createShiftValidator } from '../ShiftValidation';
import { RULES } from '../rules';

interface ValidationPrecondition {
    kind: 'validation';
    ruleId: string;
    severity: 'blocker' | 'warning';
    gloss: string;
}

interface OtherPrecondition {
    kind: 'structural';
    gloss: string;
}

type CatalogPrecondition = ValidationPrecondition | OtherPrecondition;

interface CatalogCapability {
    id: string;
    status: string;
    preconditions: CatalogPrecondition[];
    unmodelledRules?: string[];
}

const capabilities = catalog.capabilities as unknown as CatalogCapability[];

function validationPreconditions(capability: CatalogCapability): ValidationPrecondition[] {
    return capability.preconditions.filter(
        (p): p is ValidationPrecondition => p.kind === 'validation',
    );
}

const registeredRuleIds = new Set(RULES.map((rule) => rule.id));

/* ── Fixtures ─────────────────────────────────────────────────────────────── */

const WORKPLACE = {
    id: 'workplace-1',
    name: 'Bereitschaftsdienst',
    category: 'Dienste',
};

function baseOptions(overrides: Record<string, unknown> = {}) {
    return {
        doctors: [{ id: 'doctor-1', role: 'Facharzt', fte: 1 }],
        shifts: [],
        workplaces: [WORKPLACE],
        wishes: [],
        systemSettings: [],
        staffingEntries: [],
        timeslots: [],
        qualificationMap: { 'qual-1': { id: 'qual-1', name: 'Notarzt' } },
        getDoctorQualIds: () => [] as string[],
        wpQualsByWorkplace: {},
        ...overrides,
    } as never;
}

/* ── Structural gate: the catalog can only cite rules that exist ──────────── */

describe('catalog references', () => {
    it('cites only rule ids that exist in the RULES registry', () => {
        const cited = new Set<string>();
        for (const capability of capabilities) {
            for (const p of validationPreconditions(capability)) cited.add(p.ruleId);
            for (const rule of capability.unmodelledRules ?? []) cited.add(rule);
        }
        const unknown = [...cited].filter((id) => !registeredRuleIds.has(id));
        expect(unknown).toEqual([]);
    });

    it('leaves no registered rule unaccounted for', () => {
        const cited = new Set<string>();
        for (const capability of capabilities) {
            for (const p of validationPreconditions(capability)) cited.add(p.ruleId);
            for (const rule of capability.unmodelledRules ?? []) cited.add(rule);
        }
        const uncovered = [...registeredRuleIds].filter((id) => !cited.has(id));
        expect(uncovered).toEqual([]);
    });

    it('marks every capability draft or verified, never silently unset', () => {
        for (const capability of capabilities) {
            expect(['draft', 'verified', 'gap']).toContain(capability.status);
        }
    });
});

/* ── Behaviour: the runtime must produce what the catalog claims ──────────── */

describe('shift.assign fidelity', () => {
    const assign = capabilities.find((c) => c.id === 'shift.assign');
    const preconditions = assign ? validationPreconditions(assign) : [];

    it('declares the three preconditions that are expressible as facts', () => {
        expect(preconditions.map((p) => p.ruleId).sort()).toEqual([
            'absence_conflict',
            'qualification_requirements',
            'timeslot_overlap',
        ]);
    });

    it('blocks an assignment on a day the doctor is marked absent', () => {
        const claimed = preconditions.find((p) => p.ruleId === 'absence_conflict');
        expect(claimed).toBeDefined();

        const validator = createShiftValidator(
            baseOptions({
                shifts: [
                    { id: 'shift-absent', doctor_id: 'doctor-1', date: '2026-05-19', position: 'Frei' },
                ],
            }),
        );

        const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');
        const violation = result.violations.find((v) => v.ruleId === 'absence_conflict');

        expect(violation, 'absence_conflict did not fire').toBeDefined();
        expect(violation?.severity).toBe(claimed?.severity);
        expect(result.canProceed).toBe(false);
    });

    it('blocks an assignment when the mandatory qualification is missing', () => {
        const claimed = preconditions.find((p) => p.ruleId === 'qualification_requirements');
        expect(claimed).toBeDefined();

        const validator = createShiftValidator(
            baseOptions({
                wpQualsByWorkplace: {
                    'workplace-1': [
                        { workplace_id: 'workplace-1', qualification_id: 'qual-1', is_mandatory: true, is_excluded: false },
                    ],
                },
            }),
        );

        const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');
        const violation = result.violations.find((v) => v.ruleId === 'qualification_requirements');

        expect(violation, 'qualification_requirements did not fire').toBeDefined();
        expect(violation?.severity).toBe(claimed?.severity);
    });

    it('does not block when the doctor holds the mandatory qualification', () => {
        const validator = createShiftValidator(
            baseOptions({
                getDoctorQualIds: () => ['qual-1'],
                wpQualsByWorkplace: {
                    'workplace-1': [
                        { workplace_id: 'workplace-1', qualification_id: 'qual-1', is_mandatory: true, is_excluded: false },
                    ],
                },
            }),
        );

        const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');
        const violation = result.violations.find((v) => v.ruleId === 'qualification_requirements');

        expect(violation).toBeUndefined();
    });

    it('blocks a second overlapping timeslot on the same day', () => {
        const claimed = preconditions.find((p) => p.ruleId === 'timeslot_overlap');
        expect(claimed).toBeDefined();
        expect(claimed?.severity).toBe('blocker');

        const timeslotWorkplace = {
            id: 'workplace-1',
            name: 'Bereitschaftsdienst',
            category: 'Dienste',
            timeslots_enabled: true,
        };
        const morning = { id: 'slot-morning', label: 'Früh', start_time: '08:00', end_time: '12:00' };
        const overlapping = { id: 'slot-late', label: 'Spät', start_time: '11:00', end_time: '15:00' };

        const validator = createShiftValidator(
            baseOptions({
                workplaces: [timeslotWorkplace],
                timeslots: [morning, overlapping],
                shifts: [
                    {
                        id: 'shift-morning',
                        doctor_id: 'doctor-1',
                        date: '2026-05-19',
                        position: 'Bereitschaftsdienst',
                        timeslot_id: 'slot-morning',
                    },
                ],
            }),
        );

        const result = validator.validate(
            'doctor-1',
            '2026-05-19',
            'Bereitschaftsdienst',
            { timeslotId: 'slot-late' },
        );
        const violation = result.violations.find((v) => v.ruleId === 'timeslot_overlap');

        expect(violation, 'timeslot_overlap did not fire').toBeDefined();
        expect(violation?.severity).toBe(claimed?.severity);
        expect(result.canProceed).toBe(false);
    });

    /**
     * The training-mode escape hatch ADR-0003 records as unmodelled: an
     * unqualified doctor may occupy a multi-occupancy workplace when a
     * qualified colleague is already there. The catalog cannot express this,
     * so this test documents the behaviour the catalog does not describe.
     *
     * Note the extra condition the catalog also cannot express: the workplace
     * must allow multiple occupancy. `Dienste` does not (see
     * DEFAULT_CATEGORY_ALLOWS_MULTIPLE); `Rotationen` does.
     */
    it('allows an unqualified second occupant under training mode (catalog gap)', () => {
        const multiWorkplace = {
            id: 'workplace-1',
            name: 'Bereitschaftsdienst',
            category: 'Rotationen',
            allows_multiple: true,
        };

        const validator = createShiftValidator(
            baseOptions({
                workplaces: [multiWorkplace],
                shifts: [
                    {
                        id: 'shift-supervisor',
                        doctor_id: 'doctor-2',
                        date: '2026-05-19',
                        position: 'Bereitschaftsdienst',
                    },
                ],
                doctors: [
                    { id: 'doctor-1', role: 'Assistenzarzt', fte: 1 },
                    { id: 'doctor-2', role: 'Facharzt', fte: 1 },
                ],
                getDoctorQualIds: (id: string) => (id === 'doctor-2' ? ['qual-1'] : []),
                wpQualsByWorkplace: {
                    'workplace-1': [
                        { workplace_id: 'workplace-1', qualification_id: 'qual-1', is_mandatory: true, is_excluded: false },
                    ],
                },
                systemSettings: [{ key: 'qualification_training_mode', value: 'true' }],
            }),
        );

        const result = validator.validate('doctor-1', '2026-05-19', 'Bereitschaftsdienst');
        const violation = result.violations.find((v) => v.ruleId === 'qualification_requirements');

        // Behaviour confirmed: the blocker is suspended. The catalog states the
        // opposite for shift.assign, which is why the entry is `status: draft`.
        expect(violation).toBeUndefined();
    });
});
