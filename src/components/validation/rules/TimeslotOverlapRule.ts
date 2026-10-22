import { ValidationRule, type RuleContext, type RuleViolation } from './ValidationRule';
import { timeslotsOverlap, createFullDayTimeslot } from '@/utils/timeslotUtils';
import type { TimeslotLike } from '@/utils/timeslotUtils';
import { isTimeslotApplicableOnDate, weekdayLongLabel } from '@/utils/timeslotWeekday';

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

        const doctorShifts = v.shifts.filter(s =>
            s.doctor_id === doctorId &&
            s.date === dateStr &&
            s.id !== excludeShiftId
        );

        const newTimeslot = timeslotId
            ? v.timeslots.find(t => t.id === timeslotId)
            : null;

        // A weekday-specific window may only be used on its weekday — e.g. when
        // an entry keeps its timeslot while being moved to another day.
        const violations: RuleViolation[] = [];
        if (newTimeslot && !isTimeslotApplicableOnDate(newTimeslot, dateStr)) {
            const label = newTimeslot.label || position;
            violations.push({
                ruleId: 'timeslot_weekday',
                severity: 'warning',
                message: `Zeitfenster "${label}" gilt nur am ${weekdayLongLabel(newTimeslot.weekday)}.`,
                shiftIds: [],
            });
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
