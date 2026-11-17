/**
 * CuraFlow — Anzeige der Arbeitszeit in Plan-Zellen
 *
 * Wochenplan und Dienstbesetzung bieten dieselbe Auswahl: keine Zeit, die
 * genaue Zeit (07:00-14:00) oder der Name des Zeitfensters (Früh). Hier liegen
 * die Optionen, die Auflösungsregel und die localStorage-Persistenz.
 *
 * @module utils/scheduleTimeDisplay
 */

import { isScheduleTimeDisplayMode, type ScheduleTimeDisplayMode } from '@/types/schedule';

export const SCHEDULE_TIME_DISPLAY_OPTIONS: ReadonlyArray<{ value: ScheduleTimeDisplayMode; label: string }> = [
    { value: 'none', label: 'Aus' },
    { value: 'time', label: 'Genaue Zeit' },
    { value: 'timeslot', label: 'Zeitfenster' },
];

/**
 * Label, das neben dem Namen steht.
 *
 * Fehlt die gewünschte Information, wird auf die jeweils andere zurückgefallen
 * — ein Eintrag ohne Zeitfenster zeigt so wenigstens die Uhrzeit und umgekehrt.
 */
export const resolveScheduleTimeLabel = (
    mode: ScheduleTimeDisplayMode,
    timeRange: string | null | undefined,
    timeslotLabel: string | null | undefined,
): string | null => {
    if (mode === 'none') return null;
    if (mode === 'timeslot') return timeslotLabel || timeRange || null;
    return timeRange || timeslotLabel || null;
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

/**
 * Liest die Anzeige-Einstellung.
 *
 * Reihenfolge wie bei den übrigen Anzeige-Einstellungen: Wert aus dem
 * Benutzerprofil, dann der lokale Spiegel, zuletzt der frühere
 * Boolean-Schalter (`true` bedeutete "genaue Zeit", `false` "aus").
 */
export const readScheduleTimeDisplayMode = (
    storageKey: string,
    userValue?: unknown,
    legacyFlag?: boolean | null,
    storage: PreferenceStorage | null = getDefaultStorage(),
): ScheduleTimeDisplayMode => {
    if (isScheduleTimeDisplayMode(userValue)) return userValue;

    try {
        const stored: unknown = JSON.parse(storage?.getItem(storageKey) ?? 'null');
        if (isScheduleTimeDisplayMode(stored)) return stored;
    } catch {
        // Unlesbarer Wert — Fallback unten.
    }

    return legacyFlag === true ? 'time' : 'none';
};

export const writeScheduleTimeDisplayMode = (
    storageKey: string,
    mode: ScheduleTimeDisplayMode,
    storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
    try {
        storage?.setItem(storageKey, JSON.stringify(mode));
    } catch {
        // Speichern ist optional; die Ansicht funktioniert auch ohne.
    }
};
