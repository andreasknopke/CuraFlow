import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, db } from '@/api/client';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Settings, ShieldCheck, Mail, RefreshCw } from 'lucide-react';
import SectionConfigDialog from '@/components/settings/SectionConfigDialog';
import { useAuth } from '@/components/AuthProvider';
import { PLAN_RELEASE_STATUS_LABELS, PLAN_RELEASE_STATUSES, type PlanReleaseStatus, type SystemSetting, type Workplace } from '@/types';

interface ApprovalRules {
  service_requires_approval: boolean;
  no_service_requires_approval: boolean;
  position_overrides: Record<string, boolean>;
  auto_create_shift_on_approval: boolean;
}

export default function AdminSettings() {
    const queryClient = useQueryClient();
    const { can } = useAuth();

    const { data: settings = [] } = useQuery<SystemSetting[]>({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
        staleTime: 10 * 60 * 1000, // 10 Minuten
        refetchOnWindowFocus: false,
    });

    const { data: workplaces = [] } = useQuery<Workplace[]>({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list(),
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    const updateSettingMutation = useMutation({
        mutationFn: async ({ key, value }: { key: string; value: string }) => {
            const existing = settings.find((s: SystemSetting) => s.key === key);
            if (existing) {
                return db.SystemSetting.update(existing.id, { value });
            } else {
                return db.SystemSetting.create({ key, value });
            }
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['systemSettings'] })
    });

    const { data: minimumReleaseStatus = 'released' } = useQuery<PlanReleaseStatus>({
        queryKey: ['plan-release-minimum-status'],
        queryFn: () => api.getMinimumReleaseStatus(),
    });
    const updateMinimumReleaseStatus = useMutation({
        mutationFn: (status: PlanReleaseStatus) => api.setMinimumReleaseStatus(status),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['plan-release-minimum-status'] });
            await queryClient.invalidateQueries({ queryKey: ['plan-release'] });
        },
    });

    const wishDeadlineMonths: string = settings.find((s: SystemSetting) => s.key === 'wish_deadline_months')?.value || '';
    const wishReminderEnabled: boolean = settings.find((s: SystemSetting) => s.key === 'wish_reminder_email_enabled')?.value === 'true';

    // Tisoware absence import policy of this tenant (see server/utils/tisowareImportSettings.ts).
    const tisowareImportEnabled: boolean = settings.find((s: SystemSetting) => s.key === 'tisoware_import_mode')?.value !== 'never';

    // Approval Settings
    const approvalSettingRaw: string | undefined = settings.find((s: SystemSetting) => s.key === 'wish_approval_rules')?.value ?? undefined;
    const approvalRules: ApprovalRules = approvalSettingRaw ? JSON.parse(approvalSettingRaw) : {
        service_requires_approval: true,
        no_service_requires_approval: false,
        position_overrides: {}, // { "Dienst Hintergrund": false } means this position doesn't require approval
        auto_create_shift_on_approval: false // If true, automatically create shift entry when wish is approved
    };

    const updateApprovalRules = (newRules: ApprovalRules) => {
        updateSettingMutation.mutate({
            key: 'wish_approval_rules',
            value: JSON.stringify(newRules)
        });
    };

    // Get service positions (Dienste category)
    const servicePositions: Workplace[] = workplaces
        .filter((w: Workplace) => w.category === 'Dienste')
        .sort((a: Workplace, b: Workplace) => (a.order || 0) - (b.order || 0));

    return (
        <div className="space-y-6" data-testid="admin-settings-panel">
            <div className="bg-surface p-6 rounded-lg shadow-sm border border-slate-200">
                <div className="flex items-center gap-3 mb-6">
                    <div className="p-2 bg-slate-100 rounded-lg">
                        <Settings className="w-5 h-5 text-slate-600" />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">System-Einstellungen</h3>
                        <p className="text-sm text-slate-500">Globale Konfigurationen für die Anwendung</p>
                    </div>
                </div>

                <div className="max-w-xl space-y-6">
                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label>Einsendefrist für Wünsche</Label>
                            <p className="text-xs text-slate-500">Vorlaufzeit in Monaten (z.B. 2 = Eingabe nur für Termine, die mind. 2 Monate in der Zukunft liegen).</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <Input
                                type="number"
                                min="0"
                                max="24"
                                data-testid="admin-settings-wish-deadline-months"
                                placeholder="Keine Frist"
                                value={wishDeadlineMonths}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => { updateSettingMutation.mutate({ key: 'wish_deadline_months', value: e.target.value }); }}
                                className="h-9 w-32 bg-surface"
                            />
                            <span className="text-sm text-slate-600">Monate im Voraus</span>
                        </div>

                        {wishDeadlineMonths && parseInt(wishDeadlineMonths) > 0 && (
                            <div className="flex items-start gap-3 pt-3 mt-3 border-t border-slate-200">
                                <Checkbox
                                    id="wish-reminder-email"
                                    data-testid="admin-settings-wish-reminder-email"
                                    checked={wishReminderEnabled}
                                    onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                        key: 'wish_reminder_email_enabled',
                                        value: checked ? 'true' : 'false'
                                    }); }}
                                    className="mt-0.5"
                                />
                                <div className="space-y-1">
                                    <Label htmlFor="wish-reminder-email" className="cursor-pointer flex items-center gap-2 text-slate-900">
                                        <Mail className="w-4 h-4 text-blue-500" />
                                        Erinnerungsmail 2 Wochen vor Sperrtermin
                                    </Label>
                                    <p className="text-xs text-slate-500">
                                        Alle Mitarbeiter werden automatisch per E-Mail erinnert, ihre Dienstwünsche einzutragen,
                                        14 Tage bevor der Eintragungszeitraum abläuft.
                                    </p>
                                </div>
                            </div>
                        )}

                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="admin-settings-qualification-training-mode" className="text-sm font-semibold text-slate-700">
                                Ausbildungsmodus (Qualifikationsprüfung)
                            </Label>
                            <p className="text-xs text-slate-500">
                                Wenn aktiviert, dürfen Mitarbeiter ohne Pflicht-Qualifikation auf einen Arbeitsplatz
                                eingeplant werden, wenn bereits ein qualifizierter Kollege am selben Tag dort eingeteilt ist
                                (z.B. Ausbildung unter Aufsicht). Standardmäßig aktiviert.
                                Wenn deaktiviert, müssen alle eingeteilten Mitarbeiter die Pflicht-Qualifikation besitzen.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Unqualifizierte als zweite Person zulassen</span>
                            <Switch
                                id="admin-settings-qualification-training-mode"
                                data-testid="admin-settings-qualification-training-mode"
                                checked={settings.find((s: SystemSetting) => s.key === 'qualification_training_mode')?.value !== 'false'}
                                onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                    key: 'qualification_training_mode',
                                    value: checked ? 'true' : 'false'
                                }); }}
                            />
                        </div>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="admin-settings-show-unavailable-absence-conflicts" className="text-sm font-semibold text-slate-700">
                                Konfliktprüfung nach dem Login
                            </Label>
                            <p className="text-xs text-slate-500">
                                Nach dem nächtlichen Tisoware-Update prüft CuraFlow zentrale Abwesenheiten
                                (z. B. Krank, Urlaub, „Nicht verfügbar“) gegen die aktuellen
                                Arbeitsplatz-Einteilungen und zeigt offene Konflikte nach dem Login als Dialog
                                an. Deaktivieren Sie diese Option, um die Prüfung und den Dialog
                                vollständig abzuschalten.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Konflikte nach dem Login anzeigen</span>
                            <Switch
                                id="admin-settings-show-unavailable-absence-conflicts"
                                data-testid="admin-settings-show-unavailable-absence-conflicts"
                                checked={settings.find((s: SystemSetting) => s.key === 'absence_conflicts_show_unavailable')?.value !== 'false'}
                                onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                    key: 'absence_conflicts_show_unavailable',
                                    value: checked ? 'true' : 'false'
                                }); }}
                            />
                        </div>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="admin-settings-auto-frei-auto-replace" className="text-sm font-semibold text-slate-700">
                                Automatisches Frei am Folgetag
                            </Label>
                            <p className="text-xs text-slate-500">
                                Dienste mit „Autom. Freistellen“ buchen am nächsten Werktag „Frei“.
                                Ist dieser Tag bereits belegt, fragt CuraFlow normalerweise nach.
                                Aktivieren Sie diese Option, um den Eintrag immer ohne Rückfrage
                                durch „Frei“ zu ersetzen. Planer können das zusätzlich für ihre
                                Sitzung im Dialog festlegen.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Belegten Folgetag ohne Rückfrage ersetzen</span>
                            <Switch
                                id="admin-settings-auto-frei-auto-replace"
                                data-testid="admin-settings-auto-frei-auto-replace"
                                checked={settings.find((s: SystemSetting) => s.key === 'auto_frei_auto_replace')?.value === 'true'}
                                onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                    key: 'auto_frei_auto_replace',
                                    value: checked ? 'true' : 'false'
                                }); }}
                            />
                        </div>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="admin-settings-training-rotation-mirror" className="text-sm font-semibold text-slate-700">
                                Spiegelmodus Rotationsplaner
                            </Label>
                            <p className="text-xs text-slate-500">
                                Zeigt die im Rotationsplaner eingeteilten Arbeitsplätze automatisch im
                                Wochenplan an, solange sie nicht manuell anders belegt wurden. Manuelle
                                Einteilungen und Abwesenheiten verdrängen den Spiegel; ein entfernter
                                Spiegel-Chip kommt nicht zurück. Ist der Modus aktiv, wird der
                                Rotationsplaner nicht mehr manuell in den Wochenplan übertragen.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Arbeitsplätze aus dem Rotationsplaner spiegeln</span>
                            <Switch
                                id="admin-settings-training-rotation-mirror"
                                data-testid="admin-settings-training-rotation-mirror"
                                checked={settings.find((s: SystemSetting) => s.key === 'training_rotation_mirror')?.value === 'true'}
                                onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                    key: 'training_rotation_mirror',
                                    value: checked ? 'true' : 'false'
                                }); }}
                            />
                        </div>
                    </div>

                    <div className="border p-4 rounded-lg bg-slate-50 space-y-3">
                        <div className="space-y-0.5">
                            <Label htmlFor="admin-settings-tisoware-import-mode" className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                                <RefreshCw className="w-4 h-4 text-blue-500" />
                                Abwesenheiten-Import (Tisoware)
                            </Label>
                            <p className="text-xs text-slate-500">
                                „Täglich“ übernimmt die Abwesenheiten jede Nacht um 01:30 Uhr.
                                „Nie“ schaltet den Import für diesen Mandanten vollständig ab —
                                auch beim Öffnen des Abwesenheitsmoduls.
                            </p>
                        </div>
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-slate-700">Täglich automatisch importieren</span>
                            <Switch
                                id="admin-settings-tisoware-import-mode"
                                data-testid="admin-settings-tisoware-import-mode"
                                checked={tisowareImportEnabled}
                                onCheckedChange={(checked: boolean | string) => { updateSettingMutation.mutate({
                                    key: 'tisoware_import_mode',
                                    value: checked ? 'daily' : 'never'
                                }); }}
                            />
                        </div>
                    </div>
                </div>
            </div>

            <div className="bg-surface p-6 rounded-lg shadow-sm border border-slate-200" data-testid="admin-settings-plan-release">
                <div className="flex items-center gap-3 mb-4">
                    <div className="p-2 bg-emerald-100 rounded-lg">
                        <ShieldCheck className="w-5 h-5 text-emerald-600" />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">Planfreigaben</h3>
                        <p className="text-sm text-slate-500">Mandantenweite Sichtbarkeit für alle Dienst- und Einsatzpläne</p>
                    </div>
                </div>
                <div className="max-w-xl">
                    <Label htmlFor="admin-settings-minimum-release-status">Mindeststatus für Nicht-Admins</Label>
                    <p className="mb-3 text-xs text-slate-500">
                        Nicht-Admins sehen Pläne erst ab diesem Status. Die Einstellung gilt mandantenweit für Dienstpläne und Einsatzpläne.
                    </p>
                    <select
                        id="admin-settings-minimum-release-status"
                        aria-label="Mindeststatus für Nicht-Admins"
                        className="h-9 w-full max-w-xs rounded-md border border-slate-300 bg-surface px-3 text-sm"
                        value={minimumReleaseStatus}
                        disabled={!can('can_release_plans')}
                        onChange={(event) => updateMinimumReleaseStatus.mutate(event.target.value as PlanReleaseStatus)}
                    >
                        {PLAN_RELEASE_STATUSES.map((status) => (
                            <option key={status} value={status}>{PLAN_RELEASE_STATUS_LABELS[status]}</option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Approval Rules Section */}
            <div className="bg-surface p-6 rounded-lg shadow-sm border border-slate-200">
                <div className="flex items-center gap-3 mb-6">
                    <div className="p-2 bg-amber-100 rounded-lg">
                        <ShieldCheck className="w-5 h-5 text-amber-600" />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">Genehmigungspflicht für Wünsche</h3>
                        <p className="text-sm text-slate-500">Festlegen, welche Wunscharten eine Admin-Genehmigung erfordern</p>
                    </div>
                </div>

                <div className="max-w-xl space-y-6">
                    {/* General Rules */}
                    <div className="border p-4 rounded-lg bg-slate-50 space-y-4">
                        <Label className="text-sm font-semibold text-slate-700">Allgemeine Regeln</Label>

                        <div className="flex items-center justify-between py-2 border-b border-slate-200">
                            <div>
                                <p className="font-medium text-slate-900">Dienstwunsch</p>
                                <p className="text-xs text-slate-500">Wunsch für einen bestimmten Dienst</p>
                            </div>
                            <Switch
                                data-testid="admin-settings-service-requires-approval"
                                checked={approvalRules.service_requires_approval}
                                onCheckedChange={(checked: boolean) => { updateApprovalRules({
                                    ...approvalRules,
                                    service_requires_approval: checked
                                }); }}
                            />
                        </div>

                        <div className="flex items-center justify-between py-2">
                            <div>
                                <p className="font-medium text-slate-900">Kein Dienst</p>
                                <p className="text-xs text-slate-500">Wunsch, an einem Tag keinen Dienst zu haben</p>
                            </div>
                            <Switch
                                data-testid="admin-settings-no-service-requires-approval"
                                checked={approvalRules.no_service_requires_approval}
                                onCheckedChange={(checked: boolean) => { updateApprovalRules({
                                    ...approvalRules,
                                    no_service_requires_approval: checked
                                }); }}
                            />
                        </div>

                        <div className="flex items-center justify-between py-2 border-t border-slate-200 pt-4 mt-2">
                            <div>
                                <p className="font-medium text-slate-900">Bei Genehmigung im Dienstplan eintragen</p>
                                <p className="text-xs text-slate-500">Genehmigte Dienstwünsche automatisch als Schicht anlegen</p>
                            </div>
                            <Switch
                                data-testid="admin-settings-auto-create-shift-on-approval"
                                checked={approvalRules.auto_create_shift_on_approval}
                                onCheckedChange={(checked: boolean) => { updateApprovalRules({
                                    ...approvalRules,
                                    auto_create_shift_on_approval: checked
                                }); }}
                            />
                        </div>
                    </div>

                    {/* Position Overrides */}
                    {servicePositions.length > 0 && (
                        <div className="border p-4 rounded-lg bg-slate-50 space-y-4">
                            <div className="space-y-0.5">
                                <Label className="text-sm font-semibold text-slate-700">Ausnahmen für Dienstpositionen</Label>
                                <p className="text-xs text-slate-500">
                                    Überschreibt die allgemeine Regel für "Dienstwunsch". Deaktiviert = keine Genehmigung nötig für diese Position.
                                </p>
                            </div>

                            <div className="space-y-2 max-h-64 overflow-y-auto">
                                {servicePositions.map((pos: Workplace) => {
                                    const positionOverride: boolean | undefined = approvalRules.position_overrides?.[pos.name];
                                    // If no override, inherit from general rule
                                    const effectiveValue: boolean = positionOverride !== undefined
                                        ? positionOverride
                                        : approvalRules.service_requires_approval;
                                    const isOverridden: boolean = positionOverride !== undefined;

                                    return (
                                        <div
                                            key={pos.id}
                                            className={`flex items-center justify-between py-2 px-3 rounded-md ${
                                                isOverridden ? 'bg-amber-50 border border-amber-200' : 'bg-surface border border-slate-200'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                <span className="font-medium text-slate-900">{pos.name}</span>
                                                {isOverridden && (
                                                    <span className="text-xs bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">
                                                        Überschrieben
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Switch
                                                    checked={effectiveValue}
                                                    onCheckedChange={(checked: boolean) => {
                                                        const newOverrides = { ...approvalRules.position_overrides };
                                                        // If setting to same as general rule, remove override
                                                        if (checked === approvalRules.service_requires_approval) {
                                                            delete newOverrides[pos.name];
                                                        } else {
                                                            newOverrides[pos.name] = checked;
                                                        }
                                                        updateApprovalRules({
                                                            ...approvalRules,
                                                            position_overrides: newOverrides
                                                        });
                                                    }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <p className="text-xs text-slate-500 italic">
                        Wünsche ohne Genehmigungspflicht werden automatisch mit Status "Genehmigt" erstellt.
                    </p>
                </div>
            </div>

            <div className="bg-surface p-6 rounded-lg shadow-sm border border-slate-200">
                <div className="flex items-center gap-3 mb-3">
                    <div className="p-2 bg-indigo-100 rounded-lg">
                        <Settings className="w-5 h-5 text-indigo-600" />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">Bereichs-Captions</h3>
                        <p className="text-sm text-slate-500">Mandantenspezifische Bezeichnungen für Bereiche und Standard-Arbeitsbereiche.</p>
                    </div>
                </div>
                <div className="flex items-center justify-between border rounded-lg p-4 bg-slate-50">
                    <p className="text-sm text-slate-600">
                        Passen Sie Begriffe wie Abwesenheiten, Anwesenheiten, Dienste, Rotationen oder Demos für den aktiven Mandanten an.
                    </p>
                    <SectionConfigDialog />
                </div>
            </div>
        </div>
    );
}
