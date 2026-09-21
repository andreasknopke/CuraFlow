/**
 * Tenant-wide Excel export settings (Scheduler area).
 *
 * Stored as SystemSetting key/value pairs so they apply to every user of the
 * tenant, mirroring other scheduler-wide settings (e.g. workplace_categories).
 */

import type { ScheduleNameMode } from '@/types';
import { isScheduleNameMode } from '@/types/schedule';

/** Staff-name representation used in Excel exports. */
export const EXPORT_NAME_MODE_SETTING_KEY = 'excel_export_name_mode';

/** Whether shift times (von-bis) are exported under each name. */
export const EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY = 'excel_export_include_timeslots';

/** How multiple staff entries in one cell are arranged. */
export type ExportNameLayout = 'stacked' | 'inline';

export const EXPORT_NAME_LAYOUT_SETTING_KEY = 'excel_export_name_layout';

/**
 * Whether the times of "Demonstrationen & Konsile" rows are exported.
 * Those workplaces store their time as free text on the workplace instead of
 * a timeslot, so they need their own switch.
 */
export const EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY = 'excel_export_include_demo_times';

export const EXPORT_NAME_LAYOUT_OPTIONS: ReadonlyArray<{ value: ExportNameLayout; label: string }> = [
    { value: 'stacked', label: 'Namen untereinander' },
    { value: 'inline', label: 'Namen nebeneinander' },
];

/** Name mode used when no tenant setting exists yet (legacy default: Kürzel). */
export const DEFAULT_EXPORT_NAME_MODE: ScheduleNameMode = 'initials';

/** Timeslot export enabled when no tenant setting exists yet. */
export const DEFAULT_EXPORT_INCLUDE_TIMESLOTS = true;

/** Cell layout used when no tenant setting exists yet (legacy: untereinander). */
export const DEFAULT_EXPORT_NAME_LAYOUT: ExportNameLayout = 'stacked';

/** Demo/Konsil times are exported when no tenant setting exists yet. */
export const DEFAULT_EXPORT_INCLUDE_DEMO_TIMES = true;

const EXPORT_NAME_LAYOUTS: ReadonlyArray<ExportNameLayout> = EXPORT_NAME_LAYOUT_OPTIONS.map((option) => option.value);

export interface ScheduleExportSettings {
    nameMode: ScheduleNameMode;
    includeTimeslots: boolean;
    nameLayout: ExportNameLayout;
    includeDemoTimes: boolean;
}

const isExportNameLayout = (value: unknown): value is ExportNameLayout =>
    typeof value === 'string' && (EXPORT_NAME_LAYOUTS as ReadonlyArray<string>).includes(value);

/** Extract the tenant-wide export settings from a SystemSetting list. */
export const getScheduleExportSettingsFromSettings = (
    settings: Array<{ key?: string | null; value?: string | null }> | null | undefined,
): ScheduleExportSettings => {
    let nameMode: ScheduleNameMode = DEFAULT_EXPORT_NAME_MODE;
    let includeTimeslots = DEFAULT_EXPORT_INCLUDE_TIMESLOTS;
    let nameLayout: ExportNameLayout = DEFAULT_EXPORT_NAME_LAYOUT;
    let includeDemoTimes = DEFAULT_EXPORT_INCLUDE_DEMO_TIMES;

    for (const setting of settings ?? []) {
        if (setting.key === EXPORT_NAME_MODE_SETTING_KEY && isScheduleNameMode(setting.value)) {
            nameMode = setting.value;
        }
        if (setting.key === EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY) {
            if (setting.value === 'true') includeTimeslots = true;
            if (setting.value === 'false') includeTimeslots = false;
        }
        if (setting.key === EXPORT_NAME_LAYOUT_SETTING_KEY && isExportNameLayout(setting.value)) {
            nameLayout = setting.value;
        }
        if (setting.key === EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY) {
            if (setting.value === 'true') includeDemoTimes = true;
            if (setting.value === 'false') includeDemoTimes = false;
        }
    }

    return { nameMode, includeTimeslots, nameLayout, includeDemoTimes };
};
