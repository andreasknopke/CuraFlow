/**
 * CuraFlow — Mitarbeiterplan export matrix.
 *
 * The Wochenplan export is position × day (rows are services). The
 * Mitarbeiterplan reads the same shift table the other way round, so its
 * export has to be employee × day — otherwise the file would contradict the
 * screen it was created from.
 *
 * Building the matrix is pure so it can be tested without ExcelJS or a
 * database: the route loads the rows, calls this, and only draws the result.
 *
 * @module utils/staffPlanExport
 */

/** The shift fields the matrix reads. */
export interface StaffPlanExportShift {
  date: string | Date;
  position: string;
  doctor_id?: string | number | null;
  order?: number | null;
}

/** The employee fields the matrix reads. */
export interface StaffPlanExportDoctor {
  id: string | number;
  name?: string | null;
  initials?: string | null;
  order?: number | null;
  is_active?: boolean | null;
}

/** A planner note for one employee/day (`StaffPlanCellNote`). */
export interface StaffPlanExportNote {
  doctor_id?: string | number | null;
  date: string | Date;
  content?: string | null;
}

export interface StaffPlanExportRow {
  /** Employee label in the first column. */
  label: string;
  /** One entry per day column; `\n` separates several positions of one day. */
  cells: string[];
  /** True when the employee has no entry in the exported range. */
  isEmpty: boolean;
}

/** Normalises a date column key to `yyyy-MM-dd`. */
export const toExportDateKey = (value: string | Date | null | undefined): string => {
  if (!value) return '';
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).substring(0, 10);
};

/** Upper bounds for the client-supplied label map (see `parsePositionLabels`). */
const MAX_LABEL_ENTRIES = 500;
const MAX_POSITION_LENGTH = 200;
const MAX_LABEL_LENGTH = 20;

/**
 * Narrows the `positionLabels` payload into a usable `position → label` map.
 *
 * The Mitarbeiterplan's abbreviation rules live in the frontend
 * (`src/utils/shiftAbbreviation.ts`), so the client resolves the labels and
 * only the mapping crosses the wire. Anything unexpected — wrong type, too
 * many entries, over-long strings — is dropped, and the export falls back to
 * the full position name instead of failing.
 */
export function parsePositionLabels(value: unknown): Map<string, string> {
  const labels = new Map<string, string>();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return labels;

  for (const [position, label] of Object.entries(value as Record<string, unknown>)) {
    if (labels.size >= MAX_LABEL_ENTRIES) break;
    if (typeof label !== 'string') continue;
    if (!position || position.length > MAX_POSITION_LENGTH) continue;
    const trimmed = label.trim();
    if (!trimmed || trimmed.length > MAX_LABEL_LENGTH) continue;
    labels.set(position, trimmed);
  }

  return labels;
}

/** Upper bound for legend entries (`parseLegend`). */
const MAX_LEGEND_ENTRIES = 200;
const MAX_LEGEND_ENTRY_LENGTH = 200;

/**
 * Narrows the `legend` payload into a list of printable lines.
 *
 * The Mitarbeiterplan resolves the abbreviations in the browser, so the legend
 * arrives already formatted ("RFr = Röntgen Früh"). This only guards the
 * payload: non-strings, blanks and over-long entries are dropped so a malformed
 * request cannot bloat the sheet.
 */
export function parseLegend(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const entries: string[] = [];
  for (const raw of value) {
    if (entries.length >= MAX_LEGEND_ENTRIES) break;
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > MAX_LEGEND_ENTRY_LENGTH) continue;
    entries.push(trimmed);
  }

  return entries;
}

export interface BuildStaffPlanMatrixInput {
  doctors: StaffPlanExportDoctor[];
  /** Day columns in display order, `yyyy-MM-dd`. */
  dates: string[];
  shifts: StaffPlanExportShift[];
  /** Planner notes; rendered as their own line in the cell. */
  notes?: StaffPlanExportNote[];
  /** Renders the employee name for the label column. */
  labelFor: (doctor: StaffPlanExportDoctor) => string;
  /**
   * Renders one position for a cell. Defaults to the position name, which is
   * the "ausgeschrieben" mode; the caller passes an abbreviation resolver for
   * the compact mode.
   */
  labelForPosition?: (position: string) => string;
}

/**
 * Builds the employee × day matrix.
 *
 * Ordering and visibility mirror the page: employees keep the team order
 * (`Doctor.order`), and an inactive employee stays in the export while they
 * still hold an entry in range — dropping them would silently remove rows the
 * plan shows.
 */
export function buildStaffPlanMatrix({
  doctors,
  dates,
  shifts,
  notes = [],
  labelFor,
  labelForPosition = (position: string) => position,
}: BuildStaffPlanMatrixInput): StaffPlanExportRow[] {
  const byCell = new Map<string, StaffPlanExportShift[]>();
  for (const shift of shifts) {
    if (shift.doctor_id === null || shift.doctor_id === undefined) continue;
    const key = `${String(shift.doctor_id)}|${toExportDateKey(shift.date)}`;
    const list = byCell.get(key);
    if (list) list.push(shift);
    else byCell.set(key, [shift]);
  }

  // A note is planner information that belongs to the visible plan, so it is
  // rendered before the day's positions — the same order the screen uses.
  const noteByCell = new Map<string, string>();
  for (const note of notes) {
    if (note.doctor_id === null || note.doctor_id === undefined) continue;
    const content = String(note.content ?? '').trim();
    if (!content) continue;
    noteByCell.set(`${String(note.doctor_id)}|${toExportDateKey(note.date)}`, content);
  }

  const rows: StaffPlanExportRow[] = [];
  for (const doctor of doctors) {
    const cells: string[] = [];
    let isEmpty = true;

    for (const date of dates) {
      const cellKey = `${String(doctor.id)}|${date}`;
      const entries = byCell.get(cellKey) ?? [];
      const note = noteByCell.get(cellKey);
      if (entries.length === 0 && !note) {
        cells.push('');
        continue;
      }
      isEmpty = false;
      const positions = [...entries]
        .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
        .map((entry) => String(entry.position ?? '').trim())
        .filter(Boolean)
        .map(labelForPosition);
      cells.push([...(note ? [note] : []), ...positions].join('\n'));
    }

    if (doctor.is_active === false && isEmpty) continue;

    rows.push({ label: labelFor(doctor), cells, isEmpty });
  }

  return rows;
}
