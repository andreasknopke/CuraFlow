/**
 * CuraFlow — Plan als PDF exportieren
 *
 * Zeichnet die Planmatrix direkt aus den Daten statt die Bildschirmansicht
 * abzufotografieren. Dadurch entstehen echte Seitenumbrüche, eine auf jeder
 * Seite wiederholte Kopfzeile, Seitenzahlen und eine skalierte Spaltenbreite.
 *
 * Die reine Layout-Logik (Seitenumbruch, Spaltenbreiten, Formatierung) liegt in
 * `src/utils/planPdfLayout.ts` und ist dort ohne jsPDF testbar.
 *
 * @module components/schedule/planPdf
 */

import { jsPDF } from 'jspdf';

import {
    PDF_CELL_PADDING_X,
    PDF_CELL_PADDING_Y,
    PDF_FOOTER_HEIGHT,
    PDF_LINE_HEIGHT,
    PDF_MARGIN,
    distributeColumnWidths,
    formatLegendText,
    formatPageLabel,
    formatPrintTimestamp,
    hexToRgb,
    paginateRows,
} from '@/utils/planPdfLayout';

export interface PlanPdfRow {
    /** Erste Spalte (Zeilenbeschriftung). */
    label: string;
    /** Ein Eintrag pro Datenspalte; Zeilenumbrüche erzeugen gestapelte Namen. */
    cells: string[];
}

export interface PlanPdfSection {
    title: string;
    rows: PlanPdfRow[];
    /** Hintergrund der Abschnittszeile (z. B. '#dbeafe'). */
    headerColor?: string | null;
    /** Textfarbe der Abschnittszeile (z. B. '#1e3a8a'). */
    textColor?: string | null;
}

export interface PlanPdfModel {
    title: string;
    subtitle?: string | null;
    /** Kopfzelle der Label-Spalte, z. B. "Position / Datum". */
    labelHeader: string;
    /** Spaltenüberschriften (Tage bzw. Dienste). */
    columns: string[];
    sections: PlanPdfSection[];
    /**
     * Kürzel-Erläuterungen, z. B. `["RFr = Röntgen Früh", "U = Urlaub"]`.
     * Wird unter dem Untertitel auf jeder Seite gesetzt; nur nötig, wenn in
     * den Zellen Kürzel stehen.
     */
    legend?: string[];
}

export interface PlanPdfOptions {
    fileName: string;
    orientation?: 'portrait' | 'landscape';
    format?: 'a4' | 'a3';
    /** Zeitpunkt für den „Stand"-Vermerk (Tests/Determinismus). */
    timestamp?: Date;
}

const TITLE_FONT_SIZE = 14;
const SUBTITLE_FONT_SIZE = 8.5;
const HEADER_FONT_SIZE = 7.5;
const BODY_FONT_SIZE = 7.5;
const LABEL_FONT_SIZE = 7.5;
const LEGEND_FONT_SIZE = 6.5;
const LEGEND_LINE_HEIGHT = 8;

type Entry =
    | { kind: 'section'; height: number; section: PlanPdfSection }
    | { kind: 'row'; height: number; label: string; cells: string[]; rowLines: string[][] };

const splitCell = (doc: jsPDF, text: string, width: number): string[] => {
    const normalized = String(text ?? '');
    if (!normalized) return [];
    const lines: unknown = doc.splitTextToSize(normalized, Math.max(8, width - (PDF_CELL_PADDING_X * 2)));
    return Array.isArray(lines) ? lines.map((line) => String(line)) : [String(lines)];
};

/** Höhe einer Datenzeile aus der Anzahl der Zeilen pro Zelle. */
const rowHeightFor = (doc: jsPDF, cells: string[], columnWidths: number[]): { height: number; rowLines: string[][] } => {
    let maxLines = 1;
    const rowLines = cells.map((cell, index) => {
        const lines = splitCell(doc, cell, columnWidths[index] ?? 0);
        maxLines = Math.max(maxLines, lines.length);
        return lines;
    });
    const height = (Math.max(1, maxLines) * PDF_LINE_HEIGHT) + (PDF_CELL_PADDING_Y * 2);
    return { height, rowLines };
};

const buildDoc = (options: PlanPdfOptions): jsPDF => new jsPDF({
    orientation: options.orientation ?? 'landscape',
    unit: 'pt',
    format: options.format ?? 'a4',
    compress: true,
});

/**
 * Erzeugt das PDF-Dokument. Getrennt vom Speichern, damit Tests und eine
 * spätere E-Mail-Anbindung dasselbe Ergebnis nutzen können.
 */
export const buildPlanPdf = (model: PlanPdfModel, options: PlanPdfOptions): jsPDF => {
    const doc = buildDoc(options);
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const timestamp = formatPrintTimestamp(options.timestamp ?? new Date());

    const tableWidth = pageWidth - (PDF_MARGIN * 2);
    const labelWidth = Math.min(170, Math.max(80, tableWidth * 0.16));
    const columnWidths = distributeColumnWidths(tableWidth, labelWidth, model.columns.length);

    // Kopfzeile (Spaltentitel): Höhe aus den umgebrochenen Titeln.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(HEADER_FONT_SIZE);
    const headerLines = model.columns.map((title, index) =>
        splitCell(doc, title, columnWidths[index] ?? 0));
    const headerLineCount = Math.max(1, ...headerLines.map((lines) => lines.length));
    const headerHeight = (headerLineCount * PDF_LINE_HEIGHT) + (PDF_CELL_PADDING_Y * 2);

    // Einträge (Abschnittszeilen + Datenzeilen) für den Seitenumbruch vorbereiten.
    const entries: Entry[] = [];
    for (const section of model.sections) {
        if (section.rows.length === 0) continue;
        entries.push({ kind: 'section', height: 18, section });
        for (const row of section.rows) {
            const { height, rowLines } = rowHeightFor(doc, row.cells, columnWidths);
            entries.push({ kind: 'row', height, label: row.label, cells: row.cells, rowLines });
        }
    }

    // Legende (nur bei Kürzel-Export): als umbrochene Zeile unter dem
    // Untertitel. Ihre Höhe verschiebt den Tabellenkopf nach unten.
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(LEGEND_FONT_SIZE);
    const legendText = formatLegendText(model.legend);
    const legendLines = legendText ? splitCell(doc, legendText, tableWidth) : [];
    const legendGap = legendLines.length > 0 ? (legendLines.length * LEGEND_LINE_HEIGHT) + 2 : 0;

    const topOffset = PDF_MARGIN + 34 + legendGap; // Titel + Untertitel + Legende
    const availableHeight = pageHeight - topOffset - headerHeight - PDF_FOOTER_HEIGHT - PDF_MARGIN;
    const pages = paginateRows(entries.map((entry) => entry.height), availableHeight);
    const drawTableHeader = (y: number): number => {
        // jsPDF emits the text colour as the non-stroking colour (`rg`), which
        // is also used as the fill colour. A cell filled after a text draw would
        // therefore be painted in the text colour (dark on dark). Fill all cells
        // first, then draw the labels on top.
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);

        doc.rect(PDF_MARGIN, y, labelWidth, headerHeight, 'FD');

        let x = PDF_MARGIN + labelWidth;
        headerLines.forEach((_lines, index) => {
            const width = columnWidths[index] ?? 0;
            doc.rect(x, y, width, headerHeight, 'FD');
            x += width;
        });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(HEADER_FONT_SIZE);
        doc.setTextColor(51, 65, 85);

        doc.text(splitCell(doc, model.labelHeader, labelWidth), PDF_MARGIN + PDF_CELL_PADDING_X, y + PDF_CELL_PADDING_Y, { baseline: 'top' });

        x = PDF_MARGIN + labelWidth;
        headerLines.forEach((lines, index) => {
            const width = columnWidths[index] ?? 0;
            doc.text(lines, x + PDF_CELL_PADDING_X, y + PDF_CELL_PADDING_Y, { baseline: 'top' });
            x += width;
        });

        return y + headerHeight;
    };

    pages.forEach((pageRows, pageIndex) => {
        if (pageIndex > 0) doc.addPage();

        // Kopf: Titel + Zeitraum + Stand
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(TITLE_FONT_SIZE);
        doc.setTextColor(15, 23, 42);
        doc.text(model.title, PDF_MARGIN, PDF_MARGIN + 6, { baseline: 'top' });

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(SUBTITLE_FONT_SIZE);
        doc.setTextColor(100, 116, 139);
        const subtitleParts: string[] = [];
        if (model.subtitle) subtitleParts.push(model.subtitle);
        subtitleParts.push(`Stand: ${timestamp}`);
        doc.text(subtitleParts.join(' · '), PDF_MARGIN, PDF_MARGIN + 22, { baseline: 'top' });

        if (legendLines.length > 0) {
            doc.setFontSize(LEGEND_FONT_SIZE);
            doc.text(legendLines, PDF_MARGIN, PDF_MARGIN + 32, { baseline: 'top' });
        }

        let y = drawTableHeader(topOffset);

        for (const rowIndex of pageRows) {
            const entry = entries[rowIndex];
            if (!entry) continue;

            if (entry.kind === 'section') {
                const fill = hexToRgb(entry.section.headerColor, [226, 232, 240]);
                const text = hexToRgb(entry.section.textColor, [30, 41, 59]);
                doc.setFillColor(fill[0], fill[1], fill[2]);
                doc.setTextColor(text[0], text[1], text[2]);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(HEADER_FONT_SIZE + 0.5);
                doc.rect(PDF_MARGIN, y, tableWidth, entry.height, 'F');
                doc.text(entry.section.title.toUpperCase(), PDF_MARGIN + PDF_CELL_PADDING_X, y + (entry.height / 2), { baseline: 'middle' });
                y += entry.height;
                continue;
            }

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(LABEL_FONT_SIZE);
            doc.setTextColor(51, 65, 85);
            doc.setDrawColor(226, 232, 240);
            doc.rect(PDF_MARGIN, y, labelWidth, entry.height, 'S');
            doc.text(
                splitCell(doc, entry.label, labelWidth),
                PDF_MARGIN + PDF_CELL_PADDING_X,
                y + PDF_CELL_PADDING_Y,
                { baseline: 'top' },
            );

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(BODY_FONT_SIZE);
            doc.setTextColor(15, 23, 42);

            let x = PDF_MARGIN + labelWidth;
            columnWidths.forEach((width, colIndex) => {
                doc.setDrawColor(226, 232, 240);
                doc.rect(x, y, width, entry.height, 'S');
                const lines = entry.rowLines[colIndex] ?? [];
                if (lines.length > 0) {
                    doc.text(lines, x + PDF_CELL_PADDING_X, y + PDF_CELL_PADDING_Y, { baseline: 'top' });
                }
                x += width;
            });

            y += entry.height;
        }
    });

    // Fußzeile auf jeder Seite nachziehen (Seitenzahl ist erst am Ende bekannt).
    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
        doc.setPage(page);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text(formatPageLabel(page, totalPages), pageWidth - PDF_MARGIN, pageHeight - PDF_MARGIN + 6, { align: 'right', baseline: 'top' });
        doc.text(model.title, PDF_MARGIN, pageHeight - PDF_MARGIN + 6, { baseline: 'top' });
    }

    return doc;
};

/** Erzeugt das PDF und startet den Download. */
export const savePlanPdf = (model: PlanPdfModel, options: PlanPdfOptions): void => {
    const doc = buildPlanPdf(model, options);
    doc.save(options.fileName);
};
