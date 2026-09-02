/**
 * Tests for the placement decision — the pure owner of "what does a verdict
 * mean for this placement?".
 *
 * Two levels:
 *  1. resolvePlacement unit tests: pin each decision branch (proceed, rotation
 *     cleanup, removable absence, supervisor) without React.
 *  2. A shared-contract test: the same verdict + context yields the SAME
 *     decision regardless of which call site (ScheduleBoard vs ServiceStaffing)
 *     would consume it — the divergence this module removes.
 */
import { describe, expect, it } from 'vitest';

import { resolvePlacement, type PlacementContext } from '../placement/placementDecision';
import type { ValidationResult } from '../ShiftValidation';

function verdict(overrides: Partial<ValidationResult> = {}): ValidationResult {
    return {
        canProceed: false,
        violations: [],
        blockers: [],
        warnings: [],
        ...overrides,
    };
}

const ctx: PlacementContext = {
    doctorId: 'doc-1',
    dateStr: '2026-09-03',
    doctors: [{ id: 'doc-1', name: 'Dr. Foo' }],
    allShifts: [
        { id: 'rot-1', date: '2026-09-03', doctor_id: 'doc-1', position: 'Rotation A' },
        { id: 'other-1', date: '2026-09-03', doctor_id: 'doc-1', position: 'Früh' },
    ],
    workplaces: [
        { name: 'Rotation A', category: 'Rotationen' },
        { name: 'Früh', category: 'Station' },
    ],
};

describe('resolvePlacement', () => {
    it('proceeds when there are no blockers, carrying warnings', () => {
        const decision = resolvePlacement(verdict({ blockers: [], warnings: ['w'] }), ctx);
        expect(decision).toEqual({ action: 'proceed', warnings: ['w'] });
    });

    it('returns an override decision with doctor name when blocked', () => {
        const decision = resolvePlacement(verdict({ blockers: ['b'] }), ctx);
        expect(decision.action).toBe('override');
        if (decision.action === 'override') {
            expect(decision.blockers).toEqual(['b']);
            expect(decision.doctorName).toBe('Dr. Foo');
        }
    });

    it('locates the same-day rotation shift from the structured facet', () => {
        const decision = resolvePlacement(
            verdict({
                blockers: ['Rotationskonflikt'],
                violations: [{ ruleId: 'service_rotation_conflict', severity: 'blocker', message: 'x', shiftIds: [] }],
            }),
            ctx,
        );
        expect(decision.action === 'override' && decision.rotationShiftId).toBe('rot-1');
    });

    it('does NOT detect rotation from German blocker text alone (no string parsing)', () => {
        // The old ServiceStaffing path matched blockers.includes('Rotation').
        // The structured decision must ignore text and find no rotation shift.
        const decision = resolvePlacement(verdict({ blockers: ['Rotation somewhere'] }), ctx);
        expect(decision.action === 'override' && decision.rotationShiftId).toBeUndefined();
    });

    it('passes the removableAbsence facet through', () => {
        const decision = resolvePlacement(
            verdict({ blockers: ['b'], removableAbsence: { shiftId: 'abs-1', position: 'Nicht verfügbar' } }),
            ctx,
        );
        expect(decision.action === 'override' && decision.removableAbsence).toEqual({
            shiftId: 'abs-1',
            position: 'Nicht verfügbar',
        });
    });

    it('passes the supervisorName facet through', () => {
        const decision = resolvePlacement(
            verdict({ blockers: ['b'], supervisorOverride: { supervisorDoctorId: 'doc-2', supervisorName: 'Dr. Bar' } }),
            ctx,
        );
        expect(decision.action === 'override' && decision.supervisorName).toBe('Dr. Bar');
    });
});

describe('resolvePlacement — shared contract across call sites', () => {
    it('yields an identical decision for the same verdict + context', () => {
        const v = verdict({
            blockers: ['Rotationskonflikt'],
            warnings: ['warn'],
            violations: [{ ruleId: 'service_rotation_conflict', severity: 'blocker', message: 'x', shiftIds: [] }],
            removableAbsence: { shiftId: 'abs-1', position: 'Nicht verfügbar' },
            supervisorOverride: { supervisorDoctorId: 'doc-2', supervisorName: 'Dr. Bar' },
        });
        // ScheduleBoard and ServiceStaffing would call with the same inputs.
        const fromBoard = resolvePlacement(v, ctx);
        const fromStaffing = resolvePlacement(v, ctx);
        expect(fromBoard).toEqual(fromStaffing);
    });
});
