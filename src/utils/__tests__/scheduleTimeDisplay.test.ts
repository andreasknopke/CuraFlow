import { describe, expect, it } from 'vitest';

import {
    SCHEDULE_TIME_DISPLAY_OPTIONS,
    readScheduleTimeDisplayMode,
    resolveScheduleTimeLabel,
    writeScheduleTimeDisplayMode,
} from '@/utils/scheduleTimeDisplay';

const STORAGE_KEY = 'test_timeDisplayMode';

const createStorage = () => {
    const values = new Map<string, string>();
    return {
        values,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
    };
};

describe('resolveScheduleTimeLabel', () => {
    it('shows nothing in mode "none"', () => {
        expect(resolveScheduleTimeLabel('none', '07:00-14:00', 'Früh')).toBeNull();
    });

    it('shows the exact window in mode "time"', () => {
        expect(resolveScheduleTimeLabel('time', '07:00-14:00', 'Früh')).toBe('07:00-14:00');
    });

    it('shows the slot name in mode "timeslot"', () => {
        expect(resolveScheduleTimeLabel('timeslot', '07:00-14:00', 'Früh')).toBe('Früh');
    });

    it('falls back to the slot name when no window is known', () => {
        expect(resolveScheduleTimeLabel('time', null, 'Früh')).toBe('Früh');
    });

    it('falls back to the window when no slot name is known', () => {
        expect(resolveScheduleTimeLabel('timeslot', '07:00-14:00', null)).toBe('07:00-14:00');
    });

    it('treats the automatic "Standard" slot name as no name at all', () => {
        // Seeded by ensureDefaultWorkplaceTimeslots for every workplace; the
        // word describes nothing, so it must never surface as a label.
        expect(resolveScheduleTimeLabel('timeslot', '07:00-15:30', 'Standard')).toBe('07:00-15:30');
        expect(resolveScheduleTimeLabel('time', '07:00-15:30', 'Standard')).toBe('07:00-15:30');
        expect(resolveScheduleTimeLabel('timeslot', null, 'Standard')).toBeNull();
    });

    it('keeps a genuine window name that merely starts with "Standard"', () => {
        expect(resolveScheduleTimeLabel('timeslot', '07:00-14:00', 'Standardfrüh')).toBe('Standardfrüh');
    });

    it('returns null when neither is known (e.g. Frei/Urlaub)', () => {
        expect(resolveScheduleTimeLabel('time', null, null)).toBeNull();
        expect(resolveScheduleTimeLabel('timeslot', undefined, '')).toBeNull();
    });
});

describe('schedule time display preference', () => {
    it('offers exactly the three documented options', () => {
        expect(SCHEDULE_TIME_DISPLAY_OPTIONS.map((option) => option.value))
            .toEqual(['none', 'time', 'timeslot']);
    });

    it('prefers a valid value from the user profile', () => {
        const storage = createStorage();
        storage.setItem(STORAGE_KEY, '"timeslot"');
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, 'time', true, storage)).toBe('time');
    });

    it('falls back to the local mirror', () => {
        const storage = createStorage();
        storage.setItem(STORAGE_KEY, '"timeslot"');
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, undefined, false, storage)).toBe('timeslot');
    });

    it('migrates the legacy boolean to "time" when set', () => {
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, null, true, createStorage())).toBe('time');
    });

    it('defaults to "none" without any stored value', () => {
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, undefined, false, createStorage())).toBe('none');
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, undefined, undefined, null)).toBe('none');
    });

    it('ignores unknown and unparsable values', () => {
        const storage = createStorage();
        storage.setItem(STORAGE_KEY, '"verbose"');
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, null, false, storage)).toBe('none');

        const broken = createStorage();
        broken.setItem(STORAGE_KEY, '{oops');
        expect(readScheduleTimeDisplayMode(STORAGE_KEY, null, true, broken)).toBe('time');
    });

    it('round-trips every mode', () => {
        for (const option of SCHEDULE_TIME_DISPLAY_OPTIONS) {
            const storage = createStorage();
            writeScheduleTimeDisplayMode(STORAGE_KEY, option.value, storage);
            expect(storage.values.get(STORAGE_KEY)).toBe(JSON.stringify(option.value));
            expect(readScheduleTimeDisplayMode(STORAGE_KEY, undefined, false, storage)).toBe(option.value);
        }
    });

    it('does not throw without storage', () => {
        expect(() => writeScheduleTimeDisplayMode(STORAGE_KEY, 'time', null)).not.toThrow();
    });
});
