/**
 * Theme mode — how light/dark is decided and how the day brightness is applied.
 *
 * Two independent knobs:
 *  - `mode`       light / dark / system
 *  - `brightness` day-mode surface brightness, 80–100 %
 *
 * The palette itself lives in `src/index.css` (`--cf-*` tokens) and is consumed
 * by `tailwind.config.js`. This module only flips the `dark` class and writes
 * `--cf-bg-brightness`; it knows nothing about specific colours.
 *
 * The preference is stored per device in localStorage rather than on the user
 * record: it has to be applied before the first paint, and the user record only
 * arrives after an API round-trip — reading it from there would flash the wrong
 * theme on every load.
 *
 * @module theme/themeMode
 */

export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeSettings {
    mode: ThemeMode;
    /** Day-mode surface brightness in percent (100 = pure white). */
    brightness: number;
}

export const THEME_STORAGE_KEY = 'curaflow.theme';

export const MIN_DAY_BRIGHTNESS = 85;
export const MAX_DAY_BRIGHTNESS = 100;

/**
 * Preset steps for the brightness control. A short list beats a slider on a
 * touch screen in a ward office, and every step is a nameable choice.
 */
export const DAY_BRIGHTNESS_STEPS: ReadonlyArray<{ value: number; label: string }> = [
    { value: 100, label: 'Hell' },
    { value: 95, label: 'Normal' },
    { value: 90, label: 'Gedämpft' },
    { value: 85, label: 'Sehr gedämpft' },
];

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
    mode: 'system',
    brightness: MAX_DAY_BRIGHTNESS,
};

const isThemeMode = (value: unknown): value is ThemeMode =>
    value === 'light' || value === 'dark' || value === 'system';

/** Clamp and normalise a brightness value; anything unusable falls back to 100. */
export function normalizeBrightness(value: unknown): number {
    const parsed = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(parsed)) return MAX_DAY_BRIGHTNESS;
    return Math.min(MAX_DAY_BRIGHTNESS, Math.max(MIN_DAY_BRIGHTNESS, Math.round(parsed)));
}

/** Parse a stored settings payload, tolerating junk and older shapes. */
export function parseThemeSettings(raw: unknown): ThemeSettings {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_THEME_SETTINGS };
    const candidate = raw as Record<string, unknown>;
    return {
        mode: isThemeMode(candidate.mode) ? candidate.mode : DEFAULT_THEME_SETTINGS.mode,
        brightness: candidate.brightness === undefined
            ? MAX_DAY_BRIGHTNESS
            : normalizeBrightness(candidate.brightness),
    };
}

/** Resolve `system` against the OS preference. */
export function resolveThemeMode(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
    if (mode === 'system') return prefersDark ? 'dark' : 'light';
    return mode;
}

/** Read the stored preference, or the defaults when storage is unavailable. */
export function readStoredThemeSettings(): ThemeSettings {
    try {
        const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_THEME_SETTINGS };
        return parseThemeSettings(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_THEME_SETTINGS };
    }
}

/** Persist the preference; storage failures must never break the UI. */
export function writeStoredThemeSettings(settings: ThemeSettings): void {
    try {
        window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        /* private mode / quota — the theme still applies for this session */
    }
}

/**
 * Apply the resolved theme to the document.
 *
 * The `dark` class is what every `dark:` utility keys off (Tailwind
 * `darkMode: ["class"]`), and `--cf-bg-brightness` drives the day-mode surface
 * lightness in `index.css`.
 */
export function applyThemeToDocument(resolved: ResolvedTheme, brightness: number): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.style.setProperty('--cf-bg-brightness', String(normalizeBrightness(brightness)));
}

/** Whether the OS currently prefers a dark UI. */
export function systemPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
