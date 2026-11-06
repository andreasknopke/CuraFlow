import { describe, expect, it } from 'vitest';

import { isValidViewPreferences } from '../utils/viewPreferences.js';

describe('isValidViewPreferences', () => {
    it('accepts an empty object and a known page with flat values', () => {
        expect(isValidViewPreferences({})).toBe(true);
        expect(isValidViewPreferences({
            staffPlan: { granularity: 'month', anchor: '2026-01-05' },
            wishList: { viewMode: 'month', doctorId: '', serviceFilters: ['Früh'], year: 2026 },
        })).toBe(true);
    });

    it('accepts a JSON string, as sent by a client that serialised it itself', () => {
        expect(isValidViewPreferences('{"schedule":{"viewMode":"day","sectionTab":"main"}}')).toBe(true);
    });

    it('rejects unknown page keys', () => {
        expect(isValidViewPreferences({ dashboard: { tab: 'x' } })).toBe(false);
    });

    it('rejects a page value that is not a flat object', () => {
        expect(isValidViewPreferences({ schedule: 'week' })).toBe(false);
        expect(isValidViewPreferences({ schedule: ['week'] })).toBe(false);
        expect(isValidViewPreferences({ schedule: { nested: { viewMode: 'week' } } })).toBe(false);
    });

    it('rejects prototype-polluting keys', () => {
        const payload = JSON.parse('{"schedule":{"__proto__":{"viewMode":"week"}}}');
        expect(isValidViewPreferences(payload)).toBe(false);
    });

    it('rejects non-finite numbers and non-string arrays', () => {
        expect(isValidViewPreferences({ statistics: { year: Number.NaN } })).toBe(false);
        expect(isValidViewPreferences({ wishList: { serviceFilters: [1, null] } })).toBe(false);
    });

    it('rejects payloads above the size cap', () => {
        const huge = { vacation: { category: 'x'.repeat(9000) } };
        expect(isValidViewPreferences(huge)).toBe(false);
    });

    it('rejects values that are not an object at all', () => {
        expect(isValidViewPreferences(null)).toBe(false);
        expect(isValidViewPreferences('[]')).toBe(false);
        expect(isValidViewPreferences(42)).toBe(false);
    });
});
