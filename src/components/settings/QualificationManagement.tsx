import { useState, useEffect, Fragment } from 'react';
import {
    Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
    DialogFooter, DialogDescription
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import {
    Award, Plus, Trash2, Pencil, Shield, ChevronDown, FileCheck, GripVertical
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { useQualifications } from '@/hooks/useQualifications';
import type { Qualification } from '@/hooks/useQualifications';
import type { DropResult } from '@hello-pangea/dnd';

interface QualificationFormData {
  name: string;
  short_label: string;
  description: string;
  color_bg: string;
  color_text: string;
  category: string;
  is_active: boolean;
  requires_certificate: boolean;
  certificate_requirement_mode: 'single_document' | 'base_refresh';
  certificate_validity_months: string;
  certificate_refresh_validity_months: string;
  certificate_base_label: string;
  certificate_refresh_label: string;
}

interface QualificationEditDialogProps {
  qualification: Qualification | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (data: QualificationFormData) => void;
}

// Vordefinierte Farb-Optionen
const COLOR_PRESETS: Array<{ label: string; bg: string; text: string }> = [
    { label: "Grün", bg: "#dcfce7", text: "#166534" },
    { label: "Blau", bg: "#dbeafe", text: "#1e40af" },
    { label: "Orange", bg: "#fed7aa", text: "#9a3412" },
    { label: "Gelb", bg: "#fef9c3", text: "#854d0e" },
    { label: "Lila", bg: "#e9d5ff", text: "#6b21a8" },
    { label: "Rosa", bg: "#fce7f3", text: "#9d174d" },
    { label: "Rot", bg: "#fee2e2", text: "#991b1b" },
    { label: "Türkis", bg: "#ccfbf1", text: "#115e59" },
    { label: "Indigo", bg: "#e0e7ff", text: "#3730a3" },
    { label: "Grau", bg: "#e5e7eb", text: "#374151" },
];

// Kategorie-Optionen
const CATEGORY_OPTIONS: string[] = [
    "Medizinisch",
    "Dienst",
    "Zertifizierung",
    "Gerät",
    "Sonstiges",
];

function QualificationEditDialog({ qualification, open, onOpenChange, onSave }: QualificationEditDialogProps) {
    const [formData, setFormData] = useState<QualificationFormData>({
        name: '',
        short_label: '',
        description: '',
        color_bg: '#e0e7ff',
        color_text: '#3730a3',
        category: 'Allgemein',
        is_active: true,
        requires_certificate: false,
        certificate_requirement_mode: 'single_document',
        certificate_validity_months: '',
        certificate_refresh_validity_months: '',
        certificate_base_label: 'Grundnachweis',
        certificate_refresh_label: 'Verlängerung / Auffrischung',
    });

    useEffect(() => {
        if (qualification) {
            setFormData({
                name: qualification.name || '',
                short_label: qualification.short_label || '',
                description: qualification.description || '',
                color_bg: qualification.color_bg || '#e0e7ff',
                color_text: qualification.color_text || '#3730a3',
                category: qualification.category || 'Allgemein',
                is_active: qualification.is_active !== false,
                requires_certificate: qualification.requires_certificate === true,
                certificate_requirement_mode: (qualification.certificate_requirement_mode as 'single_document' | 'base_refresh') || 'single_document',
                certificate_validity_months: qualification.certificate_validity_months != null ? String(qualification.certificate_validity_months) : '',
                certificate_refresh_validity_months: qualification.certificate_refresh_validity_months != null ? String(qualification.certificate_refresh_validity_months) : '',
                certificate_base_label: qualification.certificate_base_label || 'Grundnachweis',
                certificate_refresh_label: qualification.certificate_refresh_label || 'Verlängerung / Auffrischung',
            });
        } else {
            setFormData({
                name: '',
                short_label: '',
                description: '',
                color_bg: '#e0e7ff',
                color_text: '#3730a3',
                category: 'Allgemein',
                is_active: true,
                requires_certificate: false,
                certificate_requirement_mode: 'single_document',
                certificate_validity_months: '',
                certificate_refresh_validity_months: '',
                certificate_base_label: 'Grundnachweis',
                certificate_refresh_label: 'Verlängerung / Auffrischung',
            });
        }
    }, [qualification, open]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (formData.name.trim()) {
            // Auto-generate short_label if empty
            const data = { ...formData };
            if (!data.short_label) {
                data.short_label = data.name.substring(0, 3).toUpperCase();
            }
            onSave(data);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex flex-col max-h-[85vh] !gap-0 p-0 sm:max-w-[500px]">
                <DialogHeader className="shrink-0 px-6 pt-6 pb-0">
                    <DialogTitle>
                        {qualification ? "Qualifikation bearbeiten" : "Neue Qualifikation anlegen"}
                    </DialogTitle>
                    <DialogDescription>
                        Qualifikationen können Mitarbeitern zugeordnet und als Voraussetzung für Arbeitsplätze definiert werden.
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
                    <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                    <div className="grid grid-cols-3 gap-4">
                        <div className="col-span-2 grid gap-2">
                            <Label htmlFor="qualName">Name</Label>
                            <Input
                                id="qualName"
                                value={formData.name}
                                onChange={(e) => { setFormData({ ...formData, name: e.target.value }); }}
                                placeholder="z.B. CT-Befundung, Notfall-Sono, ..."
                                required
                            />
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="qualShortLabel">Kürzel</Label>
                            <Input
                                id="qualShortLabel"
                                value={formData.short_label}
                                onChange={(e) => { setFormData({ ...formData, short_label: e.target.value.substring(0, 5) }); }}
                                placeholder="z.B. CT"
                                maxLength={5}
                            />
                        </div>
                    </div>
                    
                    <div className="grid gap-2">
                        <Label htmlFor="qualDescription">Beschreibung (optional)</Label>
                        <Input
                            id="qualDescription"
                            value={formData.description}
                            onChange={(e) => { setFormData({ ...formData, description: e.target.value }); }}
                            placeholder="Kurze Beschreibung der Qualifikation"
                        />
                    </div>

                    <div className="grid gap-2">
                        <Label>Kategorie</Label>
                        <div className="flex flex-wrap gap-2">
                            {CATEGORY_OPTIONS.map(cat => (
                                <button
                                    key={cat}
                                    type="button"
                                    onClick={() => { setFormData({ ...formData, category: cat }); }}
                                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                                        formData.category === cat 
                                            ? 'bg-indigo-600 text-white' 
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid gap-2">
                        <Label>Badge-Farbe</Label>
                        <div className="flex flex-wrap gap-2">
                            {COLOR_PRESETS.map(preset => (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => { setFormData({ 
                                        ...formData, 
                                        color_bg: preset.bg, 
                                        color_text: preset.text 
                                    }); }}
                                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                                        formData.color_bg === preset.bg 
                                            ? 'ring-2 ring-offset-1 ring-indigo-500' 
                                            : ''
                                    }`}
                                    style={{ backgroundColor: preset.bg, color: preset.text }}
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                            <span className="text-xs text-slate-500">Vorschau:</span>
                            <Badge 
                                style={{ backgroundColor: formData.color_bg, color: formData.color_text }}
                                className="border-0"
                            >
                                {formData.short_label || formData.name.substring(0, 3).toUpperCase()} – {formData.name || 'Name'}
                            </Badge>
                        </div>
                    </div>

                    <div className="flex items-center justify-between p-3 border rounded bg-slate-50">
                        <div className="space-y-0.5">
                            <Label className="text-sm font-medium">Aktiv</Label>
                            <div className="text-xs text-slate-500">
                                Inaktive Qualifikationen werden nicht in Dropdowns angezeigt.
                            </div>
                        </div>
                        <Switch
                            checked={formData.is_active}
                            onCheckedChange={(checked) => { setFormData({ ...formData, is_active: checked }); }}
                        />
                    </div>

                    <div className="flex items-center justify-between p-3 border rounded bg-amber-50/60">
                        <div className="space-y-0.5 pr-3">
                            <Label className="text-sm font-medium flex items-center gap-1.5">
                                <FileCheck className="w-4 h-4 text-amber-700" />
                                Zertifikat erforderlich
                            </Label>
                            <div className="text-xs text-slate-500">
                                Mitarbeiter müssen einen Nachweis (PDF/JPEG/PNG, max. 5 MB) hochladen.
                                Optional mit Ausstellungs- und Ablaufdatum; Ablauf wird im Dashboard gewarnt.
                            </div>
                        </div>
                        <Switch
                            checked={formData.requires_certificate}
                            onCheckedChange={(checked) => { setFormData({ ...formData, requires_certificate: checked }); }}
                        />
                    </div>

                    {formData.requires_certificate && (
                        <div className="grid gap-3 rounded border border-amber-200 bg-amber-50/40 p-3">
                            <div className="grid gap-2">
                                <Label className="text-sm font-medium">Nachweis-Modell</Label>
                                <div className="flex flex-wrap gap-2">
                                    {[
                                        { value: 'single_document' as const, label: 'Einzelnachweis' },
                                        { value: 'base_refresh' as const, label: 'Grundnachweis + Verlängerung' },
                                    ].map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            onClick={() => { setFormData({ ...formData, certificate_requirement_mode: option.value }); }}
                                            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                                                formData.certificate_requirement_mode === option.value
                                                    ? 'bg-amber-600 text-white'
                                                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                                            }`}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="grid gap-2">
                                    <Label htmlFor="certificateValidityMonths">Gültigkeit Grundnachweis in Monaten</Label>
                                    <Input
                                        id="certificateValidityMonths"
                                        type="number"
                                        min="1"
                                        value={formData.certificate_validity_months}
                                        onChange={(e) => { setFormData({ ...formData, certificate_validity_months: e.target.value }); }}
                                        placeholder="z.B. 60"
                                    />
                                </div>
                                {formData.certificate_requirement_mode === 'base_refresh' && (
                                    <div className="grid gap-2">
                                        <Label htmlFor="certificateRefreshValidityMonths">Verlängerung in Monaten</Label>
                                        <Input
                                            id="certificateRefreshValidityMonths"
                                            type="number"
                                            min="1"
                                            value={formData.certificate_refresh_validity_months}
                                            onChange={(e) => { setFormData({ ...formData, certificate_refresh_validity_months: e.target.value }); }}
                                            placeholder="z.B. 60"
                                        />
                                    </div>
                                )}
                            </div>

                            {formData.certificate_requirement_mode === 'base_refresh' && (
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div className="grid gap-2">
                                        <Label htmlFor="certificateBaseLabel">Label Grundnachweis</Label>
                                        <Input
                                            id="certificateBaseLabel"
                                            value={formData.certificate_base_label}
                                            onChange={(e) => { setFormData({ ...formData, certificate_base_label: e.target.value }); }}
                                            placeholder="z.B. Original-Fachkunde"
                                        />
                                    </div>
                                    <div className="grid gap-2">
                                        <Label htmlFor="certificateRefreshLabel">Label Verlängerung</Label>
                                        <Input
                                            id="certificateRefreshLabel"
                                            value={formData.certificate_refresh_label}
                                            onChange={(e) => { setFormData({ ...formData, certificate_refresh_label: e.target.value }); }}
                                            placeholder="z.B. Auffrischung"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter className="sticky bottom-0 bg-white border-t shrink-0 px-6 py-4">
                        <Button type="button" variant="outline" onClick={() => { onOpenChange(false); }}>
                            Abbrechen
                        </Button>
                        <Button type="submit">Speichern</Button>
                    </DialogFooter>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}

export default function QualificationManagement() {
    const {
        qualifications,
        qualificationsByCategory,
        isLoading,
        createQualification,
        updateQualification,
        deleteQualification,
    } = useQualifications();

    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editDialogOpen, setEditDialogOpen] = useState(false);
    const [editingQual, setEditingQual] = useState<Qualification | null>(null);

    const handleAddNew = () => {
        setEditingQual(null);
        setEditDialogOpen(true);
    };

    const handleEdit = (qual: Qualification) => {
        setEditingQual(qual);
        setEditDialogOpen(true);
    };

    const handleSave = (formData: QualificationFormData) => {
        if (editingQual) {
            updateQualification({ id: String(editingQual.id), data: formData as unknown as Partial<Qualification> });
        } else {
            createQualification(formData as unknown as Qualification);
        }
        setEditDialogOpen(false);
        setEditingQual(null);
    };

    const _handleDragEnd = (result: DropResult) => {
        if (!result.destination) return;
        const items = Array.from(qualifications);
        const [reorderedItem] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, reorderedItem);

        items.forEach((qual, index) => {
            if (qual.order !== index) {
                updateQualification({ id: String(qual.id), data: { order: index } });
            }
        });
    };

    return (
        <>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogTrigger asChild>
                    <Button variant="outline" size="icon" title="Qualifikationen verwalten">
                        <Award className="h-4 w-4" />
                    </Button>
                </DialogTrigger>
                <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Shield className="h-5 w-5" />
                            Qualifikationen verwalten
                        </DialogTitle>
                        <DialogDescription>
                            Definieren Sie Qualifikationen und Berechtigungen, die Mitarbeitern zugeordnet 
                            und für Arbeitsplätze als Voraussetzung definiert werden können.
                        </DialogDescription>
                    </DialogHeader>
                    
                    <div className="py-4">
                        {isLoading ? (
                            <div className="text-center text-slate-500 py-8">Wird geladen...</div>
                        ) : (
                            <>
                                <DragDropContext onDragEnd={_handleDragEnd}>
                                    <Droppable droppableId="qualifications">
                                        {(provided) => (
                                            <div 
                                                ref={provided.innerRef} 
                                                {...provided.droppableProps}
                                                className="space-y-2"
                                            >
                                                {qualifications.map((qual, index) => {
                                                    // Kategorie-Header nur anzeigen, wenn die Kategorie wechselt
                                                    const category = qual.category || 'Allgemein';
                                                    const prevQual = index > 0 ? qualifications[index - 1] : null;
                                                    const showHeader = !prevQual || (prevQual.category || 'Allgemein') !== category;
                                                    return (
                                                        <Fragment key={String(qual.id)}>
                                                            {showHeader && (
                                                                <div className="flex items-center gap-2 pt-3 first:pt-0 text-sm font-semibold text-slate-600">
                                                                    <ChevronDown className="w-4 h-4 text-slate-400" />
                                                                    {category}
                                                                    <Badge variant="outline" className="text-[10px] ml-1">
                                                                        {(qualificationsByCategory[category] || []).length}
                                                                    </Badge>
                                                                </div>
                                                            )}
                                                            <Draggable draggableId={String(qual.id)} index={index}>
                                                                {(provided, snapshot) => (
                                                                    <Card 
                                                                        ref={provided.innerRef}
                                                                        {...provided.draggableProps}
                                                                        className={`${qual.is_active === false ? 'opacity-50' : ''} ${snapshot.isDragging ? 'shadow-lg ring-2 ring-indigo-300' : ''}`}
                                                                    >
                                                                        <CardContent className="p-3 flex items-center gap-3">
                                                                            <div 
                                                                                {...provided.dragHandleProps}
                                                                                className="text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing shrink-0"
                                                                            >
                                                                                <GripVertical className="w-4 h-4" />
                                                                            </div>
                                                                            <div className="flex-1">
                                                                                <div className="flex items-center flex-wrap gap-1.5">
                                                                                    <Badge 
                                                                                        style={{ 
                                                                                            backgroundColor: qual.color_bg || '#e0e7ff', 
                                                                                            color: qual.color_text || '#3730a3' 
                                                                                        }}
                                                                                        className="border-0 text-xs"
                                                                                    >
                                                                                        {qual.short_label || qual.name.substring(0, 3).toUpperCase()}
                                                                                    </Badge>
                                                                                    <span className="font-medium text-sm">{qual.name}</span>
                                                                                    {qual.is_active === false && (
                                                                                        <Badge variant="outline" className="text-[10px] text-slate-400">
                                                                                            inaktiv
                                                                                        </Badge>
                                                                                    )}
                                                                                    {qual.requires_certificate === true && (
                                                                                        <Badge variant="outline" className="text-[10px] text-amber-700 border-amber-300 bg-amber-50 flex items-center gap-1">
                                                                                            <FileCheck className="w-2.5 h-2.5" />
                                                                                            Nachweis
                                                                                        </Badge>
                                                                                    )}
                                                                                    {qual.requires_certificate === true && qual.certificate_requirement_mode === 'base_refresh' && (
                                                                                        <Badge variant="outline" className="text-[10px] text-sky-700 border-sky-300 bg-sky-50">
                                                                                            Grundnachweis + Verlängerung
                                                                                        </Badge>
                                                                                    )}
                                                                                </div>
                                                                                {qual.description && (
                                                                                    <p className="text-xs text-slate-500 mt-0.5">{qual.description}</p>
                                                                                )}
                                                                            </div>
                                                                            <div className="flex gap-1">
                                                                                <Button 
                                                                                    variant="ghost" 
                                                                                    size="icon" 
                                                                                    className="h-7 w-7 text-slate-400 hover:text-indigo-600"
                                                                                    onClick={() => { handleEdit(qual); }}
                                                                                >
                                                                                    <Pencil className="w-3 h-3" />
                                                                                </Button>
                                                                                <AlertDialog>
                                                                                    <AlertDialogTrigger asChild>
                                                                                        <Button 
                                                                                            variant="ghost" 
                                                                                            size="icon" 
                                                                                            className="h-7 w-7 text-slate-400 hover:text-red-600"
                                                                                        >
                                                                                            <Trash2 className="w-3 h-3" />
                                                                                        </Button>
                                                                                    </AlertDialogTrigger>
                                                                                    <AlertDialogContent>
                                                                                        <AlertDialogHeader>
                                                                                            <AlertDialogTitle>Qualifikation löschen?</AlertDialogTitle>
                                                                                            <AlertDialogDescription>
                                                                                                Die Qualifikation „{qual.name}" wird gelöscht. 
                                                                                                Alle Zuordnungen zu Mitarbeitern und Arbeitsplätzen werden ebenfalls entfernt.
                                                                                            </AlertDialogDescription>
                                                                                        </AlertDialogHeader>
                                                                                        <AlertDialogFooter>
                                                                                            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
                                                                                            <AlertDialogAction
                                                                                                onClick={() => { deleteQualification(String(qual.id)); }}
                                                                                                className="bg-red-600 hover:bg-red-700"
                                                                                            >
                                                                                                Löschen
                                                                                            </AlertDialogAction>
                                                                                        </AlertDialogFooter>
                                                                                    </AlertDialogContent>
                                                                                </AlertDialog>
                                                                            </div>
                                                                        </CardContent>
                                                                    </Card>
                                                                )}
                                                            </Draggable>
                                                        </Fragment>
                                                    );
                                                })}
                                                {provided.placeholder}
                                            </div>
                                        )}
                                    </Droppable>
                                </DragDropContext>

                                <Button 
                                    onClick={handleAddNew} 
                                    variant="outline" 
                                    className="w-full mt-4"
                                >
                                    <Plus className="w-4 h-4 mr-2" />
                                    Neue Qualifikation hinzufügen
                                </Button>
                            </>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            <QualificationEditDialog
                qualification={editingQual}
                open={editDialogOpen}
                onOpenChange={setEditDialogOpen}
                onSave={handleSave}
            />
        </>
    );
}
