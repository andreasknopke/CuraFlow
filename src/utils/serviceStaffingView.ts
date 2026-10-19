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
export const SERVICE_STAFFING_DETAIL_KEY = 'radioplan_serviceStaffingDetail';
/** Vorgänger-Schalter (Boolean) — wird beim Lesen migriert. */
export const SERVICE_STAFFING_SHOW_TIMES_KEY = 'radioplan_serviceStaffingShowTimes';

const DEFAULT_NAME_MODE: ScheduleNameMode = 'fullName';

/**
 * Zusatzinfo am Namen:
 * - `none`     — nur der Name (Standard),
 * - `time`     — die genaue Arbeitszeit (07:00-14:00),
 * - `timeslot` — der Name des Zeitfensters (Früh).
 */
export type ServiceStaffingDetailMode = 'none' | 'time' | 'timeslot';

const DEFAULT_DETAIL_MODE: ServiceStaffingDetailMode = 'none';

export const SERVICE_STAFFING_DETAIL_OPTIONS: ReadonlyArray<{ value: ServiceStaffingDetailMode; label: string }> = [
    { value: 'none', label: 'Aus' },
    { value: 'time', label: 'Genaue Zeit' },
    { value: 'timeslot', label: 'Zeitfenster' },
];

const isDetailMode = (value: unknown): value is ServiceStaffingDetailMode =>
    value === 'none' || value === 'time' || value === 'timeslot';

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

/**
 * Zusatzinfo, die neben dem Namen steht — abhängig von der Anzeige-Einstellung.
 * Fällt auf den Zeitfenster-Namen zurück, wenn keine Uhrzeit bekannt ist
 * (z. B. bei Einträgen ohne Zeitfenster).
 */
export const resolveServiceStaffingDetail = (
    mode: ServiceStaffingDetailMode,
    shift: Pick<ShiftEntry, 'start_time' | 'end_time'> | null | undefined,
    timeslot: Pick<WorkplaceTimeslot, 'label' | 'start_time' | 'end_time'> | null | undefined,
): string => {
    if (mode === 'none') return '';

    const timeslotLabel = timeslot?.label
        || formatServiceStaffingTimeRange(null, timeslot)
        || '';

    if (mode === 'timeslot') return timeslotLabel;
    return formatServiceStaffingTimeRange(shift, timeslot) || timeslotLabel;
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

export const readServiceStaffingDetailMode = (
    storage: PreferenceStorage | null = getDefaultStorage(),
): ServiceStaffingDetailMode => {
    try {
        const stored: unknown = JSON.parse(storage?.getItem(SERVICE_STAFFING_DETAIL_KEY) ?? 'null');
        if (isDetailMode(stored)) return stored;

        // Migration: der frühere Boolean-Schalter zeigte die genaue Zeit.
        const legacy: unknown = JSON.parse(storage?.getItem(SERVICE_STAFFING_SHOW_TIMES_KEY) ?? 'null');
        if (legacy === true) return 'time';
    } catch {
        // Unlesbarer Wert — Default verwenden.
    }
    return DEFAULT_DETAIL_MODE;
};

export const writeServiceStaffingDetailMode = (
    mode: ServiceStaffingDetailMode,
    storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
    try {
        storage?.setItem(SERVICE_STAFFING_DETAIL_KEY, JSON.stringify(mode));
    } catch {
        // siehe writeServiceStaffingNameMode
    }
};
