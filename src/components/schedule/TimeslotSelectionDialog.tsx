import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatMinutesAsTime, parseTimeToMinutes } from './scheduleBoardHelpers';
import {
    getDefaultCustomTimeslotEndMinutes,
    normalizeCustomTimeslotEndMinutes,
    normalizeCustomTimeslotStartMinutes,
} from './timeslotSelectionUtils';

/**
 * Zeitfenster-Auswahl für einen Dienst.
 *
 * Zeigt die Zeitfenster als kompakte Liste; das ausgewählte Fenster hat genau
 * eine Editor-Zeile, in der Start und Ende angepasst werden können (z. B.
 * Früh 07:00–15:00 → 08:00–15:00 bei späterem Beginn). Unveränderte Zeiten
 * werden als reine Auswahl gemeldet, damit kein Override gespeichert wird.
 */

export interface TimeslotDialogOption {
    id: string;
    label?: string;
    timeRange?: string | null;
    effectiveTimeRange?: string | null;
    leavesEarly?: boolean;
    canCustomize?: boolean;
    slotStartMinutes?: number | null;
    slotEndMinutes?: number | null;
    effectiveStartMinutes?: number | null;
    effectiveEndMinutes?: number | null;
    customBreakMinutes?: number;
    [key: string]: unknown;
}

export interface TimeslotSelectionResult {
    timeslotId: string;
    startTime: string | null;
    endTime: string | null;
    breakMinutes: number;
    isCustom: boolean;
}

interface TimeslotSelectionDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    description: string;
    options: TimeslotDialogOption[];
    allowCustomEditing?: boolean;
    activeTimeslotId?: string | null;
    initialStartMinutesByOption?: Record<string, number>;
    initialEndMinutesByOption?: Record<string, number>;
    /**
     * Window the employee is already scheduled for (e.g. dragged out of their
     * workplace). Offered as a one-click transfer so the planner does not have
     * to retype it.
     */
    suggestedWindow?: { startTime: string | null; endTime: string | null; label?: string | null } | null;
    /** Receives the bare slot id when applied as-is, else the edited window. */
    onApply: (selection: string | TimeslotSelectionResult) => void;
}

/** 'HH:MM' / 'HH:MM:SS' → the 'HH:MM' an <input type="time"> expects. */
const toTimeInputValue = (value: string | null | undefined): string => {
    if (!value) return '';
    const match = /^(\d{1,2}:\d{2})/.exec(String(value).trim());
    if (!match) return '';
    const [hours, minutes] = match[1].split(':');
    return `${hours.padStart(2, '0')}:${minutes}`;
};

const slotStart = (option: TimeslotDialogOption | null): number | null =>
    option ? (option.effectiveStartMinutes ?? option.slotStartMinutes ?? null) : null;

const slotEnd = (option: TimeslotDialogOption | null): number | null =>
    option ? getDefaultCustomTimeslotEndMinutes(option) : null;

export default function TimeslotSelectionDialog({
    open,
    onOpenChange,
    description,
    options,
    allowCustomEditing = false,
    activeTimeslotId = null,
    initialStartMinutesByOption,
    initialEndMinutesByOption,
    suggestedWindow = null,
    onApply,
}: TimeslotSelectionDialogProps) {
    // Seeded once per mount; the parent remounts via `key` for every open, so
    // edits are never clobbered by re-renders.
    const [selectedId, setSelectedId] = useState<string | null>(
        () => activeTimeslotId ?? options[0]?.id ?? null,
    );
    const [startByOption, setStartByOption] = useState<Record<string, number>>(
        () => ({ ...initialStartMinutesByOption }),
    );
    const [endByOption, setEndByOption] = useState<Record<string, number>>(
        () => ({ ...initialEndMinutesByOption }),
    );

    const selected = options.find((option) => option.id === selectedId) ?? options[0] ?? null;
    const defaultStart = slotStart(selected);
    const defaultEnd = slotEnd(selected);
    const currentStart = selected ? (startByOption[selected.id] ?? defaultStart) : null;
    const currentEnd = selected ? (endByOption[selected.id] ?? defaultEnd) : null;

    const canEditSelected = Boolean(allowCustomEditing && selected?.canCustomize);
    const isDeviation = canEditSelected
        && Number.isFinite(currentStart)
        && Number.isFinite(currentEnd)
        && (currentStart !== defaultStart || currentEnd !== defaultEnd);

    const slotRange = selected?.timeRange
        ?? (Number.isFinite(defaultStart) && Number.isFinite(defaultEnd)
            ? `${formatMinutesAsTime(defaultStart)}-${formatMinutesAsTime(defaultEnd)}`
            : null);

    // "Bestehende Arbeitszeit übernehmen?": only useful when the employee really
    // is scheduled for a different window than the slot currently offers.
    const suggestedStart = toTimeInputValue(suggestedWindow?.startTime);
    const suggestedEnd = toTimeInputValue(suggestedWindow?.endTime);
    const suggestedLabel = suggestedStart && suggestedEnd
        ? (suggestedWindow?.label
            ? `${suggestedWindow.label} ${suggestedStart}–${suggestedEnd}`
            : `${suggestedStart}–${suggestedEnd}`)
        : null;
    const currentStartLabel = Number.isFinite(currentStart) ? formatMinutesAsTime(currentStart) : null;
    const currentEndLabel = Number.isFinite(currentEnd) ? formatMinutesAsTime(currentEnd) : null;
    const canTransferSuggested = Boolean(
        allowCustomEditing
        && selected
        && suggestedLabel
        && (suggestedStart !== currentStartLabel || suggestedEnd !== currentEndLabel),
    );

    const handleTransferSuggested = (): void => {
        if (!selected || !suggestedLabel) return;
        const startMinutes = parseTimeToMinutes(suggestedStart);
        const endMinutes = parseTimeToMinutes(suggestedEnd);
        if (!Number.isFinite(startMinutes) || !Number.isFinite(endMinutes)) return;
        setStartByOption((previous) => ({ ...previous, [selected.id]: startMinutes as number }));
        setEndByOption((previous) => ({ ...previous, [selected.id]: endMinutes as number }));
    };

    const handleRowClick = (option: TimeslotDialogOption): void => {
        // Without custom editing a click is the whole interaction.
        if (!allowCustomEditing) {
            onApply(option.id);
            return;
        }
        setSelectedId(option.id);
    };

    const handleStartChange = (value: string): void => {
        if (!selected) return;
        const normalizedStart = normalizeCustomTimeslotStartMinutes(selected, value);
        if (!Number.isFinite(normalizedStart)) return;
        setStartByOption((previous) => ({ ...previous, [selected.id]: normalizedStart as number }));
    };

    const handleEndChange = (value: string): void => {
        if (!selected) return;
        // Store the raw value; clamping happens on apply so typing isn't fought.
        const parsedEnd = parseTimeToMinutes(value);
        if (!Number.isFinite(parsedEnd)) return;
        setEndByOption((previous) => ({ ...previous, [selected.id]: parsedEnd as number }));
    };

    const handleApply = (): void => {        if (!selected) return;
        if (!canEditSelected) {
            onApply(selected.id);
            return;
        }

        const rawEnd = endByOption[selected.id];
        const appliedEnd = Number.isFinite(rawEnd)
            ? normalizeCustomTimeslotEndMinutes(selected, formatMinutesAsTime(rawEnd))
            : defaultEnd;
        if (!Number.isFinite(currentStart) || !Number.isFinite(appliedEnd)) return;

        // Untouched times stay a plain slot selection, so no override is stored
        // and later edits to the slot's own times still take effect.
        if (currentStart === defaultStart && appliedEnd === defaultEnd) {
            onApply(selected.id);
            return;
        }

        onApply({
            timeslotId: selected.id,
            startTime: formatMinutesAsTime(currentStart),
            endTime: formatMinutesAsTime(appliedEnd),
            breakMinutes: selected.customBreakMinutes ?? 0,
            isCustom: true,
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md" data-testid="schedule-timeslot-selection-dialog">
                <DialogHeader>
                    <DialogTitle>Zeitfenster wählen</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>

                <div className="space-y-3">
                    {canTransferSuggested && (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-indigo-900">
                                        Bestehende Arbeitszeit übernehmen?
                                    </p>
                                    <p className="text-xs text-indigo-700/80">
                                        Der Mitarbeiter ist aktuell für {suggestedLabel} eingeplant.
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="shrink-0 border-indigo-300 bg-surface text-indigo-800 hover:bg-indigo-100"
                                    onClick={handleTransferSuggested}
                                    data-testid="schedule-timeslot-transfer-suggested"
                                >
                                    {suggestedStart}–{suggestedEnd} übernehmen
                                </Button>
                            </div>
                        </div>
                    )}

                    <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
                        {options.map((option) => {
                            const isSelected = selected?.id === option.id;
                            const isActive = String(activeTimeslotId) === String(option.id);
                            // One value only — the planned range already covers FTE scaling.
                            const rangeLabel = option.effectiveTimeRange || option.timeRange;
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={() => { handleRowClick(option); }}
                                    className={cn(
                                        'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors',
                                        isSelected ? 'bg-emerald-50/70' : 'bg-surface hover:bg-slate-50',
                                    )}
                                    data-testid={`schedule-timeslot-option-${option.id}`}
                                >
                                    {allowCustomEditing ? (
                                        <span
                                            className={cn(
                                                'h-3.5 w-3.5 shrink-0 rounded-full border',
                                                isSelected ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300',
                                            )}
                                        />
                                    ) : null}
                                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">
                                        {option.label || 'Zeitfenster'}
                                    </span>
                                    {option.leavesEarly ? (
                                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                            <AlertTriangle className="h-3 w-3" />
                                            verkürzt
                                        </span>
                                    ) : null}
                                    {isActive ? (
                                        <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-emerald-700">
                                            Aktuell
                                        </span>
                                    ) : null}
                                    {rangeLabel ? (
                                        <span className="shrink-0 text-xs tabular-nums text-slate-500">{rangeLabel}</span>
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>

                    {canEditSelected && selected ? (
                        <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                <label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Start
                                    <Input
                                        type="time"
                                        step={300}
                                        value={Number.isFinite(currentStart) ? (formatMinutesAsTime(currentStart) ?? '') : ''}
                                        onChange={(event) => { handleStartChange(event.target.value); }}
                                        className="h-8 w-[118px]"
                                        data-testid={`schedule-timeslot-custom-start-${selected.id}`}
                                    />
                                </label>
                                <label className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                                    Ende
                                    <Input
                                        type="time"
                                        step={300}
                                        value={Number.isFinite(currentEnd) ? (formatMinutesAsTime(currentEnd) ?? '') : ''}
                                        onChange={(event) => { handleEndChange(event.target.value); }}
                                        className="h-8 w-[118px]"
                                        data-testid={`schedule-timeslot-custom-end-${selected.id}`}
                                    />
                                </label>
                                {isDeviation ? (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setStartByOption((previous) => ({ ...previous, [selected.id]: defaultStart as number }));
                                            setEndByOption((previous) => ({ ...previous, [selected.id]: defaultEnd as number }));
                                        }}
                                        className="text-xs text-slate-500 underline underline-offset-2 hover:text-slate-700"
                                        data-testid={`schedule-timeslot-custom-reset-${selected.id}`}
                                    >
                                        Zurücksetzen
                                    </button>
                                ) : null}
                            </div>
                            <p className="mt-1.5 text-xs text-slate-500">
                                {isDeviation
                                    ? `Abweichend von ${slotRange ?? 'Standard'} – der Bedarf gilt weiterhin als erfüllt.`
                                    : `Zeiten von ${selected.label || 'Zeitfenster'} – bei Bedarf anpassen.`}
                            </p>
                        </div>
                    ) : null}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => { onOpenChange(false); }}>Abbrechen</Button>
                    {allowCustomEditing && options.length > 0 ? (
                        <Button onClick={handleApply} data-testid="schedule-timeslot-apply">
                            Übernehmen
                        </Button>
                    ) : null}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
