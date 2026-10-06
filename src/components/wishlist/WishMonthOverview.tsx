import { useState, useEffect, useMemo } from 'react';
import { format, getDaysInMonth, addMonths, subMonths, isSameDay, isWeekend } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, XCircle, Eye, CheckSquare, Square, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StickyHorizontalScrollbar } from '@/components/ui/sticky-horizontal-scrollbar';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/api/client";
import { isWishOnDate } from '@/utils/wishRange';
import { resolveWishForCell } from '@/components/wishlist/wishCellResolution';
import { normalizeTimeValue } from '@/components/wishlist/wishSubmission';
import { isDateWithinContract } from '@/components/training/trainingContractUtils';
import type { ContractInfo } from '@/components/training/trainingContractUtils';
import {
    DEFAULT_WISHLIST_HOURS_SETTINGS,
    formatHours,
    parseWishlistHoursSettings,
    serializeWishlistHoursSettings,
    summariseWishlistHours,
    weekRangesInMonth,
    monthRange,
} from '@/components/wishlist/wishlistHours';
import type { HoursMetric, HoursSummary, WishlistHoursSettings } from '@/components/wishlist/wishlistHours';
import type { Doctor, WishRequest, ShiftEntry, Workplace, WorkplaceTimeslot } from '@/types';

interface WishMonthOverviewProps {
    year: number;
    month: number;
    doctors: Doctor[];
    contractInfoByDoctorId?: Record<string, ContractInfo>;
    wishes: WishRequest[];
    shifts: ShiftEntry[];
    onDateChange: (date: Date) => void;
    onToggle?: (date: Date, doctorId: string) => void;
    isSchoolHoliday?: (date: Date) => boolean;
    isPublicHoliday?: (date: Date) => boolean;
    activeTypes?: string[];
    workplaces?: Workplace[];
    workplaceTimeslots?: WorkplaceTimeslot[];
}

const METRIC_LABELS: Record<HoursMetric, string> = {
    worked: 'Geleistet',
    planned: 'Geplant',
    wished: 'Gewünscht',
    weekends: 'Wochenenden',
};

const PERIOD_LABELS: Record<WishlistHoursSettings['period'], string> = {
    week: 'Pro Woche',
    month: 'Pro Monat',
    both: 'Woche und Monat',
};

export default function WishMonthOverview({ 
    year, 
    month, 
    doctors, 
    contractInfoByDoctorId = {},
    wishes, 
    shifts,
    onDateChange,
    onToggle,
    isSchoolHoliday,
    isPublicHoliday,
    activeTypes,
    workplaces = [],
    workplaceTimeslots = [],
}: WishMonthOverviewProps) {
    const [hiddenDoctorIds, setHiddenDoctorIds] = useState<string[]>([]);
    const [isConfigOpen, setIsConfigOpen] = useState(false);
    const [showAbsences, setShowAbsences] = useState(true);
    const [hoursSettings, setHoursSettings] = useState<WishlistHoursSettings>(DEFAULT_WISHLIST_HOURS_SETTINGS);
    const showOccupiedDates = false;

    useEffect(() => {
        const loadPreferences = async () => {
            try {
                const user = await api.me() as Record<string, unknown> | null;
                if (user) {
                    if (user.wish_show_absences !== undefined) {
                        setShowAbsences(Boolean(user.wish_show_absences));
                    }
                    if (user.wish_hidden_doctors && Array.isArray(user.wish_hidden_doctors)) {
                        setHiddenDoctorIds(user.wish_hidden_doctors as string[]);
                    }
                    if (user.wish_hours_display !== undefined && user.wish_hours_display !== null) {
                        setHoursSettings(parseWishlistHoursSettings(user.wish_hours_display));
                    }
                }
            } catch (e) {
                console.error("Could not load preferences", e);
            }
        };
        loadPreferences();
    }, []);

    const saveHoursSettings = async (next: WishlistHoursSettings) => {
        setHoursSettings(next);
        try {
            await api.updateMe({ data: { wish_hours_display: serializeWishlistHoursSettings(next) } });
        } catch (e) {
            console.error("Could not save preference", e);
        }
    };

    const handleShowAbsencesChange = async (checked: boolean) => {
        setShowAbsences(checked);
        try {
            await api.updateMe({ data: { wish_show_absences: checked } });
        } catch (e) {
            console.error("Could not save preference", e);
        }
    };

    const saveHiddenDoctors = async (newHiddenIds: string[]) => {
        try {
            await api.updateMe({ data: { wish_hidden_doctors: newHiddenIds } });
        } catch (e) {
            console.error("Could not save preference", e);
        }
    };

    const currentMonth = new Date(year, month, 1);
    
    const handlePrevMonth = () => {
        const newDate = subMonths(currentMonth, 1);
        onDateChange(newDate);
    };

    const handleNextMonth = () => {
        const newDate = addMonths(currentMonth, 1);
        onDateChange(newDate);
    };

    const daysInMonth = getDaysInMonth(currentMonth);
    const days = Array.from({ length: daysInMonth }, (_, i) => new Date(year, month, i + 1));

    const visibleDoctors = doctors.filter((d: Doctor) => !hiddenDoctorIds.includes(d.id));
    const areAllDoctorsVisible = doctors.length > 0 && hiddenDoctorIds.length === 0;

    // ── Stundenübersicht (optional, standardmäßig aus) ──────────────────
    const hoursLookups = useMemo(() => {
        const timeslotById = new Map<string, { id: string; start_time?: string | null; end_time?: string | null }>();
        for (const ts of workplaceTimeslots) {
            timeslotById.set(String(ts.id), ts);
        }
        const defaultTimeslotIdByWorkplaceName = new Map<string, string>();
        const sorted = [...workplaceTimeslots].sort((a, b) => (a.order || 0) - (b.order || 0));
        for (const ts of sorted) {
            const workplace = workplaces.find((w) => String(w.id) === String(ts.workplace_id));
            if (!workplace?.name) continue;
            if (!defaultTimeslotIdByWorkplaceName.has(workplace.name)) {
                defaultTimeslotIdByWorkplaceName.set(workplace.name, String(ts.id));
            }
        }
        return { timeslotById, defaultTimeslotIdByWorkplaceName };
    }, [workplaceTimeslots, workplaces]);

    const enabledMetrics = useMemo(
        () => (Object.keys(METRIC_LABELS) as HoursMetric[]).filter((metric) => hoursSettings.metrics[metric]),
        [hoursSettings.metrics],
    );

    // Per period range (month and/or weeks) → per doctor → summary.
    const hoursByRange = useMemo(() => {
        if (!hoursSettings.enabled || enabledMetrics.length === 0) return [];

        const today = format(new Date(), 'yyyy-MM-dd');
        const ranges = [
            ...(hoursSettings.period === 'week' ? [] : [monthRange(year, month)]),
            ...(hoursSettings.period === 'month' ? [] : weekRangesInMonth(year, month)),
        ];

        return ranges.map((range) => ({
            range,
            byDoctorId: new Map<string, HoursSummary>(
                visibleDoctors.map((doctor: Doctor) => [
                    String(doctor.id),
                    summariseWishlistHours({
                        shifts,
                        wishes,
                        doctorId: String(doctor.id),
                        from: range.from,
                        to: range.to,
                        today,
                        lookups: hoursLookups,
                    }),
                ]),
            ),
        }));
    }, [hoursSettings, enabledMetrics.length, year, month, visibleDoctors, shifts, wishes, hoursLookups]);

    const formatMetricValue = (summary: HoursSummary, metric: HoursMetric): string => {
        switch (metric) {
            case 'worked': return formatHours(summary.workedMinutes);
            case 'planned': return formatHours(summary.plannedMinutes);
            case 'wished': return formatHours(summary.wishedMinutes);
            case 'weekends': return String(summary.weekendsWorked);
            default: return '';
        }
    };

    const metricTooltip = (metric: HoursMetric): string => {
        switch (metric) {
            case 'worked': return 'Bereits geleistete Stunden (Schichten vor heute)';
            case 'planned': return 'Geplante Stunden (Schichten ab heute)';
            case 'wished': return 'Gewünschte Stunden aus offenen Wünschen';
            case 'weekends': return 'Anzahl gearbeiteter Wochenendtage';
            default: return '';
        }
    };

    const getWish = (doctor: Doctor, date: Date) => resolveWishForCell(wishes, doctor.id, date, activeTypes);

    const hasAnyWish = (date: Date) => {
        const dateStr = format(date, 'yyyy-MM-dd');
        return wishes.some((w: WishRequest) => 
            isWishOnDate(w, dateStr) &&
            w.type === 'service' &&
            !!w.position &&
            activeTypes?.includes(w.position) === true
        );
    };

    const getAbsence = (doctor: Doctor, date: Date) => {
        if (!shifts) return null;
        const dateStr = format(date, 'yyyy-MM-dd');
        return shifts.find((s: ShiftEntry) => 
            s.doctor_id === doctor.id && 
            s.date === dateStr && 
            ["Urlaub", "Krank", "Frei", "Dienstreise", "Nicht verfügbar"].includes(s.position)
        );
    };

    const toggleDoctorVisibility = (docId: string) => {
        setHiddenDoctorIds(prev => {
            const newHiddenIds = prev.includes(docId) 
                ? prev.filter(id => id !== docId)
                : [...prev, docId];
            saveHiddenDoctors(newHiddenIds);
            return newHiddenIds;
        });
    };

    const showAllDoctors = () => {
        setHiddenDoctorIds([]);
        saveHiddenDoctors([]);
    };

    const hideAllDoctors = () => {
        const allDoctorIds = doctors.map((doc: Doctor) => doc.id);
        setHiddenDoctorIds(allDoctorIds);
        saveHiddenDoctors(allDoctorIds);
    };

    const toggleAllDoctorsVisibility = () => {
        if (areAllDoctorsVisible) {
            hideAllDoctors();
            return;
        }

        showAllDoctors();
    };

    const renderCell = (doctor: Doctor, date: Date) => {
        const contractInfo = contractInfoByDoctorId[doctor.id] || null;
        const dateStr = format(date, 'yyyy-MM-dd');
        const isContractDisabled = !isDateWithinContract(date, contractInfo?.contractStart ?? undefined, contractInfo?.contractEnd ?? undefined);
        const isContractEnd = Boolean(contractInfo?.contractEnd) && dateStr === contractInfo.contractEnd;
        const absence = getAbsence(doctor, date);
        const hasOtherWish = showOccupiedDates && hasAnyWish(date);

        if (isContractDisabled) {
            const disabledContent = absence
                ? absence.position === 'Urlaub'
                    ? 'U'
                    : absence.position === 'Krank'
                        ? 'K'
                        : absence.position === 'Dienstreise'
                            ? 'DR'
                            : absence.position === 'Nicht verfügbar'
                                ? 'NV'
                                : 'F'
                : null;

            return (
                <TooltipProvider>
                    <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                            <div
                                className="relative flex w-full h-full min-h-[40px] items-center justify-center rounded-sm border border-slate-200 text-[10px] font-bold text-slate-300 cursor-not-allowed"
                                style={{
                                    backgroundColor: '#f8fafc',
                                    backgroundImage: 'repeating-linear-gradient(135deg, rgba(148, 163, 184, 0.22) 0, rgba(148, 163, 184, 0.22) 4px, transparent 4px, transparent 10px)'
                                }}
                            >
                                {disabledContent}
                                {isContractEnd && (
                                    <span className="pointer-events-none absolute inset-y-0 right-0 w-[2px] bg-rose-500" aria-hidden="true" />
                                )}
                            </div>
                        </TooltipTrigger>
                        <TooltipContent>
                            <div className="font-bold">{doctor.name}</div>
                            <div>Außerhalb der Vertragslaufzeit</div>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            );
        }

        if (absence && showAbsences) {
            let bgColor = 'bg-slate-100';
            let textColor = 'text-slate-600';
            const label = absence.position;
            let shortLabel = label.substring(0, 1);
            
            if (absence.position === 'Urlaub') {
                bgColor = 'bg-emerald-100'; textColor = 'text-emerald-800'; shortLabel = 'U';
            } else if (absence.position === 'Krank') {
                bgColor = 'bg-red-100'; textColor = 'text-red-800'; shortLabel = 'K';
            } else if (absence.position === 'Dienstreise') {
                bgColor = 'bg-purple-100'; textColor = 'text-purple-800'; shortLabel = 'DR';
            } else if (absence.position === 'Nicht verfügbar') {
                bgColor = 'bg-gray-200'; textColor = 'text-gray-600'; shortLabel = 'NV';
            } else if (absence.position === 'Frei') {
                bgColor = 'bg-slate-100'; textColor = 'text-slate-400'; shortLabel = 'F';
            }

            return (
                <TooltipProvider>
                    <Tooltip delayDuration={0}>
                        <TooltipTrigger asChild>
                            <div className={`w-full h-full min-h-[40px] flex items-center justify-center border border-transparent rounded-sm ${bgColor} ${textColor} text-[10px] font-bold cursor-not-allowed`}>
                                {shortLabel}
                            </div>
                        </TooltipTrigger>
                        <TooltipContent>
                            <div className="font-bold">{doctor.name}</div>
                            <div>{absence.position}</div>
                        </TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            );
        }

        const wish = getWish(doctor, date);
        
        if (!wish || wish.status === 'rejected') {
            const borderClass = hasOtherWish ? "ring-2 ring-inset ring-emerald-400/60" : "";
            return (
                <div 
                    className={`w-full h-full min-h-[40px] hover:bg-slate-50 cursor-pointer transition-colors ${borderClass}`}
                    onClick={() => onToggle && onToggle(date, doctor.id)}
                ></div>
            );
        }

        let bgColor = 'bg-gray-50';
            let icon: React.ReactNode = null;
        let borderColor = 'border-transparent';
        let textColor = 'text-slate-700';

        if (wish.type === 'service') {
            bgColor = wish.status === 'approved' ? 'bg-green-200' : 'bg-green-100';
            borderColor = wish.status === 'approved' ? 'border-green-600' : 'border-green-400';
            textColor = 'text-green-900';
            icon = <div className="font-bold text-[10px] leading-tight">D</div>;
        } else if (wish.type === 'no_service') {
            bgColor = wish.status === 'approved' ? 'bg-red-200' : 'bg-red-100';
            borderColor = wish.status === 'approved' ? 'border-red-600' : 'border-red-400';
            textColor = 'text-red-900';
            icon = <XCircle className="w-3 h-3 text-red-600 mx-auto" />;
        }

        if (wish.status === 'pending') {
            borderColor = 'border-amber-400 border-dashed border-2';
        }

        const customWindow = wish.type === 'service'
            && !!normalizeTimeValue(wish.requested_time_window_start)
            && !!normalizeTimeValue(wish.requested_time_window_end)
            ? `${normalizeTimeValue(wish.requested_time_window_start)}–${normalizeTimeValue(wish.requested_time_window_end)}`
            : null;

        return (
            <TooltipProvider>
                <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                        <div 
                            className={`relative w-full h-full min-h-[40px] flex items-center justify-center border rounded-sm ${bgColor} ${borderColor} ${textColor} transition-all hover:opacity-80 cursor-pointer p-0.5`}
                            onClick={() => onToggle && onToggle(date, doctor.id)}
                        >
                            {icon}
                            {wish.status === 'pending' && (
                                <div className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                            )}
                            {customWindow && (
                                <div className="absolute bottom-0.5 left-0.5 w-1.5 h-1.5 bg-cyan-500 rounded-full" title={`Abweichendes Zeitfenster: ${customWindow}`} />
                            )}
                        </div>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                        <div className="text-xs">
                            <div className="font-bold">{doctor.name}</div>
                            <div>{format(date, 'dd.MM.yyyy')}</div>
                            <div className="my-1 border-t border-white/20 pt-1">
                                {wish.type === 'service' ? <span className="text-green-300 font-bold">Dienstwunsch: {wish.position || 'Allgemein'}</span> : <span className="text-red-300 font-bold">Kein Dienst</span>}
                            </div>
                            {customWindow && (
                                <div className="text-cyan-300">Zeitfenster: {customWindow}</div>
                            )}
                            <div className="italic opacity-90">Status: {
                                wish.status === 'pending' ? 'Ausstehend' : 
                                wish.status === 'approved' ? 'Genehmigt' : 'Abgelehnt'
                            }</div>
                            {wish.reason && <div className="mt-1 text-slate-300 italic">"{wish.reason}"</div>}
                            {wish.admin_comment && <div className="mt-1 text-amber-300 border-t border-white/10 pt-1">Admin: {wish.admin_comment}</div>}
                        </div>
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
        );
    };

    return (
        <div className="bg-white rounded-lg shadow border border-slate-200 flex flex-col h-[calc(100vh-240px)]">
            <div className="p-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 rounded-t-lg shrink-0">
                <div className="flex items-center gap-2">
                    <h2 className="font-semibold text-base text-slate-800 flex items-center gap-2">
                        Monatsübersicht
                    </h2>
                    <span className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                        {activeTypes && activeTypes.length === 1
                            ? activeTypes[0]
                            : activeTypes && activeTypes.length > 1
                                ? `${activeTypes.length} Dienste`
                                : 'Alle'}
                    </span>
                </div>
                <div className="flex items-center gap-2">
                    <div className="flex items-center gap-2 border-r border-slate-200 pr-3 mr-1">
                        <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
                            <input 
                                type="checkbox" 
                                checked={showAbsences} 
                                onChange={(e) => handleShowAbsencesChange(e.target.checked)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            Abwesenheiten
                        </label>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => { setIsConfigOpen(true); }} className="h-8 gap-2">
                        <Eye className="w-4 h-4" />
                        <span className="hidden sm:inline">Personal</span>
                    </Button>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                variant={hoursSettings.enabled ? 'default' : 'outline'}
                                size="sm"
                                className="h-8 gap-2"
                                data-testid="wishlist-hours-settings-trigger"
                            >
                                <Clock className="w-4 h-4" />
                                <span className="hidden sm:inline">Stunden</span>
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-64 space-y-3">
                            <label className="flex items-center justify-between gap-2 text-sm font-medium cursor-pointer select-none">
                                Stunden anzeigen
                                <input
                                    type="checkbox"
                                    checked={hoursSettings.enabled}
                                    onChange={(e) => { saveHoursSettings({ ...hoursSettings, enabled: e.target.checked }); }}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                    data-testid="wishlist-hours-enabled"
                                />
                            </label>

                            {hoursSettings.enabled && (
                                <>
                                    <div className="space-y-1 border-t border-slate-100 pt-2">
                                        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Zeitraum</div>
                                        {(['week', 'month', 'both'] as const).map((period) => (
                                            <label key={period} className="flex items-center gap-2 text-sm cursor-pointer select-none">
                                                <input
                                                    type="radio"
                                                    name="wishlist-hours-period"
                                                    checked={hoursSettings.period === period}
                                                    onChange={() => { saveHoursSettings({ ...hoursSettings, period }); }}
                                                    className="border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                    data-testid={`wishlist-hours-period-${period}`}
                                                />
                                                {PERIOD_LABELS[period]}
                                            </label>
                                        ))}
                                    </div>

                                    <div className="space-y-1 border-t border-slate-100 pt-2">
                                        <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Kennzahlen</div>
                                        {(Object.keys(METRIC_LABELS) as HoursMetric[]).map((metric) => (
                                            <label key={metric} className="flex items-center gap-2 text-sm cursor-pointer select-none">
                                                <input
                                                    type="checkbox"
                                                    checked={hoursSettings.metrics[metric]}
                                                    onChange={(e) => { saveHoursSettings({
                                                        ...hoursSettings,
                                                        metrics: { ...hoursSettings.metrics, [metric]: e.target.checked },
                                                    }); }}
                                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                    data-testid={`wishlist-hours-metric-${metric}`}
                                                />
                                                {METRIC_LABELS[metric]}
                                            </label>
                                        ))}
                                    </div>
                                </>
                            )}
                        </PopoverContent>
                    </Popover>
                    <div className="w-px h-6 bg-slate-200 mx-1" />
                    <div className="flex items-center bg-white rounded-md border border-slate-200 shadow-sm p-0.5">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={handlePrevMonth}>
                            <ChevronLeft className="w-4 h-4" />
                        </Button>
                        <span className="w-36 text-center font-medium text-sm">
                            {format(currentMonth, 'MMMM yyyy', { locale: de })}
                        </span>
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={handleNextMonth}>
                            <ChevronRight className="w-4 h-4" />
                        </Button>
                    </div>
                </div>
            </div>

            <StickyHorizontalScrollbar className="flex-1 w-full">
                <div className="min-w-fit">
                    <div className="flex border-b border-slate-200 sticky top-0 z-20 bg-white shadow-sm">
                        <div className="w-[80px] flex-shrink-0 p-2 font-bold text-slate-500 text-xs border-r border-slate-200 bg-slate-50 flex items-center justify-center sticky left-0 z-30 shadow-[1px_0_3px_-1px_rgba(0,0,0,0.1)]">
                            Datum
                        </div>
                        {visibleDoctors.map((doc: Doctor) => (
                            <TooltipProvider key={doc.id}>
                                <Tooltip delayDuration={0}>
                                    <TooltipTrigger asChild>
                                        <div className="w-[45px] flex-shrink-0 p-2 text-center border-r border-slate-100 last:border-r-0 bg-slate-50 cursor-help hover:bg-slate-100 transition-colors">
                                            <div className="font-bold text-sm text-slate-800">{doc.initials}</div>
                                        </div>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        <div>
                                            <p>{doc.name} ({doc.role})</p>
                                            {contractInfoByDoctorId[doc.id] && (
                                                <>
                                                    <p>Vertrag: {contractInfoByDoctorId[doc.id].contractRangeLabel}</p>
                                                    <p>{contractInfoByDoctorId[doc.id].remainingLabel}</p>
                                                </>
                                            )}
                                        </div>
                                    </TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        ))}
                    </div>

                    <div className="flex flex-col">
                        {days.map(day => {
                            const isToday = isSameDay(day, new Date());
                            const isWknd = isWeekend(day);
                            
                            const isHol = isPublicHoliday ? isPublicHoliday(day) : false;
                            const isSchoolHol = isSchoolHoliday ? isSchoolHoliday(day) : false;
                            
                            let bgClass = 'bg-white';
                            let hatchStyle: React.CSSProperties = {};

                            if (isToday) {
                                bgClass = 'bg-blue-50/50';
                            } else if (isHol) {
                                bgClass = 'bg-blue-50';
                                hatchStyle = { 
                                    backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(59, 130, 246, 0.1) 5px, rgba(59, 130, 246, 0.1) 10px)' 
                                };
                            } else if (isSchoolHol) {
                                bgClass = 'bg-green-50';
                                hatchStyle = { 
                                    backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(34, 197, 94, 0.1) 5px, rgba(34, 197, 94, 0.1) 10px)' 
                                };
                            } else if (isWknd) {
                                bgClass = 'bg-slate-50/50';
                            }

                            return (
                                <div 
                                    key={day.toISOString()} 
                                    className={`flex border-b border-slate-100 last:border-b-0 hover:bg-slate-50 transition-colors ${bgClass}`}
                                    style={hatchStyle}
                                >
                                    <div 
                                        className={`w-[80px] flex-shrink-0 p-1 border-r border-slate-200 flex flex-col items-center justify-center text-xs sticky left-0 z-10 bg-opacity-95 backdrop-blur-sm shadow-[1px_0_3px_-1px_rgba(0,0,0,0.1)] ${bgClass}`}
                                        style={hatchStyle}
                                    >
                                        <span className={`font-bold ${isWknd || isHol ? 'text-red-500' : (isSchoolHol ? 'text-green-700' : 'text-slate-700')} ${isToday ? 'text-blue-600' : ''}`}>
                                            {format(day, 'dd.MM.')}
                                        </span>
                                        <span className="text-[10px] text-slate-500 uppercase tracking-wider">
                                            {format(day, 'EE', { locale: de })}
                                        </span>
                                    </div>
                                    
                                    {visibleDoctors.map((doc: Doctor) => (
                                        <div key={`${day.toISOString()}-${doc.id}`} className="w-[45px] flex-shrink-0 p-0.5 border-r border-slate-100 last:border-r-0 relative group">
                                            {renderCell(doc, day)}
                                        </div>
                                    ))}
                                </div>
                            );
                        })}
                    </div>

                    {hoursSettings.enabled && enabledMetrics.length > 0 && hoursByRange.length > 0 && (
                        <div className="border-t-2 border-slate-300 bg-slate-50/80" data-testid="wishlist-hours-summary">
                            {hoursByRange.map(({ range, byDoctorId }) => (
                                <div key={range.key}>
                                    <div className="flex bg-slate-100/80">
                                        <div className="w-[80px] flex-shrink-0 p-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 border-r border-slate-200 sticky left-0 z-10 bg-slate-100/80 flex items-center">
                                            {range.label}
                                        </div>
                                        {visibleDoctors.map((doc: Doctor) => (
                                            <div key={`${range.key}-${doc.id}-hdr`} className="w-[45px] flex-shrink-0 border-r border-slate-100 last:border-r-0" />
                                        ))}
                                    </div>
                                    {enabledMetrics.map((metric) => (
                                        <div key={`${range.key}-${metric}`} className="flex border-t border-slate-100">
                                            <div
                                                className="w-[80px] flex-shrink-0 p-1 text-[10px] text-slate-500 border-r border-slate-200 sticky left-0 z-10 bg-slate-50/95 flex items-center"
                                                title={metricTooltip(metric)}
                                            >
                                                {METRIC_LABELS[metric]}
                                            </div>
                                            {visibleDoctors.map((doc: Doctor) => {
                                                const summary = byDoctorId.get(String(doc.id));
                                                const value = summary ? formatMetricValue(summary, metric) : '–';
                                                return (
                                                    <TooltipProvider key={`${range.key}-${metric}-${doc.id}`}>
                                                        <Tooltip delayDuration={0}>
                                                            <TooltipTrigger asChild>
                                                                <div
                                                                    className="w-[45px] flex-shrink-0 p-1 text-center text-[10px] font-medium tabular-nums text-slate-700 border-r border-slate-100 last:border-r-0 cursor-help"
                                                                    data-testid={`wishlist-hours-${range.key}-${metric}-${doc.id}`}
                                                                >
                                                                    {value}{metric === 'weekends' ? '' : ' h'}
                                                                </div>
                                                            </TooltipTrigger>
                                                            <TooltipContent>
                                                                <div className="font-bold">{doc.name}</div>
                                                                <div>{METRIC_LABELS[metric]} · {range.label}</div>
                                                                <div className="text-xs opacity-80">{metricTooltip(metric)}</div>
                                                            </TooltipContent>
                                                        </Tooltip>
                                                    </TooltipProvider>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </StickyHorizontalScrollbar>

            <Dialog open={isConfigOpen} onOpenChange={setIsConfigOpen}>
                <DialogContent className="max-w-md max-h-[80vh] flex flex-col">
                    <DialogHeader>
                        <DialogTitle>Sichtbares Personal</DialogTitle>
                    </DialogHeader>
                    <div className="flex-1 overflow-y-auto pr-2">
                        <div className="grid gap-2">
                            <div 
                                className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200"
                                onClick={toggleAllDoctorsVisibility}
                            >
                                {areAllDoctorsVisible ? (
                                    <CheckSquare className="w-4 h-4 text-indigo-600" />
                                ) : (
                                    <Square className="w-4 h-4 text-slate-300" />
                                )}
                                <span className="font-medium">{areAllDoctorsVisible ? 'Keinen ansehen' : 'Alle ansehen'}</span>
                            </div>
                            {doctors.map((doc: Doctor) => {
                                const isHidden = hiddenDoctorIds.includes(doc.id);
                                return (
                                    <div 
                                        key={doc.id} 
                                        className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200"
                                        onClick={() => { toggleDoctorVisibility(doc.id); }}
                                    >
                                        {isHidden ? (
                                            <Square className="w-4 h-4 text-slate-300" />
                                        ) : (
                                            <CheckSquare className="w-4 h-4 text-indigo-600" />
                                        )}
                                        <div className="flex flex-col">
                                            <span className={`font-medium ${isHidden ? 'text-slate-400' : 'text-slate-900'}`}>{doc.name}</span>
                                            <span className="text-xs text-slate-400">{doc.role}</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    <DialogFooter>
                        <Button onClick={() => { setIsConfigOpen(false); }}>Fertig</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
