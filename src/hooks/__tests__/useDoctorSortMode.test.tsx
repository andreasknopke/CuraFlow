// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { useDoctorSortMode, type DoctorSortModeProfile } from '@/hooks/useDoctorSortMode';
import { DOCTOR_SORT_MODE_STORAGE_KEY } from '@/utils/doctorSorting';

const makeUpdateMe = () => vi.fn(() => Promise.resolve(null));

describe('useDoctorSortMode', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('starts from the profile value', () => {
    const { result } = renderHook(() =>
      useDoctorSortMode({ schedule_doctor_sort_mode: 'lastName' }, makeUpdateMe()));

    expect(result.current.doctorSortMode).toBe('lastName');
  });

  it('falls back to the legacy team order when nothing is stored', () => {
    const { result } = renderHook(() => useDoctorSortMode({}, makeUpdateMe()));

    expect(result.current.doctorSortMode).toBe('order');
  });

  it('adopts the profile value once it arrives', () => {
    const updateMe = makeUpdateMe();
    const { result, rerender } = renderHook(
      ({ user }: { user: DoctorSortModeProfile }) => useDoctorSortMode(user, updateMe),
      { initialProps: { user: {} } },
    );

    expect(result.current.doctorSortMode).toBe('order');

    rerender({ user: { schedule_doctor_sort_mode: 'fullName' } });

    expect(result.current.doctorSortMode).toBe('fullName');
  });

  it('persists a change to the profile and the localStorage mirror', () => {
    const updateMe = makeUpdateMe();
    const { result } = renderHook(() =>
      useDoctorSortMode({ schedule_doctor_sort_mode: 'order' }, updateMe));

    act(() => { result.current.setDoctorSortMode('lastName'); });

    expect(updateMe).toHaveBeenCalledWith({ schedule_doctor_sort_mode: 'lastName' });
    expect(JSON.parse(localStorage.getItem(DOCTOR_SORT_MODE_STORAGE_KEY) ?? 'null')).toBe('lastName');
  });

  it('does not write when the profile already holds the chosen mode', () => {
    const updateMe = makeUpdateMe();
    renderHook(() => useDoctorSortMode({ schedule_doctor_sort_mode: 'lastName' }, updateMe));

    expect(updateMe).not.toHaveBeenCalled();
  });

  it('logs a failed save instead of throwing', async () => {
    const updateMe = vi.fn(() => Promise.reject(new Error('offline')));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { result } = renderHook(() =>
      useDoctorSortMode({ schedule_doctor_sort_mode: 'order' }, updateMe));

    act(() => { result.current.setDoctorSortMode('fullName'); });

    await waitFor(() => { expect(consoleError).toHaveBeenCalled(); });
    consoleError.mockRestore();
  });
});
