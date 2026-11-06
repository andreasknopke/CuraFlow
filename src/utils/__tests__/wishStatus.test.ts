import { describe, expect, it } from 'vitest';

import { isWishDecided, isWishOpen, resolveWishStatusLabel } from '@/utils/wishStatus';

describe('resolveWishStatusLabel', () => {
    it('labels every stored status in German', () => {
        expect(resolveWishStatusLabel('pending')).toBe('Ausstehend');
        expect(resolveWishStatusLabel('noted')).toBe('Vermerkt');
        expect(resolveWishStatusLabel('approved')).toBe('Genehmigt');
        expect(resolveWishStatusLabel('rejected')).toBe('Abgelehnt');
        expect(resolveWishStatusLabel('cancellation_requested')).toBe('Stornierung angefragt');
    });

    it('is case-insensitive and falls back to the raw value', () => {
        expect(resolveWishStatusLabel('NOTED')).toBe('Vermerkt');
        expect(resolveWishStatusLabel('something-new')).toBe('something-new');
        expect(resolveWishStatusLabel(undefined)).toBe('');
    });
});

describe('isWishDecided / isWishOpen', () => {
    it('treats noted as decided but not as approved', () => {
        expect(isWishDecided('noted')).toBe(true);
        expect(isWishOpen('noted')).toBe(false);
    });

    it('keeps pending and a cancellation request open', () => {
        expect(isWishOpen('pending')).toBe(true);
        expect(isWishOpen('cancellation_requested')).toBe(true);
        expect(isWishDecided('pending')).toBe(false);
    });

    it('never marks rejected or approved as open', () => {
        expect(isWishOpen('approved')).toBe(false);
        expect(isWishOpen('rejected')).toBe(false);
    });
});
