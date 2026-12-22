// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { ShiftEntry, SystemSetting, Workplace } from '@/types';
import { createTestQueryClient } from '@/test-utils/renderWithProviders';
import { useShiftAssignment } from '@/components/schedule/useShiftAssignment';

const mocks = vi.hoisted(() => ({
  validate: vi.fn(() => ({ blockers: [] as string[], warnings: [] as string[] })),
  checkCrossTenantConflicts: vi.fn(() => Promise.resolve([])),
  create: vi.fn(() => Promise.resolve({
    id: 'created-entry',
    doctor_id: 'd1',
    date: '2026-12-07',
    position: 'Spätdienst',
  })),
  update: vi.fn(() => Promise.resolve({ id: 'next-day-entry' })),
  remove: vi.fn(() => Promise.resolve(true)),
}));

vi.mock('@/api/client', () => ({
  planDb: {
    schedule: {
      ShiftEntry: {
        create: mocks.create,
        update: mocks.update,
        delete: mocks.remove,
      },
    },
  },
  db: {
    WishRequest: { update: vi.fn(() => Promise.resolve({})) },
  },
}));

vi.mock('@/components/validation/useShiftValidation', () => ({
  useShiftValidation: () => ({
    validate: mocks.validate,
    checkCrossTenantConflicts: mocks.checkCrossTenantConflicts,
  }),
}));

vi.mock('@/components/validation/useOverrideValidation', () => ({
  useOverrideValidation: () => ({
    overrideDialog: { open: false, blockers: [], warnings: [], context: {} },
    requestOverride: vi.fn(() => Promise.resolve({ confirmed: true })),
    confirmOverride: vi.fn(),
    cancelOverride: vi.fn(),
    setOverrideDialogOpen: vi.fn(),
  }),
}));

vi.mock('@/components/utils/dbTracker', () => ({ trackDbChange: vi.fn() }));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn(), success: vi.fn() },
}));

// 2026-12-07 is a Monday; the automatic Frei lands on Tuesday the 8th.
const DATE = '2026-12-07';
const NEXT_DAY = '2026-12-08';

const baseWorkplace = {
  category: 'Dienste',
  allows_multiple: false,
  timeslots_enabled: false,
  default_overlap_tolerance_minutes: 15,
  work_time_percentage: 100,
  affects_availability: true,
  min_staff: 1,
  optimal_staff: 1,
  consecutive_days_mode: 'allowed' as const,
  is_active: true,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
};

const workplaces: Workplace[] = [
  { ...baseWorkplace, id: 'w1', name: 'Spätdienst', order: 1, auto_off: true },
];

const nextDayEntry: ShiftEntry = {
  id: 'next-day-entry',
  doctor_id: 'd1',
  date: NEXT_DAY,
  position: 'Frühdienst',
  is_free_text: false,
  order: 0,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
};

const AUTO_REPLACE_ON: SystemSetting[] = [
  {
    id: 'set-1',
    key: 'auto_frei_auto_replace',
    value: 'true',
    created_date: '2026-01-01T00:00:00.000Z',
    updated_date: '2026-01-01T00:00:00.000Z',
  },
];

function renderAssignmentHook(systemSettings: SystemSetting[] = []) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return renderHook(
    () => useShiftAssignment({
      shifts: [nextDayEntry],
      shiftsQueryKey: ['shifts', DATE, NEXT_DAY],
      workplaces,
      timeslots: [],
      canEdit: true,
      user: { id: 'u1' },
      systemSettings,
    }),
    { wrapper },
  );
}

describe('useShiftAssignment — automatic Frei on the next day', () => {
  beforeEach(() => {
    sessionStorage.clear();
    mocks.create.mockClear();
    mocks.update.mockClear();
    mocks.remove.mockClear();
  });

  it('asks before writing and writes nothing on "Abbrechen"', async () => {
    const { result } = renderAssignmentHook();

    act(() => {
      result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });
    });

    await waitFor(() => { expect(result.current.autoFreiDialogProps.open).toBe(true); });
    expect(result.current.autoFreiDialogProps.existingPosition).toBe('Frühdienst');
    expect(result.current.autoFreiDialogProps.dateLabel).toBe('08.12.');
    expect(mocks.create).not.toHaveBeenCalled();

    act(() => { result.current.autoFreiDialogProps.onAnswer('cancel', false); });

    await waitFor(() => { expect(result.current.autoFreiDialogProps.open).toBe(false); });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('keeps the next day on "Nein"', async () => {
    const { result } = renderAssignmentHook();

    act(() => {
      result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });
    });
    await waitFor(() => { expect(result.current.autoFreiDialogProps.open).toBe(true); });

    act(() => { result.current.autoFreiDialogProps.onAnswer('no', false); });

    await waitFor(() => { expect(mocks.create).toHaveBeenCalledOnce(); });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('replaces the next day on "Ja"', async () => {
    const { result } = renderAssignmentHook();

    act(() => {
      result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });
    });
    await waitFor(() => { expect(result.current.autoFreiDialogProps.open).toBe(true); });

    act(() => { result.current.autoFreiDialogProps.onAnswer('yes', false); });

    await waitFor(() => { expect(mocks.update).toHaveBeenCalledOnce(); });
    expect(mocks.update).toHaveBeenCalledWith('next-day-entry', {
      position: 'Frei',
      note: 'Autom. Freizeitausgleich',
    });
  });

  it('does not ask when the tenant setting auto-approves', async () => {
    const { result } = renderAssignmentHook(AUTO_REPLACE_ON);

    act(() => {
      result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });
    });

    await waitFor(() => { expect(mocks.update).toHaveBeenCalledOnce(); });
    expect(result.current.autoFreiDialogProps.open).toBe(false);
  });

  it('remembers a session opt-in and skips the next prompt', async () => {
    const { result } = renderAssignmentHook();

    act(() => {
      result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });
    });
    await waitFor(() => { expect(result.current.autoFreiDialogProps.open).toBe(true); });

    act(() => { result.current.autoFreiDialogProps.onAnswer('yes', true); });
    await waitFor(() => { expect(mocks.update).toHaveBeenCalledOnce(); });

    expect(sessionStorage.getItem('curaflow:auto-frei-auto-replace')).toBe('1');
  });
});
