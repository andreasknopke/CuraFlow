/**
 * Unified Cost Function for Schedule Optimization
 *
 * Inspired by the ChordMatcher pattern (GP5-Plugin): all scheduling dimensions
 * are collapsed into a single additive numeric cost. Lower cost = better assignment.
 *
 * Dimensions:
 *   1. qualificationCost   — Pflicht/Sollte/Sollte-nicht/Nicht qualification match
 *   2. rotationMatchCost   — Does the assignment match the doctor's active rotation?
 *   3. fairnessCost        — FTE-adjusted service/assignment distribution
 *   4. impactCost          — How critical is this doctor for other workplaces?
 *   5. wishCost            — Approved/pending service wishes
 *   6. understaffingCost   — Consequence cost: what happens to OTHER workplaces if we assign here?
 *   7. weeklyCost          — Weekly assignment count balance
 *   8. displacementCost    — Bonus for previously displaced rotation doctors
 *   9. discouragedCost     — "Sollte nicht" soft penalty
 *  10. soleOccupantCost    — Penalty for pulling sole occupant from an availability-relevant workplace
 *
 * Usage:
 *   const cf = new CostFunction({ doctors, workplaces, ... });
 *   const cost = cf.assignmentCost(doctorId, workplace, dateStr, context);
 *   // Sort candidates by cost (ascending) — lowest cost = best candidate
 */

// Cost weights — tuneable parameters (analogous to ChordShape cost constants)
const WEIGHTS = {
    // Qualification dimension
    QUAL_EXCLUDED:       Infinity,  // Nicht-Qualifikation → impossible (like muted inner string)
    QUAL_MISSING_MANDATORY: 50,     // Missing Pflicht-Qualifikation
    QUAL_DISCOURAGED:    45,        // Sollte-nicht → very strong soft penalty
    QUAL_MISSING_OPTIONAL: 3,      // Missing Sollte-Qualifikation
    QUAL_HAS_OPTIONAL:   -2,       // Has all Sollte-Qualifikationen → bonus
    QUAL_HAS_ANY_OPTIONAL: -1,     // Has at least one Sollte → small bonus

    // Rotation match (analogous to fretPreferenceCost)
    ROT_MATCH:           -15,      // Doctor is on rotation for this workplace → big bonus
    ROT_DISPLACED_MATCH: -20,      // Displaced doctor returning to rotation target → bigger bonus
    ROT_ELSEWHERE:       8,        // Doctor has rotation elsewhere → penalty for displacing
    ROT_NEUTRAL:         0,        // No rotation → neutral

    // Fairness (analogous to fret span cost)
    FAIRNESS_WEIGHT:     5,        // Multiplier for FTE-adjusted service count deviation
    WEEKLY_WEIGHT:       2,        // Multiplier for weekly assignment count

    // Impact (rotation pool criticality)
    IMPACT_WEIGHT:       3,        // Multiplier for rotation impact score

    // Wishes (analogous to fretPreference bonus/penalty)
    WISH_APPROVED:       -20,      // Approved service wish for this position → strong bonus
    WISH_PENDING:        -10,      // Pending service wish → moderate bonus
    WISH_NO_SERVICE_APPROVED: Infinity, // Approved "kein Dienst" → impossible
    WISH_NO_SERVICE_PENDING: 12,   // Pending "kein Dienst" → soft penalty (assign if nobody else)
    WISH_AVOID_SERVICE_APPROVED: Infinity,
    WISH_AVOID_SERVICE_PENDING: 12,

    // Understaffing consequence.
    // Leaving a workplace below its minimum (or completely empty) must dominate
    // any suboptimal-but-allowed assignment elsewhere: an unstaffed position is a
    // hard operational failure, while a merely suboptimal fill still works. These
    // weights are therefore set far above the soft penalties (consecutive, limit,
    // fairness, wishes) so the engine prefers reducing a service to its minimum
    // over starving another position that needs the same scarce people.
    UNDERSTAFF_BELOW_MIN: 200,     // Each workplace dropping below min_staff
    UNDERSTAFF_BELOW_OPT: 8,       // Each workplace dropping below optimal_staff
    UNDERSTAFF_CRITICAL:  500,     // Workplace with 0 remaining qualified candidates

    // Context
    DISPLACEMENT_BONUS:  -3,       // Per displacement count → displaced doctors get priority
    SOLE_OCCUPANT:       10,       // Pulling a sole occupant from availability-relevant workplace
    LIMIT_EXCEEDED:      25,       // Doctor would exceed 4-week service limit
    CONSECUTIVE_PENALTY: 20,       // Consecutive service days (when forbidden)
    CONSECUTIVE_BONUS:   -25,      // Consecutive service days (when preferred, e.g. full weekend)
};

export { WEIGHTS };

import type { Doctor, Workplace, TrainingRotation, WishRequest, SystemSetting } from '@/types';
import { holdsAllQual, holdsAnyQual } from '@/components/validation/placement/placementPrimitives';

/** Service history counters per doctor. */
interface ServiceHistoryEntry {
    fg: number;
    bg: number;
    weekend: number;
}

/** Per-call context passed to assignmentCost(). */
export interface AssignmentContext {
    usedToday?: Set<string>;
    posCount?: { [key: string]: number };
    displacementCount?: Record<string, number>;
    rotationImpactScore?: Record<string, number>;
    serviceAssignedToday?: Set<string>;
    soleOccupantDoctors?: Set<string>;
    phase?: string;
}

/** Minimal shift-like shape used by CostFunction for suggestions and existing shifts. */
export interface ShiftLike {
    date: string;
    position: string;
    doctor_id?: string | null;
    timeslot_id?: string | null;
    isPreview?: boolean;
}

/**
 * Shifts a `yyyy-MM-dd` date string by whole days using LOCAL date parts, so
 * the result cannot drift by a day in non-UTC timezones.
 */
function addDaysYmd(dateStr: string, days: number): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() + days);
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/**
 * Constructor parameters for CostFunction.
 */
interface CostFunctionParams {
    doctors: Doctor[];
    workplaces: Workplace[];
    existingShifts: ShiftLike[];
    suggestions: ShiftLike[];
    trainingRotations?: TrainingRotation[];
    getDoctorQualIds: (id: string) => string[];
    getWpRequiredQualIds: (id: string) => string[];
    getWpOptionalQualIds: (id: string) => string[];
    getWpExcludedQualIds: (id: string) => string[];
    getWpDiscouragedQualIds: (id: string) => string[];
    wishes?: WishRequest[];
    serviceHistory?: Record<string, ServiceHistoryEntry>;
    weeklyCount?: Record<string, number>;
    foregroundPosition?: string | null;
    backgroundPosition?: string | null;
    foregroundPositions?: Set<string>;
    backgroundPositions?: Set<string>;
    getServiceType?: (name: string) => string;
    limitFG?: number;
    limitBG?: number;
    limitWeekend?: number;
    isPublicHoliday?: (dateStr: string) => boolean;
    autoFreiByDate?: Record<string, Set<string>>;
    isPartTimeOffDay?: (doctorId: string, dateStr: string) => boolean;
    systemSettings?: SystemSetting[];
}

/**
 * CostFunction — encapsulates all cost calculations for schedule optimization.
 *
 * Constructed once per planning run with all shared context.
 * Then call assignmentCost() for each candidate-workplace pair.
 */
export class CostFunction {
    doctors: Doctor[];
    workplaces: Workplace[];
    existingShifts: ShiftLike[];
    suggestions: ShiftLike[];
    trainingRotations: TrainingRotation[];
    getDoctorQualIds: (id: string) => string[];
    getWpRequiredQualIds: (id: string) => string[];
    getWpOptionalQualIds: (id: string) => string[];
    getWpExcludedQualIds: (id: string) => string[];
    getWpDiscouragedQualIds: (id: string) => string[];
    wishes: WishRequest[];
    serviceHistory: Record<string, ServiceHistoryEntry>;
    weeklyCount: Record<string, number>;
    foregroundPosition: string | null | undefined;
    backgroundPosition: string | null | undefined;
    foregroundPositions: Set<string>;
    backgroundPositions: Set<string>;
    getServiceType: (name: string) => string;
    limitFG: number | undefined;
    limitBG: number | undefined;
    limitWeekend: number | undefined;
    isPublicHoliday: ((dateStr: string) => boolean) | undefined;
    autoFreiByDate: Record<string, Set<string>>;
    isPartTimeOffDay: (doctorId: string, dateStr: string) => boolean;
    systemSettings: SystemSetting[];

    _wpByName: Record<string, Workplace>;
    _wpById: Record<string, Workplace>;
    _doctorById: Record<string, Doctor>;

    constructor({
        doctors,
        workplaces,
        existingShifts,
        suggestions,
        trainingRotations,
        getDoctorQualIds,
        getWpRequiredQualIds,
        getWpOptionalQualIds,
        getWpExcludedQualIds,
        getWpDiscouragedQualIds,
        wishes,
        serviceHistory,
        weeklyCount,
        foregroundPosition,
        backgroundPosition,
        foregroundPositions,
        backgroundPositions,
        getServiceType,
        limitFG,
        limitBG,
        limitWeekend,
        isPublicHoliday,
        autoFreiByDate,
        isPartTimeOffDay,
        systemSettings,
    }: CostFunctionParams) {
        this.doctors = doctors;
        this.workplaces = workplaces;
        this.existingShifts = existingShifts;
        this.suggestions = suggestions;
        this.trainingRotations = trainingRotations || [];
        this.getDoctorQualIds = getDoctorQualIds;
        this.getWpRequiredQualIds = getWpRequiredQualIds;
        this.getWpOptionalQualIds = getWpOptionalQualIds;
        this.getWpExcludedQualIds = getWpExcludedQualIds;
        this.getWpDiscouragedQualIds = getWpDiscouragedQualIds;
        this.wishes = wishes || [];
        this.serviceHistory = serviceHistory || {};
        this.weeklyCount = weeklyCount || {};
        this.foregroundPosition = foregroundPosition;
        this.backgroundPosition = backgroundPosition;
        this.foregroundPositions = foregroundPositions || new Set(foregroundPosition ? [foregroundPosition] : []);
        this.backgroundPositions = backgroundPositions || new Set(backgroundPosition ? [backgroundPosition] : []);
        // Use provided getServiceType or build a fallback from position sets
        this.getServiceType = getServiceType || ((name: string): string => {
            if (this.foregroundPositions.has(name)) return 'fg';
            if (this.backgroundPositions.has(name)) return 'bg';
            return 'other';
        });
        this.limitFG = limitFG;
        this.limitBG = limitBG;
        this.limitWeekend = limitWeekend;
        this.isPublicHoliday = isPublicHoliday;
        this.autoFreiByDate = autoFreiByDate || {};
        this.isPartTimeOffDay = isPartTimeOffDay || (() => false);
        this.systemSettings = systemSettings || [];

        // Pre-compute lookup maps
        this._wpByName = {};
        this._wpById = {};
        for (const wp of workplaces) {
            this._wpByName[wp.name] = wp;
            this._wpById[wp.id] = wp;
        }

        this._doctorById = {};
        for (const d of doctors) {
            this._doctorById[d.id] = d;
        }
    }

    // ================================================================
    //  Core: compute total cost for assigning doctor to workplace/date
    // ================================================================

    /**
     * Compute the total cost of assigning a doctor to a workplace on a date.
     *
     * @param {string} doctorId
     * @param {object} workplace - workplace object (with id, name, category, etc.)
     * @param {string} dateStr - "YYYY-MM-DD"
     * @param {object} context - per-call context:
     *   {
     *     usedToday: Set,           // doctors already assigned (availability-blocked)
     *     posCount: Object,         // position -> count of assignments today
     *     displacementCount: Object, // doctorId -> displacement count
     *     rotationImpactScore: Object, // doctorId -> impact score
     *     serviceAssignedToday: Set, // doctors already on a service today
     *     soleOccupantDoctors: Set,  // doctors who are sole occupant at an avail-relevant wp
     *     phase: string,             // 'A' | 'B' | 'C' — which phase we're in
     *   }
     * @returns {number} totalCost (lower = better, Infinity = impossible)
     */
    assignmentCost(doctorId: string, workplace: Workplace, dateStr: string, context: AssignmentContext = {}): number {
        let totalCost = 0;

        // 0. Part-time off-day (full_days_off model) → hard block
        if (this.isPartTimeOffDay(doctorId, dateStr)) {
            return Infinity;
        }

        // 1. Qualification cost
        const qCost = this._qualificationCost(doctorId, workplace);
        if (qCost === Infinity) return Infinity;
        totalCost += qCost;

        // 2. Rotation match cost
        totalCost += this._rotationMatchCost(doctorId, workplace, dateStr, context);

        // 3. Fairness cost (service distribution)
        if (context.phase === 'A') {
            totalCost += this._fairnessCost(doctorId, workplace.name);
        }

        // 4. Impact cost (rotation criticality)
        if (context.phase === 'A' && context.rotationImpactScore) {
            const impact = context.rotationImpactScore[doctorId] || 0;
            // Only penalize for services that actually block rotation availability
            if (!workplace.allows_rotation_concurrently) {
                totalCost += impact * WEIGHTS.IMPACT_WEIGHT;
            }
        }

        // 5. Wish cost
        if (context.phase === 'A') {
            const wCost = this._wishCost(doctorId, dateStr, workplace.name);
            if (wCost === Infinity) return Infinity;
            totalCost += wCost;
        }

        // 6. Understaffing consequence cost
        if (context.phase === 'A' || context.phase === 'B') {
            totalCost += this._understaffingCost(doctorId, workplace, dateStr, context);
        }

        // 7. Weekly count cost
        const weekly = this.weeklyCount[doctorId] || 0;
        totalCost += weekly * WEIGHTS.WEEKLY_WEIGHT;

        // 8. Displacement bonus
        if (context.displacementCount) {
            const displaced = context.displacementCount[doctorId] || 0;
            totalCost += displaced * WEIGHTS.DISPLACEMENT_BONUS;
        }

        // 9. Sole occupant cost (Phase C)
        if (context.phase === 'C' && context.soleOccupantDoctors?.has(doctorId)) {
            totalCost += WEIGHTS.SOLE_OCCUPANT;
        }

        // 10. Service limit cost
        if (context.phase === 'A') {
            const lCost = this._limitCost(doctorId, workplace.name, dateStr);
            if (lCost === Infinity) return Infinity;
            totalCost += lCost;
        }

        // 11. Consecutive days cost (forbidden → penalty, preferred → bonus)
        if (context.phase === 'A') {
            totalCost += this._consecutiveCost(doctorId, workplace, dateStr, context);
        }

        return totalCost;
    }

    // ================================================================
    //  Dimension: Qualification
    // ================================================================

    _qualificationCost(doctorId: string, workplace: Workplace): number {
        const docQuals = this.getDoctorQualIds(doctorId) || [];

        // Excluded ("Nicht"): hard blocker
        const excl = this.getWpExcludedQualIds?.(workplace.id) || [];
        if (excl.length > 0 && holdsAnyQual(docQuals, excl)) {
            return WEIGHTS.QUAL_EXCLUDED;
        }

        // Discouraged ("Sollte nicht"): soft penalty
        const disc = this.getWpDiscouragedQualIds?.(workplace.id) || [];
        let cost = 0;
        if (disc.length > 0 && holdsAnyQual(docQuals, disc)) {
            cost += WEIGHTS.QUAL_DISCOURAGED;
        }

        // Missing mandatory ("Pflicht"): strong penalty
        const req = this.getWpRequiredQualIds?.(workplace.id) || [];
        if (req.length > 0 && !holdsAllQual(docQuals, req)) {
            cost += WEIGHTS.QUAL_MISSING_MANDATORY;
        }

        // Optional ("Sollte"): bonus/penalty
        const opt = this.getWpOptionalQualIds?.(workplace.id) || [];
        if (opt.length > 0) {
            if (holdsAllQual(docQuals, opt)) {
                cost += WEIGHTS.QUAL_HAS_OPTIONAL;
            } else if (holdsAnyQual(docQuals, opt)) {
                cost += WEIGHTS.QUAL_HAS_ANY_OPTIONAL;
            } else {
                cost += WEIGHTS.QUAL_MISSING_OPTIONAL;
            }
        }

        return cost;
    }

    // ================================================================
    //  Dimension: Rotation Match (analogous to fretPreferenceCost)
    // ================================================================

    _rotationMatchCost(doctorId: string, workplace: Workplace, dateStr: string, context: AssignmentContext): number {
        const rotTargets = this._getActiveRotationTargets(doctorId, dateStr);
        if (rotTargets.length === 0) return WEIGHTS.ROT_NEUTRAL;

        const hasRotHere = rotTargets.includes(workplace.name);
        const hasRotElsewhere = !hasRotHere && rotTargets.length > 0;

        if (hasRotHere) {
            const displaced = context.displacementCount?.[doctorId] || 0;
            return displaced > 0 ? WEIGHTS.ROT_DISPLACED_MATCH : WEIGHTS.ROT_MATCH;
        }

        if (hasRotElsewhere) {
            return WEIGHTS.ROT_ELSEWHERE;
        }

        return WEIGHTS.ROT_NEUTRAL;
    }

    _getActiveRotationTargets(doctorId: string, dateStr: string): string[] {
        return this.trainingRotations
            .filter(r => r.doctor_id === doctorId && r.start_date <= dateStr && r.end_date >= dateStr)
            .map(r => {
                if (r.modality === 'Röntgen') {
                    const roeWp = this.workplaces.find(w =>
                        w.name === 'DL/konv. Rö' || w.name.includes('Rö')
                    );
                    return roeWp?.name || r.modality || '';
                }
                return r.modality || '';
            })
            .filter(Boolean);
    }

    // ================================================================
    //  Dimension: Fairness (analogous to fret span cost)
    // ================================================================

    _fairnessCost(doctorId: string, serviceName: string): number {
        const hist = this.serviceHistory[doctorId] || { fg: 0, bg: 0, weekend: 0 };
        const fte = this._doctorById[doctorId]?.fte ?? 1.0;

        let serviceCount;
        const svcType = this.getServiceType(serviceName);
        if (svcType === 'fg') {
            serviceCount = hist.fg;
        } else if (svcType === 'bg') {
            serviceCount = hist.bg;
        } else {
            serviceCount = (hist.fg || 0) + (hist.bg || 0);
        }

        // FTE-adjusted: more services relative to FTE = higher cost
        return (serviceCount / (fte || 1)) * WEIGHTS.FAIRNESS_WEIGHT;
    }

    // ================================================================
    //  Dimension: Wish (analogous to fretPreference bonus)
    // ================================================================

    _wishCost(doctorId: string, dateStr: string, positionName: string): number {
        // Hard block: approved "kein Dienst"
        const hasApprovedNoService = this.wishes.some(w =>
            w.doctor_id === doctorId &&
            w.date === dateStr &&
            w.type === 'no_service' &&
            w.status === 'approved'
        );
        if (hasApprovedNoService) return WEIGHTS.WISH_NO_SERVICE_APPROVED;

        // Pending "kein Dienst" → soft penalty
        const hasPendingNoService = this.wishes.some(w =>
            w.doctor_id === doctorId &&
            w.date === dateStr &&
            w.type === 'no_service' &&
            w.status === 'pending'
        );
        if (hasPendingNoService) return WEIGHTS.WISH_NO_SERVICE_PENDING;

        const avoidServiceWish = this.wishes.find(w =>
            w.doctor_id === doctorId &&
            w.date === dateStr &&
            w.type === 'avoid_service' &&
            w.position === positionName &&
            (w.status === 'approved' || w.status === 'pending')
        );
        if (avoidServiceWish?.status === 'approved') return WEIGHTS.WISH_AVOID_SERVICE_APPROVED;
        if (avoidServiceWish?.status === 'pending') return WEIGHTS.WISH_AVOID_SERVICE_PENDING;

        // Service wish for this position → bonus
        const serviceWish = this.wishes.find(w =>
            w.doctor_id === doctorId &&
            w.date === dateStr &&
            w.type === 'service' &&
            (w.status === 'approved' || w.status === 'pending')
        );
        if (serviceWish) {
            if (!serviceWish.position || serviceWish.position === positionName) {
                return serviceWish.status === 'approved'
                    ? WEIGHTS.WISH_APPROVED
                    : WEIGHTS.WISH_PENDING;
            }
        }

        return 0;
    }

    // ================================================================
    //  Dimension: Service Limit
    // ================================================================

    _limitCost(doctorId: string, serviceName: string, dateStr: string): number {
        const hist = this.serviceHistory[doctorId] || { fg: 0, bg: 0, weekend: 0 };
        const fte = this._doctorById[doctorId]?.fte ?? 1.0;

        const svcType = this.getServiceType(serviceName);
        const isFG = svcType === 'fg';
        const isBG = svcType === 'bg';
        const d = new Date(dateStr + 'T00:00:00');
        const isWknd = (d.getDay() === 0 || d.getDay() === 6) && isFG;

        if (isFG && (hist.fg + 1) > Math.round(this.limitFG! * fte)) return WEIGHTS.LIMIT_EXCEEDED;
        if (isBG && (hist.bg + 1) > Math.round(this.limitBG! * fte)) return WEIGHTS.LIMIT_EXCEEDED;
        if (isWknd && (hist.weekend + 1) > this.limitWeekend!) return WEIGHTS.LIMIT_EXCEEDED;

        return 0;
    }

    // ================================================================
    //  Dimension: Consecutive Days Cost
    //  Modes: 'forbidden' → penalty, 'allowed' → neutral, 'preferred' → bonus
    //  Backward compat: allows_consecutive_days===false → 'forbidden'
    // ================================================================

    /**
     * Position lookup: date → doctorId → Set(position names).
     *
     * Built from existingShifts + suggestions so the adjacency checks are O(1)
     * instead of scanning both arrays per candidate. `suggestions` grows during
     * a planning run (append-only), so the index is rebuilt whenever either
     * array's length changed since the last build.
     */
    _positionIndex: Map<string, Map<string, Set<string>>> | null = null;
    _positionIndexKey = '';

    /**
     * Understaffing simulation caches.
     *
     * The simulation asks "who could still staff workplace X?" for every other
     * workplace on every assignmentCost() call. Recomputing the doctor pool each
     * time made AutoFill unusably slow for large departments (~80 s for 90
     * doctors, ~99 % of the total runtime). Both caches are keyed by the shift
     * arrays' lengths, mirroring `_getPositionIndex()`: `suggestions` only grows
     * during a run, and a new suggestion can change consecutive-day eligibility.
     */
    _eligibilityKey = '';
    _eligibleByWorkplace: Map<string, Set<string>> | null = null;
    _availabilityKey = '';
    _availableByWorkplace: Map<string, number> | null = null;
    /** Stable id per `usedToday` set instance, so two sets with the same size never share a cache entry. */
    _setIds = new WeakMap<Set<string>, number>();
    _nextSetId = 1;

    _getPositionIndex(): Map<string, Map<string, Set<string>>> {
        const key = `${this.existingShifts.length}|${this.suggestions.length}`;
        if (this._positionIndex && this._positionIndexKey === key) {
            return this._positionIndex;
        }

        const index = new Map<string, Map<string, Set<string>>>();
        const add = (shift: ShiftLike): void => {
            if (!shift?.date || !shift.doctor_id || !shift.position) return;
            let byDoctor = index.get(shift.date);
            if (!byDoctor) {
                byDoctor = new Map();
                index.set(shift.date, byDoctor);
            }
            let positions = byDoctor.get(shift.doctor_id);
            if (!positions) {
                positions = new Set();
                byDoctor.set(shift.doctor_id, positions);
            }
            positions.add(shift.position);
        };

        for (const s of this.existingShifts) add(s);
        for (const s of this.suggestions || []) add(s);

        this._positionIndex = index;
        this._positionIndexKey = key;
        return index;
    }

    /** Does the doctor already hold `positionName` on the day before/after `dateStr`? */
    _hasAdjacentAssignment(doctorId: string, positionName: string, dateStr: string): boolean {
        const index = this._getPositionIndex();
        return index.get(addDaysYmd(dateStr, -1))?.get(doctorId)?.has(positionName)
            || index.get(addDaysYmd(dateStr, 1))?.get(doctorId)?.has(positionName)
            || false;
    }

    /** Resolved consecutive-days mode of a workplace. */
    _consecutiveMode(workplace: Workplace): 'forbidden' | 'allowed' | 'preferred' {
        return workplace.consecutive_days_mode
            || (workplace.allows_consecutive_days === false ? 'forbidden' : 'allowed');
    }

    /**
     * Would assigning this doctor to the workplace on `dateStr` break the
     * workplace's consecutive-days rule? Only 'forbidden' blocks anything.
     */
    _isConsecutiveForbidden(doctorId: string, workplace: Workplace, dateStr: string): boolean {
        if (this._consecutiveMode(workplace) !== 'forbidden') return false;
        return this._hasAdjacentAssignment(doctorId, workplace.name, dateStr);
    }

    /**
     * Can this doctor still be assigned to `workplace` on `dateStr`?
     *
     * This is the availability model used by the understaffing simulation. It
     * must mirror the engine's candidate filters, otherwise the simulation
     * overcounts the remaining pool and reports "enough people left" when the
     * only remaining candidates are blocked by a constraint the engine does
     * enforce. Leaving out the consecutive-days rule was exactly that bug: a
     * service could be topped up towards its optimum with the last doctor a
     * consecutive-forbidden service needed to reach its minimum.
     */
    _isEligibleForWorkplace(doctorId: string, workplace: Workplace, dateStr: string): boolean {
        if (this.isPartTimeOffDay(doctorId, dateStr)) return false;

        const docQuals = this.getDoctorQualIds(doctorId) || [];

        const excl = this.getWpExcludedQualIds?.(workplace.id) || [];
        if (excl.length > 0 && holdsAnyQual(docQuals, excl)) return false;

        const req = this.getWpRequiredQualIds?.(workplace.id) || [];
        if (req.length > 0 && !holdsAllQual(docQuals, req)) return false;

        if (this._isConsecutiveForbidden(doctorId, workplace, dateStr)) return false;

        return true;
    }

    _consecutiveCost(doctorId: string, workplace: Workplace, dateStr: string, _context: AssignmentContext): number {
        if (workplace.category !== 'Dienste') return 0;

        const mode = this._consecutiveMode(workplace);
        if (mode === 'allowed') return 0;

        const hasAdjacent = this._hasAdjacentAssignment(doctorId, workplace.name, dateStr);

        if (mode === 'forbidden' && hasAdjacent) {
            return WEIGHTS.CONSECUTIVE_PENALTY;
        }

        if (mode === 'preferred') {
            // Bonus if adjacent assignment exists, small penalty if not
            return hasAdjacent ? WEIGHTS.CONSECUTIVE_BONUS : 0;
        }

        return 0;
    }

    // ================================================================
    //  Dimension: Understaffing Consequence Cost
    //  (The key innovation: simulate removing this doctor from the
    //   available pool and measure impact on other workplaces)
    // ================================================================

    /**
     * Doctors that could take `workplace` on `dateStr`, ignoring who is already
     * assigned that day (qualifications, exclusions, part-time, consecutive
     * days). Cached per date and shift-array version.
     */
    _getEligibleByWorkplace(dateStr: string): Map<string, Set<string>> {
        const key = `${dateStr}|${this.existingShifts.length}|${this.suggestions.length}`;
        if (this._eligibleByWorkplace && this._eligibilityKey === key) {
            return this._eligibleByWorkplace;
        }

        const byWorkplace = new Map<string, Set<string>>();
        for (const wp of this.workplaces) {
            const eligible = new Set<string>();
            for (const doctor of this.doctors) {
                if (this._isEligibleForWorkplace(doctor.id, wp, dateStr)) eligible.add(doctor.id);
            }
            byWorkplace.set(wp.id, eligible);
        }

        this._eligibilityKey = key;
        this._eligibleByWorkplace = byWorkplace;
        return byWorkplace;
    }

    /**
     * Eligible doctors per workplace that are not used yet. `usedToday` only
     * grows while a planning day is processed, so the set instance plus its size
     * identifies the snapshot (phase C passes a different set).
     */
    _getAvailableByWorkplace(dateStr: string, usedToday: Set<string>): Map<string, number> {
        let setId = this._setIds.get(usedToday);
        if (setId === undefined) {
            setId = this._nextSetId;
            this._nextSetId += 1;
            this._setIds.set(usedToday, setId);
        }
        const key = `${dateStr}|${this.existingShifts.length}|${this.suggestions.length}|${setId}|${usedToday.size}`;
        if (this._availableByWorkplace && this._availabilityKey === key) {
            return this._availableByWorkplace;
        }

        const eligibleByWorkplace = this._getEligibleByWorkplace(dateStr);
        const byWorkplace = new Map<string, number>();
        for (const [wpId, eligible] of eligibleByWorkplace) {
            let available = 0;
            for (const id of eligible) {
                if (!usedToday.has(id)) available += 1;
            }
            byWorkplace.set(wpId, available);
        }

        this._availabilityKey = key;
        this._availableByWorkplace = byWorkplace;
        return byWorkplace;
    }

    _understaffingCost(doctorId: string, targetWorkplace: Workplace, dateStr: string, context: AssignmentContext): number {
        const { usedToday, posCount } = context;
        if (!usedToday || !posCount) return 0;

        // Only compute for assignments that actually block availability
        if (targetWorkplace.affects_availability === false && targetWorkplace.category !== 'Dienste') {
            return 0;
        }

        // If the target workplace allows rotation concurrently, assigning a doctor
        // here does NOT remove them from the available pool (see assign() in autoFillEngine).
        // Therefore there is no understaffing consequence — the doctor remains available.
        if (targetWorkplace.allows_rotation_concurrently) {
            return 0;
        }

        let cost = 0;

        // Simulate: if we assign this doctor, they're no longer available.
        // For each OTHER availability-relevant workplace that needs staff:
        // Services (Dienste) are included on purpose: a service that is topped up
        // beyond its minimum can starve another service that needs the same scarce,
        // qualified people (e.g. R1 over-filling to optimal while L3-WT stays empty).
        // Excluding services here was the root cause of the "next day stays empty"
        // bug: the engine could not see that pulling a doctor into one service left
        // a consecutive-forbidden service with no eligible candidate.
        const otherWps = this.workplaces.filter(wp =>
            wp.id !== targetWorkplace.id &&
            wp.affects_availability !== false
        );
        const eligibleByWorkplace = this._getEligibleByWorkplace(dateStr);
        const availableByWorkplace = this._getAvailableByWorkplace(dateStr, usedToday);

        for (const wp of otherWps) {
            const currentStaff = posCount[wp.name] || 0;
            const optStaff = Math.max(wp.optimal_staff ?? 1, wp.min_staff ?? 1);
            const minStaff = wp.min_staff ?? 1;

            if (currentStaff >= optStaff) continue; // Already fully staffed

            // Count how many qualified, available doctors remain for this wp
            // (excluding the doctor we're considering assigning elsewhere).
            // `_isEligibleForWorkplace` mirrors the engine's candidate filters —
            // including the consecutive-days rule. Without it the simulation
            // counted doctors the engine can never place here, so it saw "enough
            // candidates left" while the workplace was actually about to starve.
            const eligible = eligibleByWorkplace.get(wp.id);
            const simulatedDoctorCounted = Boolean(eligible?.has(doctorId)) && !usedToday.has(doctorId);
            const remainingAfterAssignment = Math.max(
                0,
                (availableByWorkplace.get(wp.id) || 0) - (simulatedDoctorCounted ? 1 : 0),
            );
            const slotsNeeded = optStaff - currentStaff;

            if (remainingAfterAssignment === 0 && slotsNeeded > 0) {
                // Critical: NO qualified candidates left for a workplace that needs staff
                cost += WEIGHTS.UNDERSTAFF_CRITICAL;
            } else if (remainingAfterAssignment < slotsNeeded) {
                // Will drop below minimum
                if (currentStaff + remainingAfterAssignment < minStaff) {
                    cost += WEIGHTS.UNDERSTAFF_BELOW_MIN;
                } else {
                    cost += WEIGHTS.UNDERSTAFF_BELOW_OPT;
                }
            }
        }

        return cost;
    }
}
