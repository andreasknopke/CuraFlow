import type { Doctor } from '@/types';
import { getWishStartDate, getWishEndDate } from './wishRange';

/**
 * Minimal structural shape the grouping needs. The dashboard task list works
 * with pending wishes including `cancellation_requested` (which is not part
 * of the `WishStatus` union), so the input type stays structural.
 */
export interface GroupableWish {
  id: string;
  // Loose on purpose: legacy/central data may carry numeric doctor ids.
  doctor_id?: string | number | null;
  // Date fields, used to order the wishes inside a group (see wishRange).
  date?: string | Date | null;
  range_start?: string | Date | null;
  start_date?: string | Date | null;
  range_end?: string | Date | null;
  end_date?: string | Date | null;
}

export interface WishGroup<T extends GroupableWish = GroupableWish> {
  doctor: Doctor | null;
  wishes: T[];
}

const UNKNOWN_DOCTOR_KEY = '__unknown__';
// Largest code point sorts after every real name → "Unbekannte Person" last.
const UNKNOWN_DOCTOR_SORT_KEY = '\uffff';

/**
 * Order wishes chronologically inside a group, with the input position as a
 * final tiebreaker so wishes that share a date (or carry no date at all) keep
 * the caller's order. The DB returns wishes ordered by `id`, and ids are
 * random UUIDs, so without this the per-day boxes of the dashboard task list
 * would shuffle on every load.
 */
const compareWishesChronologically = <T extends GroupableWish>(a: T, b: T): number => {
  const startA = getWishStartDate(a);
  const startB = getWishStartDate(b);
  if (startA !== startB) {
    if (!startA) return 1;
    if (!startB) return -1;
    return startA < startB ? -1 : 1;
  }

  const endA = getWishEndDate(a);
  const endB = getWishEndDate(b);
  if (endA !== endB) {
    if (!endA) return 1;
    if (!endB) return -1;
    return endA < endB ? -1 : 1;
  }

  return 0;
};

/**
 * Group wishes by doctor (`doctor_id`). Wishes whose doctor cannot be found
 * (or that have no `doctor_id`) are grouped under `doctor: null` and sorted
 * last. Groups are ordered by doctor name; wishes inside a group are ordered
 * chronologically.
 */
export const groupWishesByDoctor = <T extends GroupableWish>(
  wishes: T[],
  doctors: Doctor[],
): WishGroup<T>[] => {
  const doctorById = new Map<string, Doctor>();
  for (const doctor of doctors) {
    doctorById.set(String(doctor.id), doctor);
  }

  const groups = new Map<string, WishGroup<T>>();
  const keys: string[] = [];

  for (const wish of wishes) {
    const key = wish.doctor_id ? String(wish.doctor_id) : UNKNOWN_DOCTOR_KEY;
    let group = groups.get(key);
    if (!group) {
      group = {
        doctor: key === UNKNOWN_DOCTOR_KEY ? null : (doctorById.get(key) ?? null),
        wishes: [],
      };
      groups.set(key, group);
      keys.push(key);
    }
    group.wishes.push(wish);
  }

  for (const group of groups.values()) {
    group.wishes.sort(compareWishesChronologically);
  }

  return keys
    .map((key) => groups.get(key)!)
    .sort((a, b) => {
      const nameA = a.doctor?.name ?? UNKNOWN_DOCTOR_SORT_KEY;
      const nameB = b.doctor?.name ?? UNKNOWN_DOCTOR_SORT_KEY;
      return nameA.localeCompare(nameB);
    });
};
