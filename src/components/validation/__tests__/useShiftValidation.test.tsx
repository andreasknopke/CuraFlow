// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useShiftValidation } from '../useShiftValidation';

const { getEmployeeRelationshipsMock, checkRelationshipConflictsMock } = vi.hoisted(() => ({
  getEmployeeRelationshipsMock: vi.fn<() => Promise<{ relationships?: unknown[] }>>(),
  checkRelationshipConflictsMock: vi.fn<(employeeId: string, date: string) => Promise<{ conflicts: unknown[] }>>(),
}));

vi.mock('@/api/client', () => ({
  api: {
    getEmployeeRelationships: getEmployeeRelationshipsMock,
    checkRelationshipConflicts: checkRelationshipConflictsMock,
  },
  db: {
    Doctor: { list: vi.fn().mockResolvedValue([]) },
    Workplace: { list: vi.fn().mockResolvedValue([]) },
    SystemSetting: { list: vi.fn().mockResolvedValue([]) },
    StaffingPlanEntry: { list: vi.fn().mockResolvedValue([]) },
    WorkplaceTimeslot: { list: vi.fn().mockResolvedValue([]) },
  },
}));

vi.mock('@/hooks/useQualifications', () => ({
  useQualifications: () => ({
    qualificationMap: {},
    qualifications: [],
    categories: [],
    qualificationsByCategory: {},
    isLoading: false,
    refetch: vi.fn(),
  }),
  useAllDoctorQualifications: () => ({
    allDoctorQualifications: [],
    byDoctor: {},
    getQualificationIds: () => [],
    isLoading: false,
  }),
  useAllWorkplaceQualifications: () => ({
    allWorkplaceQualifications: [],
    byWorkplace: {},
    isLoading: false,
  }),
}));

function wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('useShiftValidation.checkCrossTenantConflicts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getEmployeeRelationshipsMock.mockResolvedValue({ relationships: [] });
    checkRelationshipConflictsMock.mockResolvedValue({ conflicts: [] });
  });

  it('returns [] without a network call when the doctor has no central_employee_id', async () => {
    const { result } = renderHook(
      () => useShiftValidation([], { doctors: [{ id: 'doc-1', name: 'Dr. A' }] }),
      { wrapper },
    );
    await waitFor(() => {
      expect(getEmployeeRelationshipsMock).toHaveBeenCalled();
    });

    const conflicts = await result.current.checkCrossTenantConflicts('doc-1', '2026-05-19');

    expect(conflicts).toEqual([]);
    expect(checkRelationshipConflictsMock).not.toHaveBeenCalled();
  });

  it('returns [] without a network call when the doctor has no shift_conflict relationships', async () => {
    getEmployeeRelationshipsMock.mockResolvedValue({
      relationships: [{ employee_id: 'emp-other', related_employee_id: 'emp-x', shift_conflict: true }],
    });
    const { result } = renderHook(
      () => useShiftValidation([], { doctors: [{ id: 'doc-1', name: 'Dr. A', central_employee_id: 'emp-1' }] }),
      { wrapper },
    );
    await waitFor(() => {
      expect(getEmployeeRelationshipsMock).toHaveBeenCalled();
    });

    const conflicts = await result.current.checkCrossTenantConflicts('doc-1', '2026-05-19');

    expect(conflicts).toEqual([]);
    expect(checkRelationshipConflictsMock).not.toHaveBeenCalled();
  });

  it('performs the network call when the doctor has a shift_conflict relationship', async () => {
    getEmployeeRelationshipsMock.mockResolvedValue({
      relationships: [{ employee_id: 'emp-1', related_employee_id: 'emp-2', shift_conflict: true }],
    });
    checkRelationshipConflictsMock.mockResolvedValue({
      conflicts: [{ related_employee_id: 'emp-2', related_employee_name: 'Dr. B', relationship_type: 'lebensgemeinschaft' }],
    });
    const { result } = renderHook(
      () => useShiftValidation([], { doctors: [{ id: 'doc-1', name: 'Dr. A', central_employee_id: 'emp-1' }] }),
      { wrapper },
    );

    let conflicts: unknown[] = [];
    await waitFor(async () => {
      conflicts = await result.current.checkCrossTenantConflicts('doc-1', '2026-05-19');
      expect(conflicts).toHaveLength(1);
    });

    expect(checkRelationshipConflictsMock).toHaveBeenCalledWith('emp-1', '2026-05-19');
    expect(conflicts[0]).toMatchObject({ related_employee_id: 'emp-2' });
  });
});
