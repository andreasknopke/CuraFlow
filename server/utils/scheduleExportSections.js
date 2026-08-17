/**
 * Section building for the Excel schedule export.
 *
 * Mirrors the frontend section logic (`ScheduleBoard.tsx` → `allSections`):
 * the export must include every workplace category (including user-defined
 * ones from the `workplace_categories` SystemSetting) plus an
 * "Archiv / Unbekannt" section so that no scheduled position is lost.
 */

/** Static absence rows that are not workplaces. */
export const STATIC_ABSENCES = ['Frei', 'Krank', 'Urlaub', 'Dienstreise', 'Nicht verfügbar'];

/** Built-in workplace categories, in display order. */
export const BUILT_IN_CATEGORIES = ['Dienste', 'Rotationen', 'Demonstrationen & Konsile'];

/**
 * Parse the `workplace_categories` SystemSetting JSON value.
 * Handles both the legacy string-array format and the object format
 * (`{ name, allows_multiple }`) — same as the frontend.
 *
 * @param {string | null | undefined} rawValue
 * @returns {string[]} category names
 */
export const parseWorkplaceCategories = (rawValue) => {
  if (!rawValue) return [];
  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((category) => {
        if (typeof category === 'string') return category.trim();
        if (category && typeof category === 'object' && typeof category.name === 'string') {
          return String(category.name).trim();
        }
        return null;
      })
      .filter((name) => Boolean(name));
  } catch {
    return [];
  }
};

/**
 * Build the export sections for a schedule export.
 *
 * Mirrors the frontend: built-in categories always exist as sections, then
 * user-defined categories (in their configured order), then any other
 * category found on workplaces. Rows may be empty — the export skips empty
 * sections when rendering.
 *
 * @param {object} params
 * @param {Array<{ name: string; category?: string | null }>} params.workplaces
 *   All workplaces (used to derive rows per category).
 * @param {string[]} [params.customCategoryNames] User-defined category names
 *   from the `workplace_categories` SystemSetting.
 * @param {string[]} [params.shiftPositions] All position names referenced by
 *   shifts in the exported date range (for the "Archiv / Unbekannt" section).
 * @returns {Array<{ title: string; rows: string[] }>}
 */
export const buildScheduleSections = ({ workplaces = [], customCategoryNames = [], shiftPositions = [] }) => {
  const normalizedCustom = customCategoryNames.map((name) => String(name).trim()).filter(Boolean);

  const categoryRows = (category) =>
    workplaces
      .filter((w) => String(w.category || '').trim() === category)
      .map((w) => w.name);

  // Category order: built-ins first, then user-defined categories (in their
  // configured order), then any other category found on workplaces.
  const workplaceCategories = Array.from(new Set(
    workplaces.map((w) => String(w.category || '').trim()).filter(Boolean)
  ));
  const orderedCategories = [
    ...BUILT_IN_CATEGORIES,
    ...normalizedCustom.filter((cat) => !BUILT_IN_CATEGORIES.includes(cat)),
    ...workplaceCategories.filter((cat) => !BUILT_IN_CATEGORIES.includes(cat) && !normalizedCustom.includes(cat)),
  ];

  const sections = [
    { title: 'Abwesenheiten', rows: STATIC_ABSENCES },
    ...orderedCategories.map((category) => ({
      title: category,
      rows: categoryRows(category),
    })),
    { title: 'Sonstiges', rows: ['Sonstiges'] },
  ];

  // Positions that exist in the schedule but have no section row (e.g. after
  // a workplace was renamed or removed) — collect them so nothing is lost.
  const knownRows = new Set(sections.flatMap((section) => section.rows));
  const orphanedPositions = Array.from(new Set(
    shiftPositions
      .map((position) => String(position || '').trim())
      .filter((position) => position && !knownRows.has(position))
  )).sort();

  if (orphanedPositions.length > 0) {
    sections.push({ title: 'Archiv / Unbekannt', rows: orphanedPositions });
  }

  return sections;
};
