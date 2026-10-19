/**
 * CuraFlow — Dienstbesetzung: Anzeige-Einstellungen
 *
 * Der Wochenplan bietet einen "Ansicht anpassen"-Dialog (Namensdarstellung,
 * Arbeitszeiten). Die Dienstbesetzung hatte nichts vergleichbares — hier
 * liegen die geteilten Regeln und die localStorage-Persistenz dafür.
 *
 * @module utils/serviceStaffingView
 */

import { splitDoctorName } from '@/utils/doctorSorting';
import type { Doctor, ShiftEntry, WorkplaceTimeslot } from '@/types';
import type { ScheduleNameMode } from '@/types/schedule';

export const SERVICE_STAFFING_NAME_MODE_KEY = 'radioplan_serviceStaffingNameMode';
export const SERVICE_STAFFING_SHOW_TIMES_KEY = 'radioplan_serviceStaffingShowTimes';

const DEFAULT_NAME_MODE: ScheduleNameMode = 'fullName';

const isNameMode = (value: unknown): value is ScheduleNameMode =>
    value === 'adaptive'
    || value === 'initials'
    || value === 'fullName'
    || value === 'lastName'
    || value === 'lastNameWithInitial';

/** Name eines Mitarbeiters so, wie ihn die Dienstbesetzung anzeigen soll. */
export const formatServiceStaffingName = (
    doctor: Pick<Doctor, 'name' | 'initials'> | null | undefined,
    mode: ScheduleNameMode,
): string => {
    if (!doctor) return '';
    const name = doctor.name || '';
    // Same short label the Wochenplan uses: stored initials, else first 3 chars.
    if (mode === 'initials') {
        return doctor.initials || name.substring(0, 3);
    }
    if (mode === 'lastName') {
        return splitDoctorName(name).lastName;
    }
    if (mode === 'lastNameWithInitial') {
        const { firstName, lastName } = splitDoctorName(name);
        if (firstName && lastName) return `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
        return name;
    }
    // 'adaptive' has no width to adapt to in a table cell — show the full name.
    return name;
};

/**
 * Arbeitszeit eines Eintrags als "07:00-15:00".
 *
 * Ein individuell gesetztes Start-/Ende des Eintrags gewinnt gegen die Zeiten
 * des Zeitfensters. Ohne beides (z. B. Frei/Urlaub) gibt es nichts anzuzeigen.
 */
export const formatServiceStaffingTimeRange = (
    shift: Pick<ShiftEntry, 'start_time' | 'end_time'> | null | undefined,
    timeslot: Pick<WorkplaceTimeslot, 'start_time' | 'end_time'> | null | undefined,
): string | null => {
    const startTime = shift?.start_time || timeslot?.start_time;
    const endTime = shift?.end_time || timeslot?.end_time;
    if (!startTime || !endTime) return null;
    return `${String(startTime).substring(0, 5)}-${String(endTime).substring(0, 5)}`;
};

/** Minimaler Storage-Vertrag — erlaubt Tests ohne DOM. */
export interface PreferenceStorage {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
}

const getDefaultStorage = (): PreferenceStorage | null => {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
};

export const readServiceStaffingNameMode = (
    storage: PreferenceStorage | null = getDefaultStorage(),
): ScheduleNameMode => {
    try {
        const stored: unknown = JSON.parse(storage?.getItem(SERVICE_STAFFING_NAME_MODE_KEY) ?? 'null');
        if (isNameMode(stored)) return stored;
    } catch {
        // Unlesbarer Wert — Default verwenden.
    }
    return DEFAULT_NAME_MODE;
};

export const writeServiceStaffingNameMode = (
    mode: ScheduleNameMode,
    storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
    try {
        storage?.setItem(SERVICE_STAFFING_NAME_MODE_KEY, JSON.stringify(mode));
    } catch {
        // Speichern ist optional; die Ansicht funktioniert auch ohne.
    }
};

export const readServiceStaffingShowTimes = (
    storage: PreferenceStorage | null = getDefaultStorage(),
): boolean => {
    try {
        return JSON.parse(storage?.getItem(SERVICE_STAFFING_SHOW_TIMES_KEY) ?? 'false') === true;
    } catch {
        return false;
    }
};

export const writeServiceStaffingShowTimes = (
    show: boolean,
    storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
    try {
        storage?.setItem(SERVICE_STAFFING_SHOW_TIMES_KEY, JSON.stringify(show));
    } catch {
        // siehe writeServiceStaffingNameMode
    }
};
