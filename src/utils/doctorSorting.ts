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
 * The display label for a staff list, following the active sort order.
 *
 * When a list is sorted by last name, showing "Sandra Müller" makes the reader
 * scan the wrong word: every entry starts with a different first name, so the
 * column looks unsorted even though it is. The list therefore switches to
 * surname-first — but only in `lastName` mode. Under `fullName` the stored name
 * is exactly what the sort used, and under `order` the list claims no order at
 * all.
 *
 * The surname/first-name boundary comes from the same heuristics as the sort
 * (`splitDoctorName`), so the word shown first is always the word the entry was
 * sorted by: comma → text before it, one word → that word, otherwise the last
 * word.
 *
 * Two details deliberately differ from `splitDoctorName`:
 *
 * - The stored spelling of an entry that already reads "Nachname, Vorname" is
 *   returned untouched. Rewriting it would only risk changing spacing or a
 *   particle the reader already knows.
 * - Everything that is not the surname is kept, so "Jan Patrick Roesner" reads
 *   "Roesner, Jan Patrick" rather than dropping the middle name.
 */
export const doctorListName = (name: string | null | undefined, mode: DoctorSortMode): string => {
  const trimmed = String(name ?? '').trim();
  if (!trimmed || mode !== 'lastName') return trimmed;

  // Already surname-first — the typed form is the target form.
  if (trimmed.indexOf(',') > 0) return trimmed;

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0];

  const lastName = parts[parts.length - 1];
  const rest = parts.slice(0, -1).join(' ');
  return `${lastName}, ${rest}`;
};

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

/** localStorage mirror of the planner's own order (doctor ids). */
export const CUSTOM_DOCTOR_ORDER_STORAGE_KEY = 'radioplan_customDoctorOrder';

/**
 * Sorts a doctor list for display according to the chosen sort mode.
 * `order` returns the input unchanged. The mode is injected rather than read
 * from state, so callers keep full control and the function stays pure.
 *
 * `customOrder` holds the planner's own order as doctor ids. Ids that are not
 * in the list (colleague left, another tenant) and doctors that are not in the
 * order (newly added) keep their incoming position, so a stale stored order
 * degrades into the team order instead of hiding anyone.
 */
export const sortDoctorsForDisplay = <T extends DoctorSortable & { id?: string }>(
  doctorList: T[] = [],
  mode: DoctorSortMode,
  customOrder: readonly string[] = [],
): T[] => {
  if (mode === 'lastName') {
    return sortDoctorsByLastName(doctorList);
  }
  if (mode === 'fullName') {
    return sortDoctorsAlphabetically(doctorList);
  }
  if (mode === 'custom') {
    if (customOrder.length === 0) return doctorList;
    const rank = new Map<string, number>();
    customOrder.forEach((id, index) => { rank.set(id, index); });

    // Unknown doctors sort after the known ones, keeping their own order.
    const known = doctorList.filter((doctor) => rank.has(String(doctor.id ?? '')));
    const unknown = doctorList.filter((doctor) => !rank.has(String(doctor.id ?? '')));
    known.sort((left, right) => (
      (rank.get(String(left.id ?? '')) ?? 0) - (rank.get(String(right.id ?? '')) ?? 0)
    ));
    return [...known, ...unknown];
  }
  return doctorList;
};

/**
 * Moves one entry inside a list and returns a new array.
 *
 * Used by the drag & drop ordering: an out-of-range index (dropped outside the
 * list, or onto itself) returns the input unchanged instead of corrupting the
 * order.
 */
export const moveItem = <T>(list: readonly T[], fromIndex: number, toIndex: number): T[] => {
  if (fromIndex === toIndex) return [...list];
  if (fromIndex < 0 || fromIndex >= list.length) return [...list];
  if (toIndex < 0 || toIndex >= list.length) return [...list];

  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

/**
 * Reads the planner's own order. Accepts the profile field (already parsed) or
 * the localStorage mirror, and drops anything that is not a plain id string.
 */
export const readCustomDoctorOrder = (
  user: { schedule_custom_doctor_order?: unknown } | null | undefined,
): string[] => {
  if (Array.isArray(user?.schedule_custom_doctor_order)) {
    return user.schedule_custom_doctor_order.filter((id): id is string => typeof id === 'string' && id.length > 0);
  }

  try {
    const saved = localStorage.getItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  } catch {
    return [];
  }
};
