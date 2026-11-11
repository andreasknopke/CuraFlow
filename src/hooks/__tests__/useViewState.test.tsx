// @vitest-environment happy-dom
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';

import type { ViewPageState } from '@/types';
import { VIEW_PREFERENCES_STORAGE_KEY, writeStoredViewPreferences } from '@/utils/viewPreferences';

const authState = vi.hoisted(() => ({
    user: null as Record<string, unknown> | null,
    updateMe: vi.fn(),
}));

vi.mock('@/components/AuthProvider', () => ({
    useAuth: () => ({ user: authState.user, updateMe: authState.updateMe }),
}));

const { useViewState, useViewStateBridge } = await import('@/hooks/useViewState');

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
        await act(async () => {
            vi.advanceTimersByTime(600);
            await Promise.resolve();
        });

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
        await act(async () => {
            vi.advanceTimersByTime(1000);
            await Promise.resolve();
        });

        expect(authState.updateMe).not.toHaveBeenCalled();
    });

    it('flushes a pending change when the page unmounts', () => {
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

        const stored: unknown = JSON.parse(localStorage.getItem(VIEW_PREFERENCES_STORAGE_KEY) ?? 'null');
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

/**
 * Minimal stand-in for a page like the Wunschkiste: the page's own effect picks
 * a default person when nothing is selected. Without the `restored` guard both
 * effects run in the same commit, the default wins over the remembered person,
 * and that default is then persisted.
 */
function DefaultSelectingPage() {
    const [doctorId, setDoctorId] = useState<string | null>(null);

    const { restored } = useViewStateBridge(
        'wishList',
        { doctorId: '' },
        { doctorId: doctorId ?? '' },
        (stored) => { setDoctorId(stored.doctorId === '' ? null : stored.doctorId); },
    );

    useEffect(() => {
        if (!restored) return;
        if (doctorId === null) { setDoctorId('first-default'); }
    }, [restored, doctorId]);

    return <span data-testid="doctor">{doctorId ?? 'none'}</span>;
}

describe('useViewStateBridge', () => {
    beforeEach(() => {
        localStorage.clear();
        authState.user = null;
        authState.updateMe = vi.fn(() => Promise.resolve(null));
    });

    afterEach(() => {
        cleanup();
    });

    it('keeps the remembered person even though the page picks a default on mount', async () => {
        setUser('user-1', { wishList: { doctorId: 'doc-9' } });

        render(<DefaultSelectingPage />);

        await waitFor(() => { expect(screen.getByTestId('doctor').textContent).toBe('doc-9'); });
        expect(authState.updateMe).not.toHaveBeenCalled();
    });

    it('still falls back to the page default without a stored person', async () => {
        setUser('user-1');

        render(<DefaultSelectingPage />);

        await waitFor(() => { expect(screen.getByTestId('doctor').textContent).toBe('first-default'); });
    });
});
