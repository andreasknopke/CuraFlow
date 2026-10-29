// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

import { useDoctorSortMode, type DoctorSortModeProfile } from '@/hooks/useDoctorSortMode';
import { CUSTOM_DOCTOR_ORDER_STORAGE_KEY, DOCTOR_SORT_MODE_STORAGE_KEY } from '@/utils/doctorSorting';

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

    expect(updateMe).not.toHaveBeenCalledWith(
      expect.objectContaining({ schedule_doctor_sort_mode: expect.anything() }),
    );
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

  it('starts from the stored custom order', () => {
    const { result } = renderHook(() =>
      useDoctorSortMode({ schedule_custom_doctor_order: ['d2', 'd1'] }, makeUpdateMe()));

    expect(result.current.customOrder).toEqual(['d2', 'd1']);
  });

  it('persists a new custom order to the profile and the mirror', () => {
    const updateMe = makeUpdateMe();
    const { result } = renderHook(() =>
      useDoctorSortMode({ schedule_custom_doctor_order: ['d1', 'd2'] }, updateMe));

    act(() => { result.current.setCustomOrder(['d2', 'd1']); });

    expect(updateMe).toHaveBeenCalledWith({ schedule_custom_doctor_order: ['d2', 'd1'] });
    expect(JSON.parse(localStorage.getItem(CUSTOM_DOCTOR_ORDER_STORAGE_KEY) ?? 'null'))
      .toEqual(['d2', 'd1']);
  });

  it('does not write the custom order when it already matches the profile', () => {
    const updateMe = makeUpdateMe();
    renderHook(() =>
      useDoctorSortMode({ schedule_custom_doctor_order: ['d1'] }, updateMe));

    // The sort mode itself may still be backfilled; the order must not be.
    expect(updateMe).not.toHaveBeenCalledWith(
      expect.objectContaining({ schedule_custom_doctor_order: expect.anything() }),
    );
  });

  it('adopts the stored custom order once the profile arrives', () => {
    const updateMe = makeUpdateMe();
    const { result, rerender } = renderHook(
      ({ user }: { user: DoctorSortModeProfile }) => useDoctorSortMode(user, updateMe),
      { initialProps: { user: {} } },
    );

    expect(result.current.customOrder).toEqual([]);

    rerender({ user: { schedule_custom_doctor_order: ['d3', 'd1'] } });

    expect(result.current.customOrder).toEqual(['d3', 'd1']);
  });
});
