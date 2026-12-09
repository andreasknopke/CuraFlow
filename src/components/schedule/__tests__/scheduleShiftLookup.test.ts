import { describe, expect, it } from 'vitest';
import { createScheduleShiftLookup, getShiftsForScheduleCell, normalizeScheduleRowPosition } from '@/components/schedule/scheduleShiftLookup';

describe('schedule shift lookup', () => {
    const shifts = [
        { id: 'late', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', timeslot_id: 'pm', order: 2 },
        { id: 'early', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', timeslot_id: 'am', order: 1 },
        { id: 'free', date: '2026-05-26', position: 'Frei', doctor_id: 'doc-3', order: 1 },
        { id: 'other-day', date: '2026-05-27', position: 'CT', doctor_id: 'doc-4', timeslot_id: 'am', order: 1 },
    ];

    it('returns ordered shifts for a date and position without scanning unrelated cells', () => {
        const shiftLookup = createScheduleShiftLookup(shifts);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
        }).map((shift) => shift.id)).toEqual(['early', 'late']);
    });

    it('orders a Dienst cell by shift start when a resolver is given', () => {
        // The cell was filled in reverse (Nacht first), so only the start time
        // can put the day back in order.
        const shiftLookup = createScheduleShiftLookup(
            [
                { id: 'nacht', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 0, start_time: '21:00:00' },
                { id: 'frueh', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', order: 1, start_time: '07:00:00' },
                { id: 'spaet', date: '2026-05-26', position: 'CT', doctor_id: 'doc-3', order: 2, start_time: '13:00:00' },
            ],
            { startTimeOf: (shift) => shift.start_time },
        );

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
        }).map((shift) => shift.id)).toEqual(['frueh', 'spaet', 'nacht']);
    });

    it('flags a hand-ordered cell for the badge only when the starts differ', () => {
        const shiftLookup = createScheduleShiftLookup(
            [
                { id: 'a', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 1, start_time: '07:00', order_manual: true },
                { id: 'b', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', order: 0, start_time: '13:00', order_manual: true },
            ],
            { startTimeOf: (shift) => shift.start_time },
        );

        expect(shiftLookup.manualOrderCells.has('2026-05-26__CT')).toBe(true);
    });

    it('hides the badge when every chip of a hand-ordered cell shares one start', () => {
        const shiftLookup = createScheduleShiftLookup(
            [
                { id: 'a', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 1, start_time: '07:00', order_manual: true },
                { id: 'b', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', order: 0, start_time: '07:00', order_manual: true },
            ],
            { startTimeOf: (shift) => shift.start_time },
        );

        expect(shiftLookup.manualOrderCells.has('2026-05-26__CT')).toBe(false);
    });

    it('hides the badge when no chip of a hand-ordered cell has a resolvable start', () => {
        const shiftLookup = createScheduleShiftLookup(
            [
                { id: 'a', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 1, order_manual: true },
                { id: 'b', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', order: 0, order_manual: true },
            ],
            { startTimeOf: (shift) => shift.start_time },
        );

        expect(shiftLookup.manualOrderCells.has('2026-05-26__CT')).toBe(false);
    });

    it('keeps the badge when no start resolver is given', () => {
        const shiftLookup = createScheduleShiftLookup([
            { id: 'a', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 1, order_manual: true },
            { id: 'b', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', order: 0, order_manual: true },
        ]);

        expect(shiftLookup.manualOrderCells.has('2026-05-26__CT')).toBe(true);
    });

    it('limits shifts to the requested timeslot row', () => {
        const shiftLookup = createScheduleShiftLookup(shifts);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
            timeslotId: 'pm',
        }).map((shift) => shift.id)).toEqual(['late']);
    });

    it('deduplicates doctors in collapsed timeslot groups', () => {
        const shiftLookup = createScheduleShiftLookup([
            { id: 'am', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', timeslot_id: 'am', order: 1 },
            { id: 'pm', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', timeslot_id: 'pm', order: 2 },
            { id: 'other', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', timeslot_id: 'pm', order: 3 },
        ]);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
            allTimeslotIds: ['am', 'pm'],
        }).map((shift) => shift.id)).toEqual(['am', 'other']);
    });

    it('includes legacy unassigned shifts in compact timeslot-enabled rows', () => {
        const shiftLookup = createScheduleShiftLookup([
            { id: 'legacy', date: '2026-05-26', position: 'CT', doctor_id: 'doc-1', order: 1 },
            { id: 'pm', date: '2026-05-26', position: 'CT', doctor_id: 'doc-2', timeslot_id: 'pm', order: 2 },
        ]);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
            allTimeslotIds: ['am', 'pm'],
        }).map((shift) => shift.id)).toEqual(['legacy', 'pm']);
    });

    it('hides group-header shifts when timeslots are enabled', () => {
        const shiftLookup = createScheduleShiftLookup(shifts);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-05-26',
            rowName: 'CT',
            timeslotsEnabled: true,
        })).toEqual([]);
    });

    it('folds Schichturlaub into the Urlaub row and has no dedicated Schichturlaub row', () => {
        const shiftLookup = createScheduleShiftLookup([
            { id: 'shift-vac', date: '2026-01-05', position: 'Schichturlaub', doctor_id: 'doc-1', order: 1 },
            { id: 'vac', date: '2026-01-05', position: 'Urlaub', doctor_id: 'doc-2', order: 2 },
        ] as never);

        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-01-05',
            rowName: 'Urlaub',
        }).map((shift) => shift.id)).toEqual(['shift-vac', 'vac']);

        // The real position survives on the shift object (needed for edits).
        expect(shiftLookup.byId.get('shift-vac')?.position).toBe('Schichturlaub');

        // The board has no separate Schichturlaub row.
        expect(getShiftsForScheduleCell({
            shiftLookup,
            dateStr: '2026-01-05',
            rowName: 'Schichturlaub',
        })).toEqual([]);
    });

    it('normalizeScheduleRowPosition folds only Schichturlaub into Urlaub', () => {
        expect(normalizeScheduleRowPosition('Schichturlaub')).toBe('Urlaub');
        expect(normalizeScheduleRowPosition('schichturlaub')).toBe('Urlaub');
        expect(normalizeScheduleRowPosition('Krank')).toBe('Krank');
        expect(normalizeScheduleRowPosition('Nicht verfügbar')).toBe('Nicht verfügbar');
    });
});
