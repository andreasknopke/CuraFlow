// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import type { ViewPageState } from '@/types';
import { VIEW_PREFERENCES_STORAGE_KEY, writeStoredViewPreferences } from '@/utils/viewPreferences';

const authState = vi.hoisted(() => ({
    user: null as Record<string, unknown> | null,
    updateMe: vi.fn(),
}));

vi.mock('@/components/AuthProvider', () => ({
    useAuth: () => ({ user: authState.user, updateMe: authState.updateMe }),
}));

const { useViewState } = await import('@/hooks/useViewState');

const DEFAULTS = { granularity: 'week', anchor: '2026-01-01' } satisfies ViewPageState;

function setUser(
    id: string | null,
    pages?: Record<string, Record<string, unknown>>,
) {
    authState.user = id ? { id, view_preferences: pages } : null;
}

describe('useViewState', () => {
    beforeEach(() => {
        localStorage.clear();
        authState.user = null;
        authState.updateMe = vi.fn(() => Promise.resolve(null));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('starts from the account value', () => {
        setUser('user-1', { staffPlan: { granularity: 'month', anchor: '2026-03-02' } });

        const { result } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));

        expect(result.current.value).toEqual({ granularity: 'month', anchor: '2026-03-02' });
        expect(result.current.hydrated).toBe(true);
    });

    it('adopts the value once the profile arrives', () => {
        const { result, rerender } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));

        expect(result.current.hydrated).toBe(false);
        expect(result.current.value).toEqual(DEFAULTS);

        setUser('user-1', { staffPlan: { granularity: 'month' } });
        rerender();

        expect(result.current.value).toEqual({ granularity: 'month', anchor: '2026-01-01' });
    });

    it('saves a change after the debounce and keeps the other pages intact', async () => {
        vi.useFakeTimers();
        setUser('user-1', { staffPlan: { granularity: 'week' }, schedule: { sectionTab: 'main' } });

        const { result } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));

        act(() => { result.current.setValue({ granularity: 'month' }); });
        await act(async () => { vi.advanceTimersByTime(600); });

        expect(authState.updateMe).toHaveBeenCalledTimes(1);
        expect(authState.updateMe).toHaveBeenCalledWith({
            view_preferences: {
                staffPlan: { granularity: 'month', anchor: '2026-01-01' },
                schedule: { sectionTab: 'main' },
            },
        });
    });

    it('does not write when only opening the page', async () => {
        vi.useFakeTimers();
        setUser('user-1');

        renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));
        await act(async () => { vi.advanceTimersByTime(1000); });

        expect(authState.updateMe).not.toHaveBeenCalled();
    });

    it('flushes a pending change when the page unmounts', async () => {
        vi.useFakeTimers();
        setUser('user-1');

        const { result, unmount } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));

        act(() => { result.current.setValue({ granularity: 'month' }); });
        unmount();

        expect(authState.updateMe).toHaveBeenCalledWith({
            view_preferences: { staffPlan: { granularity: 'month', anchor: '2026-01-01' } },
        });
    });

    it('writes the localStorage mirror for the current account', () => {
        setUser('user-1');

        const { result } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));
        act(() => { result.current.setValue({ anchor: '2026-05-05' }); });

        const stored = JSON.parse(localStorage.getItem(VIEW_PREFERENCES_STORAGE_KEY) ?? 'null');
        expect(stored).toEqual({
            userId: 'user-1',
            pages: { staffPlan: { granularity: 'week', anchor: '2026-05-05' } },
        });
    });

    it('ignores a mirror written by another account', () => {
        writeStoredViewPreferences('user-2', { staffPlan: { granularity: 'month' } });

        const { result, rerender } = renderHook(() => useViewState('staffPlan', { ...DEFAULTS }));
        setUser('user-1');
        rerender();

        expect(result.current.value).toEqual(DEFAULTS);
    });
});
