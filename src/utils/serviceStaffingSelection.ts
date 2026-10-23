/**
 * CuraFlow — Dienstbesetzung: Aktion einer Einzel-Auswahl
 *
 * Die Einzelbesetzung kannte bisher nur "überschreiben": Der leere Eintrag
 * hieß im Dropdown `-` und ein Klick auf die bereits eingetragene Person war
 * ein No-op. Damit war Entfernen praktisch nicht auffindbar.
 *
 * @module utils/serviceStaffingSelection
 */

export type SingleSelectAction = 'remove' | 'assign';

/** Wert des "niemand zugewiesen"-Eintrags im Dropdown. */
export const UNASSIGNED_SELECTION = 'unassigned';

/**
 * Entscheidet, was ein Klick auf einen Dropdown-Eintrag in einer Zelle mit
 * Einzelbesetzung auslöst.
 *
 * - der Entfernen-Eintrag entfernt,
 * - ein Klick auf die bereits eingetragene Person entfernt ebenfalls
 *   (gleiches Umschalt-Verhalten wie die Checkboxen in der Mehrfachbesetzung),
 * - jede andere Person wird eingetragen bzw. ersetzt.
 */
export const resolveSingleSelectAction = (
    selection: string,
    assignedDoctorId: string | null | undefined,
): SingleSelectAction => {
    if (selection === UNASSIGNED_SELECTION) return 'remove';
    if (assignedDoctorId && selection === assignedDoctorId) return 'remove';
    return 'assign';
};
