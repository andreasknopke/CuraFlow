import { describe, expect, it } from 'vitest';

import {
    PDF_MIN_COLUMN_WIDTH,
    distributeColumnWidths,
    formatLegendText,
    formatPageLabel,
    formatPrintTimestamp,
    hexToRgb,
    paginateRows,
} from '@/utils/planPdfLayout';

describe('distributeColumnWidths', () => {
    it('splits the remaining width evenly across the day columns', () => {
        expect(distributeColumnWidths(1000, 200, 4)).toEqual([200, 200, 200, 200]);
    });

    it('never goes below the minimum column width', () => {
        expect(distributeColumnWidths(300, 200, 10)).toEqual(Array.from({ length: 10 }, () => PDF_MIN_COLUMN_WIDTH));
    });

    it('returns no widths without columns', () => {
        expect(distributeColumnWidths(1000, 200, 0)).toEqual([]);
    });
});

describe('paginateRows', () => {
    it('fits everything on one page when it is short enough', () => {
        expect(paginateRows([20, 20, 20], 100)).toEqual([[0, 1, 2]]);
    });

    it('starts a new page before a row that would overflow', () => {
        expect(paginateRows([40, 40, 40], 100)).toEqual([[0, 1], [2]]);
    });

    it('keeps exactly-fitting rows on the current page', () => {
        expect(paginateRows([50, 50], 100)).toEqual([[0, 1]]);
    });

    it('gives an oversized row its own page instead of looping', () => {
        expect(paginateRows([200], 100)).toEqual([[0]]);
        expect(paginateRows([200, 20], 100)).toEqual([[0], [1]]);
    });

    it('returns one empty page without rows', () => {
        expect(paginateRows([], 100)).toEqual([[]]);
    });

    it('keeps the order of all rows across pages', () => {
        const pages = paginateRows([30, 30, 30, 30, 30], 90);
        expect(pages.flat()).toEqual([0, 1, 2, 3, 4]);
    });
});

describe('formatPageLabel', () => {
    it('prints the current and total page', () => {
        expect(formatPageLabel(2, 5)).toBe('Seite 2 von 5');
    });
});

describe('formatLegendText', () => {
    it('prefixes the entries and joins them with a separator', () => {
        expect(formatLegendText(['RFr = Röntgen Früh', 'U = Urlaub']))
            .toBe('Legende: RFr = Röntgen Früh · U = Urlaub');
    });

    it('returns an empty string so the PDF draws nothing', () => {
        expect(formatLegendText([])).toBe('');
        expect(formatLegendText(null)).toBe('');
        expect(formatLegendText(undefined)).toBe('');
    });

    it('drops blank entries', () => {
        expect(formatLegendText(['  ', 'U = Urlaub', ''])).toBe('Legende: U = Urlaub');
    });
});

describe('formatPrintTimestamp', () => {
    it('formats date and time with leading zeros', () => {
        expect(formatPrintTimestamp(new Date(2026, 9, 5, 7, 4))).toBe('05.10.2026 07:04');
    });
});

describe('hexToRgb', () => {
    it('parses a hex colour', () => {
        expect(hexToRgb('#dbeafe')).toEqual([219, 234, 254]);
    });

    it('accepts hex without the leading hash', () => {
        expect(hexToRgb('22c55e')).toEqual([34, 197, 94]);
    });

    it('falls back for missing or invalid values', () => {
        expect(hexToRgb(null)).toEqual([241, 245, 249]);
        expect(hexToRgb('nope')).toEqual([241, 245, 249]);
        expect(hexToRgb('#fff')).toEqual([241, 245, 249]);
    });
});
