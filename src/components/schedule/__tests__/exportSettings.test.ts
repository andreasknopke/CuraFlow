import { describe, expect, it } from 'vitest';
import {
    EXPORT_NAME_MODE_SETTING_KEY,
    EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY,
    EXPORT_NAME_LAYOUT_SETTING_KEY,
    EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY,
    EXPORT_STAFF_PLAN_LABEL_MODE_SETTING_KEY,
    DEFAULT_EXPORT_NAME_MODE,
    DEFAULT_EXPORT_INCLUDE_TIMESLOTS,
    DEFAULT_EXPORT_NAME_LAYOUT,
    DEFAULT_EXPORT_INCLUDE_DEMO_TIMES,
    DEFAULT_EXPORT_STAFF_PLAN_LABEL_MODE,
    getScheduleExportSettingsFromSettings,
} from '../exportSettings';

describe('getScheduleExportSettingsFromSettings', () => {
    it('returns legacy defaults for an empty settings list', () => {
        expect(getScheduleExportSettingsFromSettings([])).toEqual({
            nameMode: 'initials',
            includeTimeslots: true,
            nameLayout: 'stacked',
            includeDemoTimes: true,
            staffPlanLabelMode: 'full',
        });
        expect(getScheduleExportSettingsFromSettings(null)).toEqual({
            nameMode: DEFAULT_EXPORT_NAME_MODE,
            includeTimeslots: DEFAULT_EXPORT_INCLUDE_TIMESLOTS,
            nameLayout: DEFAULT_EXPORT_NAME_LAYOUT,
            includeDemoTimes: DEFAULT_EXPORT_INCLUDE_DEMO_TIMES,
            staffPlanLabelMode: DEFAULT_EXPORT_STAFF_PLAN_LABEL_MODE,
        });
        expect(getScheduleExportSettingsFromSettings(undefined)).toEqual({
            nameMode: DEFAULT_EXPORT_NAME_MODE,
            includeTimeslots: DEFAULT_EXPORT_INCLUDE_TIMESLOTS,
            nameLayout: DEFAULT_EXPORT_NAME_LAYOUT,
            includeDemoTimes: DEFAULT_EXPORT_INCLUDE_DEMO_TIMES,
            staffPlanLabelMode: DEFAULT_EXPORT_STAFF_PLAN_LABEL_MODE,
        });
    });

    it('reads all tenant settings', () => {
        const settings = [
            { key: EXPORT_NAME_MODE_SETTING_KEY, value: 'lastNameWithInitial' },
            { key: EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY, value: 'false' },
            { key: EXPORT_NAME_LAYOUT_SETTING_KEY, value: 'inline' },
            { key: EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY, value: 'false' },
            { key: EXPORT_STAFF_PLAN_LABEL_MODE_SETTING_KEY, value: 'abbreviation' },
        ];
        expect(getScheduleExportSettingsFromSettings(settings)).toEqual({
            nameMode: 'lastNameWithInitial',
            includeTimeslots: false,
            nameLayout: 'inline',
            includeDemoTimes: false,
            staffPlanLabelMode: 'abbreviation',
        });
    });

    it('keeps the default when the staff-plan label mode is invalid', () => {
        const settings = [{ key: EXPORT_STAFF_PLAN_LABEL_MODE_SETTING_KEY, value: 'short' }];
        expect(getScheduleExportSettingsFromSettings(settings).staffPlanLabelMode).toBe('full');
    });

    it('keeps the default when the stored name mode is invalid', () => {
        const settings = [
            { key: EXPORT_NAME_MODE_SETTING_KEY, value: 'surname' },
            { key: EXPORT_NAME_MODE_SETTING_KEY, value: '' },
        ];
        expect(getScheduleExportSettingsFromSettings(settings).nameMode).toBe('initials');
    });

    it('keeps the default when the include-timeslots value is invalid', () => {
        const settings = [{ key: EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY, value: 'maybe' }];
        expect(getScheduleExportSettingsFromSettings(settings).includeTimeslots).toBe(true);
    });

    it('keeps the default when the name-layout value is invalid', () => {
        const settings = [{ key: EXPORT_NAME_LAYOUT_SETTING_KEY, value: 'diagonal' }];
        expect(getScheduleExportSettingsFromSettings(settings).nameLayout).toBe('stacked');
    });

    it('keeps the default when the include-demo-times value is invalid', () => {
        const settings = [{ key: EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY, value: 'maybe' }];
        expect(getScheduleExportSettingsFromSettings(settings).includeDemoTimes).toBe(true);
    });

    it('expresses the demo-times switch independently of the shift times', () => {
        const settings = [
            { key: EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY, value: 'false' },
            { key: EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY, value: 'true' },
        ];
        const result = getScheduleExportSettingsFromSettings(settings);
        expect(result.includeTimeslots).toBe(false);
        expect(result.includeDemoTimes).toBe(true);
    });

    it('ignores unrelated settings', () => {
        const settings = [
            { key: 'workplace_categories', value: '[]' },
            { key: 'excel_export_other', value: 'true' },
        ];
        expect(getScheduleExportSettingsFromSettings(settings)).toEqual({
            nameMode: 'initials',
            includeTimeslots: true,
            nameLayout: 'stacked',
            includeDemoTimes: true,
            staffPlanLabelMode: 'full',
        });
    });
});
