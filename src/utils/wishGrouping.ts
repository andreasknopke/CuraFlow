import type { Doctor } from '@/types';

/**
 * Minimal structural shape the grouping needs. The dashboard task list works
 * with pending wishes including `cancellation_requested` (which is not part
 * of the `WishStatus` union), so the input type stays structural.
 */
export interface GroupableWish {
  id: string;
  // Loose on purpose: legacy/central data may carry numeric doctor ids.
  doctor_id?: string | number | null;
}

export interface WishGroup<T extends GroupableWish = GroupableWish> {
  doctor: Doctor | null;
  wishes: T[];
}

const UNKNOWN_DOCTOR_KEY = '__unknown__';
// Largest code point sorts after every real name → "Unbekannte Person" last.
const UNKNOWN_DOCTOR_SORT_KEY = '\uffff';

/**
 * Group wishes by doctor (`doctor_id`). Wishes whose doctor cannot be found
 * (or that have no `doctor_id`) are grouped under `doctor: null` and sorted
 * last. Groups are ordered by doctor name.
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

  return keys
    .map((key) => groups.get(key)!)
    .sort((a, b) => {
      const nameA = a.doctor?.name ?? UNKNOWN_DOCTOR_SORT_KEY;
      const nameB = b.doctor?.name ?? UNKNOWN_DOCTOR_SORT_KEY;
      return nameA.localeCompare(nameB);
    });
};
