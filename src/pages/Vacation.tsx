// @ts-nocheck — deferred typing; depends on unconverted components and TanStack Query v5 migration
import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, db } from "@/api/client";
import { useAuth } from '@/components/AuthProvider';
import { format, getYear, startOfYear, endOfYear, eachDayOfInterval, getDaysInMonth, isAfter, startOfDay } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Eraser, RotateCcw, Wand2 } from 'lucide-react';
import { isDoctorAvailable } from '@/components/schedule/staffingUtils';
import { Button } from '@/components/ui/button';
import EmployeeSelect from '@/components/staff/EmployeeSelect';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, Info, Trash2, Plus } from 'lucide-react';
import DoctorYearView from '@/components/vacation/DoctorYearView';
import VacationOverview from '@/components/vacation/VacationOverview';
import AppSettingsDialog from '@/components/settings/AppSettingsDialog';
import TisowareImportDialog from '@/components/vacation/TisowareImportDialog';
import ConflictDialog, { categorizeConflict } from '@/components/vacation/ConflictDialog';
import AbsenceRequestActionDialog from '@/components/vacation/AbsenceRequestActionDialog';
import AbsenceEntryChoiceDialog from '@/components/vacation/AbsenceEntryChoiceDialog';
import type { AbsenceEntryChoice } from '@/components/vacation/AbsenceEntryChoiceDialog';
import WeekdayRecurrenceDialog from '@/components/vacation/WeekdayRecurrenceDialog';
import ExportPrintMenu from '@/components/schedule/ExportPrintMenu';
import { savePlanPdf } from '@/components/schedule/planPdf';
import { downloadExcelFile } from '@/utils/excelDownload';
import { absenceAbbreviation } from '@/utils/shiftAbbreviation';
import { parseAnnualVacationDays, computeVacationBalance, decidePositionsForUrlaubsDays } from '@/components/vacation/vacationBalance';
import { findWithdrawableRequests, isOpenAbsenceRequestStatus, READ_ONLY_ABSENCE_POSITIONS } from '@/components/vacation/absenceRequestUtils';

import { useHolidays } from '@/components/useHolidays';
import { DEFAULT_COLORS } from '@/utils/colorDefaults';
import { deleteShiftsBulk } from '@/utils/bulkDeleteShifts';
import { useTeamRoles } from '@/components/settings/TeamRoleSettings';
import { useSectionConfig } from '@/components/settings/SectionConfigDialog';
import { readDoctorSortMode, sortDoctorsForDisplay } from '@/utils/doctorSorting';
import { clampRangeToContract, getTrainingContractInfo, isDateWithinContract } from '@/components/training/trainingContractUtils';
import { useQualifications, useAllDoctorQualifications } from '@/hooks/useQualifications';
import { getAvailabilityWarnings } from '@/utils/staffingUtils';
import { useViewStateBridge } from '@/hooks/useViewState';
import type { VacationViewState } from '@/types/viewPreferences';

/** Absence types a read-only user may select in the planner. */
const RO_SELECTABLE_TYPES: string[] = [...READ_ONLY_ABSENCE_POSITIONS, 'DELETE'];

/** All absence positions the planner can book (admin mode). */
const ABSENCE_TYPES: string[] = ["Urlaub", "Schichturlaub", "Frei", "Krank", "Dienstreise", "Nicht verfügbar"];

/** 'Urlaub' and 'Schichturlaub' are semantically the same absence type. */
const isSameAbsenceType = (position: string, type: string): boolean =>
  position === type
  || (type === 'Urlaub' && position === 'Schichturlaub')
  || (type === 'Schichturlaub' && position === 'Urlaub');

export default function VacationPage() {
  const { isReadOnly, user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const { getSectionName } = useSectionConfig();
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const { isSchoolHoliday, isPublicHoliday } = useHolidays(selectedYear);
  const [selectedDoctorId, setSelectedDoctorId] = useState(null);
  const [viewMode, setViewMode] = useState('single'); // 'single' | 'overview'
  const [activeType, setActiveType] = useState('Urlaub');
  const [simulationData, setSimulationData] = useState(null); // { newShifts, shiftsToDelete, shiftsToDeleteIds }
  const [showSimulationDialog, setShowSimulationDialog] = useState(false);
  const absencesCaption = getSectionName('Abwesenheiten');
  const availableCaption = getSectionName('Anwesenheiten');

  // Remember year, person, mode and category for this user.
  const seedVacationView = React.useCallback((stored: VacationViewState) => {
      const year = Number.isInteger(stored.year) ? stored.year : new Date().getFullYear();
      setSelectedYear(year);
      if (stored.viewMode === 'single' || stored.viewMode === 'overview') {
          setViewMode(stored.viewMode);
      }
      setSelectedDoctorId(stored.doctorId || null);
      if (stored.category) setActiveType(stored.category);
  }, []);
  const { restored: viewRestored } = useViewStateBridge<VacationViewState>(
      'vacation',
      {
          year: new Date().getFullYear(),
          doctorId: '',
          viewMode: 'single',
          category: 'Urlaub',
      },
      {
          year: selectedYear,
          doctorId: selectedDoctorId ?? '',
          viewMode,
          category: activeType,
      },
      seedVacationView,
  );
  
  const queryClient = useQueryClient();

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

  // Read-Only-User sehen nur ihren eigenen zugeordneten Mitarbeiter
  const visibleDoctors = React.useMemo(() => {
    if (isReadOnly && user?.doctor_id) {
      return doctorsForSelection.filter(d => d.id === user.doctor_id);
    }
    return doctorsForSelection;
  }, [doctorsForSelection, isReadOnly, user?.doctor_id]);

  const doctorSelectOptions = React.useMemo(() => (
    visibleDoctors.map((doctor) => ({
      value: doctor.id,
      label: doctor.name,
      triggerLabel: doctor.name,
      description: doctor.role || undefined,
      searchText: [doctor.role, doctor.initials].filter(Boolean).join(' '),
      sortLabel: doctor.name,
    }))
  ), [visibleDoctors]);

  const { data: masterEmployees = [] } = useQuery({
    queryKey: ['master-central-employees-for-vacation'],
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

  // Central annual vacation entitlement per tenant doctor, keyed by the
  // tenant-local Doctor.id. Tenant-scoped endpoint that does NOT require
  // master-data permission, so every login sees the same Tisoware-synced
  // value (previously users without can_manage_master_data silently fell
  // back to Doctor.vacation_days → 30 while admins saw the correct 31).
  const { data: centralEntitlementsByDoctorId = {} } = useQuery({
    queryKey: ['vacation-entitlements'],
    queryFn: async () => {
      try {
        const result = await api.request('/api/vacation/entitlements');
        return result?.entitlements || {};
      } catch {
        return {};
      }
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Select doctor: prefer user's assigned doctor, otherwise first in list
  // Für Read-Only-User wird automatisch der zugeordnete Arzt gesetzt.
  // Wartet auf den gespeicherten Ansichtszustand, sonst würde dieser Effekt
  // die gemerkte Person bei jedem Besuch überschreiben.
  React.useEffect(() => {
    if (!viewRestored) return;
    if (doctorsForSelection.length > 0 && selectedDoctorId === null) {
      if (user?.doctor_id && doctorsForSelection.some(d => d.id === user.doctor_id)) {
        setSelectedDoctorId(user.doctor_id);
      } else if (!isReadOnly) {
        setSelectedDoctorId(doctorsForSelection[0].id);
      }
    }
  }, [doctorsForSelection, selectedDoctorId, user, isReadOnly, viewRestored]);

  // A remembered person may have left the team — fall back to the auto-select.
  React.useEffect(() => {
    if (!selectedDoctorId || visibleDoctors.length === 0) return;
    if (!visibleDoctors.some((doctor) => doctor.id === selectedDoctorId)) {
      setSelectedDoctorId(null);
    }
  }, [visibleDoctors, selectedDoctorId]);

  const selectedDoctor = doctors.find(d => d.id === selectedDoctorId);

  // Public holiday set for the selected year, deferred as yyyy-MM-dd.
  // Used by the live vacation-balance helper and by the auto-
  // Schichturlaub fallback so weekends/holidays don't consume quota.
  const publicHolidayDates = useMemo(() => {
    const set = new Set();
    const start = startOfYear(new Date(selectedYear, 0, 1));
    const end = endOfYear(new Date(selectedYear, 0, 1));
    for (const d of eachDayOfInterval({ start, end })) {
      if (isPublicHoliday && isPublicHoliday(d)) {
        set.add(format(d, 'yyyy-MM-dd'));
      }
    }
    return set;
  }, [selectedYear, isPublicHoliday]);

  // Schichturlaub-Entitlement for the selected doctor (year-specific, from
  // EmployeeVacationYear via the tenant endpoint). Used by the auto-fallback
  // so quota exhaustion is decided from the same source the balance box uses.
  const { data: selectedShiftEntitlement } = useQuery({
    queryKey: ['shift-vacation-entitlement', selectedYear, selectedDoctorId],
    queryFn: async () => {
      if (!selectedDoctorId) return null;
      try {
        const result = await api.request(
          `/api/vacation/shift-entitlement?year=${selectedYear}&doctorId=${encodeURIComponent(selectedDoctorId)}`
        );
        return result || null;
      } catch {
        return null;
      }
    },
    enabled: Boolean(selectedDoctorId),
    staleTime: 0,
    retry: 0,
  });

  // Schichturlaub markings for the selected doctor. Shares the react-query
  // cache key with DoctorYearView, so both views read the same data. The
  // absence rows themselves stay 'Urlaub'; the marking lives in the
  // ShiftVacationDay side table (see /api/vacation/shift-days).
  const { data: selectedCentralAbsences } = useQuery({
    queryKey: ['central-absences', selectedYear, selectedDoctorId],
    queryFn: async () => {
      if (!selectedDoctorId) return { absences: [], shift_vacation_dates: [] };
      try {
        const result = await api.request(
          `/api/vacation/central-absences?year=${selectedYear}&doctorId=${encodeURIComponent(selectedDoctorId)}`
        );
        return result || { absences: [], shift_vacation_dates: [] };
      } catch {
        return { absences: [], shift_vacation_dates: [] };
      }
    },
    enabled: Boolean(selectedDoctorId),
    staleTime: 0,
    retry: 0,
  });

  const selectedShiftVacationDates = useMemo(
    () => new Set<string>(selectedCentralAbsences?.shift_vacation_dates || []),
    [selectedCentralAbsences]
  );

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

  // Annual vacation entitlement per doctor. Prefer the linked master
  // Employee's `vacation_days_annual` so the overview reflects changes made
  // in the master frontend (e.g. via PayScaleTariff apply-defaults) without
  // waiting for the Doctor row to be resynced. Falls back to the tenant
  // Doctor.vacation_days only when the doctor is not linked, mirroring the
  // single-view logic in DoctorYearView.
  const entitlementByDoctorId = useMemo(() => {
    const employeesById = new Map(masterEmployees.map((employee) => [employee.id, employee]));
    const map = {};

    doctorsForSelection.forEach((doctor) => {
      const employee = doctor.central_employee_id ? employeesById.get(doctor.central_employee_id) : null;
      const tenantCentralValue = centralEntitlementsByDoctorId[doctor.id];
      const centralValue = tenantCentralValue != null
        ? tenantCentralValue
        : employee?.vacation_days_annual;
      const raw = centralValue != null ? centralValue : doctor.vacation_days;
      map[doctor.id] = parseAnnualVacationDays(raw);
    });

    return map;
  }, [doctorsForSelection, masterEmployees, centralEntitlementsByDoctorId]);

  const selectedDoctorContractInfo = selectedDoctor ? contractInfoByDoctorId[selectedDoctor.id] : null;

  const getDoctorContractInfo = (doctorId) => contractInfoByDoctorId[doctorId] || null;

  const isDateEditableForDoctor = (date, doctorId) => {
    const contractInfo = getDoctorContractInfo(doctorId);
    return isDateWithinContract(date, contractInfo?.contractStart, contractInfo?.contractEnd);
  };

  const clampRangeForDoctor = (start, end, doctorId) => {
    const contractInfo = getDoctorContractInfo(doctorId);
    return clampRangeToContract(start, end, contractInfo?.contractStart, contractInfo?.contractEnd);
  };

  // Fetch Shifts for the year (filtering by date range for better performance)
  const { data: allShifts = [] } = useQuery({
    queryKey: ['shifts', selectedYear],
    queryFn: () => db.ShiftEntry.filter({
        date: { $gte: `${selectedYear}-01-01`, $lte: `${selectedYear}-12-31` }
    }, null, 5000),
    staleTime: 30 * 1000,
    keepPreviousData: true,
  });

  // Pool- und Rotations-Dienste (zentrale Datenbank, sichtbar über Gruppen).
  // Diese Einträge existieren NICHT als tenant-eigene ShiftEntry-Zeilen und
  // müssen deshalb separat geladen werden, damit der Planer Konflikte mit
  // Pool-Diensten erkennen kann.
  const { data: poolShiftsData } = useQuery({
    queryKey: ['pool', 'visible-shifts', selectedYear],
    queryFn: () => api.getVisiblePoolShifts({ from: `${selectedYear}-01-01`, to: `${selectedYear}-12-31` }),
    staleTime: 30 * 1000,
    keepPreviousData: true,
  });
  const { data: rotationsData } = useQuery({
    queryKey: ['rotations', 'visible', selectedYear],
    queryFn: () => api.getVisibleRotations({ from: `${selectedYear}-01-01`, to: `${selectedYear}-12-31` }),
    staleTime: 30 * 1000,
    keepPreviousData: true,
  });
  const poolShifts = useMemo(() => poolShiftsData?.shifts ?? [], [poolShiftsData]);
  const rotationAssignments = useMemo(() => rotationsData?.assignments ?? [], [rotationsData]);
  const rotationWorkplaces = useMemo(() => rotationsData?.workplaces ?? [], [rotationsData]);

  /**
   * Pool-/Rotations-Dienste eines Arztes an einem Tag. Zuordnung wie im
   * ScheduleBoard: employee_id ist entweder die zentrale Mitarbeiter-ID
   * (central_employee_id) oder – bei Rotation – die tenant-eigene Doctor-ID.
   * Einträge, die die Verfügbarkeit nicht blockieren (affects_availability
   * === false), zählen nicht als Konflikt.
   */
  const getExternalWorkConflicts = (doctorId, dateStr) => {
    const doctor = doctors.find(d => d.id === doctorId);
    const centralId = doctor?.central_employee_id != null ? String(doctor.central_employee_id) : null;
    const matches = (employeeId) =>
      (centralId && String(employeeId) === centralId) || String(employeeId) === String(doctorId);
    const conflicts = [];
    for (const s of poolShifts) {
      if (String(s.date).slice(0, 10) !== dateStr) continue;
      if (s.affects_availability === false) continue;
      if (!matches(s.employee_id)) continue;
      conflicts.push({
        kind: 'pool',
        id: String(s.id),
        group_id: s.group_id,
        date: dateStr,
        position: s.workplace_name || 'Pool-Dienst',
        canDelete: s.canWrite === true,
      });
    }
    for (const a of rotationAssignments) {
      if (String(a.date).slice(0, 10) !== dateStr) continue;
      const wp = rotationWorkplaces.find(w => String(w.id) === String(a.rotation_workplace_id));
      if (wp?.affects_availability === false) continue;
      if (!matches(a.employee_id)) continue;
      conflicts.push({
        kind: 'rotation',
        id: String(a.id),
        group_id: a.group_id,
        date: dateStr,
        position: a.workplace_name || 'Rotation',
        canDelete: a.canManage === true,
      });
    }
    return conflicts;
  };

  const { data: systemSettings = [] } = useQuery({
    queryKey: ['systemSettings'],
    queryFn: () => db.SystemSetting.list(),
  });

  const { data: colorSettings = [] } = useQuery({
      queryKey: ['colorSettings'],
      queryFn: () => db.ColorSetting.list(),
  });

  const { data: staffingPlanEntries = [] } = useQuery({
      queryKey: ['staffingPlanEntries', selectedYear],
      queryFn: () => db.StaffingPlanEntry.filter({ year: selectedYear }),
  });

  const ABSENCE_PRIORITY = {
      "Nicht verfügbar": 100,
      "Krank": 90,
      "Frei": 80,
      "Urlaub": 70,
      "Dienstreise": 60,
      "DELETE": 0
  };

  const getPriority = (position) => ABSENCE_PRIORITY[position] || 0;

  // SIMULATION MODE: Berechnet Änderungen, führt sie aber NICHT aus
  const handleSyncAbsences = () => {
      const newShifts = [];
      const shiftsToDelete = [];
      const shiftsToDeleteIds = [];

      const startOfYearDate = startOfYear(new Date(selectedYear, 0, 1));
      const endOfYearDate = endOfYear(new Date(selectedYear, 0, 1));
      const days = eachDayOfInterval({ start: startOfYearDate, end: endOfYearDate });

      // Pre-calculate existing shift map
      const existingShiftsMap = new Map();
      allShifts.forEach(s => {
          if (getYear(new Date(s.date)) === selectedYear) {
              existingShiftsMap.set(`${s.doctor_id}_${s.date}`, s);
          }
      });

      doctors.forEach(doc => {
           if (doc.exclude_from_staffing_plan) return;

           days.forEach(day => {
               const dateStr = format(day, 'yyyy-MM-dd');
               const available = isDoctorAvailable(doc, day, staffingPlanEntries);
               
               if (!available) {
                   const existing = existingShiftsMap.get(`${doc.id}_${dateStr}`);
                   const newPriority = getPriority("Nicht verfügbar");
                   
                   // Ermittle den Grund für die Nichtverfügbarkeit
                   let reason = "Unbekannt";
                   if (doc.contract_end_date) {
                       const endDate = new Date(doc.contract_end_date);
                       endDate.setHours(0,0,0,0);
                       const checkDate = new Date(day);
                       checkDate.setHours(0,0,0,0);
                       if (checkDate > endDate) {
                           reason = `Vertragsende (${format(endDate, 'dd.MM.yyyy')})`;
                       }
                   }
                   if (reason === "Unbekannt") {
                       const year = day.getFullYear();
                       const month = day.getMonth() + 1;
                       const entry = staffingPlanEntries.find(e => e.doctor_id === doc.id && e.year === year && e.month === month);
                       const val = entry ? String(entry.value).trim() : (doc.fte !== undefined ? String(doc.fte) : "1.0");
                       if (val === "KO") reason = "Status: KO (Krank ohne Entgelt)";
                       else if (val === "EZ") reason = "Status: EZ (Elternzeit)";
                       else if (val === "MS") reason = "Status: MS (Mutterschutz)";
                       else if (val === "BV") reason = "Status: BV (Beschäftigungsverbot)";
                       else if (val === "OU") reason = "Status: OU (Andere Organisationseinheit)";
                       else {
                           const num = parseFloat(val.replace(',', '.'));
                           if (!isNaN(num) && num <= 0.0001) reason = `FTE: ${val} (0.0)`;
                       }

                       if (entry?.status_start_day || entry?.status_end_day) {
                           const startDay = entry.status_start_day || 1;
                           const endDay = entry.status_end_day || new Date(year, month, 0).getDate();
                           reason += ` (Tag ${startDay}-${endDay})`;
                       }
                   }
                   
                   if (existing) {
                       // Check priority
                       const existingPriority = getPriority(existing.position);
                       if (newPriority > existingPriority) {
                           // Overwrite
                           shiftsToDeleteIds.push(existing.id);
                           shiftsToDelete.push({
                               ...existing,
                               doctorName: doc.name,
                               reason
                           });
                           newShifts.push({
                               date: dateStr,
                               position: "Nicht verfügbar",
                               doctor_id: doc.id,
                               doctorName: doc.name,
                               note: "Aus Stellenplan",
                               reason,
                               replacesExisting: existing.position
                           });
                       }
                   } else {
                       // Create new
                       newShifts.push({
                           date: dateStr,
                           position: "Nicht verfügbar",
                           doctor_id: doc.id,
                           doctorName: doc.name,
                           note: "Aus Stellenplan",
                           reason,
                           replacesExisting: null
                       });
                   }
               }
           });
      });

      // Zeige Simulationsdialog
      setSimulationData({ newShifts, shiftsToDelete, shiftsToDeleteIds });
      setShowSimulationDialog(true);
  };

  // Führt die tatsächlichen Änderungen aus
  const executeSyncAbsences = () => {
      if (!simulationData || simulationData.newShifts.length === 0) return;
      if (bulkCreateShiftMutation.isPending || bulkDeleteShiftMutation.isPending) return; // Prevent double execution
      
      // Schließe Dialog sofort um Doppelklick zu verhindern
      const dataToProcess = { ...simulationData };
      setShowSimulationDialog(false);
      setSimulationData(null);
      
      // Bereite die Daten für die DB vor (ohne die UI-spezifischen Felder)
      const shiftsToCreate = dataToProcess.newShifts.map(({ doctorName, reason, replacesExisting, ...shift }) => shift);
      
      if (dataToProcess.shiftsToDeleteIds.length > 0) {
          bulkDeleteShiftMutation.mutate(dataToProcess.shiftsToDeleteIds, {
              onSuccess: () => {
                  bulkCreateShiftMutation.mutate(shiftsToCreate);
              }
          });
      } else {
          bulkCreateShiftMutation.mutate(shiftsToCreate);
      }
  };

  // Prepare Props for Overview
  const rawVisibleTypes = systemSettings.find(s => s.key === 'overview_visible_types')?.value;
  const visibleTypes = rawVisibleTypes ? JSON.parse(rawVisibleTypes) : ["Urlaub", "Schichturlaub", "Krank", "Frei", "Dienstreise", "Nicht verfügbar"];

  const monthsPerRow = parseInt(systemSettings.find(s => s.key === 'vacation_months_per_row')?.value || '3');

  // ─── Qualifikationsbasierte Verfügbarkeits-Grenzwerte ───
  const { qualificationMap } = useQualifications();
  const { byDoctor: doctorQualByDoctor } = useAllDoctorQualifications();

  const rawThresholds = systemSettings.find(s => s.key === 'availability_thresholds')?.value;
  const availabilityThresholds = useMemo(() => {
    if (rawThresholds) {
      try { return JSON.parse(rawThresholds); } catch { return []; }
    }
    // Migration: alte Schlüssel in neues Format konvertieren
    const oldSpec = systemSettings.find(s => s.key === 'min_present_specialists')?.value;
    const oldAsst = systemSettings.find(s => s.key === 'min_present_assistants')?.value;
    const migrated = [];
    if (oldSpec) {
      const faId = Object.values(qualificationMap).find(q => q.name === 'Facharzt')?.id;
      if (faId) migrated.push({ qualificationId: String(faId), qualificationName: 'Facharzt', min: parseInt(oldSpec) });
    }
    if (oldAsst) {
      const aaId = Object.values(qualificationMap).find(q => q.name === 'Assistenzarzt')?.id;
      if (aaId) migrated.push({ qualificationId: String(aaId), qualificationName: 'Assistenzarzt', min: parseInt(oldAsst) });
    }
    return migrated;
  }, [rawThresholds, systemSettings, qualificationMap]);

  const customColors = React.useMemo(() => {
      const colors = {};
      // Fill absence defaults first
      Object.entries(DEFAULT_COLORS.absences).forEach(([pos, color]) => {
          colors[pos] = { backgroundColor: color.bg, color: color.text };
      });
      // Also include position defaults for backwards compatibility
      Object.entries(DEFAULT_COLORS.positions).forEach(([pos, color]) => {
          if (!colors[pos]) {
              colors[pos] = { backgroundColor: color.bg, color: color.text };
          }
      });
      // Override with DB settings (check 'absence' category first, then 'position' for backwards compat)
      colorSettings.filter(s => s.category === 'absence').forEach(s => {
          colors[s.name] = { backgroundColor: s.bg_color, color: s.text_color };
      });
      colorSettings.filter(s => s.category === 'position').forEach(s => {
          if (!colors[s.name] || !colorSettings.some(cs => cs.name === s.name && cs.category === 'absence')) {
              colors[s.name] = { backgroundColor: s.bg_color, color: s.text_color };
          }
      });
      return colors;
  }, [colorSettings]);

  // Only show absence positions in Vacation module (Schichturlaub added so
  // the planner can book shift-/Sonderurlaub days that count against the
  // separate year-specific entitlement, not against the regular vacation).
  const RO_REQUEST_POSITIONS = ['Urlaub', 'Frei', 'Dienstreise'];
  const absencePositions = isReadOnly
    ? RO_REQUEST_POSITIONS
    : ["Urlaub", "Schichturlaub", "Krank", "Frei", "Dienstreise", "Nicht verfügbar"];

  /**
   * Live balances for a doctor in the selected year, used by the auto-
   * Schichturlaub fallback. Mirrors the math in DoctorYearView so both
   * views agree on "remaining Urlaub" / "remaining Schichturlaub".
   *
   * Returns `{ regular: VacationBalance, shift: VacationBalance|null }`
   * with `null` shift balance when the doctor has no central link / no
   * entitlement row yet (the fallback then simply does nothing).
   */
  const buildVacationBalancesForDoctor = (doctor, relevantShifts) => {
    if (!doctor) return { regular: null, shift: null };
    const annualVacationDays = entitlementByDoctorId[doctor.id] ?? parseAnnualVacationDays(doctor.vacation_days);
    const regular = computeVacationBalance({
      shifts: relevantShifts,
      year: selectedYear,
      annualVacationDays,
      publicHolidayDates,
      tisowareConfirmedOnly: true,
    });
    const shiftDays = selectedShiftEntitlement?.doctorId === doctor.id
      ? (selectedShiftEntitlement.shift_vacation_days ?? 0)
      : 0;
    // Only days marked as Schichturlaub (ShiftVacationDay side table) consume
    // the year-specific entitlement. The regular balance stays annual-only so
    // the fallback correctly detects regular-quota exhaustion.
    const shift = computeVacationBalance({
      shifts: relevantShifts.filter((s) => selectedShiftVacationDates.has(s.date)),
      year: selectedYear,
      annualVacationDays: shiftDays,
      publicHolidayDates,
      tisowareConfirmedOnly: true,
    });
    return { regular, shift };
  };

  /**
   * Decides, for a set of new vacation days the planner is booking for a
   * doctor, which ones should be saved as 'Urlaub' and which as
   * 'Schichturlaub'. See `decidePositionsForUrlaubsDays` for the rule.
   *
   * Übertragener Schichturlaub (carried_over) verfällt am 31.03. und muss
   * in Q1 (Jan–Mär) zuerst verbraucht werden – daher wird
   * `consumeShiftVacationFirstInQ1` aktiviert, wenn der aktuelle
   * `selectedShiftEntitlement` für diesen Arzt carried_over ist.
   *
   * Returns the decision object `{ positions, shiftedToSchichturlaub,
   * regularOvershoot }` or `null` if the fallback can't run (no balances).
   */
  const decidePositionsForDoctor = (doctor, dates, relevantShifts) => {
    const { regular, shift } = buildVacationBalancesForDoctor(doctor, relevantShifts);
    if (!regular) return null;
    const existingByDate = {};
    for (const s of relevantShifts) {
      if (s.position === 'Urlaub' || s.position === 'Schichturlaub') {
        // A day counts as Schichturlaub when it is marked in the side table
        // (or, for legacy rows, still stored with position 'Schichturlaub').
        existingByDate[s.date] = (s.position === 'Schichturlaub' || selectedShiftVacationDates.has(s.date))
          ? 'Schichturlaub'
          : 'Urlaub';
      }
    }
    const isCarriedOver = selectedShiftEntitlement?.doctorId === doctor.id
      && selectedShiftEntitlement?.carried_over === true;
    return decidePositionsForUrlaubsDays({
      newDays: dates,
      regularVacationBalance: regular,
      shiftVacationBalance: shift.total > 0 ? shift : null,
      existingByDate,
      consumeShiftVacationFirstInQ1: isCarriedOver,
    });
  };

  const yearShifts = allShifts.filter(s =>
    s.doctor_id === selectedDoctorId && absencePositions.includes(s.position)
  );

  const overviewShifts = allShifts.filter(s => 
    absencePositions.includes(s.position)
  );

  // ─── On-demand Tisoware refresh ─────────────────────────────────────────
  //
  // The nightly cron imports absences once per day. When the absence module
  // opens (or the displayed employee changes via the dropdown) we refresh
  // ONLY that employee; when the yearly overview opens we refresh ALL tenant
  // employees so the overview is never stale. The endpoint is tenant-scoped
  // and returns `{ skipped: true }` when nothing could be done (no payroll
  // link, cooldown, Tisoware down) — those are ignored silently, the nightly
  // cron remains the safety net.
  const tisowareRefreshMutation = useMutation({
    mutationFn: async (doctorId) => {
      const result = await api.request('/api/vacation/tisoware-refresh', {
        method: 'POST',
        body: doctorId ? { doctorId } : {},
      });
      return result;
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['central-absences'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
      if (result && !result.skipped && (result.imported ?? 0) > 0) {
        toast.success(`Tisoware: ${result.imported} ${absencesCaption} aktualisiert`);
      }
    },
  });

  // Refresh the currently displayed employee when the single view opens or
  // the employee changes via the dropdown.
  React.useEffect(() => {
    if (viewMode !== 'single' || !selectedDoctorId) return;
    tisowareRefreshMutation.mutate(selectedDoctorId);
  }, [viewMode, selectedDoctorId]);

  // Refresh ALL tenant employees when the yearly overview opens.
  React.useEffect(() => {
    if (viewMode !== 'overview') return;
    tisowareRefreshMutation.mutate(null);
  }, [viewMode]);

  const createShiftMutation = useMutation({
    mutationFn: async (data) => {
        return api.checkAndCreate('ShiftEntry', data, { uniqueKeys: ['date', 'doctor_id'] });
    },
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
    onError: (err) => {
        toast.error("Konflikt: " + (err.response?.data?.message || err.message));
        queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    }
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (id) => db.ShiftEntry.delete(id),
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
  });

  const [rangeStart, setRangeStart] = useState(null);
  const [weekdayDialogOpen, setWeekdayDialogOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Conflict Dialog State
  const [conflictDialog, setConflictDialog] = useState({
      open: false,
      conflicts: [],
      doctorName: '',
      pendingAction: null // { type: 'range' | 'single', data: {...} }
  });

  // Entscheidung über einen einzelnen offenen Antrag (Einzelansicht). Die
  // Mehrpersonen-Übersicht bietet sie beim Zellklick an; hier fehlte sie, so
  // dass ein Antrag auf genau einem Tag nur über das Ziehen mehrerer Zellen
  // erreichbar war.
  const [requestActionDialog, setRequestActionDialog] = useState({
      open: false,
      requestId: null,
      date: null,
      position: '',
  });

  // Admins dürfen eine Abwesenheit sowohl als Wunsch einreichen (jemand
  // anderes entscheidet) als auch direkt eintragen. Der Dialog merkt sich den
  // angeklickten Tag bzw. den gezogenen Bereich und führt danach die
  // gewählte Variante aus.
  const [entryChoiceDialog, setEntryChoiceDialog] = useState({
      open: false,
      position: '',
      start: null,
      end: null,
      doctorId: null,
  });

  const bulkCreateShiftMutation = useMutation({
    mutationFn: (data) => db.ShiftEntry.bulkCreate(data),
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
  });

  const bulkDeleteShiftMutation = useMutation({
    mutationFn: async (ids) => {
        // One queued, 429-resilient request for the whole batch.
        await deleteShiftsBulk(ids);
    },
    onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
        queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
  });

  // ─── Schichturlaub-Markierung (ShiftVacationDay) ─────────────────────────
  //
  // Schichturlaub ist KEINE eigene Abwesenheit, sondern eine Markierung auf
  // einem Urlaubstag. Die Abwesenheit selbst bleibt 'Urlaub', damit die
  // Tisoware-Synchronisation sie weiterhin überträgt. Nur der Abwesenheiten-
  // Planer unterscheidet den Tag.
  const markShiftDayMutation = useMutation({
    mutationFn: ({ doctorId, date }) => api.request('/api/vacation/shift-days', {
      method: 'POST',
      body: JSON.stringify({ doctorId, date }),
      headers: { 'Content-Type': 'application/json' },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
    onError: (err) => {
      toast.error('Fehler beim Markieren als Schichturlaub: ' + (err.response?.data?.error || err.message));
    },
  });

  const unmarkShiftDayMutation = useMutation({
    mutationFn: ({ doctorId, date }) => api.request('/api/vacation/shift-days', {
      method: 'DELETE',
      body: JSON.stringify({ doctorId, date }),
      headers: { 'Content-Type': 'application/json' },
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
    onError: (err) => {
      toast.error('Fehler beim Entfernen der Schichturlaub-Markierung: ' + (err.response?.data?.error || err.message));
    },
  });

  // ─── Absence Request (Read-Only → Admin-Approval) ─────────────────────────

  const createAbsenceRequestMutation = useMutation({
    mutationFn: async ({ date, position, reason, doctorId = null }) => {
      const targetDoctorId = doctorId || selectedDoctorId;
      const selectedDoc = doctors.find(d => d.id === targetDoctorId);
      if (!selectedDoc) throw new Error('Kein Mitarbeiter ausgewählt');
      const res = await api.request('/api/absence-requests', {
        method: 'POST',
        body: JSON.stringify({
          doctorId: targetDoctorId,
          date,
          position,
          reason: reason || '',
        }),
        headers: { 'Content-Type': 'application/json' },
      });
      return res;
    },
    onSuccess: () => {
      toast.success('Urlaubsantrag wurde gestellt und wartet auf Genehmigung.');
      queryClient.invalidateQueries({ queryKey: ['absence-requests'] });
    },
    onError: (err) => {
      toast.error('Fehler beim Erstellen des Antrags: ' + (err.response?.data?.error || err.message));
    },
  });

  // ─── Admin approve/delete mutations für Overview ─────────────────────────

  const approveRequestMutation = useMutation({
    mutationFn: async (requestId) => {
      const res = await api.request(`/api/absence-requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'approved', admin_comment: '' }),
        headers: { 'Content-Type': 'application/json' },
      });
      return res;
    },
    onSuccess: () => {
      toast.success('Antrag genehmigt und Urlaub eingetragen.');
      queryClient.invalidateQueries({ queryKey: ['absence-requests'] });
      queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
      queryClient.invalidateQueries({ queryKey: ['central-absences'] });
    },
    onError: (err) => {
      toast.error('Fehler: ' + (err.response?.data?.error || err.message));
    },
  });

  const deleteRequestMutation = useMutation({
    mutationFn: async (requestId) => {
      const res = await api.request(`/api/absence-requests/${requestId}`, {
        method: 'DELETE',
      });
      return res;
    },
    onSuccess: () => {
      toast.success('Antrag gelöscht.');
      queryClient.invalidateQueries({ queryKey: ['absence-requests'] });
    },
    onError: (err) => {
      toast.error('Fehler: ' + (err.response?.data?.error || err.message));
    },
  });

  const rejectRequestMutation = useMutation({
    mutationFn: async (requestId) => {
      const res = await api.request(`/api/absence-requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected', admin_comment: '', user_viewed: false }),
        headers: { 'Content-Type': 'application/json' },
      });
      return res;
    },
    onSuccess: () => {
      toast.success('Antrag abgelehnt.');
      queryClient.invalidateQueries({ queryKey: ['absence-requests'] });
    },
    onError: (err) => {
      toast.error('Fehler: ' + (err.response?.data?.error || err.message));
    },
  });

  // Lade Anträge (Admin: alle des Mandanten, RO: nur eigene — filtered by server)
  const { data: allAbsenceRequests = [] } = useQuery({
    queryKey: ['absence-requests', selectedYear],
    queryFn: async () => {
      try {
        const res = await api.request(`/api/absence-requests?year=${selectedYear}`);
        return res.requests || [];
      } catch {
        return [];
      }
    },
    staleTime: 30 * 1000,
  });

  // Für die Einzelansicht: Anträge nur für den ausgewählten Arzt
  const myAbsenceRequests = useMemo(() => {
    if (isReadOnly) return allAbsenceRequests; // Server filtert bereits
    return allAbsenceRequests.filter(r => String(r.source_tenant_doctor_id) === String(selectedDoctorId));
  }, [allAbsenceRequests, isReadOnly, selectedDoctorId]);

  // Analyze conflicts for a range selection
  const analyzeConflicts = (days, targetDoctorId, newPosition) => {
      const relevantShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
      const conflicts = [];

      days.forEach(d => {
          const dStr = format(d, 'yyyy-MM-dd');
          // Evaluate ALL entries on the day — a stale absence row must not
          // hide a work shift (or pool/rotation assignment) behind it.
          const dayShifts = relevantShifts.filter(s => s.date === dStr);
          const external = getExternalWorkConflicts(targetDoctorId, dStr);
          const hasWork = dayShifts.some(s => !ABSENCE_TYPES.includes(s.position)) || external.length > 0;

          for (const existingShift of dayShifts) {
              if (existingShift.position === newPosition) continue;
              // Urlaub ↔ Schichturlaub are equivalent: no conflict between them.
              if (isSameAbsenceType(existingShift.position, newPosition) && !hasWork) continue;
              conflicts.push({
                  date: dStr,
                  existingShift,
                  newPosition,
                  conflictType: categorizeConflict(newPosition, existingShift.position)
              });
          }
          for (const ext of external) {
              conflicts.push({
                  date: dStr,
                  existingShift: ext,
                  newPosition,
                  conflictType: 'delete_service'
              });
          }
      });

      return conflicts;
  };

  // Execute the actual range mutation
  // Delete pool/rotation assignments (central DB) for the given external
  // conflict descriptors. Non-deletable entries are reported, not retried.
  const deleteExternalConflicts = async (externalConflicts) => {
      const deletable = externalConflicts.filter(e => e.canDelete);
      const blocked = externalConflicts.filter(e => !e.canDelete);
      if (blocked.length > 0) {
          toast.warning(
              `${blocked.length} Pool-/Rotations-Dienst(e) können hier nicht gelöscht werden – bitte im Pool-Planer freigegeben werden.`
          );
      }
      for (const e of deletable) {
          try {
              if (e.kind === 'rotation') {
                  await api.deleteRotationAssignment(String(e.group_id), e.id);
              } else {
                  await api.deleteGroupShift(String(e.group_id), e.id);
              }
          } catch (err) {
              toast.error(`Pool-Dienst konnte nicht gelöscht werden: ${err?.message || err}`);
          }
      }
      if (deletable.length > 0) {
          queryClient.invalidateQueries({ queryKey: ['pool', 'visible-shifts', selectedYear] });
          queryClient.invalidateQueries({ queryKey: ['rotations', 'visible', selectedYear] });
      }
  };

  const executeRangeAction = (days, targetDoctorId, deleteIds, overwriteIds, keepOptionalServices) => {
      const relevantShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
      // External (pool/rotation) ids must never reach the tenant bulk delete.
      const allExternalIds = new Set(
          days.flatMap(d => getExternalWorkConflicts(targetDoctorId, format(d, 'yyyy-MM-dd')).map(e => e.id))
      );
      const shiftsToDeleteIds = [...deleteIds, ...overwriteIds].filter(id => !allExternalIds.has(id));

      // Determine the candidate days first so we can optionally apply the
      // Schichturlaub fallback for 'Urlaub' bookings. Days that will be
      // deleted/overwritten are treated as "free" by the helper, so we
      // exclude any existing shift on those dates when building the
      // snapshot the fallback inspects.
      const candidateDescriptors = [];
      const externalDeletes = [];
      days.forEach(d => {
          const dStr = format(d, 'yyyy-MM-dd');
          // Evaluate ALL entries on the day, plus pool/rotation assignments.
          const dayShifts = relevantShifts.filter(s => s.date === dStr);
          const external = getExternalWorkConflicts(targetDoctorId, dStr);
          const hasWork = dayShifts.some(s => !ABSENCE_TYPES.includes(s.position)) || external.length > 0;
          const externalIdSet = new Set(external.map(e => e.id));
          // Tenant shift ids only — external ids live in the central DB.
          const tenantDeleteIds = shiftsToDeleteIds.filter(id => !externalIdSet.has(id));

          // Collect external conflicts the user agreed to delete.
          for (const ext of external) {
              if (deleteIds.includes(ext.id)) externalDeletes.push(ext);
          }

          // A day is only bookable when every entry on it is either being
          // deleted/overwritten, an equivalent vacation type (with no work
          // conflict present), or a kept optional service.
          const blockers = dayShifts.filter(s => {
              if (tenantDeleteIds.includes(s.id)) return false;
              if (isSameAbsenceType(s.position, activeType) && !hasWork) return false;
              if (keepOptionalServices && categorizeConflict(activeType, s.position) === 'optional') return false;
              return true;
          });
          const externalBlockers = external.filter(e => !deleteIds.includes(e.id));
          if (blockers.length > 0 || externalBlockers.length > 0) return;

          // Skip if the same type already exists and nothing blocked the day
          // (Urlaub ↔ Schichturlaub are equivalent for this check).
          if (!hasWork && dayShifts.some(s => isSameAbsenceType(s.position, activeType))) return;

          candidateDescriptors.push({ dStr });
      });

      // Apply Schichturlaub fallback for Urlaub bookings.
      let positionsByDate = {};
      if (activeType === 'Urlaub' && candidateDescriptors.length > 0) {
          const doctor = doctors.find(d => d.id === targetDoctorId);
          // Exclude any shift that is about to be deleted/overwritten so
          // the helper sees those days as available quota.
          const snapshot = relevantShifts.filter(
              s => !shiftsToDeleteIds.includes(s.id)
          );
          const dates = candidateDescriptors.map(c => c.dStr);
          const decision = decidePositionsForDoctor(doctor, dates, snapshot);
          if (decision) {
              dates.forEach((dStr, idx) => {
                  positionsByDate[dStr] = decision.positions[idx];
              });
              if (decision.shiftedToSchichturlaub > 0) {
                  toast.info(`${decision.shiftedToSchichturlaub} Tag(e) als Schichturlaub gebucht – reguläres Urlaubskontingent erschöpft.`);
              }
              if (decision.regularOvershoot > 0) {
                  toast.warning(`${decision.regularOvershoot} Tag(e) über dem regulären UND Schichturlaub-Kontingent.`);
              }
          }
      }

      const newShifts = candidateDescriptors.map(({ dStr }) => ({
          date: dStr,
          position: positionsByDate[dStr] || activeType,
          doctor_id: targetDoctorId
      }));

      // Execute mutations: external pool deletes first, then tenant deletes,
      // then the new absence rows.
      const runTenantPhase = async () => {
          if (shiftsToDeleteIds.length > 0) {
              await deleteShiftsBulk(shiftsToDeleteIds);
              queryClient.invalidateQueries({ queryKey: ['shifts', selectedYear] });
              queryClient.invalidateQueries({ queryKey: ['central-absences'] });
          }
          if (newShifts.length > 0) bulkCreateShiftMutation.mutate(newShifts);
      };
      if (externalDeletes.length > 0) {
          deleteExternalConflicts(externalDeletes).then(runTenantPhase);
      } else {
          runTenantPhase();
      }
  };

  const handleRangeSelection = (start, end, doctorId = null) => {
      const targetDoctorId = doctorId || selectedDoctorId;
      if (!targetDoctorId) return;

      // ─── Read-Only-Branch: Bereichsantrag ───────────────────────────────
      if (isReadOnly) {
        // Löschen-Modus: eigene (ausstehende/abgelehnte) Anträge im Bereich
        // zurückziehen. Bestätigte Einträge bleiben Admins vorbehalten.
        if (activeType === 'DELETE') {
          const dates = eachDayOfInterval({ start, end }).map(d => format(d, 'yyyy-MM-dd'));
          const deletable = findWithdrawableRequests(myAbsenceRequests, dates);
          if (deletable.length === 0) {
            toast.info('Keine eigenen Anträge im ausgewählten Bereich.');
            return;
          }
          if (!confirm(`${deletable.length} eigene Anträge zurückziehen?`)) return;
          deletable.forEach(r => deleteRequestMutation.mutate(r.id));
          return;
        }
        const RO_POSITIONS: string[] = [...READ_ONLY_ABSENCE_POSITIONS];
        if (!RO_POSITIONS.includes(activeType)) {
          toast.error(`Sie können nur Anträge für ${RO_POSITIONS.join(', ')} stellen.`);
          return;
        }
        const days = eachDayOfInterval({ start, end });
        const futureDays = days.filter(d => isAfter(startOfDay(d), startOfDay(new Date())));
        if (futureDays.length === 0) {
          toast.error('Keine zukünftigen Daten im ausgewählten Bereich.');
          return;
        }
        // Prüfen auf Konflikte (bereits existierende Einträge/Anträge)
        const relevantShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
        const conflictingDates = futureDays.filter(d => {
          const dStr = format(d, 'yyyy-MM-dd');
          return relevantShifts.some(s => s.date === dStr)
            || myAbsenceRequests.some(r => r.date === dStr && isOpenAbsenceRequestStatus(r.status));
        });
        if (conflictingDates.length > 0) {
          const conflictStr = conflictingDates.map(d => format(d, 'dd.MM.')).join(', ');
          toast.error(`Konflikte an: ${conflictStr}. Bitte einzeln beantragen.`);
          return;
        }
        if (!confirm(`${futureDays.length} Tag(e) als ${activeType} beantragen?`)) return;
        futureDays.forEach(d => {
          const dStr = format(d, 'yyyy-MM-dd');
          createAbsenceRequestMutation.mutate({ date: dStr, position: activeType, reason: '' });
        });
        return;
      }

      const clampedRange = clampRangeForDoctor(start, end, targetDoctorId);
      if (!clampedRange) return;

      const days = eachDayOfInterval({ start: clampedRange.startDate, end: clampedRange.endDate });
      
      // Handle DELETE mode - no conflict check needed
      if (activeType === 'DELETE') {
          const relevantShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
          const shiftsToDeleteIds = days
              .map(d => relevantShifts.find(s => s.date === format(d, 'yyyy-MM-dd')))
              .filter(Boolean)
              .map(s => s.id);
          
          if (shiftsToDeleteIds.length > 0) {
              bulkDeleteShiftMutation.mutate(shiftsToDeleteIds);
          }
          return;
      }
      
      // Analyze conflicts
      const conflicts = analyzeConflicts(days, targetDoctorId, activeType);
      const doctor = doctors.find(d => d.id === targetDoctorId);
      
      // If there are conflicts, show dialog
      if (conflicts.length > 0) {
          setConflictDialog({
              open: true,
              conflicts,
              doctorName: doctor?.name || 'Unbekannt',
              pendingAction: {
                  type: 'range',
                  data: { days, targetDoctorId }
              }
          });
          return;
      }
      
      // No conflicts - execute directly
      // Build the candidate list first, then optionally apply the
      // Schichturlaub fallback when booking 'Urlaub'.
      const candidateDays = days.map(d => format(d, 'yyyy-MM-dd')).filter(dStr => {
          const existing = allShifts.find(x => x.doctor_id === targetDoctorId && x.date === dStr);
          // Treat Urlaub ↔ Schichturlaub as equivalent for the purpose of
          // not creating duplicate vacation entries.
          if (!existing) return true;
          if (existing.position === activeType) return false;
          if (activeType === 'Urlaub' && existing.position === 'Schichturlaub') return false;
          if (activeType === 'Schichturlaub' && existing.position === 'Urlaub') return false;
          return true;
      });
      
      if (candidateDays.length === 0) return;

      let newShifts;
      let shiftTaggedDates = [];
      if (activeType === 'Urlaub') {
          const doctor = doctors.find(d => d.id === targetDoctorId);
          const relevantShifts = allShifts.filter(s => s.doctor_id === targetDoctorId);
          const decision = decidePositionsForDoctor(doctor, candidateDays, relevantShifts);
          // The absence is always stored as 'Urlaub'; days the fallback assigns
          // to Schichturlaub are additionally marked in the side table.
          newShifts = candidateDays.map((dStr, idx) => {
              if (decision && decision.positions[idx] === 'Schichturlaub') shiftTaggedDates.push(dStr);
              return { date: dStr, position: 'Urlaub', doctor_id: targetDoctorId };
          });
          if (decision && decision.shiftedToSchichturlaub > 0) {
              toast.info(`${decision.shiftedToSchichturlaub} Tag(e) als Schichturlaub gebucht – reguläres Urlaubskontingent erschöpft.`);
          }
          if (decision && decision.regularOvershoot > 0) {
              toast.warning(`${decision.regularOvershoot} Tag(e) über dem regulären UND Schichturlaub-Kontingent.`);
          }
      } else {
          newShifts = candidateDays.map((dStr) => ({
              date: dStr,
              position: activeType,
              doctor_id: targetDoctorId
          }));
      }
      
      if (newShifts.length > 0) {
          bulkCreateShiftMutation.mutate(newShifts, {
              onSuccess: () => {
                  shiftTaggedDates.forEach(d => markShiftDayMutation.mutate({ doctorId: targetDoctorId, date: d }));
              },
          });
      }
  };
  
  // Punkte, die ein Admin sowohl als Wunsch einreichen als auch direkt
  // eintragen darf (dieselbe Liste, die Read-Only-User beantragen dürfen).
  const isWishableAbsence = (position) => (READ_ONLY_ABSENCE_POSITIONS as readonly string[]).includes(position);

  const openEntryChoice = (position, start, end, doctorId) => {
      setEntryChoiceDialog({ open: true, position, start, end, doctorId });
  };

  const handleEntryChoice = (choice: AbsenceEntryChoice) => {
      const { position, start, end, doctorId } = entryChoiceDialog;
      setEntryChoiceDialog({ open: false, position: '', start: null, end: null, doctorId: null });
      if (!start || !doctorId) return;

      if (choice === 'wish') {
          const dates = eachDayOfInterval({ start, end: end || start })
              .map(d => format(d, 'yyyy-MM-dd'));
          dates.forEach(date => {
              createAbsenceRequestMutation.mutate({ date, position, reason: '', doctorId });
          });
          return;
      }

      // Direkt eintragen: dieselben Wege wie ein normaler Klick bzw. Drag.
      if (end && format(start, 'yyyy-MM-dd') !== format(end, 'yyyy-MM-dd')) {
          handleRangeSelection(start, end, doctorId);
      } else {
          handleToggleShift(start, null, doctorId);
      }
  };

  // Einzelansicht: ein Klick auf einen Tag mit offenem Antrag entscheidet den
  // Antrag, statt eine Abwesenheit anzulegen. Greift auch außerhalb der
  // Vertragslaufzeit — dort ist nur das Neueintragen gesperrt.
  const handleYearDayClick = (date, currentStatus, event) => {
      const targetDoctorId = selectedDoctorId;
      if (!targetDoctorId) return;

      if (!isReadOnly && isAdmin) {
          const dateStr = format(date, 'yyyy-MM-dd');
          const request = myAbsenceRequests.find(r => r.date === dateStr && isOpenAbsenceRequestStatus(r.status));
          if (request && !currentStatus) {
              setRequestActionDialog({
                  open: true,
                  requestId: request.id,
                  date,
                  position: request.position,
              });
              return;
          }

          // Neue Abwesenheit: Wunsch oder Direkteintrag? Nicht beim Abwählen
          // eines bestehenden Eintrags und nicht im Löschen-Modus.
          const isTogglingOff = Boolean(currentStatus) && currentStatus === activeType;
          if (isWishableAbsence(activeType) && !isTogglingOff) {
              openEntryChoice(activeType, date, date, targetDoctorId);
              return;
          }
      }

      handleToggleShift(date, currentStatus, targetDoctorId, event);
  };

  // Dieselbe Wahl für einen gezogenen Bereich.
  const handleYearRangeSelect = (start, end, doctorId = null) => {
      const targetDoctorId = doctorId || selectedDoctorId;
      if (!targetDoctorId) return;

      if (!isReadOnly && isAdmin && isWishableAbsence(activeType)) {
          openEntryChoice(activeType, start, end, targetDoctorId);
          return;
      }

      handleRangeSelection(start, end, targetDoctorId);
  };

  // Handle conflict dialog confirmation
  const handleConflictConfirm = ({ proceed, keepOptionalServices, deleteIds, overwriteIds }) => {
      if (!proceed || !conflictDialog.pendingAction) return;
      
      const { type, data } = conflictDialog.pendingAction;
      
      if (type === 'range') {
          executeRangeAction(data.days, data.targetDoctorId, deleteIds, overwriteIds, keepOptionalServices);
      } else if (type === 'single') {
          // Single click: delete existing (tenant + pool/rotation) + create new
          const tenantShifts = data.existingShifts.filter(s => !s.kind);
          const externalConflicts = data.externalConflicts || [];
          const idsToDelete = tenantShifts.map(s => s.id);
          const proceedTenantPhase = () => {
              if (idsToDelete.length > 0) {
                  bulkDeleteShiftMutation.mutate(idsToDelete, {
                      onSuccess: () => {
                          createShiftMutation.mutate({
                              date: data.dateStr,
                              position: data.activeType,
                              doctor_id: data.targetDoctorId
                          });
                      }
                  });
              } else {
                  createShiftMutation.mutate({
                      date: data.dateStr,
                      position: data.activeType,
                      doctor_id: data.targetDoctorId
                  });
              }
          };
          if (externalConflicts.length > 0) {
              deleteExternalConflicts(externalConflicts).then(proceedTenantPhase);
          } else {
              proceedTenantPhase();
          }
      }
      
      setConflictDialog({ open: false, conflicts: [], doctorName: '', pendingAction: null });
  };

  const handleToggleShift = (date, currentStatus, doctorId = null, event) => {
    const targetDoctorId = doctorId || selectedDoctorId;
    if (!targetDoctorId) return;
    const dateStr = format(date, 'yyyy-MM-dd');

    // ─── Read-Only-Branch: Antrag statt Direkteintrag ─────────────────────
    if (isReadOnly) {
      // Löschen-Modus: eigenen (ausstehenden/abgelehnten) Antrag zurückziehen.
      // Bestätigte Einträge bleiben Admins vorbehalten.
      if (activeType === 'DELETE') {
        const [deletable] = findWithdrawableRequests(myAbsenceRequests, [dateStr]);
        if (deletable) {
          if (!confirm(`Antrag (${deletable.position}) für den ${dateStr} zurückziehen?`)) return;
          deleteRequestMutation.mutate(deletable.id);
          return;
        }
        const relevantShifts = doctorId ? allShifts.filter(s => s.doctor_id === targetDoctorId) : yearShifts;
        if (relevantShifts.some(s => s.date === dateStr)) {
          toast.info('Bestätigte Einträge können nur Admins löschen.');
        } else {
          toast.info('Für diesen Tag existiert kein eigener Antrag.');
        }
        return;
      }
      // Nur Zukunftstermine
      if (!isAfter(startOfDay(date), startOfDay(new Date()))) {
        toast.error('Sie können nur Anträge für zukünftige Daten stellen.');
        return;
      }
      // Nur erlaubte Positionen
      const RO_POSITIONS: string[] = [...READ_ONLY_ABSENCE_POSITIONS];
      if (!RO_POSITIONS.includes(activeType)) {
        toast.error(`Sie können nur Anträge für ${RO_POSITIONS.join(', ')} stellen.`);
        return;
      }
      // Prüfen ob bereits ein Eintrag existiert
      const relevantShifts = doctorId ? allShifts.filter(s => s.doctor_id === targetDoctorId) : yearShifts;
      const existing = relevantShifts.find(s => s.date === dateStr);
      if (existing) {
        toast.info('Für diesen Tag existiert bereits ein Eintrag. Bitte wenden Sie sich an einen Admin.');
        return;
      }
      // Prüfen ob bereits ein Antrag für dieses Datum existiert → Toggle-Off:
      // Ein Klick auf einen Tag mit ausstehendem Antrag löscht diesen wieder
      // (der User-Modus hat keinen separaten Lösch-Modus; der Antrag-Punkt ist
      // so wieder entfernbar).
      const existingRequest = myAbsenceRequests.find(r => r.date === dateStr && isOpenAbsenceRequestStatus(r.status));
      if (existingRequest) {
        if (!confirm(`Ausstehenden Antrag (${existingRequest.position}) für den ${dateStr} zurückziehen?`)) return;
        deleteRequestMutation.mutate(existingRequest.id);
        return;
      }
      // Bestätigungsdialog
      if (!confirm(`${activeType} für den ${dateStr} beantragen?`)) return;
      createAbsenceRequestMutation.mutate({ date: dateStr, position: activeType, reason: '' });
      return;
    }

    if (!isDateEditableForDoctor(date, targetDoctorId)) return;

    const relevantShifts = doctorId ? allShifts.filter(s => s.doctor_id === targetDoctorId) : yearShifts;

    // Check for CTRL key range selection (Optional now with drag)
    if (event && (event.ctrlKey || event.metaKey)) {
        if (!rangeStart) {
            setRangeStart(date);
            return; // Wait for second click
        } else {
            // Range selection complete
            handleRangeSelection(rangeStart, date, targetDoctorId);
            setRangeStart(null);
            return;
        }
    }

    // Normal toggle (no CTRL)
    setRangeStart(null); // Clear range if normal click

    if (activeType === 'DELETE') {
        // Check for any shift on this date
        const shift = relevantShifts.find(s => s.date === dateStr);
        if (shift) deleteShiftMutation.mutate(shift.id);
        return;
    }

    // Check real data state - Find ALL shifts for this day to ensure cleanup
    const existingShifts = relevantShifts.filter(s => s.date === dateStr);
    // Evaluate EVERY entry on the day: a stale absence row (e.g. an
    // auto-generated 'Nicht verfügbar' mirror) must not hide a work shift
    // or a pool/rotation assignment behind it.
    const workShifts = existingShifts.filter(s => !ABSENCE_TYPES.includes(s.position));
    const absenceShifts = existingShifts.filter(s => ABSENCE_TYPES.includes(s.position));
    const externalConflicts = getExternalWorkConflicts(targetDoctorId, dateStr);
    const hasWorkConflict = workShifts.length > 0 || externalConflicts.length > 0;

    // Repair path: clicking a PAST Urlaub day toggles its Schichturlaub
    // marking (ShiftVacationDay) instead of deleting it. Past days are
    // otherwise immutable (Tisoware-leading). The absence itself stays
    // 'Urlaub', so the Tisoware sync keeps transferring it. The current day is
    // treated like the future (strict '< today'), matching the Tisoware rule.
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const isVacationDay = absenceShifts.some(s => s.position === 'Urlaub' || s.position === 'Schichturlaub');
    if (activeType === 'Urlaub' && isVacationDay && !hasWorkConflict && dateStr < todayStr) {
      const isMarked = selectedShiftVacationDates.has(dateStr) || absenceShifts.some(s => s.position === 'Schichturlaub');
      if (!confirm(`${format(date, 'dd.MM.yyyy')}: Schichturlaub-Markierung ${isMarked ? 'entfernen' : 'setzen'}?`)) return;
      if (isMarked) {
        unmarkShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
      } else {
        markShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
      }
      return;
    }

    // 1. Exact match or equivalent vacation type: Toggle OFF — but only when
    //    nothing else on this day (work shift or pool/rotation assignment)
    //    needs a conflict dialog first.
    //    'Urlaub' and 'Schichturlaub' are semantically the same for
    //    toggle-off — clicking a Schichturlaub day while in Urlaub mode
    //    (or vice versa) deletes the entry, matching the behaviour that
    //    clicking a Urlaub day in Urlaub mode also deletes it.
    const matchingAbsence = absenceShifts.find(s => isSameAbsenceType(s.position, activeType));
    if (matchingAbsence && !hasWorkConflict) {
        // Delete ALL shifts on this day if we are toggling off, to be clean.
        // Remove a Schichturlaub marking too, so no stale tag survives.
        if (selectedShiftVacationDates.has(dateStr) || absenceShifts.some(s => s.position === 'Schichturlaub')) {
            unmarkShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
        }
        const idsToDelete = existingShifts.map(s => s.id);
        bulkDeleteShiftMutation.mutate(idsToDelete);
        return;
    }

    // Verfügbarkeits-Grenzwerte prüfen (vor Erstellen / Überschreiben einer Abwesenheit)
    const ABSENCE_POSITIONS_ACTIVE = ["Urlaub", "Schichturlaub", "Frei", "Krank", "Dienstreise", "Nicht verfügbar"];
    if (ABSENCE_POSITIONS_ACTIVE.includes(activeType) && availabilityThresholds.length > 0) {
        const { hasWarning, warnings } = getAvailabilityWarnings({
            doctors,
            shifts: allShifts,
            dateStr,
            newAbsentDoctorId: targetDoctorId,
            qualificationMap,
            doctorQualByDoctor,
            availabilityThresholds
        });
        if (hasWarning) {
            const msg = 'Warnung: Verfügbarkeits-Grenzwerte werden unterschritten:\n'
                + warnings.map(w => `• ${w.qualName}: ${w.present} verfügbar (Min: ${w.min})`).join('\n')
                + '\n\nTrotzdem fortsetzen?';
            if (!confirm(msg)) return;
        }
    }

    // 2. Work shift or pool/rotation assignment exists: show ConflictDialog.
    //    Every entry on the day is listed — work shifts and external
    //    assignments as delete-conflicts, other absences as overwrite.
    if (hasWorkConflict) {
         const conflicts = [];
         for (const s of existingShifts) {
             conflicts.push({
                 date: dateStr,
                 existingShift: s,
                 newPosition: activeType,
                 conflictType: categorizeConflict(activeType, s.position)
             });
         }
         for (const ext of externalConflicts) {
             conflicts.push({
                 date: dateStr,
                 existingShift: ext,
                 newPosition: activeType,
                 conflictType: 'delete_service'
             });
         }
         const doctor = doctors.find(d => d.id === targetDoctorId);
         setConflictDialog({
             open: true,
             conflicts,
             doctorName: doctor?.name || 'Unbekannt',
             pendingAction: {
                 type: 'single',
                 data: { dateStr, activeType, targetDoctorId, existingShifts, externalConflicts }
             }
         });
         return;
    }

    // 3. No shift: Create
    if (existingShifts.length === 0) {
        if (activeType === 'Urlaub') {
            // Auto-Schichturlaub-Fallback: verbrauche zuerst das reguläre
            // Kontingent, dann Schichturlaub, erst dann Urlaub-Überschreitung.
            // Die Abwesenheit wird IMMER als 'Urlaub' gespeichert; Tage, die
            // der Fallback dem Schichturlaub zurechnet, werden zusätzlich in
            // der Zusatztabelle markiert.
            const doctor = doctors.find(d => d.id === targetDoctorId);
            const decision = decidePositionsForDoctor(doctor, [dateStr], relevantShifts);
            const tagAsShift = Boolean(decision && decision.positions[0] === 'Schichturlaub');
            if (decision && decision.shiftedToSchichturlaub > 0) {
                toast.info(`Reguläres Urlaubskontingent erschöpft – ${dateStr} wird als Schichturlaub gebucht.`);
            }
            createShiftMutation.mutate({
                date: dateStr,
                position: 'Urlaub',
                doctor_id: targetDoctorId
            }, {
                onSuccess: () => {
                    if (tagAsShift) markShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
                },
            });
        } else {
            const isShiftVacType = activeType === 'Schichturlaub';
            createShiftMutation.mutate({
                date: dateStr,
                position: isShiftVacType ? 'Urlaub' : activeType,
                doctor_id: targetDoctorId
            }, {
                onSuccess: () => {
                    if (isShiftVacType) markShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
                },
            });
        }
        return;
    }

    // 4. Only absence entries on this day (different type): silent overwrite.
         // Overwrite: Update the first one, delete any others (duplicates)
         const [first, ...rest] = existingShifts;
         
         if (rest.length > 0) {
             bulkDeleteShiftMutation.mutate(rest.map(s => s.id));
         }

         // Auto-Schichturlaub-Fallback for new 'Urlaub' bookings. The absence
         // is always stored as 'Urlaub'; when the fallback assigns the day to
         // Schichturlaub we additionally mark it in the side table.
         let newPosition = activeType === 'Schichturlaub' ? 'Urlaub' : activeType;
         let tagAsShift = activeType === 'Schichturlaub';
         if (activeType === 'Urlaub') {
             const doctor = doctors.find(d => d.id === targetDoctorId);
             // Treat the overwritten day as "new" — exclude the existing
             // shift on this date so the fallback sees it as bookable.
             const shiftsExcludingToday = relevantShifts.filter(s => s.date !== dateStr);
             const decision = decidePositionsForDoctor(doctor, [dateStr], shiftsExcludingToday);
             if (decision && decision.positions[0] === 'Schichturlaub') {
                 tagAsShift = true;
                 toast.info(`Reguläres Urlaubskontingent erschöpft – ${dateStr} wird als Schichturlaub gebucht.`);
             }
         }
         const wasMarked = selectedShiftVacationDates.has(dateStr) || absenceShifts.some(s => s.position === 'Schichturlaub');
         
         // Optimistic Update
         api.checkAndUpdate('ShiftEntry', first.id, { position: newPosition }, { updated_date: first.updated_date }).then(() => {
             if (tagAsShift) {
                 markShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
             } else if (wasMarked && newPosition !== 'Urlaub') {
                 unmarkShiftDayMutation.mutate({ doctorId: targetDoctorId, date: dateStr });
             }
             queryClient.invalidateQueries({ queryKey: ['shifts'] });
         }).catch(err => {
             alert("Fehler beim Aktualisieren: " + (err.response?.data?.message || err.message));
             queryClient.invalidateQueries({ queryKey: ['shifts'] });
         });
  };

  // ─── Export & Druck ───────────────────────────────────────────────────
  //
  // The same menu the other plan pages carry. Both exports mirror the view
  // on screen: the single view exports the selected employee, the yearly
  // overview all visible employees.

  const getExportDoctors = () => (viewMode === 'single'
    ? (selectedDoctor ? [selectedDoctor] : [])
    : visibleDoctors);

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = async () => {
    const exportDoctors = getExportDoctors();
    if (exportDoctors.length === 0) {
      toast.info('Keine Mitarbeiter zum Exportieren.');
      return;
    }
    setIsExporting(true);
    try {
      const data = await api.exportVacationToExcel(selectedYear, exportDoctors.map((doctor) => doctor.id));
      downloadExcelFile(
        String((data as { file?: string } | null)?.file ?? ''),
        `Abwesenheiten_${selectedYear}.xlsx`,
      );
    } catch (error) {
      console.error('Export Error:', error);
      toast.error('Export fehlgeschlagen: ' + (error?.message || 'Unbekannter Fehler'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = () => {
    const exportDoctors = getExportDoctors();
    if (exportDoctors.length === 0) {
      toast.info('Keine Mitarbeiter zum Exportieren.');
      return;
    }

    const allowedDoctors = new Set(exportDoctors.map((doctor) => doctor.id));
    const statusByCell = new Map();
    allShifts.forEach((shift) => {
      if (!allowedDoctors.has(shift.doctor_id)) return;
      if (!absencePositions.includes(shift.position)) return;
      statusByCell.set(`${shift.doctor_id}|${String(shift.date).slice(0, 10)}`, shift.position);
    });

    // Every month is a section with 31 day columns; shorter months leave the
    // trailing cells empty so the PDF uses one shared column layout.
    const dayColumns = Array.from({ length: 31 }, (_, index) => String(index + 1));
    const usedPositions = new Set();
    const sections = [];
    for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
      const monthDate = new Date(selectedYear, monthIndex, 1);
      const daysInMonth = getDaysInMonth(monthDate);
      const rows = exportDoctors.map((doctor) => ({
        label: doctor.name,
        cells: dayColumns.map((_, dayIndex) => {
          if (dayIndex >= daysInMonth) return '';
          const dateStr = format(new Date(selectedYear, monthIndex, dayIndex + 1), 'yyyy-MM-dd');
          let position = statusByCell.get(`${doctor.id}|${dateStr}`);
          // A Schichturlaub marking lives in the side table, not in the
          // position column; show it the way the selected employee's view does.
          if (
            position
            && viewMode === 'single'
            && doctor.id === selectedDoctorId
            && selectedShiftVacationDates.has(dateStr)
          ) {
            position = 'Schichturlaub';
          }
          if (!position) return '';
          if (absenceAbbreviation(position)) usedPositions.add(position);
          return absenceAbbreviation(position) ?? position;
        }),
      }));
      sections.push({
        title: format(monthDate, 'MMMM yyyy', { locale: de }),
        rows,
      });
    }

    const legend = ['Urlaub', 'Schichturlaub', 'Krank', 'Frei', 'Dienstreise', 'Nicht verfügbar']
      .filter((position) => usedPositions.has(position))
      .map((position) => `${absenceAbbreviation(position)} = ${position}`);

    savePlanPdf({
      title: absencesCaption,
      subtitle: viewMode === 'single' && selectedDoctor
        ? `${selectedDoctor.name} · ${selectedYear}`
        : String(selectedYear),
      labelHeader: 'Mitarbeiter',
      columns: dayColumns,
      sections,
      legend,
    }, {
      fileName: `Abwesenheiten_${selectedYear}.pdf`,
      orientation: 'landscape',
      format: 'a3',
    });

    void (api.logPlanExport('vacation_pdf', {
      year: selectedYear,
      doctorIds: exportDoctors.map((doctor) => doctor.id),
    }) as Promise<unknown>).catch(() => null);
  };

  const handleWeekdayApply = (affectedDates, existingSameTypeShifts, typeId = activeType) => {
    if (!selectedDoctorId || affectedDates.length === 0) return;

    const existingDateSet = new Set(
      existingSameTypeShifts.map((s) => s.date),
    );

    const newShifts = affectedDates
      .filter((dateStr) => !existingDateSet.has(dateStr))
      .map((dateStr) => ({
        date: dateStr,
        position: typeId,
        doctor_id: selectedDoctorId,
      }));

    if (newShifts.length > 0) {
      bulkCreateShiftMutation.mutate(newShifts, {
        onSuccess: () => {
          toast.success(
            `${newShifts.length} Abwesenheiten für ${selectedDoctor?.name || 'den Mitarbeiter'} erstellt.`,
          );
        },
        onError: (err) => {
          toast.error(
            'Fehler beim Erstellen: ' +
              (err.response?.data?.message || err.message),
          );
        },
      });
    }
  };

  const absenceTypes = React.useMemo(() => {
      const RO_POSITIONS = ['Urlaub', 'Frei', 'Dienstreise'];
      const allTypes = isReadOnly ? RO_POSITIONS : ['Urlaub', 'Frei', 'Krank', 'Dienstreise', 'Nicht verfügbar'];
      const types = allTypes.map(id => {
          const color = customColors[id] || { backgroundColor: '#64748b', color: '#ffffff' };
          return { id, label: id, bgColor: color.backgroundColor, textColor: color.color };
      });
      // Admins löschen damit Einträge, Read-Only-User ziehen damit ihre eigenen
      // (ausstehenden/abgelehnten) Anträge zurück – Button daher in beiden Rollen.
      types.push({ 
          id: 'DELETE', 
          label: 'Löschen', 
          bgColor: '#f1f5f9',
          textColor: '#0f172a',
          isDelete: true,
      });
      return types;
  }, [customColors, isReadOnly]);

  // Build maps for pending/rejected requests per date (for badge overlays)
  const pendingRequestsByDate = useMemo(() => {
    const map = {};
    myAbsenceRequests
      .filter(r => isOpenAbsenceRequestStatus(r.status))
      .forEach(r => { map[r.date] = r; });
    return map;
  }, [myAbsenceRequests]);

  const rejectedRequestsByDate = useMemo(() => {
    const map = {};
    myAbsenceRequests
      .filter(r => r.status === 'rejected')
      .forEach(r => { map[r.date] = r; });
    return map;
  }, [myAbsenceRequests]);

  const approvedRequestsByDate = useMemo(() => {
    const map = {};
    myAbsenceRequests
      .filter(r => r.status === 'approved')
      .forEach(r => { map[r.date] = r; });
    return map;
  }, [myAbsenceRequests]);

  // Für die Jahresübersicht: Map über alle Anträge (alle Ärzte), key = doctorId_date
  const requestByCellKey = useMemo(() => {
    const map = {};
    allAbsenceRequests.forEach(r => {
      const key = `${r.source_tenant_doctor_id}_${r.date}`;
      map[key] = r;
    });
    return map;
  }, [allAbsenceRequests]);

  return (
    <div className="w-full max-w-none print:p-0" data-testid="vacation-page">
      <div className="flex flex-col md:flex-row justify-between items-center mb-8 gap-4 print:hidden">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{absencesCaption}</h1>
          <p className="text-slate-500 mt-1">Übersicht der {absencesCaption} und {availableCaption}</p>
        </div>

        <div className="flex items-center gap-4">
            {!isReadOnly && (
                <>
                    <Button 
                        variant="outline" 
                        onClick={handleSyncAbsences}
                      title={`${absencesCaption} aus Stellenplan übernehmen (KO, EZ, 0.0 FTE, Vertragsende)`}
                    >
                        <Wand2 className="w-4 h-4 mr-2" />
                        Stellenplan-Sync
                    </Button>
                    <TisowareImportDialog
                        doctors={visibleDoctors.map((doctor) => ({
                            id: doctor.id,
                            name: doctor.name,
                            role: doctor.role,
                        }))}
                        defaultDoctorId={selectedDoctorId}
                        displayedYear={selectedYear}
                    />
                    <AppSettingsDialog />
                </>
            )}

            <ExportPrintMenu
                onExportExcel={handleExportExcel}
                onExportPdf={handleExportPdf}
                onPrint={handlePrint}
                isExporting={isExporting}
                testIdPrefix="vacation"
                showSettings={false}
            />
            
            <div className="bg-slate-100 p-1 rounded-lg flex">
                <button 
                    data-testid="vacation-view-single"
                    onClick={() => setViewMode('single')}
                    className={`px-3 py-1 text-sm font-medium rounded-md transition-all ${viewMode === 'single' ? 'bg-surface shadow text-indigo-600' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    Einzelansicht
                </button>
                <button 
                    data-testid="vacation-view-overview"
                    onClick={() => setViewMode('overview')}
                    className={`px-3 py-1 text-sm font-medium rounded-md transition-all ${viewMode === 'overview' ? 'bg-surface shadow text-indigo-600' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    Jahresübersicht
                </button>
            </div>

            <div className="flex items-center gap-4 bg-surface p-2 rounded-lg shadow-sm border border-slate-200">
               <div className="flex items-center">
                 <Button data-testid="vacation-year-prev" variant="ghost" size="icon" onClick={() => setSelectedYear(y => y - 1)}>
                     <ChevronLeft className="w-4 h-4" />
                 </Button>
                 <span className="mx-2 font-bold text-lg w-16 text-center" data-testid="vacation-year-current">{selectedYear}</span>
                 <Button data-testid="vacation-year-next" variant="ghost" size="icon" onClick={() => setSelectedYear(y => y + 1)}>
                     <ChevronRight className="w-4 h-4" />
                 </Button>
               </div>
               
               {viewMode === 'single' && !isReadOnly && (
               <>
                   <div className="w-px h-8 bg-slate-200 mx-2" />

                      <EmployeeSelect
                     value={selectedDoctorId || ''}
                     onValueChange={setSelectedDoctorId}
                     options={doctorSelectOptions}
                     placeholder="Person auswählen"
                     searchPlaceholder="Person suchen..."
                     triggerClassName="w-[200px]"
                     triggerTestId="vacation-doctor-select-trigger"
                     optionTestIdPrefix="vacation-doctor-option-"
                      />
               </>
               )}
            </div>
        </div>
      </div>
      
      <div className="flex gap-2 mb-6 overflow-x-auto pb-2 print:hidden">
          {absenceTypes.map(type => (
               <Button
                   key={type.id}
                   data-testid={`vacation-type-${String(type.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`}
                   variant={activeType === type.id ? "default" : "outline"}
                  onClick={() => {
                    // Read-Only-User dürfen zusätzlich in den Löschen-Modus
                    // wechseln, um eigene Anträge zurückzuziehen.
                    if (!isReadOnly || RO_SELECTABLE_TYPES.includes(type.id)) {
                      setActiveType(type.id);
                    }
                  }}
                  className={`gap-2 ${activeType === type.id ? 'border-transparent shadow-sm' : 'hover:bg-slate-50'} ${isReadOnly && type.id !== 'DELETE' ? 'cursor-default opacity-100 hover:bg-transparent' : ''}`}
                  style={activeType === type.id ? { backgroundColor: type.bgColor, color: type.textColor, borderColor: 'transparent' } : {}}
                  disabled={isReadOnly && !RO_SELECTABLE_TYPES.includes(type.id)}
              >
                  {type.id === 'DELETE' ? <Eraser className="w-4 h-4" /> : <div className="w-3 h-3 rounded-full" style={{ backgroundColor: type.bgColor }} />}
                  {type.label}
              </Button>
          ))}

          {!isReadOnly && viewMode === 'single' && selectedDoctorId && (
            <div className="ml-auto flex items-center">
              <div className="w-px h-6 bg-slate-300 mr-3" />
              <Button
                variant="outline"
                size="sm"
                onClick={() => setWeekdayDialogOpen(true)}
                className="gap-2 text-indigo-600 border-indigo-200 hover:bg-indigo-50"
                data-testid="vacation-weekday-recurrence-button"
              >
                <RotateCcw className="h-4 w-4" />
                Wiederkehrend
              </Button>
            </div>
          )}
      </div>

      {/* Print Header */}
      <div className="hidden print:block mb-4">
        <h1 className="text-2xl font-bold text-center">
          {absencesCaption} {selectedYear}
          {viewMode === 'single' && selectedDoctor ? ` – ${selectedDoctor.name}` : ''}
        </h1>
      </div>

      {viewMode === 'single' ? (
        <>
          {selectedDoctor ? (
             <DoctorYearView 
                doctor={selectedDoctor} 
                year={selectedYear} 
                shifts={yearShifts}
                onToggle={(d, s, e) => handleYearDayClick(d, s, e)}
                onRangeSelect={(s, e) => handleYearRangeSelect(s, e, selectedDoctorId)}
                activeType={activeType}
                rangeStart={rangeStart}
              contractInfo={selectedDoctorContractInfo}
                 customColors={customColors}
                 isSchoolHoliday={isSchoolHoliday}
                 isPublicHoliday={isPublicHoliday}
                 dayTestIdPrefix="vacation-day"
                 pendingRequestsByDate={pendingRequestsByDate}
                 rejectedRequestsByDate={rejectedRequestsByDate}
                 approvedRequestsByDate={approvedRequestsByDate}
                 isReadOnly={isReadOnly}
             />
          ) : (
            <div className="text-center py-12 text-slate-500">
                Bitte wählen Sie eine Person aus.
            </div>
          )}
        </>
      ) : (
        <VacationOverview 
            year={selectedYear} 
            doctors={visibleDoctors} 
            shifts={overviewShifts} 
          contractInfoByDoctorId={contractInfoByDoctorId}
          entitlementByDoctorId={entitlementByDoctorId}
            isSchoolHoliday={isSchoolHoliday}
            isPublicHoliday={isPublicHoliday}
            visibleTypes={visibleTypes}
            customColors={customColors}
            onToggle={handleToggleShift}
            onRangeSelect={handleRangeSelection}
            activeType={activeType}
            isReadOnly={isReadOnly}
            monthsPerRow={monthsPerRow}
            // In der Benutzeransicht (RO) keine Mindestbesetzungsregeln anzeigen,
            // da dort nur auf den eigenen Nutzer gefiltert wird und die Regelprüfung
            // gegen die Gesamtbelegschaft keinen Sinn ergibt.
            availabilityThresholds={isReadOnly ? [] : availabilityThresholds}
            qualificationMap={qualificationMap}
            doctorQualByDoctor={doctorQualByDoctor}
            isAdmin={isAdmin}
            requestByCellKey={requestByCellKey}
            onApproveRequest={(requestId) => approveRequestMutation.mutate(requestId)}
            onRejectRequest={(requestId) => rejectRequestMutation.mutate(requestId)}
            onDeleteRequest={(requestId) => deleteRequestMutation.mutate(requestId)}
            />
      )}

      {/* Print Footer */}
      <div className="hidden print:block mt-8 text-xs text-slate-400 text-center">
        Erstellt am {format(new Date(), 'dd.MM.yyyy HH:mm', { locale: de })}
      </div>
      
      {/* Wochentag-Wiederholung Dialog */}
      {!isReadOnly && (
        <WeekdayRecurrenceDialog
          open={weekdayDialogOpen}
          onOpenChange={setWeekdayDialogOpen}
          absenceTypes={absenceTypes}
          activeType={activeType}
          selectedYear={selectedYear}
          selectedDoctorId={selectedDoctorId}
          onApply={handleWeekdayApply}
        />
      )}

      {/* Conflict Warning Dialog */}
      <ConflictDialog
          open={conflictDialog.open}
          onOpenChange={(open) => setConflictDialog(prev => ({ ...prev, open }))}
          conflicts={conflictDialog.conflicts}
          doctorName={conflictDialog.doctorName}
          onConfirm={handleConflictConfirm}
          onCancel={() => setConflictDialog({ open: false, conflicts: [], doctorName: '', pendingAction: null })}
      />

      {/* Antrag genehmigen/ablehnen (Einzelansicht) */}
      <AbsenceRequestActionDialog
          open={requestActionDialog.open}
          request={requestActionDialog.open ? {
              requestId: requestActionDialog.requestId,
              date: requestActionDialog.date,
              position: requestActionDialog.position,
          } : null}
          onOpenChange={(open) => setRequestActionDialog(prev => ({ ...prev, open }))}
          onApprove={(requestId) => approveRequestMutation.mutate(requestId)}
          onReject={(requestId) => rejectRequestMutation.mutate(requestId)}
      />

      {/* Admin: als Wunsch einreichen oder direkt eintragen */}
      <AbsenceEntryChoiceDialog
          open={entryChoiceDialog.open}
          position={entryChoiceDialog.position}
          start={entryChoiceDialog.start}
          end={entryChoiceDialog.end}
          onOpenChange={(open) => setEntryChoiceDialog(prev => ({ ...prev, open }))}
          onChoose={handleEntryChoice}
      />

      {/* Stellenplan-Sync Simulation Dialog */}
      <Dialog open={showSimulationDialog} onOpenChange={setShowSimulationDialog}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Stellenplan-Sync Simulation ({selectedYear})
            </DialogTitle>
            <DialogDescription>
              <span className="flex items-center gap-2 text-amber-600 font-medium">
                <Info className="w-4 h-4" />
                SIMULATIONSMODUS - Es werden KEINE Änderungen vorgenommen!
              </span>
            </DialogDescription>
          </DialogHeader>
          
          {simulationData && (
            <div className="flex-1 overflow-hidden flex flex-col gap-4">
              {/* Zusammenfassung */}
              <div className="grid grid-cols-3 gap-4 p-4 bg-slate-50 rounded-lg">
                <div className="text-center">
                  <div className="text-2xl font-bold text-green-600">{simulationData.newShifts.filter(s => !s.replacesExisting).length}</div>
                  <div className="text-sm text-slate-600">Neue Einträge</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-amber-600">{simulationData.shiftsToDelete.length}</div>
                  <div className="text-sm text-slate-600">Überschreibungen</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-blue-600">{simulationData.newShifts.length}</div>
                  <div className="text-sm text-slate-600">Gesamt-Änderungen</div>
                </div>
              </div>

              {simulationData.newShifts.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-slate-500">
                  <div className="text-center">
                    <Info className="w-12 h-12 mx-auto mb-4 text-slate-300" />
                    <p className="text-lg font-medium">Keine Änderungen erforderlich</p>
                    <p className="text-sm">Alle {absencesCaption} aus dem Stellenplan sind bereits eingetragen.</p>
                  </div>
                </div>
              ) : (
                <div className="h-[400px] overflow-y-auto border rounded-lg [--scroll-offset:0px]">
                  <Table scroll="page">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[100px]">Aktion</TableHead>
                        <TableHead>Mitarbeiter</TableHead>
                        <TableHead>Datum</TableHead>
                        <TableHead>Grund</TableHead>
                        <TableHead>Bisheriger Status</TableHead>
                        <TableHead>Neuer Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {simulationData.newShifts.slice(0, 500).map((shift, idx) => (
                        <TableRow key={idx} className={shift.replacesExisting ? "bg-amber-50 dark:bg-amber-400/10" : "bg-green-50 dark:bg-emerald-400/10"}>
                          <TableCell>
                            {shift.replacesExisting ? (
                              <span className="flex items-center gap-1 text-amber-600">
                                <Trash2 className="w-3 h-3" />
                                Überschreiben
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-green-600">
                                <Plus className="w-3 h-3" />
                                Neu
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="font-medium">{shift.doctorName}</TableCell>
                          <TableCell>{format(new Date(shift.date), 'dd.MM.yyyy (EEEEEE)', { locale: undefined })}</TableCell>
                          <TableCell>
                            <span className="text-xs px-2 py-1 bg-slate-100 rounded">
                              {shift.reason}
                            </span>
                          </TableCell>
                          <TableCell>
                            {shift.replacesExisting ? (
                              <span className="text-amber-700">{shift.replacesExisting}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <span className="font-medium text-red-600">Nicht verfügbar</span>
                          </TableCell>
                        </TableRow>
                      ))}
                      {simulationData.newShifts.length > 500 && (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center text-slate-500 py-4">
                            ... und {simulationData.newShifts.length - 500} weitere Einträge
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}

              {/* Gruppierte Zusammenfassung nach Mitarbeiter */}
              {simulationData.newShifts.length > 0 && (
                <div className="p-4 bg-blue-50 dark:bg-blue-400/10 rounded-lg">
                  <h4 className="font-medium mb-2 text-blue-800 dark:text-blue-100">Zusammenfassung pro Mitarbeiter:</h4>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(
                      simulationData.newShifts.reduce((acc, shift) => {
                        acc[shift.doctorName] = (acc[shift.doctorName] || 0) + 1;
                        return acc;
                      }, {})
                    ).sort((a, b) => b[1] - a[1]).map(([name, count]) => (
                      <span key={name} className="px-2 py-1 bg-surface rounded text-sm border border-blue-200">
                        {name}: <strong>{count}</strong> Tage
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="border-t pt-4">
            <div className="flex items-center gap-2 text-sm text-slate-500 mr-auto">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Bitte prüfen Sie die Änderungen sorgfältig vor der Ausführung
            </div>
            <Button variant="outline" onClick={() => setShowSimulationDialog(false)}>
              Abbrechen
            </Button>
            {simulationData && simulationData.newShifts.length > 0 && (
              <Button 
                onClick={executeSyncAbsences}
                className="bg-green-600 hover:bg-green-700"
                disabled={bulkCreateShiftMutation.isPending || bulkDeleteShiftMutation.isPending}
              >
                {(bulkCreateShiftMutation.isPending || bulkDeleteShiftMutation.isPending) 
                  ? "Wird ausgeführt..." 
                  : `${simulationData.newShifts.length} Änderungen ausführen`
                }
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
