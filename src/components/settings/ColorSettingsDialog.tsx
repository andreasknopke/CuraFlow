import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { db } from "@/api/client";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Palette, RefreshCcw } from 'lucide-react';
import { useTeamRoles, DEFAULT_TEAM_ROLES } from './TeamRoleSettings';
import { getWorkplaceCategoryNames } from '@/utils/workplaceCategoryUtils';
import { DEFAULT_COLORS, getDefaultRotationColor, type ColorValue } from '@/utils/colorDefaults';
import type { ColorSetting, Workplace, SystemSetting } from '@/types';

interface ColorSettings {
  sections: Record<string, ColorValue>;
  roles: Record<string, ColorValue>;
  absences: Record<string, ColorValue>;
  positions: Record<string, ColorValue>;
}

interface ColorRowProps {
  name: string;
  category: string;
  colors: ColorValue;
  onChange: (name: string, category: string, type: 'bg' | 'text', value: string) => void;
  onReset: (name: string, category: string) => void;
}

interface DebouncedColorInputProps {
  value: string;
  onChange: (value: string) => void;
}

interface ColorSettingFormData {
    name: string;
    category: string;
    bg_color: string;
    text_color: string;
}

export default function ColorSettingsDialog({
    triggerTestId,
}: {
    /** `data-testid` of the palette trigger, so each view's toolbar is targetable. */
    triggerTestId?: string;
} = {}) {
    const queryClient = useQueryClient();
    const [activeTab, setActiveTab] = useState("roles");

    const { data: colorSettings = [] } = useQuery<ColorSetting[]>({
        queryKey: ['colorSettings'],
        queryFn: () => db.ColorSetting.list(),
    });

    const { data: workplaces = [] } = useQuery<Workplace[]>({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list(),
    });

    const createOrUpdateMutation = useMutation({
        mutationFn: async (data: ColorSettingFormData) => {
            const existing = colorSettings.find((s: ColorSetting) => s.name === data.name && s.category === data.category);
            if (existing) {
                return db.ColorSetting.update(existing.id, data as unknown as Record<string, unknown>);
            } else {
                return db.ColorSetting.create(data as unknown as Record<string, unknown>);
            }
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['colorSettings'] })
    });

    const handleColorChange = (name: string, category: string, type: 'bg' | 'text', value: string) => {
        const current = getColor(name, category);
        const newData = {
            name,
            category,
            bg_color: type === 'bg' ? value : current.bg,
            text_color: type === 'text' ? value : current.text
        };
        createOrUpdateMutation.mutate(newData);
    };

    const getColor = (name: string, category: string, index?: number): ColorValue => {
        const setting = colorSettings.find((s: ColorSetting) => s.name === name && s.category === category);
        if (setting) return { bg: setting.bg_color ?? '#ffffff', text: setting.text_color ?? '#000000' };
        
        // Fallback to defaults
        if (category === 'section') return DEFAULT_COLORS.sections[name] || { bg: "#e2e8f0", text: "#1e293b" };
        if (category === 'role') return DEFAULT_COLORS.roles[name] || { bg: "#f3f4f6", text: "#1f2937" };
        if (category === 'position') return DEFAULT_COLORS.positions[name] || { bg: "#f1f5f9", text: "#1e293b" };
        if (category === 'rotation') return getDefaultRotationColor(index ?? 0);
        if (category === 'absence') return DEFAULT_COLORS.absences[name] || { bg: "#64748b", text: "#ffffff" };
        return { bg: "#ffffff", text: "#000000" };
    };

    const resetToDefault = (name: string, category: string) => {
        const existing = colorSettings.find((s: ColorSetting) => s.name === name && s.category === category);
        if (existing) {
            db.ColorSetting.delete(existing.id).then(() => {
                queryClient.invalidateQueries({ queryKey: ['colorSettings'] });
            });
        }
    };

    const { data: systemSettings = [] } = useQuery<SystemSetting[]>({
        queryKey: ['color-settings-systemSettings'],
        queryFn: () => db.SystemSetting.list(),
        staleTime: 5 * 60 * 1000,
    });

    // Kombiniere Standard-Bereiche mit dynamisch hinzugefügten Custom-Kategorien
    const customCategoryNames = getWorkplaceCategoryNames(systemSettings);
    const sectionsList = Array.from(new Set([...Object.keys(DEFAULT_COLORS.sections), ...customCategoryNames]));
    // Dynamisch Rollen aus DB laden statt hardcoded
    const { roleNames: dynamicRoles } = useTeamRoles();
    const rolesList = dynamicRoles.length > 0 ? dynamicRoles : DEFAULT_TEAM_ROLES.map(r => r.name);
    const positionsList = workplaces.map((w: Workplace) => w.name).sort();
    const rotationsList = workplaces.filter((w: Workplace) => w.category === 'Rotationen').sort((a: Workplace, b: Workplace) => (a.order || 0) - (b.order || 0));
    const absencesList = Object.keys(DEFAULT_COLORS.absences);

    return (
        <Dialog>
            <DialogTrigger asChild>
                <Button variant="outline" size="icon" title="Farben anpassen" data-testid={triggerTestId}>
                    <Palette className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Farbeinstellungen</DialogTitle>
                </DialogHeader>
                
                <Tabs value={activeTab} onValueChange={setActiveTab}>
                    <TabsList className="grid w-full grid-cols-5">
                        <TabsTrigger value="roles">Funktionen</TabsTrigger>
                        <TabsTrigger value="positions">Arbeitsplätze</TabsTrigger>
                        <TabsTrigger value="rotations">Rotationen</TabsTrigger>
                        <TabsTrigger value="absences">Abwesenheiten</TabsTrigger>
                        <TabsTrigger value="sections">Bereiche</TabsTrigger>
                    </TabsList>

                    <TabsContent value="sections" className="space-y-4 mt-4">
                        {sectionsList.map(name => (
                            <ColorRow 
                                key={name} 
                                name={name} 
                                category="section" 
                                colors={getColor(name, 'section')}
                                onChange={handleColorChange}
                                onReset={resetToDefault}
                            />
                        ))}
                    </TabsContent>

                    <TabsContent value="roles" className="space-y-4 mt-4">
                        {rolesList.map(name => (
                            <ColorRow 
                                key={name} 
                                name={name} 
                                category="role" 
                                colors={getColor(name, 'role')}
                                onChange={handleColorChange}
                                onReset={resetToDefault}
                            />
                        ))}
                    </TabsContent>

                    <TabsContent value="positions" className="space-y-4 mt-4">
                        {positionsList.map((name: string) => (
                            <ColorRow 
                                key={name} 
                                name={name} 
                                category="position" 
                                colors={getColor(name, 'position')}
                                onChange={handleColorChange}
                                onReset={resetToDefault}
                            />
                        ))}
                    </TabsContent>

                    <TabsContent value="rotations" className="space-y-4 mt-4">
                        {rotationsList.length === 0 ? (
                            <p className="text-sm text-slate-500 italic">Keine Rotationen konfiguriert. Bitte fügen Sie unter "Arbeitsplätze" Einträge in der Kategorie "Rotationen" hinzu.</p>
                        ) : rotationsList.map((wp: Workplace, index: number) => (
                            <ColorRow 
                                key={wp.name} 
                                name={wp.name} 
                                category="rotation" 
                                colors={getColor(wp.name, 'rotation', index)}
                                onChange={handleColorChange}
                                onReset={resetToDefault}
                            />
                        ))}
                    </TabsContent>

                    <TabsContent value="absences" className="space-y-4 mt-4">
                        {absencesList.map(name => (
                            <ColorRow 
                                key={name} 
                                name={name} 
                                category="absence" 
                                colors={getColor(name, 'absence')}
                                onChange={handleColorChange}
                                onReset={resetToDefault}
                            />
                        ))}
                    </TabsContent>
                </Tabs>
            </DialogContent>
        </Dialog>
    );
}

function ColorRow({ name, category, colors, onChange, onReset }: ColorRowProps) {
    return (
        <div className="flex items-center justify-between p-3 border rounded-lg bg-slate-50/50">
            <div className="flex items-center gap-3">
                <div 
                    className="w-16 h-8 rounded border shadow-sm flex items-center justify-center text-xs font-medium"
                    style={{ backgroundColor: colors.bg, color: colors.text }}
                >
                    Test
                </div>
                <span className="font-medium text-sm">{name}</span>
            </div>
            
            <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-slate-500">Hintergrund</Label>
                    <DebouncedColorInput 
                        value={colors.bg}
                        onChange={(val) => { onChange(name, category, 'bg', val); }}
                    />
                </div>

                <div className="flex flex-col gap-1">
                    <Label className="text-[10px] text-slate-500">Text</Label>
                    <DebouncedColorInput 
                        value={colors.text}
                        onChange={(val) => { onChange(name, category, 'text', val); }}
                    />
                </div>

                <Button 
                    variant="ghost" 
                    size="icon" 
                    onClick={() => { onReset(name, category); }}
                    title="Zurücksetzen"
                    className="mt-4"
                >
                    <RefreshCcw className="w-4 h-4 text-slate-400" />
                </Button>
            </div>
        </div>
    );
}

function DebouncedColorInput({ value, onChange }: DebouncedColorInputProps) {
    const [localValue, setLocalValue] = useState(value);

    useEffect(() => {
        setLocalValue(value);
    }, [value]);

    useEffect(() => {
        const timer = setTimeout(() => {
            if (localValue !== value) {
                onChange(localValue);
            }
        }, 500);
        return () => { clearTimeout(timer); };
    }, [localValue, onChange, value]);

    return (
        <div className="flex items-center gap-2">
            <Input 
                type="color" 
                value={localValue}
                onChange={(e) => { setLocalValue(e.target.value); }}
                className="w-12 h-8 p-1 cursor-pointer"
            />
            <span className="text-xs font-mono text-slate-400">{localValue}</span>
        </div>
    );
}
