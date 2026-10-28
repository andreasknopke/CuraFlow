import { describe, expect, it } from 'vitest';

import { buildPlanPdf, type PlanPdfModel } from '@/components/schedule/planPdf';

const TIMESTAMP = new Date(2026, 9, 5, 7, 4);

/**
 * Returns the uncompressed content stream of page 1. jsPDF types
 * `internal.pages` as `number[]`, but at runtime it holds the content streams
 * (index 1 = first page); there is no public API for this.
 */
const pageOneStream = (doc: ReturnType<typeof buildPlanPdf>): string => {
    const pages: unknown[] = doc.internal.pages;
    const page = pages[1];
    return Array.isArray(page) ? (page as unknown[]).map(String).join('\n') : '';
};

const buildModel = (rowCount: number): PlanPdfModel => ({
    title: 'Wochenplan',
    subtitle: '05.10.2026 – 11.10.2026',
    labelHeader: 'Position / Datum',
    columns: ['Mo 05.10.', 'Di 06.10.', 'Mi 07.10.', 'Do 08.10.', 'Fr 09.10.'],
    sections: [
        {
            title: 'Dienste',
            headerColor: '#dbeafe',
            textColor: '#1e3a8a',
            rows: Array.from({ length: rowCount }, (_, index) => ({
                label: `Dienst ${index + 1}`,
                cells: ['Müller (07:00-15:00)', 'Adler', '', 'Berg\nChen (Früh)', ''],
            })),
        },
    ],
});

describe('buildPlanPdf', () => {
    it('fits a short plan on one page', () => {
        const doc = buildPlanPdf(buildModel(4), { fileName: 'plan.pdf', timestamp: TIMESTAMP });
        expect(doc.getNumberOfPages()).toBe(1);
    });

    it('starts a new page instead of clipping a long plan', () => {
        const shortDoc = buildPlanPdf(buildModel(4), { fileName: 'plan.pdf', timestamp: TIMESTAMP });
        const longDoc = buildPlanPdf(buildModel(80), { fileName: 'plan.pdf', timestamp: TIMESTAMP });

        expect(longDoc.getNumberOfPages()).toBeGreaterThan(shortDoc.getNumberOfPages());
        expect(longDoc.getNumberOfPages()).toBeGreaterThan(1);
    });

    it('produces a real PDF document', () => {
        const doc = buildPlanPdf(buildModel(6), { fileName: 'plan.pdf', timestamp: TIMESTAMP });
        const output: ArrayBuffer = doc.output('arraybuffer');

        expect(output.byteLength).toBeGreaterThan(1000);
        // "%PDF-" magic bytes
        const header = String.fromCharCode(...new Uint8Array(output.slice(0, 5)));
        expect(header).toBe('%PDF-');
    });

    it('renders an empty plan without failing', () => {
        const doc = buildPlanPdf({
            title: 'Wochenplan',
            labelHeader: 'Position / Datum',
            columns: [],
            sections: [{ title: 'Dienste', rows: [] }],
        }, { fileName: 'plan.pdf', timestamp: TIMESTAMP });

        expect(doc.getNumberOfPages()).toBe(1);
    });

    it('fills all header cells before drawing their labels', () => {
        const model = buildModel(2);
        const stream = pageOneStream(buildPlanPdf(model, { fileName: 'plan.pdf', timestamp: TIMESTAMP }));

        // jsPDF reuses the text colour as the fill colour, so a header cell
        // filled after a label would be painted in that label's colour.
        const start = stream.indexOf('0.95 0.96 0.98 rg');
        expect(start).toBeGreaterThan(-1);

        let cursor = start;
        for (let cell = 0; cell <= model.columns.length; cell += 1) {
            cursor = stream.indexOf('re\nB', cursor);
            expect(cursor).toBeGreaterThan(-1);
            cursor += 're\nB'.length;
        }

        const headerBand = stream.slice(start, cursor);
        // Only the initial fill command may appear; any further colour operator
        // would mean text was drawn between the header cell rectangles.
        expect(headerBand.match(/ rg/g)).toHaveLength(1);
    });

    it('supports A3 for a full month of day columns', () => {
        const doc = buildPlanPdf({
            ...buildModel(5),
            columns: Array.from({ length: 31 }, (_, index) => `Tag ${index + 1}`),
        }, { fileName: 'monat.pdf', format: 'a3', timestamp: TIMESTAMP });

        expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(1000);
    });

    it('prints the legend under the subtitle', () => {
        const doc = buildPlanPdf({
            ...buildModel(3),
            legend: ['RFr = Röntgen Früh', 'U = Urlaub'],
        }, { fileName: 'plan.pdf', timestamp: TIMESTAMP });

        // jsPDF stores text in the content stream with escaped spacing; the
        // marker words are enough to prove the legend was drawn.
        const stream = pageOneStream(doc);
        expect(stream).toContain('Legende:');
        expect(stream).toContain('RFr');
    });

    it('draws no legend without legend entries', () => {
        const stream = pageOneStream(buildPlanPdf(buildModel(3), { fileName: 'plan.pdf', timestamp: TIMESTAMP }));

        expect(stream).not.toContain('Legende:');
    });
});
