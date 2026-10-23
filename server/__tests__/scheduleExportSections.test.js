import { describe, expect, it } from 'vitest';
import {
  buildScheduleSections,
  filterSectionsByPositions,
  applySectionOrder,
  parseSectionOrder,
  parseWorkplaceCategories,
  calculateScheduleRowHeight,
  estimateCellLineCount,
  normalizeScheduleRowPosition,
  STATIC_ABSENCES,
  BUILT_IN_CATEGORIES,
  DEMO_CONSULT_CATEGORY,
  EXPORT_DAY_CELL_CHARS_PER_LINE,
} from '../utils/scheduleExportSections.js';

const wp = (name, category) => ({ name, category });

describe('normalizeScheduleRowPosition', () => {
  it('folds Schichturlaub (any case/whitespace) into Urlaub', () => {
    expect(normalizeScheduleRowPosition('Schichturlaub')).toBe('Urlaub');
    expect(normalizeScheduleRowPosition('  schichturlaub ')).toBe('Urlaub');
  });

  it('leaves every other position unchanged', () => {
    expect(normalizeScheduleRowPosition('Urlaub')).toBe('Urlaub');
    expect(normalizeScheduleRowPosition('Krank')).toBe('Krank');
    expect(normalizeScheduleRowPosition('Nicht verfügbar')).toBe('Nicht verfügbar');
    expect(normalizeScheduleRowPosition('Notaufnahme')).toBe('Notaufnahme');
  });
});

describe('estimateCellLineCount', () => {
  it('counts a single short line as one', () => {
    expect(estimateCellLineCount('Müller', EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(1);
  });

  it('counts explicit line breaks', () => {
    expect(estimateCellLineCount('Müller\nSchmidt', EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(2);
  });

  it('counts wrapped lines for long names', () => {
    // 26 chars, 18 chars per line → 2 wrapped lines
    expect(estimateCellLineCount('Sandra Müller-Baumgartner', EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(2);
  });

  it('combines explicit breaks and wrapping', () => {
    // 'Sandra Müller-Baumgartner' (2 lines) + '08:00-16:00' (1 line)
    expect(estimateCellLineCount('Sandra Müller-Baumgartner\n08:00-16:00', EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(3);
  });

  it('returns 0 for non-strings', () => {
    expect(estimateCellLineCount(123, EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(0);
    expect(estimateCellLineCount(null, EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(0);
  });

  it('counts an empty string as one line', () => {
    expect(estimateCellLineCount('', EXPORT_DAY_CELL_CHARS_PER_LINE)).toBe(1);
  });
});

describe('calculateScheduleRowHeight', () => {
  it('keeps the base height when no cell contains line breaks', () => {
    expect(calculateScheduleRowHeight(['Müller', 'Schmidt, Bäcker'], 20)).toBe(20);
  });

  it('grows the height for stacked names', () => {
    expect(calculateScheduleRowHeight(['Müller\nSchmidt\nBäcker'], 20)).toBe(60);
  });

  it('uses the maximum line count across all cells', () => {
    expect(calculateScheduleRowHeight(['Müller', 'Schmidt\nBäcker\nFrei\nKrank'], 20)).toBe(80);
  });

  it('keeps an undefined base height when nothing is multi-line', () => {
    expect(calculateScheduleRowHeight(['Einzeilig'], undefined)).toBeUndefined();
  });

  it('applies a default height when multi-line content exists without a base', () => {
    expect(calculateScheduleRowHeight(['A\nB'], undefined)).toBe(40);
  });

  it('handles empty cell lists', () => {
    expect(calculateScheduleRowHeight([], 20)).toBe(20);
  });

  it('ignores non-string cell values', () => {
    expect(calculateScheduleRowHeight([123, null, 'Müller'], 20)).toBe(20);
  });

  it('grows the height for a long name that wraps inside the cell', () => {
    expect(calculateScheduleRowHeight(['Sandra Müller-Baumgartner'], 20)).toBe(40);
  });

  it('grows the height for a name plus its time label', () => {
    expect(calculateScheduleRowHeight(['Sandra Müller\n08:00-16:00'], 20)).toBe(40);
  });
});

describe('parseWorkplaceCategories', () => {
  it('returns an empty array for missing values', () => {
    expect(parseWorkplaceCategories(null)).toEqual([]);
    expect(parseWorkplaceCategories(undefined)).toEqual([]);
    expect(parseWorkplaceCategories('')).toEqual([]);
    expect(parseWorkplaceCategories('not-json')).toEqual([]);
  });

  it('parses the legacy string-array format', () => {
    expect(parseWorkplaceCategories('["Besprechung", "Bereitschaft"]')).toEqual(['Besprechung', 'Bereitschaft']);
  });

  it('parses the object format with name and allows_multiple', () => {
    expect(parseWorkplaceCategories('[{"name":"Besprechung","allows_multiple":true}]')).toEqual(['Besprechung']);
  });

  it('skips empty and invalid entries', () => {
    expect(parseWorkplaceCategories('["", "Gültig", 42, {"name":"  "}]')).toEqual(['Gültig']);
  });
});

describe('buildScheduleSections', () => {
  it('includes static absences, built-in categories and Sonstiges', () => {
    const sections = buildScheduleSections({
      workplaces: [
        wp('Notaufnahme', 'Dienste'),
        wp('Gyn 1', 'Rotationen'),
        wp('Demonstration', 'Demonstrationen & Konsile'),
      ],
    });
    expect(sections[0]).toEqual({ title: 'Abwesenheiten', rows: STATIC_ABSENCES });
    expect(sections.find((s) => s.title === 'Dienste')?.rows).toEqual(['Notaufnahme']);
    expect(sections.find((s) => s.title === 'Rotationen')?.rows).toEqual(['Gyn 1']);
    expect(sections.find((s) => s.title === 'Demonstrationen & Konsile')?.rows).toEqual(['Demonstration']);
    expect(sections.find((s) => s.title === 'Sonstiges')?.rows).toEqual(['Sonstiges']);
  });

  it('adds user-defined categories after the built-in ones', () => {
    const sections = buildScheduleSections({
      workplaces: [
        wp('Notaufnahme', 'Dienste'),
        wp('Team 1', 'Besprechung'),
        wp('Bereitschaft 2', 'Bereitschaft'),
      ],
      customCategoryNames: ['Besprechung', 'Bereitschaft'],
    });
    const titles = sections.map((s) => s.title);
    expect(titles.indexOf('Besprechung')).toBeGreaterThan(titles.indexOf('Dienste'));
    expect(titles.indexOf('Bereitschaft')).toBeGreaterThan(titles.indexOf('Besprechung'));
    expect(sections.find((s) => s.title === 'Besprechung')?.rows).toEqual(['Team 1']);
    expect(sections.find((s) => s.title === 'Bereitschaft')?.rows).toEqual(['Bereitschaft 2']);
  });

  it('keeps custom category order even when no workplace has the category', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('Notaufnahme', 'Dienste')],
      customCategoryNames: ['Leer', 'Andere'],
    });
    const titles = sections.map((s) => s.title);
    expect(titles).toContain('Leer');
    expect(titles).toContain('Andere');
  });

  it('omits built-in sections when no workplace uses the category', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('Team 1', 'Besprechung')],
      customCategoryNames: ['Besprechung'],
    });
    expect(sections.find((s) => s.title === 'Dienste')?.rows).toEqual([]);
    expect(sections.find((s) => s.title === 'Besprechung')?.rows).toEqual(['Team 1']);
  });

  it('collects orphaned positions into Archiv / Unbekannt', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('Notaufnahme', 'Dienste')],
      shiftPositions: ['Notaufnahme', 'Alte Station', 'Sonstiges'],
    });
    const archive = sections.find((s) => s.title === 'Archiv / Unbekannt');
    expect(archive?.rows).toEqual(['Alte Station']);
  });

  it('does not add an Archiv section when every position is known', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('Notaufnahme', 'Dienste')],
      shiftPositions: ['Notaufnahme', 'Sonstiges', 'Frei'],
    });
    expect(sections.find((s) => s.title === 'Archiv / Unbekannt')).toBeUndefined();
  });

  it('folds Schichturlaub into the Urlaub row (no Archiv / Unbekannt, no own row)', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('Notaufnahme', 'Dienste')],
      shiftPositions: ['Notaufnahme', 'Schichturlaub'],
    });
    expect(sections.find((s) => s.title === 'Archiv / Unbekannt')).toBeUndefined();
    // 'Schichturlaub' must not appear as its own row in any section.
    expect(sections.flatMap((s) => s.rows)).not.toContain('Schichturlaub');
  });

  it('includes every category found on workplaces even without custom config', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('A', 'Dienste'), wp('B', 'Sonderrolle')],
    });
    expect(sections.find((s) => s.title === 'Sonderrolle')?.rows).toEqual(['B']);
  });

  it('exports BUILT_IN_CATEGORIES in the expected order', () => {
    expect(BUILT_IN_CATEGORIES).toEqual(['Dienste', 'Rotationen', 'Demonstrationen & Konsile']);
    expect(DEMO_CONSULT_CATEGORY).toBe('Demonstrationen & Konsile');
    expect(BUILT_IN_CATEGORIES).toContain(DEMO_CONSULT_CATEGORY);
  });
});

describe('filterSectionsByPositions', () => {
  const sections = [
    { title: 'Abwesenheiten', rows: ['Frei', 'Urlaub'] },
    { title: 'Dienste', rows: ['Früh', 'Spät'] },
    { title: 'Sonstiges', rows: ['Sonstiges'] },
  ];

  it('keeps every section when no filter is given', () => {
    expect(filterSectionsByPositions(sections, null)).toBe(sections);
    expect(filterSectionsByPositions(sections, undefined)).toBe(sections);
  });

  it('drops positions that are not part of the Dienstbesetzung', () => {
    expect(filterSectionsByPositions(sections, ['Früh', 'Sonstiges'])).toEqual([
      { title: 'Dienste', rows: ['Früh'] },
      { title: 'Sonstiges', rows: ['Sonstiges'] },
    ]);
  });

  it('drops sections left without rows', () => {
    expect(filterSectionsByPositions(sections, ['Spät'])).toEqual([
      { title: 'Dienste', rows: ['Spät'] },
    ]);
  });

  it('returns an empty list when no position matches', () => {
    expect(filterSectionsByPositions(sections, ['Gibt es nicht'])).toEqual([]);
  });
});

describe('parseSectionOrder', () => {
  it('reads the configured order sorted by order', () => {
    const raw = JSON.stringify({
      sections: [
        { id: 'services', defaultName: 'Dienste', order: 0, customName: '' },
        { id: 'absences', defaultName: 'Abwesenheiten', order: 1, customName: '' },
      ],
    });
    expect(parseSectionOrder(raw)).toEqual(['Dienste', 'Abwesenheiten']);
  });

  it('sorts by order regardless of array position', () => {
    const raw = JSON.stringify({
      sections: [
        { defaultName: 'Sonstiges', order: 2 },
        { defaultName: 'Dienste', order: 0 },
        { defaultName: 'Abwesenheiten', order: 1 },
      ],
    });
    expect(parseSectionOrder(raw)).toEqual(['Dienste', 'Abwesenheiten', 'Sonstiges']);
  });

  it('returns an empty list for missing or invalid values', () => {
    expect(parseSectionOrder(null)).toEqual([]);
    expect(parseSectionOrder(undefined)).toEqual([]);
    expect(parseSectionOrder('')).toEqual([]);
    expect(parseSectionOrder('{oops')).toEqual([]);
    expect(parseSectionOrder('[]')).toEqual([]);
  });
});

describe('applySectionOrder', () => {
  const sections = [
    { title: 'Abwesenheiten', rows: ['Frei'] },
    { title: 'Dienste', rows: ['Früh'] },
    { title: 'Rotationen', rows: ['CT'] },
    { title: 'Sonstiges', rows: ['Sonstiges'] },
  ];

  it('keeps the given order without a preference', () => {
    expect(applySectionOrder(sections, [])).toBe(sections);
  });

  it('applies the configured order', () => {
    expect(applySectionOrder(sections, ['Dienste', 'Abwesenheiten', 'Rotationen', 'Sonstiges']).map((s) => s.title))
      .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Sonstiges']);
  });

  it('ignores titles that are not export sections (e.g. Anwesenheiten)', () => {
    expect(applySectionOrder(sections, ['Anwesenheiten', 'Dienste', 'Abwesenheiten', 'Sonstiges']).map((s) => s.title))
      .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Sonstiges']);
  });

  it('inserts unknown sections before the anchor', () => {
    const withNew = [...sections, { title: 'Neue Kategorie', rows: ['X'] }];
    expect(applySectionOrder(withNew, ['Dienste', 'Abwesenheiten', 'Rotationen', 'Sonstiges']).map((s) => s.title))
      .toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', 'Neue Kategorie', 'Sonstiges']);
  });
});

describe('buildScheduleSections with a configured panel order', () => {
  const workplaces = [
    { name: 'Notaufnahme', category: 'Dienste' },
    { name: 'CT', category: 'Rotationen' },
    { name: 'Konsil', category: DEMO_CONSULT_CATEGORY },
  ];

  it('follows the default order when no panel order is configured', () => {
    const titles = buildScheduleSections({ workplaces }).map((s) => s.title);
    expect(titles).toEqual(['Abwesenheiten', 'Dienste', 'Rotationen', DEMO_CONSULT_CATEGORY, 'Sonstiges']);
  });

  it('moves the configured sections to the front', () => {
    const titles = buildScheduleSections({
      workplaces,
      sectionOrder: ['Dienste', 'Abwesenheiten', 'Rotationen', DEMO_CONSULT_CATEGORY, 'Sonstiges'],
    }).map((s) => s.title);
    expect(titles).toEqual(['Dienste', 'Abwesenheiten', 'Rotationen', DEMO_CONSULT_CATEGORY, 'Sonstiges']);
  });

  it('keeps the unknown-position archive at the very end', () => {
    const titles = buildScheduleSections({
      workplaces,
      shiftPositions: ['Gibt es nicht'],
      sectionOrder: ['Sonstiges', 'Dienste', 'Abwesenheiten'],
    }).map((s) => s.title);
    expect(titles[titles.length - 1]).toBe('Archiv / Unbekannt');
  });
});
