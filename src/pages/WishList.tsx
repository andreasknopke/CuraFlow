// @ts-nocheck — deferred typing; depends on unconverted components and TanStack Query v5 migration
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient, useQueries } from '@tanstack/react-query';
import { api, db } from "@/api/client";
import { useAuth } from '@/components/AuthProvider';
import { addDays, format, parseISO } from 'date-fns';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import EmployeeSelect from '@/components/staff/EmployeeSelect';
import WishYearView from '@/components/wishlist/WishYearView';
import WishRequestDialog from '@/components/wishlist/WishRequestDialog';
import WishMonthOverview from '@/components/wishlist/WishMonthOverview';
import { useHolidays } from '@/components/useHolidays';
import { trackDbChange } from '@/components/utils/dbTracker';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Calendar as CalendarIcon, Table2 } from 'lucide-react';
import { useTeamRoles } from '@/components/settings/TeamRoleSettings';
import { readDoctorSortMode, sortDoctorsForDisplay } from '@/utils/doctorSorting';
import { isWishOnDate } from '@/utils/wishRange';
import { clampRangeToContract, getTrainingContractInfo, isDateWithinContract } from '@/components/training/trainingContractUtils';
import { resolveWishDefaultPosition } from '@/components/wishlist/wishPreferences';
import { filterWishesByService } from '@/components/wishlist/wishCellResolution';
import { useAllDoctorQualifications, useAllWorkplaceQualifications } from '@/hooks/useQualifications';
import { useIsMobile } from '@/hooks/use-mobile';
import { useViewStateBridge } from '@/hooks/useViewState';
import { filterQualifiedWishServiceTypes } from '@/components/wishlist/wishQualificationFilter';
import { buildSubmissionDiff, describeServiceWindows, formatServiceWindows, getNoServiceWishStatus, getServiceWishStatus, parseApprovalRules, resolveDefaultTimeWindow, resolvePrecheckedPositions, resolveRequestedTimeWindow } from '@/components/wishlist/wishSubmission';
import type { WorkplaceTimeslot } from '@/types';
import type { WishListViewState } from '@/types/viewPreferences';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';
import { resolveWishServiceColor } from '@/utils/scheduleColors';
import { resolveContractWeeklyHours } from '@/components/wishlist/wishlistHours';

const getDateRangeDays = (startDate, endDate) => {
    if (!startDate || !endDate) return [];

    const start = parseISO(startDate);
    const end = parseISO(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
        return [];
    }

    const dates = [];
    for (let current = start; current <= end; current = addDays(current, 1)) {
        dates.push(format(current, 'yyyy-MM-dd'));
    }
    return dates;
};

const buildDailyWishPayload = (wish) => {
    const {
        id: _id,
        date: _date,
        range_start: _rangeStart,
        range_end: _rangeEnd,
        created_date: _createdDate,
        updated_date: _updatedDate,
        ...rest
    } = wish;

    return {
        ...rest,
        range_start: null,
        range_end: null,
        range_enabled: false,
    };
};

export default function WishListPage() {
    const { isAuthenticated, user, can } = useAuth();
  // WishList is editable by all authenticated users, so we override isReadOnly for this page
  const canEdit = isAuthenticated;
  const isAdmin = user?.role === 'admin';
  const canApproveWishes = can('can_approve_wishes');
  
  const [viewDate, setViewDate] = useState(new Date());
  const selectedYear = viewDate.getFullYear();
  const setSelectedYear = (y) => {
      if (typeof y === 'function') {
          setViewDate(prev => new Date(y(prev.getFullYear()), prev.getMonth(), 1));
      } else {
          setViewDate(new Date(y, viewDate.getMonth(), 1));
      }
  };

  const [viewMode, setViewMode] = useState('year'); // 'year' | 'month'
  const { isSchoolHoliday, isPublicHoliday } = useHolidays(selectedYear);
  const [selectedDoctorId, setSelectedDoctorId] = useState(null);
  const [dialogDoctorId, setDialogDoctorId] = useState(null);
  // Ansichtsfilter über dem Kalender. Leer = „Alle anzeigen"; sonst werden
  // nur die Dienstwünsche der gewählten Dienste (samt „Dienst vermeiden")
  // angezeigt.
  const [activeTabs, setActiveTabs] = useState([]);
  const isMobile = useIsMobile();

  // Remember how the user left the Wunschkiste: year/month view, visible
  // period, selected person and the Ansichtsfilter.
  const seedWishlistView = React.useCallback((stored: WishListViewState) => {
      const now = new Date();
      const year = Number.isInteger(stored.year) ? stored.year : now.getFullYear();
      const month = Number.isInteger(stored.month) && stored.month >= 0 && stored.month <= 11
          ? stored.month
          : now.getMonth();
      setViewDate(new Date(year, month, 1));
      if (stored.viewMode === 'year' || stored.viewMode === 'month') {
          setViewMode(stored.viewMode);
      }
      // The month overview is designed as an "all people" grid.
      setSelectedDoctorId(stored.viewMode === 'month' ? '' : (stored.doctorId || null));
      setActiveTabs(Array.isArray(stored.serviceFilters) ? stored.serviceFilters : []);
  }, []);
  const { restored: viewRestored } = useViewStateBridge<WishListViewState>(
      'wishList',
      {
          viewMode: 'year',
          year: new Date().getFullYear(),
          month: new Date().getMonth(),
          doctorId: '',
          serviceFilters: [],
      },
      {
          viewMode,
          year: viewDate.getFullYear(),
          month: viewDate.getMonth(),
          doctorId: selectedDoctorId ?? '',
          serviceFilters: activeTabs,
      },
      seedWishlistView,
  );
  
  const [dialogState, setDialogState] = useState({
    isOpen: false,
    date: null,
    wish: null,
    initialDraft: null,
    rangeWishes: null
  });

  const queryClient = useQueryClient();
    const migratedLegacyWishIdsRef = useRef(new Set());
    const { getQualificationIds: getDoctorQualIds, isLoading: isDoctorQualificationsLoading } = useAllDoctorQualifications();
    const { byWorkplace: workplaceQualificationsByWorkplaceId, isLoading: isWorkplaceQualificationsLoading } = useAllWorkplaceQualifications();

  // Cross-tenant (Verbundsdienst) workplaces accessible to this tenant.
  // Declared up here because the serviceTypes/allServiceTypes memos below
  // depend on crossTenantServiceTypes (must be initialized first to avoid a
  // "Cannot access ... before initialization" TDZ crash).
  const { data: visiblePoolData } = useQuery({
    queryKey: ['pool', 'visible-shifts', selectedYear],
    queryFn: () => api.getVisiblePoolShifts({
      from: `${selectedYear}-01-01`,
      to: `${selectedYear}-12-31`,
    }),
  });

  const crossTenantServiceWorkplaces = React.useMemo(() => {
    const wps = visiblePoolData?.workplaces || [];
    return wps
      .filter((w) => w.category === 'Dienste')
      .sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name));
  }, [visiblePoolData?.workplaces]);

  const crossTenantServiceTypes = React.useMemo(
    () => crossTenantServiceWorkplaces.map((w) => `ct:${w.id}`),
    [crossTenantServiceWorkplaces]
  );

  // Cross-tenant eligibility: shared_workplace_qualification rules live in
  // the master DB. The /eligible-staff endpoint evaluates them across all
  // group tenants (case-insensitive qualification-name matching) and returns
  // the set of central employee IDs that satisfy each workplace's required/
  // excluded rules. We fetch one query per visible cross-tenant workplace —
  // same data source the PoolShiftEditDialog uses for its staff dropdown.
  const eligibilityQueries = useQueries({
    queries: crossTenantServiceWorkplaces.map((w) => ({
      queryKey: ['pool', 'eligible-staff', w.group_id, w.id],
      queryFn: () => api.getWorkplaceEligibleStaff(w.group_id, w.id),
      staleTime: 60 * 1000,
      enabled: crossTenantServiceWorkplaces.length > 0,
    })),
  });

  // Map<sharedWorkplaceId(string), Set<centralEmployeeId(string)>>.
  // While any query is still loading the map is empty — callers MUST treat
  // that as "unknown → show all" to avoid flashing an empty tab bar.
  const crossTenantEligibility = React.useMemo(() => {
    const map = new Map();
    for (let i = 0; i < crossTenantServiceWorkplaces.length; i += 1) {
      const wp = crossTenantServiceWorkplaces[i];
      const data = eligibilityQueries[i]?.data;
      const ids = (data?.staff || []).map((s) => String(s.id));
      map.set(String(wp.id), new Set(ids));
    }
    return map;
  }, [crossTenantServiceWorkplaces, eligibilityQueries]);

  // Fetch Workplaces for Tabs
  const { data: workplaces = [] } = useQuery({
      queryKey: ['workplaces'],
      queryFn: () => db.Workplace.list(null, 1000),
  });

  // Timeslots define a service's standard working-time window(s) (Früh/Spät/…).
  const { data: workplaceTimeslots = [] } = useQuery<WorkplaceTimeslot[]>({
      queryKey: ['workplaceTimeslots'],
      queryFn: () => db.WorkplaceTimeslot.list() as unknown as Promise<WorkplaceTimeslot[]>,
      staleTime: 10 * 60 * 1000,
      refetchOnWindowFocus: false,
  });

  const workplaceTimeslotsByWorkplaceId = React.useMemo(() => {
      const map = new Map();
      for (const ts of workplaceTimeslots) {
          const list = map.get(ts.workplace_id) || [];
          list.push(ts);
          map.set(ts.workplace_id, list);
      }
      for (const [key, list] of map) {
          map.set(key, [...list].sort((a, b) => (a.order || 0) - (b.order || 0)));
      }
      return map;
  }, [workplaceTimeslots]);

  // Zeitfenster eines Dienstes. Mit Datum gelten die an diesem Tag gültigen
  // Fenster (Wochentags-/Feiertagszeiten ersetzen Standard-Fenster mit gleicher
  // Bezeichnung). Ohne Datum werden identische Fenster zusammengefasst.
  const windowsForWorkplaceId = React.useCallback((workplaceId, dateStr = null) => {
      const timeslots = workplaceTimeslotsByWorkplaceId.get(workplaceId) || [];
      const applicable = dateStr
          ? selectTimeslotsForDate(timeslots, dateStr, {
              isHoliday: Boolean(isPublicHoliday(new Date(`${dateStr}T00:00:00`))),
          })
          : timeslots;
      const seen = new Set();
      return applicable
          .filter((ts) => {
              const key = `${String(ts.label ?? '').trim().toLowerCase()}|${ts.start_time}|${ts.end_time}`;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
          })
          .map(ts => ({ label: ts.label, start: ts.start_time, end: ts.end_time }));
  }, [workplaceTimeslotsByWorkplaceId, isPublicHoliday]);

  // Alle Dienstarten (ungefiltert nach Qualifikation) für die Filter-Buttons
  const allServiceTypes = React.useMemo(() => {
      const local = workplaces
          .filter(w => w.category === 'Dienste')
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map((workplace) => workplace.name);
      // Append cross-tenant (Verbundsdienst) tabs after the local ones so the
      // admin month-overview can manage these wishes from the Wunschbox too.
      return [...local, ...crossTenantServiceTypes];
  }, [workplaces, crossTenantServiceTypes]);

  // Farbe je Dienst: die unter „Farben anpassen" gesetzte Arbeitsplatzfarbe,
  // sonst die Palette nach Position. Rot bleibt dem „Kein Dienst"-Wunsch
  // vorbehalten. Dieselben Einträge gelten in allen Planansichten.
  const { data: colorSettings = [] } = useQuery({
      queryKey: ['colorSettings'],
      queryFn: () => db.ColorSetting.list(),
  });

  const serviceColors = React.useMemo(() => {
      const map: Record<string, { bg: string; text: string }> = {};
      workplaces
          .filter((workplace) => workplace.category === 'Dienste')
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .forEach((workplace, index) => {
              map[workplace.name] = resolveWishServiceColor(workplace.name, colorSettings, index);
          });
      crossTenantServiceWorkplaces.forEach((workplace, index) => {
          map[`ct:${workplace.id}`] = resolveWishServiceColor(
              workplace.name,
              colorSettings,
              workplaces.filter((item) => item.category === 'Dienste').length + index,
          );
      });
      return map;
  }, [workplaces, crossTenantServiceWorkplaces, colorSettings]);

  // NOTE: serviceTypes (qualification-filtered) is computed further down,
  // after selectedDoctorCentralEmployeeId is known, because cross-tenant
  // workplaces are also filtered by shared_workplace_qualification rules.
  // The activeTab auto-selection effect that depends on serviceTypes is
  // likewise moved below it to avoid a temporal-dead-zone reference.

  // Beim Wechsel zur Monatsübersicht: "Alle" im Mitarbeiter-Dropdown auswählen
  // Beim Wechsel zurück zur Jahresansicht: vorher ausgewählten Arzt wiederherstellen
  const prevViewModeRef = useRef(viewMode);
  const prevDoctorIdRef = useRef(null);
  React.useEffect(() => {
      const prev = prevViewModeRef.current;
      prevViewModeRef.current = viewMode;

      if (user?.role !== 'admin') return;

      if (viewMode === 'month' && prev === 'year' && selectedDoctorId && selectedDoctorId !== '') {
          // Wechsel von Jahr→Monat: speichere aktuellen Arzt, setze auf "Alle"
          prevDoctorIdRef.current = selectedDoctorId;
          setSelectedDoctorId('');
      } else if (viewMode === 'year' && prev === 'month' && !selectedDoctorId) {
          // Wechsel von Monat→Jahr: setze zurück auf vorher ausgewählten Arzt
          const restoreId = prevDoctorIdRef.current;
          prevDoctorIdRef.current = null;
          if (restoreId && doctors.some(d => d.id === restoreId)) {
              setSelectedDoctorId(restoreId);
          }
      }
  }, [viewMode, user?.role, selectedDoctorId]);

  const saveWishDefaultPosition = async (position) => {
      try {
          await api.updateMe({ data: { wish_default_position: position } });
      } catch (error) {
          console.error('Could not save default wish position', error);
      }
  };

  const handleToggleActiveTab = (position) => {
      const next = activeTabs.includes(position)
          ? activeTabs.filter(p => p !== position)
          : [...activeTabs, position];

      setActiveTabs(next);
      // Beim einzelnen aktiven Dienst als neuen Default merken.
      if (next.length === 1 && next[0] !== user?.wish_default_position) {
          saveWishDefaultPosition(next[0]);
      }
  };

  // Dynamische Rollenprioritäten aus DB laden
  const { rolePriority } = useTeamRoles();

  // Fetch Doctors
  const { data: doctors = [] } = useQuery({
    queryKey: ['doctors'],
    queryFn: () => db.Doctor.list(),
    select: (data) => data.sort((a, b) => {
      const roleDiff = (rolePriority[a.role] ?? 99) - (rolePriority[b.role] ?? 99);
      if (roleDiff !== 0) return roleDiff;
      return (a.order || 0) - (b.order || 0);
    }),
  });

    const doctorsForSelection = React.useMemo(() => {
            return sortDoctorsForDisplay(doctors, readDoctorSortMode(user));
    }, [doctors, user]);

    const doctorSelectOptions = React.useMemo(() => {
        const options = doctorsForSelection.map((doctor) => ({
            value: doctor.id,
            label: doctor.name,
            triggerLabel: doctor.name,
            description: doctor.role || undefined,
            searchText: [doctor.role, doctor.initials].filter(Boolean).join(' '),
            sortLabel: doctor.name,
        }));

        if (user?.role === 'admin') {
            options.unshift({
                value: '',
                label: 'Alle',
                triggerLabel: 'Alle',
                description: 'Alle Mitarbeiter anzeigen',
                searchText: 'alle',
                sortLabel: '',
            });
        }

        return options;
    }, [doctorsForSelection, user?.role]);

    const { data: masterEmployees = [] } = useQuery({
        queryKey: ['master-central-employees-for-wishlist'],
        queryFn: async () => {
            try {
                const result = await api.request('/api/master/employees');
                return result.employees || [];
            } catch {
                return [];
            }
        },
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    // Arbeitszeitmodelle und mandantenweite zentrale Mitarbeiter, um die
    // vertraglichen Wochenstunden auch für Nicht-Admins aufzulösen.
    const { data: workTimeModels = [] } = useQuery({
        queryKey: ['workTimeModels'],
        queryFn: async () => {
            try {
                const res = await api.request('/api/staff/work-time-models') as { models?: unknown[] };
                return res.models || [];
            } catch {
                return [];
            }
        },
        staleTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    const { data: tenantCentralEmployees = [] } = useQuery({
        queryKey: ['tenant-central-employees-for-wishlist'],
        queryFn: async () => {
            try {
                const res = await api.request('/api/staff/central-employees') as { employees?: unknown[] };
                return res.employees || [];
            } catch {
                return [];
            }
        },
        staleTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
    });

    const targetWeeklyHoursByDoctorId = useMemo(() => {
        const modelsById = new Map(workTimeModels.map((model) => [String(model.id), model]));
        const employeesById = new Map(tenantCentralEmployees.map((employee) => [String(employee.id), employee]));
        const result = {};
        doctorsForSelection.forEach((doctor) => {
            const model = doctor.work_time_model_id ? modelsById.get(String(doctor.work_time_model_id)) : null;
            const employee = doctor.central_employee_id
                ? employeesById.get(String(doctor.central_employee_id))
                : null;
            result[doctor.id] = resolveContractWeeklyHours(doctor, model ?? null, employee ?? null);
        });
        return result;
    }, [doctorsForSelection, workTimeModels, tenantCentralEmployees]);

  // Select first doctor by default or user's assigned doctor. Waits for the
  // stored view state, otherwise this effect would overwrite the remembered
  // person with the default on every visit.
  React.useEffect(() => {
    if (!viewRestored) return;
    if (doctorsForSelection.length > 0 && selectedDoctorId === null) {
        if (user && user.role !== 'admin') {
            // Non-admins can ONLY see their assigned doctor
            if (user.doctor_id && doctorsForSelection.some(d => d.id === user.doctor_id)) {
                setSelectedDoctorId(user.doctor_id);
            }
            // No doctor assigned to this non-admin user: selectedDoctorId stays null
        } else if (user) {
            // Admins: prefer user.doctor_id, otherwise use first
            if (user.doctor_id && doctorsForSelection.some(d => d.id === user.doctor_id)) {
                setSelectedDoctorId(user.doctor_id);
            } else {
                setSelectedDoctorId(doctorsForSelection[0].id);
            }
        } else {
            // No user yet, set first doctor
            setSelectedDoctorId(doctorsForSelection[0].id);
        }
    }
  }, [doctorsForSelection, selectedDoctorId, user, viewRestored]);

  // A remembered person may have left the team — fall back to the auto-select.
  React.useEffect(() => {
      if (!selectedDoctorId || selectedDoctorId === '' || doctorsForSelection.length === 0) return;
      if (!doctorsForSelection.some((doctor) => doctor.id === selectedDoctorId)) {
          setSelectedDoctorId(null);
      }
  }, [doctorsForSelection, selectedDoctorId]);

  const selectedDoctor = doctors.find(d => d.id === selectedDoctorId);
  // Doctor the currently open dialog operates on. In the month overview the
  // grid shows all doctors, so clicking a cell must not change
  // selectedDoctorId (that would collapse the overview to one doctor).
  const dialogDoctor = doctors.find(d => d.id === dialogDoctorId);

  const contractInfoByDoctorId = useMemo(() => {
      const employeesById = new Map(masterEmployees.map((employee) => [employee.id, employee]));
      const infoByDoctorId = {};

      doctorsForSelection.forEach((doctor) => {
          const employee = doctor.central_employee_id ? employeesById.get(doctor.central_employee_id) : null;
          const contractInfo = getTrainingContractInfo(employee?.contract_start, employee?.contract_end);

          if (contractInfo) {
              infoByDoctorId[doctor.id] = contractInfo;
          }
      });

      return infoByDoctorId;
  }, [doctorsForSelection, masterEmployees]);

  const getDoctorContractInfo = (doctorId) => contractInfoByDoctorId[doctorId] || null;
  const selectedDoctorContractInfo = selectedDoctor ? getDoctorContractInfo(selectedDoctor.id) : null;
  const dialogDoctorContractInfo = dialogDoctor ? getDoctorContractInfo(dialogDoctor.id) : null;

  // Fetch Wishes
  const { data: allWishes = [] } = useQuery({
    queryKey: ['wishes', selectedYear],
    queryFn: () => db.WishRequest.filter({
       date: { $gte: `${selectedYear}-01-01`, $lte: `${selectedYear}-12-31` }
    }),
  });

  // Cross-tenant workplaces that count as "Dienste" (services). These become
  // extra tabs in the Wunschbox. The tab key is `ct:<shared_workplace_id>` so
  // it cannot collide with any local position name. The display label strips
  // the "Dienst " prefix to match the local-tab rendering.
  const crossTenantWorkplaceByTabKey = React.useMemo(() => {
    const map = new Map();
    for (const w of crossTenantServiceWorkplaces) map.set(`ct:${w.id}`, w);
    return map;
  }, [crossTenantServiceWorkplaces]);

  const crossTenantTabLabel = React.useCallback(
    (tabKey) => {
      if (!tabKey || !tabKey.startsWith('ct:')) return tabKey;
      const wp = crossTenantWorkplaceByTabKey.get(tabKey);
      if (!wp) return tabKey;
      return wp.name.replace(/^Dienst /, '');
    },
    [crossTenantWorkplaceByTabKey]
  );

  const isCrossTenantTab = (tab) => typeof tab === 'string' && tab.startsWith('ct:');

  // Central wishes for the year. Mapped per-doctor to a doctor_id later.
  const { data: centralWishesData = [] } = useQuery({
    queryKey: ['pool', 'central-wishes', selectedYear],
    queryFn: () => api.getGroupCentralWishes({
      from: `${selectedYear}-01-01`,
      to: `${selectedYear}-12-31`,
    }),
    enabled: crossTenantServiceTypes.length > 0,
  });
  const allCentralWishes = centralWishesData?.wishes || [];

  // Fetch Absences (Shifts) for context
  const { data: allShifts = [] } = useQuery({
    queryKey: ['shifts', selectedYear],
    queryFn: () => db.ShiftEntry.filter({
        date: { $gte: `${selectedYear}-01-01`, $lte: `${selectedYear}-12-31` }
    }, null, 5000),
  });

  const doctorWishes = allWishes.filter(w => w.doctor_id === selectedDoctorId);
  const doctorShifts = allShifts.filter(s => s.doctor_id === selectedDoctorId);

  // Merge cross-tenant wishes into the per-doctor wish stream. Each central
  // wish is reshaped to look like a local WishRequest row — same fields the
  // calendar/drag/dialog code already understands (doctor_id, date, position,
  // type, status, reason, etc.). The `position` carries the `ct:<wpId>` tab
  // key so the same `position === activeType` matching in WishMonthOverview
  // applies to cross-tenant wishes unchanged.
  const selectedDoctorCentralEmployeeId = selectedDoctor?.central_employee_id || null;

  // Qualifikationsgefilterte Dienstarten für die Jahresansicht (Einzel-Arzt).
  // Local services use tenant DB qualifications (filterQualifiedWishServiceTypes);
  // cross-tenant services use shared_workplace_qualification rules from the
  // master DB, evaluated by the /eligible-staff endpoint (see
  // crossTenantEligibility). While eligibility is still loading, or when no
  // doctor is selected, all cross-tenant tabs are shown — matching the
  // local filter's "loading → show all" fallback.
  const serviceTypes = React.useMemo(() => {
      const serviceWorkplaces = workplaces
          .filter(w => w.category === 'Dienste')
          .sort((a, b) => (a.order || 0) - (b.order || 0));

      let local;
      if (!selectedDoctorId || isDoctorQualificationsLoading || isWorkplaceQualificationsLoading) {
          local = serviceWorkplaces.map((workplace) => workplace.name);
      } else {
          const doctorQualificationIds = getDoctorQualIds(selectedDoctorId);
          local = filterQualifiedWishServiceTypes(
              serviceWorkplaces,
              doctorQualificationIds,
              workplaceQualificationsByWorkplaceId,
          ).map((workplace) => workplace.name);
      }

      const anyEligibilityLoading = eligibilityQueries.some((q) => q.isLoading);
      let crossTenant = crossTenantServiceTypes;
      if (selectedDoctorCentralEmployeeId && !anyEligibilityLoading) {
          crossTenant = crossTenantServiceTypes.filter((tabKey) => {
              const wpId = tabKey.slice(3); // strip "ct:"
              const eligibleIds = crossTenantEligibility.get(String(wpId));
              // No eligibility data for this workplace → fall back to visible.
              if (!eligibleIds) return true;
              return eligibleIds.has(String(selectedDoctorCentralEmployeeId));
          });
      }
      return [...local, ...crossTenant];
  }, [
      workplaces,
      selectedDoctorId,
      isDoctorQualificationsLoading,
      isWorkplaceQualificationsLoading,
      getDoctorQualIds,
      workplaceQualificationsByWorkplaceId,
      crossTenantServiceTypes,
      selectedDoctorCentralEmployeeId,
      eligibilityQueries,
      crossTenantEligibility,
  ]);

  // Ungültig gewordene Filterwerte (z.B. nach Arztwechsel/Qualifikation)
  // entfernen. Die Vorauswahl bleibt leer, damit „Alle anzeigen" der
  // Standard ist.
  React.useEffect(() => {
      const types = viewMode === 'month' ? allServiceTypes : serviceTypes;
      const validTabs = activeTabs.filter(t => types.includes(t));
      if (validTabs.length !== activeTabs.length) {
          setActiveTabs(validTabs);
      }
  }, [allServiceTypes, serviceTypes, activeTabs, viewMode]);

  // Dienst-Kontext für Wunschdialog und Verbund-Routing. Beim Filter
  // „Alle anzeigen" ist kein Dienst aktiv; dann gilt wie bisher der
  // bevorzugte Dienst des Users.
  const filterTypes = isAdmin && viewMode === 'month' ? allServiceTypes : serviceTypes;
  const defaultWishPosition = resolveWishDefaultPosition(filterTypes, user?.wish_default_position);
  const dialogDefaultPosition = activeTabs[0] || defaultWishPosition;
  const scopedTabs = activeTabs.length > 0
      ? activeTabs
      : (dialogDefaultPosition ? [dialogDefaultPosition] : []);

  const serviceTypeLabel = (type) => (isCrossTenantTab(type)
      ? crossTenantTabLabel(type)
      : String(type).replace(/^Dienst /, ''));

  const mappedDoctorCentralWishes = React.useMemo(() => {
      if (!selectedDoctorCentralEmployeeId) return [];
      return allCentralWishes
          .filter((w) => String(w.employee_id) === String(selectedDoctorCentralEmployeeId))
          .map((w) => ({
              id: w.id,
              _isCentral: true,
              centralId: w.id,
              shared_workplace_id: w.shared_workplace_id,
              doctor_id: selectedDoctorId,
              target_month: w.target_month || null,
              date: w.date,
              start_date: w.start_date || null,
              end_date: w.end_date || null,
              position: w.shared_workplace_id ? `ct:${w.shared_workplace_id}` : (w.position || null),
              type: w.type || 'service',
              status: w.status || 'pending',
              priority: w.priority || 'medium',
              reason: w.reason || null,
              admin_comment: w.admin_comment || null,
              comment: w.comment || null,
              user_viewed: !!w.user_viewed,
              range_start: w.range_start || null,
              range_end: w.range_end || null,
              approved_by: w.approved_by || null,
              approved_date: w.approved_date || null,
          }));
  }, [allCentralWishes, selectedDoctorCentralEmployeeId, selectedDoctorId]);

  const mergedDoctorWishes = useMemo(
      () => [...doctorWishes, ...mappedDoctorCentralWishes],
      [doctorWishes, mappedDoctorCentralWishes]
  );

  // For the month-overview "all doctors" view we need central wishes mapped
  // to every doctor that has a central_employee_id. The result is appended to
  // the local wishes prop. Position is encoded as `ct:<wpId>` like above.
  const mappedAllCentralWishes = React.useMemo(() => {
      if (!allCentralWishes.length) return [];
      const doctorByEmployeeId = new Map();
      for (const d of doctorsForSelection) {
          if (d.central_employee_id) doctorByEmployeeId.set(String(d.central_employee_id), d.id);
      }
      return allCentralWishes
          .map((w) => {
              const doctorId = doctorByEmployeeId.get(String(w.employee_id));
              if (!doctorId) return null;
              return {
                  id: w.id,
                  _isCentral: true,
                  centralId: w.id,
                  shared_workplace_id: w.shared_workplace_id,
                  doctor_id: doctorId,
                  target_month: w.target_month || null,
                  date: w.date,
                  start_date: w.start_date || null,
                  end_date: w.end_date || null,
                  position: w.shared_workplace_id ? `ct:${w.shared_workplace_id}` : (w.position || null),
                  type: w.type || 'service',
                  status: w.status || 'pending',
                  priority: w.priority || 'medium',
                  reason: w.reason || null,
                  admin_comment: w.admin_comment || null,
                  comment: w.comment || null,
                  user_viewed: !!w.user_viewed,
                  range_start: w.range_start || null,
                  range_end: w.range_end || null,
                  approved_by: w.approved_by || null,
                  approved_date: w.approved_date || null,
              };
          })
          .filter(Boolean);
  }, [allCentralWishes, doctorsForSelection]);

  const mergedAllWishes = useMemo(
      () => [...allWishes, ...mappedAllCentralWishes],
      [allWishes, mappedAllCentralWishes]
  );

  useEffect(() => {
      const accessibleDoctorId = user?.doctor_id || null;
      const legacyRangeWishes = allWishes.filter((wish) => {
          if (wish.type !== 'no_service' || !wish.range_start || !wish.range_end) {
              return false;
          }

          if (!isAdmin && accessibleDoctorId && wish.doctor_id !== accessibleDoctorId) {
              return false;
          }

          return !migratedLegacyWishIdsRef.current.has(wish.id);
      });

      if (legacyRangeWishes.length === 0) {
          return undefined;
      }

      let cancelled = false;

      for (const wish of legacyRangeWishes) {
          migratedLegacyWishIdsRef.current.add(wish.id);
      }

      const migrateLegacyRanges = async () => {
          try {
              let migratedCount = 0;

              for (const legacyWish of legacyRangeWishes) {
                  if (cancelled) return;

                  const rangeDates = getDateRangeDays(legacyWish.range_start, legacyWish.range_end);
                  if (rangeDates.length === 0) {
                      continue;
                  }

                  const dailyPayload = buildDailyWishPayload(legacyWish);
                  for (const rangeDate of rangeDates) {
                      const existingDailyWish = allWishes.find((wish) =>
                          wish.id !== legacyWish.id
                          && wish.doctor_id === legacyWish.doctor_id
                          && wish.type === 'no_service'
                          && wish.date === rangeDate
                      );

                      if (!existingDailyWish) {
                          await db.WishRequest.create({
                              ...dailyPayload,
                              date: rangeDate,
                          });
                      }
                  }

                  await db.WishRequest.delete(legacyWish.id);
                  migratedCount += 1;
              }

              if (migratedCount > 0) {
                  trackDbChange();
                  queryClient.invalidateQueries({ queryKey: ['wishes'] });
              }
          } catch (error) {
              legacyRangeWishes.forEach((wish) => migratedLegacyWishIdsRef.current.delete(wish.id));
              console.error('Legacy no-service wish migration failed:', error);
          }
      };

      migrateLegacyRanges();

      return () => {
          cancelled = true;
      };
  }, [allWishes, isAdmin, queryClient, user?.doctor_id]);

  const filteredDoctorWishes = React.useMemo(
      () => filterWishesByService(mergedDoctorWishes, activeTabs),
      [mergedDoctorWishes, activeTabs],
  );

  // Monatsübersicht: derselbe Ansichtsfilter wie in der Jahresansicht.
  const monthWishes = React.useMemo(
      () => filterWishesByService(
          selectedDoctorId ? mergedDoctorWishes : mergedAllWishes,
          activeTabs,
      ),
      [selectedDoctorId, mergedDoctorWishes, mergedAllWishes, activeTabs],
  );

  // Identify days where ANY doctor has a 'service' wish
  const occupiedWishDates = new Set(
      allWishes
        .filter(w => w.type === 'service' || w.type === 'avoid_service')
        .map(w => w.date)
  );

  // Wunsch-Aktionen werden serverseitig protokolliert (P5, Level `plan`,
  // Akteur ueber app_users.id). Ein Logeintrag aus dem Browser heraus waere
  // faelschbar und enthielte Klarnamen und E-Mail-Adressen.

  // Löscht einen lokalen Wunsch inkl. des zugehörigen, automatisch erzeugten
  // Dienstes (falls genehmigt).
  const deleteWishWithShift = async (wish) => {
      if (wish.status === 'approved' && wish.type === 'service') {
          const shifts = await db.ShiftEntry.filter({ 
              date: wish.date, 
              doctor_id: wish.doctor_id 
          });

          // Find shift that matches the wish position (or just the date if user has only one shift usually)
          // To be safe, only delete if position matches or it's marked as auto-generated
          const shift = shifts.find(s => 
              (!wish.position || s.position === wish.position) &&
              (s.note?.includes('Wunsch') || s.note?.includes('genehmigt'))
          );

          if (shift) {
              await db.ShiftEntry.delete(shift.id);
          }
      }
      await db.WishRequest.delete(wish.id);
  };

  // System-Einstellungen für Auto-Approval-Regeln (position_overrides etc.)
  const { data: systemSettings = [] } = useQuery({
      queryKey: ['systemSettings'],
      queryFn: () => db.SystemSetting.list(),
  });
  const approvalRules = parseApprovalRules(systemSettings);
  const autoCreateShiftOnApproval = approvalRules?.auto_create_shift_on_approval === true;

  // Auswählbare Dienste im Dialog (lokale + Verbund-Dienste mit Label).
  // windows tragen das Standard-Arbeitszeitfenster (WorkplaceTimeslot) des
  // zugehörigen Arbeitsplatzes für Vorbelegung und Anzeige im Wunschdialog.
  const dialogPositionOptions = React.useMemo(() => {
      const keys = viewMode === 'month' ? allServiceTypes : serviceTypes;
      const localByName = new Map(workplaces.map(w => [w.name, w]));
      const crossTenantById = new Map(crossTenantServiceWorkplaces.map(w => [String(w.id), w]));
      return keys.map(key => {
          const workplace = isCrossTenantTab(key)
              ? crossTenantById.get(key.slice(3))
              : localByName.get(key);
          return {
              value: key,
              label: isCrossTenantTab(key) ? crossTenantTabLabel(key) : key,
              windows: workplace ? windowsForWorkplaceId(workplace.id) : [],
          };
      });
  }, [viewMode, allServiceTypes, serviceTypes, crossTenantTabLabel, workplaces, crossTenantServiceWorkplaces, windowsForWorkplaceId]);

  // Vorbelegtes Zeitfenster für einen Dienst. Mit Datum gelten nur die an
  // diesem Wochentag gültigen Fenster.
  const defaultWindowForPosition = (position, dateStr = null) => {
      if (!position) return resolveDefaultTimeWindow([], dialogPositionOptions);
      if (!dateStr) return resolveDefaultTimeWindow([position], dialogPositionOptions);

      const option = dialogPositionOptions.find(entry => entry.value === position);
      const workplace = isCrossTenantTab(position)
          ? crossTenantServiceWorkplaces.find(w => String(w.id) === position.slice(3))
          : workplaces.find(w => w.name === position);
      return resolveDefaultTimeWindow([position], [{
          value: position,
          label: option?.label ?? position,
          windows: workplace ? windowsForWorkplaceId(workplace.id, dateStr) : [],
      }]);
  };

  // Standard-Arbeitszeitfenster je lokalem Dienst (für die Anzeige in der
  // Wunschkiste) — der Nutzer sieht so die Erwartungshaltung des Dienstes.
  const serviceWindowsByName = React.useMemo(() => {
      const map = new Map();
      for (const w of workplaces) {
          const windows = windowsForWorkplaceId(w.id);
          if (windows.length > 0) map.set(w.name, windows);
      }
      return map;
  }, [workplaces, windowsForWorkplaceId]);

    const handleDateClick = (date, doctorIdOverride = null, dragDateKeys = null) => {
        const targetDoctorId = doctorIdOverride || selectedDoctorId;
        if (!targetDoctorId || !canEdit) return;
        const targetContractInfo = getDoctorContractInfo(targetDoctorId);

        const dateStr = format(date, 'yyyy-MM-dd');
        // In the month overview the grid shows all doctors, so match against
        // the full wish list (including cross-tenant wishes). The year view
        // only ever shows the selected doctor.
        const relevantDoctorWishes = (viewMode === 'month' ? mergedAllWishes : mergedDoctorWishes)
            .filter(w => w.doctor_id === targetDoctorId);
        const hasExistingWish = relevantDoctorWishes.some(w => isWishOnDate(w, dateStr));

        // Außerhalb der Vertragslaufzeit bleibt das Eintragen gesperrt. Über
        // einen bereits gestellten Wunsch muss aber entschieden werden können:
        // Verträge werden oft erst später verlängert, die Planung läuft schon.
        const canDecideExisting = hasExistingWish && canApproveWishes;
        if (!canDecideExisting && !isDateWithinContract(date, targetContractInfo?.contractStart, targetContractInfo?.contractEnd)) return;

        // Wenn keine qualifizierten Dienst-Typen vorhanden sind, keine neuen Wünsche zulassen
        // (bestehende Wünsche können weiterhin bearbeitet werden)
        if (filterTypes.length === 0 && !hasExistingWish) {
            alert('Für diese Person sind keine qualifizierten Dienste hinterlegt. Es können keine Wünsche eingetragen werden.');
            return;
        }
    
    // Check overlap with absence
        const relevantDoctorShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
        const existingShift = relevantDoctorShifts.find(s => s.date === dateStr);
    const absencePositions = ["Urlaub", "Frei", "Krank", "Dienstreise", "Nicht verfügbar"];
    // Ein bestehender Wunsch (z. B. der zu einem Urlaub gewordene Wunsch, den
    // der Planer ablehnen will) muss trotz Abwesenheit erreichbar bleiben.
    if (!hasExistingWish && existingShift && absencePositions.includes(existingShift.position)) {
        alert(`Am ${format(date, 'dd.MM.yyyy')} ist bereits eine Abwesenheit eingetragen (${existingShift.position}).`);
        return;
    }

        const existingWish = relevantDoctorWishes.find(w => isWishOnDate(w, dateStr));

        // Wenn ein Drag-Range mit mehreren Tagen vorliegt, initialDraft für den Dialog erstellen
        const initialDraftFromDrag = dragDateKeys && dragDateKeys.length > 1
            ? {
                range_enabled: true,
                range_start: dragDateKeys[0],
                range_end: dragDateKeys[dragDateKeys.length - 1],
              }
            : null;

        // Alle Wünsche des Tages bzw. Drag-Ranges sammeln (Löschen + Vorbefüllung)
        const targetDateKeys = dragDateKeys && dragDateKeys.length > 1 ? dragDateKeys : [dateStr];
        const dateWishes = relevantDoctorWishes.filter(w => targetDateKeys.some(key => isWishOnDate(w, key)));

        // Vorbefüllung der Dienst-Auswahl: bestehende Dienstwünsche des Tages,
        // sonst die gefilterten Dienste (bzw. der bevorzugte Dienst bei „Alle
        // anzeigen"). Hat der Tag schon Wünsche, darf kein weiterer Dienst
        // automatisch vorausgewählt werden — sonst sähe ein bereits
        // eingetragener Wunsch beim erneuten Öffnen doppelt belegt aus.
        const precheckedPositions = new Set(
            resolvePrecheckedPositions(dateWishes, scopedTabs, targetDateKeys.length === 1),
        );

        setDialogState({
            isOpen: true,
            date: date,
            wish: existingWish || null,
            initialDraft: {
                ...(initialDraftFromDrag || {}),
                positions: [...precheckedPositions],
            },
            rangeWishes: dateWishes.length > 0 ? dateWishes : null,
        });

        // The dialog must work for the clicked doctor, but in the month
        // overview the grid must stay on "Alle" — otherwise it collapses to
        // the single doctor and no other employee can be edited anymore.
        setDialogDoctorId(targetDoctorId);
        if (targetDoctorId !== selectedDoctorId && viewMode !== 'month') {
            setSelectedDoctorId(targetDoctorId);
        }
  };

  // Helper: Create shift from approved wish
  const createShiftFromWish = async (doctorId, date, position, timeWindow = null) => {
      // Check if shift already exists
      const existing = await db.ShiftEntry.filter({ 
          date: date, 
          doctor_id: doctorId, 
          position: position 
      });
      if (existing.length > 0) return; // Already exists
      
      await db.ShiftEntry.create({
          date: date,
          doctor_id: doctorId,
          position: position,
          note: 'Aus genehmigtem Wunsch',
          ...(timeWindow ? { start_time: timeWindow.start, end_time: timeWindow.end } : {}),
      });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
  };

  // Zentrale (Verbund-)Wünsche: pro gewählter ct:-Position für alle Ziel-Tage.
  // Gespeichert im Master-DB über /api/groups/central-wishes. Kein lokaler
  // Shift wird automatisch erzeugt — Verbund-Dienste werden über den Pool
  // verwaltet.
    const saveCentralServiceWishes = async (dates, positions, formData, wishType = 'service') => {
      const employeeId = dialogDoctor?.central_employee_id;
      if (!employeeId) {
          alert('Dieser Arzt ist noch keiner zentralen Mitarbeiterkennung zugeordnet. Bitte wende dich an die Verwaltung.');
          return;
      }

      const wantedKeys = new Set();
      for (const date of dates) {
          for (const posKey of positions) {
              wantedKeys.add(`${date}|${posKey}`);
          }
      }

      for (const date of dates) {
          for (const posKey of positions) {
              const sharedWorkplaceId = posKey.slice(3); // strip "ct:"
              const existing = allCentralWishes.find(w =>
                  String(w.employee_id) === String(employeeId)
                  && w.date === date
                  && String(w.shared_workplace_id) === String(sharedWorkplaceId)
              );
              const payload = {
                  employee_id: employeeId,
                  shared_workplace_id: sharedWorkplaceId,
                  position: posKey,
                  type: wishType,
                  priority: formData.priority || 'medium',
                  reason: formData.reason || '',
                  status: formData.status || 'pending',
              };
              if (existing) {
                  await api.updateGroupCentralWish(existing.centralId || existing.id, payload);
              } else {
                  await api.createGroupCentralWish(payload);
              }
          }
      }

      // Nicht mehr gewünschte zentrale service-Wünsche der Tage entfernen
      // (Satz-Ersetzung pro Tag über alle gewählten Positionen).
      for (const w of allCentralWishes) {
          if (String(w.employee_id) !== String(employeeId) || !['service', 'avoid_service'].includes(w.type) || !dates.includes(w.date)) continue;
          const key = `${w.date}|ct:${w.shared_workplace_id}`;
          if (!wantedKeys.has(key)) {
              await api.deleteGroupCentralWish(w.centralId || w.id);
          }
      }
  };

  // "Kein Dienst" auf einem Verbunddienst-Tab: globaler zentraler
  // no_service-Wunsch (shared_workplace_id null), wie bisher.
  const saveCentralNoServiceWishes = async (dates, formData) => {
      const employeeId = dialogDoctor?.central_employee_id;
      if (!employeeId) {
          alert('Dieser Arzt ist noch keiner zentralen Mitarbeiterkennung zugeordnet. Bitte wende dich an die Verwaltung.');
          return;
      }

      for (const date of dates) {
          const existing = allCentralWishes.find(w =>
              String(w.employee_id) === String(employeeId)
              && w.type === 'no_service'
              && w.date === date
          );
          const payload = {
              employee_id: employeeId,
              shared_workplace_id: null,
              position: scopedTabs.find(isCrossTenantTab) || null, // ct:key — wie bisher
              type: 'no_service',
              priority: formData.priority || 'medium',
              reason: formData.reason || '',
              status: formData.status || 'pending',
          };
          if (existing) {
              await api.updateGroupCentralWish(existing.centralId || existing.id, payload);
          } else {
              await api.createGroupCentralWish(payload);
          }
      }

      // Bestehende zentrale service-Wünsche der Tage entfernen (Satz-Ersetzung).
      for (const w of allCentralWishes) {
          if (String(w.employee_id) !== String(employeeId) || !['service', 'avoid_service'].includes(w.type) || !dates.includes(w.date)) continue;
          await api.deleteGroupCentralWish(w.centralId || w.id);
      }
  };

  const handleDialogSave = async (formData) => {
      if (!dialogDoctorId) return;

      // Eine Entscheidung über einen bestehenden Wunsch ist auch außerhalb der
      // Vertragslaufzeit möglich; nur neue Einträge bleiben gesperrt.
      const decidingExistingWish = Boolean(dialogState.wish) && canApproveWishes;

      const contractInfo = getDoctorContractInfo(dialogDoctorId);
      if (!decidingExistingWish && !isDateWithinContract(dialogState.date, contractInfo?.contractStart, contractInfo?.contractEnd)) {
          alert('Das gewählte Datum liegt außerhalb der Vertragslaufzeit.');
          return;
      }

      const dateStr = format(dialogState.date, 'yyyy-MM-dd');
      const { positions = [], ...dataToSave } = formData;
      const isRangeMode = dataToSave.range_enabled
          && dataToSave.range_start
          && dataToSave.range_end;

      // Ziel-Tage bestimmen (Einzeltag oder Zeitraum, vertraglich begrenzt).
      let dates;
      if (isRangeMode) {
          const clampedRange = decidingExistingWish ? null : clampRangeToContract(
              parseISO(dataToSave.range_start),
              parseISO(dataToSave.range_end),
              contractInfo?.contractStart,
              contractInfo?.contractEnd,
          );
          if (!decidingExistingWish && !clampedRange) {
              alert('Der ausgewählte Zeitraum liegt vollständig außerhalb der Vertragslaufzeit.');
              return;
          }
          dates = decidingExistingWish
              ? getDateRangeDays(dataToSave.range_start, dataToSave.range_end)
              : getDateRangeDays(
                  format(clampedRange.startDate, 'yyyy-MM-dd'),
                  format(clampedRange.endDate, 'yyyy-MM-dd')
              );
      } else {
          dates = [dateStr];
      }

      if (dataToSave.type === 'no_service') {
          // "Kein Dienst" ist global pro Tag. Nur wenn ausschließlich
          // Verbunddienste im Dienst-Kontext liegen, wird der Wunsch zentral
          // gespeichert; sonst lokal.
          const allActiveCrossTenant = scopedTabs.length > 0 && scopedTabs.every(isCrossTenantTab);
          if (allActiveCrossTenant) {
              await saveCentralNoServiceWishes(dates, dataToSave);
          } else {
              const targets = dates.map(date => ({ date, position: null, type: 'no_service' }));
              await applyLocalDiff(buildLocalDiff(dates, targets), dataToSave);
          }
      } else {
          // Dienstbezogener Wunsch: pro gewählter Position — lokal oder Verbund (ct:).
          const localPositions = positions.filter(p => !isCrossTenantTab(p));
          const centralPositions = positions.filter(p => isCrossTenantTab(p));

          if (localPositions.length > 0) {
              const targets = [];
              for (const date of dates) {
                  for (const position of localPositions) {
                      targets.push({ date, position, type: dataToSave.type });
                  }
              }
              await applyLocalDiff(buildLocalDiff(dates, targets), dataToSave);
          }

          if (centralPositions.length > 0) {
              await saveCentralServiceWishes(dates, centralPositions, dataToSave, dataToSave.type);
          }
      }

      trackDbChange();
      queryClient.invalidateQueries({ queryKey: ['wishes'] });
      queryClient.invalidateQueries({ queryKey: ['pool', 'central-wishes'] });
  };

  // Diff für die lokalen Wünsche des Dialog-Arztes über die Ziel-Tage.
  // Der beim Öffnen angeklickte Wunsch (dialogState.wish) wird als "orphan"
  // behandelt, wenn er nach dem Speichern nicht mehr zum Ziel-Satz gehört.
  const buildLocalDiff = (dates, targets) => {
      const existingLocal = allWishes.filter(w =>
          w.doctor_id === dialogDoctorId
          && dates.includes(w.date)
      );
      const orphanIds = dialogState.wish && !dialogState.wish._isCentral
          ? [dialogState.wish.id]
          : [];
      return buildSubmissionDiff(existingLocal, targets, orphanIds);
  };

  // Wendet den lokalen Diff an: Create/Update/Delete inkl. Auto-Approval-Shift.
  const applyLocalDiff = async (diff, dataToSave) => {
      for (const t of diff.create) {
          const status = isAdmin
              ? (dataToSave.status || 'pending')
              : (t.type === 'no_service'
                  ? getNoServiceWishStatus(approvalRules, isAdmin)
                  : getServiceWishStatus(t.position || '', approvalRules, isAdmin));
          // NULL = Standard-Zeitfenster des Dienstes verwenden.
          const requestedWindow = t.type === 'service'
              ? resolveRequestedTimeWindow(
                  { start: dataToSave.requested_time_window_start, end: dataToSave.requested_time_window_end },
                  defaultWindowForPosition(t.position, t.date),
              )
              : null;
          await db.WishRequest.create({
              doctor_id: dialogDoctorId,
              date: t.date,
              type: t.type,
              position: t.type === 'service' || t.type === 'avoid_service' ? t.position : null,
              status,
              priority: dataToSave.priority || 'medium',
              reason: dataToSave.reason || '',
              admin_comment: isAdmin ? (dataToSave.admin_comment || '') : '',
              requested_time_window_start: requestedWindow?.start ?? null,
              requested_time_window_end: requestedWindow?.end ?? null,
              user_viewed: false,
          });
          if (status === 'approved' && autoCreateShiftOnApproval && t.type === 'service') {
              await createShiftFromWish(dialogDoctorId, t.date, t.position, requestedWindow);
          }
      }

      for (const u of diff.update) {
          const existing = allWishes.find(w => w.id === u.id);
          const prevStatus = existing?.status || 'pending';
          const nextStatus = isAdmin ? (dataToSave.status || prevStatus) : prevStatus;
          const requestedWindow = u.type === 'service'
              ? resolveRequestedTimeWindow(
                  { start: dataToSave.requested_time_window_start, end: dataToSave.requested_time_window_end },
                  defaultWindowForPosition(u.position, u.date),
              )
              : null;
          await db.WishRequest.update(u.id, {
              doctor_id: dialogDoctorId,
              date: u.date,
              type: u.type,
              position: u.type === 'service' || u.type === 'avoid_service' ? u.position : null,
              status: nextStatus,
              priority: dataToSave.priority || 'medium',
              reason: dataToSave.reason || '',
              admin_comment: isAdmin ? (dataToSave.admin_comment || '') : (existing?.admin_comment || ''),
              requested_time_window_start: requestedWindow?.start ?? null,
              requested_time_window_end: requestedWindow?.end ?? null,
              user_viewed: false,
          });
          if (prevStatus !== 'approved' && nextStatus === 'approved' && autoCreateShiftOnApproval && u.type === 'service') {
              await createShiftFromWish(dialogDoctorId, u.date, u.position, requestedWindow);
          }
      }

      for (const d of diff.delete) {
          const w = allWishes.find(x => x.id === d.id);
          if (w) {
              await deleteWishWithShift(w);
          } else {
              await db.WishRequest.delete(d.id);
          }
      }
  };

  const handleDialogDelete = async () => {
      const wishesToDelete = (dialogState.rangeWishes && dialogState.rangeWishes.length > 0)
          ? dialogState.rangeWishes
          : (dialogState.wish ? [dialogState.wish] : []);
      if (wishesToDelete.length === 0) return;

      // Lokale Wünsche (inkl. Shift-Bereinigung) und Verbund-Wünsche getrennt.
      const localWishes = wishesToDelete.filter(w => !w._isCentral);
      const centralWishes = wishesToDelete.filter(w => w._isCentral);

      for (const w of localWishes) {
          await deleteWishWithShift(w);
      }
      for (const w of centralWishes) {
          await api.deleteGroupCentralWish(w.centralId || w.id);
      }

      trackDbChange();
      queryClient.invalidateQueries({ queryKey: ['wishes'] });
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['pool', 'central-wishes'] });
  };

  // Ab vier Diensten (oder auf dem Handy) wird der Filter zum Dropdown, weil
  // die Chips sonst zu viel Platz über dem Kalender belegen.
  const filterInDropdown = isMobile || filterTypes.length > 3;
  const filterSummaryLabel = activeTabs.length === 0
      ? 'Alle anzeigen'
      : activeTabs.length === 1
          ? serviceTypeLabel(activeTabs[0])
          : `${activeTabs.length} Dienste`;
  const filterChipClass = (isActive) => `flex items-center gap-2 rounded-md border px-2.5 py-1.5 cursor-pointer select-none text-sm whitespace-nowrap transition-colors ${
      isActive
          ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
          : 'border-slate-200 bg-surface text-slate-600 hover:bg-slate-50'
  }`;

  return (
    <div className="w-full max-w-none" data-testid="wishlist-page">
      <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Wunschkiste</h1>
          <p className="text-slate-500 mt-1">Dienstwünsche eintragen</p>
        </div>

        <div className="flex items-center gap-4">
            <div className="flex items-center gap-4 bg-surface p-2 rounded-lg shadow-sm border border-slate-200">
               <div className="flex items-center">
                 <Button data-testid="wishlist-year-prev" variant="ghost" size="icon" onClick={() => setSelectedYear(y => y - 1)}>
                     <ChevronLeft className="w-4 h-4" />
                 </Button>
                 <span className="mx-2 font-bold text-lg w-16 text-center" data-testid="wishlist-year-current">{selectedYear}</span>
                 <Button data-testid="wishlist-year-next" variant="ghost" size="icon" onClick={() => setSelectedYear(y => y + 1)}>
                     <ChevronRight className="w-4 h-4" />
                 </Button>
               </div>
               
               <div className="w-px h-8 bg-slate-200 mx-2" />

                {user?.role === 'admin' ? (
                    <EmployeeSelect
                     value={selectedDoctorId || ''}
                     onValueChange={setSelectedDoctorId}
                     options={doctorSelectOptions}
                     placeholder="Person auswählen"
                     searchPlaceholder="Person suchen..."
                     triggerClassName="w-[200px]"
                     triggerTestId="wishlist-doctor-select-trigger"
                     optionTestIdPrefix="wishlist-doctor-option-"
                    />
                ) : (
                   <div className="px-3 font-medium text-slate-700">
                       {selectedDoctor ? selectedDoctor.name : (user?.doctor_id ? 'Person nicht gefunden' : 'Keine Person zugeordnet')}
                   </div>
               )}
            </div>
        </div>
      </div>
      
<div className="flex flex-wrap gap-4 mb-6 items-center text-sm text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-100">
          <span className="font-medium text-slate-700 mr-2">Legende:</span>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-green-100 border border-green-500 rounded shrink-0"></div>
              <span>Dienstwunsch (Farbe = Dienst)</span>
          </div>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-red-100 border border-red-500 rounded shrink-0"></div>
              <span>Kein Dienst</span>
          </div>
          <div className="w-px h-4 bg-slate-300 mx-2 hidden sm:block"></div>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 border-2 border-dotted border-slate-400 rounded shrink-0"></div>
              <span>Ausstehend</span>
          </div>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 border-2 border-solid border-slate-900 rounded shrink-0"></div>
              <span>Genehmigt</span>
          </div>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-slate-100 relative overflow-hidden rounded shrink-0">
                 <div className="absolute inset-0 bg-slate-400/20 rotate-45 transform origin-center scale-150"></div>
              </div>
              <span>Abgelehnt</span>
          </div>
          <div className="w-px h-4 bg-slate-300 mx-2 hidden sm:block"></div>
          <div className="flex items-center gap-2">
              <div className="w-3 h-3 bg-emerald-100 rounded border border-emerald-200 shrink-0"></div>
              <span>Abwesenheit</span>
          </div>
      </div>

      {/* Ansichtsfilter. Standard ist „Alle anzeigen": jeder Wunsch ist
          sichtbar und trägt die Farbe seines Dienstes. Ein ausgewählter Dienst
          blendet die übrigen Dienstwünsche aus — der zugehörige
          „Dienst vermeiden"-Wunsch bleibt sichtbar. */}
      <div className="mb-6 flex flex-wrap items-center gap-2" data-testid="wishlist-service-filter">
          <span className="mr-1 text-sm font-medium text-slate-700">Ansichtsfilter:</span>

          {filterInDropdown ? (
              <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                      <Button
                          variant="outline"
                          size="sm"
                          className="h-8 gap-2"
                          data-testid="wishlist-service-filter-trigger"
                      >
                          {filterSummaryLabel}
                          <ChevronDown className="w-4 h-4 opacity-60" />
                      </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-60">
                      <DropdownMenuCheckboxItem
                          checked={activeTabs.length === 0}
                          onCheckedChange={() => setActiveTabs([])}
                      >
                          Alle anzeigen
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuSeparator />
                      {filterTypes.map((type) => {
                          const serviceColor = serviceColors[type];
                          return (
                              <DropdownMenuCheckboxItem
                                  key={type}
                                  checked={activeTabs.includes(type)}
                                  onCheckedChange={() => handleToggleActiveTab(type)}
                              >
                                  <span className="flex items-center gap-2">
                                      {serviceColor && (
                                          <span
                                              className="h-2.5 w-2.5 shrink-0 rounded-sm"
                                              style={{ backgroundColor: serviceColor.bg }}
                                              aria-hidden="true"
                                          />
                                      )}
                                      {serviceTypeLabel(type)}
                                  </span>
                              </DropdownMenuCheckboxItem>
                          );
                      })}
                  </DropdownMenuContent>
              </DropdownMenu>
          ) : (
              <>
                  <label className={filterChipClass(activeTabs.length === 0)}>
                      <Checkbox
                          checked={activeTabs.length === 0}
                          onCheckedChange={() => setActiveTabs([])}
                          className="h-4 w-4"
                      />
                      Alle anzeigen
                  </label>
                  {filterTypes.map((type) => {
                      const isActive = activeTabs.includes(type);
                      const windows = serviceWindowsByName.get(type);
                      const windowLabel = formatServiceWindows(windows);
                      const serviceColor = serviceColors[type];
                      return (
                          <label
                              key={type}
                              data-testid={`wishlist-service-chip-${type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`}
                              title={describeServiceWindows(windows) || undefined}
                              className={filterChipClass(isActive)}
                          >
                              <Checkbox
                                  checked={isActive}
                                  onCheckedChange={() => handleToggleActiveTab(type)}
                                  className="h-4 w-4"
                              />
                              {serviceColor && (
                                  <span
                                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                                      style={{ backgroundColor: serviceColor.bg }}
                                      aria-hidden="true"
                                      data-testid={`wishlist-service-swatch-${type.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`}
                                  />
                              )}
                              {serviceTypeLabel(type)}
                              {windowLabel && (
                                  <span className={`text-[11px] font-normal ${isActive ? 'text-indigo-400' : 'text-slate-400'}`}>
                                      {windowLabel}
                                  </span>
                              )}
                          </label>
                      );
                  })}
              </>
          )}
      </div>

      {isAdmin ? (
          <Tabs value={viewMode} onValueChange={setViewMode} className="space-y-4">
              <TabsList>
                  <TabsTrigger value="year" className="flex items-center gap-2">
                      <CalendarIcon className="w-4 h-4" />
                      Jahresansicht (Einzeln)
                  </TabsTrigger>
                  <TabsTrigger value="month" className="flex items-center gap-2">
                      <Table2 className="w-4 h-4" />
                      Monatsübersicht (Alle)
                  </TabsTrigger>
              </TabsList>

              <TabsContent value="year" className="mt-0">
                  {selectedDoctor ? (
                     <WishYearView 
                        doctor={selectedDoctor} 
                        year={selectedYear} 
                        wishes={filteredDoctorWishes}
                        shifts={doctorShifts}
                        contractInfo={selectedDoctorContractInfo}
                        occupiedWishDates={occupiedWishDates}
                        onToggle={handleDateClick}
                        isSchoolHoliday={isSchoolHoliday}
                        isPublicHoliday={isPublicHoliday}
                         activeType={activeTabs[0]}
                         workplaces={workplaces}
                         workplaceTimeslots={workplaceTimeslots}
                         serviceColors={serviceColors}
                         targetWeeklyHours={targetWeeklyHoursByDoctorId[selectedDoctor.id] ?? null}
                     />
                  ) : (
                    <div className="text-center py-12 text-slate-500">
                        Bitte wählen Sie eine Person aus.
                    </div>
                  )}
              </TabsContent>

              <TabsContent value="month" className="mt-0">
                  <WishMonthOverview 
                      year={selectedYear}
                      month={viewDate.getMonth()}
                      doctors={selectedDoctorId ? doctors.filter(d => d.id === selectedDoctorId) : doctors}
                      contractInfoByDoctorId={contractInfoByDoctorId}
                      wishes={monthWishes}
                      shifts={selectedDoctorId ? allShifts.filter(s => s.doctor_id === selectedDoctorId) : allShifts}
                      onDateChange={setViewDate}
                      activeTypes={activeTabs}
                      onToggle={(date, docId) => {
                          handleDateClick(date, docId);
                      }}
                      isSchoolHoliday={isSchoolHoliday}
                      isPublicHoliday={isPublicHoliday}
                      workplaces={workplaces}
                      workplaceTimeslots={workplaceTimeslots}
                      serviceColors={serviceColors}
                      targetWeeklyHoursByDoctorId={targetWeeklyHoursByDoctorId}
                  />
              </TabsContent>
          </Tabs>
      ) : (
        // Non-Admin View (Always Year)
        selectedDoctor ? (
             <WishYearView 
                doctor={selectedDoctor} 
                year={selectedYear} 
                wishes={filteredDoctorWishes}
                shifts={doctorShifts}
                contractInfo={selectedDoctorContractInfo}
                occupiedWishDates={occupiedWishDates}
                onToggle={handleDateClick}
                isSchoolHoliday={isSchoolHoliday}
                isPublicHoliday={isPublicHoliday}
                 activeType={activeTabs[0]}
                 workplaces={workplaces}
                 workplaceTimeslots={workplaceTimeslots}
                 serviceColors={serviceColors}
                 targetWeeklyHours={targetWeeklyHoursByDoctorId[selectedDoctor.id] ?? null}
             />
        ) : (
            <div className="text-center py-12 text-slate-500">
                Bitte wählen Sie eine Person aus.
            </div>
        )
      )}

      <WishRequestDialog 
          isOpen={dialogState.isOpen}
          onClose={() => setDialogState({ ...dialogState, isOpen: false, rangeWishes: null })}
          date={dialogState.date}
          wish={dialogState.wish}
          initialDraft={dialogState.initialDraft}
          rangeWishes={dialogState.rangeWishes}
          doctorName={dialogDoctor?.name}
          contractInfo={dialogDoctorContractInfo}
          activePosition={dialogDefaultPosition ?? undefined}
          positions={dialogPositionOptions}
          isReadOnly={!canEdit}
          isAdmin={isAdmin}
          canApprove={canApproveWishes}
          onSave={handleDialogSave}
          onDelete={handleDialogDelete}
      />
    </div>
  );
}
