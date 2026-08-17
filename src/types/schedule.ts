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
