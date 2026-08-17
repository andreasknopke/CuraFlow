/**
 * Name label helpers for schedule exports (Excel, ...).
 *
 * Mirrors the frontend name modes (`src/types/schedule.ts`) so that exported
 * documents use the same staff-name representation as the schedule board.
 */

/** All valid schedule name modes — must match `src/types/schedule.ts`. */
export const SCHEDULE_NAME_MODES = [
  'adaptive',
  'initials',
  'fullName',
  'lastName',
  'lastNameWithInitial',
];

/** Split "Vorname Nachname" into first name and last name. */
const splitDoctorName = (name = '') => {
  const trimmed = String(name).trim();
  if (!trimmed) return { firstName: undefined, lastName: '' };
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { firstName: undefined, lastName: parts[0] };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
};

/**
 * Build the display label for a doctor according to the requested name mode.
 *
 * - `initials`            → Kürzel (falls vorhanden), sonst voller Name.
 * - `fullName`            → voller Name ("Vorname Nachname").
 * - `lastName`            → nur der Nachname ("Köhler").
 * - `lastNameWithInitial` → Nachname mit Vornamens-Initial ("A. Köhler").
 * - `adaptive`            → voller Name. Export cells are text cells with
 *                           enough horizontal space, matching the wide-cell
 *                           branch of the adaptive UI logic.
 *
 * @param {{ name?: string, initials?: string } | null | undefined} doc
 * @param {unknown} mode One of {@link SCHEDULE_NAME_MODES}.
 * @returns {string} The label to show; '?' when no name data exists.
 */
export const getScheduleNameLabel = (doc, mode) => {
  const name = String(doc?.name || '').trim();
  const initials = String(doc?.initials || '').trim();

  if (mode === 'initials') {
    return initials || name || '?';
  }
  if (mode === 'lastName') {
    if (!name) return '?';
    return splitDoctorName(name).lastName || '?';
  }
  if (mode === 'lastNameWithInitial') {
    if (!name) return '?';
    const { firstName, lastName } = splitDoctorName(name);
    if (firstName && lastName) {
      return `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
    }
    return name;
  }
  // fullName / adaptive / unknown mode → full name (fallback Kürzel, then '?')
  return name || initials || '?';
};

/**
 * Validate an incoming name mode from a request body.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isScheduleNameMode = (value) =>
  typeof value === 'string' && SCHEDULE_NAME_MODES.includes(value);
