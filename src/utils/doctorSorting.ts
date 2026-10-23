/**
 * CuraFlow — Doctor Sorting Utilities
 *
 * Ordering of staff lists (sidebar, Dienstbesetzung, Wunschkiste, …).
 *
 * The `name` column holds whatever the team typed — sometimes only the surname,
 * sometimes "Vorname Nachname", sometimes "Nachname, Vorname", sometimes with a
 * middle name. Sorting by the raw string therefore puts "Sandra Müller" under S,
 * which is useless next to a plain "Müller". The last name is *derived* from the
 * stored value instead of adding a second column that could drift out of sync.
 *
 * Sort order is controlled by a user preference (user object, mirrored to localStorage).
 *
 * @module utils/doctorSorting
 */

import { isDoctorSortMode, type DoctorSortMode } from '@/types/schedule';

interface DoctorSortable {
  name?: string | null;
  initials?: string | null;
}

interface UserPreference {
  schedule_doctor_sort_mode?: unknown;
  schedule_sort_doctors_alphabetically?: boolean;
}

/** localStorage mirror of the sort mode preference. */
export const DOCTOR_SORT_MODE_STORAGE_KEY = 'radioplan_doctorSortMode';

/**
 * Comparison used for every name compare: German collation, so umlauts sort with
 * their base letter (Müller between Muster and Münz, not after Z) and case is ignored.
 */
const compareDe = (left: string, right: string): number =>
  left.localeCompare(right, 'de', { sensitivity: 'base' });

/**
 * Checks whether alphabetical sorting is enabled for a given user.
 * Falls back to localStorage preference if user object doesn't specify.
 */
export const isAlphabeticalDoctorSortingEnabled = (user: UserPreference | null | undefined): boolean => {
  if (user?.schedule_sort_doctors_alphabetically !== undefined) {
    return user.schedule_sort_doctors_alphabetically === true;
  }

  try {
    const saved = localStorage.getItem('radioplan_sortDoctorsAlphabetically');
    return saved ? JSON.parse(saved) === true : false;
  } catch {
    return false;
  }
};

/**
 * Split a stored name into first and last name.
 *
 * The stored field carries no structure, so the last name has to be inferred:
 * - "Nachname, Vorname" — the comma is the explicit surname marker.
 * - a single word ("Müller") — the whole value is the last name.
 * - several words ("Jan Patrick Roesner") — the last word is the last name,
 *   which also absorbs middle names and particles ("von der Berg" → "Berg").
 *
 * Known limit: without a comma, "Vorname Nachname" and "Nachname Vorname" are
 * indistinguishable — the last word always wins. Surname-first entries therefore
 * have to be written with a comma to sort correctly.
 */
export const splitDoctorName = (name: string = ''): { firstName?: string; lastName: string } => {
  const trimmed = String(name).trim();
  if (!trimmed) return { lastName: '' };

  const commaIndex = trimmed.indexOf(',');
  if (commaIndex > 0) {
    const lastName = trimmed.slice(0, commaIndex).trim();
    const firstName = trimmed.slice(commaIndex + 1).trim().split(/\s+/).filter(Boolean)[0];
    return firstName ? { firstName, lastName } : { lastName };
  }

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { lastName: parts[0] };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
};

/** The derived sort key for last-name ordering. */
export const lastNameOf = (name: string = ''): string => splitDoctorName(name).lastName;

/** The derived second sort key, used to break a surname tie. */
const firstNameOf = (name: string = ''): string => splitDoctorName(name).firstName ?? '';

/**
 * Sorts a list of doctors alphabetically by name, then by initials.
 * Returns a new array — does not mutate the input.
 */
export const sortDoctorsAlphabetically = <T extends DoctorSortable>(doctorList: T[] = []): T[] => {
  return [...doctorList].sort((a, b) => {
    const nameDiff = compareDe(a?.name ?? '', b?.name ?? '');
    if (nameDiff !== 0) return nameDiff;

    return compareDe(a?.initials ?? '', b?.initials ?? '');
  });
};

/**
 * Sorts a list of doctors by their derived last name, then first name, then
 * initials. Returns a new array — does not mutate the input.
 */
export const sortDoctorsByLastName = <T extends DoctorSortable>(doctorList: T[] = []): T[] => {
  return [...doctorList].sort((a, b) => {
    const lastDiff = compareDe(lastNameOf(a?.name ?? ''), lastNameOf(b?.name ?? ''));
    if (lastDiff !== 0) return lastDiff;

    const firstDiff = compareDe(firstNameOf(a?.name ?? ''), firstNameOf(b?.name ?? ''));
    if (firstDiff !== 0) return firstDiff;

    return compareDe(a?.initials ?? '', b?.initials ?? '');
  });
};

/**
 * Resolves the effective sort mode. Precedence: the user profile, then the
 * localStorage mirror, then the legacy boolean flag — which is mapped onto
 * `fullName` / `order` so nobody loses their setting on the upgrade.
 */
export const readDoctorSortMode = (user: UserPreference | null | undefined): DoctorSortMode => {
  if (isDoctorSortMode(user?.schedule_doctor_sort_mode)) {
    return user.schedule_doctor_sort_mode;
  }

  try {
    const saved = localStorage.getItem(DOCTOR_SORT_MODE_STORAGE_KEY);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (isDoctorSortMode(parsed)) return parsed;
    }
  } catch {
    // Unparsable mirror — fall through to the legacy flag.
  }

  return isAlphabeticalDoctorSortingEnabled(user) ? 'fullName' : 'order';
};

/**
 * Sorts a doctor list for display according to the chosen sort mode.
 * `order` returns the input unchanged. The mode is injected rather than read
 * from state, so callers keep full control and the function stays pure.
 */
export const sortDoctorsForDisplay = <T extends DoctorSortable>(
  doctorList: T[] = [],
  mode: DoctorSortMode,
): T[] => {
  if (mode === 'lastName') {
    return sortDoctorsByLastName(doctorList);
  }
  if (mode === 'fullName') {
    return sortDoctorsAlphabetically(doctorList);
  }
  return doctorList;
};
