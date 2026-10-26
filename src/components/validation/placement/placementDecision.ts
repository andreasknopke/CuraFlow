import type { RemovableAbsence, ValidationResult } from '../ShiftValidation';

/**
 * Placement decision — the single owner of "what does a validation verdict
 * mean for this placement?".
 *
 * Before this module the decision was re-derived at two call sites
 * (ScheduleBoard.checkConflictsWithOverride/wrappedOnConfirm and
 * ServiceStaffing.handleAssignment). They diverged: ScheduleBoard read the
 * rotation conflict from the structured `violations` facet, while
 * ServiceStaffing parsed the German blocker text (`blockers.includes('Rotation')`)
 * and ignored the `removableAbsence`/`supervisorOverride` facets entirely. A
 * rule change therefore silently diverged between the two.
 *
 * `resolvePlacement` is pure: it takes the verdict plus the placement context
 * and returns the decision — proceed, or override with the exact shifts to
 * clean up and the facets the dialog needs. The override dialog, mutations and
 * cross-tenant check stay at the call sites; this function only decides.
 */

/** Minimal shift shape the decision needs to locate a rotation shift. */
export interface PlacementShift {
    id: string;
    date: string;
    /** `ShiftEntry` allows unassigned rows, so the planner must tolerate null. */
    doctor_id?: string | null;
    position: string;
}

/** Minimal workplace shape: rotation positions are identified by category. */
export interface PlacementWorkplace {
    name: string;
    category?: string;
}

/** Minimal doctor shape: only the display name is needed for the dialog. */
export interface PlacementDoctor {
    id: string;
    name?: string;
}

/** The context a placement decision is made against. */
export interface PlacementContext {
    doctorId: string;
    dateStr: string;
    doctors: PlacementDoctor[];
    allShifts: PlacementShift[];
    workplaces: PlacementWorkplace[];
}

/**
 * The decision derived from a verdict.
 *  - `proceed`: no blockers; show `warnings` (advisory) and run the action.
 *  - `override`: blockers; show the dialog. `rotationShiftId` is the same-day
 *    rotation shift to delete before proceeding (when a rotation conflict is
 *    present); `removableAbsence` is the blocking "Nicht verfügbar" entry the
 *    user may remove; `supervisorName` names the qualifying colleague when
 *    training mode allows an unqualified placement.
 */
export type PlacementDecision =
    | { action: 'proceed'; warnings: string[] }
    | {
          action: 'override';
          blockers: string[];
          warnings: string[];
          doctorName?: string;
          rotationShiftId?: string;
          removableAbsence?: RemovableAbsence;
          supervisorName?: string;
      };

/** The workplace category that marks rotation positions. */
const ROTATION_CATEGORY = 'Rotationen';

/**
 * Resolve what a verdict means for a placement. Pure — no dialog, no mutation,
 * no async. The cross-tenant conflict check is a separate, async concern and
 * stays at the call site (it runs only when this returns `proceed`).
 */
export function resolvePlacement(
    result: ValidationResult,
    ctx: PlacementContext,
): PlacementDecision {
    const doctorName = ctx.doctors.find((d) => d.id === ctx.doctorId)?.name;

    if (result.blockers.length === 0) {
        return { action: 'proceed', warnings: result.warnings };
    }

    // Rotation conflict from the structured facet — never from German text.
    const isRotationConflict = result.violations.some(
        (v) => v.ruleId === 'service_rotation_conflict' && v.severity === 'blocker',
    );

    let rotationShiftId: string | undefined;
    if (isRotationConflict) {
        const rotationPositions = new Set(
            ctx.workplaces
                .filter((w) => w.category === ROTATION_CATEGORY)
                .map((w) => w.name),
        );
        const rotationShift = ctx.allShifts.find(
            (s) =>
                s.date === ctx.dateStr &&
                s.doctor_id === ctx.doctorId &&
                rotationPositions.has(s.position),
        );
        rotationShiftId = rotationShift?.id;
    }

    return {
        action: 'override',
        blockers: result.blockers,
        warnings: result.warnings,
        doctorName,
        rotationShiftId,
        removableAbsence: result.removableAbsence,
        supervisorName: result.supervisorOverride?.supervisorName,
    };
}
