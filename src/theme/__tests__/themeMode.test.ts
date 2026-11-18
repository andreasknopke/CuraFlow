import { describe, expect, it } from 'vitest';
import {
    DAY_BRIGHTNESS_STEPS,
    DEFAULT_THEME_SETTINGS,
    MAX_DAY_BRIGHTNESS,
    MIN_DAY_BRIGHTNESS,
    normalizeBrightness,
    parseThemeSettings,
    resolveThemeMode,
} from '../themeMode';

describe('resolveThemeMode', () => {
    it('returns the explicit mode unchanged', () => {
        expect(resolveThemeMode('light', true)).toBe('light');
        expect(resolveThemeMode('dark', false)).toBe('dark');
    });

    it('follows the OS preference for "system"', () => {
        expect(resolveThemeMode('system', true)).toBe('dark');
        expect(resolveThemeMode('system', false)).toBe('light');
    });
});

describe('normalizeBrightness', () => {
    it('keeps a value inside the allowed range', () => {
        expect(normalizeBrightness(90)).toBe(90);
        expect(normalizeBrightness(85)).toBe(85);
    });

    it('clamps values outside the range', () => {
        expect(normalizeBrightness(10)).toBe(MIN_DAY_BRIGHTNESS);
        expect(normalizeBrightness(1000)).toBe(MAX_DAY_BRIGHTNESS);
    });

    it('falls back to the brightest value for unusable input', () => {
        expect(normalizeBrightness(Number.NaN)).toBe(MAX_DAY_BRIGHTNESS);
        expect(normalizeBrightness('nonsense')).toBe(MAX_DAY_BRIGHTNESS);
    });

    it('rounds fractional percentages', () => {
        expect(normalizeBrightness(92.6)).toBe(93);
    });
});

describe('parseThemeSettings', () => {
    it('returns the defaults for junk payloads', () => {
        expect(parseThemeSettings(null)).toEqual(DEFAULT_THEME_SETTINGS);
        expect(parseThemeSettings('dark')).toEqual(DEFAULT_THEME_SETTINGS);
        expect(parseThemeSettings(42)).toEqual(DEFAULT_THEME_SETTINGS);
    });

    it('accepts a known mode and brightness', () => {
        expect(parseThemeSettings({ mode: 'dark', brightness: 88 }))
            .toEqual({ mode: 'dark', brightness: 88 });
    });

    it('drops an unknown mode but keeps the brightness', () => {
        expect(parseThemeSettings({ mode: 'neon', brightness: 90 }))
            .toEqual({ mode: DEFAULT_THEME_SETTINGS.mode, brightness: 90 });
    });

    it('defaults a missing brightness to the brightest value', () => {
        expect(parseThemeSettings({ mode: 'light' }).brightness).toBe(MAX_DAY_BRIGHTNESS);
    });
});

describe('DAY_BRIGHTNESS_STEPS', () => {
    it('offers steps inside the allowed range, brightest first', () => {
        expect(DAY_BRIGHTNESS_STEPS.length).toBeGreaterThan(1);
        expect(DAY_BRIGHTNESS_STEPS[0].value).toBe(MAX_DAY_BRIGHTNESS);
        for (const step of DAY_BRIGHTNESS_STEPS) {
            expect(step.value).toBeGreaterThanOrEqual(MIN_DAY_BRIGHTNESS);
            expect(step.value).toBeLessThanOrEqual(MAX_DAY_BRIGHTNESS);
            expect(step.label.length).toBeGreaterThan(0);
        }
    });

    it('has no duplicate values', () => {
        const values = DAY_BRIGHTNESS_STEPS.map((step) => step.value);
        expect(new Set(values).size).toBe(values.length);
    });
});
