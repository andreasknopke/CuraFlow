/**
 * Golden tests for the placement primitives — the pure qualification predicates
 * shared by the validator's QualificationRule, the auto-fill engine, the cost
 * function and the cell renderers.
 *
 * These pin the one definition the four consumers must agree on. In particular
 * `hasQualifiedColleague` (training-mode second-occupancy) was previously
 * re-implemented by hand in useCellRenderers; these tests lock its behaviour so
 * the renderer can call the primitive without drift.
 */
import { describe, expect, it } from 'vitest';

import {
    hasQualifiedColleague,
    isFullyQualified,
} from '../placement/placementPrimitives';

describe('isFullyQualified', () => {
    it('is true when the doctor holds every mandatory qualification', () => {
        expect(isFullyQualified(['a', 'b', 'c'], ['a', 'b'])).toBe(true);
    });

    it('is false when a mandatory qualification is missing', () => {
        expect(isFullyQualified(['a'], ['a', 'b'])).toBe(false);
    });

    it('is true for an empty mandatory set (no requirement)', () => {
        expect(isFullyQualified([], [])).toBe(true);
    });
});

describe('hasQualifiedColleague', () => {
    it('is true when at least one colleague holds every mandatory qualification', () => {
        const colleagues = [['a'], ['a', 'b']];
        expect(hasQualifiedColleague(colleagues, ['a', 'b'])).toBe(true);
    });

    it('is false when no colleague is fully qualified', () => {
        const colleagues = [['a'], ['b']];
        expect(hasQualifiedColleague(colleagues, ['a', 'b'])).toBe(false);
    });

    it('is false for an empty colleague list', () => {
        expect(hasQualifiedColleague([], ['a'])).toBe(false);
    });

    it('matches the hand-rolled "some doctor holds all mandatory" it replaced', () => {
        // The renderer previously computed:
        //   shifts.some(s => holdsAllQual(getDoctorQualIds(s), mandatory))
        // which is exactly hasQualifiedColleague(qualIdsPerShift, mandatory).
        const qualIdsPerShift = [['x'], ['a', 'b'], ['a']];
        const mandatory = ['a', 'b'];
        const handRolled = qualIdsPerShift.some(quals =>
            mandatory.every(q => quals.includes(q)),
        );
        expect(hasQualifiedColleague(qualIdsPerShift, mandatory)).toBe(handRolled);
    });
});
