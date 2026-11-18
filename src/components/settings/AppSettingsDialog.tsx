import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { db } from "@/api/client";
import { 
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter 
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Settings, AlertTriangle, Ban, Info, Plus, Trash2 } from 'lucide-react';
import { useQualifications } from '@/hooks/useQualifications';
import type { SystemSetting } from '@/types';
import type { Qualification } from '@/hooks/useQualifications';

interface ThresholdEntry {
    qualificationId: string;
    qualificationName: string;
    min: number;
}

export default function AppSettingsDialog() {
    const [isOpen, setIsOpen] = useState(false);
    const queryClient = useQueryClient();

    // --- Settings ---
    const { data: settings = [] } = useQuery<SystemSetting[]>({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
    });

    const updateSettingMutation = useMutation({
        mutationFn: async ({ key, value }: { key: string; value: string }) => {
            const existing = settings.find(s => s.key === key);
            if (existing) {
                return db.SystemSetting.update(existing.id, { value });
            } else {
                return db.SystemSetting.create({ key, value });
            }
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['systemSettings'] })
    });

    // --- Absence Rules ---
    const defaultRules: Record<string, boolean> = {
        "Urlaub": true, "Krank": true, "Frei": true, "Dienstreise": false, "Nicht verfügbar": true
    };
    const rulesSetting = settings.find((s: SystemSetting) => s.key === 'absence_blocking_rules');
    const absenceRules: Record<string, boolean> = rulesSetting ? JSON.parse(rulesSetting.value ?? 'null') : defaultRules;

    const toggleAbsenceRule = (type: string) => {
        const newRules = { ...absenceRules, [type]: !absenceRules[type] };
        updateSettingMutation.mutate({ key: 'absence_blocking_rules', value: JSON.stringify(newRules) });
    };

    const showSchoolHolidays: boolean = settings.find(s => s.key === 'show_school_holidays')?.value !== 'false';
    
    const defaultVisibleTypes: string[] = ["Urlaub", "Krank", "Frei", "Dienstreise", "Nicht verfügbar"];
    const rawVisibleTypes = settings.find(s => s.key === 'overview_visible_types')?.value;
    const visibleTypes: string[] = rawVisibleTypes ? JSON.parse(rawVisibleTypes) : defaultVisibleTypes;

    const monthsPerRow: string = settings.find(s => s.key === 'vacation_months_per_row')?.value || '3';

    // ─── Verfügbarkeits-Grenzwerte (qualifikationsbasiert) ───
    const { qualifications } = useQualifications();
    const rawThresholds = settings.find(s => s.key === 'availability_thresholds')?.value;
    const [thresholds, setThresholds] = useState<ThresholdEntry[]>([]);

    useEffect(() => {
        if (rawThresholds) {
            try { setThresholds(JSON.parse(rawThresholds)); } catch { setThresholds([]); }
        } else {
            // Migration: alte Schlüssel in neues Format überführen
            const oldSpec = parseInt(settings.find(s => s.key === 'min_present_specialists')?.value || '');
            const oldAsst = parseInt(settings.find(s => s.key === 'min_present_assistants')?.value || '');
            if (!isNaN(oldSpec) || !isNaN(oldAsst)) {
                const migrated: ThresholdEntry[] = [];
                if (!isNaN(oldSpec)) {
                    // Versuche "Facharzt"-Qualifikation zu finden
                    const faQual = qualifications.find((q: Qualification) => q.name === 'Facharzt');
                    if (faQual) migrated.push({ qualificationId: String(faQual.id), qualificationName: faQual.name, min: oldSpec });
                }
                if (!isNaN(oldAsst)) {
                    const aaQual = qualifications.find((q: Qualification) => q.name === 'Assistenzarzt');
                    if (aaQual) migrated.push({ qualificationId: String(aaQual.id), qualificationName: aaQual.name, min: oldAsst });
                }
                if (migrated.length > 0) {
                    setThresholds(migrated);
                    updateSettingMutation.mutate({ key: 'availability_thresholds', value: JSON.stringify(migrated) });
                }
            }
        }
    }, [rawThresholds, settings, qualifications]);

    // Verfügbare Qualifikationen (noch nicht in thresholds)
    const usedQualIds = new Set(thresholds.map(t => t.qualificationId));
    const availableQualifications = qualifications.filter(q => !usedQualIds.has(String(q.id)));

    const addThreshold = () => {
        if (availableQualifications.length === 0) return;
        const q = availableQualifications[0];
        const newEntry = { qualificationId: String(q.id), qualificationName: q.name, min: 1 };
        const updated = [...thresholds, newEntry];
        setThresholds(updated);
        updateSettingMutation.mutate({ key: 'availability_thresholds', value: JSON.stringify(updated) });
    };

    const updateThreshold = (index: number, field: string, value: number | string) => {
        const updated = thresholds.map((t, i) => {
            if (i !== index) return t;
            if (field === 'qualificationId') {
                const q = qualifications.find(q => String(q.id) === value);
                return { ...t, qualificationId: String(value), qualificationName: q ? q.name : t.qualificationName };
            }
            if (field === 'qualificationName') {
                return { ...t, qualificationName: String(value) };
            }
            if (field === 'min') {
                return { ...t, min: value as number };
            }
            return t;
        });
        setThresholds(updated);
        updateSettingMutation.mutate({ key: 'availability_thresholds', value: JSON.stringify(updated) });
    };

    const removeThreshold = (index: number) => {
        const updated = thresholds.filter((_, i) => i !== index);
        setThresholds(updated);
        updateSettingMutation.mutate({ key: 'availability_thresholds', value: JSON.stringify(updated) });
    };

    const toggleVisibleType = (type: string) => {
        const newTypes = visibleTypes.includes(type) 
            ? visibleTypes.filter(t => t !== type)
            : [...visibleTypes, type];
        updateSettingMutation.mutate({ key: 'overview_visible_types', value: JSON.stringify(newTypes) });
    };

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                <Button variant="outline" size="icon" title="Einstellungen">
                    <Settings className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-sm:max-w-[95vw]">
                <DialogHeader>
                    <DialogTitle>Allgemeine Einstellungen</DialogTitle>
                </DialogHeader>
                
                <Tabs defaultValue="general">
                    <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="general">Allgemein</TabsTrigger>
                        <TabsTrigger value="rules">Konfliktregeln</TabsTrigger>
                    </TabsList>

                    <TabsContent value="general" className="space-y-4 py-4">
                        <div className="flex items-start gap-2 border p-3 rounded-lg bg-blue-50/50 border-blue-200">
                            <Info className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />
                            <div className="text-xs text-blue-700">
                                <p className="font-medium">Feiertage & Ferien werden zentral verwaltet</p>
                                <p className="mt-0.5">Bundesland-Einstellung und Korrekturen befinden sich im Master-Frontend und gelten für alle Mandanten.</p>
                            </div>
                        </div>

                        <div className="flex items-center justify-between border p-3 rounded-lg bg-slate-50">
                            <div className="space-y-0.5">
                                <Label>Schulferien anzeigen</Label>
                                <p className="text-xs text-slate-500">Grünliche Markierung in Jahresübersicht und anderen Kalendern.</p>
                            </div>
                            <Switch 
                                checked={showSchoolHolidays}
                                onCheckedChange={(checked) => { updateSettingMutation.mutate({ key: 'show_school_holidays', value: String(checked) }); }}
                            />
                        </div>

                        <div className="border p-3 rounded-lg bg-slate-50 space-y-3">
                            <div className="space-y-0.5">
                                <Label>Anzuzeigende Abwesenheitstypen (Jahresübersicht)</Label>
                                <p className="text-xs text-slate-500">Wählen Sie, welche Einträge in der Jahresübersicht sichtbar sein sollen.</p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {defaultVisibleTypes.map(type => (
                                    <div key={type} className="flex items-center space-x-2">
                                        <Switch 
                                            id={`type-${type}`}
                                            checked={visibleTypes.includes(type)}
                                            onCheckedChange={() => { toggleVisibleType(type); }}
                                        />
                                        <Label htmlFor={`type-${type}`} className="text-sm font-normal cursor-pointer">{type}</Label>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="border p-3 rounded-lg bg-slate-50 space-y-3">
                            <div className="space-y-0.5">
                                <Label>Darstellung Jahresübersicht</Label>
                                <p className="text-xs text-slate-500">Anzahl der angezeigten Monate pro Zeile.</p>
                            </div>
                            <Select 
                                value={monthsPerRow} 
                                onValueChange={(val) => { updateSettingMutation.mutate({ key: 'vacation_months_per_row', value: val }); }}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="1">1 Monat / Zeile</SelectItem>
                                    <SelectItem value="2">2 Monate / Zeile</SelectItem>
                                    <SelectItem value="3">3 Monate / Zeile</SelectItem>
                                    <SelectItem value="4">4 Monate / Zeile</SelectItem>
                                    <SelectItem value="6">6 Monate / Zeile</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="border p-3 rounded-lg bg-slate-50 space-y-3">
                            <div className="space-y-0.5">
                                <Label>Grenzwerte für Verfügbarkeit</Label>
                                <p className="text-xs text-slate-500">Minimale Anzahl anwesenden Personals pro Qualifikation (Warnung bei Unterschreitung).</p>
                            </div>
                            {thresholds.length === 0 && (
                                <p className="text-xs text-slate-400 italic">Keine Grenzwerte definiert. Klicken Sie auf "Grenzwert hinzufügen", um einen anzulegen.</p>
                            )}
                            {thresholds.map((t, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <Select
                                        value={t.qualificationId}
                                        onValueChange={(val) => { updateThreshold(idx, 'qualificationId', val); }}
                                    >
                                        <SelectTrigger className="h-8 flex-1">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {qualifications
                                                .filter(q => String(q.id) === t.qualificationId || !usedQualIds.has(String(q.id)) || usedQualIds.has(String(q.id)) && thresholds.findIndex(th => th.qualificationId === String(q.id)) === idx)
                                                .map(q => (
                                                <SelectItem key={q.id} value={String(q.id)}>
                                                    {q.name}{q.short_label ? ` (${q.short_label})` : ''}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Input 
                                        type="number" 
                                        min="0"
                                        value={t.min}
                                        onChange={(e) => { updateThreshold(idx, 'min', parseInt(e.target.value) || 0); }}
                                        className="h-8 w-20 text-center"
                                    />
                                    <Button 
                                        variant="ghost" 
                                        size="icon" 
                                        className="h-8 w-8 shrink-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                                        onClick={() => { removeThreshold(idx); }}
                                        title="Entfernen"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            ))}
                            <Button 
                                variant="outline" 
                                size="sm" 
                                className="w-full h-8 text-xs"
                                onClick={addThreshold}
                                disabled={availableQualifications.length === 0}
                            >
                                <Plus className="h-3 w-3 mr-1" /> Grenzwert hinzufügen
                            </Button>
                            {qualifications.length === 0 && (
                                <p className="text-xs text-amber-600">Bitte legen Sie zuerst Qualifikationen im Bereich "Qualifikationen" an.</p>
                            )}
                        </div>



                    </TabsContent>

                    <TabsContent value="rules" className="space-y-4 py-4">
                        <div className="border p-4 rounded-lg bg-slate-50">
                            <div className="mb-4">
                                <h4 className="font-medium text-sm">Konfliktregeln für Abwesenheiten</h4>
                                <p className="text-xs text-slate-500">
                                    Legen Sie fest, ob eine Abwesenheit die Einteilung in andere Dienste/Rotationen strikt blockiert oder nur eine Warnung erzeugt.
                                </p>
                            </div>
                            
                            <div className="space-y-2">
                                <div className="flex items-center justify-between text-xs font-medium text-slate-500 uppercase px-2 gap-2">
                                    <span>Abwesenheitsart</span>
                                    <span className="shrink-0">Verhalten bei Konflikt</span>
                                </div>
                                {["Urlaub", "Krank", "Frei", "Dienstreise", "Nicht verfügbar"].map(type => (
                                    <div key={type} className="flex items-center justify-between p-3 bg-surface rounded-lg border border-slate-200 shadow-sm gap-2">
                                        <div className="font-medium text-slate-900 text-sm shrink-0">{type}</div>
                                        <div className="flex items-center gap-3">
                                            <div className={`text-xs font-medium flex items-center gap-1 w-24 justify-end ${absenceRules[type] ? 'text-red-600' : 'text-amber-600'}`}>
                                                {absenceRules[type] ? (
                                                    <>
                                                        <Ban className="w-3 h-3" />
                                                        Blockieren
                                                    </>
                                                ) : (
                                                    <>
                                                        <AlertTriangle className="w-3 h-3" />
                                                        Warnung
                                                    </>
                                                )}
                                            </div>
                                            <Switch 
                                                checked={absenceRules[type]} 
                                                onCheckedChange={() => { toggleAbsenceRule(type); }}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </TabsContent>
                </Tabs>

                <DialogFooter>
                    <Button variant="ghost" onClick={() => { setIsOpen(false); }}>Schließen</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
