// @ts-nocheck — deferred typing; depends on unconverted components and TanStack Query v5 migration
import { useState, useMemo, useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, db, planDb } from "@/api/client";
import { useAuth } from '@/components/AuthProvider';
import { format, startOfMonth, endOfMonth, startOfWeek, eachDayOfInterval, addDays, addMonths, subMonths, isWeekend, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Send, Globe2, Plus, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TableScrollRegion } from '@/components/ui/table-scroll-region';
import EmployeeSelect from '@/components/staff/EmployeeSelect';
import { ShiftMarkerBadge, ShiftMarkerMenu } from '@/components/schedule/ShiftMarkerMenu';
import { useHolidays } from '@/components/useHolidays';
import { useShiftValidation } from '@/components/validation/useShiftValidation';
import { resolvePlacement } from '@/components/validation/placement/placementDecision';
import { useOverrideValidation } from '@/components/validation/useOverrideValidation';
import OverrideConfirmDialog from '@/components/validation/OverrideConfirmDialog';
import { trackDbChange } from '@/components/utils/dbTracker';
import { useTeamRoles } from '@/components/settings/TeamRoleSettings';
import { useAllDoctorQualifications, useAllWorkplaceQualifications, useQualifications } from '@/hooks/useQualifications';
import { getActiveTokenId } from '@/components/dbTokenStorage';
import { isWishOnDate } from '@/utils/wishRange';
import { isAutoFreiSource, planAutoFreiPlacement } from '@/utils/autoFrei';
import AutoFreiReplaceDialog from '@/components/schedule/AutoFreiReplaceDialog';
import WishSuggestionDialog from '@/components/schedule/WishSuggestionDialog';
import { useWishSuggestionPrompt } from '@/components/schedule/useSuggestionPrompt';
import PendingWishDialog from '@/components/schedule/PendingWishDialog';
import { usePendingWishPrompt } from '@/components/schedule/usePendingWishPrompt';
import { findOpenPendingWishes, wishStatusForAnswer } from '@/components/schedule/pendingWishAssignment';
import { useAbsenceSuggestions } from '@/components/schedule/useAbsenceSuggestions';
import {
    absenceRequestByDoctorForDate,
    describeAbsenceRequestMarker,
} from '@/components/schedule/absenceSuggestions';
import ShiftUndoButton from '@/components/schedule/ShiftUndoButton';
import { findAutoFreiReplaceRequest } from '@/components/schedule/autoFreiReplace';
import { useAutoFreiReplace } from '@/components/schedule/useAutoFreiReplace';
import { useUndoShortcut } from '@/components/schedule/useUndoShortcut';
import { useShiftUndoJournal } from '@/hooks/useShiftUndoJournal';
import { workplaceAllowsMultiple, getWorkplaceCategoriesFromSettings } from '@/utils/workplaceCategoryUtils';
import { sortDoctorsForDisplay } from '@/utils/doctorSorting';
import { useDoctorSortMode } from '@/hooks/useDoctorSortMode';
import { useViewStateBridge } from '@/hooks/useViewState';
import { DoctorSortSection, useDoctorOrderDialog } from '@/components/schedule/DoctorSortMenu';
import { decideTimeslotPrompt } from '@/utils/serviceStaffingTimeslot';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';
import { UNASSIGNED_SELECTION, resolveSingleSelectAction } from '@/utils/serviceStaffingSelection';
import { filterByDutyRoles } from '@/utils/serviceStaffingCandidates';
import {
    formatServiceStaffingName,
    formatServiceStaffingTimeRange,
    readServiceStaffingDetailMode,
    readServiceStaffingNameMode,
    resolveServiceStaffingDetail,
    writeServiceStaffingDetailMode,
    writeServiceStaffingNameMode,
} from '@/utils/serviceStaffingView';
import { resolveShiftAbbreviation } from '@/utils/shiftAbbreviation';
import { buildShiftHoverTitle } from '@/utils/shiftHoverTitle';
import { orderCellShifts } from '@/utils/shiftStartOrder';
import { SCHEDULE_TIME_DISPLAY_OPTIONS } from '@/utils/scheduleTimeDisplay';
import { resolveShiftTimeDeviation } from '@/utils/shiftTimeDeviation';
import { resolveStaffingWishRanking, sortByStaffingWishRank } from '@/components/schedule/staffingWishRanking';
import WishSuggestionChip from '@/components/schedule/WishSuggestionChip';
import {
    describeSuggestion,
    suggestionsForServiceCell,
    type SuggestionWish,
} from '@/components/schedule/wishSuggestions';
import { NAME_MODE_OPTIONS } from '@/components/schedule/scheduleBoardHelpers';
import type { ScheduleNameMode, ScheduleTimeDisplayMode } from '@/types/schedule';
import type { ServiceStaffingViewState } from '@/types/viewPreferences';
import type { PlanReleasePeriod } from '@/types/planRelease';
import PoolShiftEditDialog from '@/components/schedule/PoolShiftEditDialog';
import TimeslotSelectionDialog from '@/components/schedule/TimeslotSelectionDialog';
import StaffPlanNoteDialog from '@/components/schedule/StaffPlanNoteDialog';
import { useCellNotes } from '@/components/schedule/useCellNotes';
import {
    resolveOwnScheduleScopeIds,
    scopeDoctorsToOwn,
    scopePoolShiftsToOwn,
    scopeShiftsToOwn,
} from '@/components/schedule/scheduleScope';
import { buildPoolTimeslotOptions } from '@/components/schedule/poolTimeslotOptions';
import { applyTimeslotSelectionToCreateData } from '@/components/schedule/scheduleBoardHelpers';
import ExportPrintMenu from '@/components/schedule/ExportPrintMenu';
import { savePlanPdf } from '@/components/schedule/planPdf';
import { getScheduleExportSettingsFromSettings } from '@/components/schedule/exportSettings';
import { downloadExcelFile } from '@/utils/excelDownload';
import { invalidatePlanReleaseQueries } from '@/utils/planReleaseInvalidation';

import WorkplaceConfigDialog from '@/components/settings/WorkplaceConfigDialog';
import ColorSettingsDialog from '@/components/settings/ColorSettingsDialog';
import { useSectionConfig } from '@/components/settings/SectionConfigDialog';
import { useScheduleColors } from '@/hooks/useScheduleColors';
import PlanReleaseBar from '@/components/schedule/PlanReleaseBar';
import { PlanReleaseChangeMarker, PlanReleaseChangesProvider } from '@/components/schedule/PlanReleaseChanges';

const STATIC_SERVICE_TYPES = [];

export default function ServiceStaffingPage() {
    const { isReadOnly, user, can, updateMe } = useAuth();
    const canEditSchedule = can('can_edit_schedule');
    const { getSectionName } = useSectionConfig();
    const { isPublicHoliday } = useHolidays();
    const [currentDate, setCurrentDate] = useState(new Date());
    const [releasePeriod, setReleasePeriod] = useState<PlanReleasePeriod>('month');
    const queryClient = useQueryClient();
    const servicesCaption = getSectionName('Dienste');
    const servicesPageTitle = servicesCaption === 'Dienste' ? 'Dienstbesetzung' : servicesCaption;
    // Person chips carry the role colour, exactly like in the Wochenplan.
    const { roleColor } = useScheduleColors();
    // Staff ordering incl. "Individuell", shared with the other views.
    const { doctorSortMode, setDoctorSortMode, customOrder, setCustomOrder } = useDoctorSortMode(user, updateMe);
    // Anzeige-Einstellungen (wie "Ansicht anpassen" im Wochenplan), lokal
    // gespeichert — sie gelten pro Browser, nicht pro Mandant.
    const [nameMode, setNameMode] = useState<ScheduleNameMode>(() => readServiceStaffingNameMode());
    const [detailMode, setDetailMode] = useState<ScheduleTimeDisplayMode>(() => readServiceStaffingDetailMode());
    // Offene Dienstwünsche als Vorschlag in der Zelle. Aus per Default: der
    // Planer soll selbst entscheiden, ob die Zellen zusätzlich Hinweise tragen.
    const [showWishSuggestions, setShowWishSuggestions] = useState(false);
    useEffect(() => { writeServiceStaffingNameMode(nameMode); }, [nameMode]);
    useEffect(() => { writeServiceStaffingDetailMode(detailMode); }, [detailMode]);

    // Remember reference day and display columns for this user.
    const seedServiceStaffingView = useCallback((stored: ServiceStaffingViewState) => {
        const restored = parseISO(stored.anchor);
        if (!Number.isNaN(restored.getTime())) setCurrentDate(restored);
        if (NAME_MODE_OPTIONS.some((option) => option.value === stored.nameMode)) {
            setNameMode(stored.nameMode as ScheduleNameMode);
        }
        if (SCHEDULE_TIME_DISPLAY_OPTIONS.some((option) => option.value === stored.detailMode)) {
            setDetailMode(stored.detailMode as ScheduleTimeDisplayMode);
        }
        setShowWishSuggestions(stored.showWishSuggestions === true);
    }, []);
    useViewStateBridge<ServiceStaffingViewState>(
        'serviceStaffing',
        {
            anchor: format(new Date(), 'yyyy-MM-dd'),
            nameMode: readServiceStaffingNameMode(),
            detailMode: readServiceStaffingDetailMode(),
            showWishSuggestions: false,
        },
        { anchor: format(currentDate, 'yyyy-MM-dd'), nameMode, detailMode, showWishSuggestions },
        seedServiceStaffingView,
    );
    // Zeitfenster-Dialog für Dienste mit mehreren Arbeitszeitfenstern.
    const [timeslotDialog, setTimeslotDialog] = useState({
        open: false,
        description: '',
        options: [],
        onResolved: null,
    });
    const [isExporting, setIsExporting] = useState(false);

    const { data: rawDoctors = [] } = useQuery({
        queryKey: ['doctors'],
        queryFn: () => db.Doctor.list(),
        select: (data) => data.sort((a, b) => (a.order || 0) - (b.order || 0)),
    });
    const ownScopeIds = useMemo(
        () => resolveOwnScheduleScopeIds(rawDoctors, user),
        [rawDoctors, user],
    );
    const doctors = useMemo(
        () => scopeDoctorsToOwn(rawDoctors, ownScopeIds),
        [rawDoctors, ownScopeIds],
    );

    /** Display order for the arrangement dialog's starting point. */
    const sortedDoctors = useMemo(
        () => sortDoctorsForDisplay(doctors, doctorSortMode, customOrder),
        [customOrder, doctorSortMode, doctors],
    );

    const doctorOrder = useDoctorOrderDialog({
        doctors: sortedDoctors,
        customOrder,
        onCustomOrderChange: setCustomOrder,
        onModeChange: setDoctorSortMode,
        testIdPrefix: 'service-staffing',
    });

    const fetchRange = useMemo(() => {
        const start = startOfMonth(addMonths(currentDate, -1));
        const end = endOfMonth(addMonths(currentDate, 1));
        return {
            start: format(start, 'yyyy-MM-dd'),
            end: format(end, 'yyyy-MM-dd')
        };
    }, [currentDate]);

    const dbTokenId = getActiveTokenId();

    const shiftsQueryKey = ['shifts', 'service_staffing', fetchRange.start, fetchRange.end];

    const { data: rawAllShifts = [] } = useQuery({
        queryKey: shiftsQueryKey,
        queryFn: () => planDb.serviceStaffing.ShiftEntry.filter({
            date: { $gte: fetchRange.start, $lte: fetchRange.end }
        }, null, 5000),
        keepPreviousData: true,
    });
    const allShifts = useMemo(
        () => scopeShiftsToOwn(rawAllShifts, ownScopeIds),
        [rawAllShifts, ownScopeIds],
    );

    // Planner notes ("Vermerke") per employee and day — the same rows the
    // Mitarbeiterplan writes. Here they never become a chip; the chip hover
    // carries the text.
    const cellNotes = useCellNotes(fetchRange);

    const { data: visiblePoolData } = useQuery({
        queryKey: ['pool', 'visible-shifts', dbTokenId, fetchRange.start, fetchRange.end],
        queryFn: () => api.getVisiblePoolShifts({ from: fetchRange.start, to: fetchRange.end }),
        placeholderData: keepPreviousData,
    });

    // Cross-tenant absences for all employees in the user's accessible groups.
    // This catches absences (Urlaub, Krank, Frei, …) from OTHER tenants in the
    // group — data that would be missing from the local allShifts query.
    const { data: centralAbsencesData } = useQuery({
        queryKey: ['pool', 'central-absences', dbTokenId, fetchRange.start, fetchRange.end],
        queryFn: () => api.getGroupCentralAbsences({ from: fetchRange.start, to: fetchRange.end }),
        placeholderData: keepPreviousData,
    });
    const centralAbsences = useMemo(
        () => scopePoolShiftsToOwn(centralAbsencesData?.absences || [], ownScopeIds),
        [centralAbsencesData, ownScopeIds],
    );

    // 🔍 LOG: central absences received
    if (centralAbsences.length > 0) {
        console.log('[ServiceStaffing] centralAbsences geladen:', centralAbsences.length, 'Einträge');
    } else if (centralAbsencesData) {
        console.warn('[ServiceStaffing] centralAbsencesData geladen aber leer!');
    }

    // Build cross-tenant rows + shift lookup map (mirrors ScheduleBoard).
    const crossTenantShifts = useMemo(
        () => scopePoolShiftsToOwn(visiblePoolData?.shifts || [], ownScopeIds),
        [visiblePoolData, ownScopeIds],
    );
    const crossTenantWorkplaces = useMemo(() => {
        const rawWorkplaces = visiblePoolData?.workplaces || [];
        if (ownScopeIds === null) return rawWorkplaces;
        const visibleWorkplaceIds = new Set(
            crossTenantShifts.map((shift) => String(shift.shared_workplace_id ?? '')),
        );
        return rawWorkplaces.filter((workplace) => visibleWorkplaceIds.has(String(workplace.id)));
    }, [visiblePoolData, crossTenantShifts, ownScopeIds]);
    const crossTenantShiftsByCell = useMemo(() => {
        const map = new Map();
        for (const shift of crossTenantShifts) {
            const key = `${shift.shared_workplace_id}|${String(shift.date).slice(0, 10)}`;
            const list = map.get(key) || [];
            list.push(shift);
            map.set(key, list);
        }
        return map;
    }, [crossTenantShifts]);

    const [poolEditDialog, setPoolEditDialog] = useState({ open: false, workplace: null, date: null, shift: null });
    const openPoolEditDialog = (workplace, dateStr, shift = null) => {
        setPoolEditDialog({ open: true, workplace, date: dateStr, shift });
    };

    const { data: wishes = [] } = useQuery({
        queryKey: ['wishes', fetchRange.start, fetchRange.end],
        queryFn: () => db.WishRequest.filter({
            date: { $gte: fetchRange.start, $lte: fetchRange.end }
        }),
        keepPreviousData: true,
    });

    const { data: demoSettings = [] } = useQuery({
        queryKey: ['demoSettings'],
        queryFn: () => db.DemoSetting.list(),
    });

    const { data: workplaces = [] } = useQuery({
        queryKey: ['workplaces'],
        queryFn: () => db.Workplace.list(null, 1000),
    });

    // Zeitfenster je Dienst (nur relevant für Dienste mit timeslots_enabled).
    const { data: workplaceTimeslots = [] } = useQuery({
        queryKey: ['workplaceTimeslots'],
        queryFn: () => db.WorkplaceTimeslot.list(),
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    const timeslotsByWorkplaceId = useMemo(() => {
        const map = new Map();
        workplaceTimeslots.forEach((timeslot) => {
            const list = map.get(timeslot.workplace_id) || [];
            list.push(timeslot);
            map.set(timeslot.workplace_id, list);
        });
        map.forEach((list, key) => {
            map.set(key, [...list].sort((a, b) => (a.order || 0) - (b.order || 0)));
        });
        return map;
    }, [workplaceTimeslots]);

    const timeslotById = useMemo(
        () => new Map(workplaceTimeslots.map((timeslot) => [timeslot.id, timeslot])),
        [workplaceTimeslots],
    );

    /** Workplace by service name — the cell columns are keyed by that name. */
    const workplaceByName = useMemo(
        () => new Map(workplaces.map((workplace) => [workplace.name, workplace])),
        [workplaces],
    );

    const { data: systemSettings = [] } = useQuery({
        queryKey: ['systemSettings'],
        queryFn: () => db.SystemSetting.list(),
    });
    const customCategories = useMemo(
        () => getWorkplaceCategoriesFromSettings(systemSettings),
        [systemSettings],
    );

    // Auto-Frei on the next working day: shared with Wochenplan and
    // Mitarbeiterplan (tenant switch, session opt-in, Ja/Nein/Abbrechen). The
    // question is answered before any write, so "Abbrechen" leaves the plan
    // untouched.
    const autoFreiReplace = useAutoFreiReplace({ settings: systemSettings });

    // Undo of the last three user actions, including every side effect
    // (auto-Frei, released rotation, removed absence).
    const undoJournal = useShiftUndoJournal({ queryKey: shiftsQueryKey, planType: 'service_staffing' });
    const undoLastAction = useCallback(() => { void undoJournal.undo(); }, [undoJournal.undo]);

    // Same Ctrl+Z binding as the Wochenplan and the Mitarbeiterplan.
    useUndoShortcut(undoLastAction);

    const { validateWithUI, validate, checkCrossTenantConflicts } = useShiftValidation(allShifts, {
        workplaces,
        timeslots: workplaceTimeslots,
        sharedShifts: visiblePoolData?.shifts || [],
        isPublicHolidayDate: (dateStr) => {
            try {
                return Boolean(isPublicHoliday(new Date(`${dateStr}T00:00:00`)));
            } catch {
                return undefined;
            }
        },
    });

    // Override-Validierung mit Dialog
    const {
        overrideDialog,
        requestOverride,
        confirmOverride,
        cancelOverride,
        setOverrideDialogOpen,
    } = useOverrideValidation({ user, doctors });

    const serviceTypes = useMemo(() => {
        const dynamicServices = workplaces
            .filter(w => w.category === 'Dienste' || (w.category === 'Demonstrationen & Konsile' && w.show_in_service_plan))
            .sort((a, b) => {
                if (a.category !== b.category) {
                    return a.category === 'Dienste' ? -1 : 1;
                }
                return (a.order || 0) - (b.order || 0);
            })
            .map(w => {
                let color = 'bg-slate-100 text-slate-900';
                if (w.category === 'Demonstrationen & Konsile') color = 'bg-purple-50 text-purple-900 border-purple-100';
                else if (w.service_type === 1) color = 'bg-blue-100 text-blue-900';
                else if (w.service_type === 2) color = 'bg-indigo-100 text-indigo-900';
                else if (w.service_type === 3) color = 'bg-amber-100 text-amber-900';
                else if (w.name.includes('Spät')) color = 'bg-amber-100 text-amber-900';

                return {
                    id: w.name,
                    workplace_id: w.id,
                    label: w.name.replace('Dienst ', ''),
                    color,
                    auto_off: w.auto_off,
                    category: w.category,
                    active_days: w.active_days,
                    allows_multiple: workplaceAllowsMultiple(w, customCategories)
                };
            });

        return [...dynamicServices, ...STATIC_SERVICE_TYPES];
    }, [workplaces, customCategories]);

    // Cross-tenant (group) workplaces appended as additional columns.
    // They reuse PoolShiftEditDialog (which already does qualification-based filtering
    // via the eligible-staff endpoint), so they are not booked through the local
    // doctor select but via the dedicated dialog.
    const crossTenantServiceTypes = useMemo(() => {
        return crossTenantWorkplaces.map((wp) => ({
            id: `__cross_${wp.id}`,
            label: `${wp.name} (Gruppendienst)`,
            color: 'bg-indigo-50 text-indigo-900 border-indigo-100',
            isCrossTenant: true,
            crossTenantWorkplace: wp,
        }));
    }, [crossTenantWorkplaces]);

    const allServiceTypes = useMemo(
        () => [...serviceTypes, ...crossTenantServiceTypes],
        [serviceTypes, crossTenantServiceTypes],
    );

    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const releaseRange = useMemo(() => {
        if (releasePeriod === 'day') {
            const date = format(currentDate, 'yyyy-MM-dd');
            return { start: date, end: date };
        }
        if (releasePeriod === 'week') {
            const start = startOfWeek(currentDate, { weekStartsOn: 1 });
            return { start: format(start, 'yyyy-MM-dd'), end: format(addDays(start, 6), 'yyyy-MM-dd') };
        }
        return { start: format(monthStart, 'yyyy-MM-dd'), end: format(monthEnd, 'yyyy-MM-dd') };
    }, [currentDate, releasePeriod, monthStart, monthEnd]);
    const navigateRelease = useCallback((direction: -1 | 1) => {
        setCurrentDate((current) => {
            if (releasePeriod === 'day') return addDays(current, direction);
            if (releasePeriod === 'week') return addDays(current, direction * 7);
            return addMonths(current, direction);
        });
    }, [releasePeriod]);
    const days = eachDayOfInterval({ start: monthStart, end: monthEnd });

    const relevantPositions = serviceTypes.map(t => t.id);

    const { foregroundDutyRoles, backgroundDutyRoles, statisticsExcludedRoles } = useTeamRoles();

    const ALLOWED_ROLES = useMemo(() => {
        const roles = {};
        workplaces.filter(w => w.category === 'Dienste').forEach(w => {
            if (w.service_type === 1) {
                roles[w.name] = foregroundDutyRoles;
            } else {
                roles[w.name] = backgroundDutyRoles;
            }
        });

        workplaces.filter(w => w.category === 'Demonstrationen & Konsile' && w.show_in_service_plan).forEach(w => {
            roles[w.name] = backgroundDutyRoles;
        });
        return roles;
    }, [workplaces, foregroundDutyRoles, backgroundDutyRoles]);

    const { qualificationMap } = useQualifications();
    const { getQualificationIds: getDoctorQualIds } = useAllDoctorQualifications();
    const { byWorkplace: wpQualsByWorkplace } = useAllWorkplaceQualifications();

    const absencesByDate = useMemo(() => {
        const map = {};
        const absencePositions = ['Frei', 'Krank', 'Urlaub', 'Dienstreise', 'Nicht verfügbar'];
        allShifts.forEach(shift => {
            if (absencePositions.includes(shift.position)) {
                if (!map[shift.date]) map[shift.date] = new Set();
                map[shift.date].add(shift.doctor_id);
            }
        });

        // Cross-tenant pool shifts also block the local doctor: same day if the
        // pool workplace affects availability, and the next workday if auto_off
        // is set (mirrors the server-side ensureTenantAutoFreiEntry logic). The
        // server inserts a local Frei entry, but that entry lives in the
        // billing tenant's DB — if the billing tenant differs from the active
        // tenant, the Frei is invisible here. So we derive blocks from the
        // pool shifts directly to keep the dropdown consistent with validation.
        const doctorByCentral = new Map();
        const doctorByNameTokens = new Map();
        const tokenize = (str) => {
            if (!str) return '';
            return String(str)
                .toLowerCase()
                .normalize('NFKD')
                .replace(/[^\p{L}\p{N}]+/gu, ' ')
                .trim()
                .split(/\s+/)
                .sort()
                .join(' ');
        };
        const doctorIds = new Set(doctors.map(d => d.id));
        for (const doc of doctors) {
            if (doc.central_employee_id) doctorByCentral.set(String(doc.central_employee_id), doc.id);
            const key = tokenize(doc.name);
            if (key) doctorByNameTokens.set(key, doc.id);
        }
        const resolveLocalDoctorId = (shift) => {
            // Authoritative: server-side join to EmployeeTenantAssignment for the
            // active tenant. Falls back to local Doctor.central_employee_id and
            // finally to a token-set name match (handles "First Last" vs
            // "Last, First" formatting differences).
            if (shift.local_doctor_id != null && doctorIds.has(shift.local_doctor_id)) {
                return shift.local_doctor_id;
            }
            const byCentral = doctorByCentral.get(String(shift.employee_id));
            if (byCentral) return byCentral;
            const key = tokenize(shift.employee_name);
            if (key) {
                const byName = doctorByNameTokens.get(key);
                if (byName) return byName;
            }
            return null;
        };
        const addBlock = (dateStr, docId) => {
            if (!map[dateStr]) map[dateStr] = new Set();
            map[dateStr].add(docId);
        };
        const nextWorkday = (dateStr) => {
            const next = new Date(`${dateStr}T00:00:00Z`);
            next.setUTCDate(next.getUTCDate() + 1);
            const day = next.getUTCDay();
            if (day === 0 || day === 6) return null;
            const iso = next.toISOString().slice(0, 10);
            try {
                if (isPublicHoliday(next)) return null;
            } catch { /* ignore */ }
            return iso;
        };
        for (const shift of crossTenantShifts) {
            const localDocId = resolveLocalDoctorId(shift);
            if (!localDocId) continue;
            const dateStr = String(shift.date).slice(0, 10);
            // Same-day block when the pool workplace affects availability.
            if (shift.affects_availability !== false) {
                addBlock(dateStr, localDocId);
            }
            if (isAutoFreiSource(shift)) {
                const next = nextWorkday(dateStr);
                if (next) addBlock(next, localDocId);
            }
        }
        return map;
    }, [allShifts, crossTenantShifts, doctors, isPublicHoliday]);

    // Map of date → Set of central_employee_ids that are busy on that date.
    // Used to filter the PoolShiftEditDialog dropdown so users cannot pick an
    // employee who is already absent. Covers local tenant absences (mapped via
    // Doctor.central_employee_id) and cross-tenant pool shifts (same day +
    // next-workday auto-frei).
    const busyCentralIdsByDate = useMemo(() => {
        const ABSENCE_POSITIONS = ['Frei', 'Krank', 'Urlaub', 'Dienstreise', 'Nicht verfügbar'];
        const ABSENCE_POSITIONS_LOWER = new Set(ABSENCE_POSITIONS.map(p => p.toLowerCase()));
        const isAbsence = (pos) => ABSENCE_POSITIONS_LOWER.has(String(pos).toLowerCase().trim());
        const doctorToCentral = new Map();
        for (const d of doctors) {
            if (d.central_employee_id) doctorToCentral.set(d.id, String(d.central_employee_id));
        }
        const map = {};
        const add = (dateStr, centralId) => {
            const key = String(dateStr).slice(0, 10);
            if (!map[key]) map[key] = new Set();
            map[key].add(String(centralId));
        };
        const nextWorkdayIso = (dateStr) => {
            const next = new Date(`${dateStr}T00:00:00Z`);
            next.setUTCDate(next.getUTCDate() + 1);
            const day = next.getUTCDay();
            if (day === 0 || day === 6) return null;
            const iso = next.toISOString().slice(0, 10);
            try { if (isPublicHoliday(next)) return null; } catch { /* ignore */ }
            return iso;
        };
        for (const s of allShifts) {
            if (!isAbsence(s.position)) continue;
            const central = doctorToCentral.get(s.doctor_id);
            if (central) add(s.date, central);
        }
        for (const s of crossTenantShifts) {
            if (!s.employee_id) continue;
            const dateStr = String(s.date).slice(0, 10);
            if (s.affects_availability !== false) add(dateStr, s.employee_id);
            if (isAutoFreiSource(s)) {
                const nd = nextWorkdayIso(dateStr);
                if (nd) add(nd, s.employee_id);
            }
        }
        // SOURCE 3: Central absences from other tenants in the group.
        // These records live in CentralAbsenceEntry (master DB) and originate
        // from any tenant in the user's accessible groups. Without this, an
        // absence created in Tenant A would be invisible when scheduling pool
        // shifts from Tenant B.
        for (const a of centralAbsences) {
            if (!isAbsence(a.position)) continue;
            if (!a.employee_id) continue;
            add(a.date, a.employee_id);
        }
        return map;
    }, [allShifts, crossTenantShifts, centralAbsences, doctors, isPublicHoliday]);

    // 🔍 LOG: Was ist im busyFilter für das aktuelle Dialog-Datum?
    useEffect(() => {
        if (!poolEditDialog.date) return;
        const busySet = busyCentralIdsByDate[poolEditDialog.date];
        const allAbsencePositions = centralAbsences.map(a => `${a.date}=${a.position}`);
        if (busySet && busySet.size > 0) {
            console.log(
                `[ServiceStaffing] busyCentralIdsByDate[${poolEditDialog.date}] =`,
                JSON.stringify([...busySet]),
                '| centralAbsencePositions:',
                allAbsencePositions
            );
        } else {
            console.warn(
                `[ServiceStaffing] busyCentralIdsByDate[${poolEditDialog.date}] — NICHT GEFUNDEN oder leer`,
                '| centralAbsencePositions:',
                allAbsencePositions
            );
        }
    }, [poolEditDialog.date, busyCentralIdsByDate, centralAbsences]);

    const sendNotificationsMutation = useMutation({
        mutationFn: async () => {
            const data = await api.sendScheduleNotifications(
                currentDate.getFullYear(),
                currentDate.getMonth()
            );
            return data;
        },
        onSuccess: (data) => {
            const successes = (data.debug || [])
                .filter(line => line.startsWith('Erfolgreich gesendet an') || line.startsWith('Successfully sent to'))
                .map(line => '✅ ' + line.replace(/^(Erfolgreich gesendet an |Successfully sent to )/, ''));
            
            const errors = (data.errors || []).map(e => `❌ ${e.doctor}: ${e.error}`);
            
            let message = "";
            if (successes.length > 0) {
                message += "Erfolgreich versendet:\n" + successes.join('\n') + "\n\n";
            }
            if (errors.length > 0) {
                message += "Fehler:\n" + errors.join('\n');
            }
            
            if (!message) {
                message = `Keine Emails versendet. (Keine ${servicesCaption} im gewählten Zeitraum gefunden?)`;
            }
            
            alert(message);
        },
        onError: (error) => {
            console.error("Failed to send notifications", error);
            const msg = error.response?.data?.error || error.message || "Unbekannter Fehler";
            alert(`Fehler beim Versenden der Emails: ${msg}`);
        }
    });

    // ============================================================
    //  Helpers — keep side-effects (wish refresh, notifications)
    //  outside the primary write so a transient failure on a side-
    //  effect does NOT roll back the user-visible main change.
    // ============================================================
    /** Die Server-Logik (utils/wishPlanSync) entscheidet den Wunsch des Tages. */
    const refreshWishesAfterWrite = () => {
        queryClient.invalidateQueries({ queryKey: ['wishes'] });
    };

    const reportMutationError = (action, error) => {
        console.error(`[ServiceStaffing] ${action} fehlgeschlagen:`, error);
        const detail = error?.message ? `: ${error.message}` : '';
        toast.error(`${action} fehlgeschlagen${detail}. Die Daten wurden neu geladen.`, {
            description: 'Falls das Problem wiederholt auftritt, bitte einen Administrator informieren.',
        });
        // Force a fresh read so the UI reflects the real server state.
        queryClient.invalidateQueries({ queryKey: ['shifts'] });
        queryClient.invalidateQueries({ queryKey: ['wishes'] });
    };

    // Apply a write directly to the cached shift list so the board reflects the
    // change immediately, without waiting for the full (up to 5,000-row)
    // refetch that invalidating `['shifts']` would trigger. The realtime
    // PlanUpdateListener reconciles the cache with the server afterwards.
    const applyShiftListUpdate = (updater) => {
        queryClient.setQueryData(shiftsQueryKey, (old) => {
            const list = Array.isArray(old) ? old : [];
            return updater(list);
        });
    };

    const updateShiftMutation = useMutation({
        mutationFn: ({ id, data }) => planDb.serviceStaffing.ShiftEntry.update(id, data),
        // Capture the row before the write so undo can restore it.
        onMutate: ({ id }) => ({ previous: allShifts.find(s => s.id === id) }),
        onSuccess: (updatedShift, { id, data }, context) => {
            trackDbChange();
            void invalidatePlanReleaseQueries(queryClient);
            applyShiftListUpdate((list) => list.map(s => {
                if (s.id !== id) return s;
                // Prefer the server-returned row; fall back to merging the
                // submitted fields when the server returns no full record.
                const merged = updatedShift && updatedShift.id ? updatedShift : { ...s, ...data };
                return { ...s, ...merged };
            }));
            const fullShift = { ...allShifts.find(s => s.id === id), ...data };
            refreshWishesAfterWrite();
            if (context?.previous) undoJournal.recordUpdated(id, context.previous);
        },
        onError: (error) => reportMutationError('Dienst aktualisieren', error),
    });

    const createShiftMutation = useMutation({
        mutationFn: (data) => planDb.serviceStaffing.ShiftEntry.create(data),
        onSuccess: (createdShift, data) => {
            trackDbChange();
            void invalidatePlanReleaseQueries(queryClient);
            applyShiftListUpdate((list) => [...list, createdShift]);
            refreshWishesAfterWrite();
            undoJournal.recordCreated(createdShift);
        },
        onError: (error) => reportMutationError('Dienst eintragen', error),
    });

    const deleteShiftMutation = useMutation({
        mutationFn: (id) => planDb.serviceStaffing.ShiftEntry.delete(id),
        // Capture the full row before the delete so undo can recreate it.
        onMutate: (id) => ({ previous: allShifts.find(s => s.id === id) }),
        onSuccess: (_deletedShift, id, context) => {
            trackDbChange();
            void invalidatePlanReleaseQueries(queryClient);
            applyShiftListUpdate((list) => list.filter(s => s.id !== id));
            if (context?.previous) undoJournal.recordDeleted(context.previous);
        },
        onError: (error) => reportMutationError('Dienst entfernen', error),
    });

    /** Right-click menu for the emoji marker of one employee chip. */
    const [markerMenu, setMarkerMenu] = useState(null);

    // Does this position (workplace) allow multiple staff on the same day?
    const positionAllowsMultiple = (position) => {
        const wp = workplaces.find(w => w.name === position);
        return wp ? workplaceAllowsMultiple(wp, customCategories) : false;
    };

    // Zeitfenster eines Dienstes (nur wenn der Arbeitsplatz sie aktiviert hat).
    // Wochentags- und feiertagsspezifische Zeitfenster ersetzen am jeweiligen
    // Tag die Standard-Zeitfenster mit gleicher Bezeichnung.
    const positionTimeslots = (position, dateStr) => {
        const workplace = workplaces.find(w => w.name === position);
        if (!workplace?.timeslots_enabled) return [];
        const isHoliday = dateStr ? Boolean(isPublicHoliday(new Date(`${dateStr}T00:00:00`))) : undefined;
        return selectTimeslotsForDate(timeslotsByWorkplaceId.get(workplace.id) || [], dateStr, { isHoliday });
    };

    // Anzeigename entsprechend der gewählten Namensdarstellung.
    const doctorDisplayName = (doctor) => formatServiceStaffingName(doctor, nameMode);

    // Zusatzinfo am Namen: nichts, genaue Arbeitszeit (07:00-14:00) oder Zeitfenster.
    const shiftDetailLabel = (shift) => {
        if (!shift) return '';
        const timeslot = shift.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
        return resolveServiceStaffingDetail(detailMode, shift, timeslot);
    };

    /**
     * Hover-Text eines Chips: Dienst-Kürzel, Zeitfenster und Arbeitszeit.
     * Der Chip selbst trägt nur den Namen (und je nach Einstellung eine Zeit).
     */
    const shiftHoverTitle = (position, shift) => {
        const timeslot = shift?.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
        const workplace = workplaceByName.get(position);
        return buildShiftHoverTitle({
            position,
            abbreviation: resolveShiftAbbreviation(workplace ?? { name: position }),
            timeslotLabel: timeslot?.label,
            timeRange: formatServiceStaffingTimeRange(shift, timeslot),
        });
    };

    /**
     * Weicht die eingetragene Arbeitszeit vom Zeitfenster ab? Wird rot
     * dargestellt, damit eine individuell geänderte Zeit auffällt.
     */
    const shiftTimeDeviation = (shift) => {
        if (!shift) return { isDeviation: false, standardLabel: null };
        const timeslot = shift.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
        return resolveShiftTimeDeviation(shift, timeslot
            ? { start_time: timeslot.start_time, end_time: timeslot.end_time }
            : null);
    };

    /** Start of an entry, exactly as the cell shows it (own time, else timeslot). */
    const shiftStartTimeOf = (shift) => {
        if (shift?.start_time) return shift.start_time;
        const timeslot = shift?.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
        if (timeslot?.start_time) return timeslot.start_time;
        const workplace = workplaceByName.get(shift?.position);
        if (!workplace?.timeslots_enabled) return null;
        return (timeslotsByWorkplaceId.get(workplace.id) || [])[0]?.start_time ?? null;
    };

    /**
     * Einträge einer Zelle: normalerweise in Schichtreihenfolge (Früh → Spät →
     * Nacht), damit ein Dienst mit mehreren Mitarbeitern den Tagesablauf
     * abbildet. Hat der Planer die Reihenfolge im Wochenplan per Drag & Drop
     * selbst festgelegt, gilt diese — sonst würden beide Ansichten
     * widersprechen.
     */
    const shiftsInCell = (dateStr, position) => orderCellShifts(
        allShifts.filter(s => s.date === dateStr && s.position === position),
        shiftStartTimeOf,
    );

    /**
     * Wer an einem Tag schon einen Eintrag hat. Ein Vorschlag darf keinen
     * zweiten Dienst desselben Tages anbieten — die Person ist dann verplant.
     */
    const busyDoctorIdsByDate = useMemo(() => {
        const map = new Map<string, Set<string>>();
        for (const shift of allShifts) {
            if (!shift?.date || !shift?.doctor_id) continue;
            const day = String(shift.date).slice(0, 10);
            const set = map.get(day) ?? new Set<string>();
            set.add(shift.doctor_id);
            map.set(day, set);
        }
        return map;
    }, [allShifts]);

    const suggestionWishes = wishes as SuggestionWish[];
    const noBusyDoctors = useMemo(() => new Set<string>(), []);

    /**
     * Offene Abwesenheitswünsche — im Picker als Vermerk, nicht als Vorschlag
     * in der Zelle: die Person bleibt hier auswählbar. Ob sie eingeteilt wird,
     * entscheidet der Planer; das lehnt den Antrag nicht ab.
     */
    const absenceSuggestions = useAbsenceSuggestions(showWishSuggestions);

    /**
     * Ein Vorschlag wird nicht sofort eingetragen: erst fragen (Ja / Nein
     * verwirft den Wunsch / Abbrechen), dann den normalen Zuordnungspfad
     * benutzen — gleiche Validierung und gleiche Dialoge wie eine Auswahl.
     */
    const wishSuggestionPrompt = useWishSuggestionPrompt();
    // Rückfrage bei widersprechendem offenem Wunsch — derselbe Dialog wie im
    // Wochenplan (Placement-Modul), bevor hier etwas geschrieben wird.
    const pendingWishPrompt = usePendingWishPrompt();
    const acceptSuggestion = async (day: Date, position: string, suggestion: SuggestionWish) => {
        const doctorId = String(suggestion.doctor_id ?? '');
        if (!doctorId) return;
        const insert = await wishSuggestionPrompt.confirm({
            wishId: String(suggestion.id ?? ''),
            doctorId,
            doctorName: doctors.find((entry) => entry.id === doctorId)?.name ?? '',
            position,
            date: format(day, 'yyyy-MM-dd'),
            canDiscard: can('can_approve_wishes'),
        });
        if (!insert) return;
        handleAssignment(day, position, doctorId);
    };

    /**
     * Fragt — wie im Wochenplan — das Arbeitszeitfenster ab, bevor ein neuer
     * Dienst-Eintrag entsteht. Bestehende Einträge behalten ihr Zeitfenster,
     * deshalb wird nur beim Anlegen gefragt. Ein einziges Zeitfenster wird
     * ohne Rückfrage übernommen.
     */
    const resolveTimeslotForAssignment = (position, dateStr, isCreate, onResolved) => {
        const decision = decideTimeslotPrompt(isCreate, positionTimeslots(position, dateStr));

        if (decision.kind === 'none') {
            onResolved(null);
            return;
        }

        if (decision.kind === 'preset') {
            onResolved(decision.timeslotId);
            return;
        }

        setTimeslotDialog({
            open: true,
            description: `${position} · ${format(new Date(`${dateStr}T00:00:00`), 'dd.MM.yyyy', { locale: de })}`,
            options: buildPoolTimeslotOptions(positionTimeslots(position, dateStr)),
            onResolved,
        });
    };

    const closeTimeslotDialog = () => {
        setTimeslotDialog({ open: false, description: '', options: [], onResolved: null });
    };

    const handleTimeslotDialogApply = (selection) => {
        const callback = timeslotDialog.onResolved;
        closeTimeslotDialog();
        callback?.(selection);
    };

    const handleAssignment = (date, position, doctorId, shiftId = null) => {
        // Permission guard: admin without can_edit_schedule cannot edit
        if (!canEditSchedule && user?.role === 'admin') {
            toast.error('Ihnen fehlt die Berechtigung "Dienstplan bearbeiten"');
            return;
        }

        const dateStr = format(date, 'yyyy-MM-dd');
        const allowsMultiple = positionAllowsMultiple(position);
        // Single-assignment cells address one entry; multi-assignment cells may
        // target a specific entry (e.g. removing one chip) or add a new one.
        // An explicit shiftId always wins, so removing a specific row (chip) or
        // the entry shown in a timeslot-driven single cell hits that row.
        const existingShift = shiftId
            ? (allShifts.find(s => s.id === shiftId) ?? null)
            : (allowsMultiple ? null : allShifts.find(s => s.date === dateStr && s.position === position));

        // Only a new entry needs a timeslot; existing entries keep theirs.
        const alreadyAssigned = allShifts.some(
            s => s.date === dateStr && s.position === position && s.doctor_id === doctorId
        );
        const willCreate = doctorId !== 'DELETE' && (allowsMultiple ? !alreadyAssigned : !existingShift);

        const assign = (timeslotSelection) => {
            return executeAssignment(dateStr, position, doctorId, existingShift, shiftId, timeslotSelection);
        };

        // Das Zeitfenster wird — wie im Wochenplan — vor der Validierung
        // festgelegt, damit die Überlappungsprüfung den richtigen Slot nutzt.
        resolveTimeslotForAssignment(position, dateStr, willCreate, async (timeslotSelection) => {
            // One user action = one undo group: everything written inside is
            // reverted together, whichever dialogs it passed through.
            await undoJournal.run(async () => {
                const timeslotId = timeslotSelection && typeof timeslotSelection === 'object'
                    ? timeslotSelection.timeslotId ?? null
                    : (timeslotSelection ?? null);

                // Widerspricht ein offener Wunsch dem Dienst („Kein Dienst"
                // oder „Dienst vermeiden: genau dieser")? Wie im Wochenplan
                // zuerst fragen: Abbrechen schreibt nichts, sonst bekommt
                // der Wunsch die gewählte Status-Entscheidung, bevor der
                // Dienst entsteht.
                if (doctorId !== 'DELETE') {
                    const contradictingWishes = findOpenPendingWishes(wishes, doctorId, dateStr)
                        .filter(wish => wish.type === 'no_service'
                            || (wish.type === 'avoid_service' && wish.position === position));
                    if (contradictingWishes.length > 0) {
                        const answer = await pendingWishPrompt.ask({
                            doctorId,
                            doctorName: doctors.find(d => d.id === doctorId)?.name,
                            date: dateStr,
                            position,
                            wishes: contradictingWishes,
                        });
                        if (answer === 'cancel') return;
                        const wishStatus = wishStatusForAnswer(answer);
                        if (wishStatus) {
                            try {
                                for (const wish of contradictingWishes) {
                                    await db.WishRequest.update(wish.id, { status: wishStatus, user_viewed: false });
                                }
                                refreshWishesAfterWrite();
                            } catch (wishError) {
                                const detail = wishError instanceof Error ? wishError.message : String(wishError);
                                toast.error(`Dienstwunsch konnte nicht aktualisiert werden: ${detail}. Der Dienst wurde nicht eingetragen.`);
                                return;
                            }
                        }
                    }
                }

                // Zentrale Validierung mit Override-Möglichkeit
                if (doctorId !== 'DELETE') {
                    const validationResult = validate(doctorId, dateStr, position, {
                        excludeShiftId: existingShift?.id,
                        timeslotId,
                    });

                    // Bei Blockern: Override-Dialog anzeigen
                    if (validationResult.blockers.length > 0) {
                        const decision = resolvePlacement(validationResult, {
                            doctorId,
                            dateStr,
                            doctors,
                            allShifts,
                            workplaces,
                        });
                        const { confirmed } = await requestOverride({
                            blockers: decision.blockers,
                            warnings: decision.warnings,
                            doctorId,
                            doctorName: decision.doctorName,
                            date: format(date, 'dd.MM.yyyy', { locale: de }),
                            position,
                            unavailableConflict: !!decision.removableAbsence,
                            trainingSupervisor: decision.supervisorName,
                            onConfirm: async (removeUnavailable?: boolean) => {
                                if (removeUnavailable && decision.removableAbsence) {
                                    await deleteShiftMutation.mutateAsync(decision.removableAbsence.shiftId).catch(() => undefined);
                                }
                                // Bei Rotationskonflikt die Rotation aus der Tenant-DB entfernen
                                if (decision.rotationShiftId) {
                                    await deleteShiftMutation.mutateAsync(decision.rotationShiftId).catch(() => undefined);
                                }
                                await assign(timeslotSelection);
                            },
                        });

                        if (!confirmed) return;
                        // If confirmed, the onConfirm callback already executed the action
                        return;
                    }

                    // Warnungen anzeigen aber erlauben
                    if (validationResult.warnings.length > 0) {
                        const msg = validationResult.warnings.join('\n');
                        alert(`Hinweis:\n${msg}`);
                    }

                    // Mandantenübergreifende Dienstkonflikt-Prüfung
                    // Prüft, ob ein verwandter Mitarbeiter (mit shift_conflict=true)
                    // in einem anderen Mandanten ebenfalls einen echten Dienst hat
                    const crossConflicts = await checkCrossTenantConflicts(doctorId, dateStr);
                    if (crossConflicts.length > 0) {
                        const names = [...new Set(crossConflicts.map(c => c.related_employee_name))].join(', ');
                        const doctor = doctors.find(d => d.id === doctorId);
                        const { confirmed } = await requestOverride({
                            blockers: [`Dienstkonflikt (mandantenübergreifend): „${names}" hat eine Beziehung mit aktiviertem Dienstkonflikt und ist am selben Tag in einem anderen Mandanten ebenfalls für einen Dienst eingeteilt.`],
                            warnings: [],
                            doctorId,
                            doctorName: doctor?.name,
                            date: format(date, 'dd.MM.yyyy', { locale: de }),
                            position,
                            onConfirm: async () => { await assign(timeslotSelection); }
                        });
                        if (!confirmed) return;
                        return;
                    }
                }

                // Keine Blocker - direkt ausführen
                await assign(timeslotSelection);
            }).catch((error) => {
                // The mutations already reported the failure; the group is
                // closed by `run` so a partial action stays undoable.
                console.error('[ServiceStaffing] Zuweisung fehlgeschlagen:', error);
            });
        });
    };

    // Hilfsfunktion für die eigentliche Zuweisung (nach Validierung/Override)
    const executeAssignment = async (dateStr, position, doctorId, existingShift, shiftId = null, timeslotSelection = null) => {
        const autoFreiInput = { doctorId, dateStr, position, shifts: allShifts, workplaces, isPublicHoliday };
        const allowsMultiple = positionAllowsMultiple(position);

        // The next working day may already hold an entry. Ask BEFORE writing so
        // "Abbrechen" really leaves the plan untouched (the old confirm ran
        // after the write and could only skip the replacement). The question
        // itself is shared with Wochenplan and Mitarbeiterplan.
        // Only ask when the click really writes a Dienst and therefore really
        // creates the automatic "Frei" on the next day.
        const writesEntry = allowsMultiple
            ? !allShifts.some(s => s.date === dateStr && s.position === position && s.doctor_id === doctorId)
            : (existingShift ? existingShift.doctor_id !== doctorId : true);
        const conflict = doctorId !== 'DELETE' && writesEntry
            ? findAutoFreiReplaceRequest(autoFreiInput)
            : null;
        const decision = await autoFreiReplace.decide(conflict);
        if (!decision.proceed) return;
        const replaceNextDay = decision.replace;

        // Helper to remove auto-generated Frei (zentrale Logik)
        const cleanupAutoFrei = async (docId) => {
            const plan = planAutoFreiPlacement({ ...autoFreiInput, doctorId: docId });
            if (plan.kind === 'cleanup') {
                // A failed cleanup must not block the primary write.
                await deleteShiftMutation.mutateAsync(plan.shift.id).catch(() => undefined);
            }
        };

        const handlePostShiftLogic = async () => {
            const plan = planAutoFreiPlacement(autoFreiInput);
            if (plan.kind !== 'create' || doctorId === 'DELETE') return;

            const autoFreiDateStr = plan.date;

            // Validierung für Auto-Frei (Mindestbesetzung prüfen)
            validateWithUI(doctorId, autoFreiDateStr, 'Frei');

            const existingNextDayShift = allShifts.find(s => s.date === autoFreiDateStr && s.doctor_id === doctorId);

            if (!existingNextDayShift) {
                await createShiftMutation.mutateAsync({
                    date: autoFreiDateStr,
                    position: 'Frei',
                    doctor_id: doctorId,
                    note: 'Autom. Freizeitausgleich'
                });
            } else if (existingNextDayShift.position !== 'Frei' && replaceNextDay) {
                await updateShiftMutation.mutateAsync({
                    id: existingNextDayShift.id,
                    data: { position: 'Frei', note: 'Autom. Freizeitausgleich' }
                });
            }
        };

        if (doctorId === 'DELETE') {
            if (allowsMultiple && !shiftId) {
                // Remove every entry in this multi-assignment cell.
                for (const s of allShifts.filter(row => row.date === dateStr && row.position === position)) {
                    await cleanupAutoFrei(s.doctor_id);
                    await deleteShiftMutation.mutateAsync(s.id).catch(() => undefined);
                }
            } else if (existingShift) {
                await cleanupAutoFrei(existingShift.doctor_id);
                await deleteShiftMutation.mutateAsync(existingShift.id).catch(() => undefined);
            }
        } else if (allowsMultiple) {
            // Multi-assignment: add a new entry, but never duplicate the same
            // doctor on the same position/day.
            const alreadyAssigned = allShifts.some(
                s => s.date === dateStr && s.position === position && s.doctor_id === doctorId
            );
            if (!alreadyAssigned) {
                await createShiftMutation.mutateAsync(
                    applyTimeslotSelectionToCreateData(
                        { date: dateStr, position: position, doctor_id: doctorId },
                        timeslotSelection,
                    ),
                );
                await handlePostShiftLogic();
            }
        } else if (existingShift) {
            if (existingShift.doctor_id !== doctorId) {
                await cleanupAutoFrei(existingShift.doctor_id);
                await updateShiftMutation.mutateAsync({
                    id: existingShift.id,
                    data: { doctor_id: doctorId }
                });
                await handlePostShiftLogic();
            }
        } else {
            await createShiftMutation.mutateAsync(
                applyTimeslotSelectionToCreateData(
                    { date: dateStr, position: position, doctor_id: doctorId },
                    timeslotSelection,
                ),
            );
            await handlePostShiftLogic();
        }
    };

    const getAssignedDoctorId = (date, position) => {
        const dateStr = format(date, 'yyyy-MM-dd');
        const shift = allShifts.find(s => s.date === dateStr && s.position === position);
        return shift ? shift.doctor_id : undefined;
    };

    const getAssignedShiftId = (date, position) => {
        const dateStr = format(date, 'yyyy-MM-dd');
        return allShifts.find(s => s.date === dateStr && s.position === position)?.id ?? null;
    };

    const handlePrint = () => {
        window.print();
    };

    // Excel-Export für die angezeigten Dienst-Spalten (derselbe Endpunkt wie im
    // Wochenplan, eingeschränkt auf diese Positionen).
    const handleExportExcel = async () => {
        setIsExporting(true);
        try {
            const exportSettings = getScheduleExportSettingsFromSettings(systemSettings);
            const data = await api.exportScheduleToExcel(
                format(monthStart, 'yyyy-MM-dd'),
                format(monthEnd, 'yyyy-MM-dd'),
                [],
                exportSettings.nameMode,
                serviceTypes.map((type) => type.id),
            ) as { file?: string } | null;

            downloadExcelFile(
                String(data?.file ?? ''),
                `Dienstbesetzung_${format(monthStart, 'yyyy-MM')}.xlsx`,
            );
        } catch (error) {
            console.error('Export Error:', error);
            toast.error('Export fehlgeschlagen: ' + (error instanceof Error ? error.message : 'Unbekannter Fehler'));
        } finally {
            setIsExporting(false);
        }
    };

    // PDF-Export: zeichnet die Monatsmatrix aus den Daten (kein Screenshot).
    // Ein voller Monat braucht Querformat A3, sonst werden die Tagesspalten
    // unlesbar schmal.
    const handleExportPdf = () => {
        const pdfRows = days.map((day) => {
            const dateStr = format(day, 'yyyy-MM-dd');
            const cells = allServiceTypes.map((type) => {
                if (type.isCrossTenant) {
                    const wp = type.crossTenantWorkplace;
                    const shifts = crossTenantShiftsByCell.get(`${wp.id}|${dateStr}`) || [];
                    return shifts.map((shift) => shift.employee_name).filter(Boolean).join('\n');
                }
                const cellShifts = shiftsInCell(dateStr, type.id);
                return cellShifts.map((shift) => {
                    const doc = doctors.find((entry) => entry.id === shift.doctor_id);
                    const name = doc ? doctorDisplayName(doc) : shift.doctor_id;
                    const detail = shiftDetailLabel(shift);
                    return detail ? `${name} (${detail})` : name;
                }).join('\n');
            });
            return { label: format(day, 'dd.MM. (EE)', { locale: de }), cells };
        });

        savePlanPdf({
            title: servicesPageTitle,
            subtitle: format(currentDate, 'MMMM yyyy', { locale: de }),
            labelHeader: 'Datum',
            columns: allServiceTypes.map((type) => type.label),
            sections: [{ title: servicesCaption, rows: pdfRows }],
        }, {
            fileName: `Dienstbesetzung_${format(monthStart, 'yyyy-MM')}.pdf`,
            orientation: 'landscape',
            format: 'a3',
        });

        void (api.logPlanExport('service_staffing_pdf', {
            from: format(monthStart, 'yyyy-MM-dd'),
            to: format(monthEnd, 'yyyy-MM-dd'),
        }) as Promise<unknown>).catch(() => null);
    };

    return (
        <PlanReleaseChangesProvider planType="service_staffing" startDate={format(monthStart, 'yyyy-MM-dd')} endDate={format(monthEnd, 'yyyy-MM-dd')}>
        <div className="flex min-h-0 w-full max-w-none flex-col p-2 sm:p-4 lg:px-2 print:p-0 print:max-w-none" data-testid="servicestaffing-page">
            <PlanReleaseBar
                planType="service_staffing"
                period={releasePeriod}
                startDate={releaseRange.start}
                endDate={releaseRange.end}
                onPeriodChange={setReleasePeriod}
                onNavigate={navigateRelease}
            />
            {/* Header - Hidden on Print */}
            <div className="flex flex-col gap-4 mb-4 sm:mb-6 print:hidden">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">{servicesPageTitle}</h1>
                
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-4">
                     <div className="flex items-center justify-center bg-surface p-1 rounded-lg shadow-sm border border-slate-200">
                        <Button variant="ghost" size="icon" onClick={() => setCurrentDate(d => subMonths(d, 1))} data-testid="service-staffing-nav-prev">
                            <ChevronLeft className="w-4 h-4" />
                        </Button>
                        <span className="mx-2 sm:mx-4 font-bold text-base sm:text-lg min-w-[120px] sm:min-w-[140px] text-center" data-testid="service-staffing-period">
                            {format(currentDate, 'MMMM yyyy', { locale: de })}
                        </span>
                        <Button variant="ghost" size="icon" onClick={() => setCurrentDate(d => addMonths(d, 1))} data-testid="service-staffing-nav-next">
                            <ChevronRight className="w-4 h-4" />
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <ExportPrintMenu
                            onExportExcel={handleExportExcel}
                            onExportPdf={handleExportPdf}
                            onPrint={handlePrint}
                            isExporting={isExporting}
                            testIdPrefix="service-staffing"
                        />
                        {!isReadOnly && (
                            <>
                                <ShiftUndoButton
                                    canUndo={undoJournal.canUndo}
                                    isUndoing={undoJournal.isUndoing}
                                    onUndo={undoLastAction}
                                    testId="service-staffing-undo"
                                />
                                <Button 
                                    onClick={() => {
                                        if (window.confirm(`Möchten Sie wirklich an alle Mitarbeiter ihre ${servicesCaption} für ${format(currentDate, 'MMMM yyyy', { locale: de })} per Email senden?`)) {
                                            sendNotificationsMutation.mutate();
                                        }
                                    }} 
                                    className="gap-2 h-9 bg-indigo-600 hover:bg-indigo-700 text-white flex-1 sm:flex-none"
                                    disabled={sendNotificationsMutation.isPending}
                                    size="sm"
                                >
                                    <Send className="w-4 h-4" />
                                    <span className="hidden sm:inline">{sendNotificationsMutation.isPending ? "Sende..." : `${servicesCaption} senden`}</span>
                                    <span className="sm:hidden">{sendNotificationsMutation.isPending ? "..." : "Senden"}</span>
                                </Button>
                                <WorkplaceConfigDialog defaultTab="Dienste" />
                                <ColorSettingsDialog triggerTestId="service-staffing-color-settings" />
                            </>
                        )}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="icon" title="Ansicht anpassen" data-testid="service-staffing-view-settings">
                                    <Eye className="w-4 h-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-64">
                                <DropdownMenuLabel>Ansicht</DropdownMenuLabel>
                                <DoctorSortSection
                                    mode={doctorSortMode}
                                    onModeChange={setDoctorSortMode}
                                    hasCustomOrder={customOrder.length > 0}
                                    onEditOrder={doctorOrder.openDialog}
                                    testIdPrefix="service-staffing"
                                />
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                        <span>Arbeitszeiten anzeigen</span>
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                        <DropdownMenuRadioGroup
                                            value={detailMode}
                                            onValueChange={(value) => setDetailMode(value as ScheduleTimeDisplayMode)}
                                            data-testid="service-staffing-detail-mode"
                                        >
                                            {SCHEDULE_TIME_DISPLAY_OPTIONS.map((option) => (
                                                <DropdownMenuRadioItem key={option.value} value={option.value}>
                                                    {option.label}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                                <DropdownMenuSub>
                                    <DropdownMenuSubTrigger>
                                        <span>Namensdarstellung</span>
                                    </DropdownMenuSubTrigger>
                                    <DropdownMenuSubContent>
                                        <DropdownMenuRadioGroup
                                            value={nameMode}
                                            onValueChange={(value) => setNameMode(value as ScheduleNameMode)}
                                        >
                                            {NAME_MODE_OPTIONS.map((option) => (
                                                <DropdownMenuRadioItem key={option.value} value={option.value}>
                                                    {option.label}
                                                </DropdownMenuRadioItem>
                                            ))}
                                        </DropdownMenuRadioGroup>
                                    </DropdownMenuSubContent>
                                </DropdownMenuSub>
                                <DropdownMenuCheckboxItem
                                    checked={showWishSuggestions}
                                    onCheckedChange={(checked) => setShowWishSuggestions(checked === true)}
                                    data-testid="service-staffing-show-wish-suggestions"
                                >
                                    Wünsche als Vorschläge anzeigen
                                </DropdownMenuCheckboxItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>

            {/* Print Header */}
            <div className="hidden print:block mb-4">
                <h1 className="text-2xl font-bold text-center">
                    {servicesPageTitle} - {format(currentDate, 'MMMM yyyy', { locale: de })}
                </h1>
            </div>

            <TableScrollRegion className="min-h-0 flex-1 rounded-lg border border-slate-200 bg-surface shadow-sm max-h-[calc(100vh-220px)] print:max-h-none print:border-0 print:shadow-none">
                <table className="w-full text-xs sm:text-sm text-left min-w-[600px]">
                    <thead className="table-sticky-head bg-slate-50 border-b border-slate-200 print:bg-slate-100 shadow-sm">
                        <tr>
                            <th className="px-4 py-3 font-semibold text-slate-700 w-[120px]">Datum</th>
                            {allServiceTypes.map(type => (
                                <th key={type.id} className="px-4 py-3 font-semibold text-slate-700">
                                    {type.isCrossTenant ? (
                                        <span className="inline-flex items-center gap-1">
                                            <Globe2 className="w-3.5 h-3.5 text-indigo-500" />
                                            {type.label}
                                        </span>
                                    ) : type.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {days.map(day => {
                            const isWeekendDay = isWeekend(day);
                            const isHoliday = isPublicHoliday(day);
                            
                            let rowClass = "";
                            if (isHoliday) {
                                rowClass = "bg-blue-50/80 dark:bg-blue-400/10 print:bg-blue-50";
                            } else if (isWeekendDay) {
                                rowClass = "bg-orange-50/60 dark:bg-orange-400/5 print:bg-orange-50";
                            }
                            
                            return (
                                <tr key={day.toISOString()} className={rowClass}>
                                    <td className="px-4 py-2 font-medium text-slate-700">
                                        <div className={isHoliday ? "text-red-600" : isWeekendDay ? "text-slate-500" : ""}>
                                            {format(day, 'dd.MM. (EE)', { locale: de })}
                                            {isHoliday && <span className="block text-[10px] leading-none">Feiertag</span>}
                                        </div>
                                    </td>
                                    {allServiceTypes.map(type => {
                                        const dateStr = format(day, 'yyyy-MM-dd');

                                        // Cross-tenant column: render chip(s) + click → PoolShiftEditDialog
                                        if (type.isCrossTenant) {
                                            const wp = type.crossTenantWorkplace;
                                            const shifts = crossTenantShiftsByCell.get(`${wp.id}|${dateStr}`) || [];
                                            const canWrite = !isReadOnly && (wp.canWrite !== false);
                                            return (
                                                <td key={type.id} className="relative px-4 py-1">
                                                    <PlanReleaseChangeMarker date={dateStr} position={wp.name} />
                                                    <div className="flex flex-wrap items-center gap-1 min-h-[32px]">
                                                        {shifts.map((shift) => (
                                                            <button
                                                                key={shift.id}
                                                                type="button"
                                                                onClick={() => canWrite && openPoolEditDialog(wp, dateStr, shift)}
                                                                disabled={!canWrite}
                                                                className={`text-xs px-2 py-1 rounded border shadow-sm max-w-full truncate ${shift.belongs_to_active_tenant ? 'bg-indigo-100 border-indigo-200 text-indigo-900 dark:bg-indigo-400/20 dark:border-indigo-400/30 dark:text-indigo-100' : 'bg-slate-100 border-slate-200 text-slate-700'} ${canWrite ? 'hover:brightness-95' : ''}`}
                                                                title={`${shift.employee_name} · ${shift.workplace_name}`}
                                                            >
                                                                {shift.employee_name}
                                                            </button>
                                                        ))}
                                                        {canWrite && (
                                                            <button
                                                                type="button"
                                                                onClick={() => openPoolEditDialog(wp, dateStr, null)}
                                                                className="text-xs px-1.5 py-1 rounded border border-dashed border-slate-300 text-slate-400 hover:text-indigo-600 hover:border-indigo-400 inline-flex items-center"
                                                                title="Pool-Dienst anlegen"
                                                            >
                                                                <Plus className="w-3 h-3" />
                                                            </button>
                                                        )}
                                                        {shifts.length === 0 && !canWrite && (
                                                            <span className="text-slate-300 text-xs">-</span>
                                                        )}
                                                    </div>
                                                </td>
                                            );
                                        }

                                        const cellShifts = shiftsInCell(dateStr, type.id);
                                        const isMulti = !!type.allows_multiple;
                                        const assignedDoctorId = isMulti ? undefined : getAssignedDoctorId(day, type.id);
                                        const assignedIds = new Set(cellShifts.map(s => s.doctor_id));
                                        const assignedDoctor = doctors.find(d => d.id === assignedDoctorId);
                                        // Gewähltes Zeitfenster des bestehenden Eintrags (Einzelbesetzung).
                                        const assignedDetailLabel = isMulti ? '' : shiftDetailLabel(cellShifts[0]);

                                        // Filter available doctors (exclude absent ones, but keep currently assigned)
                                        const absentIds = absencesByDate[dateStr] || new Set();
                                        // Qualifikationsanforderungen für diesen Arbeitsplatz/Dienst
                                        const wpQuals = type.workplace_id ? (wpQualsByWorkplace[type.workplace_id] || []) : [];
                                        const mandatoryQualIds = wpQuals.filter(wq => wq.is_mandatory && !wq.is_excluded).map(wq => wq.qualification_id);
                                        const preferredQualIds = wpQuals.filter(wq => !wq.is_mandatory && !wq.is_excluded).map(wq => wq.qualification_id);
                                        const discouragedQualIds = wpQuals.filter(wq => wq.is_mandatory && wq.is_excluded).map(wq => wq.qualification_id);
                                        const excludedQualIds = wpQuals.filter(wq => !wq.is_mandatory && wq.is_excluded).map(wq => wq.qualification_id);
                                        const hasQualRequirements = mandatoryQualIds.length > 0 || preferredQualIds.length > 0 || discouragedQualIds.length > 0 || excludedQualIds.length > 0;

                                        // Base filter: all eligible doctors (without discouraged filter)
                                        const baseDoctors = doctors.filter(doc => {
                                            // Always keep the currently assigned doctor(s) in the list
                                            if (assignedIds.has(doc.id)) return true;
                                            
                                            // Exclude roles that are excluded from statistics (e.g. Nicht-Radiologe)
                                            if (statisticsExcludedRoles.includes(doc.role)) return false;
                                            
                                            // Check absence (allow if currently assigned to this slot)
                                            if (absentIds.has(doc.id)) return false;

                                            // NOT-qualifications: exclude doctors who have any excluded qualification ("Nicht")
                                            if (excludedQualIds.length > 0) {
                                                const docQualIds = getDoctorQualIds(doc.id);
                                                if (excludedQualIds.some(qid => docQualIds.includes(qid))) return false;
                                            }

                                            // If workplace has mandatory qualification requirements, enforce them
                                            if (mandatoryQualIds.length > 0) {
                                                const docQualIds = getDoctorQualIds(doc.id);
                                                const hasMandatory = mandatoryQualIds.every(qid => docQualIds.includes(qid));
                                                if (!hasMandatory) return false;
                                            }

                                            return true;
                                        });

                                        // Legacy role restriction ("kann Vordergrunddienst" /
                                        // "kann Hintergrunddienst"). It only applies when the Dienst
                                        // has no qualification rules of its own, and it must never
                                        // empty the picker: an unconfigured capability list or role
                                        // names that do not match the TeamRole names leave the list
                                        // untouched (see filterByDutyRoles).
                                        const roleFilteredDoctors = hasQualRequirements
                                            ? baseDoctors
                                            : filterByDutyRoles(baseDoctors, ALLOWED_ROLES[type.id]);

                                        // "Sollte nicht": Filter out doctors with discouraged qualifications,
                                        // but keep them as fallback if no other doctors are available
                                        let afterDiscouragedFilter;
                                        if (discouragedQualIds.length > 0) {
                                            const nonDiscouraged = roleFilteredDoctors.filter(doc => {
                                                if (assignedIds.has(doc.id)) return true;
                                                const docQualIds = getDoctorQualIds(doc.id);
                                                return !discouragedQualIds.some(qid => docQualIds.includes(qid));
                                            });
                                            // Use non-discouraged list if it has at least one selectable doctor,
                                            // otherwise fall back to full list (with warnings)
                                            const hasNonDiscouragedChoices = nonDiscouraged.some(d => !assignedIds.has(d.id));
                                            afterDiscouragedFilter = hasNonDiscouragedChoices ? nonDiscouraged : roleFilteredDoctors;
                                        } else {
                                            afterDiscouragedFilter = roleFilteredDoctors;
                                        }

                                        // "Sollte": Filter to only doctors with preferred qualifications,
                                        // but keep unqualified as fallback if no qualified are available
                                        let availableDoctors;
                                        if (preferredQualIds.length > 0) {
                                            const withPreferred = afterDiscouragedFilter.filter(doc => {
                                                if (assignedIds.has(doc.id)) return true;
                                                const docQualIds = getDoctorQualIds(doc.id);
                                                return preferredQualIds.every(qid => docQualIds.includes(qid));
                                            });
                                            const hasPreferredChoices = withPreferred.some(d => !assignedIds.has(d.id));
                                            availableDoctors = hasPreferredChoices ? withPreferred : afterDiscouragedFilter;
                                        } else {
                                            availableDoctors = afterDiscouragedFilter;
                                        }

                                        // Sort: preferred ("Sollte") doctors first, discouraged ("Sollte nicht") doctors last
                                        availableDoctors = doctorSortMode !== 'order'
                                            ? sortDoctorsForDisplay(availableDoctors, doctorSortMode, customOrder)
                                            : availableDoctors.sort((a, b) => {
                                                const aQuals = getDoctorQualIds(a.id);
                                                const bQuals = getDoctorQualIds(b.id);

                                                // "Sollte nicht" – doctors WITH discouraged qualifications sort to the bottom
                                                if (discouragedQualIds.length > 0) {
                                                    const aHasDiscouraged = discouragedQualIds.some(qid => aQuals.includes(qid));
                                                    const bHasDiscouraged = discouragedQualIds.some(qid => bQuals.includes(qid));
                                                    if (aHasDiscouraged && !bHasDiscouraged) return 1;
                                                    if (!aHasDiscouraged && bHasDiscouraged) return -1;
                                                }

                                                // "Sollte" – doctors WITH preferred qualifications sort to the top
                                                if (preferredQualIds.length === 0) return 0;
                                                const aHasPreferred = preferredQualIds.every(qid => aQuals.includes(qid));
                                                const bHasPreferred = preferredQualIds.every(qid => bQuals.includes(qid));
                                                if (aHasPreferred && !bHasPreferred) return -1;
                                                if (!aHasPreferred && bHasPreferred) return 1;
                                                return 0;
                                            });

                                        // Wünsche schlagen die Personalreihenfolge: wer genau
                                        // diesen Dienst wünscht, steht oben, wer ihn vermeidet
                                        // oder an dem Tag gar nicht arbeiten will, unten.
                                        // Innerhalb einer Stufe bleibt die Sortierung oben erhalten.
                                        const wishesForDoctorOnDay = (doctorId) => wishes.filter(entry =>
                                            entry.doctor_id === doctorId
                                            && isWishOnDate(entry, dateStr)
                                            && entry.status !== 'rejected'
                                        );
                                        availableDoctors = sortByStaffingWishRank(
                                            availableDoctors,
                                            (doc) => resolveStaffingWishRanking(wishesForDoctorOnDay(doc.id), type.id),
                                        );

                                        // Check if active (for Demos/Konsile with restricted days)
                                        // Default active_days: Mo-Fr [1,2,3,4,5]
                                        let isActive = true;
                                        const activeDays = (type.active_days && type.active_days.length > 0) ? type.active_days : [1, 2, 3, 4, 5];
                                        
                                        // Feiertage verhalten sich wie Sonntag (Index 0)
                                        // An Feiertagen zählt nur, ob Sonntag aktiv ist
                                        if (isPublicHoliday(day)) {
                                            isActive = activeDays.some(d => Number(d) === 0);
                                        } else {
                                            isActive = activeDays.some(d => Number(d) === day.getDay());
                                        }
                                        // Fallback for legacy/static
                                        if (!isActive && type.id === 'Onko-Konsil') {
                                            const setting = demoSettings.find(s => s.name === 'Onko-Konsil');
                                            if (setting && setting.active_days) {
                                                isActive = setting.active_days.includes(day.getDay());
                                            }
                                        }

                                        if (!isActive) {
                                            return (
                                                <td key={type.id} className="px-4 py-1 bg-slate-50/50">
                                                    <div className="h-8 w-full bg-slate-100/50 rounded flex items-center justify-center">
                                                        <span className="text-slate-300 text-xs"></span>
                                                    </div>
                                                </td>
                                            );
                                        }

                                        // Einzelbesetzung zeigt die Person im Auswahlfeld statt in
                                        // einem Chip; der Marker hängt dann am Feld.
                                        const singleAssignedShift = !isMulti && assignedDoctorId
                                            ? cellShifts.find(s => s.doctor_id === assignedDoctorId)
                                            : null;

                                        /** Offene Abwesenheitswünsche dieses Tages als Picker-Vermerk. */
                                        const absenceRequestsForDay = absenceRequestByDoctorForDate(absenceSuggestions, dateStr);

                                        // Offene Dienstwünsche, die genau in diese
                                        // Zelle passen: leer oder Mehrfachbesetzung.
                                        const cellSuggestions = showWishSuggestions
                                            ? suggestionsForServiceCell(suggestionWishes, {
                                                date: dateStr,
                                                position: type.id,
                                                assignedDoctorIds: new Set(cellShifts.map((entry) => entry.doctor_id)),
                                                busyDoctorIds: busyDoctorIdsByDate.get(dateStr) ?? noBusyDoctors,
                                                allowsMultiple: isMulti,
                                                occupancy: cellShifts.length,
                                            })
                                            : [];

                                        return (
                                            <td key={type.id} className="relative px-4 py-1" data-testid={`service-staffing-cell-${dateStr}-${type.id.replace(/\s+/g, '_')}`}>
                                                <PlanReleaseChangeMarker date={dateStr} position={type.id} />
                                                <div className="print:hidden flex flex-wrap items-center gap-1">
                                                    {isMulti && cellShifts.map((shift) => {
                                                        const doc = doctors.find(d => d.id === shift.doctor_id);
                                                        const detailLabel = shiftDetailLabel(shift);
                                                        const deviation = shiftTimeDeviation(shift);
                                                        const color = roleColor(doc?.role);
                                                        // Hover trägt, was der Chip nicht zeigen kann.
                                                        const chipTitle = [
                                                            shiftHoverTitle(type.id, shift),
                                                            // Der Vermerk der Zelle erscheint nur im Hover.
                                                            cellNotes.getNote(shift.doctor_id, dateStr)?.content,
                                                            isReadOnly ? null : 'Rechtsklick: Marker setzen',
                                                        ].filter(Boolean).join('\n');
                                                        return (
                                                            <span
                                                                key={shift.id}
                                                                className="relative inline-flex items-start gap-1 text-xs px-1.5 py-0.5 rounded border max-w-full"
                                                                style={{
                                                                    backgroundColor: color.bg,
                                                                    color: color.text,
                                                                    borderColor: color.bg,
                                                                }}
                                                                title={chipTitle || undefined}
                                                                onContextMenu={isReadOnly ? undefined : (event) => {
                                                                    event.preventDefault();
                                                                    setMarkerMenu({
                                                                        shiftId: shift.id,
                                                                        marker: shift.marker ?? null,
                                                                        doctorId: shift.doctor_id,
                                                                        doctorName: doc ? doc.name : shift.doctor_id,
                                                                        date: dateStr,
                                                                        x: event.clientX,
                                                                        y: event.clientY,
                                                                    });
                                                                }}
                                                            >
                                                                <span className="flex min-w-0 flex-col leading-tight">
                                                                    <span className="truncate">{doc ? doctorDisplayName(doc) : shift.doctor_id}</span>
                                                                    {detailLabel && (
                                                                        <span
                                                                            className={`text-[10px] ${deviation.isDeviation ? 'font-semibold text-red-600 opacity-100' : 'opacity-80'}`}
                                                                            title={deviation.isDeviation ? `Abweichend von ${deviation.standardLabel}` : undefined}
                                                                        >
                                                                            {detailLabel}
                                                                        </span>
                                                                    )}
                                                                </span>
                                                                {!isReadOnly && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleAssignment(day, type.id, 'DELETE', shift.id)}
                                                                        className="opacity-70 hover:opacity-100"
                                                                        title="Entfernen"
                                                                        data-testid={`service-staffing-remove-${shift.id}`}
                                                                    >
                                                                        ×
                                                                    </button>
                                                                )}
                                                                <ShiftMarkerBadge marker={shift.marker} />
                                                            </span>
                                                        );
                                                    })}
                                                    {/* Vorschläge offener Dienstwünsche: gestrichelt, nicht
                                                        Teil der Besetzung. Ein Klick läuft durch dieselbe
                                                        Zuordnung wie jede andere Zuweisung. */}
                                                    {cellSuggestions.map((suggestion) => {
                                                        const suggestedDoctor = doctors.find(d => d.id === suggestion.doctor_id);
                                                        return (
                                                            <WishSuggestionChip
                                                                key={`wish-suggestion-${suggestion.id}`}
                                                                label={suggestedDoctor ? doctorDisplayName(suggestedDoctor) : String(suggestion.doctor_id ?? '')}
                                                                title={describeSuggestion(suggestion, { interactive: !isReadOnly })}
                                                                onClick={isReadOnly ? undefined : () => { void acceptSuggestion(day, type.id, suggestion); }}
                                                                testId={`service-staffing-wish-suggestion-${suggestion.id}`}
                                                            />
                                                        );
                                                    })}
                                                    {/* Once a chip exists, the picker shrinks to a "+" so the cell stays one row high. */}
                                                    {(!isMulti || !isReadOnly || cellShifts.length === 0) && (
                                                        <span
                                                            className={isMulti ? 'contents' : 'relative flex w-full'}
                                                            title={[
                                                                singleAssignedShift ? shiftHoverTitle(type.id, singleAssignedShift) : null,
                                                                singleAssignedShift
                                                                    ? cellNotes.getNote(singleAssignedShift.doctor_id, dateStr)?.content
                                                                    : null,
                                                                singleAssignedShift && !isReadOnly ? 'Rechtsklick: Marker setzen' : null,
                                                            ].filter(Boolean).join('\n') || undefined}
                                                            onContextMenu={singleAssignedShift && !isReadOnly ? (event) => {
                                                                event.preventDefault();
                                                                setMarkerMenu({
                                                                    shiftId: singleAssignedShift.id,
                                                                    marker: singleAssignedShift.marker ?? null,
                                                                    doctorId: singleAssignedShift.doctor_id,
                                                                    doctorName: assignedDoctor ? assignedDoctor.name : singleAssignedShift.doctor_id,
                                                                    date: dateStr,
                                                                    x: event.clientX,
                                                                    y: event.clientY,
                                                                });
                                                            } : undefined}
                                                        >
                                                        <EmployeeSelect
                                                            disabled={isReadOnly}
                                                            value={isMulti ? 'unassigned' : (assignedDoctorId || 'unassigned')}
                                                            onValueChange={(val) => {
                                                                if (isMulti) {
                                                                    handleAssignment(day, type.id, val === UNASSIGNED_SELECTION ? 'DELETE' : val);
                                                                    return;
                                                                }
                                                                // Einzelbesetzung: derselbe Klick entfernt die Person wieder.
                                                                if (resolveSingleSelectAction(val, assignedDoctorId) === 'remove') {
                                                                    handleAssignment(day, type.id, 'DELETE', getAssignedShiftId(day, type.id));
                                                                    return;
                                                                }
                                                                handleAssignment(day, type.id, val);
                                                            }}
                                                            multiple={isMulti}
                                                            selectedValues={isMulti ? [...assignedIds] : undefined}
                                                            onToggleValue={(val) => {
                                                                if (val === 'unassigned') return;
                                                                if (assignedIds.has(val)) {
                                                                    const entry = cellShifts.find(s => s.doctor_id === val);
                                                                    handleAssignment(day, type.id, 'DELETE', entry?.id ?? null);
                                                                } else {
                                                                    handleAssignment(day, type.id, val);
                                                                }
                                                            }}
                                                            compact={isMulti && cellShifts.length > 0}
                                                            placeholder={isMulti ? 'Person hinzufügen...' : '-'}
                                                            searchPlaceholder="Mitarbeiter suchen..."
                                                            emptyText="Keine passenden Mitarbeiter gefunden."
                                                            triggerTestId={`service-staffing-select-${dateStr}-${type.id.replace(/\s+/g, '_')}`}
                                                            optionTestIdPrefix="service-staffing-option-"
                                                            triggerClassName={isMulti && cellShifts.length > 0
                                                                ? 'border-dashed text-slate-400 hover:border-indigo-300 hover:text-indigo-600'
                                                                : `h-8 w-full ${assignedDoctorId ? 'border-indigo-200' : 'text-slate-400'}`}
                                                            // Single occupancy: the field itself shows the
                                                            // person, so it carries the role colour too.
                                                            triggerStyle={!isMulti && assignedDoctor ? (() => {
                                                                const color = roleColor(assignedDoctor.role);
                                                                return { backgroundColor: color.bg, color: color.text, borderColor: color.bg };
                                                            })() : undefined}
                                                            contentClassName="w-[380px]"
                                                            // Nutze den Platz, den das Fenster bietet (Radix
                                                            // liefert die verfügbare Höhe als CSS-Variable),
                                                            // begrenzt auf 70 % der Fensterhöhe.
                                                            listClassName="max-h-[min(70vh,var(--radix-popover-content-available-height,560px))]"
                                                            options={[
                                                                ...(isMulti || !assignedDoctorId ? [] : [{
                                                                    value: UNASSIGNED_SELECTION,
                                                                    label: 'Entfernen',
                                                                    triggerLabel: '-',
                                                                    sortLabel: '',
                                                                    keywords: ['leer', 'nicht zugewiesen', 'entfernen', 'löschen'],
                                                                    itemClassName: 'text-red-600',
                                                                }]),
                                                                ...availableDoctors.map((doc) => {
                                                                    const dateStr = format(day, 'yyyy-MM-dd');
                                                                    // Einordnung nach Wunsch: Treffer oben, Widerspruch unten;
                                                                    // Wünsche zu anderen Diensten anders eingefärbt.
                                                                    const ranking = resolveStaffingWishRanking(
                                                                        wishesForDoctorOnDay(doc.id),
                                                                        type.id,
                                                                    );

                                                                    const docQualIds = getDoctorQualIds(doc.id);
                                                                    const missingPreferred = preferredQualIds.filter((qualificationId) => !docQualIds.includes(qualificationId));
                                                                    const hasPreferredWarning = missingPreferred.length > 0 && !assignedIds.has(doc.id);
                                                                    const missingPreferredNames = missingPreferred.map((qualificationId) => qualificationMap[qualificationId]?.name || '?').join(', ');

                                                                    const hasDiscouragedQual = discouragedQualIds.some((qualificationId) => docQualIds.includes(qualificationId));
                                                                    const hasDiscouragedWarning = hasDiscouragedQual && !assignedIds.has(doc.id);
                                                                    const discouragedNames = discouragedQualIds
                                                                        .filter((qualificationId) => docQualIds.includes(qualificationId))
                                                                        .map((qualificationId) => qualificationMap[qualificationId]?.name || '?')
                                                                        .join(', ');

                                                                    // Offener Abwesenheitswunsch dieser
                                                                    // Person an diesem Tag: nur ein Vermerk,
                                                                    // kein Hindernis für die Einteilung.
                                                                    const absenceRequest = absenceRequestsForDay.get(doc.id);
                                                                    const absenceText = absenceRequest
                                                                        ? describeAbsenceRequestMarker(absenceRequest)
                                                                        : '';

                                                                    const warningText = [
                                                                        absenceText,
                                                                        ranking.label || '',
                                                                        hasPreferredWarning ? `Fehlt: ${missingPreferredNames}` : '',
                                                                        hasDiscouragedWarning ? `Warnung: ${discouragedNames}` : '',
                                                                    ].filter(Boolean).join(' · ');

                                                                    return {
                                                                        value: doc.id,
                                                                        label: doc.name,
                                                                        triggerLabel: doc.id === assignedDoctorId && assignedDetailLabel
                                                                            ? `${doctorDisplayName(doc)} · ${assignedDetailLabel}`
                                                                            : doctorDisplayName(doc),
                                                                        description: warningText || undefined,
                                                                        searchText: [doc.initials, doc.role, warningText].filter(Boolean).join(' '),
                                                                        sortLabel: doc.name,
                                                                        itemClassName: `${ranking.itemClassName} ${ranking.tone === 'none' && (hasPreferredWarning || hasDiscouragedWarning) ? 'text-amber-700' : ''}`.trim(),
                                                                        rank: ranking.rank,
                                                                    };
                                                                }),
                                                            ]}
                                                        />
                                                        {singleAssignedShift && <ShiftMarkerBadge marker={singleAssignedShift.marker} />}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="hidden print:block text-sm">
                                                    {isMulti ? (
                                                        cellShifts.length > 0 ? (
                                                            <span className="font-medium text-slate-900">
                                                                {cellShifts.map((shift) => {
                                                                    const doc = doctors.find(d => d.id === shift.doctor_id);
                                                                    const detailLabel = shiftDetailLabel(shift);
                                                                    const name = doc ? doctorDisplayName(doc) : shift.doctor_id;
                                                                    return `${name}${detailLabel ? ` (${detailLabel})` : ''}`;
                                                                }).join(', ')}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-300">-</span>
                                                        )
                                                    ) : assignedDoctor ? (
                                                        <span className="font-medium text-slate-900">
                                                            {doctorDisplayName(assignedDoctor)}
                                                            {assignedDoctor.initials && <span className="text-slate-500 ml-1">({assignedDoctor.initials})</span>}
                                                            {assignedDetailLabel && <span className="text-slate-500 ml-1">· {assignedDetailLabel}</span>}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-300">-</span>
                                                    )}
                                                </div>
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </TableScrollRegion>
            
            {/* Print Footer */}
            <div className="hidden print:block mt-8 text-xs text-slate-400 text-center">
                Erstellt am {format(new Date(), 'dd.MM.yyyy HH:mm', { locale: de })}
            </div>

            {/* Override Confirm Dialog */}
            <OverrideConfirmDialog
                open={overrideDialog.open}
                onOpenChange={setOverrideDialogOpen}
                blockers={overrideDialog.blockers}
                warnings={overrideDialog.warnings}
                context={overrideDialog.context}
                onConfirm={confirmOverride}
                onCancel={cancelOverride}
            />

            {/* Zeitfenster-Auswahl für Dienste mit mehreren Arbeitszeitfenstern */}
            <TimeslotSelectionDialog
                key={`${timeslotDialog.open ? 'open' : 'closed'}|${timeslotDialog.options.map((option) => option.id).join(',')}`}
                open={timeslotDialog.open}
                onOpenChange={(open) => { if (!open) closeTimeslotDialog(); }}
                description={timeslotDialog.description}
                options={timeslotDialog.options}
                allowCustomEditing={false}
                onApply={handleTimeslotDialogApply}
            />

            {/* Personal staff order ("Individuell") — page level, so the dialog
                survives the view menu closing. */}
            {doctorOrder.dialog}

            {/* Cross-tenant (group/pool) shift editor */}
            <PoolShiftEditDialog
                open={poolEditDialog.open}
                onOpenChange={(open) => setPoolEditDialog((prev) => ({ ...prev, open }))}
                workplace={poolEditDialog.workplace}
                date={poolEditDialog.date}
                shift={poolEditDialog.shift}
                busyEmployeeIds={poolEditDialog.date ? (busyCentralIdsByDate[poolEditDialog.date] || new Set()) : new Set()}
            />

            {/* Emoji marker of one employee chip (right click) */}
            <ShiftMarkerMenu
                open={markerMenu !== null}
                position={markerMenu}
                marker={markerMenu?.marker ?? null}
                onSelect={(marker) => {
                    if (markerMenu?.shiftId) {
                        updateShiftMutation.mutate({ id: markerMenu.shiftId, data: { marker } });
                    }
                }}
                onClose={() => setMarkerMenu(null)}
                onEditNote={markerMenu
                    ? () => { cellNotes.openEditor(markerMenu.doctorId, markerMenu.doctorName, markerMenu.date); }
                    : null}
                noteActionLabel={cellNotes.getNote(markerMenu?.doctorId, markerMenu?.date)
                    ? 'Vermerk bearbeiten…'
                    : 'Vermerk hinzufügen…'}
            />

            {/* Planner note of one employee/day — reached from the chip menu. */}
            <StaffPlanNoteDialog {...cellNotes.dialogProps} />

            {/* Auto-Frei asks before the write; "Abbrechen" writes nothing. */}
            <AutoFreiReplaceDialog {...autoFreiReplace.dialogProps} />
            <WishSuggestionDialog {...wishSuggestionPrompt.dialogProps} />
            <PendingWishDialog {...pendingWishPrompt.dialogProps} />

            <style>{`
                @media print {
                    @page {
                        margin: 1.5cm;
                    }
                    body {
                        print-color-adjust: exact;
                        -webkit-print-color-adjust: exact;
                    }
                    /* Hide sidebar and header elements handled by global layout if they persist */
                    nav, aside, header {
                        display: none !important;
                    }
                    /* Ensure main content takes full width */
                    main {
                        margin: 0 !important;
                        padding: 0 !important;
                        width: 100% !important;
                    }
                    /* Ensure selects are hidden and text shown (handled by utility classes but reinforcing) */
                }
            `}</style>
        </div>
        </PlanReleaseChangesProvider>
    );
}