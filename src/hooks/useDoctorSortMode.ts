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
import { DOCTOR_SORT_MODE_STORAGE_KEY, readDoctorSortMode } from '@/utils/doctorSorting';

/** The slice of the user profile this preference lives in. */
export interface DoctorSortModeProfile {
  schedule_doctor_sort_mode?: DoctorSortMode;
}

/** Persists a profile field — `updateMe` from the auth provider. */
type SavePreference = (data: Record<string, unknown>) => Promise<unknown>;

export interface UseDoctorSortModeReturn {
  doctorSortMode: DoctorSortMode;
  setDoctorSortMode: (mode: DoctorSortMode) => void;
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

  const profileSortMode = user?.schedule_doctor_sort_mode;
  const hasProfile = Boolean(user);

  // The profile is fetched after the first render, so adopt the stored value
  // when it arrives — or when another view changed it.
  useEffect(() => {
    if (profileSortMode !== undefined) {
      setDoctorSortMode(profileSortMode);
    }
  }, [profileSortMode]);

  useEffect(() => {
    localStorage.setItem(DOCTOR_SORT_MODE_STORAGE_KEY, JSON.stringify(doctorSortMode));
    if (hasProfile && profileSortMode !== doctorSortMode) {
      updateMe({ schedule_doctor_sort_mode: doctorSortMode }).catch((error: unknown) => {
        console.error('[DoctorSortMode] Pref save failed', error);
      });
    }
  }, [doctorSortMode, hasProfile, profileSortMode, updateMe]);

  return { doctorSortMode, setDoctorSortMode };
}
