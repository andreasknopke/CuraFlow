import { describe, expect, it } from 'vitest';

import {
    mergeViewState,
    readPageViewState,
    readStoredViewPreferences,
    viewStateEquals,
    VIEW_PREFERENCES_STORAGE_KEY,
    writeStoredViewPreferences,
} from '@/utils/viewPreferences';

function createStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
        data,
    };
}

describe('mergeViewState', () => {
    it('returns the defaults when nothing is stored', () => {
        expect(mergeViewState({ granularity: 'week', anchor: '2026-01-01' }, null)).toEqual({
            granularity: 'week',
            anchor: '2026-01-01',
        });
    });

    it('applies stored values of the matching type', () => {
        const merged = mergeViewState(
            { granularity: 'week', anchor: '2026-01-01', filters: [] as string[] },
            { granularity: 'month', anchor: '2026-03-05', filters: ['Früh'] },
        );

        expect(merged).toEqual({
            granularity: 'month',
            anchor: '2026-03-05',
            filters: ['Früh'],
        });
    });

    it('ignores entries with the wrong type and unknown keys', () => {
        const merged = mergeViewState(
            { granularity: 'week', anchor: '2026-01-01' },
            { granularity: 42, anchor: '2026-02-02', removed: 'stale' },
        );

        expect(merged).toEqual({ granularity: 'week', anchor: '2026-02-02' });
    });
});

describe('localStorage mirror', () => {
    it('round-trips the value of one account', () => {
        const storage = createStorage();
        writeStoredViewPreferences('user-1', { wishList: { viewMode: 'month' } }, storage);

        expect(readPageViewState('wishList', 'user-1', storage)).toEqual({ viewMode: 'month' });
    });

    it('ignores a mirror written by another account on this device', () => {
        const storage = createStorage();
        writeStoredViewPreferences('user-1', { wishList: { viewMode: 'month' } }, storage);

        expect(readPageViewState('wishList', 'user-2', storage)).toBeUndefined();
    });

    it('ignores malformed or unknown payloads', () => {
        expect(readStoredViewPreferences(createStorage({ [VIEW_PREFERENCES_STORAGE_KEY]: 'not json' }))).toBeNull();
        expect(readStoredViewPreferences(createStorage({
            [VIEW_PREFERENCES_STORAGE_KEY]: JSON.stringify({ userId: 'u', pages: { unknown: { a: 'b' } } }),
        }))).toBeNull();
        expect(readStoredViewPreferences(createStorage({
            [VIEW_PREFERENCES_STORAGE_KEY]: JSON.stringify({ pages: {} }),
        }))).toBeNull();
    });
});

describe('viewStateEquals', () => {
    it('compares values, not key order', () => {
        expect(viewStateEquals({ a: '1', b: 2 }, { b: 2, a: '1' })).toBe(true);
        expect(viewStateEquals({ a: '1' }, { a: '2' })).toBe(false);
        expect(viewStateEquals({ a: '1' }, { a: '1', b: '2' })).toBe(false);
    });
});
