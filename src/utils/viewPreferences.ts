/**
 * CuraFlow — persisted view state
 *
 * The planning pages remember how the user left them: Wochenplan granularity,
 * the Wunschkiste person and filter, the Dienstplan view mode. The value lives
 * on the account (`app_users.view_preferences`, see
 * `server/utils/viewPreferences.ts`) so it follows the user to another device.
 *
 * This module holds the storage contract and the merge rules. The React
 * binding lives in `@/hooks/useViewState`.
 *
 * @module utils/viewPreferences
 */

import { VIEW_PREFERENCE_PAGES } from '@/types';
import type { ViewPageKey, ViewPageState, ViewPreferences } from '@/types';
import type { PreferenceStorage } from '@/utils/scheduleTimeDisplay';

/** localStorage mirror of the account value, so the first paint is stable. */
export const VIEW_PREFERENCES_STORAGE_KEY = 'curaflow_view_preferences';

/** localStorage payload: the value belongs to one account on this device. */
export interface StoredViewPreferences {
    userId: string;
    pages: ViewPreferences;
}

const getDefaultStorage = (): PreferenceStorage | null => {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
};

export const isViewPageKey = (value: unknown): value is ViewPageKey =>
    typeof value === 'string' && (VIEW_PREFERENCE_PAGES as readonly string[]).includes(value);

const isViewPageState = (value: unknown): value is ViewPageState => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return Object.values(value).every((entry) => (
        entry === null
        || typeof entry === 'string'
        || typeof entry === 'number'
        || typeof entry === 'boolean'
        || (Array.isArray(entry) && entry.every((item) => typeof item === 'string'))
    ));
};

/** Guard for values read from storage or received from the API. */
export const isViewPreferences = (value: unknown): value is ViewPreferences => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    return Object.entries(value).every(([key, entry]) => isViewPageKey(key) && isViewPageState(entry));
};

/** Read the localStorage mirror, ignoring unreadable or malformed values. */
export const readStoredViewPreferences = (
    storage: PreferenceStorage | null = getDefaultStorage(),
): StoredViewPreferences | null => {
    try {
        const parsed: unknown = JSON.parse(storage?.getItem(VIEW_PREFERENCES_STORAGE_KEY) ?? 'null');
        if (typeof parsed !== 'object' || parsed === null) return null;
        const { userId, pages } = parsed as { userId?: unknown; pages?: unknown };
        if (typeof userId !== 'string' || !isViewPreferences(pages)) return null;
        return { userId, pages };
    } catch {
        return null;
    }
};

export const writeStoredViewPreferences = (
    userId: string,
    pages: ViewPreferences,
    storage: PreferenceStorage | null = getDefaultStorage(),
): void => {
    try {
        storage?.setItem(VIEW_PREFERENCES_STORAGE_KEY, JSON.stringify({ userId, pages }));
    } catch {
        // Storage is optional; the account value is the source of truth.
    }
};

/**
 * The stored view state of one page for one account.
 *
 * A mirror written by another account on this device is ignored — otherwise a
 * colleague's filter would briefly show up after the browser switch.
 */
export const readPageViewState = (
    page: ViewPageKey,
    userId: string | null | undefined,
    storage: PreferenceStorage | null = getDefaultStorage(),
): ViewPageState | undefined => {
    const stored = readStoredViewPreferences(storage);
    if (!stored || !userId || stored.userId !== userId) return undefined;
    return stored.pages[page];
};

/**
 * Defaults extended by the stored values. Unknown or mistyped entries simply
 * do not override the default, so a stale page key cannot break the view.
 */
export const mergeViewState = <T extends ViewPageState>(
    defaults: T,
    stored?: ViewPageState | null,
): T => {
    if (!stored) return { ...defaults };

    const merged: ViewPageState = { ...defaults };
    for (const [key, value] of Object.entries(stored)) {
        const fallback = defaults[key];
        if (fallback === undefined) continue;
        if (typeof fallback === 'number' && typeof value !== 'number') continue;
        if (typeof fallback === 'boolean' && typeof value !== 'boolean') continue;
        if (typeof fallback === 'string' && typeof value !== 'string') continue;
        if (Array.isArray(fallback) && !Array.isArray(value)) continue;
        merged[key] = value;
    }
    return merged as T;
};

/** Value comparison that ignores key order — records are flat JSON. */
export const viewStateEquals = (
    left: Record<string, unknown>,
    right: Record<string, unknown>,
): boolean => {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => (
        Object.prototype.hasOwnProperty.call(right, key)
        && JSON.stringify(left[key]) === JSON.stringify(right[key])
    ));
};
