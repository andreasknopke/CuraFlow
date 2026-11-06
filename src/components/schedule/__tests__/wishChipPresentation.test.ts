import { describe, expect, it } from 'vitest';

import { resolveWishChipPresentation, NO_SERVICE_WISH_COLOR } from '@/components/schedule/wishChipPresentation';

/** Deterministic colour per service, so the assertions stay readable. */
const COLORS: Record<string, { bg: string; text: string }> = {
    'Frühschicht': { bg: '#dbeafe', text: '#1e3a8a' },
    'Spätschicht': { bg: '#fef3c7', text: '#78350f' },
};

const colorFor = (position: string | null | undefined) => (
    COLORS[String(position ?? '')] ?? { bg: '#f3f4f6', text: '#111827' }
);

describe('resolveWishChipPresentation', () => {
    it('keeps the role colour when the day has no wish', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [], colorFor);

        expect(chip.style).toBeNull();
        expect(chip.showStrike).toBe(false);
        expect(chip.ringClass).toBe('');
        expect(chip.title).toBe('Dr. Müller');
    });

    it('paints a service wish in that service colour', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'service', position: 'Frühschicht', status: 'pending' },
        ], colorFor);

        expect(chip.style).toMatchObject({ backgroundColor: '#dbeafe', color: '#1e3a8a' });
        expect(chip.style?.backgroundImage).toBeUndefined();
        expect(chip.showStrike).toBe(false);
        expect(chip.ringClass).toBe('ring-1 ring-green-500');
        expect(chip.title).toContain('Dienstwunsch: Frühschicht');
    });

    it('uses the service colour plus a strike for an avoidance wish', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'avoid_service', position: 'Spätschicht', status: 'pending' },
        ], colorFor);

        expect(chip.style).toMatchObject({ backgroundColor: '#fef3c7' });
        expect(chip.showStrike).toBe(true);
        expect(chip.ringClass).toBe('ring-1 ring-rose-500');
        expect(chip.title).toContain('Dienst vermeiden: Spätschicht');
    });

    it('keeps "kein Dienst" red regardless of any service colour', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'no_service', status: 'approved' },
        ], colorFor);

        expect(chip.style).toMatchObject({
            backgroundColor: NO_SERVICE_WISH_COLOR.bg,
            color: NO_SERVICE_WISH_COLOR.text,
        });
        expect(chip.showStrike).toBe(true);
        expect(chip.title).toContain('Kein Dienst (genehmigt)');
    });

    it('splits the chip into one segment per wish when several exist', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'service', position: 'Frühschicht', status: 'pending' },
            { type: 'avoid_service', position: 'Spätschicht', status: 'pending' },
        ], colorFor);

        expect(chip.style?.backgroundImage).toBe(
            'linear-gradient(90deg, #dbeafe 0.0000% 50.0000%, #fef3c7 50.0000% 100.0000%)',
        );
        // The first wish keeps the base colour, the strike summarises the rest.
        expect(chip.style?.backgroundColor).toBe('#dbeafe');
        expect(chip.showStrike).toBe(true);
        expect(chip.title).toContain('Dienstwunsch: Frühschicht');
        expect(chip.title).toContain('Dienst vermeiden: Spätschicht');
    });

    it('names the status of every wish in the hover text', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'service', position: 'Frühschicht', status: 'noted', reason: 'Kita-Tag' },
        ], colorFor);

        expect(chip.title).toContain('(vermerkt)');
        expect(chip.title).toContain('Grund: Kita-Tag');
    });

    it('flags a high-priority wish in the hover text', () => {
        const chip = resolveWishChipPresentation('Dr. Müller', [
            { type: 'service', position: 'Frühschicht', status: 'pending', priority: 'high' },
        ], colorFor);

        expect(chip.title).toContain('Hohe Priorität');
    });
});
