/**
 * CuraFlow — persisted view state binding
 *
 * `useViewState(page, defaults)` reads and writes one page's view state on the
 * account. `useViewStateBridge` is the variant for pages that already keep
 * their view state in local `useState` / `useRef` values (dates are easiest to
 * keep as `Date` in the component): it seeds the local state once from the
 * stored value and then persists every local change.
 *
 * Writes are debounced but flushed when the component unmounts — leaving the
 * page is exactly when the value has to be saved.
 *
 * @module hooks/useViewState
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/AuthProvider';
import type { ViewPageKey, ViewPageState, ViewPreferences } from '@/types';
import {
    isViewPreferences,
    mergeViewState,
    readPageViewState,
    readStoredViewPreferences,
    viewStateEquals,
    writeStoredViewPreferences,
} from '@/utils/viewPreferences';

/** Long enough to swallow a burst of clicks, short enough to survive a tab close. */
const SAVE_DELAY_MS = 500;

type Update<T> = Partial<T> | ((current: T) => T);

export interface UseViewStateResult<T extends ViewPageState> {
    /** Current view state, defaults extended by the stored values. */
    value: T;
    setValue: (update: Update<T>) => void;
    /**
     * True once the account value has been adopted into `value`. The profile is
     * fetched after the first render, so this is not the same as "user known".
     */
    hydrated: boolean;
}

/**
 * Reads, exposes and persists the view state of one page for the signed-in
 * user. The account value wins over the localStorage mirror once the profile
 * has loaded; the mirror only prevents a jump on the first paint.
 */
export function useViewState<T extends ViewPageState>(
    page: ViewPageKey,
    defaults: T,
): UseViewStateResult<T> {
    const { user, updateMe } = useAuth();
    const userId = user?.id ?? null;

    const profilePreferences = isViewPreferences(user?.view_preferences)
        ? user?.view_preferences
        : undefined;
    const profilePage = profilePreferences?.[page];
    const profileKey = JSON.stringify(profilePage ?? null);

    const [value, setValueState] = useState<T>(() => (
        mergeViewState<T>(defaults, readPageViewState(page, userId))
    ));

    /**
     * Only a change the user made is worth a write — merely opening a page (or
     * the profile arriving after the first paint) must not create a
     * `view_preferences` entry.
     */
    const dirtyRef = useRef(false);

    /**
     * False until the profile value has been applied to `value`. Consumers that
     * decide something on mount (seed a page, pick a default) must wait for it,
     * otherwise they compare against the defaults from before the profile
     * arrived.
     */
    const [hydrated, setHydrated] = useState(false);

    // Adopt the account value when the profile arrives (or another device
    // changed it). Keep the local value otherwise, so a slow save cannot
    // revert what the user just clicked.
    useEffect(() => {
        if (!userId) {
            setHydrated(false);
            return;
        }
        if (!profilePage) {
            // No account value yet: a mirror written by another user must not
            // leak into this session.
            const mirror = readStoredViewPreferences();
            if (mirror && mirror.userId !== userId) {
                const reset = mergeViewState<T>(defaults, null);
                setValueState((current) => (viewStateEquals(current, reset) ? current : reset));
            }
            setHydrated(true);
            return;
        }
        const next = mergeViewState<T>(defaults, profilePage);
        setValueState((current) => (viewStateEquals(current, next) ? current : next));
        setHydrated(true);
        // `defaults` is a literal at the call site; only the stored value matters.
    }, [userId, profileKey]);

    const setValue = useCallback((update: Update<T>) => {
        dirtyRef.current = true;
        setValueState((current) => {
            const next = typeof update === 'function' ? update(current) : { ...current, ...update };
            return viewStateEquals(current, next) ? current : next;
        });
    }, []);

    // Latest values for the debounced flush; it must not re-create itself on
    // every render just to see them.
    const valueRef = useRef<T>(value);
    valueRef.current = value;
    const profileRef = useRef<ViewPreferences | undefined>(profilePreferences);
    profileRef.current = profilePreferences;

    const pendingRef = useRef<ViewPreferences | null>(null);
    const sendRef = useRef<() => void>(() => {});
    sendRef.current = () => {
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (!pending) return;
        updateMe({ view_preferences: pending }).catch((error: unknown) => {
            console.error('[ViewState] Pref save failed', error);
        });
    };

    useEffect(() => {
        if (!userId) return undefined;

        // Mirror immediately (cheap, synchronous); the account write is debounced.
        const mirror = readStoredViewPreferences();
        writeStoredViewPreferences(userId, {
            ...(mirror?.userId === userId ? mirror.pages : {}),
            [page]: value,
        });

        if (profileKey === JSON.stringify(value) || !dirtyRef.current) {
            pendingRef.current = null;
            return undefined;
        }

        pendingRef.current = { ...(profileRef.current ?? {}), [page]: value };
        const timer = window.setTimeout(() => {
            dirtyRef.current = false;
            sendRef.current();
        }, SAVE_DELAY_MS);
        return () => { window.clearTimeout(timer); };
    }, [userId, page, profileKey, value, updateMe]);

    // Leaving the page (navigating) must not drop the last change.
    useEffect(() => () => { sendRef.current(); }, []);

    return { value, setValue, hydrated };
}

export interface UseViewStateBridgeOptions {
    /**
     * Adopt the stored value into the page state. Disable when the URL already
     * dictates the view (deep links) — the page then keeps its value and only
     * persists it.
     */
    adoptStored?: boolean;
}

export interface UseViewStateBridgeResult {
    /**
     * True once the stored value has been considered (seed applied, or nothing
     * to restore). Pages whose mount effect picks a default — "select the first
     * person" — must wait for this: their effect runs in the same commit as the
     * seed and would otherwise see the pre-seed state and overwrite it.
     */
    restored: boolean;
}

/**
 * Two-way binding for pages that keep their view state in component state.
 *
 * The first run after hydration seeds the component from the stored value; all
 * later runs persist the component value. Both directions use the same effect,
 * so a seed can never be overwritten by the defaults from the same render.
 */
export function useViewStateBridge<T extends ViewPageState>(
    page: ViewPageKey,
    defaults: T,
    current: T,
    seed: (stored: T) => void,
    { adoptStored = true }: UseViewStateBridgeOptions = {},
): UseViewStateBridgeResult {
    const { value, setValue, hydrated: isHydrated } = useViewState(page, defaults);
    const seededRef = useRef(false);
    const [restored, setRestored] = useState(false);

    const currentKey = JSON.stringify(current);
    const storedKey = JSON.stringify(value);

    // Actual objects for the effect — the serialized keys only decide whether
    // anything changed, so no JSON round-trip is needed to apply a value.
    const currentRef = useRef(current);
    currentRef.current = current;
    const storedRef = useRef(value);
    storedRef.current = value;

    useEffect(() => {
        if (!isHydrated) return;

        if (!seededRef.current) {
            seededRef.current = true;
            if (adoptStored && storedKey !== currentKey) {
                seed(storedRef.current);
            }
            // Same commit as the seed, so the page's default-selection effect
            // re-runs on the next render with the restored value in place.
            setRestored(true);
            return;
        }

        if (currentKey !== storedKey) {
            setValue(currentRef.current);
        }
    }, [isHydrated, adoptStored, currentKey, storedKey, seed, setValue]);

    return { restored };
}
