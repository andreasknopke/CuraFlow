import type { SystemSetting } from '@/types';

/**
 * Placement settings — the single source of truth for parsing tenant system
 * settings into the shapes the placement/validation layer consumes.
 *
 * Before this module, the same settings were parsed independently in the
 * ShiftValidator, the auto-fill engine, the cost function and the cell
 * renderers — so a change to a setting's meaning had to be mirrored in four
 * places. These pure functions are that one place.
 */

/**
 * Absence positions that block a placement in the reduced auto-fill eligibility
 * model. Kept here so the engine and any future consumer agree on which
 * positions count as "the doctor is not available".
 */
export const ABSENCE_BLOCKING_POSITIONS: readonly string[] = [
    'Frei',
    'Krank',
    'Urlaub',
    'Dienstreise',
    'Nicht verfügbar',
];

/** Default absence-blocking rules. Missing keys in stored settings inherit these. */
const ABSENCE_RULE_DEFAULTS: Record<string, boolean> = {
    Urlaub: true,
    Schichturlaub: true,
    Krank: true,
    Frei: true,
    Dienstreise: false,
    'Nicht verfügbar': true,
};

/**
 * Parse `absence_blocking_rules`. "Nicht verfügbar" blocks like "Frei"
 * (blocker, overridable). Missing keys inherit the defaults so legacy rows
 * without the key are not silently unblocked.
 */
export function parseAbsenceBlockingRules(
    systemSettings: SystemSetting[],
): Record<string, boolean> {
    const setting = systemSettings.find(s => s.key === 'absence_blocking_rules');
    if (!setting) return { ...ABSENCE_RULE_DEFAULTS };
    try {
        return { ...ABSENCE_RULE_DEFAULTS, ...JSON.parse(setting.value || '{}') };
    } catch {
        return { ...ABSENCE_RULE_DEFAULTS };
    }
}

/**
 * Training mode (Ausbildungsmodus). Default ON: an unqualified doctor may be
 * placed under a qualified colleague. Only an explicit `'false'` disables it.
 */
export function parseTrainingMode(systemSettings: SystemSetting[]): boolean {
    return systemSettings.find(s => s.key === 'qualification_training_mode')?.value !== 'false';
}

export interface ServiceLimits {
    foreground: number;
    background: number;
    weekend: number;
}

/** Parse per-day service limits (foreground / background / weekend). */
export function parseServiceLimits(systemSettings: SystemSetting[]): ServiceLimits {
    const get = (key: string, def: string): number =>
        parseInt(systemSettings.find(s => s.key === key)?.value || def);
    return {
        foreground: get('limit_fore_services', '4'),
        background: get('limit_back_services', '12'),
        weekend: get('limit_weekend_services', '1'),
    };
}

export interface StaffingMinimum {
    qualificationId: string;
    qualificationName?: string;
    min: number;
}

/**
 * Parse qualification-based staffing minimums (`availability_thresholds`),
 * falling back to the legacy `min_present_specialists` / `min_present_assistants`
 * keys. `qualificationMap` is needed only for the legacy migration path.
 */
export function parseStaffingMinimums(
    systemSettings: SystemSetting[],
    qualificationMap: Record<string, { id: string; name: string }>,
): StaffingMinimum[] {
    const raw = systemSettings.find(s => s.key === 'availability_thresholds')?.value;
    if (raw) {
        try {
            return JSON.parse(raw);
        } catch {
            /* fall through to legacy migration */
        }
    }
    const get = (key: string, def: string | null): number =>
        parseInt(systemSettings.find(s => s.key === key)?.value || def || '0');
    const oldSpec = get('min_present_specialists', null);
    const oldAsst = get('min_present_assistants', null);
    const migrated: StaffingMinimum[] = [];
    if (oldSpec !== 0) {
        const faId = Object.values(qualificationMap).find(q => q.name === 'Facharzt')?.id;
        if (faId) migrated.push({ qualificationId: String(faId), qualificationName: 'Facharzt', min: oldSpec });
    }
    if (oldAsst !== 0) {
        const aaId = Object.values(qualificationMap).find(q => q.name === 'Assistenzarzt')?.id;
        if (aaId) migrated.push({ qualificationId: String(aaId), qualificationName: 'Assistenzarzt', min: oldAsst });
    }
    return migrated;
}
