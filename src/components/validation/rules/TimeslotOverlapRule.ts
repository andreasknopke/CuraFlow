import { ValidationRule, type RuleContext, type RuleViolation } from './ValidationRule';
import { timeslotsOverlap, createFullDayTimeslot } from '@/utils/timeslotUtils';
import type { TimeslotLike } from '@/utils/timeslotUtils';
import { isTimeslotApplicableOnDate, timeslotDaysLabelFor } from '@/utils/timeslotDays';
import { isWorkplaceNeutral } from '@/utils/workplaceCategoryUtils';

/**
 * Whether `dateStr` is a public holiday according to the validator's hooks.
 * Returns `undefined` when no data is available for that date, so callers can
 * avoid false negatives.
 */
function isPublicHolidayDate(validator: RuleContext['validator'], dateStr: string): boolean | undefined {
    const direct = validator.isPublicHolidayDate(dateStr);
    if (direct !== undefined) return direct;

    const year = Number(String(dateStr).slice(0, 4));
    if (!Number.isFinite(year) || year <= 0) return undefined;

    const holidays = validator.getPublicHolidayDatesForYear(year);
    if (!holidays || holidays.length === 0) return undefined;

    const day = String(dateStr).slice(0, 10);
    return holidays.some((entry) => String(entry).slice(0, 10) === day);
}

/**
 * Checks if the doctor would have overlapping timeslots on the same day.
 * Only applies when the workplace has timeslots enabled or a timeslotId is given.
 * Migrated from ShiftValidator._checkTimeslotOverlaps.
 */
export class TimeslotOverlapRule extends ValidationRule {
    readonly id = 'timeslot_overlap';
    readonly severity = 'blocker';
    readonly label = 'Zeitkonflikt';

    applies(ctx: RuleContext): boolean {
        return !!(ctx.timeslotId || ctx.validator._workplaceHasTimeslots(ctx.position));
    }

    check(ctx: RuleContext): RuleViolation[] | null {
        const { doctorId, dateStr, position, timeslotId, excludeShiftId, validator: v } = ctx;

        // Helper to format time range
        const formatTimeRange = (slot: TimeslotLike | null | undefined): string => {
            if (!slot) return '';
            const start = slot.start_time?.substring(0, 5) || '00:00';
            const end = slot.end_time?.substring(0, 5) || '23:59';
            return `${start}-${end}`;
        };

        // Demo and Konsil workplaces are workplace-neutral: attending one does
        // not occupy a workplace, so it cannot overlap with another assignment.
        const isNeutralPosition = (positionName: string): boolean =>
            isWorkplaceNeutral(v.workplaces.find(w => w.name === positionName));

        const doctorShifts = v.shifts.filter(s =>
            s.doctor_id === doctorId &&
            s.date === dateStr &&
            s.id !== excludeShiftId &&
            !isNeutralPosition(s.position)
        );

        const newTimeslot = timeslotId
            ? v.timeslots.find(t => t.id === timeslotId)
            : null;

        // A weekday- or holiday-specific window may only be used on its days —
        // e.g. when an entry keeps its timeslot while being moved to another day.
        const violations: RuleViolation[] = [];
        if (newTimeslot) {
            const isHoliday = isPublicHolidayDate(v, dateStr);
            if (!isTimeslotApplicableOnDate(newTimeslot, dateStr, { isHoliday })) {
                const label = newTimeslot.label || position;
                violations.push({
                    ruleId: 'timeslot_weekday',
                    severity: 'warning',
                    message: `Zeitfenster "${label}" gilt nur: ${timeslotDaysLabelFor(newTimeslot)}.`,
                    shiftIds: [],
                });
            }
        }

        // A neutral workplace has no slot to defend — only the day-set warning
        // above still applies to it.
        if (isNeutralPosition(position)) {
            return violations.length > 0 ? violations : null;
        }

        if (doctorShifts.length === 0) {
            return violations.length > 0 ? violations : null;
        }

        const newWorkplace = v.workplaces.find(w => w.name === position);
        const newEffectiveSlot = newTimeslot ||
            (newWorkplace?.timeslots_enabled ? null : createFullDayTimeslot());

        if (!newEffectiveSlot) {
            return violations.length > 0 ? violations : null;
        }

        const tolerance = newTimeslot?.overlap_tolerance_minutes ||
            newWorkplace?.default_overlap_tolerance_minutes || 0;

        for (const existingShift of doctorShifts) {
            const existingTimeslot = existingShift.timeslot_id
                ? v.timeslots.find(t => t.id === existingShift.timeslot_id)
                : null;

            const existingWorkplace = v.workplaces.find(w => w.name === existingShift.position);
            const existingEffectiveSlot = existingTimeslot ||
                (existingWorkplace?.timeslots_enabled ? null : createFullDayTimeslot());

            if (!existingEffectiveSlot) {
                continue;
            }

            if (timeslotsOverlap(newEffectiveSlot, existingEffectiveSlot, tolerance)) {
                const existingLabel = existingTimeslot?.label || existingShift.position;
                const newLabel = newTimeslot?.label || position;
                return [...violations, {
                    ruleId: this.id,
                    severity: 'blocker',
                    message: `Zeitkonflikt: "${existingLabel}" überlappt mit "${newLabel}" um ${formatTimeRange(existingEffectiveSlot)}.`,
                    shiftIds: [existingShift.id].filter(Boolean),
                }];
            }
        }

        return violations.length > 0 ? violations : null;
    }
}
