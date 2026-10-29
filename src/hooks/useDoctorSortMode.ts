/**
 * CuraFlow — staff list ordering preference.
 *
 * `DoctorSortMode` is a user preference: it is stored on the profile
 * (`app_users.schedule_doctor_sort_mode`) with a localStorage mirror so the
 * first paint does not jump once the profile arrives. Wochenplan and
 * Mitarbeiterplan are two readings of the same roster, so the ordering has to
 * be one value — otherwise reordering in one view silently disagrees with the
 * other.
 *
 * Both states and both writes therefore live here instead of being copied into
 * every view that offers the selector.
 *
 * @module hooks/useDoctorSortMode
 */

import { useEffect, useState } from 'react';

import type { DoctorSortMode } from '@/types';
import {
  CUSTOM_DOCTOR_ORDER_STORAGE_KEY,
  DOCTOR_SORT_MODE_STORAGE_KEY,
  readCustomDoctorOrder,
  readDoctorSortMode,
} from '@/utils/doctorSorting';

/** The slice of the user profile this preference lives in. */
export interface DoctorSortModeProfile {
  schedule_doctor_sort_mode?: DoctorSortMode;
  schedule_custom_doctor_order?: string[] | null;
}

/** Persists a profile field — `updateMe` from the auth provider. */
type SavePreference = (data: Record<string, unknown>) => Promise<unknown>;

export interface UseDoctorSortModeReturn {
  doctorSortMode: DoctorSortMode;
  setDoctorSortMode: (mode: DoctorSortMode) => void;
  /** The planner's own order, as doctor ids (empty until they drag one). */
  customOrder: string[];
  setCustomOrder: (order: string[]) => void;
}

/**
 * Reads, exposes and persists the staff list ordering.
 *
 * The initial value comes from the profile when it is already loaded, else from
 * the localStorage mirror; the profile value is adopted once it arrives. The
 * effects depend on the stored *value*, not on the user object, so an unrelated
 * profile update doesn't reset a just-made choice.
 */
export function useDoctorSortMode(
  user: DoctorSortModeProfile | null | undefined,
  updateMe: SavePreference,
): UseDoctorSortModeReturn {
  const [doctorSortMode, setDoctorSortMode] = useState<DoctorSortMode>(
    () => readDoctorSortMode(user),
  );
  const [customOrder, setCustomOrder] = useState<string[]>(
    () => readCustomDoctorOrder(user),
  );

  const profileSortMode = user?.schedule_doctor_sort_mode;
  const hasProfile = Boolean(user);

  /**
   * The stored order serialized. A caller that inlines the profile object hands
   * us a fresh array on every render, so the effects must key on the *value* —
   * keying on the array reference would re-run them forever.
   */
  const profileCustomOrderKey = JSON.stringify(user?.schedule_custom_doctor_order ?? null);

  // The profile is fetched after the first render, so adopt the stored value
  // when it arrives — or when another view changed it.
  useEffect(() => {
    if (profileSortMode !== undefined) {
      setDoctorSortMode(profileSortMode);
    }
  }, [profileSortMode]);

  useEffect(() => {
    const parsed: unknown = JSON.parse(profileCustomOrderKey);
    if (!Array.isArray(parsed)) return;
    const next = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
    // Bail out with the current array when nothing changed, so adopting the
    // profile cannot trigger another render.
    setCustomOrder((current) => (
      JSON.stringify(current) === JSON.stringify(next) ? current : next
    ));
  }, [profileCustomOrderKey]);

  useEffect(() => {
    localStorage.setItem(DOCTOR_SORT_MODE_STORAGE_KEY, JSON.stringify(doctorSortMode));
    if (hasProfile && profileSortMode !== doctorSortMode) {
      updateMe({ schedule_doctor_sort_mode: doctorSortMode }).catch((error: unknown) => {
        console.error('[DoctorSortMode] Pref save failed', error);
      });
    }
  }, [doctorSortMode, hasProfile, profileSortMode, updateMe]);

  useEffect(() => {
    localStorage.setItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY, JSON.stringify(customOrder));
    const isStored = profileCustomOrderKey === JSON.stringify(customOrder);
    if (hasProfile && !isStored) {
      updateMe({ schedule_custom_doctor_order: customOrder }).catch((error: unknown) => {
        console.error('[DoctorSortMode] Custom order save failed', error);
      });
    }
  }, [customOrder, hasProfile, profileCustomOrderKey, updateMe]);

  return { doctorSortMode, setDoctorSortMode, customOrder, setCustomOrder };
}
