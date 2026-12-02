import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, db } from "@/api/client";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { hasBillingModeOverride } from '@/utils/workTimeBilling';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Settings, Plus, Trash2, GripVertical, Loader2, X, FolderPlus, Clock } from 'lucide-react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import type { DropResult, DraggableProvided, DroppableProvided, DraggableStateSnapshot } from '@hello-pangea/dnd';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import TimeslotEditor from '@/components/admin/TimeslotEditor';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSectionConfig } from '@/components/settings/SectionConfigDialog';
import { getWorkplaceCategoriesFromSettings, categoryAllowsMultiple as getCategoryAllowsMultiple } from '@/utils/workplaceCategoryUtils';
import { resolveShiftAbbreviation } from '@/utils/shiftAbbreviation';
import { SERVICE_TYPES } from '@/components/settings/serviceTypes';
export { SERVICE_TYPES };
import WorkplaceQualificationEditor from '@/components/settings/WorkplaceQualificationEditor';
import type { Workplace, SystemSetting } from '@/types';

// ── Local types ──────────────────────────────────────────────────────────

/** Extended Workplace type with runtime-only fields not yet in the core model. */
interface WorkplaceExtended extends Workplace {
  show_in_service_plan?: boolean;
  [key: string]: unknown;
}

interface WorkplaceFormState {
    id?: string;
    name?: string;
    short_name?: string;
    category?: string;
    active_days?: number[];
    time?: string;
    allows_multiple?: boolean;
    timeslots_enabled?: boolean;
    default_overlap_tolerance_minutes?: number;
    work_time_percentage?: number;
    /** Pauschale — overrides the Arbeitszeit-Anteil with 0 %. */
    flat_rate?: boolean;
    /** Individuelle Abrechnung — overrides the Arbeitszeit-Anteil with 0 %. */
    individual_billing?: boolean;
    affects_availability?: boolean;
    allows_rotation_concurrently?: boolean;
    auto_off?: boolean;
    allows_absence_overlap?: boolean;
    consecutive_days_mode?: string;
    allows_consecutive_days?: boolean;
    min_staff?: number;
    optimal_staff?: number;
    service_type?: number;
    show_in_service_plan?: boolean;
    [key: string]: unknown;
}

interface WorkplaceCategory {
    name: string;
    allows_multiple?: boolean | null;
    [key: string]: unknown;
}

interface ServiceType {
    value: number;
    label: string;
    short: string;
    description: string;
    color: string;
}

// Default categories that always exist
const DEFAULT_CATEGORIES: string[] = ["Rotationen", "Demonstrationen & Konsile", "Dienste"];

export default function WorkplaceConfigDialog({
    defaultTab = "Rotationen",
    triggerTestId,
}: {
    defaultTab?: string;
    /** `data-testid` of the gear trigger, so each view's toolbar is targetable. */
    triggerTestId?: string;
}) {
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [activeTab, setActiveTab] = useState<string>(defaultTab);
    const queryClient = useQueryClient();
    const [localItems, setLocalItems] = useState<WorkplaceExtended[]>([]);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editForm, setEditForm] = useState<WorkplaceFormState>({});
    const [isRenaming, setIsRenaming] = useState<boolean>(false);
    const [showAddCategory, setShowAddCategory] = useState<boolean>(false);
    const [newCategoryName, setNewCategoryName] = useState<string>("");
    const [newCategoryAllowsMultiple, setNewCategoryAllowsMultiple] = useState<boolean>(true);
    const { getSectionName } = useSectionConfig();

    const { data: workplaces = [] } = useQuery<WorkplaceExtended[]>({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list() as unknown as Promise<WorkplaceExtended[]>,
    });

    const { data: settings = [] } = useQuery<SystemSetting[]>({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
    });

    const customCategories: WorkplaceCategory[] = useMemo(() => getWorkplaceCategoriesFromSettings(settings), [settings]);

    // Category names for tab display and lookup
    const customCategoryNames: string[] = useMemo(() => customCategories.map((c: WorkplaceCategory) => c.name), [customCategories]);

    // All available categories (defaults + custom)
    const allCategories: string[] = useMemo(() => {
        return [...DEFAULT_CATEGORIES, ...customCategoryNames];
    }, [customCategoryNames]);

    const updateSettingMutation = useMutation({
        mutationFn: async ({ key, value }: { key: string; value: string }) => {
            const existing = (settings).find((s: SystemSetting) => s.key === key);
            if (existing) {
                return db.SystemSetting.update(existing.id, { value });
            } else {
                return db.SystemSetting.create({ key, value });
            }
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['systemSettings'] })
    });

    useEffect(() => {
        if (workplaces.length > 0) {
            const filtered = workplaces
                .filter((w: Workplace) => w.category === activeTab)
                .sort((a: Workplace, b: Workplace) => (a.order || 0) - (b.order || 0));
            setLocalItems(filtered);
        }
    }, [workplaces, activeTab]);

    const createMutation = useMutation({
        mutationFn: (data: Record<string, unknown>) => db.Workplace.create(data),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workplaces'] })
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => db.Workplace.update(id, data),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workplaces'] })
    });

    const deleteMutation = useMutation({
        mutationFn: (id: string) => db.Workplace.delete(id),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workplaces'] })
    });

    const renamePositionMutation = useMutation({
        mutationFn: async ({ oldName, newName }: { oldName: string; newName: string }) => {
            return api.renamePosition(oldName, newName);
        }
    });

    const handleDragEnd = (result: DropResult) => {
        if (!result.destination) return;

        const items: WorkplaceExtended[] = Array.from(localItems);
        const [reorderedItem] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, reorderedItem);

        setLocalItems(items);

        // Persist order
        items.forEach((item: Workplace, index: number) => {
            if (item.order !== index + 1) {
                updateMutation.mutate({ id: item.id, data: { order: index + 1 } });
            }
        });
    };

    const handleAddNew = () => {
        const baseName = "Neue Position";
        const existingNames = new Set(localItems.map((i: WorkplaceExtended) => i.name));
        let name = baseName;
        let counter = 2;
        while (existingNames.has(name)) {
            name = `${baseName} ${counter}`;
            counter++;
        }

        const newItem: Record<string, unknown> = {
            name,
            category: activeTab,
            order: localItems.length + 1,
            active_days: [1, 2, 3, 4, 5], // Mo-Fr default
            time: "",
            allows_multiple: getCategoryAllowsMultiple(activeTab)
        };
        createMutation.mutate(newItem);
    };

    const handleAddCategory = async () => {
        const trimmedName = newCategoryName.trim();
        if (!trimmedName) {
            toast.error("Bitte geben Sie einen Namen ein");
            return;
        }
        if (allCategories.includes(trimmedName)) {
            toast.error("Diese Kategorie existiert bereits");
            return;
        }

        const newCategories = [...customCategories, { name: trimmedName, allows_multiple: newCategoryAllowsMultiple }];
        await updateSettingMutation.mutateAsync({
            key: 'workplace_categories',
            value: JSON.stringify(newCategories)
        });

        setNewCategoryName("");
        setNewCategoryAllowsMultiple(true);
        setShowAddCategory(false);
        setActiveTab(trimmedName);
        toast.success(`Kategorie "${trimmedName}" wurde erstellt`);
    };

    const handleDeleteCategory = async (categoryName: string) => {
        // Check if category has items
        const itemsInCategory: Workplace[] = workplaces.filter((w: Workplace) => w.category === categoryName);

        if (itemsInCategory.length > 0) {
            if (!confirm(`Die Kategorie "${categoryName}" enthält ${itemsInCategory.length} Einträge. Diese werden ebenfalls gelöscht. Fortfahren?`)) {
                return;
            }
            // Delete all items in category
            for (const item of itemsInCategory) {
                await deleteMutation.mutateAsync(item.id);
            }
        }

        const newCategories = customCategories.filter((c: WorkplaceCategory) => c.name !== categoryName);
        await updateSettingMutation.mutateAsync({
            key: 'workplace_categories',
            value: JSON.stringify(newCategories)
        });

        setActiveTab("Rotationen");
        toast.success(`Kategorie "${categoryName}" wurde gelöscht`);
    };

    const handleSaveEdit = async () => {
        if (!editingId) return;

        const originalItem = workplaces.find((w: Workplace) => w.id === editingId);
        if (!originalItem) return;
        const nameChanged = originalItem.name !== editForm.name;

        setIsRenaming(true);
        try {
            if (nameChanged) {
                await renamePositionMutation.mutateAsync({
                    oldName: originalItem.name,
                    newName: editForm.name || ''
                });
            }

            await updateMutation.mutateAsync({ id: editingId, data: editForm });
            setEditingId(null);
            setEditForm({});
        } catch (error: unknown) {
            console.error("Error saving:", error);
            alert("Fehler beim Speichern: " + (error instanceof Error ? error.message : String(error)));
        } finally {
            setIsRenaming(false);
        }
    };

    const handleDelete = (item: WorkplaceExtended) => {
        if (confirm(`Möchten Sie "${item.name}" wirklich löschen? Bestehende Dienste mit diesem Namen bleiben erhalten, werden aber nicht mehr im Plan angezeigt.`)) {
            deleteMutation.mutate(item.id);
        }
    };

    const toggleDay = (dayIndex: number) => {
        const currentDays: number[] = (editForm.active_days || []);
        const newDays = currentDays.includes(dayIndex)
            ? currentDays.filter((d: number) => d !== dayIndex)
            : [...currentDays, dayIndex];
        setEditForm({ ...editForm, active_days: newDays });
    };

    const startEdit = (item: WorkplaceExtended) => {
        setEditingId(item.id);
        setEditForm({ ...item } as unknown as WorkplaceFormState);
    };

    // Check if current tab is a custom category
    const isCustomCategory: boolean = customCategoryNames.includes(activeTab);

    /**
     * The label the matrix would show if the Kürzel field stays empty.
     *
     * Resolved through the same function the plan uses, so the grey hint cannot
     * disagree with the matrix: a configured short name wins there, otherwise
     * the name is abbreviated (absences keep their fixed code).
     */
    const derivedShortName: string = useMemo(() => {
        const name = String(editForm.name ?? '').trim();
        if (!name) return '';
        return resolveShiftAbbreviation({ name, short_name: null }, name);
    }, [editForm.name]);

    // Helper: Erlaubt diese Kategorie Mehrfachbesetzung?
    const categoryAllowsMultiple = (categoryName: string): boolean => {
        return getCategoryAllowsMultiple(categoryName, customCategories);
    };

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                <Button
                    variant="outline"
                    size="icon"
                    title={`${getSectionName('Rotationen')} & ${getSectionName('Demonstrationen & Konsile')} konfigurieren`}
                    data-testid={triggerTestId}
                >
                    <Settings className="h-4 w-4" />
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-3xl max-sm:max-w-[95vw] h-[85vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Konfiguration: Arbeitsplätze & Dienste</DialogTitle>
                </DialogHeader>

                <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
                    <div className="flex items-center gap-2">
                        <ScrollArea className="flex-1">
                            <TabsList className="inline-flex h-10 items-center justify-start rounded-md bg-muted p-1 text-muted-foreground w-auto">
                                {/* Default categories */}
                                <TabsTrigger value="Rotationen" className="text-xs">{getSectionName('Rotationen')}</TabsTrigger>
                                <TabsTrigger value="Demonstrationen & Konsile" className="text-xs">{getSectionName('Demonstrationen & Konsile')}</TabsTrigger>
                                <TabsTrigger value="Dienste" className="text-xs">{getSectionName('Dienste')}</TabsTrigger>

                                {/* Custom categories */}
                                {customCategoryNames.map((cat: string) => (
                                    <TabsTrigger key={cat} value={cat} className="text-xs group relative">
                                        {cat}
                                    </TabsTrigger>
                                ))}

                                <TabsTrigger value="Einstellungen" className="text-xs">⚙ Limits</TabsTrigger>
                            </TabsList>
                        </ScrollArea>

                        {/* Add category button */}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            onClick={() => { setShowAddCategory(true); }}
                            title="Neue Kategorie hinzufügen"
                        >
                            <FolderPlus className="w-4 h-4" />
                        </Button>
                    </div>

                    {/* Add category input */}
                    {showAddCategory && (
                        <div className="space-y-2 py-2 px-3 bg-slate-50 rounded-md mt-2">
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <Input
                                    placeholder="Name der neuen Kategorie (z.B. OP Säle)"
                                    value={newCategoryName}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setNewCategoryName(e.target.value); }}
                                    onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && handleAddCategory()}
                                    className="flex-1"
                                    autoFocus
                                />
                                <div className="flex gap-2">
                                    <Button size="sm" onClick={handleAddCategory} className="flex-1 sm:flex-none">
                                        <Plus className="w-4 h-4 mr-1" /> Erstellen
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={() => { setShowAddCategory(false); setNewCategoryName(""); setNewCategoryAllowsMultiple(true); }}>
                                        <X className="w-4 h-4" />
                                    </Button>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pl-1">
                                <Switch
                                    checked={newCategoryAllowsMultiple}
                                    onCheckedChange={setNewCategoryAllowsMultiple}
                                />
                                <Label className="text-sm text-slate-600">Mehrfachbesetzung erlauben</Label>
                                <span className="text-xs text-slate-400">
                                    {newCategoryAllowsMultiple
                                        ? '(Mehrere Mitarbeiter pro Tag/Position)'
                                        : '(Nur ein Mitarbeiter pro Tag/Position)'
                                    }
                                </span>
                            </div>
                        </div>
                    )}

                    {activeTab !== 'Einstellungen' ? (
                        <>
                        <div className="flex justify-between items-center py-2">
                             {/* Delete category button (only for custom categories) */}
                             {isCustomCategory && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-red-500 hover:text-red-600 hover:bg-red-50"
                                    onClick={() => handleDeleteCategory(activeTab)}
                                >
                                    <Trash2 className="w-4 h-4 mr-1" /> Kategorie löschen
                                </Button>
                             )}
                             {!isCustomCategory && <div />}

                             <Button onClick={handleAddNew} size="sm" className="gap-2">
                                <Plus className="w-4 h-4" /> Neu anlegen
                             </Button>
                        </div>

                        <TabsContent value={activeTab} className="flex-1 overflow-hidden flex flex-col mt-0 min-h-0">
                            <ScrollArea className="h-full pr-4">
                                <DragDropContext onDragEnd={handleDragEnd}>
                                    <Droppable droppableId="workplaces">
                                        {(provided: DroppableProvided) => (
                                            <div
                                                {...provided.droppableProps}
                                                ref={provided.innerRef}
                                                className="space-y-2"
                                            >
                                                {localItems.map((item: WorkplaceExtended, index: number) => (
                                                    <Draggable key={item.id} draggableId={item.id} index={index}>
                                                        {(provided: DraggableProvided, snapshot: DraggableStateSnapshot) => (
                                                            <div
                                                                ref={provided.innerRef}
                                                                {...provided.draggableProps}
                                                                className={cn(
                                                                    "border rounded-lg bg-surface p-3 shadow-sm group",
                                                                    editingId === item.id ? "ring-2 ring-indigo-500" : "hover:border-indigo-200"
                                                                )}
                                                            >
                                                                {editingId === item.id ? (
                                                                    <div className="space-y-4">
                                                                        <div className="grid grid-cols-2 gap-4">
                                                                            <div className="space-y-2">
                                                                                <Label>Bezeichnung</Label>
                                                                                <Input
                                                                                    value={editForm.name || ''}
                                                                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setEditForm({...editForm, name: e.target.value}); }}
                                                                                />
                                                                            </div>
                                                                            {activeTab === "Demonstrationen & Konsile" && (
                                                                                <div className="space-y-2">
                                                                                    <Label>Uhrzeit (Optional)</Label>
                                                                                    <Input
                                                                                        value={editForm.time || ''}
                                                                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setEditForm({...editForm, time: e.target.value}); }}
                                                                                        placeholder="z.B. 14:30"
                                                                                    />
                                                                                </div>
                                                                            )}
                                                                        </div>

                                                                        {/* Every workplace can appear in the Mitarbeiterplan matrix,
                                                                            not just services — the abbreviation belongs to the
                                                                            workplace, so it is offered for all categories. */}
                                                                        <div className="space-y-2">
                                                                            <Label>Kürzel</Label>
                                                                            <div className="text-xs text-slate-500">
                                                                                1–4 Zeichen für den Mitarbeiterplan (z. B. „RF“). Leer bedeutet: automatisch aus der Bezeichnung ableiten.
                                                                            </div>
                                                                            <Input
                                                                                value={editForm.short_name || ''}
                                                                                maxLength={4}
                                                                                placeholder={derivedShortName || 'z. B. RF'}
                                                                                data-testid="workplace-short-name-input"
                                                                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setEditForm({...editForm, short_name: e.target.value}); }}
                                                                            />
                                                                        </div>

                                                                        {activeTab === "Dienste" && (
                                                                            <>
                                                                            <div className="p-3 border rounded bg-indigo-50 space-y-2">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Diensttyp</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Bestimmt die Limit-Prüfung und Autofill-Verteilung.
                                                                                    </div>
                                                                                </div>
                                                                                <Select
                                                                                    value={String(editForm.service_type || '')}
                                                                                    onValueChange={(val: string) => { setEditForm({...editForm, service_type: parseInt(val)}); }}
                                                                                >
                                                                                    <SelectTrigger className="bg-surface">
                                                                                        <SelectValue placeholder="Diensttyp wählen..." />
                                                                                    </SelectTrigger>
                                                                                    <SelectContent>
                                                                                        {SERVICE_TYPES.map((t: ServiceType) => (
                                                                                            <SelectItem key={t.value} value={String(t.value)}>
                                                                                                <span className="font-medium">{t.label}</span>
                                                                                                <span className="text-xs text-slate-500 ml-2">({t.description})</span>
                                                                                            </SelectItem>
                                                                                        ))}
                                                                                    </SelectContent>
                                                                                </Select>
                                                                            </div>
                                                                            <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Autom. Freistellen</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Mitarbeiter erhält am folgenden Werktag automatisch "Frei".
                                                                                    </div>
                                                                                </div>
                                                                                <Switch
                                                                                    checked={editForm.auto_off || false}
                                                                                    onCheckedChange={(checked: boolean) => { setEditForm({...editForm, auto_off: checked}); }}
                                                                                />
                                                                            </div>
                                                                            <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Rotation erlaubt</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Kann parallel zu einer Tagesrotation (z.B. CT) zugewiesen werden.
                                                                                    </div>
                                                                                </div>
                                                                                <Switch
                                                                                    checked={editForm.allows_rotation_concurrently || false}
                                                                                    onCheckedChange={(checked: boolean) => { setEditForm({...editForm, allows_rotation_concurrently: checked}); }}
                                                                                />
                                                                            </div>
                                                                            <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Gleichzeitige Abwesenheit erlauben</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Dieser Dienst darf trotz bestehender Abwesenheit am selben Tag zugewiesen werden.
                                                                                    </div>
                                                                                </div>
                                                                                <Switch
                                                                                    checked={editForm.allows_absence_overlap || false}
                                                                                    onCheckedChange={(checked: boolean) => { setEditForm({...editForm, allows_absence_overlap: checked}); }}
                                                                                />
                                                                            </div>
                                                                            <div className="p-3 border rounded bg-slate-50 space-y-2">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Aufeinanderfolgende Tage</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Darf dem gleichen Arzt an aufeinanderfolgenden Tagen zugewiesen werden?
                                                                                    </div>
                                                                                </div>
                                                                                <ToggleGroup
                                                                                    type="single"
                                                                                    value={editForm.consecutive_days_mode || (editForm.allows_consecutive_days === false ? 'forbidden' : 'allowed')}
                                                                                    onValueChange={(val: string) => { if (val) setEditForm({...editForm, consecutive_days_mode: val, allows_consecutive_days: val !== 'forbidden'}); }}
                                                                                    className="justify-start"
                                                                                >
                                                                                    <ToggleGroupItem value="forbidden" className="text-xs px-3 data-[state=on]:bg-red-100 data-[state=on]:text-red-700">
                                                                                        Verboten
                                                                                    </ToggleGroupItem>
                                                                                    <ToggleGroupItem value="allowed" className="text-xs px-3 data-[state=on]:bg-green-100 data-[state=on]:text-green-700">
                                                                                        Erlaubt
                                                                                    </ToggleGroupItem>
                                                                                    <ToggleGroupItem value="preferred" className="text-xs px-3 data-[state=on]:bg-blue-100 data-[state=on]:text-blue-700">
                                                                                        Bevorzugt
                                                                                    </ToggleGroupItem>
                                                                                </ToggleGroup>
                                                                                <div className="text-xs text-slate-400 mt-1">
                                                                                    {(editForm.consecutive_days_mode || (editForm.allows_consecutive_days === false ? 'forbidden' : 'allowed')) === 'forbidden' && 'Gleicher Arzt darf nicht an aufeinanderfolgenden Tagen eingeteilt werden.'}
                                                                                    {(editForm.consecutive_days_mode || (editForm.allows_consecutive_days === false ? 'forbidden' : 'allowed')) === 'allowed' && 'Aufeinanderfolgende Tage sind möglich, werden aber weder angestrebt noch vermieden.'}
                                                                                    {(editForm.consecutive_days_mode || (editForm.allows_consecutive_days === false ? 'forbidden' : 'allowed')) === 'preferred' && 'Aufeinanderfolgende Tage werden aktiv bevorzugt (z.B. ganzes Wochenende am Stück).'}
                                                                                </div>
                                                                                </div>

                                                                                <div className="p-3 border rounded bg-slate-50 space-y-2">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base">Arbeitszeit-Anteil</Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Prozentsatz der Arbeitszeit für Statistik (z.B. Rufbereitschaft = 70%)
                                                                                        </div>
                                                                                    </div>
                                                                                    <div className="flex items-center gap-2">
                                                                                        <Input
                                                                                            type="number"
                                                                                            min="0"
                                                                                            max="100"
                                                                                            step="5"
                                                                                            disabled={hasBillingModeOverride(editForm)}
                                                                                            value={hasBillingModeOverride(editForm) ? 0 : (editForm.work_time_percentage ?? 100)}
                                                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                                                                                const parsed = parseFloat(e.target.value);
                                                                                                // 0 % is a valid share (a Dienst that does not count
                                                                                                // as work time at all). Only an empty or non-numeric
                                                                                                // field falls back to 100.
                                                                                                setEditForm({
                                                                                                    ...editForm,
                                                                                                    work_time_percentage: Number.isFinite(parsed)
                                                                                                        ? Math.min(100, Math.max(0, parsed))
                                                                                                        : 100,
                                                                                                });
                                                                                            }}
                                                                                            className="w-20"
                                                                                        />
                                                                                        <span className="text-sm text-slate-500">%</span>
                                                                                    </div>
                                                                                    {/* Pauschale / individuelle Abrechnung ersetzen den Anteil:
                                                                                        der Dienst zählt dann nicht als messbare Arbeitszeit. */}
                                                                                    <div className="flex flex-wrap items-center gap-4 pt-0.5">
                                                                                        {([
                                                                                            ['flat_rate', 'Pauschale'],
                                                                                            ['individual_billing', 'Individuelle Abrechnung'],
                                                                                        ] as const).map(([field, label]) => (
                                                                                            <label key={field} className="flex items-center gap-2 text-sm text-slate-700">
                                                                                                <Checkbox
                                                                                                    checked={Boolean(editForm[field])}
                                                                                                    onCheckedChange={(checked) => { setEditForm({ ...editForm, [field]: checked === true }); }}
                                                                                                    data-testid={`workplace-${field}`}
                                                                                                />
                                                                                                {label}
                                                                                            </label>
                                                                                        ))}
                                                                                    </div>
                                                                                    {hasBillingModeOverride(editForm) && (
                                                                                        <div className="text-xs text-amber-700">
                                                                                            Der Arbeitszeit-Anteil zählt nicht (effektiv 0 %). Der eingetragene Wert bleibt gespeichert.
                                                                                        </div>
                                                                                    )}
                                                                                </div>

                                                                                <div className="space-y-2">
                                                                                    <Label>Aktive Tage</Label>
                                                                                    <div className="text-xs text-slate-500 mb-1">
                                                                                        An welchen Wochentagen kann dieser Dienst besetzt werden?
                                                                                    </div>
                                                                                    <div className="flex gap-1">
                                                                                        {['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((day: string, i: number) => (
                                                                                            <button
                                                                                                key={i}
                                                                                                type="button"
                                                                                                onClick={() => { toggleDay(i); }}
                                                                                                className={cn(
                                                                                                    "w-8 h-8 rounded-full text-xs font-medium transition-colors",
                                                                                                    (editForm.active_days as number[] || []).includes(i)
                                                                                                        ? "bg-indigo-600 text-white"
                                                                                                        : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                                                                )}
                                                                                            >
                                                                                                {day[0]}
                                                                                            </button>
                                                                                        ))}
                                                                                    </div>
                                                                                </div>
                                                                                </>
                                                                                )}

                                                                        {activeTab === "Demonstrationen & Konsile" && (
                                                                            <div className="space-y-4">
                                                                                <div className="space-y-2">
                                                                                    <Label>Aktive Tage</Label>
                                                                                    <div className="flex gap-1">
                                                                                        {['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((day: string, i: number) => (
                                                                                            <button
                                                                                                key={i}
                                                                                                type="button"
                                                                                                onClick={() => { toggleDay(i); }}
                                                                                                className={cn(
                                                                                                    "w-8 h-8 rounded-full text-xs font-medium transition-colors",
                                                                                                    (editForm.active_days as number[] || []).includes(i)
                                                                                                        ? "bg-indigo-600 text-white"
                                                                                                        : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                                                                )}
                                                                                            >
                                                                                                {day[0]}
                                                                                            </button>
                                                                                        ))}
                                                                                    </div>
                                                                                </div>
                                                                                <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base">Im Dienstplan anzeigen</Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Erscheint zusätzlich im Reiter "Dienstbesetzung"
                                                                                        </div>
                                                                                    </div>
                                                                                    <Switch
                                                                                        checked={editForm.show_in_service_plan || false}
                                                                                        onCheckedChange={(checked: boolean) => { setEditForm({...editForm, show_in_service_plan: checked}); }}
                                                                                    />
                                                                                </div>
                                                                                <div className="flex items-center justify-between p-3 border rounded bg-amber-50">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base">Verfügbarkeit beeinflussen</Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Wenn deaktiviert: Mitarbeiter bleibt "Verfügbar" trotz Einteilung.
                                                                                            Nur Abwesenheits-Konflikte werden geprüft.
                                                                                        </div>
                                                                                    </div>
                                                                                    <Switch
                                                                                        checked={editForm.affects_availability !== false} // Default true
                                                                                        onCheckedChange={(checked: boolean) => { setEditForm({...editForm, affects_availability: checked}); }}
                                                                                    />
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {/* Custom category options - basic settings */}
                                                                        {isCustomCategory && (
                                                                            <div className="space-y-4">
                                                                                <div className="space-y-2">
                                                                                    <Label>Aktive Tage</Label>
                                                                                    <div className="flex gap-1">
                                                                                        {['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((day: string, i: number) => (
                                                                                            <button
                                                                                                key={i}
                                                                                                type="button"
                                                                                                onClick={() => { toggleDay(i); }}
                                                                                                className={cn(
                                                                                                    "w-8 h-8 rounded-full text-xs font-medium transition-colors",
                                                                                                    (editForm.active_days as number[] || []).includes(i)
                                                                                                        ? "bg-indigo-600 text-white"
                                                                                                        : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                                                                )}
                                                                                            >
                                                                                                {day[0]}
                                                                                            </button>
                                                                                        ))}
                                                                                    </div>
                                                                                </div>
                                                                                <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base">Im Dienstplan anzeigen</Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Erscheint zusätzlich im Reiter "Dienstbesetzung"
                                                                                        </div>
                                                                                    </div>
                                                                                    <Switch
                                                                                        checked={editForm.show_in_service_plan || false}
                                                                                        onCheckedChange={(checked: boolean) => { setEditForm({...editForm, show_in_service_plan: checked}); }}
                                                                                    />
                                                                                </div>
                                                                                <div className="flex items-center justify-between p-3 border rounded bg-amber-50">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base">Verfügbarkeit beeinflussen</Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Wenn deaktiviert: Mitarbeiter bleibt "Verfügbar" trotz Einteilung.
                                                                                            Nur Abwesenheits-Konflikte werden geprüft.
                                                                                        </div>
                                                                                    </div>
                                                                                    <Switch
                                                                                        checked={editForm.affects_availability !== false} // Default true
                                                                                        onCheckedChange={(checked: boolean) => { setEditForm({...editForm, affects_availability: checked}); }}
                                                                                    />
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {/* Aktive Tage für Rotationen */}
                                                                        {activeTab === "Rotationen" && (
                                                                            <div className="space-y-2">
                                                                                <Label>Aktive Tage</Label>
                                                                                <div className="text-xs text-slate-500 mb-1">
                                                                                    An welchen Wochentagen kann diese Rotation besetzt werden?
                                                                                </div>
                                                                                <div className="flex gap-1">
                                                                                    {['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((day: string, i: number) => (
                                                                                        <button
                                                                                            key={i}
                                                                                            type="button"
                                                                                            onClick={() => { toggleDay(i); }}
                                                                                            className={cn(
                                                                                                "w-8 h-8 rounded-full text-xs font-medium transition-colors",
                                                                                                (editForm.active_days as number[] || []).includes(i)
                                                                                                    ? "bg-indigo-600 text-white"
                                                                                                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                                                                                            )}
                                                                                        >
                                                                                            {day[0]}
                                                                                        </button>
                                                                                    ))}
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        {/* Zeitfenster-Sektion - für ALLE Kategorien verfügbar */}
                                                                        <div className="pt-4 border-t space-y-4">
                                                                            <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                                                                                <div className="space-y-0.5">
                                                                                    <Label className="text-base">Mehrfachbesetzung</Label>
                                                                                    <div className="text-xs text-slate-500">
                                                                                        Mehrere Mitarbeiter können gleichzeitig pro Tag eingeteilt werden (z.B. für Ausbildung).
                                                                                    </div>
                                                                                </div>
                                                                                <Switch
                                                                                    checked={editForm.allows_multiple ?? categoryAllowsMultiple(activeTab)}
                                                                                    onCheckedChange={(checked: boolean) => { setEditForm({...editForm, allows_multiple: checked}); }}
                                                                                />
                                                                            </div>

                                                                            {/* Besetzungszahlen für Auto-Fill */}
                                                                            {(editForm.allows_multiple ?? categoryAllowsMultiple(activeTab)) && (
                                                                                <div className="grid grid-cols-2 gap-3 p-3 border rounded bg-amber-50">
                                                                                    <div className="space-y-1">
                                                                                        <Label className="text-sm">Min. Besetzung</Label>
                                                                                        <div className="text-xs text-slate-500">0 = kann leer bleiben</div>
                                                                                        <Input
                                                                                            type="number"
                                                                                            min="0"
                                                                                            max="20"
                                                                                            value={editForm.min_staff ?? 1}
                                                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setEditForm({...editForm, min_staff: parseInt(e.target.value) || 0}); }}
                                                                                            className="h-8 w-20"
                                                                                        />
                                                                                    </div>
                                                                                    <div className="space-y-1">
                                                                                        <Label className="text-sm">Opt. Besetzung</Label>
                                                                                        <div className="text-xs text-slate-500">Zielanzahl für Auto-Fill</div>
                                                                                        <Input
                                                                                            type="number"
                                                                                            min="0"
                                                                                            max="20"
                                                                                            value={editForm.optimal_staff ?? 1}
                                                                                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => { setEditForm({...editForm, optimal_staff: parseInt(e.target.value) || 1}); }}
                                                                                            className="h-8 w-20"
                                                                                        />
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {activeTab === 'Dienste' || activeTab === 'Demonstrationen & Konsile' ? (
                                                                                // Dienste/Demos: Switch-gesteuert (optionaler Timeslot)
                                                                                <>
                                                                                <div className="flex items-center justify-between p-3 border rounded bg-indigo-50">
                                                                                    <div className="space-y-0.5">
                                                                                        <Label className="text-base flex items-center gap-2">
                                                                                            <Clock className="w-4 h-4" />
                                                                                            Zeitfenster aktivieren
                                                                                        </Label>
                                                                                        <div className="text-xs text-slate-500">
                                                                                            Ermöglicht die Besetzung mit wechselnden Teams über den Tag (z.B. Früh-/Spätdienst)
                                                                                        </div>
                                                                                    </div>
                                                                                    <Switch
                                                                                        checked={editForm.timeslots_enabled || false}
                                                                                        onCheckedChange={(checked: boolean) => { setEditForm({...editForm, timeslots_enabled: checked}); }}
                                                                                    />
                                                                                </div>

                                                                                {editForm.timeslots_enabled && editForm.id && (
                                                                                    <TimeslotEditor
                                                                                        workplaceId={editForm.id}
                                                                                        defaultTolerance={editForm.default_overlap_tolerance_minutes || 15}
                                                                                    />
                                                                                )}

                                                                                {editForm.timeslots_enabled && !editForm.id && (
                                                                                    <div className="text-xs text-amber-600 bg-amber-50 p-2 rounded">
                                                                                        Speichern Sie zuerst, um Zeitfenster hinzuzufügen.
                                                                                    </div>
                                                                                )}
                                                                                </>
                                                                            ) : (
                                                                                // Rotationen/Custom: Timeslot ist immer aktiv
                                                                                <>
                                                                                <div className="p-3 border rounded bg-slate-50">
                                                                                    <div className="flex items-center gap-2 mb-2">
                                                                                        <Clock className="w-4 h-4 text-slate-500" />
                                                                                        <span className="text-sm font-medium">Standard-Zeitraum</span>
                                                                                            <Badge variant="outline" className="text-xs font-mono bg-indigo-50">
                                                                                            07:00–15:30
                                                                                        </Badge>
                                                                                        <span className="text-[10px] text-slate-400">(30min Pause)</span>
                                                                                    </div>
                                                                                    <p className="text-xs text-slate-500">
                                                                                        Dieser Arbeitsplatz hat immer einen Zeitraum. Sie können ihn unten anpassen oder erweitern.
                                                                                    </p>
                                                                                </div>

                                                                                {editForm.id ? (
                                                                                    <TimeslotEditor
                                                                                        workplaceId={editForm.id}
                                                                                        defaultTolerance={editForm.default_overlap_tolerance_minutes || 15}
                                                                                    />
                                                                                ) : (
                                                                                    <div className="text-xs text-slate-500 bg-slate-50 p-2 rounded">
                                                                                        Standardzeit nach Speichern automatisch verfügbar.
                                                                                    </div>
                                                                                )}
                                                                                </>
                                                                            )}
                                                                        </div>

                                                                        {/* Qualifikationsanforderungen für diesen Arbeitsplatz/Dienst */}
                                                                        <div className="pt-4 border-t">
                                                                            <WorkplaceQualificationEditor workplaceId={editForm.id ?? null} />
                                                                        </div>

                                                                        <div className="flex justify-end gap-2 pt-2">
                                                                            <Button variant="ghost" size="sm" onClick={() => { setEditingId(null); }}>Abbrechen</Button>
                                                                            <Button size="sm" onClick={handleSaveEdit} disabled={isRenaming}>
                                                                                {isRenaming && <Loader2 className="w-3 h-3 mr-2 animate-spin" />}
                                                                                Speichern
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <div className="flex items-center gap-3">
                                                                        <div {...provided.dragHandleProps} className="cursor-grab text-slate-400 hover:text-slate-600">
                                                                            <GripVertical className="w-5 h-5" />
                                                                        </div>
                                                                        <div className="flex-1 min-w-0">
                                                                            <div className="font-medium text-slate-900 flex items-center gap-2 flex-wrap">
                                                                                {item.name}
                                                                                {item.time && <Badge variant="outline" className="text-[10px] font-normal">{item.time} Uhr</Badge>}
                                                                                {item.service_type != null && (() => { const st = (SERVICE_TYPES as ServiceType[]).find((t: ServiceType) => t.value === item.service_type); return st ? <Badge variant="secondary" className={`text-[10px] font-normal ${st.color}`}>{st.label}</Badge> : null; })()}
                                                                                {item.auto_off && <Badge variant="secondary" className="text-[10px] font-normal bg-blue-100 text-blue-700">Auto-Frei</Badge>}
                                                                                {hasBillingModeOverride(item) && <Badge variant="secondary" className="text-[10px] font-normal bg-slate-200 text-slate-700">{item.flat_rate ? 'Pauschale' : 'Individuelle Abrechnung'}</Badge>}
                                                                                {item.allows_rotation_concurrently && <Badge variant="secondary" className="text-[10px] font-normal bg-green-100 text-green-700">Rotation OK</Badge>}
                                                                                {item.allows_absence_overlap && <Badge variant="secondary" className="text-[10px] font-normal bg-violet-100 text-violet-700">Abwesenheit OK</Badge>}
                                                                                {!!item.allows_multiple && <Badge variant="secondary" className="text-[10px] font-normal bg-teal-100 text-teal-700">Mehrfachbesetzung</Badge>}
                                                                                {item.allows_multiple && (item.min_staff > 0 || item.optimal_staff > 1) && (
                                                                                    <Badge variant="secondary" className="text-[10px] font-normal bg-amber-100 text-amber-700">
                                                                                        {item.min_staff ?? 1}–{item.optimal_staff ?? 1}
                                                                                    </Badge>
                                                                                )}
                                                                                {item.show_in_service_plan && <Badge variant="secondary" className="text-[10px] font-normal bg-purple-100 text-purple-700">Dienstplan</Badge>}
                                                                                {item.affects_availability === false && <Badge variant="secondary" className="text-[10px] font-normal bg-amber-100 text-amber-700">Nicht verfügbarkeitsrelevant</Badge>}
                                                                            </div>
                                                                            {item.active_days && item.active_days.length > 0 && !(item.active_days.length === 5 && [1,2,3,4,5].every((d: number) => item.active_days!.includes(d))) && (
                                                                                <div className="flex gap-1 mt-1">
                                                                                    {['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].map((day: string, i: number) => (
                                                                                        <div
                                                                                            key={i}
                                                                                            className={cn(
                                                                                                "w-4 h-4 rounded-full text-[8px] flex items-center justify-center",
                                                                                                item.active_days!.includes(i)
                                                                                                    ? "bg-slate-200 text-slate-700 font-bold"
                                                                                                    : "text-slate-300"
                                                                                            )}
                                                                                        >
                                                                                            {day[0]}
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-8 w-8"
                                                                                aria-label={`${item.name} bearbeiten`}
                                                                                data-testid={`workplace-edit-${item.id}`}
                                                                                onClick={() => { startEdit(item); }}
                                                                            >
                                                                                <Settings className="w-4 h-4" />
                                                                            </Button>
                                                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600" onClick={() => { handleDelete(item); }}>
                                                                                <Trash2 className="w-4 h-4" />
                                                                            </Button>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </Draggable>
                                                ))}
                                                {provided.placeholder}
                                            </div>
                                        )}
                                    </Droppable>
                                </DragDropContext>
                            </ScrollArea>
                        </TabsContent>
                        </>
                    ) : (
                        <TabsContent value="Einstellungen" className="flex-1 overflow-hidden flex flex-col mt-0 min-h-0 pt-4">
                        <ScrollArea className="h-full pr-4">
                            <div className="space-y-4 p-1">
                                <div className="border p-3 rounded-lg bg-slate-50 space-y-3">
                                    <div className="space-y-0.5">
                                        <Label>Grenzwerte für Dienste (Warnung pro Person/Monat)</Label>
                                        <p className="text-xs text-slate-500">Maximale Anzahl an Diensten bevor eine Warnung erscheint. Gilt anhand des Diensttyps der jeweiligen Arbeitsplätze.</p>
                                    </div>
                                    <div className="grid grid-cols-1 gap-4">
                                        <div className="space-y-2">
                                            <Label className="text-sm">Max. Bereitschaftsdienste (Vordergrund)</Label>
                                            <p className="text-xs text-slate-400">Gilt für alle Dienste mit Typ "Bereitschaftsdienst"</p>
                                            <Input
                                                type="number"
                                                min="0"
                                                defaultValue={(settings).find((s: SystemSetting) => s.key === 'limit_fore_services')?.value || '4'}
                                                onBlur={(e: React.FocusEvent<HTMLInputElement>) => { updateSettingMutation.mutate({ key: 'limit_fore_services', value: e.target.value }); }}
                                                className="bg-surface"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label className="text-sm">Max. Wochenenddienste (Bereitschaftsdienst)</Label>
                                            <Input
                                                type="number"
                                                min="0"
                                                defaultValue={(settings).find((s: SystemSetting) => s.key === 'limit_weekend_services')?.value || '1'}
                                                onBlur={(e: React.FocusEvent<HTMLInputElement>) => { updateSettingMutation.mutate({ key: 'limit_weekend_services', value: e.target.value }); }}
                                                className="bg-surface"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <Label className="text-sm">Max. Rufbereitschaftsdienste (Hintergrund)</Label>
                                            <p className="text-xs text-slate-400">Gilt für alle Dienste mit Typ "Rufbereitschaftsdienst"</p>
                                            <Input
                                                type="number"
                                                min="0"
                                                defaultValue={(settings).find((s: SystemSetting) => s.key === 'limit_back_services')?.value || '12'}
                                                onBlur={(e: React.FocusEvent<HTMLInputElement>) => { updateSettingMutation.mutate({ key: 'limit_back_services', value: e.target.value }); }}
                                                className="bg-surface"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </ScrollArea>
                    </TabsContent>
                    )}
                </Tabs>
            </DialogContent>
        </Dialog>
    );
}
