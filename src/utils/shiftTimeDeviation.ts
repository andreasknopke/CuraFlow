/**
 * CuraFlow — individuell geänderte Arbeitszeiten eines Eintrags
 *
 * Ein Dienst bringt sein Zeitfenster mit (WorkplaceTimeslot). Ändert der Planer
 * die Zeiten für *einen* Mitarbeiter — statt 7–14 Uhr eben 8–15 Uhr —, sieht man
 * dem Chip das nicht an: die Uhrzeit steht in derselben grauen Schrift wie die
 * Standardzeit. Genau diese Abweichung muss sofort ins Auge fallen, sonst
 * übersieht man sie beim Prüfen des Plans.
 *
 * Hier liegt nur die Entscheidung "weicht ab?" plus das Vergleichsformat. Die
 * Ansichten setzen daraus die rote Darstellung; welches Fenster als Standard
 * gilt, bestimmen sie selbst (im Wochenplan FTE-skaliert, im Mitarbeiterplan das
 * Zeitfenster des Arbeitsplatzes).
 *
 * @module utils/shiftTimeDeviation
 */

import { formatCompactTimeRange } from '@/utils/timeRange';

/** Ein Eintrag mit optional eigenen Start-/Endzeiten. */
export interface TimedEntryLike {
    start_time?: string | null;
    end_time?: string | null;
}

/** Das Fenster, gegen das verglichen wird (Zeitfenster des Arbeitsplatzes). */
export interface ReferenceWindowLike {
    start_time?: string | null;
    end_time?: string | null;
}

export interface ShiftTimeDeviation {
    /** True when the entry carries its own window that differs from the standard. */
    isDeviation: boolean;
    /** The standard window as compact label ("7-14"), or null when unknown. */
    standardLabel: string | null;
}

/** Compact label of a reference window, or null when it is incomplete. */
export const getReferenceWindowLabel = (
    window: ReferenceWindowLike | null | undefined,
): string | null => {
    if (!window?.start_time || !window?.end_time) return null;
    const label = formatCompactTimeRange(window.start_time, window.end_time);
    return label || null;
};

/**
 * Compare an entry's own times with the standard window.
 *
 * Only an entry that actually stores both times can deviate — without them the
 * chip shows the standard window anyway. A stored window equal to the standard
 * is not a deviation: the dialog writes the times back after an explicit pick,
 * and flagging that would make every second chip red.
 */
export const resolveShiftTimeDeviation = (
    entry: TimedEntryLike | null | undefined,
    referenceWindow: ReferenceWindowLike | null | undefined,
): ShiftTimeDeviation => {
    const standardLabel = getReferenceWindowLabel(referenceWindow);
    if (!entry?.start_time || !entry?.end_time || !standardLabel) {
        return { isDeviation: false, standardLabel };
    }

    const entryLabel = formatCompactTimeRange(entry.start_time, entry.end_time);
    if (!entryLabel) return { isDeviation: false, standardLabel };

    return { isDeviation: entryLabel !== standardLabel, standardLabel };
};

/** Hover text for a flagged time: "Abweichend von 7-14". */
export const getShiftTimeDeviationTitle = (
    standardLabel: string | null,
): string | null => (standardLabel ? `Abweichend von ${standardLabel}` : 'Abweichende Arbeitszeit');
