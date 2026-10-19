import { describe, expect, it } from 'vitest';

import {
    SERVICE_STAFFING_NAME_MODE_KEY,
    SERVICE_STAFFING_SHOW_TIMES_KEY,
    formatServiceStaffingName,
    formatServiceStaffingTimeRange,
    readServiceStaffingNameMode,
    readServiceStaffingShowTimes,
    writeServiceStaffingNameMode,
    writeServiceStaffingShowTimes,
} from '@/utils/serviceStaffingView';

const doctor = { name: 'Sandra Müller', initials: 'SMÜ' } as const;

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

describe('service staffing view preferences', () => {
    const createStorage = () => {
        const values = new Map<string, string>();
        return {
            values,
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => { values.set(key, value); },
        };
    };

    it('defaults to full names without work times', () => {
        const storage = createStorage();
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
        expect(readServiceStaffingShowTimes(storage)).toBe(false);
    });

    it('round-trips the name mode', () => {
        const storage = createStorage();
        writeServiceStaffingNameMode('lastName', storage);
        expect(readServiceStaffingNameMode(storage)).toBe('lastName');
        expect(storage.values.get(SERVICE_STAFFING_NAME_MODE_KEY)).toBe('"lastName"');
    });

    it('round-trips the show-times flag', () => {
        const storage = createStorage();
        writeServiceStaffingShowTimes(true, storage);
        expect(readServiceStaffingShowTimes(storage)).toBe(true);
        expect(storage.values.get(SERVICE_STAFFING_SHOW_TIMES_KEY)).toBe('true');
    });

    it('ignores unknown stored name modes', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_NAME_MODE_KEY, '"gigantic"');
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
    });

    it('ignores unparsable storage values', () => {
        const storage = createStorage();
        storage.setItem(SERVICE_STAFFING_NAME_MODE_KEY, '{oops');
        storage.setItem(SERVICE_STAFFING_SHOW_TIMES_KEY, '{oops');
        expect(readServiceStaffingNameMode(storage)).toBe('fullName');
        expect(readServiceStaffingShowTimes(storage)).toBe(false);
    });

    it('falls back to defaults without any storage', () => {
        expect(readServiceStaffingNameMode(null)).toBe('fullName');
        expect(readServiceStaffingShowTimes(null)).toBe(false);
        expect(() => writeServiceStaffingNameMode('initials', null)).not.toThrow();
    });
});
