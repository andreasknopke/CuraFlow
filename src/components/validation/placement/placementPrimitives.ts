import type { WorkplaceQualification } from '@/types';

/**
 * Placement primitives — the pure qualification predicates shared by the
 * validator's QualificationRule, the auto-fill engine, the cost function and
 * the cell renderers.
 *
 * These four consumers all needed the same "does this doctor qualify here" and
 * "is a qualified colleague present" decisions, each implemented separately.
 * A rule change (e.g. the training-mode second-occupancy rule) had to be
 * mirrored in all four or they silently diverged. These functions are the one
 * definition; every consumer calls them.
 */

/** The four qualification buckets a workplace position can require. */
export interface WorkplaceQualBuckets {
    /** Hard exclusion: doctor must NOT hold these (not overridable). */
    excluded: string[];
    /** Discouraged: doctor holding these is a soft warning. */
    discouraged: string[];
    /** Mandatory: doctor must hold all of these. */
    mandatory: string[];
    /** Preferred/optional: nice-to-have, missing is a soft warning. */
    preferred: string[];
}

/**
 * Split a workplace's qualification rows into the four buckets. The bucket
 * membership is defined solely by `is_mandatory` × `is_excluded`:
 *   excluded    = !mandatory && excluded
 *   discouraged =  mandatory && excluded
 *   mandatory   =  mandatory && !excluded
 *   preferred   = !mandatory && !excluded
 */
export function classifyWorkplaceQuals(
    wpQuals: WorkplaceQualification[],
): WorkplaceQualBuckets {
    return {
        excluded: wpQuals.filter(wq => !wq.is_mandatory && wq.is_excluded).map(wq => wq.qualification_id),
        discouraged: wpQuals.filter(wq => wq.is_mandatory && wq.is_excluded).map(wq => wq.qualification_id),
        mandatory: wpQuals.filter(wq => wq.is_mandatory && !wq.is_excluded).map(wq => wq.qualification_id),
        preferred: wpQuals.filter(wq => !wq.is_mandatory && !wq.is_excluded).map(wq => wq.qualification_id),
    };
}

/** True if the doctor holds any of the given qualifications. */
export function holdsAnyQual(doctorQualIds: string[], quals: string[]): boolean {
    return quals.some(q => doctorQualIds.includes(q));
}

/** True if the doctor holds every one of the given qualifications. */
export function holdsAllQual(doctorQualIds: string[], quals: string[]): boolean {
    return quals.every(q => doctorQualIds.includes(q));
}

/** True if the doctor holds any of the workplace's hard-excluded qualifications. */
export function hasExcludedQual(doctorQualIds: string[], excluded: string[]): boolean {
    return holdsAnyQual(doctorQualIds, excluded);
}

/** The mandatory qualifications the doctor is missing (empty = fully qualified). */
export function missingMandatoryQuals(doctorQualIds: string[], mandatory: string[]): string[] {
    return mandatory.filter(q => !doctorQualIds.includes(q));
}

/** True if the doctor holds every mandatory qualification for the position. */
export function isFullyQualified(doctorQualIds: string[], mandatory: string[]): boolean {
    return holdsAllQual(doctorQualIds, mandatory);
}

/**
 * Training-mode second-occupancy: is at least one already-assigned colleague
 * fully qualified (holds every mandatory qual)? When true, an unqualified
 * doctor may be placed as supervised additional occupancy.
 *
 * `colleagueQualIds` is the list of qualification-ID sets of the other doctors
 * already assigned to the same workplace/day.
 */
export function hasQualifiedColleague(
    colleagueQualIds: string[][],
    mandatory: string[],
): boolean {
    return colleagueQualIds.some(quals => isFullyQualified(quals, mandatory));
}
