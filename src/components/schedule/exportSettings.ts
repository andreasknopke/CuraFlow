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

/** Name mode used when no tenant setting exists yet (legacy default: Kürzel). */
export const DEFAULT_EXPORT_NAME_MODE: ScheduleNameMode = 'initials';

/** Timeslot export enabled when no tenant setting exists yet. */
export const DEFAULT_EXPORT_INCLUDE_TIMESLOTS = true;

export interface ScheduleExportSettings {
    nameMode: ScheduleNameMode;
    includeTimeslots: boolean;
}

/** Extract the tenant-wide export settings from a SystemSetting list. */
export const getScheduleExportSettingsFromSettings = (
    settings: Array<{ key?: string | null; value?: string | null }> | null | undefined,
): ScheduleExportSettings => {
    let nameMode = DEFAULT_EXPORT_NAME_MODE;
    let includeTimeslots = DEFAULT_EXPORT_INCLUDE_TIMESLOTS;

    for (const setting of settings ?? []) {
        if (setting.key === EXPORT_NAME_MODE_SETTING_KEY && isScheduleNameMode(setting.value)) {
            nameMode = setting.value;
        }
        if (setting.key === EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY) {
            if (setting.value === 'true') includeTimeslots = true;
            if (setting.value === 'false') includeTimeslots = false;
        }
    }

    return { nameMode, includeTimeslots };
};
