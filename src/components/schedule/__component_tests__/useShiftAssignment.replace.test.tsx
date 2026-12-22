// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { ShiftEntry, Workplace } from '@/types';
import { createTestQueryClient } from '@/test-utils/renderWithProviders';
import { useShiftAssignment } from '@/components/schedule/useShiftAssignment';

const mocks = vi.hoisted(() => ({
  validate: vi.fn(() => ({ blockers: [] as string[], warnings: [] as string[] })),
  checkCrossTenantConflicts: vi.fn(() => Promise.resolve([])),
  create: vi.fn(() => Promise.resolve({ id: 'created-entry' })),
  update: vi.fn(() => Promise.resolve({ id: 's1' })),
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

const DATE = '2026-10-26';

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
  auto_off: false,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
};

// The hook only reads id/name/timeslots_enabled/auto_off, the rest keeps the
// fixture assignable to the model type.
const workplaces: Workplace[] = [
  { ...baseWorkplace, id: 'w1', name: 'Röntgen Früh', order: 1 },
  { ...baseWorkplace, id: 'w2', name: 'Spätdienst', order: 2 },
];

const shifts: ShiftEntry[] = [
  {
    id: 's1',
    doctor_id: 'd1',
    date: DATE,
    position: 'Röntgen Früh',
    is_free_text: false,
    order: 0,
    created_date: '2026-01-01T00:00:00.000Z',
    updated_date: '2026-01-01T00:00:00.000Z',
  },
];

function renderAssignmentHook() {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  return renderHook(
    () => useShiftAssignment({
      shifts,
      shiftsQueryKey: ['shifts', DATE, DATE],
      workplaces,
      timeslots: [],
      canEdit: true,
      user: { id: 'u1' },
    }),
    { wrapper },
  );
}

describe('useShiftAssignment — replacing an entry', () => {
  beforeEach(() => {
    mocks.validate.mockClear();
    mocks.create.mockClear();
    mocks.update.mockClear();
    mocks.remove.mockClear();
  });

  it('creates a new entry when no replaceShiftId is given', async () => {
    const { result } = renderAssignmentHook();

    result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });

    await waitFor(() => { expect(mocks.create).toHaveBeenCalledOnce(); });
    expect(mocks.create).toHaveBeenCalledWith({ date: DATE, position: 'Spätdienst', doctor_id: 'd1' });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('updates the existing entry when replaceShiftId is given', async () => {
    const { result } = renderAssignmentHook();

    result.current.assignShift({
      date: DATE,
      position: 'Spätdienst',
      doctorId: 'd1',
      replaceShiftId: 's1',
    });

    await waitFor(() => { expect(mocks.update).toHaveBeenCalledOnce(); });
    expect(mocks.update).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ position: 'Spätdienst', doctor_id: 'd1' }),
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('excludes the replaced entry from validation', async () => {
    const { result } = renderAssignmentHook();

    result.current.assignShift({
      date: DATE,
      position: 'Spätdienst',
      doctorId: 'd1',
      replaceShiftId: 's1',
    });

    await waitFor(() => { expect(mocks.validate).toHaveBeenCalled(); });
    expect(mocks.validate).toHaveBeenCalledWith(
      'd1',
      DATE,
      'Spätdienst',
      expect.objectContaining({ excludeShiftId: 's1' }),
    );
  });
});
