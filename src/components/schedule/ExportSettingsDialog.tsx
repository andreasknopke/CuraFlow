import type { ReactNode } from 'react';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { FileSpreadsheet } from 'lucide-react';
import { db } from '@/api/client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { NAME_MODE_OPTIONS } from '@/components/schedule/scheduleBoardHelpers';
import {
    EXPORT_NAME_MODE_SETTING_KEY,
    EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY,
    EXPORT_NAME_LAYOUT_SETTING_KEY,
    EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY,
    EXPORT_STAFF_PLAN_LABEL_MODE_SETTING_KEY,
    EXPORT_NAME_LAYOUT_OPTIONS,
    EXPORT_STAFF_PLAN_LABEL_MODE_OPTIONS,
    getScheduleExportSettingsFromSettings,
} from '@/components/schedule/exportSettings';

interface ExportSettingsDialogProps {
    trigger: ReactNode;
    /**
     * Adds the Mitarbeiterplan section. Its cells hold services rather than
     * staff names, so the settings above do not apply to it — the section is
     * only shown from views that export positions.
     */
    showStaffPlanLabels?: boolean;
}

/**
 * Tenant-wide settings for the schedule Microsoft Excel export, configured
 * directly in the plan toolbar (not hidden in the admin area).
 *
 * The print template follows the per-user 'Ansicht anpassen' settings, so only
 * the Excel output is configured here.
 */
export default function ExportSettingsDialog({ trigger, showStaffPlanLabels = false }: ExportSettingsDialogProps) {
    const queryClient = useQueryClient();

    const { data: settings = [] } = useQuery({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    const updateSettingMutation = useMutation({
        mutationFn: async ({ key, value }: { key: string; value: string }) => {
            const existing = (settings as Array<{ key: string; id: string }>).find((s) => s.key === key);
            if (existing) {
                return db.SystemSetting.update(existing.id, { value });
            }
            return db.SystemSetting.create({ key, value });
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['systemSettings'] }),
    });

    const { nameMode, includeTimeslots, nameLayout, includeDemoTimes, staffPlanLabelMode } = getScheduleExportSettingsFromSettings(settings);

    return (
        <Dialog>
            <DialogTrigger asChild>
                {trigger}
            </DialogTrigger>
            <DialogContent className="max-w-md">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                        Excel-Export Einstellungen
                    </DialogTitle>
                    <p className="text-xs text-slate-500">
                        Gilt mandantenweit für den Excel-Export aus Wochenplan und
                        Dienstbesetzung. PDF-Export und Druckvorlage folgen der
                        persönlichen Einstellung „Ansicht anpassen".
                    </p>
                </DialogHeader>

                <div className="space-y-5 py-2">
                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <Label className="text-sm font-semibold text-slate-700">Namensdarstellung</Label>
                        <p className="text-xs text-slate-500">
                            Legt fest, wie Mitarbeiternamen im Excel-Export geschrieben werden (gilt mandantenweit).
                        </p>
                        <Select
                            value={nameMode}
                            onValueChange={(value) => { updateSettingMutation.mutate({ key: EXPORT_NAME_MODE_SETTING_KEY, value }); }}
                        >
                            <SelectTrigger className="w-full h-8 bg-surface" data-testid="export-name-mode-select">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {NAME_MODE_OPTIONS.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="export-name-layout" className="text-sm font-semibold text-slate-700">Anordnung bei mehreren Mitarbeitern</Label>
                            <p className="text-xs text-slate-500">
                                Legt fest, ob mehrere Mitarbeiter pro Zelle unter- oder nebeneinander geschrieben werden.
                            </p>
                        </div>
                        <Select
                            value={nameLayout}
                            onValueChange={(value) => { updateSettingMutation.mutate({ key: EXPORT_NAME_LAYOUT_SETTING_KEY, value }); }}
                        >
                            <SelectTrigger id="export-name-layout" className="w-full h-8 bg-surface" data-testid="export-name-layout-select">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {EXPORT_NAME_LAYOUT_OPTIONS.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="export-include-timeslots" className="text-sm font-semibold text-slate-700">Zeitangaben exportieren</Label>
                            <p className="text-xs text-slate-500">
                                Exportiert unter jedem Namen die Dienstzeit (von-bis), so wie im Wochenplan angezeigt.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Zeitangaben mit abbilden</span>
                            <Switch
                                id="export-include-timeslots"
                                checked={includeTimeslots}
                                onCheckedChange={(checked) => { updateSettingMutation.mutate({ key: EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY, value: checked ? 'true' : 'false' }); }}
                            />
                        </div>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="export-include-demo-times" className="text-sm font-semibold text-slate-700">Demonstrationen &amp; Konsile</Label>
                            <p className="text-xs text-slate-500">
                                Zeigt die hinterlegte Uhrzeit neben dem Zeilennamen an, so wie im Wochenplan. Ist kein Zeitangaben-Export gewünscht, bleibt diese Option unabhängig davon wirksam.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Uhrzeiten mit abbilden</span>
                            <Switch
                                id="export-include-demo-times"
                                checked={includeDemoTimes}
                                onCheckedChange={(checked) => { updateSettingMutation.mutate({ key: EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY, value: checked ? 'true' : 'false' }); }}
                            />
                        </div>
                    </div>

                    {showStaffPlanLabels && (
                        <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                            <div className="space-y-0.5">
                                <Label htmlFor="export-staff-plan-label-mode" className="text-sm font-semibold text-slate-700">Einträge im Mitarbeiterplan</Label>
                                <p className="text-xs text-slate-500">
                                    Legt fest, wie Dienste in den Zellen des Mitarbeiterplans geschrieben werden. Kürzel sparen deutlich Breite, was besonders im Monatsexport zählt.
                                </p>
                            </div>
                            <Select
                                value={staffPlanLabelMode}
                                onValueChange={(value) => { updateSettingMutation.mutate({ key: EXPORT_STAFF_PLAN_LABEL_MODE_SETTING_KEY, value }); }}
                            >
                                <SelectTrigger id="export-staff-plan-label-mode" className="w-full h-8 bg-surface" data-testid="export-staff-plan-label-mode-select">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {EXPORT_STAFF_PLAN_LABEL_MODE_OPTIONS.map((option) => (
                                        <SelectItem key={option.value} value={option.value}>
                                            {option.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
