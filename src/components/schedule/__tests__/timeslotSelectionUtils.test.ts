import { describe, expect, it } from 'vitest';

import {
    buildInitialCustomTimeslotEndMinutesByOption,
    getDefaultCustomTimeslotEndMinutes,
    normalizeCustomTimeslotEndMinutes,
    normalizeCustomTimeslotStartMinutes,
} from '../timeslotSelectionUtils';

describe('timeslotSelectionUtils', () => {
    it('uses the effective end time as default custom end time', () => {
        expect(getDefaultCustomTimeslotEndMinutes({
            slotStartMinutes: 7 * 60,
            slotEndMinutes: 14 * 60,
            effectiveStartMinutes: 7 * 60,
            effectiveEndMinutes: (13 * 60) + 30,
        })).toBe((13 * 60) + 30);
    });

    it('clamps same-day custom end times to minimum duration (no upper cap)', () => {
        const option = {
            slotStartMinutes: 8 * 60,
            slotEndMinutes: 16 * 60,
            effectiveStartMinutes: 8 * 60,
            effectiveEndMinutes: 16 * 60,
        };

        expect(normalizeCustomTimeslotEndMinutes(option, '07:00')).toBe((8 * 60) + 5);
        expect(normalizeCustomTimeslotEndMinutes(option, '17:30')).toBe((17 * 60) + 30);
        expect(normalizeCustomTimeslotEndMinutes(option, '14:45')).toBe((14 * 60) + 45);
    });

    it('allows extending a slot end past the slot end (Früh 07–14 → 08–15)', () => {
        // Regression guard for the Springerpool case: the planner moves the
        // whole window an hour later for one employee. The slot reference is
        // kept, so the ward demand still counts as fulfilled.
        const option = {
            slotStartMinutes: 7 * 60,
            slotEndMinutes: 14 * 60,
            effectiveStartMinutes: 7 * 60,
            effectiveEndMinutes: 14 * 60,
        };

        expect(normalizeCustomTimeslotEndMinutes(option, '15:00')).toBe(15 * 60);
        expect(normalizeCustomTimeslotStartMinutes(option, '08:00')).toBe(8 * 60);
    });

    it('interprets overnight custom end times as next-day values within the slot', () => {
        const option = {
            slotStartMinutes: 22 * 60,
            slotEndMinutes: (24 * 60) + (6 * 60),
            effectiveStartMinutes: 22 * 60,
            effectiveEndMinutes: (24 * 60) + (4 * 60),
        };

        expect(normalizeCustomTimeslotEndMinutes(option, '02:00')).toBe((24 * 60) + (2 * 60));
    });

    it('hydrates custom end times from the existing custom selection for the matching slot', () => {
        const options = [
            {
                id: 'slot-a',
                slotStartMinutes: 7 * 60,
                slotEndMinutes: 15 * 60,
                effectiveStartMinutes: 7 * 60,
                effectiveEndMinutes: 15 * 60,
            },
            {
                id: 'slot-b',
                slotStartMinutes: 15 * 60,
                slotEndMinutes: 22 * 60,
                effectiveStartMinutes: 15 * 60,
                effectiveEndMinutes: 22 * 60,
            },
        ];

        expect(buildInitialCustomTimeslotEndMinutesByOption(options, {
            timeslotId: 'slot-b',
            endTime: '20:15',
            isCustom: true,
        })).toEqual({
            'slot-a': 15 * 60,
            'slot-b': (20 * 60) + 15,
        });
    });
});