import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { format } from 'date-fns';

import { readScheduleAnchor, writeScheduleAnchor } from '../scheduleAnchor';

const STORAGE_KEY = 'curaflow_schedule_anchor';

/**
 * The unit project runs in the `node` environment, so `sessionStorage` is
 * installed as an in-memory stand-in matching the subset the util uses.
 */
function installMemorySessionStorage(): void {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
        getItem: (key: string): string | null => store.get(key) ?? null,
        setItem: (key: string, value: string): void => {
            store.set(key, value);
        },
        removeItem: (key: string): void => {
            store.delete(key);
        },
        clear: (): void => {
            store.clear();
        },
    });
}

describe('scheduleAnchor', () => {
    beforeEach(() => {
        installMemorySessionStorage();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('returns null for a fresh session (board starts on today)', () => {
        expect(readScheduleAnchor()).toBeNull();
    });

    it('round-trips the visible period as yyyy-MM-dd', () => {
        const date = new Date(2026, 6, 6); // Mon 6 Jul 2026
        writeScheduleAnchor(date);

        expect(sessionStorage.getItem(STORAGE_KEY)).toBe('2026-07-06');
        expect(format(readScheduleAnchor() as Date, 'yyyy-MM-dd')).toBe('2026-07-06');
    });

    it('ignores an unreadable value instead of breaking the board', () => {
        sessionStorage.setItem(STORAGE_KEY, 'not-a-date');
        expect(readScheduleAnchor()).toBeNull();
    });

    it('ignores an invalid Date on write', () => {
        writeScheduleAnchor(new Date('nope'));
        expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('overwrites the anchor when the user moves to another period', () => {
        writeScheduleAnchor(new Date(2026, 0, 5));
        writeScheduleAnchor(new Date(2026, 1, 9));

        expect(format(readScheduleAnchor() as Date, 'yyyy-MM-dd')).toBe('2026-02-09');
    });

    it('does not need storage at all (private mode without sessionStorage)', () => {
        vi.stubGlobal('sessionStorage', undefined);

        expect(() => writeScheduleAnchor(new Date(2026, 6, 6))).not.toThrow();
        expect(readScheduleAnchor()).toBeNull();
    });
});
