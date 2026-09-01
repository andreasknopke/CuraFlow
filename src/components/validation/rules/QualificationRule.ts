import { ValidationRule, type RuleContext, type RuleViolation } from './ValidationRule';
import {
    classifyWorkplaceQuals,
    hasExcludedQual,
    missingMandatoryQuals,
    hasQualifiedColleague,
} from '../placement/placementPrimitives';
import { parseTrainingMode } from '../placement/placementSettings';

/**
 * Checks if the doctor meets the qualification requirements of the workplace.
 * Can produce both blockers (missing mandatory quals) and warnings (preferred/discouraged).
 * Migrated from ShiftValidator._checkQualificationRequirements.
 */
export class QualificationRule extends ValidationRule {
    readonly id = 'qualification_requirements';
    readonly severity = 'blocker'; // Default; individual violations set their own severity
    readonly label = 'Qualifikation';

    applies(ctx: RuleContext): boolean {
        const workplace = ctx.validator.workplaces.find(w => w.name === ctx.position);
        if (!workplace) return false;
        const wpQuals = ctx.validator.wpQualsByWorkplace[workplace.id] || [];
        return wpQuals.length > 0;
    }

    check(ctx: RuleContext): RuleViolation[] | null {
        const { doctorId, dateStr, position, excludeShiftId, validator: v } = ctx;

        const workplace = v.workplaces.find(w => w.name === position);
        if (!workplace) return null;

        const wpQuals = v.wpQualsByWorkplace[workplace.id] || [];
        if (wpQuals.length === 0) return null;

        const docQualIds = v.getDoctorQualIds(doctorId);
        const { excluded, discouraged, mandatory, preferred } = classifyWorkplaceQuals(wpQuals);
        const violations: RuleViolation[] = [];

        // Excluded qualifications: hard blocker (not override-able)
        if (excluded.length > 0 && hasExcludedQual(docQualIds, excluded)) {
            const names = excluded
                .filter(q => docQualIds.includes(q))
                .map(q => v.qualificationMap[q]?.name || '?')
                .join(', ');
            violations.push({
                ruleId: this.id,
                severity: 'blocker',
                message: `Ausgeschlossen: Mitarbeiter hat Ausschlusskriterium „${names}" – darf hier nicht eingeteilt werden.`,
                shiftIds: [],
            });
            return violations; // Hard blocker — stop here
        }

        // Training mode (legacy behavior, default ON): if another qualified
        // colleague is already assigned to the same workplace on the same day,
        // the qualification check is skipped — the doctor may be placed as
        // additional occupancy (e.g. supervised training). When the tenant
        // disables this via `qualification_training_mode`, every occupant must
        // hold the mandatory qualifications.
        const trainingMode = parseTrainingMode(v.systemSettings);
        if (trainingMode) {
            const allowsMultiple = v._workplaceAllowsMultiple(workplace);
            if (dateStr && allowsMultiple) {
                const otherAssignments = v.shifts.filter(s =>
                    s.position === position &&
                    s.date === dateStr &&
                    s.doctor_id !== doctorId &&
                    s.id !== excludeShiftId
                );

                if (otherAssignments.length > 0) {
                    const colleagueQualIds = otherAssignments.map(s => v.getDoctorQualIds(s.doctor_id || ''));
                    if (hasQualifiedColleague(colleagueQualIds, mandatory)) {
                        return null;
                    }
                }
            }
        }

        // Mandatory qualifications: blocker if missing
        const missingMandatory = missingMandatoryQuals(docQualIds, mandatory);
        if (missingMandatory.length > 0) {
            const names = missingMandatory
                .map(q => v.qualificationMap[q]?.name || '?')
                .join(', ');
            violations.push({
                ruleId: this.id,
                severity: 'blocker',
                message: `Fehlende Pflicht-Qualifikation: ${names}`,
                shiftIds: [],
            });
            return violations;
        }

        // Discouraged qualifications: warning
        const violatedDiscouraged = discouraged.filter(q => docQualIds.includes(q));
        if (violatedDiscouraged.length > 0) {
            const names = violatedDiscouraged
                .map(q => v.qualificationMap[q]?.name || '?')
                .join(', ');
            violations.push({
                ruleId: this.id,
                severity: 'warning',
                message: `Sollte nicht: Mitarbeiter hat Qualifikation „${names}" – nur zuweisen wenn kein anderer verfügbar.`,
                shiftIds: [],
            });
        }

        // Preferred qualifications: warning if doctor doesn't have them
        if (preferred.length > 0) {
            const missingPreferred = preferred.filter(q => !docQualIds.includes(q));
            if (missingPreferred.length > 0) {
                const names = missingPreferred
                    .map(q => v.qualificationMap[q]?.name || '?')
                    .join(', ');
                violations.push({
                    ruleId: this.id,
                    severity: 'warning',
                    message: `Fehlende Sollte-Qualifikation: ${names} – nur zuweisen wenn kein qualifizierter Arzt verfügbar.`,
                    shiftIds: [],
                });
            }
        }

        return violations.length > 0 ? violations : null;
    }
}
