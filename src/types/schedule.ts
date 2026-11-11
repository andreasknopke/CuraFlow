// ---------------------------------------------------------------------------
// Schedule display types — name rendering modes for the schedule board.
// ---------------------------------------------------------------------------

/**
 * How staff names are rendered in schedule cells.
 *
 * - `adaptive`        — current behavior: full name when the cell is wide enough
 *                       (single staff member), otherwise the Kürzel (initials).
 * - `initials`        — always show only the Kürzel (initials).
 * - `fullName`        — always show the full name ("Vorname Nachname").
 * - `lastName`        — always show only the last name ("Köhler").
 * - `lastNameWithInitial` — last name prefixed with the first-name initial ("A. Köhler").
 */
export type ScheduleNameMode =
  | 'adaptive'
  | 'initials'
  | 'fullName'
  | 'lastName'
  | 'lastNameWithInitial';

/** All valid values — used for validation on the server and in tests. */
export const SCHEDULE_NAME_MODES: readonly ScheduleNameMode[] = [
  'adaptive',
  'initials',
  'fullName',
  'lastName',
  'lastNameWithInitial',
];

export const isScheduleNameMode = (value: unknown): value is ScheduleNameMode =>
  typeof value === 'string' && (SCHEDULE_NAME_MODES as readonly string[]).includes(value);

// ---------------------------------------------------------------------------
// Staff list ordering.
// ---------------------------------------------------------------------------

/**
 * How staff lists are ordered (sidebar, Dienstbesetzung, Wunschkiste, …).
 *
 * - `order`    — the team's own order (`Doctor.order`), no re-sorting.
 * - `fullName` — alphabetically by the stored `name` string.
 * - `lastName` — alphabetically by the last name derived from the stored
 *                `name` string (see `splitDoctorName`).
 * - `custom`   — the planner's own order, dragged together per user; it never
 *                touches `Doctor.order`, so it applies only to that planner
 *                and can differ from the shared team order.
 */
export type DoctorSortMode =
  | 'order'
  | 'fullName'
  | 'lastName'
  | 'custom';

/** All valid values — used for validation on the server and in tests. */
export const DOCTOR_SORT_MODES: readonly DoctorSortMode[] = [
  'order',
  'fullName',
  'lastName',
  'custom',
];

export const isDoctorSortMode = (value: unknown): value is DoctorSortMode =>
  typeof value === 'string' && (DOCTOR_SORT_MODES as readonly string[]).includes(value);

// ---------------------------------------------------------------------------
// Mitarbeiterplan export.
// ---------------------------------------------------------------------------

/**
 * How service entries appear in the Mitarbeiterplan export matrix.
 *
 * - `full`         — the service name ("Röntgen Früh").
 * - `abbreviation` — the short label from the matrix ("RF"); saves a lot of
 *                    width, which matters for month exports.
 */
export type StaffPlanExportLabelMode =
  | 'full'
  | 'abbreviation';

/** All valid values — used for validation in tests and the settings UI. */
export const STAFF_PLAN_EXPORT_LABEL_MODES: readonly StaffPlanExportLabelMode[] = [
  'full',
  'abbreviation',
];

export const isStaffPlanExportLabelMode = (value: unknown): value is StaffPlanExportLabelMode =>
  typeof value === 'string' && (STAFF_PLAN_EXPORT_LABEL_MODES as readonly string[]).includes(value);

// ---------------------------------------------------------------------------
// Mitarbeiterplan chip labels.
// ---------------------------------------------------------------------------

/**
 * What an entry chip in the Mitarbeiterplan matrix shows.
 *
 * Unlike `ScheduleTimeDisplayMode` (which adds a detail *next to* a name), this
 * replaces the label itself: the matrix has one narrow column per day, so the
 * chip carries exactly one piece of information.
 *
 * - `abbreviation` — the service short label ("RFr"), the absence code ("U").
 * - `timeslot`     — the name of the chosen Zeitfenster ("Früh").
 * - `time`         — the concrete window ("07:00-14:00").
 */
export type StaffPlanChipLabelMode =
  | 'abbreviation'
  | 'timeslot'
  | 'time';

/** All valid values — used for validation in tests and the view menu. */
export const STAFF_PLAN_CHIP_LABEL_MODES: readonly StaffPlanChipLabelMode[] = [
  'abbreviation',
  'timeslot',
  'time',
];

export const isStaffPlanChipLabelMode = (value: unknown): value is StaffPlanChipLabelMode =>
  typeof value === 'string' && (STAFF_PLAN_CHIP_LABEL_MODES as readonly string[]).includes(value);

// ---------------------------------------------------------------------------
// Time display in schedule cells.
// ---------------------------------------------------------------------------

/**
 * What is shown next to / below an employee name in a schedule cell.
 *
 * - `none`     — only the name (no time information).
 * - `time`     — the concrete window of the entry ("07:00-14:00").
 * - `timeslot` — the name of the chosen Zeitfenster ("Früh").
 */
export type ScheduleTimeDisplayMode =
  | 'none'
  | 'time'
  | 'timeslot';

/** All valid values — used for validation on the server and in tests. */
export const SCHEDULE_TIME_DISPLAY_MODES: readonly ScheduleTimeDisplayMode[] = [
  'none',
  'time',
  'timeslot',
];

export const isScheduleTimeDisplayMode = (value: unknown): value is ScheduleTimeDisplayMode =>
  typeof value === 'string' && (SCHEDULE_TIME_DISPLAY_MODES as readonly string[]).includes(value);
