import { describe, expect, it } from 'vitest';

import { isStickySectionAt, moveSectionToEnd, orderSections } from '@/utils/sectionOrder';

const sections = [
    { title: 'Abwesenheiten' },
    { title: 'Dienste' },
    { title: 'Rotationen' },
    { title: 'Anwesenheiten' },
    { title: 'Sonstiges' },
];

const byTitle = (section: { title: string }): string => section.title;

const order = (list: Array<{ title: string }>, preferred: string[]): string[] =>
    orderSections(list, preferred, byTitle).map((section) => section.title);

describe('orderSections', () => {
    it('applies the configured order', () => {
        expect(order(sections, ['Dienste', 'Abwesenheiten', 'Rotationen', 'Anwesenheiten', 'Sonstiges']))
            .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Anwesenheiten', 'Sonstiges']);
    });

    it('keeps the configured position of the pinned Anwesenheiten panel', () => {
        expect(order(sections, ['Anwesenheiten', 'Abwesenheiten', 'Dienste', 'Rotationen', 'Sonstiges']))
            .toEqual(['Anwesenheiten', 'Abwesenheiten', 'Dienste', 'Rotationen', 'Sonstiges']);
    });

    it('ignores titles that no longer exist', () => {
        expect(order(sections, ['Entfallen', 'Dienste', 'Abwesenheiten', 'Rotationen', 'Anwesenheiten', 'Sonstiges']))
            .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Anwesenheiten', 'Sonstiges']);
    });

    it('inserts unknown sections before the anchor', () => {
        const withNew = [...sections, { title: 'Neue Kategorie' }];
        expect(order(withNew, ['Abwesenheiten', 'Dienste', 'Rotationen', 'Anwesenheiten', 'Sonstiges']))
            .toEqual(['Abwesenheiten', 'Dienste', 'Rotationen', 'Anwesenheiten', 'Neue Kategorie', 'Sonstiges']);
    });

    it('appends unknown sections when the anchor is missing', () => {
        const withoutAnchor = sections.filter((section) => section.title !== 'Sonstiges');
        expect(order([...withoutAnchor, { title: 'Neu' }], ['Abwesenheiten', 'Dienste']))
            .toEqual(['Abwesenheiten', 'Dienste', 'Rotationen', 'Anwesenheiten', 'Neu']);
    });

    it('keeps the given order when no preference is stored', () => {
        expect(order(sections, []))
            .toEqual(['Abwesenheiten', 'Dienste', 'Rotationen', 'Anwesenheiten', 'Sonstiges']);
    });

    it('does not duplicate sections', () => {
        const result = orderSections(sections, ['Dienste', 'Dienste', 'Abwesenheiten'], byTitle);
        expect(result).toHaveLength(sections.length);
        expect(result.map(byTitle))
            .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Anwesenheiten', 'Sonstiges']);
    });

    it('supports a different title key', () => {
        const configSections = [
            { defaultName: 'Abwesenheiten' },
            { defaultName: 'Dienste' },
            { defaultName: 'Sonstiges' },
        ];
        const byDefaultName = (section: { defaultName: string }): string => section.defaultName;
        expect(orderSections(configSections, ['Dienste', 'Abwesenheiten', 'Sonstiges'], byDefaultName).map(byDefaultName))
            .toEqual(['Dienste', 'Abwesenheiten', 'Sonstiges']);
    });

    it('handles an empty section list', () => {
        expect(orderSections([] as Array<{ title: string }>, ['Dienste'], byTitle)).toEqual([]);
    });
});

describe('isStickySectionAt', () => {
    it('is sticky only when the pinned panel is last', () => {
        expect(isStickySectionAt(sections, 4, 'Sonstiges')).toBe(true);
        expect(isStickySectionAt(sections, 3, 'Sonstiges')).toBe(false);
    });

    it('is not sticky when the pinned panel moved up', () => {
        const reordered = [{ title: 'Anwesenheiten' }, { title: 'Dienste' }, { title: 'Sonstiges' }];
        expect(isStickySectionAt(reordered, 0, 'Anwesenheiten')).toBe(false);
        expect(isStickySectionAt(reordered, 2, 'Anwesenheiten')).toBe(false);
    });

    it('is sticky when the pinned panel is last after reordering', () => {
        const reordered = [{ title: 'Dienste' }, { title: 'Anwesenheiten' }];
        expect(isStickySectionAt(reordered, 1, 'Anwesenheiten')).toBe(true);
    });
});

describe('moveSectionToEnd', () => {
    it('moves the pinned panel to the end', () => {
        const reordered = [{ title: 'Anwesenheiten' }, { title: 'Dienste' }, { title: 'Sonstiges' }];
        const result = moveSectionToEnd(reordered, 'Anwesenheiten', byTitle);
        expect(result.map(byTitle)).toEqual(['Dienste', 'Sonstiges', 'Anwesenheiten']);
        expect(result).not.toBe(reordered);
    });

    it('keeps the order of the remaining sections', () => {
        const result = moveSectionToEnd(
            [{ title: 'Anwesenheiten' }, { title: 'Dienste' }, { title: 'Abwesenheiten' }, { title: 'Sonstiges' }],
            'Anwesenheiten',
            byTitle,
        );
        expect(result.map(byTitle)).toEqual(['Dienste', 'Abwesenheiten', 'Sonstiges', 'Anwesenheiten']);
    });

    it('leaves the list untouched when the panel already is last or missing', () => {
        const alreadyLast = [{ title: 'Dienste' }, { title: 'Anwesenheiten' }];
        expect(moveSectionToEnd(alreadyLast, 'Anwesenheiten', byTitle)).toBe(alreadyLast);

        const withoutPinned = [{ title: 'Dienste' }, { title: 'Sonstiges' }];
        expect(moveSectionToEnd(withoutPinned, 'Anwesenheiten', byTitle)).toBe(withoutPinned);
    });
});
