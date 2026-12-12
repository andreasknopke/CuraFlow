// @ts-nocheck — deferred typing; depends on unconverted components and TanStack Query v5 migration
import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, db } from "@/api/client";
import { useAuth } from '@/components/AuthProvider';
import { format, isAfter, parseISO, startOfDay, addMonths, isSameDay, isValid, addDays } from 'date-fns';
import { de } from 'date-fns/locale';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import EmployeeSelect from '@/components/staff/EmployeeSelect';
import { LayoutDashboard, CalendarDays, User, Clock, AlertCircle, CheckCircle2, XCircle, Loader2, Check, X, ClipboardList, Mail, Trash2, ChevronDown, BookmarkPlus } from "lucide-react";
import CertificateExpiryWidget from '@/components/dashboard/CertificateExpiryWidget';
import NewsFeed from '@/components/news/NewsFeed';
import { useNewsFeed } from '@/hooks/useNewsFeed';
import { Switch } from "@/components/ui/switch";
import PushNotificationToggle from "@/components/push/PushNotificationToggle";
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from "@/components/ui/use-toast";
import { getWishStartDate, getWishEndDate, hasWishRange } from '@/utils/wishRange';
import { describeRequestedWindow, normalizeTimeValue } from '@/components/wishlist/wishSubmission';
import { readDoctorSortMode, sortDoctorsForDisplay } from '@/utils/doctorSorting';
import { groupWishesByDoctor } from '@/utils/wishGrouping';
import { buildDashboardServiceRows } from '@/utils/dashboardServiceRows';
import { DashboardServiceTable } from '@/components/dashboard/DashboardServiceTable';
import { HolidayCalculator } from '@/components/schedule/holidayUtils';
import { getAutoFreiDate } from '@/utils/autoFrei';
import { resolveTimeslotDays } from '@/utils/timeslotDays';

// Safe parseISO that handles undefined/null
const safeParseISO = (dateStr) => {
    if (!dateStr) return null;
    try {
        const d = parseISO(dateStr);
        return isValid(d) ? d : null;
    } catch (e) {
        return null;
    }
};

// Safe date formatting
const safeFormatDate = (dateStr, formatStr, options = {}) => {
    const d = safeParseISO(dateStr);
    if (!d) return '-';
    try {
        return format(d, formatStr, options);
    } catch (e) {
        return '-';
    }
};

/**
 * A negative wish can only be noted or rejected: approving it would not put
 * anything into the plan, so "eintragen" has no meaning.
 */
const isNegativeWish = (wish) => wish?.type === 'avoid_service' || wish?.type === 'no_service';

const getWishDateRange = (wish) => {
    const start = getWishStartDate(wish) || wish?.date;
    const end = getWishEndDate(wish) || wish?.date;
    return { start, end };
};

const expandWishDates = (wish) => {
    const { start, end } = getWishDateRange(wish);
    if (!start || !end) return [];

    let cursor = safeParseISO(start);
    const endDate = safeParseISO(end);
    if (!cursor || !endDate) return [];

    const dates = [];
    while (!isAfter(cursor, endDate)) {
        dates.push(format(cursor, 'yyyy-MM-dd'));
        cursor = addDays(cursor, 1);
    }
    return dates;
};

// Admin Tasks Component with "show more" functionality
export function AdminTasksSection({ allPendingWishes, isLoadingPending, doctors, handleQuickDecision, handleBulkDecision, silentDeleteWishMutation, isUpdating, standardWindowByPosition }) {
    const [showAll, setShowAll] = useState(false);
    const MAX_VISIBLE = 6;
    const MAX_WISHES_VISIBLE = 3;
    // Aufklapp-Zustand pro Mitarbeiter-Gruppe (Schlüssel: doctor_id).
    const [expandedGroups, setExpandedGroups] = useState({});
    const toggleGroupExpand = (key) => {
        setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
    };
    
    // Nur Wünsche ab heute und Zukunft anzeigen
    const futureWishes = React.useMemo(() => {
        const todayStart = startOfDay(new Date());
        return allPendingWishes.filter(w => {
            const endDate = getWishEndDate(w) || w.date;
            if (!endDate) return false;
            const d = safeParseISO(endDate);
            return d && d.getTime() >= todayStart.getTime();
        });
    }, [allPendingWishes]);

    // Eine Karte pro Mitarbeiter statt einer Karte pro Wunsch: Wünsche nach
    // Arzt gruppieren (sortiert nach Name, "Unbekannte Person" zuletzt).
    const wishGroups = React.useMemo(
        () => groupWishesByDoctor(futureWishes, doctors),
        [futureWishes, doctors],
    );

    const visibleGroups = showAll ? wishGroups : wishGroups.slice(0, MAX_VISIBLE);
    const hasMore = wishGroups.length > MAX_VISIBLE;

    // Gruppen-Aktion: alle entscheidbaren Wünsche (ohne Storno-Anfragen) mit
    // demselben Status versehen. Storno-Anfragen behalten ihre eigenen Buttons.
    // "Eintragen" gilt nur für positive Wünsche — ein Vermeidungswunsch kann
    // nichts in den Plan schreiben.
    const handleGroupDecision = (group, action) => {
        const decidableWishes = group.wishes.filter(w => w.status !== 'cancellation_requested');
        const targets = action === 'approved'
            ? decidableWishes.filter(w => !isNegativeWish(w))
            : decidableWishes;
        if (targets.length === 0) return;
        handleBulkDecision(targets, action);
    };

    return (
        <Card className="border-indigo-100 dark:border-indigo-400/20 shadow-md">
            <CardHeader className="pb-3 bg-indigo-50/50 dark:bg-indigo-400/10 rounded-t-lg">
                <CardTitle className="flex items-center gap-2 text-indigo-900 dark:text-indigo-100">
                    <ClipboardList className="w-5 h-5 text-indigo-600" />
                    Meine Aufgaben
                    {futureWishes.length > 0 && (
                        <Badge variant="secondary" className="ml-2 bg-indigo-100 text-indigo-700">
                            {futureWishes.length}
                        </Badge>
                    )}
                </CardTitle>
                <CardDescription>Offene Entscheidungen und Genehmigungen</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
                {isLoadingPending ? (
                    <div className="flex justify-center p-4"><Loader2 className="animate-spin text-indigo-400" /></div>
                ) : futureWishes.length === 0 ? (
                    <div className="flex items-center justify-center p-8 text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                        <CheckCircle2 className="w-5 h-5 mr-2 text-green-500" />
                        Alles erledigt! Keine offenen Aufgaben.
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
                            {visibleGroups.map(group => {
                                const groupHasDecidable = group.wishes.some(w => w.status !== 'cancellation_requested');
                                const groupHasEnterable = group.wishes.some(w => w.status !== 'cancellation_requested' && !isNegativeWish(w));
                                const doctorKey = group.doctor?.id || 'unknown';
                                const isGroupExpanded = !!expandedGroups[doctorKey];
                                // Viele Wünsche eines Mitarbeiters kürzen: nur die
                                // ersten drei anzeigen, Rest über den Toggle aufklappbar.
                                const visibleWishes = isGroupExpanded ? group.wishes : group.wishes.slice(0, MAX_WISHES_VISIBLE);
                                const hasMoreWishes = group.wishes.length > MAX_WISHES_VISIBLE;

                                // Wünsche am selben Tag in einen farbigen Sub-Container
                                // gruppieren: Der Planer erkennt sofort, dass ein
                                // Mitarbeiter an einem Tag für mehrere Dienste zur
                                // Verfügung steht (und ggf. einen Dienst zuordnen muss).
                                const dateGroups = [];
                                for (const wish of visibleWishes) {
                                    const key = wish.date || getWishStartDate(wish) || '';
                                    let group = dateGroups.find(g => g.key === key);
                                    if (!group) {
                                        group = { key, wishes: [] };
                                        dateGroups.push(group);
                                    }
                                    group.wishes.push(wish);
                                }
                                return (
                                    <div key={group.doctor?.id || 'unbekannt'} data-testid={`admin-task-group-${group.doctor?.id || 'unknown'}`} className="bg-surface border border-slate-200 rounded-lg p-3 shadow-sm hover:shadow-md transition-shadow grid grid-cols-[minmax(0,1fr)_auto] items-start self-start min-w-0">
                                        {/* Name immer in eigener Zeile über den Gruppen-
                                            Buttons: bei breiten Buttons (drei Aktionen)
                                            würde die Auto-Spalte den Namen sonst
                                            verdrängen oder abschneiden. */}
                                        <div className="col-span-2 flex items-center gap-2 min-w-0 pb-2 pr-2">
                                            <span className="font-semibold text-slate-800 break-words">
                                                {group.doctor?.name || 'Unbekannte Person'}
                                            </span>
                                            <Badge variant="secondary" className="bg-indigo-100 text-indigo-700 shrink-0">
                                                {group.wishes.length}
                                            </Badge>
                                        </div>
                                        {groupHasDecidable && (
                                            <div className="col-span-2 flex flex-wrap justify-end gap-1.5 pb-2">
                                                {groupHasEnterable && (
                                                    <Button 
                                                        size="sm" 
                                                        className="bg-green-600 hover:bg-green-700 text-white h-7 text-xs px-2"
                                                        onClick={() => handleGroupDecision(group, 'approved')}
                                                        disabled={isUpdating}
                                                        title="Alle positiven Wünsche eintragen"
                                                        data-testid={`admin-task-group-approve-${group.doctor?.id || 'unknown'}`}
                                                    >
                                                        <Check className="w-3 h-3 mr-0.5" /> Alle eintragen
                                                    </Button>
                                                )}
                                                {/* Vormerken gilt auch für negative Wünsche:
                                                    daraus wird kein Dienst, sie bleiben nur
                                                    sichtbar. Deshalb ohne die "eintragbar"-
                                                    Einschränkung des grünen Buttons. */}
                                                <Button 
                                                    size="sm" 
                                                    variant="outline"
                                                    className="h-7 text-xs px-2 border-amber-300 text-amber-700 hover:bg-amber-50"
                                                    onClick={() => handleGroupDecision(group, 'noted')}
                                                    disabled={isUpdating}
                                                    title="Alle offenen Wünsche für die Planung vormerken"
                                                    data-testid={`admin-task-group-noted-${group.doctor?.id || 'unknown'}`}
                                                >
                                                    <BookmarkPlus className="w-3 h-3 mr-0.5" /> Alle merken
                                                </Button>
                                                <Button 
                                                    size="sm" 
                                                    variant="destructive" 
                                                    className="h-7 text-xs px-2"
                                                    onClick={() => handleGroupDecision(group, 'rejected')}
                                                    disabled={isUpdating}
                                                    title="Alle ablehnen"
                                                    data-testid={`admin-task-group-reject-${group.doctor?.id || 'unknown'}`}
                                                >
                                                    <X className="w-3 h-3 mr-0.5" /> Alle ablehnen
                                                </Button>
                                            </div>
                                        )}

                                        {dateGroups.map(dateGroup => (
                                            <React.Fragment key={dateGroup.key}>
                                                <div data-testid={`admin-task-datebox-${dateGroup.key}`} className="col-span-2 min-w-0 rounded-md border border-indigo-100 bg-indigo-50/50 dark:border-indigo-400/20 dark:bg-indigo-400/10 p-2">
                                                    <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-200 mb-1.5">
                                                        {safeFormatDate(dateGroup.key, 'EEEE, dd.MM.yyyy', { locale: de })}
                                                    </div>
                                                    {/* Flex statt Grid: bei drei Aktionen (eintragen /
                                                        merken / ablehnen) passt die Button-Gruppe sonst
                                                        nicht mehr neben den Text und läuft aus der Karte. */}
                                                    <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                                                        {dateGroup.wishes.map(wish => (
                                                            <React.Fragment key={wish.id}>
                                                                <div data-testid={`admin-task-row-${wish.id}`} className="min-w-0 flex-1 basis-[10rem] py-1.5 flex flex-col gap-1.5">
                                                                    {wish.status === 'cancellation_requested' && (
                                                                        <div className="bg-red-50 border border-red-100 text-red-700 dark:bg-red-400/10 dark:border-red-400/20 dark:text-red-200 text-xs p-1.5 rounded font-medium">
                                                                            ⚠️ Möchte stornieren
                                                                        </div>
                                                                    )}
                                                                    <div className="text-sm text-slate-600 min-w-0">
                                                                        <span className="font-medium">
                                                                            {hasWishRange(wish)
                                                                                ? `${safeFormatDate(getWishStartDate(wish), 'dd.MM.yyyy')} - ${safeFormatDate(getWishEndDate(wish), 'dd.MM.yyyy')}`
                                                                                : (safeFormatDate(wish.date, 'dd.MM.yyyy') || 'Datum ungültig')}
                                                                        </span>
                                                                        <span className="mx-1">•</span>
                                                                        <span className={wish.type === 'service' ? "text-green-600" : wish.type === 'avoid_service' ? "text-rose-700" : "text-red-600"}>
                                                                            {wish.type === 'service'
                                                                                ? (wish.position ? `Dienst: ${wish.position}` : 'Dienstwunsch')
                                                                                : wish.type === 'avoid_service'
                                                                                    ? `${wish.position || 'Dienst'} vermeiden`
                                                                                    : 'Kein Dienst'}
                                                                        </span>
                                                                        {(() => {
                                                                            const windowDisplay = wish.type === 'service'
                                                                                ? describeRequestedWindow(
                                                                                    { start: wish.requested_time_window_start, end: wish.requested_time_window_end },
                                                                                    wish.position ? standardWindowByPosition?.get(wish.position) : null,
                                                                                )
                                                                                : null;
                                                                            if (!windowDisplay) return null;
                                                                            return (
                                                                                <Badge
                                                                                    variant="outline"
                                                                                    className="ml-2 bg-cyan-50 text-cyan-700 border-cyan-200"
                                                                                    title={windowDisplay.standard
                                                                                        ? `Gewünschtes Zeitfenster: ${windowDisplay.window} (Standard: ${windowDisplay.standard})`
                                                                                        : `Gewünschtes Zeitfenster: ${windowDisplay.window}`}
                                                                                    data-testid={`admin-task-time-window-${wish.id}`}
                                                                                >
                                                                                    ⏰ {windowDisplay.window}{windowDisplay.standard ? ` statt ${windowDisplay.standard}` : ''}
                                                                                </Badge>
                                                                            );
                                                                        })()}
                                                                        {wish.priority === 'high' && (
                                                                            <Badge variant="outline" className="ml-2 bg-red-50 text-red-700 border-red-200">Hohe Prio</Badge>
                                                                        )}
                                                                    </div>
                                                                    {wish.reason && (
                                                                        <p className="text-xs text-slate-500 bg-slate-50 px-2 py-1 rounded italic truncate">
                                                                            "{wish.reason}"
                                                                        </p>
                                                                    )}
                                                                </div>
                                                                <div className="flex flex-wrap gap-1.5 py-1.5 items-start">
                                                                    {wish.status === 'cancellation_requested' ? (
                                                                        <>
                                                                            <Button 
                                                                                size="sm" 
                                                                                className="bg-red-600 hover:bg-red-700 text-white h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'approve_cancellation')}
                                                                                disabled={isUpdating}
                                                                            >
                                                                                <Check className="w-3 h-3 mr-0.5" /> OK
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="outline" 
                                                                                className="h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'reject_cancellation')}
                                                                                disabled={isUpdating}
                                                                            >
                                                                                <X className="w-3 h-3 mr-0.5" /> Behalten
                                                                            </Button>
                                                                        </>
                                                                    ) : isNegativeWish(wish) ? (
                                                                        <>
                                                                            {/* Ein negativer Wunsch kann nicht automatisch in den
                                                                                Plan — deshalb nur „vermerken“ oder „ablehnen“. */}
                                                                            <Button 
                                                                                size="sm" 
                                                                                className="bg-amber-500 hover:bg-amber-600 text-white h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'noted')}
                                                                                disabled={isUpdating}
                                                                                title="Für die Planung vormerken — bleibt im Plan sichtbar"
                                                                                data-testid={`admin-task-noted-${wish.id}`}
                                                                            >
                                                                                <BookmarkPlus className="w-3 h-3 mr-0.5" /> Merken
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="destructive" 
                                                                                className="h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'rejected')}
                                                                                disabled={isUpdating}
                                                                                data-testid={`admin-task-reject-${wish.id}`}
                                                                            >
                                                                                <X className="w-3 h-3 mr-0.5" /> Ablehnen
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="ghost" 
                                                                                className="h-7 w-7 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50 flex-shrink-0"
                                                                                onClick={() => {
                                                                                    if (confirm(`Wunsch löschen ohne Benachrichtigung?`)) {
                                                                                        silentDeleteWishMutation.mutate(wish.id);
                                                                                    }
                                                                                }}
                                                                                disabled={isUpdating}
                                                                                title="Ohne Benachrichtigung löschen"
                                                                            >
                                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                            </Button>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <Button 
                                                                                size="sm" 
                                                                                className="bg-green-600 hover:bg-green-700 text-white h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'approved')}
                                                                                disabled={isUpdating}
                                                                                title="Dienst am gewünschten Tag eintragen"
                                                                                data-testid={`admin-task-approve-${wish.id}`}
                                                                            >
                                                                                <Check className="w-3 h-3 mr-0.5" /> Eintragen
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="outline"
                                                                                className="h-7 text-xs px-2 border-amber-300 text-amber-700 hover:bg-amber-50"
                                                                                onClick={() => handleQuickDecision(wish, 'noted')}
                                                                                disabled={isUpdating}
                                                                                title="Für die Planung vormerken — bleibt im Plan sichtbar"
                                                                                data-testid={`admin-task-noted-${wish.id}`}
                                                                            >
                                                                                <BookmarkPlus className="w-3 h-3 mr-0.5" /> Merken
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="destructive" 
                                                                                className="h-7 text-xs px-2"
                                                                                onClick={() => handleQuickDecision(wish, 'rejected')}
                                                                                disabled={isUpdating}
                                                                                data-testid={`admin-task-reject-${wish.id}`}
                                                                            >
                                                                                <X className="w-3 h-3 mr-0.5" /> Ablehnen
                                                                            </Button>
                                                                            <Button 
                                                                                size="sm" 
                                                                                variant="ghost" 
                                                                                className="h-7 w-7 p-0 text-slate-400 hover:text-red-600 hover:bg-red-50 flex-shrink-0"
                                                                                onClick={() => {
                                                                                    if (confirm(`Wunsch löschen ohne Benachrichtigung?`)) {
                                                                                        silentDeleteWishMutation.mutate(wish.id);
                                                                                    }
                                                                                }}
                                                                                disabled={isUpdating}
                                                                                title="Ohne Benachrichtigung löschen"
                                                                            >
                                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                            </Button>
                                                                        </>
                                                                    )}
                                                                </div>
                                                            </React.Fragment>
                                                        ))}
                                                    </div>
                                                </div>
                                            </React.Fragment>
                                        ))}

                                        {hasMoreWishes && (
                                            <div className="col-span-2 pt-2">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => toggleGroupExpand(doctorKey)}
                                                    className="text-indigo-600 hover:bg-indigo-50 px-2"
                                                    data-testid={`admin-task-group-toggle-${doctorKey}`}
                                                >
                                                    <ChevronDown className={`w-4 h-4 mr-1 transition-transform ${isGroupExpanded ? 'rotate-180' : ''}`} />
                                                    {isGroupExpanded ? 'Weniger anzeigen' : `${group.wishes.length - MAX_WISHES_VISIBLE} weitere Einträge anzeigen`}
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        
                        {hasMore && (
                            <div className="mt-4 flex justify-center">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setShowAll(!showAll)}
                                    className="text-indigo-600 border-indigo-200 hover:bg-indigo-50"
                                >
                                    {showAll ? (
                                        <>Weniger anzeigen</>
                                    ) : (
                                        <>
                                            <ChevronDown className="w-4 h-4 mr-1" />
                                            {wishGroups.length - MAX_VISIBLE} weitere Mitarbeiter anzeigen
                                        </>
                                    )}
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </CardContent>
        </Card>
    );
}

// ─── AbsenceRequest (Urlaubsanträge) Section ────────────────────────────────

export function AbsenceRequestSection({ doctors }) {
    const [showAll, setShowAll] = useState(false);
    const MAX_VISIBLE = 6;
    const MAX_REQUESTS_VISIBLE = 3;
    const queryClient = useQueryClient();
    const { toast } = useToast();

    const { data: pendingRequests = [], isLoading } = useQuery({
        queryKey: ['absence-requests', 'pending'],
        queryFn: async () => {
            const res = await api.request('/api/absence-requests?status=pending');
            return res.requests || [];
        },
        staleTime: 15 * 1000,
        refetchInterval: 30 * 1000,
    });

    // Nur Anträge ab heute und Zukunft anzeigen
    const futureRequests = React.useMemo(() => {
        const todayStart = startOfDay(new Date());
        return pendingRequests.filter(req => {
            const d = safeParseISO(req.date);
            return d && d.getTime() >= todayStart.getTime();
        });
    }, [pendingRequests]);

    /**
     * Eine Karte pro Mitarbeiter statt einer pro Antrag: mehrere Urlaubs-/
     * Frei-Tage desselben Mitarbeiters gehören zusammen und werden gemeinsam
     * entschieden. `groupWishesByDoctor` nimmt `doctor_id`; die Anträge tragen
     * den Mitarbeiter in `source_tenant_doctor_id`, deshalb die Kopie.
     */
    const requestGroups = React.useMemo(
        () => groupWishesByDoctor(
            futureRequests.map(req => ({ ...req, doctor_id: req.source_tenant_doctor_id })),
            doctors,
        ),
        [futureRequests, doctors],
    );

    const [expandedGroups, setExpandedGroups] = useState({});
    const toggleGroupExpand = (key) => {
        setExpandedGroups(prev => ({ ...prev, [key]: !prev[key] }));
    };

    const invalidateAfterDecision = () => {
        queryClient.invalidateQueries({ queryKey: ['absence-requests'] });
        queryClient.invalidateQueries({ queryKey: ['shifts'] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    };

    const patchStatus = (id, status) => api.request(`/api/absence-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, admin_comment: '' }),
        headers: { 'Content-Type': 'application/json' },
    });

    /** Ein einzelner Antrag (OK / Merken / Nein). */
    const updateRequestMutation = useMutation({
        mutationFn: ({ id, status }) => patchStatus(id, status),
        onSuccess: () => {
            invalidateAfterDecision();
            toast({
                title: "Antrag bearbeitet",
                description: "Der Urlaubsantrag wurde erfolgreich bearbeitet.",
            });
        },
        onError: (err) => {
            toast({
                title: "Fehler",
                description: "Fehler beim Bearbeiten: " + (err.response?.data?.error || err.message),
                variant: "destructive"
            });
        }
    });

    /**
     * Sammel-Entscheidung für alle Anträge einer Person. Bewusst eigene
     * Mutation: über die Einzel-Mutation käme pro Antrag ein Toast, aus sechs
     * Klicks würden sechs Meldungen.
     */
    const bulkUpdateMutation = useMutation({
        mutationFn: async ({ targets, status }) => {
            for (const req of targets) {
                await patchStatus(req.id, status);
            }
            return targets.length;
        },
        onSuccess: (count) => {
            invalidateAfterDecision();
            toast({
                title: "Anträge bearbeitet",
                description: `${count} ${count === 1 ? 'Antrag wurde' : 'Anträge wurden'} bearbeitet.`,
            });
        },
        onError: (err) => {
            // Ein Fehler in der Mitte der Liste: neu laden, damit die Karten
            // den tatsächlichen Stand zeigen.
            invalidateAfterDecision();
            toast({
                title: "Fehler",
                description: "Fehler beim Bearbeiten: " + (err.response?.data?.error || err.message),
                variant: "destructive"
            });
        }
    });

    const isUpdating = updateRequestMutation.isPending || bulkUpdateMutation.isPending;

    const handleGroupDecision = (group, status) => {
        if (group.wishes.length === 0) return;
        bulkUpdateMutation.mutate({ targets: group.wishes, status });
    };

    const visibleGroups = showAll ? requestGroups : requestGroups.slice(0, MAX_VISIBLE);
    const hasMore = requestGroups.length > MAX_VISIBLE;

    return (
        <Card className="border-amber-100 dark:border-amber-400/20 shadow-md">
            <CardHeader className="pb-3 bg-amber-50/50 dark:bg-amber-400/10 rounded-t-lg">
                <CardTitle className="flex items-center gap-2 text-amber-900 dark:text-amber-100">
                    <CalendarDays className="w-5 h-5 text-amber-600" />
                    Urlaubsanträge
                    {futureRequests.length > 0 && (
                        <Badge variant="secondary" className="ml-2 bg-amber-100 text-amber-700">
                            {futureRequests.length}
                        </Badge>
                    )}
                </CardTitle>
                <CardDescription>Offene Urlaub-/Frei-/Dienstreise-Anträge von Mitarbeitern</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
                {isLoading ? (
                    <div className="flex justify-center p-4"><Loader2 className="animate-spin text-amber-400" /></div>
                ) : futureRequests.length === 0 ? (
                    <div className="flex items-center justify-center p-8 text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-200">
                        <CheckCircle2 className="w-5 h-5 mr-2 text-green-500" />
                        Keine offenen Urlaubsanträge.
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
                            {visibleGroups.map(group => {
                                const doctorKey = group.doctor?.id || 'unknown';
                                const isGroupExpanded = !!expandedGroups[doctorKey];
                                const visibleRequests = isGroupExpanded
                                    ? group.wishes
                                    : group.wishes.slice(0, MAX_REQUESTS_VISIBLE);
                                const hasMoreRequests = group.wishes.length > MAX_REQUESTS_VISIBLE;

                                return (
                                    <div
                                        key={doctorKey}
                                        data-testid={`absence-request-group-${doctorKey}`}
                                        className="bg-surface border border-slate-200 rounded-lg p-3 shadow-sm hover:shadow-md transition-shadow grid grid-cols-[minmax(0,1fr)_auto] items-start self-start min-w-0"
                                    >
                                        {/* Der Name steht wie bei den Dienstwünschen in
                                            eigener Zeile über den Sammel-Buttons: drei
                                            Aktionen neben dem Namen würden ihn verdrängen. */}
                                        <div className="col-span-2 flex items-center gap-2 min-w-0 pb-2 pr-2">
                                            <span className="font-semibold text-slate-800 break-words">
                                                {group.doctor?.name || 'Unbekannte Person'}
                                            </span>
                                            <Badge variant="secondary" className="bg-amber-100 text-amber-700 shrink-0">
                                                {group.wishes.length}
                                            </Badge>
                                        </div>

                                        <div className="col-span-2 flex flex-wrap justify-end gap-1.5 pb-2">
                                            <Button
                                                size="sm"
                                                className="bg-green-600 hover:bg-green-700 text-white h-7 text-xs px-2"
                                                onClick={() => handleGroupDecision(group, 'approved')}
                                                disabled={isUpdating}
                                                title="Alle Anträge dieser Person genehmigen"
                                                data-testid={`absence-request-group-approve-${doctorKey}`}
                                            >
                                                <Check className="w-3 h-3 mr-0.5" /> Alle OK
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-7 text-xs px-2 border-amber-300 text-amber-700 hover:bg-amber-50"
                                                onClick={() => handleGroupDecision(group, 'noted')}
                                                disabled={isUpdating}
                                                title="Alle Anträge dieser Person für die Planung vormerken"
                                                data-testid={`absence-request-group-noted-${doctorKey}`}
                                            >
                                                <BookmarkPlus className="w-3 h-3 mr-0.5" /> Alle merken
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant="destructive"
                                                className="h-7 text-xs px-2"
                                                onClick={() => handleGroupDecision(group, 'rejected')}
                                                disabled={isUpdating}
                                                title="Alle Anträge dieser Person ablehnen"
                                                data-testid={`absence-request-group-reject-${doctorKey}`}
                                            >
                                                <X className="w-3 h-3 mr-0.5" /> Alle nein
                                            </Button>
                                        </div>

                                        {visibleRequests.map(req => (
                                            <React.Fragment key={req.id}>
                                                <div
                                                    data-testid={`absence-request-row-${req.id}`}
                                                    className="col-span-2 min-w-0 rounded-md border border-amber-100 bg-amber-50/40 dark:border-amber-400/20 dark:bg-amber-400/10 p-2 mb-1.5"
                                                >
                                                    <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                                                        <div className="min-w-0 flex-1 basis-[10rem] py-0.5 flex flex-col gap-1">
                                                            <div className="text-sm text-slate-600 min-w-0">
                                                                <span className="font-medium">
                                                                    {safeFormatDate(req.date, 'dd.MM.yyyy (EEEEEE)', { locale: de })}
                                                                </span>
                                                                <span className="mx-1">•</span>
                                                                <span className="text-amber-800">{req.position}</span>
                                                            </div>
                                                            {req.reason && (
                                                                <p className="text-xs text-slate-500 bg-slate-50 px-2 py-1 rounded italic truncate">
                                                                    "{req.reason}"
                                                                </p>
                                                            )}
                                                        </div>
                                                        <div className="flex flex-wrap gap-1.5 py-0.5 items-start">
                                                            <Button
                                                                size="sm"
                                                                className="bg-green-600 hover:bg-green-700 text-white h-7 text-xs px-2"
                                                                onClick={() => updateRequestMutation.mutate({ id: req.id, status: 'approved' })}
                                                                disabled={isUpdating}
                                                                data-testid={`absence-request-approve-${req.id}`}
                                                            >
                                                                <Check className="w-3 h-3 mr-0.5" /> OK
                                                            </Button>
                                                            {/* „Merken“ entscheidet nichts: der Antrag
                                                                verschwindet aus dieser Warteschlange, bleibt
                                                                aber im Plan als Vorschlag sichtbar und ist
                                                                weiterhin entscheidbar. */}
                                                            <Button
                                                                size="sm"
                                                                variant="outline"
                                                                className="h-7 text-xs px-2 border-amber-300 text-amber-700 hover:bg-amber-50"
                                                                onClick={() => updateRequestMutation.mutate({ id: req.id, status: 'noted' })}
                                                                disabled={isUpdating}
                                                                title="Für die Planung vormerken — bleibt im Plan sichtbar"
                                                                data-testid={`absence-request-noted-${req.id}`}
                                                            >
                                                                <BookmarkPlus className="w-3 h-3 mr-0.5" /> Merken
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                variant="destructive"
                                                                className="h-7 text-xs px-2"
                                                                onClick={() => updateRequestMutation.mutate({ id: req.id, status: 'rejected' })}
                                                                disabled={isUpdating}
                                                                data-testid={`absence-request-reject-${req.id}`}
                                                            >
                                                                <X className="w-3 h-3 mr-0.5" /> Nein
                                                            </Button>
                                                        </div>
                                                    </div>
                                                </div>
                                            </React.Fragment>
                                        ))}

                                        {hasMoreRequests && (
                                            <div className="col-span-2 pt-0.5">
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => { toggleGroupExpand(doctorKey); }}
                                                    className="text-amber-600 hover:bg-amber-50 px-2"
                                                    data-testid={`absence-request-group-toggle-${doctorKey}`}
                                                >
                                                    <ChevronDown className={`w-4 h-4 mr-1 transition-transform ${isGroupExpanded ? 'rotate-180' : ''}`} />
                                                    {isGroupExpanded
                                                        ? 'Weniger anzeigen'
                                                        : `${group.wishes.length - MAX_REQUESTS_VISIBLE} weitere Anträge anzeigen`}
                                                </Button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        {hasMore && (
                            <div className="mt-4 flex justify-center">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setShowAll(!showAll)}
                                    className="text-amber-600 border-amber-200 hover:bg-amber-50"
                                >
                                    {showAll ? (
                                        <>Weniger anzeigen</>
                                    ) : (
                                        <>
                                            <ChevronDown className="w-4 h-4 mr-1" />
                                            {requestGroups.length - MAX_VISIBLE} weitere Mitarbeiter anzeigen
                                        </>
                                    )}
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </CardContent>
        </Card>
    );
}

export default function MyDashboardPage() {
    const { user, isAuthenticated, can } = useAuth();
    const { toast } = useToast();
    const [selectedDoctorId, setSelectedDoctorId] = useState(null);

    // Fetch all doctors for admin selection or to resolve current user's doctor
    const { data: doctors = [], isLoading: isLoadingDocs } = useQuery({
        queryKey: ['doctors'],
        queryFn: () => db.Doctor.list(),
    });

    const doctorsForSelection = useMemo(() => {
        return sortDoctorsForDisplay(doctors, readDoctorSortMode(user));
    }, [doctors, user]);

    const doctorSelectOptions = useMemo(() => (
        doctorsForSelection.map((doctor) => ({
            value: doctor.id,
            label: doctor.name,
            triggerLabel: doctor.name,
            description: doctor.role || undefined,
            searchText: [doctor.role, doctor.initials].filter(Boolean).join(' '),
            sortLabel: doctor.name,
        }))
    ), [doctorsForSelection]);

    // Determine initial doctor selection
    useEffect(() => {
        if (doctorsForSelection.length > 0 && user && !selectedDoctorId) {
            // Admins: prefer user.doctor_id, otherwise first doctor
            // Non-Admins: only their assigned doctor
            if (user.role === 'admin') {
                if (user.doctor_id && doctorsForSelection.some(d => d.id === user.doctor_id)) {
                    setSelectedDoctorId(user.doctor_id);
                } else {
                    setSelectedDoctorId(doctorsForSelection[0].id);
                }
            } else {
                if (user.doctor_id && doctorsForSelection.some(d => d.id === user.doctor_id)) {
                    setSelectedDoctorId(user.doctor_id);
                }
                // If no doctor_id for non-admin, selectedDoctorId stays null
            }
        }
    }, [doctorsForSelection, user, selectedDoctorId]);

    // Fetch data for selected doctor
    const { data: shifts = [], isLoading: isLoadingShifts } = useQuery({
        queryKey: ['shifts', selectedDoctorId],
        queryFn: async () => {
            if (!selectedDoctorId) return [];
            const today = format(startOfDay(new Date()), 'yyyy-MM-dd');
            const nextYear = format(addMonths(new Date(), 12), 'yyyy-MM-dd');
            return db.ShiftEntry.filter({
                doctor_id: selectedDoctorId,
                date: { $gte: today, $lte: nextYear }
            }, 'date', 100); // Get next 100 shifts sorted by date
        },
        enabled: !!selectedDoctorId
    });

    const { data: wishes = [], isLoading: isLoadingWishes } = useQuery({
        queryKey: ['wishes', selectedDoctorId],
        queryFn: async () => {
            if (!selectedDoctorId) return [];
            return db.WishRequest.filter({
                doctor_id: selectedDoctorId
            }, 'date', 300);
        },
        enabled: !!selectedDoctorId
    });

    // Springerpool stints are master-DB `rotation_assignment` rows, not
    // ShiftEntry rows of this tenant, so the Dienst list cannot see them. The
    // backend resolves the employee from the JWT and returns only his own rows.
    // Only meaningful while the dashboard shows the signed-in user himself.
    const isOwnDashboard = Boolean(selectedDoctorId)
        && String(user?.doctor_id ?? '') === String(selectedDoctorId);
    const { data: myRotationAssignments = [] } = useQuery({
        queryKey: ['rotations', 'my-assignments'],
        queryFn: () => api.getMyRotationAssignments({
            from: format(startOfDay(new Date()), 'yyyy-MM-dd'),
            to: format(addMonths(new Date(), 12), 'yyyy-MM-dd'),
        }),
        select: (data) => data.assignments,
        enabled: isOwnDashboard,
        staleTime: 60 * 1000,
    });

    // Workplaces for identifying service positions dynamically
    const { data: dashboardWorkplaces = [] } = useQuery({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list(null, 1000),
        staleTime: 1000 * 60 * 5
    });

    // Dynamic set of service position names
    const servicePositionNames = React.useMemo(() => {
        const names = dashboardWorkplaces
            .filter(w => w.category === 'Dienste')
            .map(w => w.name);
        return names.length > 0 ? names : ['Dienst Vordergrund', 'Dienst Hintergrund', 'Spätdienst'];
    }, [dashboardWorkplaces]);

    // Timeslots define a service's standard working-time window. Used to show
    // the deviation on the admin dashboard ("08:00–16:00 statt 07:00–15:00").
    const { data: dashboardTimeslots = [] } = useQuery({
        queryKey: ['workplaceTimeslots'],
        queryFn: () => db.WorkplaceTimeslot.list(),
        staleTime: 1000 * 60 * 5
    });

    const standardWindowByPosition = React.useMemo(() => {
        const appliesEveryDay = (slot) => resolveTimeslotDays(slot).allDays;
        const firstSlotByWorkplaceId = new Map();
        for (const ts of dashboardTimeslots) {
            const current = firstSlotByWorkplaceId.get(ts.workplace_id);
            // The all-day window is the standard; weekday-only windows are the
            // fallback for workplaces without one.
            if (!current
                || (appliesEveryDay(ts) && !appliesEveryDay(current))
                || (appliesEveryDay(ts) === appliesEveryDay(current) && (ts.order || 0) < (current.order || 0))) {
                firstSlotByWorkplaceId.set(ts.workplace_id, ts);
            }
        }
        const map = new Map();
        for (const w of dashboardWorkplaces) {
            const slot = firstSlotByWorkplaceId.get(w.id);
            if (slot?.start_time && slot?.end_time) {
                map.set(w.name, { start: slot.start_time, end: slot.end_time });
            }
        }
        return map;
    }, [dashboardWorkplaces, dashboardTimeslots]);

    // User: Fetch Shift Notifications
    const { data: notifications = [], isLoading: isLoadingNotifications } = useQuery({
        queryKey: ['shiftNotifications', selectedDoctorId],
        queryFn: async () => {
            if (!selectedDoctorId) return [];
            // Only fetch unacknowledged ones (limit increased to avoid "hidden" items issue, though UI will scroll)
            return db.ShiftNotification.filter({
                doctor_id: selectedDoctorId,
                acknowledged: false
            }, 'date', 50);
        },
        enabled: !!selectedDoctorId
    });

    const acknowledgeNotificationMutation = useMutation({
        mutationFn: (id) => db.ShiftNotification.update(id, { acknowledged: true }),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shiftNotifications'] })
    });

    const bulkAcknowledgeMutation = useMutation({
        mutationFn: async () => {
            if (!selectedDoctorId) return;
            // Fetch ALL unacknowledged notifications to ensure complete cleanup
            const allUnack = await db.ShiftNotification.filter({
                doctor_id: selectedDoctorId,
                acknowledged: false
            }, null, 1000); // High limit to get everything
            
            if (allUnack.length > 0) {
                await Promise.all(allUnack.map(n => db.ShiftNotification.update(n.id, { acknowledged: true })));
            }
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shiftNotifications'] })
    });

    const updateDoctorMutation = useMutation({
        mutationFn: (data) => db.Doctor.update(selectedDoctorId, data),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['doctors'] })
    });

    const selectedDoctor = doctors.find(d => d.id === selectedDoctorId);
    const isAdmin = user?.role === 'admin';
    const canApproveWishes = can('can_approve_wishes');
    const canApproveAbsence = can('can_approve_absence');

    // Admin: Fetch all pending wishes (including cancellation requests)
    const { data: allPendingWishes = [], isLoading: isLoadingPending } = useQuery({
        queryKey: ['allPendingWishes'],
        queryFn: async () => {
            const pending = await db.WishRequest.filter({ status: 'pending' });
            const cancellation = await db.WishRequest.filter({ status: 'cancellation_requested' });
            return [...pending, ...cancellation];
        },
        enabled: isAdmin
    });

    // CRITICAL: Must be defined BEFORE mutations that use it
    const queryClient = useQueryClient();
    const holidayCalculatorsByYear = useMemo(() => new Map(), []);

    // Neuigkeiten: bewusst NICHT mehr automatisch als gelesen markieren.
    // Frueher wurdes beim Oeffnen des Dashboards still `user_viewed=true`
    // gesetzt — dadurch verschwand "was ist neu" sofort und die Push-Meldung
    // war nicht mehr nachvollziehbar. Jetzt quittiert der Nutzer explizit
    // ueber die Neuigkeiten-Karte (siehe useNewsFeed).
    const newsFeed = useNewsFeed(selectedDoctorId, !isAdmin);

    const getHolidayCalculatorForYear = async (year) => {
        if (!holidayCalculatorsByYear.has(year)) {
            const apiData = await api.getHolidays(year);
            holidayCalculatorsByYear.set(
                year,
                new HolidayCalculator(apiData.stateCode || 'MV', [], apiData)
            );
        }

        return holidayCalculatorsByYear.get(year);
    };

    // Helper for Auto-Off logic
    const handleAutoShiftCreation = async (wish, dateStr) => {
        if (wish.type !== 'service' || !wish.position) return;

        // 1. Create the shift
        // Check if shift already exists to avoid duplicates? 
        // The wish approval implies we want to enforce this shift.
        const existingShifts = await db.ShiftEntry.filter({ date: dateStr, doctor_id: wish.doctor_id });
        const conflict = existingShifts.find(s => s.position === wish.position);
        if (conflict) return; // Already exists

        // Übernahme des gewünschten Zeitfensters (nur gesetzt, wenn es vom
        // Standard abweicht). Ohne Wunsch-Zeit bleibt die Standardzeit.
        const requestedStart = normalizeTimeValue(wish.requested_time_window_start);
        const requestedEnd = normalizeTimeValue(wish.requested_time_window_end);
        const requestedTime = requestedStart && requestedEnd
            ? { start_time: requestedStart, end_time: requestedEnd }
            : {};

        await db.ShiftEntry.create({
            date: dateStr,
            position: wish.position,
            doctor_id: wish.doctor_id,
            note: 'Durch Wunschgenehmigung erstellt',
            ...requestedTime,
        });

        // 2. Check for Auto-Off
        // We need workplace config for this. The dashboard already loaded the
        // workplaces for the service-position list, so reuse them instead of
        // fetching the list once per approved day.
        const workplaces = dashboardWorkplaces.length > 0
            ? dashboardWorkplaces
            : await db.Workplace.list();
        const wp = workplaces.find(w => w.name === wish.position);
        
        if (wp?.auto_off) {
            const currentDate = new Date(dateStr);
            if (!isValid(currentDate)) return;

            const nextDay = addDays(currentDate, 1);
            const holidayCalculator = await getHolidayCalculatorForYear(nextDay.getFullYear());
            const nextDayStr = getAutoFreiDate(dateStr, (date) => holidayCalculator.isPublicHoliday(date));
            if (!nextDayStr) return;
            
            // Check if next day is free
            const nextDayShifts = await db.ShiftEntry.filter({ date: nextDayStr, doctor_id: wish.doctor_id });
            if (nextDayShifts.length === 0) {
                await db.ShiftEntry.create({
                    date: nextDayStr,
                    position: 'Frei',
                    doctor_id: wish.doctor_id,
                    note: 'Autom. Freizeitausgleich (Wunsch)'
                });
            }
        }
    };

    /**
     * Writes one wish decision.
     *
     * Extracted from the mutation so a grouped decision can apply several
     * wishes and invalidate the lists once, instead of refetching the whole
     * dashboard after every single wish of the group.
     */
    const applyWishDecision = async ({ id, status, wish }) => {
        const updated = await db.WishRequest.update(id, { status, user_viewed: false });

        // If approved and has specific position, create shift
        if (status === 'approved' && wish && wish.type === 'service' && wish.position) {
            const wishDates = expandWishDates(wish);
            for (const dateStr of wishDates) {
                await handleAutoShiftCreation(wish, dateStr);
            }
        }
        return updated;
    };

    /**
     * Everything a decision can change: the task lists and — only when a
     * Dienst was actually written — the plan.
     *
     * Kept as object filters: TanStack Query v5 reads `filters.queryKey`, and a
     * bare array matches every query in the cache, so each click refetched the
     * entire dashboard and exhausted the API rate limit.
     */
    const invalidateWishLists = (status) => {
        queryClient.invalidateQueries({ queryKey: ['allPendingWishes'] });
        queryClient.invalidateQueries({ queryKey: ['wishes'] });
        if (status === 'approved' || status === 'approve_cancellation') {
            queryClient.invalidateQueries({ queryKey: ['shifts'] });
        }
    };

    const updateWishMutation = useMutation({
        mutationFn: applyWishDecision,
        onSuccess: (_updated, variables) => {
            invalidateWishLists(variables?.status);
        },
        onError: (error) => {
            console.error('Fehler beim Aktualisieren des Wunsches:', error);
            toast({
                title: "Fehler",
                description: "Der Wunsch konnte nicht aktualisiert werden: " + error.message,
                variant: "destructive"
            });
        }
    });

    /** Grouped decision: one write per wish, one refresh for the group. */
    const bulkWishDecisionMutation = useMutation({
        mutationFn: async ({ wishes, action }) => {
            const results = [];
            for (const wish of wishes) {
                results.push(await applyWishDecision({ id: wish.id, status: action, wish }));
            }
            return results;
        },
        onSuccess: (_results, variables) => {
            invalidateWishLists(variables?.action);
        },
        onError: (error) => {
            console.error('Fehler beim Aktualisieren der Wünsche:', error);
            toast({
                title: "Fehler",
                description: "Die Wünsche konnten nicht aktualisiert werden: " + error.message,
                variant: "destructive"
            });
            invalidateWishLists('approved');
        }
    });

    const deleteWishMutation = useMutation({
        mutationFn: async (wish) => {
            // If deleting an approved service wish, remove shift
            if (wish.status === 'cancellation_requested' && wish.type === 'service') {
                const wishDates = expandWishDates(wish);
                for (const dateStr of wishDates) {
                    const shifts = await db.ShiftEntry.filter({ 
                        date: dateStr, 
                        doctor_id: wish.doctor_id 
                    });
                    const shift = shifts.find(s => !wish.position || s.position === wish.position);
                    if (shift) {
                        await db.ShiftEntry.delete(shift.id);
                    }
                }
            }
            return db.WishRequest.delete(wish.id);
        },
        onSuccess: () => {
            invalidateWishLists('approve_cancellation');
        },
        onError: (error) => {
            console.error('Fehler beim Löschen des Wunsches:', error);
            toast({
                title: "Fehler",
                description: "Der Wunsch konnte nicht gelöscht werden: " + error.message,
                variant: "destructive"
            });
        }
    });

    const silentDeleteWishMutation = useMutation({
        mutationFn: (wishId) => db.WishRequest.delete(wishId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['allPendingWishes'] });
            queryClient.invalidateQueries({ queryKey: ['wishes'] });
        },
        onError: (error) => {
            console.error('Fehler beim stillen Löschen des Wunsches:', error);
            toast({
                title: "Fehler",
                description: "Der Wunsch konnte nicht gelöscht werden: " + error.message,
                variant: "destructive"
            });
        }
    });

    const handleQuickDecision = (wish, action) => {
        if (wish.status === 'cancellation_requested') {
            if (action === 'approve_cancellation') {
                // Approve Cancellation -> Delete Wish
                deleteWishMutation.mutate(wish);
            } else {
                // Reject Cancellation -> Revert to Approved
                updateWishMutation.mutate({ id: wish.id, status: 'approved', wish });
            }
        } else {
            // Normal Pending Wish
            updateWishMutation.mutate({ id: wish.id, status: action, wish });
        }
    };

    // Bulk decision for the grouped task list: decide all wishes of one
    // doctor with the same status. Sequential awaits keep the shift
    // auto-creation per wish deterministic (same as single decisions); the
    // refresh runs once for the whole group.
    const handleBulkDecision = async (wishes, action) => {
        await bulkWishDecisionMutation.mutateAsync({ wishes, action });
    };

    // Process Data
    const today = startOfDay(new Date());
    const todayStr = format(today, 'yyyy-MM-dd');

    const upcomingServices = shifts.filter(s => {
        if (!s || !s.position || !s.date) return false;
        const d = safeParseISO(s.date);
        if (!d) return false;
        return servicePositionNames.includes(s.position) &&
            (isAfter(d, today) || isSameDay(d, today));
    });

    // One list for both sources: own Dienst rows plus Springerpool stints.
    const upcomingServiceRows = buildDashboardServiceRows(
        upcomingServices,
        myRotationAssignments.filter(a => a.date >= todayStr),
    );
    const upcomingPoolCount = upcomingServiceRows.filter(row => row.kind === 'rotation').length;

    const upcomingAbsences = shifts.filter(s => {
        if (!s || !s.position || !s.date) return false;
        const d = safeParseISO(s.date);
        if (!d) return false;
        return ["Urlaub", "Dienstreise", "Krank", "Frei"].includes(s.position) &&
            (isAfter(d, today) || isSameDay(d, today));
    });

    const pendingWishes = wishes.filter(w => {
        const { end } = getWishDateRange(w);
        return (w.status === 'pending' || w.status === 'cancellation_requested') && (!end || end >= todayStr);
    });
    const recentDecisions = wishes
        .filter(w => w.status !== 'pending' && w.status !== 'cancellation_requested')
        .slice(0, 5);

    // ─── AbsenceRequest feedback for non-admin users ─────────────────────────
    const { data: userAbsenceRequests = [] } = useQuery({
        queryKey: ['absence-requests', 'user', selectedDoctorId],
        queryFn: async () => {
            if (!selectedDoctorId) return [];
            try {
                const res = await api.request(`/api/absence-requests`);
                return res.requests || [];
            } catch {
                return [];
            }
        },
        enabled: !!selectedDoctorId && !isAdmin,
        staleTime: 15 * 1000,
    });

    const resolvedAbsenceRequests = useMemo(() => {
        if (isAdmin) return [];
        return userAbsenceRequests
            .filter(r => r.status === 'approved' || r.status === 'rejected')
            .slice(0, 10);
    }, [userAbsenceRequests, isAdmin]);

    if (!isAuthenticated) return <div className="p-8">Bitte anmelden.</div>;
    if (isLoadingDocs) return <div className="flex justify-center p-12"><Loader2 className="animate-spin" /></div>;

    return (
        <div className="w-full max-w-none space-y-6 px-2 sm:px-4" data-testid="mydashboard-page">
            {/* Header */}
            <div className="flex flex-col gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 flex items-center gap-2">
                        <LayoutDashboard className="w-6 h-6 sm:w-8 sm:h-8 text-indigo-600" />
                        Mein Dashboard
                    </h1>
                    <p className="text-slate-500 mt-1 text-sm sm:text-base">
                        Übersicht für {selectedDoctor ? selectedDoctor.name : '...'}
                    </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                    {/* Email Notification Switch in Header */}
                    {selectedDoctor && (
                        <div className="flex items-center justify-between gap-3 bg-surface p-2 rounded-lg border shadow-sm" title={!selectedDoctor.email ? "Keine Benachrichtigungs-E-Mail-Adresse in den Mitarbeiter-Stammdaten hinterlegt." : "E-Mail Benachrichtigungen aktivieren"}>
                            <div className="flex items-center gap-2">
                                <Mail className={`w-4 h-4 ${selectedDoctor.receive_email_notifications ? 'text-indigo-600' : 'text-slate-400'}`} />
                                <span className="text-sm font-medium text-slate-700">E-Mail Alerts</span>
                            </div>
                            <Switch 
                                checked={selectedDoctor.receive_email_notifications || false}
                                disabled={!selectedDoctor.email}
                                onCheckedChange={(checked) => updateDoctorMutation.mutate({ receive_email_notifications: checked })}
                            />
                        </div>
                    )}

                    <PushNotificationToggle />

                    {isAdmin && (
                        <div className="flex items-center gap-2 bg-surface p-2 rounded-lg border shadow-sm">
                            <User className="w-4 h-4 text-slate-400 hidden sm:block" />
                            <span className="text-sm font-medium text-slate-700 mr-2 hidden sm:inline">Ansicht für:</span>
                            <EmployeeSelect
                                value={selectedDoctorId || ''}
                                onValueChange={setSelectedDoctorId}
                                options={doctorSelectOptions}
                                placeholder="Person wählen..."
                                searchPlaceholder="Person suchen..."
                                triggerClassName="w-full sm:w-[250px]"
                            />
                        </div>
                    )}
                </div>
            </div>

            {/* Neuigkeiten: was hat sich geaendert (ersetzt den stummen roten Punkt) */}
            {!isAdmin && (
                <NewsFeed
                    groups={newsFeed.groups}
                    unreadCount={newsFeed.unreadCount}
                    isLoading={newsFeed.isLoading}
                    isMarking={newsFeed.isMarking}
                    onMarkGroupRead={newsFeed.markGroupRead}
                    onMarkAllRead={newsFeed.markAllRead}
                    onMarkItemRead={(item) => {
                        if (item.category === 'shift_changes') newsFeed.markShiftRead(item.id);
                        else if (item.category === 'wish_decisions') newsFeed.markWishRead(item.id);
                        else newsFeed.markAbsenceRead(item.id);
                    }}
                />
            )}

            {/* Admin Tasks Section */}
            {canApproveWishes && (
                <AdminTasksSection 
                    allPendingWishes={allPendingWishes}
                    isLoadingPending={isLoadingPending}
                    doctors={doctors}
                    handleQuickDecision={handleQuickDecision}
                    handleBulkDecision={handleBulkDecision}
                    silentDeleteWishMutation={silentDeleteWishMutation}
                    isUpdating={updateWishMutation.isPending || deleteWishMutation.isPending || silentDeleteWishMutation.isPending || bulkWishDecisionMutation.isPending}
                    standardWindowByPosition={standardWindowByPosition}
                />
            )}

            {/* Urlaubsanträge Section (Admin with absence approval permission) */}
            {canApproveAbsence && (
                <AbsenceRequestSection
                    doctors={doctors}
                />
            )}

            {/* Certificate expiry warnings (admins: all; users: own) */}
            <CertificateExpiryWidget doctors={doctors} isAdmin={isAdmin} />

            {!selectedDoctorId ? (
                <Card>
                    <CardContent className="p-12 text-center text-slate-500">
                        {user?.doctor_id ? "Lade Daten..." : "Kein Profil zugeordnet. Bitte wenden Sie sich an einen Administrator."}
                    </CardContent>
                </Card>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                    
                    {/* Left Column: Services */}
                    <Card className="lg:col-span-1 h-full flex flex-col">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2">
                                <CalendarDays className="w-5 h-5 text-blue-600" />
                                Nächste Dienste
                                {upcomingPoolCount > 0 && (
                                    <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-200">
                                        {upcomingPoolCount} Springerpool
                                    </Badge>
                                )}
                            </CardTitle>
                            <CardDescription>Kommende Einsätze & Rotationen</CardDescription>
                        </CardHeader>
                        <CardContent className="flex-1 overflow-auto p-0">
                            {isLoadingShifts ? (
                                <div className="p-6 flex justify-center"><Loader2 className="animate-spin text-slate-400" /></div>
                            ) : upcomingServiceRows.length === 0 ? (
                                <div className="p-6 text-center text-slate-500 text-sm">Keine kommenden Dienste geplant.</div>
                            ) : (
                                <DashboardServiceTable rows={upcomingServiceRows} />
                            )}
                        </CardContent>
                    </Card>

                    {/* Middle Column: Absences & Alerts */}
                    <Card className="lg:col-span-1 h-full flex flex-col">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2">
                                <Clock className="w-5 h-5 text-amber-600" />
                                Abwesenheiten & Infos
                            </CardTitle>
                            <CardDescription>Geplanter Urlaub & Änderungen</CardDescription>
                        </CardHeader>
                        <CardContent className="flex-1 overflow-auto p-0">

                            {/* Alerts Section */}
                            {notifications.length > 0 && (
                                <div className="bg-amber-50 border-b border-amber-100 dark:bg-amber-400/10 dark:border-amber-400/20 p-3 space-y-2">
                                    <div className="flex justify-between items-center mb-2">
                                        <h4 className="text-xs font-bold text-amber-800 dark:text-amber-100 uppercase tracking-wider flex items-center">
                                            <AlertCircle className="w-3 h-3 mr-1" />
                                            Planänderungen
                                        </h4>
                                        <Button 
                                            size="sm" 
                                            variant="ghost" 
                                            className="h-6 px-2 text-[10px] text-amber-700 hover:bg-amber-100 hover:text-amber-900"
                                            onClick={() => bulkAcknowledgeMutation.mutate()}
                                        >
                                            <Check className="w-3 h-3 mr-1" />
                                            Alles abhaken
                                        </Button>
                                    </div>
                                    {notifications.map(notif => (
                                        <div key={notif.id} className="bg-surface p-2 rounded border border-amber-200 shadow-sm text-sm flex justify-between items-start gap-2">
                                            <div>
                                                <div className="font-medium text-slate-800">
                                                    {safeFormatDate(notif.date, 'dd.MM.yyyy')}
                                                </div>
                                                <div className="text-slate-600 text-xs mt-0.5">
                                                    {notif.message}
                                                </div>
                                            </div>
                                            <Button 
                                                size="icon" 
                                                variant="ghost" 
                                                className="h-6 w-6 text-slate-400 hover:text-green-600 hover:bg-green-50"
                                                onClick={() => acknowledgeNotificationMutation.mutate(notif.id)}
                                            >
                                                <Check className="w-4 h-4" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {isLoadingShifts ? (
                                <div className="p-6 flex justify-center"><Loader2 className="animate-spin text-slate-400" /></div>
                            ) : upcomingAbsences.length === 0 ? (
                                <div className="p-6 text-center text-slate-500 text-sm">Keine Abwesenheiten geplant.</div>
                            ) : (
                                <Table>
                                    <TableBody>
                                        {upcomingAbsences.slice(0, 10).map(shift => (
                                            <TableRow key={shift.id}>
                                                <TableCell className="font-medium w-[100px]">
                                                    {safeFormatDate(shift.date, 'dd.MM. yy', { locale: de })}
                                                </TableCell>
                                                <TableCell className="text-slate-500 text-xs">
                                                    {safeFormatDate(shift.date, 'EEEE', { locale: de })}
                                                </TableCell>
                                                <TableCell>
                                                    <Badge variant="outline" className={
                                                        shift.position === 'Urlaub' ? "bg-green-50 text-green-700 border-green-200" :
                                                        shift.position === 'Krank' ? "bg-red-50 text-red-700 border-red-200" :
                                                        "bg-slate-50 text-slate-700 border-slate-200"
                                                    }>
                                                        {shift.position}
                                                    </Badge>
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            )}
                        </CardContent>
                    </Card>

                    {/* Right Column: Wishes */}
                    <Card className="lg:col-span-1 h-full flex flex-col">
                        <CardHeader className="pb-3">
                            <CardTitle className="flex items-center gap-2">
                                <AlertCircle className="w-5 h-5 text-indigo-600" />
                                Wünsche & Status
                            </CardTitle>
                            <CardDescription>Meine Anträge in der Wunschkiste</CardDescription>
                        </CardHeader>
                        <CardContent className="flex-1 overflow-auto p-4 space-y-6">
                            <div>
                                <h4 className="text-sm font-semibold text-slate-900 mb-3">Offene Anfragen</h4>
                                {isLoadingWishes ? (
                                    <Loader2 className="animate-spin text-slate-400" />
                                ) : pendingWishes.length === 0 ? (
                                    <div className="text-sm text-slate-500 italic">Keine offenen Anfragen.</div>
                                ) : (
                                    <div className="space-y-2">
                                        {pendingWishes.map(w => (
                                            <div key={w.id} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-100">
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-medium">
                                                        {hasWishRange(w)
                                                            ? `${safeFormatDate(getWishStartDate(w), 'dd.MM.yyyy')} - ${safeFormatDate(getWishEndDate(w), 'dd.MM.yyyy')}`
                                                            : safeFormatDate(w.date, 'dd.MM.yyyy')}
                                                    </span>
                                                    <span className="text-xs text-slate-500">
                                                        {w.type === 'service' ? 'Dienstwunsch' : w.type === 'avoid_service' ? `${w.position || 'Dienst'} vermeiden` : 'Kein Dienst'}
                                                    </span>
                                                </div>
                                                <Badge variant="outline" className="border-amber-200 text-amber-700 bg-amber-50">
                                                    Ausstehend
                                                </Badge>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div>
                                <h4 className="text-sm font-semibold text-slate-900 mb-3">Letzte Entscheidungen</h4>
                                {isLoadingWishes ? (
                                    <Loader2 className="animate-spin text-slate-400" />
                                ) : recentDecisions.length === 0 ? (
                                    <div className="text-sm text-slate-500 italic">Keine vergangenen Entscheidungen.</div>
                                ) : (
                                    <div className="space-y-2">
                                        {recentDecisions.map(w => (
                                            <div key={w.id} className="flex flex-col p-2 bg-surface rounded border border-slate-100 gap-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-sm font-medium">
                                                        {hasWishRange(w)
                                                            ? `${safeFormatDate(getWishStartDate(w), 'dd.MM.yyyy')} - ${safeFormatDate(getWishEndDate(w), 'dd.MM.yyyy')}`
                                                            : safeFormatDate(w.date, 'dd.MM.yyyy')}
                                                    </span>
                                                    {w.status === 'approved' ? (
                                                        <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-0">
                                                            <CheckCircle2 className="w-3 h-3 mr-1" /> Genehmigt
                                                        </Badge>
                                                    ) : w.status === 'noted' ? (
                                                        <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 border-0">
                                                            <BookmarkPlus className="w-3 h-3 mr-1" /> Vermerkt
                                                        </Badge>
                                                    ) : (
                                                        <Badge className="bg-red-100 text-red-700 hover:bg-red-100 border-0">
                                                            <XCircle className="w-3 h-3 mr-1" /> Abgelehnt
                                                        </Badge>
                                                    )}
                                                </div>
                                                {w.admin_comment && (
                                                    <div className="text-xs text-slate-600 bg-slate-50 p-1.5 rounded">
                                                        <span className="font-semibold">Admin:</span> {w.admin_comment}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {resolvedAbsenceRequests.length > 0 && (
                                <div>
                                    <h4 className="text-sm font-semibold text-slate-900 mb-3">Rückmeldung zu Urlaubsanträgen</h4>
                                    <div className="space-y-2">
                                        {resolvedAbsenceRequests.map(req => (
                                            <div key={req.id} className="flex items-center justify-between p-2 bg-surface rounded border border-slate-100 gap-2">
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-medium">
                                                        {safeFormatDate(req.date, 'dd.MM.yyyy')} – {req.position}
                                                    </span>
                                                    {req.admin_comment && (
                                                        <span className="text-xs text-slate-500 italic">"{req.admin_comment}"</span>
                                                    )}
                                                </div>
                                                {req.status === 'approved' ? (
                                                    <Badge className="bg-green-100 text-green-700 hover:bg-green-100 border-0 whitespace-nowrap">
                                                        <CheckCircle2 className="w-3 h-3 mr-1" /> Genehmigt
                                                    </Badge>
                                                ) : (
                                                    <Badge className="bg-red-100 text-red-700 hover:bg-red-100 border-0 whitespace-nowrap">
                                                        <XCircle className="w-3 h-3 mr-1" /> Abgelehnt
                                                    </Badge>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}
        </div>
    );
}