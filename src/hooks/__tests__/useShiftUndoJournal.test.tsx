// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useShiftUndoJournal } from '../useShiftUndoJournal';

const createShift = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const updateShift = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const deleteShift = vi.fn<(...args: unknown[]) => Promise<unknown>>();
const bulkCreateShift = vi.fn<(...args: unknown[]) => Promise<unknown>>();

vi.mock('@/api/client', () => ({
  planDb: {
    schedule: {
      ShiftEntry: {
        create: (...args: unknown[]) => createShift(...args),
        update: (...args: unknown[]) => updateShift(...args),
        delete: (...args: unknown[]) => deleteShift(...args),
        bulkCreate: (...args: unknown[]) => bulkCreateShift(...args),
      },
    },
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const QUERY_KEY = ['shifts', '2026-03-01', '2026-03-31'];

function setup(initialShifts: Record<string, unknown>[] = []) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(QUERY_KEY, initialShifts);
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useShiftUndoJournal({ queryKey: QUERY_KEY }), { wrapper });
  return { result, queryClient };
}

describe('useShiftUndoJournal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createShift.mockResolvedValue({ id: 'created' });
    updateShift.mockResolvedValue({ id: 'updated' });
    deleteShift.mockResolvedValue(undefined);
    bulkCreateShift.mockResolvedValue([]);
  });

  it('offers no undo until a group is committed', () => {
    const { result } = setup();
    expect(result.current.canUndo).toBe(false);
  });

  it('ignores an empty group', () => {
    const { result } = setup();
    act(() => {
      result.current.begin();
      result.current.commit();
    });
    expect(result.current.canUndo).toBe(false);
  });

  it('deletes rows the action created and patches the cache', async () => {
    const { result, queryClient } = setup([{ id: 'created', position: 'Frei' }]);

    act(() => {
      result.current.begin();
      result.current.recordCreated({ id: 'created', position: 'Frei' });
      result.current.commit();
    });
    expect(result.current.canUndo).toBe(true);

    await act(async () => { await result.current.undo(); });

    expect(deleteShift).toHaveBeenCalledWith('created');
    expect(queryClient.getQueryData(QUERY_KEY)).toEqual([]);
    expect(result.current.canUndo).toBe(false);
  });

  it('restores the previous row of an update', async () => {
    const previous = { id: 'moved', doctor_id: 'doc-1', position: 'CT', date: '2026-03-02' };
    const current = { ...previous, position: 'Frei' };
    const { result, queryClient } = setup([current]);

    act(() => {
      result.current.begin();
      result.current.recordUpdated('moved', previous);
      result.current.commit();
    });

    await act(async () => { await result.current.undo(); });

    expect(updateShift).toHaveBeenCalledWith('moved', {
      doctor_id: 'doc-1',
      position: 'CT',
      date: '2026-03-02',
    });
    expect(queryClient.getQueryData(QUERY_KEY)).toEqual([previous]);
  });

  it('recreates rows the action deleted', async () => {
    const deleted = { id: 'gone', doctor_id: 'doc-2', position: 'Urlaub', date: '2026-03-03' };
    const { result, queryClient } = setup([]);

    act(() => {
      result.current.begin();
      result.current.recordDeleted(deleted);
      result.current.commit();
    });

    await act(async () => { await result.current.undo(); });

    expect(createShift).toHaveBeenCalledWith({
      doctor_id: 'doc-2',
      position: 'Urlaub',
      date: '2026-03-03',
    });
    expect(queryClient.getQueryData(QUERY_KEY)).toEqual([deleted]);
  });

  it('undoes a whole group in reverse-safe order', async () => {
    const { result } = setup([
      { id: 'created', position: 'Frei' },
      { id: 'moved', position: 'Frei' },
    ]);

    act(() => {
      result.current.begin();
      result.current.recordCreated({ id: 'created', position: 'Frei' });
      result.current.recordUpdated('moved', { id: 'moved', position: 'CT' });
      result.current.recordDeleted({ id: 'gone', position: 'Urlaub' });
      result.current.commit();
    });

    await act(async () => { await result.current.undo(); });

    expect(deleteShift).toHaveBeenCalledWith('created');
    expect(updateShift).toHaveBeenCalledWith('moved', { position: 'CT' });
    expect(createShift).toHaveBeenCalledWith({ position: 'Urlaub' });
  });

  it('keeps at most three groups, dropping the oldest', async () => {
    const { result } = setup();

    for (let index = 0; index < 4; index += 1) {
      act(() => {
        result.current.begin();
        result.current.recordCreated({ id: `c-${index}` });
        result.current.commit();
      });
    }

    // Undo three times: c-3, c-2, c-1 — c-0 has been evicted.
    await act(async () => { await result.current.undo(); });
    await act(async () => { await result.current.undo(); });
    await act(async () => { await result.current.undo(); });

    expect(deleteShift.mock.calls.map(([id]) => id)).toEqual(['c-3', 'c-2', 'c-1']);
    expect(result.current.canUndo).toBe(false);
  });

  it('keeps the group undoable when the restore fails', async () => {
    const { result } = setup();
    deleteShift.mockRejectedValueOnce(new Error('network down'));

    act(() => {
      result.current.begin();
      result.current.recordCreated({ id: 'c-1' });
      result.current.commit();
    });

    await act(async () => { await result.current.undo(); });

    expect(result.current.canUndo).toBe(true);
  });
});
