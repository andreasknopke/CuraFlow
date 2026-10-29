// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

import {
  DOCTOR_SORT_OPTIONS,
  useDoctorOrderDialog,
} from '@/components/schedule/DoctorSortMenu';
import { DOCTOR_SORT_MODES } from '@/types/schedule';

const doctors = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', order: 1 },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', order: 2 },
] as never[];

describe('DOCTOR_SORT_OPTIONS', () => {
  it('offers every sort mode plus the personal order', () => {
    expect(DOCTOR_SORT_OPTIONS.map((option) => option.value)).toEqual([...DOCTOR_SORT_MODES]);
  });

  it('ends with the personal order, so the default stays on top', () => {
    expect(DOCTOR_SORT_OPTIONS.at(-1)).toEqual({
      value: 'custom',
      label: 'Individuell (eigene Reihenfolge)',
    });
  });
});

describe('useDoctorOrderDialog', () => {
  const setup = (overrides: Partial<Parameters<typeof useDoctorOrderDialog>[0]> = {}) => {
    const onCustomOrderChange = vi.fn();
    const onModeChange = vi.fn();
    const { result } = renderHook(() => useDoctorOrderDialog({
      doctors,
      customOrder: [],
      onCustomOrderChange,
      onModeChange,
      testIdPrefix: 'test',
      ...overrides,
    }));
    return { result, onCustomOrderChange, onModeChange };
  };

  it('exposes an opener and a dialog element', () => {
    const { result } = setup();

    expect(typeof result.current.openDialog).toBe('function');
    expect(result.current.dialog).toBeTruthy();
  });

  it('does not write anything until the dialog is saved', () => {
    const { result, onCustomOrderChange, onModeChange } = setup();

    result.current.openDialog();

    expect(onCustomOrderChange).not.toHaveBeenCalled();
    expect(onModeChange).not.toHaveBeenCalled();
  });
});
