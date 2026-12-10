import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Input } from "@/components/ui/input";
import { format, addMonths, isBefore, startOfDay, startOfMonth } from "date-fns";
import { de } from "date-fns/locale";
import { Ban, CheckCircle2, Trash2, AlertCircle, AlertTriangle, ChevronDown, CalendarRange, Clock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/api/client";
import { clampRangeToContract, isDateWithinContract } from '@/components/training/trainingContractUtils';
import type { WishPositionOption } from '@/components/wishlist/wishSubmission';
import { formatServiceWindows, normalizeTimeValue, resolveDefaultTimeWindow } from '@/components/wishlist/wishSubmission';
import type { SystemSetting } from '@/types';

interface WishFormData {
    type: string;
    positions: string[];
    priority: string;
    reason: string;
    status: string;
    admin_comment: string;
    range_enabled: boolean;
    range_start: string;
    range_end: string;
    requested_time_window_start?: string;
    requested_time_window_end?: string;
}

interface WishEntry {
    id?: string;
    date?: string;
    type?: string;
    position?: string;
    priority?: string;
    reason?: string;
    status?: string;
    admin_comment?: string;
    range_start?: string;
    range_end?: string;
    requested_time_window_start?: string | null;
    requested_time_window_end?: string | null;
}

interface ContractInfo {
    contractStart?: string | Date;
    contractEnd?: string | Date;
    contractRangeLabel?: string;
}

interface WishRequestDialogProps {
    isOpen: boolean;
    onClose: () => void;
    wish?: WishEntry;
    date?: Date | string;
    doctorName?: string;
    contractInfo?: ContractInfo;
    isReadOnly?: boolean;
    isAdmin?: boolean;
    canApprove?: boolean;
    onSave: (data: WishFormData) => void;
    onDelete: () => void;
    activePosition?: string;
    positions?: WishPositionOption[];
    initialDraft?: Partial<WishFormData>;
    rangeWishes?: WishEntry[];
}

const supportsServicePositions = (type: string | undefined): boolean =>
    type === 'service' || type === 'avoid_service';

/** Pseudo-position for "Kein Dienst"; saved as a no_service wish. */
const NO_SERVICE_OPTION = '__no_service__';

export default function WishRequestDialog({ 
    isOpen, 
    onClose, 
    wish, 
    date, 
    doctorName, 
    contractInfo,
    isReadOnly, 
    isAdmin, 
    canApprove = false,
    onSave, 
    onDelete,
    activePosition,
    positions = [],
    initialDraft,
    rangeWishes
}: WishRequestDialogProps) {
    const dialogContentRef = useRef<HTMLDivElement | null>(null);
    const [timeWindowOpen, setTimeWindowOpen] = useState(false);
    /** True once the times were edited by hand (or a saved window was opened). */
    const timeWindowTouchedRef = useRef(false);
    /** Services already stored as a wish when the dialog was opened. */
    const [persistedPositions, setPersistedPositions] = useState<string[]>([]);
    const [formData, setFormData] = useState<WishFormData>({
        type: 'service',
        positions: [],
        priority: 'medium',
        reason: '',
        status: 'pending',
        admin_comment: '',
        range_enabled: false,
        range_start: '',
        range_end: '',
        requested_time_window_start: '',
        requested_time_window_end: '',
    });

    const { data: settings = [] } = useQuery({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
    });

    const deadlineMonths = (settings).find((s: SystemSetting) => s.key === 'wish_deadline_months')?.value;
    const isDeadlineRestricted = !isAdmin && deadlineMonths && !isNaN(parseInt(deadlineMonths));
    let isBlockedByDeadline = false;
    let minDate: Date | null = null;

    if (isDeadlineRestricted && date) {
        minDate = startOfMonth(addMonths(startOfDay(new Date()), parseInt(deadlineMonths) + 1));
        if (isBefore(date, minDate)) {
            isBlockedByDeadline = true;
        }
    }

    const contractStartInput = contractInfo?.contractStart ? (contractInfo.contractStart instanceof Date ? contractInfo.contractStart.toISOString().slice(0, 10) : contractInfo.contractStart) : undefined;
    const contractEndInput = contractInfo?.contractEnd ? (contractInfo.contractEnd instanceof Date ? contractInfo.contractEnd.toISOString().slice(0, 10) : contractInfo.contractEnd) : undefined;
    const isOutsideContract = !!date && !isDateWithinContract(date instanceof Date ? date : new Date(date), contractStartInput, contractEndInput);
    // Außerhalb der Vertragslaufzeit wird nichts Neues eingetragen. Über einen
    // bereits gestellten Wunsch muss aber entschieden werden können — Verträge
    // werden häufig erst später verlängert, während die Planung schon läuft.
    const isBlockedByContract = isOutsideContract && !(canApprove && wish);

    // Anzahl Tage des gewählten Zeitraums (für die Zusammenfassung).
    const rangeDayCount = (() => {
        if (!formData.range_enabled || !formData.range_start || !formData.range_end) return 0;
        const start = new Date(formData.range_start);
        const end = new Date(formData.range_end);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
        return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
    })();

    useEffect(() => {
        if (!isOpen) return;

        const wishPositions = wish && supportsServicePositions(wish.type)
            ? (initialDraft?.positions?.length ? initialDraft.positions : (wish.position ? [wish.position] : (activePosition ? [activePosition] : [])))
            : [];
        const draftPositions = initialDraft?.positions?.length ? initialDraft.positions : (activePosition ? [activePosition] : []);
        const initialDefault = resolveDefaultTimeWindow(wish ? wishPositions : draftPositions, positions);

        // Beide Zusatz-Sektionen starten zugeklappt; nur bei bereits gespeicherten
        // Werten wird das Arbeitszeit-Fenster automatisch aufgeklappt.
        setTimeWindowOpen(!!(normalizeTimeValue(wish?.requested_time_window_start) && normalizeTimeValue(wish?.requested_time_window_end)));

        // Ein gespeichertes Zeitfenster hat der Nutzer bewusst gewählt; ein nur
        // vorbelegtes Standardfenster darf weiter dem gewählten Dienst folgen.
        timeWindowTouchedRef.current = !!(
            normalizeTimeValue(wish?.requested_time_window_start) && normalizeTimeValue(wish?.requested_time_window_end)
        );

        // Bereits gespeicherte Dienste dieses Tages — im Dialog sind sie von den
        // in dieser Sitzung neu gewählten unterscheidbar (Badge/Farbe).
        const targetDateStr = wish?.date || (date ? format(date, 'yyyy-MM-dd') : '');
        const persisted = new Set<string>();
        for (const entry of [...(rangeWishes ?? []), ...(wish ? [wish] : [])]) {
            if (!supportsServicePositions(entry.type) || !entry.position) continue;
            if (entry.date && targetDateStr && entry.date !== targetDateStr) continue;
            persisted.add(entry.position);
        }
        setPersistedPositions([...persisted]);

        if (wish) {
            const isNoServiceWish = wish.type === 'no_service';
            setFormData({
                type: isNoServiceWish ? 'avoid_service' : (wish.type || 'service'),
                positions: isNoServiceWish ? [NO_SERVICE_OPTION] : wishPositions,
                priority: wish.priority || 'medium',
                reason: wish.reason || '',
                status: wish.status || 'pending',
                admin_comment: wish.admin_comment || '',
                range_enabled: initialDraft?.range_enabled ?? !!(wish.range_start || wish.range_end),
                range_start: initialDraft?.range_start || wish.range_start || wish.date || '',
                range_end: initialDraft?.range_end || wish.range_end || wish.date || '',
                requested_time_window_start: normalizeTimeValue(wish.requested_time_window_start) || initialDefault?.start || '',
                requested_time_window_end: normalizeTimeValue(wish.requested_time_window_end) || initialDefault?.end || ''
            });
        } else {
            const dateStr = date ? format(date, 'yyyy-MM-dd') : '';
            setFormData({
                type: initialDraft?.type || 'service',
                positions: draftPositions,
                priority: initialDraft?.priority || 'medium',
                reason: initialDraft?.reason || '',
                status: initialDraft?.status || 'pending',
                admin_comment: initialDraft?.admin_comment || '',
                range_enabled: initialDraft?.range_enabled || false,
                range_start: initialDraft?.range_start || dateStr,
                range_end: initialDraft?.range_end || dateStr,
                requested_time_window_start: initialDefault?.start || '',
                requested_time_window_end: initialDefault?.end || ''
            });
        }
    }, [isOpen, wish, activePosition, initialDraft, date, positions, rangeWishes]);

    // Standard-Arbeitszeitfenster des aktuell gewählten Dienstes (für Hinweis).
    const defaultTimeWindow = useMemo(
        () => resolveDefaultTimeWindow(formData.positions, positions),
        [formData.positions, positions]
    );

    // Zusammenfassung für den zugeklappten "Arbeitszeit ändern"-Header.
    const requestedWindowLabel = useMemo(() => {
        const start = normalizeTimeValue(formData.requested_time_window_start);
        const end = normalizeTimeValue(formData.requested_time_window_end);
        return start && end ? `${start}–${end}` : null;
    }, [formData.requested_time_window_start, formData.requested_time_window_end]);

    const timeWindowSummary = useMemo(() => {
        const standardLabel = defaultTimeWindow ? `${defaultTimeWindow.start}–${defaultTimeWindow.end}` : null;
        if (requestedWindowLabel && standardLabel && requestedWindowLabel !== standardLabel) {
            return `${requestedWindowLabel} statt ${standardLabel}`;
        }
        if (standardLabel) return `Standard: ${standardLabel}`;
        if (requestedWindowLabel) return requestedWindowLabel;
        return 'Kein Standard-Zeitfenster hinterlegt';
    }, [requestedWindowLabel, defaultTimeWindow]);

    /**
     * Wechsel der gewählten Dienste. Solange der Nutzer die Arbeitszeit nicht
     * von Hand geändert hat, folgt sie weiter dem Standardfenster des (ersten)
     * gewählten Dienstes — der Wechsel von Früh auf Spät darf nicht die
     * Früh-Zeiten stehen lassen.
     */
    const changePositions = (nextPositions: string[], patch: Partial<WishFormData> = {}) => {
        setFormData((prev) => {
            const merged: WishFormData = { ...prev, ...patch, positions: nextPositions };
            if (timeWindowTouchedRef.current) return merged;
            const nextDefault = resolveDefaultTimeWindow(nextPositions, positions);
            return {
                ...merged,
                requested_time_window_start: nextDefault?.start ?? '',
                requested_time_window_end: nextDefault?.end ?? '',
            };
        });
    };

    // Mehrere-Tage-Auswahl: der Header-Toggle schaltet den Zeitraum ein/aus.
    const applyRangeEnabled = (enabled: boolean) => {
        const dateStr = date ? format(date, 'yyyy-MM-dd') : '';
        setFormData((prev) => ({
            ...prev,
            range_enabled: enabled,
            range_start: enabled ? (prev.range_start || dateStr) : dateStr,
            range_end: enabled ? (prev.range_end || dateStr) : dateStr,
        }));
    };

    useEffect(() => {
        if (!isOpen) return;

        requestAnimationFrame(() => {
            dialogContentRef.current?.focus({ preventScroll: true });
        });
    }, [isOpen]);

    const handleSubmit = () => {
        if (isBlockedByContract) {
            alert('Das gewählte Datum liegt außerhalb der Vertragslaufzeit.');
            return;
        }

        if (formData.range_enabled) {
            if (!formData.range_start || !formData.range_end) {
                alert('Bitte Start- und Enddatum für den Zeitraum auswählen.');
                return;
            }
            if (formData.range_end < formData.range_start) {
                alert('Das Enddatum darf nicht vor dem Startdatum liegen.');
                return;
            }

            const clampedRange = clampRangeToContract(
                new Date(formData.range_start),
                new Date(formData.range_end),
                contractStartInput,
                contractEndInput,
            );

            if (!clampedRange) {
                alert('Der gewählte Zeitraum liegt vollständig außerhalb der Vertragslaufzeit.');
                return;
            }
        }

        if (supportsServicePositions(formData.type) && formData.positions.length === 0) {
            alert('Bitte mindestens einen Dienst auswählen.');
            return;
        }

        const dataToSave: WishFormData = { ...formData };

        if (formData.type === 'avoid_service' && formData.positions.includes(NO_SERVICE_OPTION)) {
            dataToSave.type = 'no_service';
            dataToSave.positions = [];
        }
        if (!formData.range_enabled) {
            dataToSave.range_start = '';
            dataToSave.range_end = '';
        }

        if (formData.type !== 'service') {
            dataToSave.requested_time_window_start = '';
            dataToSave.requested_time_window_end = '';
        }

        onSave(dataToSave);
        onClose();
    };

    const handleDelete = () => {
        if (window.confirm(
            wish?.status === 'approved'
                ? "Möchten Sie diesen genehmigten Eintrag wirklich löschen? Der zugehörige Dienst wird ebenfalls entfernt."
                : "Möchten Sie diesen Eintrag wirklich löschen?"
        )) {
            onDelete();
            onClose();
        }
    };

    if (!date) return null;

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent
                ref={dialogContentRef}
                onOpenAutoFocus={(event) => { event.preventDefault(); }}
                className="flex flex-col max-h-[85vh] overflow-hidden p-0 !gap-0 sm:max-w-[500px] max-sm:w-[calc(100dvw-1rem)] max-sm:max-w-[calc(100dvw-1rem)] max-sm:max-h-[calc(100dvh-2rem)] max-sm:left-1/2 max-sm:-translate-x-1/2 max-sm:top-1/2 max-sm:-translate-y-1/2"
                data-testid="wish-request-dialog"
            >
                <DialogHeader className="px-4 sm:px-6 pt-6 pb-0 shrink-0">
                    <DialogTitle className="pr-8">
                        Wunsch für {format(date, 'EEEE, d. MMMM yyyy', { locale: de })}
                    </DialogTitle>
                    <p className="text-sm text-slate-500">
                        Arzt: {doctorName}
                    </p>
                </DialogHeader>

                <div className="px-4 sm:px-6 shrink-0">
                    {isBlockedByDeadline && (
                        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-sm mb-2 flex items-start">
                            <AlertTriangle className="w-5 h-5 mr-2 flex-shrink-0 mt-0.5" />
                            <div>
                                <strong>Frist überschritten:</strong> Wünsche können nur {deadlineMonths} Monate im Voraus eingereicht werden. 
                                Frühestes mögliches Datum: {minDate ? format(minDate, 'dd.MM.yyyy') : ''}.
                            </div>
                        </div>
                    )}

                    {isOutsideContract && (
                        <div className="bg-amber-50 border border-amber-200 text-amber-700 px-4 py-3 rounded-md text-sm mb-2 flex items-start">
                            <AlertTriangle className="w-5 h-5 mr-2 flex-shrink-0 mt-0.5" />
                            <div>
                                {isBlockedByContract ? (
                                    <>
                                        <strong>Außerhalb des Vertrags:</strong> Für dieses Datum können keine Wünsche eingetragen werden.
                                        {contractInfo?.contractRangeLabel ? ` Vertragszeitraum: ${contractInfo.contractRangeLabel}.` : ''}
                                    </>
                                ) : (
                                    <>
                                        <strong>Außerhalb des Vertrags:</strong> Der Wunsch kann nur entschieden (genehmigt/abgelehnt) werden, nicht neu eingetragen.
                                        {contractInfo?.contractRangeLabel ? ` Vertragszeitraum: ${contractInfo.contractRangeLabel}.` : ''}
                                    </>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                <div className="overflow-y-auto overflow-x-hidden flex-1 px-4 sm:px-6 py-4 space-y-6 min-w-0">
                    <div className="space-y-3">
                        <Label>Art des Wunsches</Label>
                        <RadioGroup 
                            value={formData.type} 
                            onValueChange={(val) => {
                                changePositions(
                                    formData.positions.filter(p => p !== NO_SERVICE_OPTION),
                                    { type: val },
                                );
                            }}
                            className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-4 sm:gap-y-2"
                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                        >
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="service" id="r-service" />
                                <Label htmlFor="r-service" className="flex items-center cursor-pointer text-green-700 font-medium">
                                    <CheckCircle2 className="w-4 h-4 mr-2" />
                                    Dienstwunsch
                                </Label>
                            </div>
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="avoid_service" id="r-avoid_service" />
                                <Label htmlFor="r-avoid_service" className="flex items-center cursor-pointer text-rose-700 font-medium">
                                    <Ban className="w-4 h-4 mr-2" />
                                    Dienst vermeiden
                                </Label>
                            </div>
                        </RadioGroup>
                    </div>

                    {supportsServicePositions(formData.type) && (positions.length > 0 || formData.type === 'avoid_service') && (
                        <div className="space-y-2 min-w-0">
                            <Label className="text-xs uppercase tracking-wider font-semibold text-slate-500">
                                {formData.type === 'avoid_service' ? 'Zu vermeidende Dienste' : 'Dienste (Mehrfachauswahl möglich)'}
                            </Label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {formData.type === 'avoid_service' && (
                                    <label className="flex items-center gap-2 cursor-pointer rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-sm font-medium text-red-700 select-none">
                                        <Checkbox
                                            className="shrink-0"
                                            checked={formData.positions.includes(NO_SERVICE_OPTION)}
                                            onCheckedChange={(checked) => {
                                                changePositions(checked === true ? [NO_SERVICE_OPTION] : []);
                                            }}
                                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                        />
                                        Kein Dienst
                                    </label>
                                )}
                                {positions.map(option => {
                                    const windowLabel = formatServiceWindows(option.windows);
                                    const isChecked = formData.positions.includes(option.value);
                                    const wasStored = isChecked && persistedPositions.includes(option.value);
                                    return (
                                    <label
                                        key={option.value}
                                        className={`flex items-start gap-2 cursor-pointer rounded-md border bg-surface px-2 py-1.5 text-sm text-slate-700 select-none ${wasStored ? 'border-emerald-400' : 'border-slate-200 hover:bg-slate-50'}`}
                                    >
                                        <Checkbox
                                            className="mt-0.5 shrink-0"
                                            checked={formData.positions.includes(option.value)}
                                            onCheckedChange={(checked) => {
                                                const next = checked === true
                                                    ? [...formData.positions.filter(p => p !== NO_SERVICE_OPTION), option.value]
                                                    : formData.positions.filter(p => p !== option.value);
                                                changePositions(next);
                                            }}
                                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                        />
                                        {/* Der Name bleibt die Hauptzeile; die
                                            Zeitfenster stehen darunter, damit ein
                                            Dienst mit vielen Fenstern den Namen
                                            nicht aus der Zeile drängt. */}
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate">{option.label}</span>
                                            {windowLabel && (
                                                <span className="block truncate text-[11px] leading-tight text-slate-400">
                                                    {windowLabel}
                                                </span>
                                            )}
                                        </span>
                                        {/* Bereits gespeichert vs. in dieser Sitzung neu
                                            gewählt — Farbe allein reicht nicht, der Text
                                            macht den Unterschied vorlesbar. */}
                                        {isChecked && (
                                            <span
                                                className={`mt-0.5 shrink-0 rounded px-1.5 text-[10px] font-medium leading-5 ${wasStored ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}
                                            >
                                                {wasStored ? 'eingetragen' : 'neu'}
                                            </span>
                                        )}
                                    </label>
                                    );
                                })}
                            </div>
                            {formData.range_enabled && formData.positions.length > 0 && rangeDayCount > 0 && (
                                <p className="text-xs text-slate-500">
                                    {formData.positions.length} {formData.positions.length === 1 ? 'Dienst' : 'Dienste'} × {rangeDayCount} {rangeDayCount === 1 ? 'Tag' : 'Tage'} = {formData.positions.length * rangeDayCount} Einträge
                                </p>
                            )}
                        </div>
                    )}

                    {/* Zusatzoption: mehrere Tage auswählen (einklappbar) */}
                    <div className="rounded-lg border bg-slate-50 min-w-0 overflow-hidden">
                        <button
                            type="button"
                            data-testid="wish-range-toggle"
                            aria-expanded={formData.range_enabled}
                            onClick={() => { applyRangeEnabled(!formData.range_enabled); }}
                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                            className="flex w-full items-center justify-between gap-3 p-3 text-left disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <div className="flex items-center gap-2 min-w-0">
                                <CalendarRange className="w-4 h-4 shrink-0 text-slate-500" />
                                <div className="min-w-0">
                                    <div className="text-sm font-medium text-slate-800">Mehrere Tage auswählen</div>
                                    <div className="truncate text-xs text-slate-500">
                                        {formData.range_enabled && formData.range_start && formData.range_end
                                            ? `${format(new Date(formData.range_start), 'dd.MM.yyyy')} – ${format(new Date(formData.range_end), 'dd.MM.yyyy')}`
                                            : 'Standard: nur der angeklickte Tag'}
                                    </div>
                                </div>
                            </div>
                            <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${formData.range_enabled ? 'rotate-180' : ''}`} />
                        </button>
                        {formData.range_enabled && (
                            <div className="border-t px-3 pb-3 pt-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1">
                                        <Label>Von</Label>
                                        <Input
                                            data-testid="wish-range-start"
                                            type="date"
                                            value={formData.range_start || ''}
                                            onChange={(e) => { setFormData({ ...formData, range_start: e.target.value }); }}
                                            min={contractStartInput}
                                            max={contractEndInput}
                                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                            className="bg-surface"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label>Bis</Label>
                                        <Input
                                            data-testid="wish-range-end"
                                            type="date"
                                            value={formData.range_end || ''}
                                            onChange={(e) => { setFormData({ ...formData, range_end: e.target.value }); }}
                                            min={contractStartInput}
                                            max={contractEndInput}
                                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                            className="bg-surface"
                                        />
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Zusatzoption: Arbeitszeit ändern (einklappbar) */}
                    {formData.type === 'service' && (
                        <div className="rounded-lg border bg-slate-50 min-w-0 overflow-hidden">
                            <button
                                type="button"
                                data-testid="wish-time-window-toggle"
                                aria-expanded={timeWindowOpen}
                                onClick={() => { setTimeWindowOpen((prev) => !prev); }}
                                className="flex w-full items-center justify-between gap-3 p-3 text-left"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Clock className="w-4 h-4 shrink-0 text-slate-500" />
                                    <div className="min-w-0">
                                        <div className="text-sm font-medium text-slate-800">Arbeitszeit ändern</div>
                                        <div className="truncate text-xs text-slate-500">{timeWindowSummary}</div>
                                    </div>
                                </div>
                                <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${timeWindowOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {timeWindowOpen && (
                                <div className="border-t px-3 pb-3 pt-3 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="space-y-1">
                                            <Label htmlFor="wish-time-window-start" className="text-xs text-slate-500">Von</Label>
                                            <Input
                                                id="wish-time-window-start"
                                                data-testid="wish-time-window-start"
                                                type="time"
                                                value={formData.requested_time_window_start || ''}
                                                onChange={(e) => {
                                                    timeWindowTouchedRef.current = true;
                                                    setFormData({ ...formData, requested_time_window_start: e.target.value });
                                                }}
                                                disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                                className="bg-surface"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <Label htmlFor="wish-time-window-end" className="text-xs text-slate-500">Bis</Label>
                                            <Input
                                                id="wish-time-window-end"
                                                data-testid="wish-time-window-end"
                                                type="time"
                                                value={formData.requested_time_window_end || ''}
                                                onChange={(e) => {
                                                    timeWindowTouchedRef.current = true;
                                                    setFormData({ ...formData, requested_time_window_end: e.target.value });
                                                }}
                                                disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                                                className="bg-surface"
                                            />
                                        </div>
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                        Unverändert lassen = Standard-Arbeitszeit des Dienstes verwenden. Die Abweichung wird dem Planer angezeigt.
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label>Begründung (Optional)</Label>
                        <Textarea 
                            data-testid="wish-reason-input"
                            placeholder="z.B. Hochzeit, Geburtstag, Fortbildung..." 
                            value={formData.reason}
                            onChange={(e) => { setFormData({...formData, reason: e.target.value}); }}
                            disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                            className="resize-none"
                            rows={2}
                        />
                    </div>

                    {(canApprove || (!isAdmin && wish && (wish.status !== 'pending' || wish.admin_comment))) && (
                        <div className="border-t pt-4 space-y-4 bg-slate-50 p-4 rounded-lg min-w-0">
                            <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                                <AlertCircle className="w-4 h-4" />
                                Administration / Genehmigung
                            </div>
                            
                            <div className="space-y-2 min-w-0">
                                <Label>Status</Label>
                                <Select 
                                    value={formData.status} 
                                    onValueChange={(val) => { setFormData({...formData, status: val}); }}
                                    disabled={!canApprove}
                                >
                                    <SelectTrigger data-testid="wish-admin-status-trigger" className={
                                        formData.status === 'approved' ? 'text-green-600 font-medium' :
                                        formData.status === 'rejected' ? 'text-red-600 font-medium' :
                                        'text-amber-600 font-medium'
                                    }>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="pending">Ausstehend</SelectItem>
                                        <SelectItem value="noted">Vermerkt</SelectItem>
                                        <SelectItem value="approved">Genehmigt</SelectItem>
                                        <SelectItem value="rejected">Abgelehnt</SelectItem>
                                        <SelectItem value="cancellation_requested">Stornierung angefragt</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-2">
                                <Label>Kommentar (Admin)</Label>
                                <Textarea 
                                    data-testid="wish-admin-comment-input"
                                    placeholder="Begründung für Genehmigung/Ablehnung..." 
                                    value={formData.admin_comment}
                                    onChange={(e) => { setFormData({...formData, admin_comment: e.target.value}); }}
                                    disabled={!isAdmin}
                                    className="resize-none bg-surface"
                                    rows={2}
                                />
                            </div>
                        </div>
                    )}
                </div>

                <DialogFooter className="shrink-0 bg-surface border-t px-4 sm:px-6 py-4 gap-4 sm:flex-row sm:items-end sm:justify-between">
                    {wish || (rangeWishes && rangeWishes.length > 1) ? (
                        <Button 
                            data-testid="wish-delete-button"
                            variant="destructive" 
                            onClick={handleDelete}
                            type="button"
                            className="w-full sm:w-auto"
                        >
                            <Trash2 className="w-4 h-4 mr-2" />
                            Löschen
                        </Button>
                    ) : (
                        <div />
                    )}
                    <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-end gap-3 sm:ml-auto">
                        <div className="space-y-1">
                            <Label className="text-xs text-slate-500">Priorität</Label>
                            <Select 
                                value={formData.priority} 
                                onValueChange={(val) => { setFormData({...formData, priority: val}); }}
                                disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract}
                            >
                                <SelectTrigger data-testid="wish-priority-trigger" className="h-9 min-w-[110px] w-full sm:w-auto">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="low">Niedrig</SelectItem>
                                    <SelectItem value="medium">Mittel</SelectItem>
                                    <SelectItem value="high">Hoch</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex gap-3 w-full sm:w-auto">
                            <Button data-testid="wish-cancel-button" variant="outline" onClick={onClose} type="button" className="flex-1 sm:flex-none">
                                Abbrechen
                            </Button>
                            <Button data-testid="wish-save-button" onClick={handleSubmit} disabled={(isReadOnly && !isAdmin) || isBlockedByDeadline || isBlockedByContract} className="flex-1 sm:flex-none">
                                Speichern
                            </Button>
                        </div>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
