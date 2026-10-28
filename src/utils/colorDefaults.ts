/**
 * CuraFlow — default colour palette for the plan views.
 *
 * These are the colours the plans fall back to when a tenant has not stored a
 * `ColorSetting` row for a name. They used to live in `ColorSettingsDialog`,
 * which forced every consumer — including pure resolvers — to import a React
 * component. Keeping them here lets the resolvers stay free of UI imports.
 *
 * @module utils/colorDefaults
 */

/** A background/text pair. */
export interface ColorValue {
  bg: string;
  text: string;
}

/** The colour buckets the Farben-Dialog edits. */
export interface ColorPalette {
  sections: Record<string, ColorValue>;
  roles: Record<string, ColorValue>;
  absences: Record<string, ColorValue>;
  /** Retained for fallback compatibility; no longer editable in the dialog. */
  positions: Record<string, ColorValue>;
}

/** Rotation palette, cycled when no rotation colour is configured. */
export const ROTATION_COLOR_PALETTE: readonly ColorValue[] = [
  { bg: '#3b82f6', text: '#ffffff' }, // blue-500
  { bg: '#6366f1', text: '#ffffff' }, // indigo-500
  { bg: '#22c55e', text: '#ffffff' }, // green-500
  { bg: '#ec4899', text: '#ffffff' }, // pink-500
  { bg: '#ef4444', text: '#ffffff' }, // red-500
  { bg: '#64748b', text: '#ffffff' }, // slate-500
  { bg: '#f59e0b', text: '#ffffff' }, // amber-500
  { bg: '#a855f7', text: '#ffffff' }, // purple-500
  { bg: '#06b6d4', text: '#ffffff' }, // cyan-500
  { bg: '#14b8a6', text: '#ffffff' }, // teal-500
];

/** Default configurations, matching the previously hardcoded values. */
export const DEFAULT_COLORS: ColorPalette = {
  sections: {
    Abwesenheiten: { bg: '#e2e8f0', text: '#1e293b' }, // slate-200, slate-800
    Dienste: { bg: '#dbeafe', text: '#1e3a8a' }, // blue-100, blue-900
    Rotationen: { bg: '#d1fae5', text: '#064e3b' }, // emerald-100, emerald-900
    'Demonstrationen & Konsile': { bg: '#fef3c7', text: '#78350f' }, // amber-100, amber-900
    Sonstiges: { bg: '#f3e8ff', text: '#581c87' }, // purple-100, purple-900
  },
  roles: {
    Chefarzt: { bg: '#fee2e2', text: '#991b1b' }, // red-100, red-800
    Oberarzt: { bg: '#dbeafe', text: '#1e40af' }, // blue-100, blue-800
    Facharzt: { bg: '#dcfce7', text: '#166534' }, // green-100, green-800
    Assistenzarzt: { bg: '#fef9c3', text: '#854d0e' }, // yellow-100, yellow-800
    'Nicht-Radiologe': { bg: '#e5e7eb', text: '#1f2937' }, // gray-200, gray-800
    MFA: { bg: '#dcfce7', text: '#166534' }, // green-100, green-800
    Pflegefachkraft: { bg: '#dbeafe', text: '#1e40af' }, // blue-100, blue-800
    KAPH: { bg: '#fef9c3', text: '#854d0e' }, // yellow-100, yellow-800
    'Studentische Hilfskraft': { bg: '#f1f5f9', text: '#1e293b' }, // slate-100, slate-800
    'Pflegerische Hilfskraft': { bg: '#f1f5f9', text: '#1e293b' }, // slate-100, slate-800
  },
  absences: {
    Urlaub: { bg: '#22c55e', text: '#ffffff' }, // green-500
    Schichturlaub: { bg: '#06b6d4', text: '#ffffff' }, // cyan-500
    Frei: { bg: '#64748b', text: '#ffffff' }, // slate-500
    Krank: { bg: '#ef4444', text: '#ffffff' }, // red-500
    Dienstreise: { bg: '#3b82f6', text: '#ffffff' }, // blue-500
    'Nicht verfügbar': { bg: '#f97316', text: '#ffffff' }, // orange-500
  },
  positions: {
    Frei: { bg: '#64748b', text: '#ffffff' }, // slate-500
    Krank: { bg: '#ef4444', text: '#ffffff' }, // red-500
    Urlaub: { bg: '#22c55e', text: '#ffffff' }, // green-500
    Dienstreise: { bg: '#3b82f6', text: '#ffffff' }, // blue-500
    'Nicht verfügbar': { bg: '#f97316', text: '#ffffff' }, // orange-500
    'Dienst Vordergrund': { bg: '#bfdbfe', text: '#1e3a8a' }, // blue-200
    'Dienst Hintergrund': { bg: '#bfdbfe', text: '#1e3a8a' },
    Spätdienst: { bg: '#bfdbfe', text: '#1e3a8a' },
    CT: { bg: '#a7f3d0', text: '#064e3b' }, // emerald-200
    MRT: { bg: '#a7f3d0', text: '#064e3b' },
    Sonographie: { bg: '#a7f3d0', text: '#064e3b' },
    Mammographie: { bg: '#a7f3d0', text: '#064e3b' },
    Angiographie: { bg: '#a7f3d0', text: '#064e3b' },
    'DL/konv. Rö': { bg: '#a7f3d0', text: '#064e3b' },
    Röntgen: { bg: '#a7f3d0', text: '#064e3b' },
  },
};

/** The rotation colour at `index`, cycling through the palette. */
export function getDefaultRotationColor(index: number): ColorValue {
  return ROTATION_COLOR_PALETTE[index % ROTATION_COLOR_PALETTE.length];
}
