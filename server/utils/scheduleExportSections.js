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

/**
 * Schedule/export row position for a shift.
 *
 * Tisoware does not differentiate 'Schichturlaub' from regular vacation, and
 * the weekly schedule (board + export) shows a single "Urlaub" row. Only the
 * Abwesenheiten planner keeps the distinction (own storage + balance), so
 * here 'Schichturlaub' is folded into 'Urlaub'. Any other position is
 * returned unchanged.
 */
export const normalizeScheduleRowPosition = (position) => {
  const value = String(position ?? '').trim();
  return value.toLowerCase() === 'schichturlaub' ? 'Urlaub' : value;
};

/** Category of the "Demonstrationen & Konsile" workplaces. */
export const DEMO_CONSULT_CATEGORY = 'Demonstrationen & Konsile';

/** Built-in workplace categories, in display order. */
export const BUILT_IN_CATEGORIES = ['Dienste', 'Rotationen', DEMO_CONSULT_CATEGORY];

/** Row height per wrapped line in the Excel export (px). */
export const ROW_HEIGHT_PER_LINE = 20;

/**
 * Number of characters that fit into one line of a day column before Excel
 * wraps the text. Day columns are `EXPORT_DAY_COLUMN_WIDTH` wide; two
 * characters are reserved for cell padding.
 */
export const EXPORT_DAY_COLUMN_WIDTH = 20;
export const EXPORT_DAY_CELL_CHARS_PER_LINE = EXPORT_DAY_COLUMN_WIDTH - 2;

/**
 * Estimate how many lines a cell value occupies in the Excel sheet,
 * counting explicit "\n" line breaks AND text that wraps because it is
 * longer than the column width (long names).
 *
 * @param {unknown} value
 * @param {number} [charsPerLine] Characters fitting on one line.
 * @returns {number} Estimated line count (0 for non-strings).
 */
export const estimateCellLineCount = (value, charsPerLine = EXPORT_DAY_CELL_CHARS_PER_LINE) => {
  if (typeof value !== 'string') return 0;
  const perLine = Math.max(8, charsPerLine);
  let lines = 0;
  for (const segment of value.split('\n')) {
    if (segment.length === 0) {
      lines += 1;
      continue;
    }
    lines += Math.max(1, Math.ceil(segment.length / perLine));
  }
  return lines;
};

/**
 * Compute the Excel row height for a schedule row.
 *
 * Cells may contain stacked names (one per line) and long names that wrap.
 * The row height grows to `line count × ROW_HEIGHT_PER_LINE` so that wrapped
 * content stays fully visible instead of being clipped.
 *
 * @param {unknown[]} cellValues Values of the data cells (day columns only).
 * @param {number | undefined} baseHeight Explicit height already set on the
 *   row (e.g. 20 for workplace rows); `undefined` for rows that currently
 *   rely on the Excel default (e.g. "Sonstiges").
 * @param {number} [charsPerLine] Characters fitting on one Excel line.
 * @returns {number | undefined} The height to apply — `baseHeight` unchanged
 *   when nothing is multi-line, otherwise the grown height.
 */
export const calculateScheduleRowHeight = (cellValues, baseHeight, charsPerLine = EXPORT_DAY_CELL_CHARS_PER_LINE) => {
  let maxLines = 1;
  for (const value of cellValues) {
    const lines = estimateCellLineCount(value, charsPerLine);
    if (lines > 0) maxLines = Math.max(maxLines, lines);
  }
  if (maxLines <= 1) return baseHeight;
  return Math.max(Number(baseHeight) || ROW_HEIGHT_PER_LINE, maxLines * ROW_HEIGHT_PER_LINE);
};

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
      .map((position) => normalizeScheduleRowPosition(position))
      .filter((position) => position && !knownRows.has(position))
  )).sort();

  if (orphanedPositions.length > 0) {
    sections.push({ title: 'Archiv / Unbekannt', rows: orphanedPositions });
  }

  return sections;
};

/**
 * Restrict built sections to an explicit list of positions.
 *
 * The Dienstbesetzung shows only its own Dienst columns; passing that list
 * keeps the exported workbook in sync with the page instead of exporting every
 * section of the week plan. Sections left without rows are dropped.
 *
 * @param {Array<{ title: string; rows: string[] }>} [sections]
 * @param {string[] | null} [positions] `null`/omitted keeps all sections.
 * @returns {Array<{ title: string; rows: string[] }>}
 */
export const filterSectionsByPositions = (sections = [], positions = null) => {
  if (!Array.isArray(positions)) return sections;

  const allowed = new Set(positions.map((entry) => String(entry)));
  return sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter((rowName) => allowed.has(String(rowName))),
    }))
    .filter((section) => section.rows.length > 0);
};
