// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAbsenceAssignmentConflicts } from '../useAbsenceAssignmentConflicts';

const deleteShift = vi.fn();
const listSettings = vi.fn();

vi.mock('@/api/client', () => ({
  api: {
    getAbsenceAssignmentConflicts: vi.fn(),
    acknowledgeAbsenceAssignmentConflict: vi.fn(),
  },
  db: {
    ShiftEntry: { delete: (...args: unknown[]) => deleteShift(...args) },
    SystemSetting: { list: (...args: unknown[]) => listSettings(...args) },
  },
}));

import { api } from '@/api/client';

const CONFLICTS = [
  { doctorId: 'd1', doctorName: 'Müller', employeeId: 'e1', date: '2026-03-02', absencePosition: 'Krank', workplace: 'CT', shiftId: 's1' },
  { doctorId: 'd2', doctorName: 'Meier', employeeId: 'e2', date: '2026-03-03', absencePosition: 'Urlaub', workplace: 'MR', shiftId: 's2' },
];

function wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe('useAbsenceAssignmentConflicts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getAbsenceAssignmentConflicts).mockResolvedValue({ data: CONFLICTS });
    listSettings.mockResolvedValue([]);
  });

  it('exposes the loaded conflicts and the first as current', async () => {
    const { result } = renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2));
    expect(result.current.current?.shiftId).toBe('s1');
    expect(result.current.total).toBe(2);
    expect(result.current.handled).toBe(0);
  });

  it('skip removes a conflict from the active list but keeps the total', async () => {
    const { result } = renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2));

    act(() => { result.current.skip(result.current.conflicts[0]); });

    expect(result.current.conflicts).toHaveLength(1);
    expect(result.current.current?.shiftId).toBe('s2');
    expect(result.current.total).toBe(2);
    expect(result.current.handled).toBe(1);
  });

  it('remove deletes the ShiftEntry and marks the conflict resolved', async () => {
    deleteShift.mockResolvedValue({});
    const { result } = renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2));

    act(() => { result.current.remove(result.current.conflicts[0]); });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(1));

    expect(deleteShift).toHaveBeenCalledWith('s1');
    expect(result.current.current?.shiftId).toBe('s2');
  });

  it('keep acknowledges the conflict server-side and removes it from the list', async () => {
    vi.mocked(api.acknowledgeAbsenceAssignmentConflict).mockResolvedValue({ data: { acknowledged: true } });
    const { result } = renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2));

    act(() => { result.current.keep(result.current.conflicts[0]); });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(1));

    expect(api.acknowledgeAbsenceAssignmentConflict).toHaveBeenCalledWith({
      doctorId: 'd1',
      date: '2026-03-02',
      absencePosition: 'Krank',
      workplace: 'CT',
    });
    expect(result.current.current?.shiftId).toBe('s2');
  });

  it('does not fetch when disabled', async () => {
    renderHook(() => useAbsenceAssignmentConflicts(false), { wrapper });
    await new Promise((r) => setTimeout(r, 10));
    expect(api.getAbsenceAssignmentConflicts).not.toHaveBeenCalled();
  });

  it('does not fetch when the tenant disabled the conflict check', async () => {
    listSettings.mockResolvedValue([
      { id: '1', key: 'absence_conflicts_show_unavailable', value: 'false' },
    ]);
    renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(listSettings).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(api.getAbsenceAssignmentConflicts).not.toHaveBeenCalled();
  });

  it('fetches when the conflict check setting is explicitly enabled', async () => {
    listSettings.mockResolvedValue([
      { id: '1', key: 'absence_conflicts_show_unavailable', value: 'true' },
    ]);
    const { result } = renderHook(() => useAbsenceAssignmentConflicts(true), { wrapper });
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2));
    expect(api.getAbsenceAssignmentConflicts).toHaveBeenCalled();
  });
});
