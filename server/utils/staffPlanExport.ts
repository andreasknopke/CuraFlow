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

export interface BuildStaffPlanMatrixInput {
  doctors: StaffPlanExportDoctor[];
  /** Day columns in display order, `yyyy-MM-dd`. */
  dates: string[];
  shifts: StaffPlanExportShift[];
  /** Renders the employee name for the label column. */
  labelFor: (doctor: StaffPlanExportDoctor) => string;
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
  labelFor,
}: BuildStaffPlanMatrixInput): StaffPlanExportRow[] {
  const byCell = new Map<string, StaffPlanExportShift[]>();
  for (const shift of shifts) {
    if (shift.doctor_id === null || shift.doctor_id === undefined) continue;
    const key = `${String(shift.doctor_id)}|${toExportDateKey(shift.date)}`;
    const list = byCell.get(key);
    if (list) list.push(shift);
    else byCell.set(key, [shift]);
  }

  const rows: StaffPlanExportRow[] = [];
  for (const doctor of doctors) {
    const cells: string[] = [];
    let isEmpty = true;

    for (const date of dates) {
      const entries = byCell.get(`${String(doctor.id)}|${date}`) ?? [];
      if (entries.length === 0) {
        cells.push('');
        continue;
      }
      isEmpty = false;
      const positions = [...entries]
        .sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
        .map((entry) => String(entry.position ?? '').trim())
        .filter(Boolean);
      cells.push(positions.join('\n'));
    }

    if (doctor.is_active === false && isEmpty) continue;

    rows.push({ label: labelFor(doctor), cells, isEmpty });
  }

  return rows;
}
