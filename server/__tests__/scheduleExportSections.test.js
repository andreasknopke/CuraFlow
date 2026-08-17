import { describe, expect, it } from 'vitest';
import {
  buildScheduleSections,
  parseWorkplaceCategories,
  STATIC_ABSENCES,
  BUILT_IN_CATEGORIES,
} from '../utils/scheduleExportSections.js';

const wp = (name, category) => ({ name, category });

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

  it('includes every category found on workplaces even without custom config', () => {
    const sections = buildScheduleSections({
      workplaces: [wp('A', 'Dienste'), wp('B', 'Sonderrolle')],
    });
    expect(sections.find((s) => s.title === 'Sonderrolle')?.rows).toEqual(['B']);
  });

  it('exports BUILT_IN_CATEGORIES in the expected order', () => {
    expect(BUILT_IN_CATEGORIES).toEqual(['Dienste', 'Rotationen', 'Demonstrationen & Konsile']);
  });
});
