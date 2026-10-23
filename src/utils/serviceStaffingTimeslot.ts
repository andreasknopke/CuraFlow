/**
 * CuraFlow — Dienstbesetzung: Zeitfenster-Auswahl beim Einteilen
 *
 * Der Wochenplan fragt beim Ziehen auf einen Dienst mit mehreren
 * Arbeitszeitfenstern, welches Fenster gelten soll. Die Dienstbesetzung muss
 * dasselbe tun — sonst entstehen Einträge ohne Zeitfenster, die weder
 * Überlappungen korrekt prüfen noch im Plan das richtige Fenster zeigen.
 *
 * @module utils/serviceStaffingTimeslot
 */

export type TimeslotPromptKind =
    /** Neuer Eintrag ohne Zeitfenster nötig (bestehender Eintrag / Dienst ohne Slots). */
    | 'none'
    /** Genau ein Zeitfenster: ohne Rückfrage übernehmen. */
    | 'preset'
    /** Mehrere Zeitfenster: Auswahl anbieten. */
    | 'ask';

export interface TimeslotPromptDecision {
    kind: TimeslotPromptKind;
    timeslotId: string | null;
}

/**
 * Entscheidet, ob vor dem Anlegen eines Dienst-Eintrags ein Zeitfenster
 * abgefragt wird.
 *
 * @param isCreate  true, wenn ein neuer Eintrag entsteht (bestehende Einträge
 *                  behalten ihr Zeitfenster).
 * @param timeslots Zeitfenster des Ziel-Arbeitsplatzes in Anzeigereihenfolge.
 */
export const decideTimeslotPrompt = (
    isCreate: boolean,
    timeslots: Array<{ id: string }> = [],
): TimeslotPromptDecision => {
    if (!isCreate || timeslots.length === 0) {
        return { kind: 'none', timeslotId: null };
    }

    if (timeslots.length === 1) {
        return { kind: 'preset', timeslotId: timeslots[0].id };
    }

    return { kind: 'ask', timeslotId: null };
};
