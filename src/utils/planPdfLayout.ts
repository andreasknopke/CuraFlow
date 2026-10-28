/**
 * CuraFlow — Layout-Helfer für den Plan-PDF-Export
 *
 * Der PDF-Export zeichnet die Planmatrix direkt aus den Daten (kein Screenshot):
 * wiederholte Tabellenkopfzeile, automatischer Seitenumbruch, Seitenzahlen.
 * Diese Funktionen sind rein und ohne jsPDF/DOM testbar; die Zeichenlogik liegt
 * in `src/components/schedule/planPdf.ts`.
 *
 * @module utils/planPdfLayout
 */

export const PDF_MARGIN = 28;
export const PDF_FOOTER_HEIGHT = 22;
export const PDF_HEADER_HEIGHT = 20;
export const PDF_SECTION_HEIGHT = 18;
export const PDF_LINE_HEIGHT = 9;
export const PDF_CELL_PADDING_Y = 4;
export const PDF_CELL_PADDING_X = 3;
export const PDF_MIN_COLUMN_WIDTH = 26;

/**
 * Verteilt den verfügbaren Platz auf die Tagesspalten.
 *
 * Die Label-Spalte ist fix, der Rest wird gleichmäßig verteilt. Reicht der
 * Platz nicht für `minColumnWidth`, wird der Minimalwert verwendet — dann läuft
 * der Plan bewusst über den Rand hinaus, statt Spalten unlesbar zu quetschen.
 */
export const distributeColumnWidths = (
    availableWidth: number,
    labelWidth: number,
    columnCount: number,
    minColumnWidth: number = PDF_MIN_COLUMN_WIDTH,
): number[] => {
    if (columnCount <= 0) return [];
    const remaining = availableWidth - labelWidth;
    const width = Math.max(minColumnWidth, remaining / columnCount);
    return Array.from({ length: columnCount }, () => width);
};

/**
 * Teilt Zeilen in Seiten.
 *
 * Jede Seite nimmt so viele Zeilen wie möglich auf. Eine Zeile, die höher ist
 * als der verfügbare Platz, bekommt trotzdem eine eigene Seite (statt in einer
 * Endlosschleife zu hängen) und wird dort beschnitten.
 *
 * @param rowHeights Höhe jeder Zeile in Punkten.
 * @param availableHeight Höhe des Tabellenbereichs einer Seite.
 * @returns Indizes der Zeilen je Seite; mindestens eine (leere) Seite.
 */
export const paginateRows = (rowHeights: number[], availableHeight: number): number[][] => {
    if (rowHeights.length === 0) return [[]];

    const pages: number[][] = [];
    let current: number[] = [];
    let used = 0;

    rowHeights.forEach((height, index) => {
        const safeHeight = Math.max(0, height);
        if (current.length > 0 && used + safeHeight > availableHeight) {
            pages.push(current);
            current = [];
            used = 0;
        }
        current.push(index);
        used += safeHeight;
    });

    if (current.length > 0) pages.push(current);
    return pages.length > 0 ? pages : [[]];
};

/** Fußzeilentext: „Seite 1 von 3". */
export const formatPageLabel = (currentPage: number, totalPages: number): string =>
    `Seite ${currentPage} von ${totalPages}`;

/**
 * Legendentext unter dem Titel, z. B. „Legende: RFr = Röntgen Früh · U = Urlaub".
 *
 * Eine Zeile statt einer Tabelle: die Legende ist nur bei Kürzel-Export nötig
 * und soll den Tabellenkopf nicht auf jede Seite verschieben. Leere Liste
 * ergibt einen leeren String, damit das PDF gar nichts zeichnet.
 */
export const formatLegendText = (entries: readonly string[] | null | undefined): string => {
    const cleaned = (entries ?? []).map((entry) => String(entry ?? '').trim()).filter(Boolean);
    return cleaned.length > 0 ? `Legende: ${cleaned.join(' · ')}` : '';
};

/** Datum + Uhrzeit für den „Stand"-Vermerk im Druckkopf. */
export const formatPrintTimestamp = (date: Date = new Date()): string => {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** '#rrggbb' → [r, g, b] für jsPDF; unbekannte Werte fallen auf Grau zurück. */
export const hexToRgb = (hex: string | null | undefined, fallback: [number, number, number] = [241, 245, 249]): [number, number, number] => {
    if (!hex) return fallback;
    const clean = hex.replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ];
};
