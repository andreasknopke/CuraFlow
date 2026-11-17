import { describe, expect, it } from 'vitest';
import {
    TINT_CLASS,
    TINT_WASH_CLASS,
    chipColorStyle,
    isTintedStyle,
    resolveChipPaint,
    tintProps,
} from '../colorTint';

/**
 * Configured colours must reach the DOM as CSS variables, never as a resolved
 * background — an inline `backgroundColor` beats the `cf-tint` class and pins the
 * element to the light theme, which is what made the chips glare in dark mode.
 */
describe('tintProps', () => {
    it('returns the full-strength tint class and the variables', () => {
        const { className, style } = tintProps('#dbeafe', '#1e3a8a');

        expect(className).toBe(TINT_CLASS);
        expect(style).toMatchObject({ '--cf-tint-bg': '#dbeafe', '--cf-tint-text': '#1e3a8a' });
    });

    it('returns the wash class with a strength for row tints', () => {
        const { className, style } = tintProps('#fee2e2', '#991b1b', 20);

        expect(className).toBe(TINT_WASH_CLASS);
        expect(style).toMatchObject({
            '--cf-tint-bg': '#fee2e2',
            '--cf-tint-text': '#991b1b',
            '--cf-tint-strength': '20%',
        });
    });

    it('omits a missing text colour instead of writing an empty property', () => {
        const { style } = tintProps('#dbeafe', null);

        expect(style).toMatchObject({ '--cf-tint-bg': '#dbeafe' });
        expect(style).not.toHaveProperty('--cf-tint-text');
    });
});

describe('chipColorStyle', () => {
    it('carries the raw pair for consumers that need a real colour', () => {
        const style = chipColorStyle('#fef3c7', '#92400e');

        expect(style.backgroundColor).toBe('#fef3c7');
        expect(style.color).toBe('#92400e');
    });

    it('also carries the tint variables', () => {
        const style = chipColorStyle('#fef3c7', '#92400e');

        expect(style['--cf-tint-bg']).toBe('#fef3c7');
        expect(style['--cf-tint-text']).toBe('#92400e');
    });
});

describe('resolveChipPaint', () => {
    it('drops the literal background of a tinted chip', () => {
        const { className, style } = resolveChipPaint(chipColorStyle('#dbeafe', '#1e40af'));

        expect(className).toBe(TINT_CLASS);
        // An inline background would win over the class and lock the chip to the
        // light theme — exactly the bug this guards against.
        expect(style).not.toHaveProperty('backgroundColor');
        expect(style).not.toHaveProperty('color');
        expect(style).toMatchObject({ '--cf-tint-bg': '#dbeafe', '--cf-tint-text': '#1e40af' });
    });

    it('leaves a literal colour untouched', () => {
        const literal = { backgroundColor: '#fef3c7', color: '#92400e', backgroundImage: 'linear-gradient(90deg, red 50%, blue 50%)' };

        const { className, style } = resolveChipPaint(literal);

        expect(className).toBe('');
        expect(style).toEqual({});
    });

    it('handles a missing style', () => {
        expect(resolveChipPaint(undefined)).toEqual({ className: '', style: {} });
        expect(resolveChipPaint(null)).toEqual({ className: '', style: {} });
    });
});

describe('isTintedStyle', () => {
    it('is true for a chip colour and false for a literal one', () => {
        expect(isTintedStyle(chipColorStyle('#dbeafe', '#1e40af'))).toBe(true);
        expect(isTintedStyle({ backgroundColor: '#dbeafe', color: '#1e40af' })).toBe(false);
        expect(isTintedStyle(undefined)).toBe(false);
    });
});
