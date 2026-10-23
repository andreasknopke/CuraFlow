import { describe, expect, it } from 'vitest';

import {
    SERVICE_STAFFING_DETAIL_KEY,
    SERVICE_STAFFING_NAME_MODE_KEY,
    SERVICE_STAFFING_SHOW_TIMES_KEY,
    formatServiceStaffingName,
    formatServiceStaffingTimeRange,
    readServiceStaffingDetailMode,
    readServiceStaffingNameMode,
    resolveServiceStaffingDetail,
    writeServiceStaffingDetailMode,
    writeServiceStaffingNameMode,
} from '@/utils/serviceStaffingView';
import { SCHEDULE_TIME_DISPLAY_OPTIONS } from '@/utils/scheduleTimeDisplay';

const doctor = { name: 'Sandra Müller', initials: 'SMÜ' } as const;

const timeslot = { label: 'Früh', start_time: '07:00:00', end_time: '14:00:00' } as const;

describe('formatServiceStaffingName', () => {
    it('shows the full name by default', () => {
        expect(formatServiceStaffingName(doctor, 'fullName')).toBe('Sandra Müller');
    });

    it('shows only the surname', () => {
        expect(formatServiceStaffingName(doctor, 'lastName')).toBe('Müller');
    });

    it('shows the surname with the first-name initial', () => {
        expect(formatServiceStaffingName(doctor, 'lastNameWithInitial')).toBe('S. Müller');
    });

    it('uses the stored initials in initials mode', () => {
        expect(formatServiceStaffingName(doctor, 'initials')).toBe('SMÜ');
    });

    it('falls back to the first three characters when no initials are stored', () => {
        expect(formatServiceStaffingName({ name: 'Sandra Müller' }, 'initials')).toBe('San');
    });

    it('treats adaptive like the full name', () => {
        expect(formatServiceStaffingName(doctor, 'adaptive')).toBe('Sandra Müller');
    });

    it('returns an empty string without a doctor', () => {
        expect(formatServiceStaffingName(null, 'fullName')).toBe('');
    });
});

describe('formatServiceStaffingTimeRange', () => {
    it('uses the timeslot window when the shift has no custom times', () => {
        expect(formatServiceStaffingTimeRange(
            { start_time: null, end_time: null },
            { start_time: '07:00:00', end_time: '14:00:00' },
        )).toBe('07:00-14:00');
    });

    it('prefers the shift custom times over the timeslot', () => {
        expect(formatServiceStaffingTimeRange(
            { start_time: '08:00', end_time: '15:30' },
            { start_time: '07:00:00', end_time: '14:00:00' },
        )).toBe('08:00-15:30');
    });

    it('returns null when nothing is known (e.g. Frei/Urlaub)', () => {
        expect(formatServiceStaffingTimeRange({ start_time: null, end_time: null }, null)).toBeNull();
        expect(formatServiceStaffingTimeRange(null, undefined)).toBeNull();
    });
});

describe('resolveServiceStaffingDetail', () => {
    it('shows nothing in mode "none"', () => {
        expect(resolveServiceStaffingDetail('none', null, timeslot)).toBe('');
    });

    it('shows the exact window in mode "time"', () => {
        expect(resolveServiceStaffingDetail('time', null, timeslot)).toBe('07:00-14:00');
    });

    it('shows the slot label in mode "timeslot"', () => {
        expect(resolveServiceStaffingDetail('timeslot', null, timeslot)).toBe('Früh');
    });

    it('uses a custom shift window in mode "time"', () => {
        expect(resolveServiceStaffingDetail(
            'time',
            { start_time: '08:30', end_time: '15:00' },
            timeslot,
        )).toBe('08:30-15:00');
    });

    it('falls back to the slot label when no window is known', () => {
        expect(resolveServiceStaffingDetail('time', { start_time: null, end_time: null }, null)).toBe('');
        expect(resolveServiceStaffingDetail('time', null, { label: 'Spät', start_time: '', end_time: '' })).toBe('Spät');
    });
});

describe('service staffing view preferences', () => {
    const createStorage = () => {
        const values = new Map<string, string>();
        return {
            values,
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => { values.set(key, value); },
        };
    };

    it('defaults to full names and no detail', () => {
        const storage = createStorage();
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
        expect(readServiceStaffingDetailMode(storage)).toBe('none');
    });

    it('round-trips the name mode', () => {
        const storage = createStorage();
        writeServiceStaffingNameMode('lastName', storage);
        expect(readServiceStaffingNameMode(storage)).toBe('lastName');
        expect(storage.values.get(SERVICE_STAFFING_NAME_MODE_KEY)).toBe('"lastName"');
    });

    it('round-trips every detail mode', () => {
        for (const option of SCHEDULE_TIME_DISPLAY_OPTIONS) {
            const storage = createStorage();
            writeServiceStaffingDetailMode(option.value, storage);
            expect(readServiceStaffingDetailMode(storage)).toBe(option.value);
            expect(storage.values.get(SERVICE_STAFFING_DETAIL_KEY)).toBe(JSON.stringify(option.value));
        }
    });

    it('migrates the legacy show-times flag to the exact time', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_SHOW_TIMES_KEY, 'true');
        expect(readServiceStaffingDetailMode(storage)).toBe('time');
    });

    it('prefers the new key over the legacy flag', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_SHOW_TIMES_KEY, 'true');
        storage.setItem(SERVICE_STAFFING_DETAIL_KEY, '"timeslot"');
        expect(readServiceStaffingDetailMode(storage)).toBe('timeslot');
    });

    it('ignores unknown stored values', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_NAME_MODE_KEY, '"gigantic"');
        storage.setItem(SERVICE_STAFFING_DETAIL_KEY, '"verbose"');
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
        expect(readServiceStaffingDetailMode(storage)).toBe('none');
    });

    it('ignores unparsable storage values', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_NAME_MODE_KEY, '{oops');
        storage.setItem(SERVICE_STAFFING_DETAIL_KEY, '{oops');
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
        expect(readServiceStaffingDetailMode(storage)).toBe('none');
    });

    it('falls back to defaults without any storage', () => {
        expect(readServiceStaffingNameMode(null)).toBe('fullName');
        expect(readServiceStaffingDetailMode(null)).toBe('none');
        expect(() => writeServiceStaffingNameMode('initials', null)).not.toThrow();
        expect(() => writeServiceStaffingDetailMode('time', null)).not.toThrow();
    });
});
