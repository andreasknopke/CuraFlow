import { normalizeShiftPosition } from '@/utils/shiftPositionUtils';
import { hasDifferingStarts, isManualCellOrder, orderCellShifts, type ShiftStartResolver } from '@/utils/shiftStartOrder';

interface ShiftEntry {
    id: string;
    date: string;
    position: string;
    order?: number;
    order_manual?: boolean | number | null;
    start_time?: string | null;
    timeslot_id?: string;
    doctor_id?: string;
}

/**
 * Schedule-board row position for a shift.
 *
 * The weekly board does NOT differentiate 'Schichturlaub' from regular
 * vacation: Tisoware has no such concept and the board keeps a single
 * "Urlaub" row. The Abwesenheiten planner is the only place where the
 * distinction is kept (own storage + balance). Every other position is
 * returned unchanged.
 */
export function normalizeScheduleRowPosition(position: unknown): string {
    const value = String(position ?? '');
    return normalizeShiftPosition(value) === 'schichturlaub' ? 'Urlaub' : value;
}

interface ShiftLookup {
    byDatePosition: Map<string, ShiftEntry[]>;
    byId: Map<string, ShiftEntry>;
    /**
     * `date__position` keys whose chips follow the planner's own order AND
     * whose starts actually differ, so the cell shows its hand badge. A cell
     * where every chip shares one start (or none resolves) falls back to
     * `order` anyway — the override is invisible there.
     */
    manualOrderCells: Set<string>;
}

interface ShiftLookupOptions {
    /**
     * Effective start of one entry. When given, the chips of a cell follow the
     * day (Früh → Spät → Nacht) instead of their insertion order.
     */
    startTimeOf?: ShiftStartResolver<ShiftEntry>;
}

export function createScheduleShiftLookup(
    shifts: ShiftEntry[] = [],
    { startTimeOf }: ShiftLookupOptions = {},
): ShiftLookup {
    const byDatePosition = new Map<string, ShiftEntry[]>();
    const byId = new Map<string, ShiftEntry>();
    const manualOrderCells = new Set<string>();

    for (const shift of shifts) {
        if (!shift?.date || !shift?.position) continue;

        byId.set(shift.id, shift);

        const key = getDatePositionKey(shift.date, normalizeScheduleRowPosition(shift.position));
        const existing = byDatePosition.get(key);
        if (existing) {
            existing.push(shift);
        } else {
            byDatePosition.set(key, [shift]);
        }
    }

    for (const [key, shiftsForCell] of byDatePosition) {
        if (isManualCellOrder(shiftsForCell) && hasDifferingStarts(shiftsForCell, startTimeOf)) {
            manualOrderCells.add(key);
        }
        const ordered = orderCellShifts(shiftsForCell, startTimeOf);
        shiftsForCell.length = 0;
        shiftsForCell.push(...ordered);
    }

    return { byDatePosition, byId, manualOrderCells };
}

export function getDatePositionKey(dateStr: string, positionName: string): string {
    return `${dateStr}__${positionName}`;
}

export function getShiftsForScheduleCell({
    shiftLookup,
    dateStr,
    rowName,
    timeslotId = null,
    allTimeslotIds = null,
    singleTimeslotId = null,
    timeslotsEnabled = false,
}: {
    shiftLookup: ShiftLookup;
    dateStr: string;
    rowName: string;
    timeslotId?: string | null;
    allTimeslotIds?: string[] | null;
    singleTimeslotId?: string | null;
    timeslotsEnabled?: boolean;
}): ShiftEntry[] {
    const candidates = shiftLookup.byDatePosition.get(getDatePositionKey(dateStr, rowName)) || [];

    if (candidates.length === 0) return [];

    let shifts = candidates.filter((shift) => {
        if (singleTimeslotId) {
            return shift.timeslot_id === singleTimeslotId || !shift.timeslot_id;
        }

        if (allTimeslotIds && allTimeslotIds.length > 0) {
            return allTimeslotIds.includes(shift.timeslot_id || '') || !shift.timeslot_id;
        }

        if (timeslotId === '__unassigned__') {
            return !shift.timeslot_id;
        }

        if (timeslotId !== null) {
            return shift.timeslot_id === timeslotId;
        }

        if (timeslotsEnabled) {
            return false;
        }

        return true;
    });

    if (allTimeslotIds && allTimeslotIds.length > 0) {
        const seenDoctorIds = new Set<string>();
        shifts = shifts.filter((shift) => {
            if (!shift.doctor_id || seenDoctorIds.has(shift.doctor_id)) {
                return false;
            }
            seenDoctorIds.add(shift.doctor_id);
            return true;
        });
    }

    return shifts;
}
