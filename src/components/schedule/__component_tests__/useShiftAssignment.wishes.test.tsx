// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { ShiftEntry, WishRequest, Workplace } from '@/types';
import { createTestQueryClient } from '@/test-utils/renderWithProviders';
import { useShiftAssignment } from '@/components/schedule/useShiftAssignment';

const mocks = vi.hoisted(() => ({
  validate: vi.fn(() => ({ blockers: [] as string[], warnings: [] as string[] })),
  checkCrossTenantConflicts: vi.fn(() => Promise.resolve([])),
  create: vi.fn(() => Promise.resolve({ id: 'created-entry', doctor_id: 'd1', date: '2026-10-26' })),
}));

vi.mock('@/api/client', () => ({
  planDb: {
    schedule: {
      ShiftEntry: {
        create: mocks.create,
        update: vi.fn(() => Promise.resolve({})),
        delete: vi.fn(() => Promise.resolve(true)),
      },
    },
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

const workplaces: Workplace[] = [
  {
    id: 'w1',
    name: 'Spätdienst',
    category: 'Dienste',
    allows_multiple: false,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 15,
    work_time_percentage: 100,
    affects_availability: true,
    min_staff: 1,
    optimal_staff: 1,
    consecutive_days_mode: 'allowed',
    is_active: true,
    auto_off: false,
    order: 1,
    created_date: '2026-01-01T00:00:00.000Z',
    updated_date: '2026-01-01T00:00:00.000Z',
  },
];

const shifts: ShiftEntry[] = [];

const wish = (overrides: Partial<WishRequest> = {}): WishRequest => ({
  id: 'wish-1',
  doctor_id: 'd1',
  date: DATE,
  type: 'service',
  position: 'Spätdienst',
  priority: 'medium',
  status: 'pending',
  user_viewed: false,
  created_date: '2026-01-01T00:00:00.000Z',
  updated_date: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

function renderAssignmentHook(wishes: WishRequest[]) {
  const queryClient = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );

  const hook = renderHook(
    () => useShiftAssignment({
      shifts,
      shiftsQueryKey: ['shifts', DATE, DATE],
      workplaces,
      timeslots: [],
      wishes,
      canEdit: true,
      user: { id: 'u1' },
    }),
    { wrapper },
  );

  return { ...hook, queryClient };
}

describe('useShiftAssignment — wishes after a write', () => {
  beforeEach(() => {
    mocks.validate.mockClear();
    mocks.create.mockClear();
  });

  it('does not reload the wishes when nobody wished for that day', async () => {
    const { result, queryClient } = renderAssignmentHook([]);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });

    await waitFor(() => { expect(mocks.create).toHaveBeenCalledOnce(); });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['wishes'] });
  });

  it('reloads the wishes when a pending wish covers the placement', async () => {
    const { result, queryClient } = renderAssignmentHook([wish()]);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });

    await waitFor(() => {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['wishes'] });
    });
  });

  it('ignores wishes of another employee or another day', async () => {
    const { result, queryClient } = renderAssignmentHook([
      wish({ id: 'wish-2', doctor_id: 'd2' }),
      wish({ id: 'wish-3', date: '2026-10-27' }),
    ]);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    result.current.assignShift({ date: DATE, position: 'Spätdienst', doctorId: 'd1' });

    await waitFor(() => { expect(mocks.create).toHaveBeenCalledOnce(); });
    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['wishes'] });
  });
});
