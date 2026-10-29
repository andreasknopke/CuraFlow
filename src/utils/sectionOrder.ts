/**
 * CuraFlow — Reihenfolge der Plan-Panels
 *
 * Die Panel-Konfiguration speichert nur die Reihenfolge der Bereiche, die sie
 * kennt. Neue Bereiche (z. B. eine frisch angelegte Kategorie) fehlen dort und
 * müssen einsortiert werden, ohne die gespeicherte Reihenfolge zu zerstören.
 *
 * @module utils/sectionOrder
 */

export interface OrderedSectionLike {
    title: string;
}

export const SECTION_ANCHOR_TITLE = 'Sonstiges';

/**
 * Sortiert `sections` nach `preferredOrder`.
 *
 * - Bereiche aus `preferredOrder` stehen in genau dieser Reihenfolge.
 * - Unbekannte Bereiche werden vor `anchorTitle` einsortiert (falls vorhanden),
 *   sonst angehängt — so bleibt z. B. „Sonstiges" hinten.
 * - Titel aus `preferredOrder`, die es nicht (mehr) gibt, werden ignoriert.
 *
 * `getTitle` hält die Funktion unabhängig von der Datenform: der Plan nutzt
 * `title`, die Panel-Konfiguration `defaultName`.
 */
export const orderSections = <T>(
    sections: T[],
    preferredOrder: string[],
    getTitle: (section: T) => string,
    anchorTitle: string = SECTION_ANCHOR_TITLE,
): T[] => {
    const result: T[] = [];

    for (const title of preferredOrder) {
        const section = sections.find((entry) => getTitle(entry) === title);
        if (section !== undefined && !result.includes(section)) result.push(section);
    }

    for (const section of sections) {
        if (result.includes(section)) continue;

        const anchorIndex = result.findIndex((entry) => getTitle(entry) === anchorTitle);
        if (anchorIndex >= 0) {
            result.splice(anchorIndex, 0, section);
        } else {
            result.push(section);
        }
    }

    return result;
};

/**
 * Hängt einen Bereich ans Ende der Liste.
 *
 * Der „Verfügbar"-Bereich (Anwesenheiten) haftet am unteren Rand und muss dafür
 * der letzte Bereich sein — sonst würde er die folgenden Bereiche überdecken.
 * Die konfigurierte Reihenfolge der übrigen Bereiche bleibt erhalten.
 */
export const moveSectionToEnd = <T>(
    sections: T[],
    title: string,
    getTitle: (section: T) => string,
): T[] => {
    const index = sections.findIndex((section) => getTitle(section) === title);
    if (index < 0 || index === sections.length - 1) return sections;

    const result = [...sections];
    const [section] = result.splice(index, 1);
    result.push(section);
    return result;
};

/**
 * Der „Verfügbar"-Bereich (Anwesenheiten) haftet am unteren Rand — aber nur,
 * wenn er tatsächlich der letzte Bereich ist. Sonst würde er die folgenden
 * Bereiche überdecken, sobald er in der Panel-Konfiguration nach oben wandert.
 */
export const isStickySectionAt = (
    sections: Array<OrderedSectionLike & { title: string }>,
    index: number,
    stickyTitle: string,
): boolean => sections[index]?.title === stickyTitle && index === sections.length - 1;
