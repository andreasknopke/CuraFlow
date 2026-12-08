/**
 * CuraFlow — manual Tisoware absence import.
 *
 * The nightly cron imports absences once a day; this dialog lets a planner
 * re-import a chosen set of employees for a chosen period (year, current month
 * or a custom range) without waiting for the next night.
 *
 * The request goes to the tenant-scoped `POST /api/vacation/tisoware-refresh`:
 * employee IDs are resolved through `EmployeeTenantAssignment`, so a foreign id
 * simply yields no payroll row. Selecting everyone is sent as "all linked
 * employees" (no `doctorIds`), which also covers employees that are linked but
 * have no local Doctor row yet.
 *
 * @module components/vacation/TisowareImportDialog
 */

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { endOfMonth, format, startOfMonth } from 'date-fns';
import { de } from 'date-fns/locale';
import { toast } from 'sonner';
import { Download, Loader2, RefreshCw } from 'lucide-react';

import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';

type PeriodMode = 'year' | 'month' | 'range';

export interface TisowareImportDoctor {
    id: string;
    name: string;
    role?: string | null;
}

export interface TisowareImportDialogProps {
    /** Employees the user may pick from (already filtered/sorted by the page). */
    doctors: TisowareImportDoctor[];
    /** Preselected employee (e.g. the one currently open in the single view). */
    defaultDoctorId?: string | null;
    /** Year shown on the page — the "whole year" preset uses it. */
    displayedYear: number;
}

/** Trimmed shape of the `/api/vacation/tisoware-refresh` response. */
interface TisowareRefreshResponse {
    skipped: boolean;
    reason?: string;
    imported?: number;
    skipped_existing?: number;
    unresolved_conflicts?: number;
}

const isRefreshResponse = (value: unknown): value is TisowareRefreshResponse =>
    typeof value === 'object' && value !== null && typeof (value as { skipped?: unknown }).skipped === 'boolean';

const toIso = (date: Date): string => format(date, 'yyyy-MM-dd');

/** Resolve the period bound for the chosen mode. */
function resolvePeriod(mode: PeriodMode, year: number, from: string, to: string): { dateFrom: string; dateTo: string } | null {
    if (mode === 'year') {
        return { dateFrom: `${year}-01-01`, dateTo: `${year}-12-31` };
    }
    if (mode === 'month') {
        const now = new Date();
        return { dateFrom: toIso(startOfMonth(now)), dateTo: toIso(endOfMonth(now)) };
    }
    if (!from || !to || from > to) return null;
    return { dateFrom: from, dateTo: to };
}

export default function TisowareImportDialog({
    doctors,
    defaultDoctorId = null,
    displayedYear,
}: TisowareImportDialogProps) {
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [periodMode, setPeriodMode] = useState<PeriodMode>('year');
    const monthStart = toIso(startOfMonth(new Date()));
    const monthEnd = toIso(endOfMonth(new Date()));
    const [rangeFrom, setRangeFrom] = useState(monthStart);
    const [rangeTo, setRangeTo] = useState(monthEnd);

    const allIds = useMemo(() => doctors.map((doctor) => doctor.id), [doctors]);
    const allSelected = allIds.length > 0 && selectedIds.length === allIds.length;
    const period = resolvePeriod(periodMode, displayedYear, rangeFrom, rangeTo);

    /** Reset on open so a previous selection does not leak into the next run. */
    const handleOpenChange = (nextOpen: boolean): void => {
        if (nextOpen) {
            const preselected = defaultDoctorId && allIds.includes(defaultDoctorId)
                ? [defaultDoctorId]
                : allIds;
            setSelectedIds(preselected);
            setPeriodMode('year');
            setRangeFrom(monthStart);
            setRangeTo(monthEnd);
        }
        setOpen(nextOpen);
    };

    const toggleDoctor = (doctorId: string): void => {
        setSelectedIds((current) => (
            current.includes(doctorId)
                ? current.filter((id) => id !== doctorId)
                : [...current, doctorId]
        ));
    };

    const toggleAll = (): void => {
        setSelectedIds(allSelected ? [] : allIds);
    };

    const importMutation = useMutation({
        mutationFn: async (): Promise<TisowareRefreshResponse> => {
            if (!period) throw new Error('Zeitraum ist unvollständig.');
            const body: Record<string, unknown> = {
                dateFrom: period.dateFrom,
                dateTo: period.dateTo,
            };
            // Everyone selected → let the server use all linked employees of the
            // tenant (that also covers employees without a local Doctor row).
            if (!allSelected) {
                body.doctorIds = selectedIds;
            }
            const response: unknown = await api.request('/api/vacation/tisoware-refresh', {
                method: 'POST',
                body,
            });
            if (!isRefreshResponse(response)) {
                throw new Error('Unerwartete Antwort der Schnittstelle.');
            }
            return response;
        },
        onSuccess: (result) => {
            void queryClient.invalidateQueries({ queryKey: ['central-absences'] });
            void queryClient.invalidateQueries({ queryKey: ['shifts'] });

            if (result.skipped) {
                if (result.reason === 'import_disabled') {
                    toast.error('Der Tisoware-Import ist für diesen Mandanten deaktiviert (Admin → Einstellungen).');
                } else if (result.reason === 'cooldown') {
                    toast.info('Es wurde gerade bereits importiert. Bitte in einer Minute erneut versuchen.');
                } else if (result.reason === 'tisoware_unavailable') {
                    toast.error('Tisoware ist nicht erreichbar. Bitte später erneut versuchen.');
                } else {
                    toast.info('Keine verknüpften Mitarbeiter für die Auswahl gefunden.');
                }
                return;
            }

            const imported = result.imported ?? 0;
            const unresolved = result.unresolved_conflicts ?? 0;
            if (imported > 0) {
                toast.success(
                    `Tisoware-Import: ${imported} Abwesenheit${imported === 1 ? '' : 'en'} übernommen` +
                    (unresolved > 0 ? `, ${unresolved} Konflikt${unresolved === 1 ? '' : 'e'} offen` : '')
                );
                setOpen(false);
                return;
            }
            toast.info('Keine neuen Abwesenheiten im gewählten Zeitraum.');
            setOpen(false);
        },
        onError: (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            toast.error(`Tisoware-Import fehlgeschlagen: ${message}`);
        },
    });

    const canSubmit = selectedIds.length > 0 && period !== null && !importMutation.isPending;

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogTrigger asChild>
                <Button variant="outline" data-testid="vacation-tisoware-import-button">
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Tisoware-Import
                </Button>
            </DialogTrigger>

            <DialogContent className="max-w-lg" data-testid="tisoware-import-dialog">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Download className="w-5 h-5 text-indigo-600" />
                        Manueller Tisoware-Import
                    </DialogTitle>
                    <DialogDescription>
                        Übernimmt die Abwesenheiten der ausgewählten Mitarbeiter für den gewählten Zeitraum.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-5">
                    {/* Employees */}
                    <div className="space-y-2">
                        <Label className="text-sm font-semibold text-slate-700">Mitarbeiter</Label>
                        <div className="flex items-center gap-2 pb-1">
                            <Checkbox
                                id="tisoware-import-select-all"
                                data-testid="tisoware-import-select-all"
                                checked={allSelected}
                                onCheckedChange={toggleAll}
                            />
                            <Label htmlFor="tisoware-import-select-all" className="cursor-pointer text-sm text-slate-600">
                                Alle Mitarbeiter ({allIds.length})
                            </Label>
                            <span className="ml-auto text-xs text-slate-500">
                                {selectedIds.length} ausgewählt
                            </span>
                        </div>
                        <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                            {doctors.length === 0 ? (
                                <p className="py-2 text-center text-xs text-slate-400">Keine Mitarbeiter verfügbar.</p>
                            ) : doctors.map((doctor) => (
                                <label
                                    key={doctor.id}
                                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-slate-50"
                                >
                                    <Checkbox
                                        checked={selectedIds.includes(doctor.id)}
                                        onCheckedChange={() => { toggleDoctor(doctor.id); }}
                                        data-testid={`tisoware-import-doctor-${doctor.id}`}
                                    />
                                    <span className="text-sm text-slate-900">{doctor.name}</span>
                                    {doctor.role ? (
                                        <span className="ml-auto text-xs text-slate-400">{doctor.role}</span>
                                    ) : null}
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* Period */}
                    <div className="space-y-2">
                        <Label className="text-sm font-semibold text-slate-700">Zeitraum</Label>
                        <RadioGroup
                            value={periodMode}
                            onValueChange={(value: string) => {
                                setPeriodMode(value === 'month' || value === 'range' ? value : 'year');
                            }}
                            className="gap-2"
                        >
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-900">
                                <RadioGroupItem value="year" data-testid="tisoware-import-period-year" />
                                Ganzes Jahr {displayedYear}
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-900">
                                <RadioGroupItem value="month" data-testid="tisoware-import-period-month" />
                                Aktueller Monat ({format(new Date(), 'MMMM yyyy', { locale: de })})
                            </label>
                            <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-900">
                                <RadioGroupItem value="range" data-testid="tisoware-import-period-range" />
                                Eigener Zeitraum
                            </label>
                        </RadioGroup>

                        {periodMode === 'range' && (
                            <div className="flex items-center gap-2 pt-1">
                                <Input
                                    type="date"
                                    value={rangeFrom}
                                    onChange={(event) => { setRangeFrom(event.target.value); }}
                                    data-testid="tisoware-import-from"
                                    className="h-9"
                                    aria-label="Beginn"
                                />
                                <span className="text-sm text-slate-500">bis</span>
                                <Input
                                    type="date"
                                    value={rangeTo}
                                    onChange={(event) => { setRangeTo(event.target.value); }}
                                    data-testid="tisoware-import-to"
                                    className="h-9"
                                    aria-label="Ende"
                                />
                            </div>
                        )}

                        {period && (
                            <p className="text-xs text-slate-500">
                                {format(new Date(`${period.dateFrom}T00:00:00`), 'dd.MM.yyyy')}
                                {' – '}
                                {format(new Date(`${period.dateTo}T00:00:00`), 'dd.MM.yyyy')}
                            </p>
                        )}
                        {!period && (
                            <p className="text-xs text-red-600">Bitte einen vollständigen Zeitraum angeben.</p>
                        )}
                    </div>
                </div>

                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={() => { setOpen(false); }} disabled={importMutation.isPending}>
                        Abbrechen
                    </Button>
                    <Button
                        onClick={() => { importMutation.mutate(); }}
                        disabled={!canSubmit}
                        data-testid="tisoware-import-submit"
                    >
                        {importMutation.isPending ? (
                            <>
                                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                Import läuft…
                            </>
                        ) : (
                            <>
                                <RefreshCw className="w-4 h-4 mr-2" />
                                Import starten
                            </>
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
