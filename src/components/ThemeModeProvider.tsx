import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
    applyThemeToDocument,
    readStoredThemeSettings,
    resolveThemeMode,
    systemPrefersDark,
    writeStoredThemeSettings,
} from '@/theme/themeMode';
import type { ResolvedTheme, ThemeMode, ThemeSettings } from '@/theme/themeMode';

interface ThemeModeContextValue extends ThemeSettings {
    /** The concrete theme after resolving `system`. */
    resolvedMode: ResolvedTheme;
    setMode: (mode: ThemeMode) => void;
    setBrightness: (brightness: number) => void;
}

const ThemeModeContext = createContext<ThemeModeContextValue | null>(null);

/**
 * Provides the light/dark theme and the day-mode brightness.
 *
 * The stored preference is read during the first render (not in an effect) so
 * the correct theme is applied before the app paints — otherwise every load
 * would flash light before switching to dark.
 */
export function ThemeModeProvider({ children }: { children: React.ReactNode }) {
    const [settings, setSettings] = useState<ThemeSettings>(() => {
        const stored = readStoredThemeSettings();
        // Apply before the first paint of the children.
        applyThemeToDocument(resolveThemeMode(stored.mode, systemPrefersDark()), stored.brightness);
        return stored;
    });
    const [prefersDark, setPrefersDark] = useState<boolean>(() => systemPrefersDark());

    // Follow the OS preference while `mode === 'system'`.
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;

        const query = window.matchMedia('(prefers-color-scheme: dark)');
        const handleChange = (event: MediaQueryListEvent) => { setPrefersDark(event.matches); };

        setPrefersDark(query.matches);
        query.addEventListener('change', handleChange);
        return () => { query.removeEventListener('change', handleChange); };
    }, []);

    const resolvedMode = resolveThemeMode(settings.mode, prefersDark);

    useEffect(() => {
        applyThemeToDocument(resolvedMode, settings.brightness);
    }, [resolvedMode, settings.brightness]);

    const setMode = useCallback((mode: ThemeMode) => {
        setSettings((prev) => {
            const next = { ...prev, mode };
            writeStoredThemeSettings(next);
            return next;
        });
    }, []);

    const setBrightness = useCallback((brightness: number) => {
        setSettings((prev) => {
            const next = { ...prev, brightness };
            writeStoredThemeSettings(next);
            return next;
        });
    }, []);

    const value = useMemo<ThemeModeContextValue>(() => ({
        mode: settings.mode,
        brightness: settings.brightness,
        resolvedMode,
        setMode,
        setBrightness,
    }), [settings.mode, settings.brightness, resolvedMode, setMode, setBrightness]);

    return (
        <ThemeModeContext.Provider value={value}>
            {children}
        </ThemeModeContext.Provider>
    );
}

export function useThemeMode(): ThemeModeContextValue {
    const context = useContext(ThemeModeContext);
    if (!context) {
        throw new Error('useThemeMode must be used inside a ThemeModeProvider');
    }
    return context;
}
