import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { db } from "@/api/client";
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfYear, endOfYear, parseISO, isWithinInterval } from 'date-fns';
import { de } from 'date-fns/locale';
import { effectiveWorkTimeFactor } from '@/utils/workTimeBilling';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Clock, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { timeToMinutes } from '@/utils/timeslotUtils';
import { isNonWorkingShiftPosition } from '@/utils/shiftPositionUtils';
import { useTeamRoles } from '@/components/settings/TeamRoleSettings';
import type { Doctor, ShiftEntry, Workplace, WorkplaceTimeslot } from '@/types';

interface DoctorWorkStats {
    doctor: Doctor;
    totalMinutes: number;
    totalHours: string;
    totalDays: number;
    avgHoursPerDay: string;
    dailyDetails: Record<string, { minutes: number; hours: string; shifts: number }>;
}

/**
 * Berechnet die effektive Arbeitszeit unter Berücksichtigung von Überlappungen
 * @param {Array} intervals - Array von { start: minutes, end: minutes }
 * @returns {number} Gesamtminuten ohne Überlappung
 */
function mergeTimeIntervals(intervals: { start: number; end: number }[]): number {
    if (!intervals || intervals.length === 0) return 0;
    
    // Sortiere nach Startzeit
    const sorted = [...intervals].sort((a, b) => a.start - b.start);
    
    const merged = [sorted[0]];
    
    for (let i = 1; i < sorted.length; i++) {
        const current = sorted[i];
        const last = merged[merged.length - 1];
        
        if (current.start <= last.end) {
            // Überlappung: Erweitere das letzte Intervall
            last.end = Math.max(last.end, current.end);
        } else {
            // Keine Überlappung: Neues Intervall
            merged.push(current);
        }
    }
    
    // Summiere alle Intervalle
    return merged.reduce((sum, interval) => sum + (interval.end - interval.start), 0);
}

/**
 * Konvertiert eine Schicht in Zeitintervalle (in Minuten seit Mitternacht).
 *
 * Reihenfolge wie im Wochenplan: eigene Zeiten am Eintrag → Zeitfenster →
 * Standardtag. Der Arbeitszeit-Anteil des Arbeitsplatzes wird in allen Fällen
 * angewendet; vorher wurden eigene Zeiten ignoriert und nur Zeitfenster
 * gewichtet, sodass der Prozentsatz bei Diensten ohne Zeitfenster wirkungslos
 * war.
 */
function shiftToInterval(shift: ShiftEntry, timeslot: WorkplaceTimeslot | null, workplace: Workplace | null): { start: number; end: number; rawDuration: number; adjustedDuration: number } {
    const workTimePercentage = effectiveWorkTimeFactor(workplace);

    const ownStart = shift.start_time ? timeToMinutes(shift.start_time) : null;
    const ownEnd = shift.end_time ? timeToMinutes(shift.end_time) : null;
    if (ownStart !== null && ownEnd !== null) {
        let end = ownEnd;
        if (end < ownStart) end += 24 * 60;
        const breakMinutes = Number(shift.break_minutes) || 0;
        const rawDuration = Math.max(ownStart, end - breakMinutes) - ownStart;
        const duration = rawDuration * workTimePercentage;
        return {
            start: ownStart,
            end: ownStart + duration,
            rawDuration,
            adjustedDuration: duration,
        };
    }

    if (timeslot) {
        // Timeslot-basierte Arbeitszeit
        const start = timeToMinutes(timeslot.start_time);
        let end = timeToMinutes(timeslot.end_time);
        
        // Über Mitternacht
        if (end <= start) {
            end += 24 * 60;
        }
        
        const duration = (end - start) * workTimePercentage;
        
        return {
            start,
            end: start + duration,
            rawDuration: end - start,
            adjustedDuration: duration
        };
    }
    
    // Ohne Timeslot: Standard 8h Arbeitstag (08:00 - 16:00)
    const defaultStart = 8 * 60; // 08:00
    const defaultEnd = 16 * 60;  // 16:00
    const duration = (defaultEnd - defaultStart) * workTimePercentage;
    
    return {
        start: defaultStart,
        end: defaultStart + duration,
        rawDuration: defaultEnd - defaultStart,
        adjustedDuration: duration
    };
}

export default function WorkingTimeReport() {
    const [year, setYear] = useState(new Date().getFullYear().toString());
    const [viewMode, setViewMode] = useState<"day" | "week" | "month" | "year">("month"); // day, week, month, year
    const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
    const [selectedMonth, setSelectedMonth] = useState(format(new Date(), 'yyyy-MM'));

    // Dynamische Statistikausschluss-Rollen
    const { statisticsExcludedRoles } = useTeamRoles();

    // Fetch all required data
    const { data: doctors = [], isLoading: isLoadingDocs } = useQuery({
        queryKey: ['doctors', statisticsExcludedRoles],
        queryFn: () => db.Doctor.list(),
        select: (data: Doctor[]) => data.filter((d: Doctor) => !(statisticsExcludedRoles).includes(d.role || '')).sort((a: Doctor, b: Doctor) => (a.order || 0) - (b.order || 0)),
    });

    const { data: workplaces = [], isLoading: isLoadingWorkplaces } = useQuery({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list(),
    });

    const { data: timeslots = [], isLoading: isLoadingTimeslots } = useQuery({
        queryKey: ['workplaceTimeslots'],
        queryFn: () => db.WorkplaceTimeslot.list(),
    });

    const { data: shifts = [], isLoading: isLoadingShifts } = useQuery({
        queryKey: ['shifts', year],
        queryFn: async () => {
            try {
                return await db.ShiftEntry.filter({
                    date: { "$gte": `${year}-01-01`, "$lte": `${year}-12-31` }
                }) || [];
            } catch {
                const all = await db.ShiftEntry.list();
                return all.filter((s: ShiftEntry) => s.date.startsWith(year));
            }
        },
    });

    const isLoading = isLoadingDocs || isLoadingWorkplaces || isLoadingTimeslots || isLoadingShifts;

    // Check if any workplace has timeslots enabled
    const hasTimeslotsEnabled = useMemo(() => {
        return workplaces.some((w: Workplace) => w.timeslots_enabled) && timeslots.length > 0;
    }, [workplaces, timeslots]);

    // Calculate date range based on view mode
    const dateRange = useMemo(() => {
        if (viewMode === 'day') {
            const date = parseISO(selectedDate);
            return { start: date, end: date };
        } else if (viewMode === 'week') {
            const date = parseISO(selectedDate);
            return { 
                start: startOfWeek(date, { weekStartsOn: 1 }), 
                end: endOfWeek(date, { weekStartsOn: 1 }) 
            };
        } else if (viewMode === 'month') {
            const [y, m] = selectedMonth.split('-');
            const date = new Date(parseInt(y), parseInt(m) - 1, 1);
            return { start: startOfMonth(date), end: endOfMonth(date) };
        } else {
            return { start: startOfYear(new Date(parseInt(year), 0, 1)), end: endOfYear(new Date(parseInt(year), 0, 1)) };
        }
    }, [viewMode, selectedDate, selectedMonth, year]);

    // Calculate working time per doctor
    const workingTimeStats: DoctorWorkStats[] = useMemo(() => {
        if (isLoading || !doctors.length) return [];

        const stats = (doctors).map((doctor: Doctor) => {
            // Filter shifts for this doctor in date range
            const doctorShifts = (shifts).filter((s: ShiftEntry) => {
                if (s.doctor_id !== doctor.id) return false;
                const shiftDate = parseISO(s.date);
                return isWithinInterval(shiftDate, { start: dateRange.start, end: dateRange.end });
            });

            // Group shifts by date
            const shiftsByDate: Record<string, ShiftEntry[]> = {};
            (doctorShifts).forEach((shift: ShiftEntry) => {
                if (!shiftsByDate[shift.date]) {
                    shiftsByDate[shift.date] = [];
                }
                shiftsByDate[shift.date].push(shift);
            });

            let totalMinutes = 0;
            let totalDays = 0;
            const dailyDetails: Record<string, { minutes: number; hours: string; shifts: number }> = {};

            // Process each day
            Object.entries(shiftsByDate).forEach(([date, dayShifts]) => {
                const intervals: { start: number; end: number; rawDuration: number; adjustedDuration: number }[] = [];

                (dayShifts).forEach((shift: ShiftEntry) => {
                    const workplace = (workplaces).find((w: Workplace) => w.name === shift.position);
                    
                    if (isNonWorkingShiftPosition(shift.position)) {
                        return;
                    }

                    const timeslot = shift.timeslot_id 
                        ? (timeslots).find((t: WorkplaceTimeslot) => t.id === shift.timeslot_id)
                        : null;

                    const interval = shiftToInterval(shift, timeslot ?? null, workplace ?? null);
                    intervals.push(interval);
                });

                if (intervals.length > 0) {
                    // Merge overlapping intervals
                    const dayMinutes = mergeTimeIntervals(intervals.map(i => ({
                        start: i.start,
                        end: i.end
                    })));

                    totalMinutes += dayMinutes;
                    totalDays++;
                    dailyDetails[date] = {
                        minutes: dayMinutes,
                        hours: (dayMinutes / 60).toFixed(1),
                        shifts: dayShifts.length
                    };
                }
            });

            return {
                doctor,
                totalMinutes,
                totalHours: (totalMinutes / 60).toFixed(1),
                totalDays,
                avgHoursPerDay: totalDays > 0 ? (totalMinutes / 60 / totalDays).toFixed(1) : '0.0',
                dailyDetails
            };
        });

        return stats.sort((a: DoctorWorkStats, b: DoctorWorkStats) => b.totalMinutes - a.totalMinutes);
    }, [doctors, shifts, workplaces, timeslots, dateRange, isLoading]);

    // Summary statistics
    const summary = useMemo(() => {
        if (workingTimeStats.length === 0) return null;

        const totalHours = workingTimeStats.reduce((sum, s) => sum + parseFloat(s.totalHours), 0);
        const avgHours = totalHours / workingTimeStats.length;
        const maxHours = Math.max(...workingTimeStats.map(s => parseFloat(s.totalHours)));
        const minHours = Math.min(...workingTimeStats.filter(s => parseFloat(s.totalHours) > 0).map(s => parseFloat(s.totalHours)));

        return {
            totalHours: totalHours.toFixed(1),
            avgHours: avgHours.toFixed(1),
            maxHours: maxHours.toFixed(1),
            minHours: minHours > 0 ? minHours.toFixed(1) : '0.0'
        };
    }, [workingTimeStats]);

    const MONTHS = [
        "Januar", "Februar", "März", "April", "Mai", "Juni",
        "Juli", "August", "September", "Oktober", "November", "Dezember"
    ];

    // Ohne Zeitfenster ist die Auswertung nicht unmöglich: Einträge mit eigenen
    // Zeiten werden direkt gerechnet, alle anderen über den Standardtag.
    // Der Hinweis bleibt als Erklärung stehen, blockiert aber nichts mehr.
    const timeslotHint = !hasTimeslotsEnabled;

    return (
        <Card>
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2">
                            <Clock className="w-5 h-5" />
                            Arbeitszeitauswertung
                        </CardTitle>
                        <CardDescription className="flex items-center gap-1 mt-1">
                            Kumulierte Anwesenheitszeit pro Mitarbeiter
                            <TooltipProvider>
                                <Tooltip>
                                    <TooltipTrigger>
                                        <Info className="w-3 h-3 text-slate-400" />
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-xs">
                                        <p>Überlappende Arbeitsplätze werden nur einmal gezählt. 
                                        Dienste können mit einem Arbeitszeitprozentsatz gewichtet werden (z.B. Rufbereitschaft = 70%).</p>
                                        {timeslotHint && (
                                            <p className="mt-1">Ohne Zeitfenster zählen eigene Zeiten am Eintrag, sonst ein Standardtag von 8 Stunden.</p>
                                        )}
                                    </TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        </CardDescription>
                    </div>
                    <div className="flex items-center gap-2">
                        <Tabs value={viewMode} onValueChange={(v: string) => { setViewMode(v as "day" | "week" | "month" | "year"); }}>
                            <TabsList className="h-8">
                                <TabsTrigger value="day" className="text-xs px-2">Tag</TabsTrigger>
                                <TabsTrigger value="week" className="text-xs px-2">Woche</TabsTrigger>
                                <TabsTrigger value="month" className="text-xs px-2">Monat</TabsTrigger>
                                <TabsTrigger value="year" className="text-xs px-2">Jahr</TabsTrigger>
                            </TabsList>
                        </Tabs>
                    </div>
                </div>

                {/* Date/Period Selection */}
                <div className="flex items-center gap-2 mt-4">
                    {(viewMode === 'day' || viewMode === 'week') && (
                        <input
                            type="date"
                            value={selectedDate}
                            onChange={(e) => { setSelectedDate(e.target.value); }}
                            className="border rounded px-2 py-1 text-sm"
                        />
                    )}
                    {viewMode === 'month' && (
                        <div className="flex gap-2">
                            <Select value={selectedMonth.split('-')[0]} onValueChange={(y) => { setSelectedMonth(`${y}-${selectedMonth.split('-')[1]}`); }}>
                                <SelectTrigger className="w-24">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {[2024, 2025, 2026, 2027].map(y => (
                                        <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Select value={selectedMonth.split('-')[1]} onValueChange={(m) => { setSelectedMonth(`${selectedMonth.split('-')[0]}-${m}`); }}>
                                <SelectTrigger className="w-32">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {MONTHS.map((name, i) => (
                                        <SelectItem key={i} value={(i + 1).toString().padStart(2, '0')}>{name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    )}
                    {viewMode === 'year' && (
                        <Select value={year} onValueChange={setYear}>
                            <SelectTrigger className="w-24">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {[2024, 2025, 2026, 2027].map(y => (
                                    <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                    <Badge variant="outline" className="ml-2">
                        {format(dateRange.start, 'dd.MM.yyyy', { locale: de })} - {format(dateRange.end, 'dd.MM.yyyy', { locale: de })}
                    </Badge>
                </div>
            </CardHeader>

            <CardContent>
                {/* Summary Cards */}
                {summary && (
                    <div className="grid grid-cols-4 gap-4 mb-6">
                        <div className="p-4 bg-slate-50 rounded-lg">
                            <div className="text-sm text-slate-500">Gesamt</div>
                            <div className="text-2xl font-bold text-slate-900">{summary.totalHours}h</div>
                        </div>
                        <div className="p-4 bg-blue-50 rounded-lg">
                            <div className="text-sm text-blue-600">Durchschnitt</div>
                            <div className="text-2xl font-bold text-blue-900">{summary.avgHours}h</div>
                        </div>
                        <div className="p-4 bg-green-50 rounded-lg">
                            <div className="text-sm text-green-600">Maximum</div>
                            <div className="text-2xl font-bold text-green-900">{summary.maxHours}h</div>
                        </div>
                        <div className="p-4 bg-amber-50 rounded-lg">
                            <div className="text-sm text-amber-600">Minimum</div>
                            <div className="text-2xl font-bold text-amber-900">{summary.minHours}h</div>
                        </div>
                    </div>
                )}

                {/* Detail Table */}
                <ScrollArea className="h-[400px]">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Mitarbeiter</TableHead>
                                <TableHead>Rolle</TableHead>
                                <TableHead className="text-right">Arbeitstage</TableHead>
                                <TableHead className="text-right">Stunden gesamt</TableHead>
                                <TableHead className="text-right">Ø Stunden/Tag</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="text-center py-8 text-slate-500">
                                        Daten werden geladen...
                                    </TableCell>
                                </TableRow>
                            ) : workingTimeStats.length === 0 ? (
                                <TableRow>
                                    <TableCell colSpan={5} className="text-center py-8 text-slate-500">
                                        Keine Daten für den ausgewählten Zeitraum.
                                    </TableCell>
                                </TableRow>
                            ) : (
                                workingTimeStats.map(stat => (
                                    <TableRow key={stat.doctor.id}>
                                        <TableCell className="font-medium">{stat.doctor.name}</TableCell>
                                        <TableCell>
                                            <Badge variant="outline" className="text-xs">
                                                {stat.doctor.role}
                                            </Badge>
                                        </TableCell>
                                        <TableCell className="text-right">{stat.totalDays}</TableCell>
                                        <TableCell className="text-right font-semibold">{stat.totalHours}h</TableCell>
                                        <TableCell className="text-right text-slate-500">{stat.avgHoursPerDay}h</TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </ScrollArea>
            </CardContent>
        </Card>
    );
}
