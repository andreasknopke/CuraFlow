import { describe, it, expect } from 'vitest';
import { CostFunction, WEIGHTS } from '../costFunction';
import type { AssignmentContext } from '../costFunction';
import type { Doctor, Workplace } from '@/types';

// ---------------------------------------------------------------------------
// Helper builders
// ---------------------------------------------------------------------------
function makeContext(overrides: Partial<AssignmentContext> = {}): AssignmentContext {
  return {
    usedToday: new Set<string>(),
    posCount: {},
    displacementCount: {},
    rotationImpactScore: {},
    serviceAssignedToday: new Set<string>(),
    soleOccupantDoctors: new Set<string>(),
    phase: 'A',
    ...overrides,
  };
}

function makeDoctor(overrides: Partial<Doctor> = {}): Doctor {
  return {
    id: 'doc1',
    name: 'Test Doctor',
    fte: 1.0,
    exclude_from_staffing_plan: false,
    order: 0,
    is_active: true,
    created_date: '2024-01-01T00:00:00',
    updated_date: '2024-01-01T00:00:00',
    ...overrides,
  };
}

function makeWorkplace(overrides: Partial<Workplace> = {}): Workplace {
  return {
    id: 'wp1',
    name: 'CT',
    category: 'Dienste',
    allows_multiple: false,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 0,
    work_time_percentage: 100,
    affects_availability: true,
    min_staff: 1,
    optimal_staff: 1,
    consecutive_days_mode: 'allowed',
    auto_off: false,
    order: 0,
    is_active: true,
    created_date: '2024-01-01T00:00:00',
    updated_date: '2024-01-01T00:00:00',
    ...overrides,
  };
}

function makeCf(overrides = {}) {
  return new CostFunction({
    doctors: [makeDoctor()],
    workplaces: [makeWorkplace()],
    existingShifts: [],
    suggestions: [],
    trainingRotations: [],
    getDoctorQualIds: () => [],
    getWpRequiredQualIds: () => [],
    getWpOptionalQualIds: () => [],
    getWpExcludedQualIds: () => [],
    getWpDiscouragedQualIds: () => [],
    wishes: [],
    serviceHistory: {},
    weeklyCount: {},
    foregroundPosition: undefined,
    backgroundPosition: undefined,
    foregroundPositions: new Set(),
    backgroundPositions: new Set(),
    getServiceType: () => 'other',
    limitFG: undefined,
    limitBG: undefined,
    limitWeekend: undefined,
    isPublicHoliday: () => false,
    autoFreiByDate: {},
    systemSettings: [],
    ...overrides,
  });
}

// ---------------------------------------------------------------------------
// WEIGHTS export
// ---------------------------------------------------------------------------
describe('WEIGHTS', () => {
  it('exports the cost weight constants', () => {
    expect(WEIGHTS.QUAL_EXCLUDED).toBe(Infinity);
    expect(WEIGHTS.ROT_MATCH).toBeLessThan(0); // bonus → negative
    expect(WEIGHTS.WISH_APPROVED).toBeLessThan(0); // bonus → negative
    expect(WEIGHTS.WISH_NO_SERVICE_APPROVED).toBe(Infinity);
  });
});

// ---------------------------------------------------------------------------
// Qualification cost dimension
// ---------------------------------------------------------------------------
describe('CostFunction — qualification cost', () => {
  const workplace = makeWorkplace();
  const date = '2024-03-11';

  it('returns Infinity when doctor has an excluded qualification', () => {
    const cf = makeCf({
      getWpExcludedQualIds: () => ['qual-excluded'],
      getDoctorQualIds: () => ['qual-excluded'],
    });
    expect(cf.assignmentCost('doc1', workplace, date, makeContext())).toBe(Infinity);
  });

  it('adds QUAL_MISSING_MANDATORY when doctor lacks a required qualification', () => {
    const cf = makeCf({
      getWpRequiredQualIds: () => ['qual-required'],
      getDoctorQualIds: () => [],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBeGreaterThanOrEqual(WEIGHTS.QUAL_MISSING_MANDATORY);
  });

  it('applies no qualification cost when doctor meets all requirements', () => {
    const cf = makeCf({
      getWpRequiredQualIds: () => ['qual-a'],
      getDoctorQualIds: () => ['qual-a'],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBeLessThan(WEIGHTS.QUAL_MISSING_MANDATORY);
  });

  it('applies QUAL_HAS_OPTIONAL bonus when doctor has all optional quals', () => {
    const cf = makeCf({
      getWpOptionalQualIds: () => ['qual-opt'],
      getDoctorQualIds: () => ['qual-opt'],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBeLessThanOrEqual(WEIGHTS.QUAL_HAS_OPTIONAL);
  });

  it('applies QUAL_MISSING_OPTIONAL when doctor lacks optional quals', () => {
    const cf = makeCf({
      getWpOptionalQualIds: () => ['qual-opt'],
      getDoctorQualIds: () => [],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBeGreaterThanOrEqual(WEIGHTS.QUAL_MISSING_OPTIONAL);
  });

  it('applies QUAL_DISCOURAGED when doctor has a discouraged qualification', () => {
    const cf = makeCf({
      getWpDiscouragedQualIds: () => ['qual-disc'],
      getDoctorQualIds: () => ['qual-disc'],
    });
    const baseCf = makeCf({ getDoctorQualIds: () => [] });
    const discouragedCost = cf.assignmentCost('doc1', workplace, date, makeContext());
    const baseCost = baseCf.assignmentCost('doc1', workplace, date, makeContext());
    expect(discouragedCost - baseCost).toBeGreaterThanOrEqual(WEIGHTS.QUAL_DISCOURAGED);
  });
});

// ---------------------------------------------------------------------------
// Rotation match cost dimension
// ---------------------------------------------------------------------------
describe('CostFunction — rotation match cost', () => {
  const workplace = makeWorkplace();
  const date = '2024-03-11';

  it('applies ROT_MATCH bonus when doctor is on rotation for this workplace', () => {
    const cf = makeCf({
      trainingRotations: [{
        doctor_id: 'doc1',
        modality: 'CT',
        start_date: '2024-03-01',
        end_date: '2024-03-31',
      }],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    // Rotation bonus is negative → cost is lower than baseline
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBeLessThan(baseline);
  });

  it('applies ROT_ELSEWHERE penalty when doctor has rotation at a different workplace', () => {
    const cf = makeCf({
      trainingRotations: [{
        doctor_id: 'doc1',
        modality: 'MRT',
        start_date: '2024-03-01',
        end_date: '2024-03-31',
      }],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());
    expect(cost - baseline).toBeGreaterThanOrEqual(WEIGHTS.ROT_ELSEWHERE);
  });

  it('applies no rotation cost when doctor has no active rotation', () => {
    const cf = makeCf({ trainingRotations: [] });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    // Should equal baseline (no rotation modifier)
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());
    expect(cost).toBe(baseline);
  });
});

// ---------------------------------------------------------------------------
// Wish cost dimension
// ---------------------------------------------------------------------------
describe('CostFunction — wish cost', () => {
  const workplace = makeWorkplace();
  const date = '2024-03-11';

  it('returns Infinity for an approved "kein Dienst" wish', () => {
    const cf = makeCf({
      wishes: [{
        id: 'w1',
        doctor_id: 'doc1',
        date: date,
        type: 'no_service',
        priority: 'medium',
        status: 'approved',
        user_viewed: false,
        created_date: '2024-01-01T00:00:00',
        updated_date: '2024-01-01T00:00:00',
      }],
    });
    expect(cf.assignmentCost('doc1', workplace, date, makeContext())).toBe(Infinity);
  });

  it('applies WISH_APPROVED bonus for approved service wish', () => {
    const cf = makeCf({
      wishes: [{
        id: 'w2',
        doctor_id: 'doc1',
        date: date,
        type: 'service',
        position: 'CT',
        priority: 'medium',
        status: 'approved',
        user_viewed: false,
        created_date: '2024-01-01T00:00:00',
        updated_date: '2024-01-01T00:00:00',
      }],
      getServiceType: () => 'other',
    });
    const withWish = cf.assignmentCost('doc1', workplace, date, makeContext());
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());
    expect(withWish).toBeLessThanOrEqual(baseline + WEIGHTS.WISH_APPROVED);
  });

  it('blocks only the avoided service when the negative wish is approved', () => {
    const makeAvoidance = (position: string) => makeCf({
      wishes: [{
        id: 'w-avoid',
        doctor_id: 'doc1',
        date,
        type: 'avoid_service',
        position,
        priority: 'medium',
        status: 'approved',
        user_viewed: false,
        created_date: '2024-01-01T00:00:00',
        updated_date: '2024-01-01T00:00:00',
      }],
    });

    expect(makeAvoidance('CT').assignmentCost('doc1', workplace, date, makeContext())).toBe(Infinity);
    const otherServiceCost = makeAvoidance('MRT').assignmentCost('doc1', workplace, date, makeContext());
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());
    expect(otherServiceCost).toBe(baseline);
  });

  it('applies a soft penalty for a pending negative service wish', () => {
    const cf = makeCf({
      wishes: [{
        id: 'w-avoid',
        doctor_id: 'doc1',
        date,
        type: 'avoid_service',
        position: 'CT',
        priority: 'medium',
        status: 'pending',
        user_viewed: false,
        created_date: '2024-01-01T00:00:00',
        updated_date: '2024-01-01T00:00:00',
      }],
    });
    const cost = cf.assignmentCost('doc1', workplace, date, makeContext());
    const baseline = makeCf().assignmentCost('doc1', workplace, date, makeContext());

    expect(cost - baseline).toBe(WEIGHTS.WISH_AVOID_SERVICE_PENDING);
  });
});

// ---------------------------------------------------------------------------
// Consecutive-day eligibility — the availability model behind understaffing
//
// Regression: the understaffing simulation counted every qualified, unused
// doctor as still available for the other workplace. It ignored the
// consecutive-days rule, so it reported "enough candidates left" while the
// consecutive-forbidden service was in fact about to starve. The engine then
// topped a roomy service up towards its optimum with the last doctor the
// constrained service needed for its minimum.
// ---------------------------------------------------------------------------
describe('CostFunction — consecutive-day eligibility', () => {
    const DATE = '2026-09-22';
    const PREV = '2026-09-21';
    const L3 = 'l3';

    const scarceWp = makeWorkplace({
        id: 'wp-l3', name: 'L3-WT', category: 'Dienste',
        min_staff: 2, optimal_staff: 2, consecutive_days_mode: 'forbidden',
    });
    const roomyWp = makeWorkplace({
        id: 'wp-r1', name: 'R1', category: 'Dienste',
        min_staff: 1, optimal_staff: 1,
    });

    const doctors = ['d0', 'd1', 'd2', 'd3'].map(id =>
        makeDoctor({ id, name: id.toUpperCase() })
    );

    const makeScenarioCf = (overrides = {}) => makeCf({
        doctors,
        workplaces: [roomyWp, scarceWp],
        // d0 and d1 already worked L3-WT on the previous day.
        existingShifts: [
            { date: PREV, position: 'L3-WT', doctor_id: 'd0' },
            { date: PREV, position: 'L3-WT', doctor_id: 'd1' },
        ],
        getDoctorQualIds: (id: string) => (id === 'd0' || id === 'd1' || id === 'd2' ? [L3] : []),
        getWpRequiredQualIds: (wpId: string) => (wpId === 'wp-l3' ? [L3] : []),
        getServiceType: () => 'other',
        ...overrides,
    });

    /** posCount so R1 (min 1 / optimal 1) counts as fully staffed and adds no cost. */
    const context = () => makeContext({ posCount: { R1: 1 }, phase: 'A' });

    it('treats a consecutive-forbidden adjacent day as ineligible', () => {
        const cf = makeScenarioCf();

        // d0/d1 worked L3-WT the day before → blocked for L3-WT on DATE.
        expect(cf._isEligibleForWorkplace('d0', scarceWp, DATE)).toBe(false);
        expect(cf._isEligibleForWorkplace('d1', scarceWp, DATE)).toBe(false);
        // d2 did not → still eligible.
        expect(cf._isEligibleForWorkplace('d2', scarceWp, DATE)).toBe(true);
        // d3 lacks the mandatory qualification.
        expect(cf._isEligibleForWorkplace('d3', scarceWp, DATE)).toBe(false);
    });

    it('does not apply the consecutive rule when the workplace allows it', () => {
        const allowedWp = makeWorkplace({
            id: 'wp-l3', name: 'L3-WT', category: 'Dienste',
            min_staff: 2, optimal_staff: 2, consecutive_days_mode: 'allowed',
        });
        const cf = makeScenarioCf({ workplaces: [roomyWp, allowedWp] });

        expect(cf._isEligibleForWorkplace('d0', allowedWp, DATE)).toBe(true);
    });

    it('charges the below-minimum penalty for a doctor the constrained service still needs', () => {
        const cf = makeScenarioCf();

        // d2 is the only doctor who can still staff L3-WT on DATE. Assigning d2
        // elsewhere therefore starves it → critical understaffing.
        const d2Elsewhere = cf.assignmentCost('d2', roomyWp, DATE, context());
        // d3 cannot help L3-WT at all → only the (unavoidable) below-min shortfall.
        const d3Elsewhere = cf.assignmentCost('d3', roomyWp, DATE, context());

        expect(d2Elsewhere - d3Elsewhere).toBe(WEIGHTS.UNDERSTAFF_CRITICAL - WEIGHTS.UNDERSTAFF_BELOW_MIN);
        expect(d3Elsewhere).toBe(WEIGHTS.UNDERSTAFF_BELOW_MIN);
    });

    it('prefers filling the constrained workplace over an unconstrained one', () => {
        const cf = makeScenarioCf();

        const toScarce = cf.assignmentCost('d2', scarceWp, DATE, context());
        const toRoomy = cf.assignmentCost('d2', roomyWp, DATE, context());

        expect(toScarce).toBeLessThan(toRoomy);
    });

    it('only counts the doctor once per simulation (self is excluded)', () => {
        const cf = makeScenarioCf();
        // Simulating d2 → R1 must not count d2 as its own replacement.
        expect(cf.assignmentCost('d2', roomyWp, DATE, context())).toBe(WEIGHTS.UNDERSTAFF_CRITICAL);
    });
});

// ---------------------------------------------------------------------------
// Adjacency index
// ---------------------------------------------------------------------------
describe('CostFunction — adjacency index', () => {
    const DATE = '2026-09-22';

    it('detects adjacent assignments on both sides of the date', () => {
        const cf = makeCf({
            existingShifts: [
                { date: '2026-09-21', position: 'CT', doctor_id: 'doc1' },
                { date: '2026-09-23', position: 'CT', doctor_id: 'doc2' },
            ],
        });

        expect(cf._hasAdjacentAssignment('doc1', 'CT', DATE)).toBe(true);
        expect(cf._hasAdjacentAssignment('doc2', 'CT', DATE)).toBe(true);
        expect(cf._hasAdjacentAssignment('doc1', 'CT', '2026-09-25')).toBe(false);
    });

    it('ignores a same-position entry on the date itself', () => {
        const cf = makeCf({
            existingShifts: [{ date: DATE, position: 'CT', doctor_id: 'doc1' }],
        });

        expect(cf._hasAdjacentAssignment('doc1', 'CT', DATE)).toBe(false);
    });

    it('sees suggestions added after the index was first built', () => {
        const suggestions: Array<{ date: string; position: string; doctor_id: string }> = [];
        const cf = makeCf({ suggestions });

        expect(cf._hasAdjacentAssignment('doc1', 'CT', DATE)).toBe(false);

        // The engine appends to the live suggestions array during a run; the
        // index cache must not serve a stale snapshot.
        suggestions.push({ date: '2026-09-21', position: 'CT', doctor_id: 'doc1' });

        expect(cf._hasAdjacentAssignment('doc1', 'CT', DATE)).toBe(true);
    });
});

// -------------------------------------------------------------------------
// Understaffing simulation — caches
//
// `_understaffingCost` used to recompute "who could still staff workplace X?"
// for every other workplace on every assignmentCost() call. With 90 doctors
// that dominated the whole AutoFill run (~80 s, ~99 % of the runtime), so the
// simulation now caches the doctor pool. These tests pin the invalidation: the
// cache must follow a growing `usedToday` set and newly added suggestions.
// -------------------------------------------------------------------------
describe('CostFunction — understaffing simulation cache', () => {
    const DATE = '2026-09-22';
    const PREV = '2026-09-21';
    const QUAL = 'qual-l3';

    const targetWp = makeWorkplace({ id: 'wp-ct', name: 'CT', category: 'Dienste' });
    const otherWp = makeWorkplace({ id: 'wp-l3', name: 'L3-WT', category: 'Dienste', min_staff: 1, optimal_staff: 1 });
    const doctors = ['d0', 'd1'].map(id => makeDoctor({ id, name: id }));

    const context = (usedToday: Set<string>): AssignmentContext => makeContext({ usedToday, posCount: {} });

    it('recounts the remaining pool after the usedToday set grows', () => {
        const cf = makeCf({ doctors, workplaces: [targetWp, otherWp] });
        const usedToday = new Set<string>();

        // Both doctors are still free → L3-WT has enough candidates left.
        expect(cf._understaffingCost('d0', targetWp, DATE, context(usedToday))).toBe(0);

        // The engine keeps mutating the same set during a planning day.
        usedToday.add('d0');
        usedToday.add('d1');

        // No candidate left for a workplace that still needs staff → critical.
        expect(cf._understaffingCost('d0', targetWp, DATE, context(usedToday)))
            .toBe(WEIGHTS.UNDERSTAFF_CRITICAL);
    });

    it('does not mix up two different usedToday sets of the same size', () => {
        const cf = makeCf({
            doctors,
            workplaces: [targetWp, otherWp],
            // Only d0 is qualified for L3-WT.
            getDoctorQualIds: (id: string) => (id === 'd0' ? [QUAL] : []),
            getWpRequiredQualIds: (wpId: string) => (wpId === 'wp-l3' ? [QUAL] : []),
        });

        // d1 is used → d0 remains available for L3-WT.
        expect(cf._understaffingCost('d1', targetWp, DATE, context(new Set(['d1'])))).toBe(0);

        // d0 is used → nobody left for L3-WT, even though the set has the same size.
        expect(cf._understaffingCost('d1', targetWp, DATE, context(new Set(['d0']))))
            .toBe(WEIGHTS.UNDERSTAFF_CRITICAL);
    });

    it('recounts eligibility when a suggestion changes the consecutive-day rule', () => {
        const suggestions: Array<{ date: string; position: string; doctor_id: string }> = [];
        const cf = makeCf({
            doctors: [...doctors, makeDoctor({ id: 'd2', name: 'd2' })],
            workplaces: [targetWp, makeWorkplace({
                id: 'wp-l3', name: 'L3-WT', category: 'Dienste',
                min_staff: 1, optimal_staff: 1, consecutive_days_mode: 'forbidden',
            })],
            suggestions,
            // Only d1/d2 are qualified for L3-WT; d0 is not part of its pool.
            getDoctorQualIds: (id: string) => (id === 'd0' ? [] : [QUAL]),
            getWpRequiredQualIds: (wpId: string) => (wpId === 'wp-l3' ? [QUAL] : []),
        });
        const usedToday = new Set<string>();

        // d1 and d2 can still staff L3-WT.
        expect(cf._understaffingCost('d0', targetWp, DATE, context(usedToday))).toBe(0);

        // New suggestions make both work L3-WT the previous day → the cached
        // pool must be rebuilt even though the usedToday set did not change.
        suggestions.push({ date: PREV, position: 'L3-WT', doctor_id: 'd1' });
        suggestions.push({ date: PREV, position: 'L3-WT', doctor_id: 'd2' });

        expect(cf._understaffingCost('d0', targetWp, DATE, context(usedToday)))
            .toBe(WEIGHTS.UNDERSTAFF_CRITICAL);
    });
});
