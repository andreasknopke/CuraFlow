/**
 * CuraFlow — Mitarbeiterplan
 *
 * Third reading of the same underlying data as Wochenplan and Dienstbesetzung:
 * rows are employees, columns are dates. Where the Wochenplan drags a person
 * into a service cell and the Dienstbesetzung picks a person per service/day,
 * this view picks the service for a person and day from a dropdown.
 *
 * Columns can cover a single day, a week or a whole month. Because a month
 * leaves very little room per cell, services are rendered as their abbreviation
 * (`Workplace.short_name`, else derived from the name) and absences as their
 * fixed code (U, K, F, D, NV, …).
 *
 * Writes go through the shared `useShiftAssignment` pipeline, so validation,
 * override dialog, Zeitfenster prompt and auto-Frei behave exactly like in the
 * Dienstbesetzung.
 *
 * @module pages/StaffPlan
 */

import { memo, useMemo, useRef, useState, useEffect, useCallback } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isWeekend,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
} from 'date-fns';
import { de } from 'date-fns/locale';
import { CalendarDays, ChevronLeft, ChevronRight, Eye } from 'lucide-react';

import { db, api, planDb } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import { useHolidays } from '@/components/useHolidays';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { TableScrollRegion } from '@/components/ui/table-scroll-region';
import OverrideConfirmDialog from '@/components/validation/OverrideConfirmDialog';
import WorkplaceConfigDialog from '@/components/settings/WorkplaceConfigDialog';
import ColorSettingsDialog from '@/components/settings/ColorSettingsDialog';
import ShiftPicker, { type ShiftPickerGroup } from '@/components/schedule/ShiftPicker';
import { ShiftMarkerBadge, ShiftMarkerMenu, type ShiftMarkerMenuPosition } from '@/components/schedule/ShiftMarkerMenu';
import StaffPlanNoteDialog from '@/components/schedule/StaffPlanNoteDialog';
import { useCellNotes } from '@/components/schedule/useCellNotes';
import { resolveOwnScheduleScopeIds, scopeDoctorsToOwn, scopeShiftsToOwn } from '@/components/schedule/scheduleScope';
import TimeslotSelectionDialog from '@/components/schedule/TimeslotSelectionDialog';
import { useShiftAssignment } from '@/components/schedule/useShiftAssignment';
import AutoFreiReplaceDialog from '@/components/schedule/AutoFreiReplaceDialog';
import WishSuggestionDialog from '@/components/schedule/WishSuggestionDialog';
import { useAbsenceSuggestionPrompt, useWishSuggestionPrompt } from '@/components/schedule/useSuggestionPrompt';
import { useAbsenceSuggestions } from '@/components/schedule/useAbsenceSuggestions';
import {
  describeAbsenceSuggestion,
  type AbsenceSuggestion,
} from '@/components/schedule/absenceSuggestions';
import ShiftUndoButton from '@/components/schedule/ShiftUndoButton';
import { useUndoShortcut } from '@/components/schedule/useUndoShortcut';
import ExportPrintMenu from '@/components/schedule/ExportPrintMenu';
import { savePlanPdf } from '@/components/schedule/planPdf';
import { splitServiceOptionsForEmployee, applyWishesToPickerGroups, type StaffPlanWishLike } from '@/components/schedule/staffPlanServiceOptions';
import WishSuggestionChip from '@/components/schedule/WishSuggestionChip';
import { describeSuggestion, suggestionsForEmployeeDay } from '@/components/schedule/wishSuggestions';
import { DoctorSortSection, useDoctorOrderDialog } from '@/components/schedule/DoctorSortMenu';
import { formatCompactTimeRange } from '@/utils/timeRange';
import { buildShiftHoverTitle } from '@/utils/shiftHoverTitle';
import { isWishOnDate } from '@/utils/wishRange';
import { resolveShiftTimeDeviation, type ReferenceWindowLike } from '@/utils/shiftTimeDeviation';
import { useDoctorSortMode } from '@/hooks/useDoctorSortMode';
import { useScheduleColors } from '@/hooks/useScheduleColors';
import { useViewStateBridge } from '@/hooks/useViewState';
import {
  useAllDoctorQualifications,
  useAllWorkplaceQualifications,
  useQualifications,
} from '@/hooks/useQualifications';
import { doctorListName, sortDoctorsForDisplay } from '@/utils/doctorSorting';
import { downloadExcelFile } from '@/utils/excelDownload';
import {
  STAFF_PLAN_CHIP_LABEL_OPTIONS,
  readStaffPlanChipLabelMode,
  resolveStaffPlanChipLabel,
  writeStaffPlanChipLabelMode,
} from '@/utils/staffPlanChipLabel';
import { isStaffPlanChipLabelMode, type StaffPlanChipLabelMode } from '@/types/schedule';
import { getScheduleExportSettingsFromSettings } from '@/components/schedule/exportSettings';
import {
  ABSENCE_ABBREVIATIONS,
  ABSENCE_STYLES,
  createShiftAbbreviationLookup,
  isAbsencePosition,
} from '@/utils/shiftAbbreviation';
import type { Doctor, ShiftEntry, StaffPlanCellNote, Workplace, WorkplaceTimeslot } from '@/types';
import type { StaffPlanViewState } from '@/types/viewPreferences';
import PlanReleaseBar from '@/components/schedule/PlanReleaseBar';
import { invalidatePlanReleaseQueries } from '@/utils/planReleaseInvalidation';
import { PlanReleaseChangeMarker, PlanReleaseChangesProvider } from '@/components/schedule/PlanReleaseChanges';

/** Which span of dates the columns cover. */
type Granularity = 'day' | 'week' | 'month';

const GRANULARITY_OPTIONS: Array<{ value: Granularity; label: string }> = [
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

/** Column widths per granularity — a month needs the narrowest cells. */
const COLUMN_WIDTH: Record<Granularity, number> = {
  day: 260,
  week: 96,
  month: 44,
};

/**
 * The jump-to-now button always resets the anchor to today, which shows today,
 * the current week or the current month — so its label names that period
 * instead of always saying "Heute".
 */
const TODAY_LABEL: Record<Granularity, string> = {
  day: 'Heute',
  week: 'Diese Woche',
  month: 'Dieser Monat',
};

/** Workplace fields the view reads beyond the core model. */
interface WorkplaceWithPlanFlag extends Workplace {
  show_in_service_plan?: boolean;
}

const isServiceWorkplace = (workplace: WorkplaceWithPlanFlag): boolean =>
  workplace.category === 'Dienste'
  || (workplace.category === 'Demonstrationen & Konsile' && workplace.show_in_service_plan === true);

const cellKey = (doctorId: string, dateStr: string): string => `${doctorId}|${dateStr}`;

/** Stable empty value: a new `[]` on every render would defeat the cell memo. */
const NO_WISHES: StaffPlanWishLike[] = [];

/** Stable empty value for cells without entries (same reason as NO_WISHES). */
const NO_ENTRIES: ShiftEntry[] = [];

/** Stable empty value for cells without an open absence request. */
const NO_ABSENCES: AbsenceSuggestion[] = [];

/** Stable empty value for rows that are momentarily unknown. */
const NO_CELLS: StaffPlanRowCell[] = [];

/** One day column, formatted once per render (see `dayColumns`). */
interface DayColumn {
  /** Stable React key. */
  key: string;
  /** ISO day, `yyyy-MM-dd`. */
  dateStr: string;
  weekdayShort: string;
  dayLabel: string;
  holiday: boolean;
  isToday: boolean;
  headerClassName: string;
  cellClassName: string;
}

/** Everything one employee needs for one day; reused while it stays equal. */
interface StaffPlanRowCell {
  column: DayColumn;
  entries: ShiftEntry[];
  wishes: StaffPlanWishLike[];
  /** Offene Abwesenheitswünsche dieser Person an diesem Tag. */
  absences: AbsenceSuggestion[];
  note: StaffPlanCellNote | null;
}

/** Zeitfenster eines Eintrags als Vergleichsfenster für die Abweichungsprüfung. */
const toReferenceWindow = (
  timeslot: Pick<WorkplaceTimeslot, 'start_time' | 'end_time'> | null | undefined,
): ReferenceWindowLike | null => (
  timeslot ? { start_time: timeslot.start_time, end_time: timeslot.end_time } : null
);

/**
 * Hover text of one chip: here the chip *is* the Dienst, so the full name joins
 * the Kürzel, its Zeitfenster and the working time.
 */
const shiftTooltip = (
  shift: ShiftEntry,
  timeslotById: Map<string, WorkplaceTimeslot>,
  abbreviationFor: (position: string) => string,
): string => {
  const timeslot = shift.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
  return buildShiftHoverTitle({
    position: shift.position,
    abbreviation: abbreviationFor(shift.position),
    timeslotLabel: timeslot?.label,
    timeRange: formatCompactTimeRange(
      shift.start_time || timeslot?.start_time,
      shift.end_time || timeslot?.end_time,
    ),
  }, { includeFullName: true });
};

/** Shared chip look for read-only chips and for the clickable entry trigger. */
const entryChipClassName = (colorClassName: string, compact: boolean): string =>
  `relative inline-flex max-w-full items-center gap-0.5 rounded border leading-none ${colorClassName} ${compact ? 'px-1 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-xs'}`;

/**
 * Empty cell that carries only a planner note.
 *
 * The note is shown as one truncated line, so a 44 px month column still
 * signals "there is something written here"; the full text lives in the
 * tooltip. The amber tint distinguishes it from a Dienst chip at a glance.
 */
const cellNoteClassName = (compact: boolean): string =>
  `inline-flex min-w-0 max-w-full items-center rounded border border-dashed border-amber-200 bg-amber-50 leading-none text-amber-800 ${compact ? 'px-1 py-0.5 text-[10px]' : 'px-1.5 py-0.5 text-xs'}`;

/**
 * Visible hint on a chip whose cell carries a planner note.
 *
 * The note text itself is too long for a chip, so the "!" only says *that*
 * something is written down; the chip tooltip holds the actual text.
 */
function CellNoteBadge() {
  return (
    <span
      aria-hidden="true"
      data-testid="staff-plan-note-badge"
      className="ml-0.5 flex-shrink-0 rounded-full bg-amber-500 px-1 text-[8px] font-bold leading-[1.1] text-white"
    >
      !
    </span>
  );
}

interface EntryChipProps {
  label: string;
  title: string;
  colorClassName: string;
  /** Colour configured in "Farben anpassen"; omitted keeps the class-based look. */
  customColor?: { bg: string; text: string } | null;
  compact: boolean;
  /** Eigene, vom Zeitfenster abweichende Arbeitszeit — rot angehängt. */
  deviationTime?: string | null;
  /** Optional emoji marker of this entry. */
  marker?: string | null;
  /** The cell carries a planner note; the tooltip reveals its text. */
  hasNote?: boolean;
}

/** Day entry for viewers without write permission — not clickable. */
function EntryChip({ label, title, colorClassName, customColor, compact, deviationTime = null, marker = null, hasNote = false }: EntryChipProps) {
  return (
    <span
      title={title}
      className={entryChipClassName(customColor ? '' : colorClassName, compact)}
      style={customColor
        ? { backgroundColor: customColor.bg, color: customColor.text, borderColor: customColor.bg }
        : undefined}
    >
      <span className="truncate font-medium">{label}</span>
      {deviationTime && (
        <span className="flex-shrink-0 font-semibold text-red-600">{deviationTime}</span>
      )}
      {hasNote && <CellNoteBadge />}
      <ShiftMarkerBadge marker={marker} />
    </span>
  );
}

export default function StaffPlanPage() {
  const { isReadOnly, user, can, updateMe } = useAuth();
  const { isPublicHoliday } = useHolidays();

  const canEdit = !isReadOnly && (user?.role !== 'admin' || can('can_edit_schedule'));
  // Row order is the same user preference the Wochenplan writes.
  const { doctorSortMode, setDoctorSortMode, customOrder, setCustomOrder } = useDoctorSortMode(user, updateMe);
  // Colours configured under "Farben anpassen" — shared with the other views.
  const { workplaceColor, absenceColor } = useScheduleColors();

  /** Absences take their own colour, workplaces theirs (with category fallback). */
  const entryColorFor = useCallback(
    (position: string) => (
      isAbsencePosition(position) ? absenceColor(position) : workplaceColor(position)
    ),
    [absenceColor, workplaceColor],
  );

  const [granularity, setGranularity] = useState<Granularity>('week');
  const [anchor, setAnchor] = useState<Date>(() => new Date());
  /**
   * Whether the cell picker offers rotations.
   *
   * Off by default: the plan is a service roster, and a rotation is normally
   * assigned in the Wochenplan. Planners who schedule rotations from here can
   * switch it on once and keep it (the choice is remembered like the period).
   */
  const [showRotations, setShowRotations] = useState(false);
  /**
   * Offene Dienstwünsche (vermerkt/ausstehend) als Vorschlag in einer leeren
   * Zelle. Aus per Default: der Plan ist ein Dienstplan, kein Wunschzettel —
   * wer die Hinweise will, schaltet sie einmal ein.
   */
  const [showWishSuggestions, setShowWishSuggestions] = useState(false);

  // Remember the chosen granularity, period and rotation switch for this user.
  // The bridge seeds these states once from the account value, then persists
  // every change.
  const seedViewState = useCallback((stored: StaffPlanViewState) => {
    setGranularity(stored.granularity);
    const restored = parseISO(stored.anchor);
    setAnchor(Number.isNaN(restored.getTime()) ? new Date() : restored);
    setShowRotations(stored.showRotations === true);
    setShowWishSuggestions(stored.showWishSuggestions === true);
  }, []);
  useViewStateBridge<StaffPlanViewState>(
    'staffPlan',
    { granularity: 'week', anchor: format(new Date(), 'yyyy-MM-dd'), showRotations: false, showWishSuggestions: false },
    { granularity, anchor: format(anchor, 'yyyy-MM-dd'), showRotations, showWishSuggestions },
    seedViewState,
  );

  const [isExporting, setIsExporting] = useState(false);
  // What a matrix chip shows: the service label, the Zeitfenster or the time.
  const profileChipLabelMode = user?.staff_plan_chip_label_mode;
  const [chipLabelMode, setChipLabelMode] = useState<StaffPlanChipLabelMode>(() =>
    readStaffPlanChipLabelMode(profileChipLabelMode),
  );

  // Adopt the stored value once the profile is loaded. No effect writes the
  // state back: on the first render it still holds the pre-load default
  // ("abbreviation"), which would overwrite the stored choice before the
  // profile arrives. The choice is persisted in the handler instead.
  useEffect(() => {
    if (!isStaffPlanChipLabelMode(profileChipLabelMode)) return;
    setChipLabelMode(profileChipLabelMode);
    writeStaffPlanChipLabelMode(profileChipLabelMode);
  }, [profileChipLabelMode]);

  const handleChipLabelModeChange = (mode: StaffPlanChipLabelMode) => {
    setChipLabelMode(mode);
    writeStaffPlanChipLabelMode(mode);
    updateMe({ staff_plan_chip_label_mode: mode })
      .catch((e) => { console.error('Pref save failed', e); });
  };

  // ── Range ────────────────────────────────────────────────────────────────

  const range = useMemo(() => {
    if (granularity === 'day') return { start: anchor, end: anchor };
    if (granularity === 'week') {
      return {
        start: startOfWeek(anchor, { weekStartsOn: 1 }),
        end: endOfWeek(anchor, { weekStartsOn: 1 }),
      };
    }
    return { start: startOfMonth(anchor), end: endOfMonth(anchor) };
  }, [anchor, granularity]);

  // One week of padding on both sides: auto-Frei cleanup and the "next working
  // day" check need the day after the last visible column.
  const fetchRange = useMemo(
    () => ({
      start: format(subDays(range.start, 7), 'yyyy-MM-dd'),
      end: format(addDays(range.end, 7), 'yyyy-MM-dd'),
    }),
    [range],
  );

  const days = useMemo(
    () => eachDayOfInterval({ start: range.start, end: range.end }),
    [range],
  );

  const periodLabel = useMemo(() => {
    if (granularity === 'day') return format(anchor, 'EEEE, dd.MM.yyyy', { locale: de });
    if (granularity === 'week') {
      return `${format(range.start, 'dd.MM.')} – ${format(range.end, 'dd.MM.yyyy')}`;
    }
    return format(anchor, 'MMMM yyyy', { locale: de });
  }, [anchor, granularity, range]);

  // ── Data ─────────────────────────────────────────────────────────────────

  const { data: rawDoctors = [] } = useQuery({
    queryKey: ['doctors'],
    queryFn: () => db.Doctor.list(),
    select: (data) => [...data].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  });
  const ownScopeIds = useMemo(
    () => resolveOwnScheduleScopeIds(rawDoctors, user),
    [rawDoctors, user],
  );
  const doctors = useMemo(
    () => scopeDoctorsToOwn(rawDoctors, ownScopeIds),
    [rawDoctors, ownScopeIds],
  );

  const { data: workplaces = [] } = useQuery({
    queryKey: ['workplaces'],
    queryFn: () => db.Workplace.list() as Promise<WorkplaceWithPlanFlag[]>,
  });

  const { data: workplaceTimeslots = [] } = useQuery({
    queryKey: ['workplaceTimeslots'],
    queryFn: () => db.WorkplaceTimeslot.list(),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  // Qualification data decides whether a service belongs at the top of the
  // picker or in the "conflict" group at the bottom.
  const { getQualificationIds: getDoctorQualIds, isLoading: doctorQualsLoading } = useAllDoctorQualifications();
  const { byWorkplace: workplaceQualsByWorkplace, isLoading: workplaceQualsLoading } = useAllWorkplaceQualifications();
  const { qualificationMap, isLoading: qualificationsLoading } = useQualifications();

  const shiftsQueryKey = useMemo(
    () => ['shifts', fetchRange.start, fetchRange.end] as const,
    [fetchRange],
  );

  const { data: rawAllShifts = [] } = useQuery({
    queryKey: shiftsQueryKey,
    queryFn: () => planDb.schedule.ShiftEntry.filter({
      date: { $gte: fetchRange.start, $lte: fetchRange.end },
    }, { limit: 5000 }),
    placeholderData: keepPreviousData,
  });
  const allShifts = useMemo(
    () => scopeShiftsToOwn(rawAllShifts, ownScopeIds),
    [rawAllShifts, ownScopeIds],
  );

  // Wünsche des sichtbaren Bereichs. Sie entscheiden nicht über die Einteilung
  // (das macht der Server), sondern markieren in der Auswahl einer Zelle, was
  // die Person an dem Tag möchte oder vermeiden will.
  const { data: planWishes = [] } = useQuery({
    queryKey: ['wishes', fetchRange.start, fetchRange.end],
    queryFn: () => db.WishRequest.filter({
      date: { $gte: fetchRange.start, $lte: fetchRange.end },
    }),
    placeholderData: keepPreviousData,
    staleTime: 60 * 1000,
  });

  // Tenant settings: the auto-Frei auto-replace switch (dialogs) and the
  // export label mode below.
  const { data: systemSettings = [] } = useQuery({
    queryKey: ['systemSettings'],
    queryFn: () => db.SystemSetting.list(),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const {
    assignShift,
    removeShift,
    isSaving,
    timeslotDialog,
    closeTimeslotDialog,
    applyTimeslotSelection,
    overrideDialog,
    confirmOverride,
    cancelOverride,
    setOverrideDialogOpen,
    undo,
    canUndo,
    isUndoing,
    autoFreiDialogProps,
  } = useShiftAssignment({
    shifts: allShifts,
    doctors,
    shiftsQueryKey,
    workplaces,
    timeslots: workplaceTimeslots,
    wishes: planWishes,
    isPublicHoliday,
    canEdit,
    user,
    systemSettings,
  });

  // Same "Schritt zurück" as the Dienstbesetzung and the Wochenplan.
  const undoLastAction = useCallback(() => { void undo(); }, [undo]);

  /**
   * Ein Vorschlag wird nicht sofort eingetragen: erst fragen (Ja / Nein
   * verwirft den Wunsch / Abbrechen), dann den normalen Schreibpfad benutzen.
   */
  const wishSuggestionPrompt = useWishSuggestionPrompt();
  const absenceSuggestionPrompt = useAbsenceSuggestionPrompt();
  const assignFromSuggestion = useCallback(async (
    doctorId: string,
    dateStr: string,
    suggestion: StaffPlanWishLike,
  ) => {
    const position = String(suggestion.position ?? '');
    if (!position) return;
    const insert = await wishSuggestionPrompt.confirm({
      wishId: String(suggestion.id ?? ''),
      doctorId,
      doctorName: doctors.find((doctor) => doctor.id === doctorId)?.name ?? '',
      position,
      date: dateStr,
      canDiscard: can('can_approve_wishes'),
    });
    if (insert) assignShift({ date: dateStr, position, doctorId });
  }, [wishSuggestionPrompt, doctors, can, assignShift]);


  useUndoShortcut(undoLastAction);

  // ── Derived lookups ──────────────────────────────────────────────────────

  /**
   * Entries per employee and day. The array of an untouched cell keeps its
   * identity across writes (element-wise comparison), so the memoised cells and
   * rows of that column do not re-render when another cell changes.
   */
  const previousShiftListsRef = useRef(new Map<string, ShiftEntry[]>());
  const shiftsByCell = useMemo(() => {
    const grouped = new Map<string, ShiftEntry[]>();
    for (const shift of allShifts) {
      if (!shift.doctor_id) continue;
      const key = cellKey(shift.doctor_id, shift.date);
      const list = grouped.get(key);
      if (list) list.push(shift);
      else grouped.set(key, [shift]);
    }

    const previous = previousShiftListsRef.current;
    for (const [key, list] of grouped) {
      const before = previous.get(key);
      const unchanged = before
        && before.length === list.length
        && list.every((entry, index) => entry === before[index]);
      if (unchanged) grouped.set(key, before);
    }
    previousShiftListsRef.current = grouped;
    return grouped;
  }, [allShifts]);

  const timeslotById = useMemo(
    () => new Map(workplaceTimeslots.map((timeslot) => [timeslot.id, timeslot])),
    [workplaceTimeslots],
  );

  const abbreviationFor = useMemo(
    () => createShiftAbbreviationLookup(workplaces),
    [workplaces],
  );

  const serviceWorkplaces = useMemo(
    () => workplaces
      .filter(isServiceWorkplace)
      .sort((a, b) => {
        if (a.category !== b.category) return a.category === 'Dienste' ? -1 : 1;
        return (a.order ?? 0) - (b.order ?? 0);
      }),
    [workplaces],
  );

  /**
   * Rotations the picker may offer — only while the header switch is on.
   *
   * Kept apart from `serviceWorkplaces` instead of widening it: the same list
   * also drives the legend and the export columns, and a rotation is not a
   * column there. Empty while the switch is off, so every consumer that just
   * concatenates the two lists needs no further condition.
   */
  const rotationWorkplaces = useMemo(
    () => (showRotations
      ? workplaces
        .filter((workplace) => workplace.category === 'Rotationen')
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      : []),
    [showRotations, workplaces],
  );

  const absenceGroups = useMemo<ShiftPickerGroup[]>(() => [
    {
      label: 'Abwesenheiten',
      options: Object.entries(ABSENCE_ABBREVIATIONS).map(([position, code]) => ({
        value: position,
        label: code,
        description: position,
        itemClassName: ABSENCE_STYLES[position],
      })),
    },
  ], []);

  /**
   * Ids of employees holding an entry in range, as a stable string.
   *
   * A `Set` would be rebuilt on every write and hand `rows` — and through it
   * every day cell — a new identity, defeating the cell memo. The signature only
   * changes when an employee gains or loses their *first/last* entry.
   */
  const doctorIdsWithShiftsSignature = useMemo(() => {
    const ids = new Set<string>();
    for (const shift of allShifts) {
      if (shift.doctor_id) ids.add(shift.doctor_id);
    }
    return [...ids].sort().join('|');
  }, [allShifts]);

  const rows = useMemo(() => {
    // Inactive employees stay visible while they still hold entries in range —
    // hiding them would silently drop rows from the plan they appear in.
    const idsWithShifts = new Set(
      doctorIdsWithShiftsSignature ? doctorIdsWithShiftsSignature.split('|') : [],
    );
    const relevant = doctors.filter(
      (doctor) => doctor.is_active !== false || idsWithShifts.has(doctor.id),
    );
    return sortDoctorsForDisplay(relevant, doctorSortMode, customOrder);
  }, [customOrder, doctorIdsWithShiftsSignature, doctorSortMode, doctors]);

  const doctorOrder = useDoctorOrderDialog({
    doctors: rows,
    customOrder,
    onCustomOrderChange: setCustomOrder,
    onModeChange: setDoctorSortMode,
    testIdPrefix: 'staff-plan',
  });

  const qualificationsReady = !doctorQualsLoading && !workplaceQualsLoading && !qualificationsLoading;

  /**
   * One picker option list per employee: allowed services first, absences, then
   * the services with a qualification conflict at the bottom. Built once per
   * render for all rows instead of per cell.
   */
  const pickerGroupsByDoctor = useMemo(() => {
    const qualificationName = (id: string): string =>
      qualificationMap[id]?.name ?? 'Unbekannte Qualifikation';

    const map = new Map<string, ShiftPickerGroup[]>();
    for (const doctor of rows) {
      const doctorQualIds = getDoctorQualIds(doctor.id);
      const splitFor = (candidates: WorkplaceWithPlanFlag[]) => splitServiceOptionsForEmployee({
        workplaces: candidates,
        doctorQualIds,
        qualsForWorkplace: (workplaceId) => workplaceQualsByWorkplace[workplaceId] ?? [],
        qualificationName,
        labelFor: abbreviationFor,
        qualificationsReady,
      });

      const services = splitFor(serviceWorkplaces);
      // Rotations run through the same qualification split, so a rotation the
      // employee may not serve is listed under "Konflikt möglich" rather than
      // silently at the top.
      const rotations = splitFor(rotationWorkplaces);

      const conflicted = [...services.conflicted, ...rotations.conflicted];

      map.set(doctor.id, [
        { label: 'Dienste', options: services.allowed },
        ...(rotationWorkplaces.length > 0
          ? [{ label: 'Rotationen', options: rotations.allowed }]
          : []),
        ...absenceGroups,
        ...(conflicted.length > 0 ? [{ label: 'Konflikt möglich', options: conflicted }] : []),
      ]);
    }
    return map;
  }, [
    abbreviationFor,
    absenceGroups,
    getDoctorQualIds,
    qualificationMap,
    qualificationsReady,
    rotationWorkplaces,
    rows,
    serviceWorkplaces,
    workplaceQualsByWorkplace,
  ]);

  /**
   * Codes shown under the header. Rotations are included only while the switch
   * is on, because that is the only case in which their abbreviation can appear
   * in a cell — otherwise the legend would explain something the cells never
   * show.
   */
  const legend = useMemo(
    () => [...serviceWorkplaces, ...rotationWorkplaces].map((workplace) => ({
      code: abbreviationFor(workplace.name),
      name: workplace.name,
    })),
    [abbreviationFor, rotationWorkplaces, serviceWorkplaces],
  );

  /**
   * Die Zeitfenster-Namen, die als Chip-Beschriftung erscheinen.
   *
   * Im Modus „Zeitfenster" ersetzt der Name die Information im Chip — dann muss
   * die Legende ihn erklären, sonst steht dort ein Kürzel wie „F1" ohne
   * Bedeutung. Grundlage sind die tatsächlich erreichbaren Zeitfenster: die der
   * wählbaren Arbeitsplätze *und* die der bereits eingetragenen Einträge. Der
   * zweite Teil ist nötig, weil eine im Wochenplan gesetzte Rotation auch dann im
   * Plan steht, wenn der Schalter „Rotationen anbieten" aus ist.
   *
   * Bewusst nicht die kontinuierliche Vorgabe: eine Instanz mit „Früh/Spät"
   * bekommt genau diese beiden erklärt.
   */
  const timeslotLegend = useMemo(() => {
    if (chipLabelMode !== 'timeslot') return [];

    const relevantWorkplaceIds = new Set(
      [...serviceWorkplaces, ...rotationWorkplaces].map((workplace) => workplace.id),
    );
    const workplaceIdByName = new Map(workplaces.map((workplace) => [workplace.name, workplace.id]));
    for (const shift of allShifts) {
      const workplaceId = workplaceIdByName.get(shift.position);
      if (workplaceId) relevantWorkplaceIds.add(workplaceId);
    }

    const byLabel = new Map<string, string>();
    for (const timeslot of workplaceTimeslots) {
      if (!relevantWorkplaceIds.has(timeslot.workplace_id)) continue;
      const label = String(timeslot.label ?? '').trim();
      if (!label || byLabel.has(label)) continue;
      byLabel.set(label, formatCompactTimeRange(timeslot.start_time, timeslot.end_time));
    }

    return [...byLabel].map(([label, range]) => ({ label, range }));
  }, [
    allShifts,
    chipLabelMode,
    rotationWorkplaces,
    serviceWorkplaces,
    workplaceTimeslots,
    workplaces,
  ]);

  /**
   * Wünsche je Mitarbeiter und Tag. Ein Wunsch mit Zeitraum gilt für jeden Tag
   * des Zeitraums, deshalb wird nicht nur `wish.date` verglichen. Die Arrays
   * sind stabil, damit eine Zelle nicht bei jedem Render neu rechnet.
   */
  const wishesByCell = useMemo(() => {
    const map = new Map<string, StaffPlanWishLike[]>();
    if (planWishes.length === 0) return map;

    for (const day of days) {
      const dateStr = format(day, 'yyyy-MM-dd');
      for (const doctor of rows) {
        const forDay = planWishes.filter((wish) => (
          wish.doctor_id === doctor.id
          && wish.status !== 'rejected'
          && isWishOnDate(wish, dateStr)
        ));
        if (forDay.length > 0) map.set(cellKey(doctor.id, dateStr), forDay);
      }
    }
    return map;
  }, [days, planWishes, rows]);

  // Offene Abwesenheitswünsche — nur geladen, wenn die Vorschläge sichtbar sind.
  const absenceSuggestions = useAbsenceSuggestions(showWishSuggestions);

  /**
   * Offene Abwesenheitswünsche je Person und Tag. Anders als ein Dienstwunsch
   * ist ein Antrag immer ein einzelner Tag, deshalb genügt der direkte
   * Vergleich.
   */
  const absencesByCell = useMemo(() => {
    const map = new Map<string, AbsenceSuggestion[]>();
    if (absenceSuggestions.length === 0) return map;
    for (const entry of absenceSuggestions) {
      const key = cellKey(entry.doctorId, entry.date);
      const list = map.get(key);
      if (list) list.push(entry);
      else map.set(key, [entry]);
    }
    return map;
  }, [absenceSuggestions]);

  const today = new Date();
  const todayKey = format(today, 'yyyy-MM-dd');
  const columnWidth = COLUMN_WIDTH[granularity];
  const compactChips = granularity === 'month';

  /**
   * Everything about one day column that does not depend on the employee.
   *
   * Formatted once per render instead of per cell: the month view has up to 90
   * rows × 30 days and used to call `format()` four times per cell.
   */
  const dayColumns = useMemo<DayColumn[]>(() => days.map((day) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    const holiday = Boolean(isPublicHoliday(day));
    const weekend = isWeekend(day);
    return {
      key: day.toISOString(),
      dateStr,
      weekdayShort: format(day, 'EEEEEE', { locale: de }),
      dayLabel: granularity === 'month' ? format(day, 'd') : format(day, 'dd.MM.', { locale: de }),
      holiday,
      isToday: dateStr === todayKey,
      headerClassName: holiday
        ? 'bg-blue-50 text-red-600 dark:bg-blue-400/10 dark:text-red-300'
        : weekend
          ? 'bg-orange-50 text-slate-500 dark:bg-orange-400/5'
          : 'bg-slate-50 text-slate-700',
      cellClassName: `px-1 py-1 align-top ${weekend && !holiday ? 'bg-orange-50/40 dark:bg-orange-400/5' : ''} ${holiday ? 'bg-blue-50/60 dark:bg-blue-400/10' : ''}`,
    };
  }), [days, granularity, isPublicHoliday, todayKey]);

  const move = (direction: 1 | -1) => {
    setAnchor((current) => {
      if (granularity === 'day') return addDays(current, direction);
      if (granularity === 'week') return addWeeks(current, direction);
      return addMonths(current, direction);
    });
  };

  // ── Export ───────────────────────────────────────────────────────────────

  // Tenant-wide export formatting, configured in „Exportieren/Drucken →
  // Einstellungen". Controls whether cells carry the service name or its
  // abbreviation.
  const { staffPlanLabelMode } = getScheduleExportSettingsFromSettings(systemSettings);

  const exportRange = useMemo(
    () => ({ start: format(range.start, 'yyyy-MM-dd'), end: format(range.end, 'yyyy-MM-dd') }),
    [range],
  );

  const queryClient = useQueryClient();

  /**
   * Ein Abwesenheitswunsch wird beim Klick erst entschieden: „Ja“ genehmigt
   * den Antrag (die Abwesenheit entsteht über den regulären Weg), „Nein“
   * lehnt ihn ab, „Abbrechen“ ändert nichts.
   */
  const decideAbsenceSuggestion = useCallback(async (
    doctorId: string,
    dateStr: string,
    suggestion: AbsenceSuggestion,
  ) => {
    const insert = await absenceSuggestionPrompt.confirm({
      kind: 'absence',
      wishId: suggestion.id,
      doctorId,
      doctorName: doctors.find((doctor) => doctor.id === doctorId)?.name ?? '',
      position: suggestion.position,
      date: dateStr,
      canDiscard: can('can_approve_absence'),
    });
    if (!insert) return;
    try {
      await api.request(`/api/absence-requests/${suggestion.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'approved', admin_comment: '' }),
        headers: { 'Content-Type': 'application/json' },
      });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['absence-requests'] }),
        queryClient.invalidateQueries({ queryKey: ['shifts'] }),
        queryClient.invalidateQueries({ queryKey: ['central-absences'] }),
      ]);
    }
  }, [absenceSuggestionPrompt, doctors, can, queryClient]);

  // ── Planner notes ────────────────────────────────────────────────────────

  /**
   * Free-text notes per employee and day, shared with Wochenplan and
   * Dienstbesetzung. A Vermerk is not a Dienst: it takes no part in
   * validation, has no colour and never becomes a chip. An empty cell shows
   * it as a truncated line; a cell with chips only gets a "!" hint and the
   * full text in the hover — a monthly day column is 44 px wide.
   */
  const cellNotes = useCellNotes(exportRange);
  const getCellNote = cellNotes.getNote;

  /**
   * Cell data per employee. A row keeps its array identity while none of its
   * cells changed, so `EmployeeRow` can skip it when another row is edited.
   */
  const previousRowCellsRef = useRef(new Map<string, StaffPlanRowCell[]>());
  const rowCellsByDoctor = useMemo(() => {
    const previous = previousRowCellsRef.current;
    const next = new Map<string, StaffPlanRowCell[]>();

    for (const doctor of rows) {
      const cells = dayColumns.map((column): StaffPlanRowCell => ({
        column,
        entries: shiftsByCell.get(cellKey(doctor.id, column.dateStr)) ?? NO_ENTRIES,
        wishes: wishesByCell.get(cellKey(doctor.id, column.dateStr)) ?? NO_WISHES,
        absences: absencesByCell.get(cellKey(doctor.id, column.dateStr)) ?? NO_ABSENCES,
        note: getCellNote(doctor.id, column.dateStr),
      }));

      const before = previous.get(doctor.id);
      const unchanged = before
        && before.length === cells.length
        && cells.every((cell, index) => {
          const earlier = before[index];
          return earlier.column === cell.column
            && earlier.entries === cell.entries
            && earlier.wishes === cell.wishes
            && earlier.absences === cell.absences
            && earlier.note === cell.note;
        });
      next.set(doctor.id, unchanged ? before : cells);
    }

    previousRowCellsRef.current = next;
    return next;
  }, [absencesByCell, dayColumns, getCellNote, rows, shiftsByCell, wishesByCell]);

  // ── Emoji marker ─────────────────────────────────────────────────────────

  /**
   * The marker sits on the ShiftEntry, exactly like in Wochenplan and
   * Dienstbesetzung — so a marker set here is the same marker the other views
   * show, and it disappears with the entry.
   */
  const markerMutation = useMutation({
    mutationFn: (input: { id: string; marker: string | null }) =>
      planDb.schedule.ShiftEntry.update(input.id, { marker: input.marker }),
    onSuccess: (_updated, { id, marker }) => {
      void invalidatePlanReleaseQueries(queryClient);
      // Patch the cached list: a refetch would reload up to 5,000 rows for one
      // click. The realtime listener reconciles with the server afterwards.
      queryClient.setQueryData<ShiftEntry[]>(shiftsQueryKey, (old) =>
        (Array.isArray(old) ? old : []).map((entry) => (
          entry.id === id ? { ...entry, marker } : entry
        )),
      );
    },
    onError: (error: Error) => {
      console.error('Marker speichern fehlgeschlagen:', error);
      toast.error('Marker konnte nicht gespeichert werden.');
      void queryClient.invalidateQueries({ queryKey: shiftsQueryKey });
    },
  });

  /** Entry whose marker menu is open, with the pointer position. */
  const [markerMenu, setMarkerMenu] = useState<{
    shiftId: string;
    marker: string | null;
    /** Cell of that entry — the note editor works per employee and day. */
    doctorId: string;
    doctorName: string;
    date: string;
    x: number;
    y: number;
  } | null>(null);

  /**
   * Latest write actions behind a stable identity.
   *
   * `assignShift`/`removeShift` change on every render (the mutation objects
   * they depend on do), and passing them straight to a memoised cell would
   * re-render all 2,700 cells on any state change. The refs keep the handler
   * identity stable while always calling the current implementation.
   */
  const latestActionsRef = useRef({
    assignShift,
    removeShift,
    openNoteEditor: cellNotes.openEditor,
  });
  useEffect(() => {
    latestActionsRef.current = {
      assignShift,
      removeShift,
      openNoteEditor: cellNotes.openEditor,
    };
  }, [assignShift, cellNotes.openEditor, removeShift]);

  /**
   * Cell actions are stable across renders so `React.memo` on the day cell can
   * skip the other 2,699 cells when one entry changes. The cell passes its own
   * employee/day back in, which is why these take them as arguments instead of
   * being created per cell.
   */
  const handleAssignShift = useCallback(
    (doctorId: string, dateStr: string, position: string) => {
      latestActionsRef.current.assignShift({ date: dateStr, position, doctorId });
    },
    [],
  );

  const handleReplaceShift = useCallback(
    (doctorId: string, entry: ShiftEntry, position: string) => {
      // Re-picking the current position must not write: the update would drop
      // the entry's Zeitfenster.
      if (position === entry.position) return;
      latestActionsRef.current.assignShift({
        date: entry.date,
        position,
        doctorId,
        replaceShiftId: entry.id,
      });
    },
    [],
  );

  const handleRemoveShift = useCallback((shiftId: string) => {
    latestActionsRef.current.removeShift(shiftId);
  }, []);

  const handleEditNote = useCallback(
    (doctorId: string, doctorName: string, dateStr: string) => {
      latestActionsRef.current.openNoteEditor(doctorId, doctorName, dateStr);
    },
    [],
  );

  /** One label per position, so the Excel export can render abbreviations. */
  const exportPositionLabels = useMemo(() => {
    const positions = new Set<string>(serviceWorkplaces.map((workplace) => workplace.name));
    for (const shift of allShifts) positions.add(shift.position);

    const labels: Record<string, string> = {};
    for (const position of positions) labels[position] = abbreviationFor(position);
    return labels;
  }, [abbreviationFor, allShifts, serviceWorkplaces]);

  /**
   * Legend for the exported file — only needed when the cells show
   * abbreviations.
   *
   * Content follows what actually reaches the file: every service (the planner
   * may assign it in the exported range), then any other position that occurs
   * there — rotations, "Sonstiges", custom categories — and finally the absence
   * codes. Without this, a rotation abbreviation would appear in the cells but
   * nowhere be explained.
   */
  const exportLegend = useMemo(() => {
    if (staffPlanLabelMode !== 'abbreviation') return [];

    const services = new Set(legend.map((entry) => entry.name));
    const usedElsewhere: string[] = [];
    const seen = new Set<string>();
    for (const shift of allShifts) {
      const position = shift.position;
      if (!position || services.has(position) || seen.has(position)) continue;
      if (isAbsencePosition(position)) continue;
      seen.add(position);
      usedElsewhere.push(position);
    }

    return [
      ...legend.map((entry) => `${entry.code} = ${entry.name}`),
      ...usedElsewhere.map((position) => `${abbreviationFor(position)} = ${position}`),
      ...Object.entries(ABSENCE_ABBREVIATIONS).map(([position, code]) => `${code} = ${position}`),
    ];
  }, [abbreviationFor, allShifts, legend, staffPlanLabelMode]);

  /** The entry text of one export cell, honouring the tenant label mode. */
  const exportLabelFor = (position: string): string =>
    staffPlanLabelMode === 'abbreviation' ? abbreviationFor(position) : position;

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const data = await api.exportStaffPlanToExcel(exportRange.start, exportRange.end, {
        labelMode: staffPlanLabelMode,
        positionLabels: staffPlanLabelMode === 'abbreviation' ? exportPositionLabels : undefined,
        legend: exportLegend.length > 0 ? exportLegend : undefined,
      });
      const file = data && typeof data === 'object' && 'file' in data && typeof data.file === 'string'
        ? data.file
        : '';
      downloadExcelFile(
        file,
        `Mitarbeiterplan_${exportRange.start}_${exportRange.end}.xlsx`,
      );
    } catch (error) {
      console.error('Export Error:', error);
      toast.error('Export fehlgeschlagen: ' + (error instanceof Error ? error.message : 'Unbekannter Fehler'));
    } finally {
      setIsExporting(false);
    }
  };

  /**
   * PDF is drawn from the data instead of screenshotting the table: the month
   * view has up to 31 narrow columns, which no screenshot renders legibly.
   * Entry labels follow the tenant's `staffPlanLabelMode` setting.
   */
  const handleExportPdf = () => {
    const pdfRows = rows.map((doctor) => ({
      label: doctorListName(doctor.name, doctorSortMode),
      cells: days.map((day) => {
        const dateStr = format(day, 'yyyy-MM-dd');
        const entries = shiftsByCell.get(cellKey(doctor.id, dateStr)) ?? [];
        const lines = entries.map((entry) => exportLabelFor(entry.position));
        // A planner note is part of what the plan shows, so it belongs in the
        // file as a line of its own.
        const note = cellNotes.getNote(doctor.id, dateStr);
        if (note?.content) lines.push(note.content);
        return lines.join('\n');
      }),
    }));

    savePlanPdf({
      title: 'Mitarbeiterplan',
      subtitle: periodLabel,
      labelHeader: 'Mitarbeiter',
      columns: days.map((day) => format(day, granularity === 'month' ? 'd' : 'dd.MM. (EE)', { locale: de })),
      sections: [{ title: 'Mitarbeiter', rows: pdfRows }],
      legend: exportLegend,
    }, {
      fileName: `Mitarbeiterplan_${exportRange.start}_${exportRange.end}.pdf`,
      orientation: 'landscape',
      format: granularity === 'month' ? 'a3' : 'a4',
    });

    void api.logPlanExport('staff_plan_pdf', {
      from: exportRange.start,
      to: exportRange.end,
      granularity,
    }).catch(() => null);
  };

  return (
    <PlanReleaseChangesProvider planType="schedule" startDate={format(range.start, 'yyyy-MM-dd')} endDate={format(range.end, 'yyyy-MM-dd')}>
    <div
      className="flex min-h-0 w-full max-w-none flex-col p-2 sm:p-4 lg:px-2 print:p-0"
      data-testid="staff-plan-page"
    >
      <PlanReleaseBar planType="schedule" period={granularity} startDate={format(range.start, 'yyyy-MM-dd')} endDate={format(range.end, 'yyyy-MM-dd')} />
      <div className="mb-4 flex flex-col gap-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Mitarbeiterplan</h1>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center rounded-lg border border-slate-200 bg-surface p-1 shadow-sm"
              role="group"
              aria-label="Zeitraum"
            >
              {GRANULARITY_OPTIONS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={granularity === option.value ? 'default' : 'ghost'}
                  onClick={() => { setGranularity(option.value); }}
                  data-testid={`staff-plan-granularity-${option.value}`}
                >
                  {option.label}
                </Button>
              ))}
            </div>

            <div className="flex items-center rounded-lg border border-slate-200 bg-surface p-1 shadow-sm">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => { move(-1); }}
                aria-label="Vorheriger Zeitraum"
                data-testid="staff-plan-nav-prev"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span
                className="mx-2 min-w-[150px] text-center font-bold sm:mx-4"
                data-testid="staff-plan-period"
              >
                {periodLabel}
              </span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => { move(1); }}
                aria-label="Nächster Zeitraum"
                data-testid="staff-plan-nav-next"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => { setAnchor(new Date()); }}
              className="gap-2"
              title={TODAY_LABEL[granularity]}
              data-testid="staff-plan-today"
            >
              <CalendarDays className="h-4 w-4" />
              {TODAY_LABEL[granularity]}
            </Button>

            <ExportPrintMenu
              onExportExcel={handleExportExcel}
              onExportPdf={handleExportPdf}
              onPrint={handlePrint}
              isExporting={isExporting}
              testIdPrefix="staff-plan"
              showStaffPlanLabels
            />

            {/* Same gear as the Wochenplan: services are created and edited
                there, and this plan only offers them — so the starting tab is
                "Dienste" rather than the Wochenplan's default. */}
            {!isReadOnly && (
              <>
                <ShiftUndoButton
                  canUndo={canUndo}
                  isUndoing={isUndoing}
                  onUndo={undoLastAction}
                  testId="staff-plan-undo"
                />
                <WorkplaceConfigDialog
                  defaultTab="Dienste"
                  triggerTestId="staff-plan-workplace-config"
                />
                <ColorSettingsDialog triggerTestId="staff-plan-color-settings" />
              </>
            )}

            {/* Same affordance as the Wochenplan: view options live behind one
                icon and grow there as more options arrive. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  title="Ansicht anpassen"
                  aria-label="Ansicht anpassen"
                  data-testid="staff-plan-view-settings"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Ansicht</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DoctorSortSection
                  mode={doctorSortMode}
                  onModeChange={setDoctorSortMode}
                  hasCustomOrder={customOrder.length > 0}
                  onEditOrder={doctorOrder.openDialog}
                  testIdPrefix="staff-plan"
                />

                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-slate-500">
                  Auswahl in den Zellen
                </DropdownMenuLabel>
                {/* Rotations are a different roster than services: they only
                    appear here when asked for. The switch is in the header
                    because it decides what every cell offers. */}
                <DropdownMenuCheckboxItem
                  checked={showRotations}
                  onCheckedChange={(checked) => { setShowRotations(checked === true); }}
                  data-testid="staff-plan-allow-rotations"
                >
                  Rotationen anbieten
                </DropdownMenuCheckboxItem>

                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-slate-500">
                  Hinweise im Plan
                </DropdownMenuLabel>
                {/* Offene Dienstwünsche erscheinen als gestrichelter Vorschlag
                    in der leeren Zelle — ein Hinweis, keine Zuweisung. */}
                <DropdownMenuCheckboxItem
                  checked={showWishSuggestions}
                  onCheckedChange={(checked) => { setShowWishSuggestions(checked === true); }}
                  data-testid="staff-plan-show-wish-suggestions"
                >
                  Wünsche als Vorschläge anzeigen
                </DropdownMenuCheckboxItem>

                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-normal text-slate-500">
                  Zeitdarstellung
                </DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={chipLabelMode}
                  onValueChange={(value) => {
                    if (isStaffPlanChipLabelMode(value)) handleChipLabelModeChange(value);
                  }}
                  data-testid="staff-plan-chip-label-mode"
                >
                  {STAFF_PLAN_CHIP_LABEL_OPTIONS.map((option) => (
                    <DropdownMenuRadioItem key={option.value} value={option.value}>
                      {option.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>

            {doctorOrder.dialog}
          </div>
        </div>

        {(legend.length > 0 || timeslotLegend.length > 0 || Object.keys(ABSENCE_ABBREVIATIONS).length > 0) && (
          <p data-testid="staff-plan-legend" className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
            {/* Service codes are only explained while the chips actually show
                them; absence codes appear in every display mode. */}
            {chipLabelMode === 'abbreviation' && legend.map((entry) => (
              <span key={entry.name}>
                <span className="font-semibold text-slate-700">{entry.code}</span> = {entry.name}
              </span>
            ))}
            {/* Time windows replace the code in the chip, so the name alone is
                not enough — the legend pairs it with its working hours. */}
            {timeslotLegend.map((entry) => (
              <span key={entry.label}>
                <span className="font-semibold text-slate-700">{entry.label}</span>
                {' = Zeitfenster'}{entry.range ? ` ${entry.range}` : ''}
              </span>
            ))}
            {Object.entries(ABSENCE_ABBREVIATIONS).map(([position, code]) => (
              <span key={position}>
                <span className="font-semibold text-slate-700">{code}</span> = {position}
              </span>
            ))}
          </p>
        )}
      </div>

      <TableScrollRegion className="max-h-[calc(100vh-220px)] min-h-0 flex-1 rounded-lg border border-slate-200 bg-surface shadow-sm print:max-h-none print:border-0 print:shadow-none">
        <table className="w-full border-collapse text-xs sm:text-sm">
          <thead className="table-sticky-head border-b border-slate-200 bg-slate-50 shadow-sm">
            <tr>
              <th
                scope="col"
                className="table-pin-left min-w-[180px] border-r border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-700"
              >
                Mitarbeiter
              </th>
              {dayColumns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  style={{ minWidth: columnWidth }}
                  className={`px-1 py-2 text-center font-semibold ${column.headerClassName} ${column.isToday ? 'ring-2 ring-inset ring-indigo-400' : ''}`}
                  title={column.holiday ? 'Feiertag' : undefined}
                >
                  <span className="block text-[10px] uppercase leading-tight text-slate-400">
                    {column.weekdayShort}
                  </span>
                  <span className="block leading-tight">
                    {column.dayLabel}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((doctor) => (
              <EmployeeRow
                key={doctor.id}
                doctor={doctor}
                listName={doctorListName(doctor.name, doctorSortMode)}
                cells={rowCellsByDoctor.get(doctor.id) ?? NO_CELLS}
                columnWidth={columnWidth}
                compact={compactChips}
                useFullName={granularity === 'day'}
                canEdit={canEdit}
                abbreviationFor={abbreviationFor}
                timeslotById={timeslotById}
                pickerGroups={pickerGroupsByDoctor.get(doctor.id) ?? absenceGroups}
                chipLabelMode={chipLabelMode}
                colorFor={entryColorFor}
                onAssign={handleAssignShift}
                onReplace={handleReplaceShift}
                onRemove={handleRemoveShift}
                showWishSuggestions={showWishSuggestions}
                onAssignSuggestion={assignFromSuggestion}
                onDecideAbsence={decideAbsenceSuggestion}
                onEditNote={handleEditNote}
                onEditMarker={setMarkerMenu}
              />
            ))}
          </tbody>
        </table>

        {rows.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-slate-500">
            Keine aktiven Mitarbeiter gefunden.
          </p>
        )}
      </TableScrollRegion>

      {isSaving && (
        <p className="mt-2 text-xs text-slate-400" role="status">Speichere Änderungen…</p>
      )}

      <OverrideConfirmDialog
        open={overrideDialog.open}
        onOpenChange={setOverrideDialogOpen}
        blockers={overrideDialog.blockers}
        warnings={overrideDialog.warnings}
        context={overrideDialog.context}
        onConfirm={confirmOverride}
        onCancel={cancelOverride}
      />

      <TimeslotSelectionDialog
        key={`${timeslotDialog.open ? 'open' : 'closed'}|${timeslotDialog.options.map((option) => option.id).join(',')}`}
        open={timeslotDialog.open}
        onOpenChange={(open) => { if (!open) closeTimeslotDialog(); }}
        description={timeslotDialog.description}
        options={timeslotDialog.options}
        allowCustomEditing={false}
        onApply={applyTimeslotSelection}
      />

      {/* Same question, same three answers as the Dienstbesetzung: it is asked
          before the write, so "Abbrechen" leaves the plan untouched. */}
      <AutoFreiReplaceDialog {...autoFreiDialogProps} />

      {/* Ein Vorschlag wird nicht sofort eingetragen — erst diese Rückfrage. */}
      <WishSuggestionDialog {...wishSuggestionPrompt.dialogProps} />
      <WishSuggestionDialog {...absenceSuggestionPrompt.dialogProps} />

      <StaffPlanNoteDialog {...cellNotes.dialogProps} />

      {/* Emoji marker of one entry chip (right click), same menu as the
          Wochenplan and Dienstbesetzung. Unter dem Raster bietet es den
          Vermerk der Zelle an, in der der Chip sitzt. */}
      <ShiftMarkerMenu
        open={markerMenu !== null}
        position={markerMenu}
        marker={markerMenu?.marker ?? null}
        onSelect={(marker) => {
          if (markerMenu) markerMutation.mutate({ id: markerMenu.shiftId, marker });
        }}
        onClose={() => { setMarkerMenu(null); }}
        onEditNote={markerMenu
          ? () => { cellNotes.openEditor(markerMenu.doctorId, markerMenu.doctorName, markerMenu.date); }
          : null}
        noteActionLabel={cellNotes.getNote(markerMenu?.doctorId, markerMenu?.date)
          ? 'Vermerk bearbeiten…'
          : 'Vermerk hinzufügen…'}
      />
    </div>
    </PlanReleaseChangesProvider>
  );
}

interface EmployeeDayCellProps {
  doctor: Doctor;
  dateStr: string;
  entries: ShiftEntry[];
  compact: boolean;
  /** The day view has room for the full service name. */
  useFullName: boolean;
  canEdit: boolean;
  abbreviationFor: (position: string) => string;
  timeslotById: Map<string, WorkplaceTimeslot>;
  pickerGroups: ShiftPickerGroup[];
  /** Places a new entry; the employee and day come from the cell. */
  onAssign: (doctorId: string, dateStr: string, position: string) => void;
  /** Replaces one existing entry with another position. */
  onReplace: (doctorId: string, entry: ShiftEntry, position: string) => void;
  onRemove: (shiftId: string) => void;
  /** Colour configured for this entry's workplace/absence, if any. */
  colorFor: (position: string) => { bg: string; text: string } | null;
  /** What the chip shows: service label, Zeitfenster name or the exact time. */
  chipLabelMode: StaffPlanChipLabelMode;
  /** Wünsche dieser Person an diesem Tag — markieren die Auswahl. */
  wishes: StaffPlanWishLike[];
  /** Planner note for this employee/day; not a Dienst. */
  note: StaffPlanCellNote | null;
  /** Offene Dienstwünsche als Vorschlag in einer leeren Zelle anzeigen. */
  showWishSuggestions: boolean;
  /** Einen Vorschlag eintragen — fragt vorher nach. */
  onAssignSuggestion: (doctorId: string, dateStr: string, suggestion: StaffPlanWishLike) => void;
  /** Offene Abwesenheitswünsche dieser Person an diesem Tag. */
  absences: AbsenceSuggestion[];
  /** Einen Abwesenheitswunsch entscheiden — fragt vorher nach. */
  onDecideAbsence: (doctorId: string, dateStr: string, suggestion: AbsenceSuggestion) => void;
  /** Opens the note editor for this cell. */
  onEditNote: (doctorId: string, doctorName: string, dateStr: string) => void;
  /** Opens the emoji-marker menu of one entry at the pointer. */
  onEditMarker: (input: {
    shiftId: string;
    marker: string | null;
    doctorId: string;
    doctorName: string;
    date: string;
  } & ShiftMarkerMenuPosition) => void;
}

interface EmployeeRowProps {
  doctor: Doctor;
  /** Row header label; follows the active sort order ("Müller, Sandra"). */
  listName: string;
  /** Pre-built cell data; keeps its identity while the row is unchanged. */
  cells: StaffPlanRowCell[];
  columnWidth: number;
  compact: boolean;
  useFullName: boolean;
  canEdit: boolean;
  abbreviationFor: (position: string) => string;
  timeslotById: Map<string, WorkplaceTimeslot>;
  pickerGroups: ShiftPickerGroup[];
  chipLabelMode: StaffPlanChipLabelMode;
  colorFor: (position: string) => { bg: string; text: string } | null;
  onAssign: (doctorId: string, dateStr: string, position: string) => void;
  onReplace: (doctorId: string, entry: ShiftEntry, position: string) => void;
  onRemove: (shiftId: string) => void;
  /** Offene Dienstwünsche als Vorschlag in einer leeren Zelle anzeigen. */
  showWishSuggestions: boolean;
  /** Einen Vorschlag eintragen — fragt vorher nach. */
  onAssignSuggestion: (doctorId: string, dateStr: string, suggestion: StaffPlanWishLike) => void;
  /** Einen Abwesenheitswunsch entscheiden — fragt vorher nach. */
  onDecideAbsence: (doctorId: string, dateStr: string, suggestion: AbsenceSuggestion) => void;
  onEditNote: (doctorId: string, doctorName: string, dateStr: string) => void;
  onEditMarker: (input: {
    shiftId: string;
    marker: string | null;
    doctorId: string;
    doctorName: string;
    date: string;
  } & ShiftMarkerMenuPosition) => void;
}

/**
 * One employee row: name plus one day cell per column.
 *
 * Memoised so that a write re-creates only the affected row instead of all
 * 90 rows × 30 cells. `cells` keeps its identity when none of its days changed
 * (see `rowCellsByDoctor`).
 */
const EmployeeRow = memo(function EmployeeRow({
  doctor,
  listName,
  cells,
  columnWidth,
  compact,
  useFullName,
  canEdit,
  abbreviationFor,
  timeslotById,
  pickerGroups,
  chipLabelMode,
  colorFor,
  onAssign,
  onReplace,
  onRemove,
  showWishSuggestions,
  onAssignSuggestion,
  onDecideAbsence,
  onEditNote,
  onEditMarker,
}: EmployeeRowProps) {
  return (
    <tr className="group hover:bg-slate-50/60">
      <th
        scope="row"
        className="table-pin-left border-r border-slate-200 bg-surface px-3 py-1.5 text-left font-medium text-slate-800 group-hover:bg-slate-50"
      >
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate">{listName}</span>
          {doctor.initials && (
            <span className="text-[10px] font-normal text-slate-400">{doctor.initials}</span>
          )}
        </span>
      </th>
      {cells.map((cell) => (
        <td
          key={cell.column.key}
          style={{ minWidth: columnWidth }}
          data-testid={`staff-plan-cell-${doctor.id}-${cell.column.dateStr}`}
          className={cell.column.cellClassName}
        >
          <EmployeeDayCell
            doctor={doctor}
            dateStr={cell.column.dateStr}
            entries={cell.entries}
            compact={compact}
            useFullName={useFullName}
            canEdit={canEdit}
            abbreviationFor={abbreviationFor}
            timeslotById={timeslotById}
            pickerGroups={pickerGroups}
            onAssign={onAssign}
            onReplace={onReplace}
            onRemove={onRemove}
            colorFor={colorFor}
            chipLabelMode={chipLabelMode}
            wishes={cell.wishes}
            note={cell.note}
            showWishSuggestions={showWishSuggestions}
            onAssignSuggestion={onAssignSuggestion}
            absences={cell.absences}
            onDecideAbsence={onDecideAbsence}
            onEditNote={onEditNote}
            onEditMarker={onEditMarker}
          />
        </td>
      ))}
    </tr>
  );
});

/**
 * One employee × one day: the entries of that day plus the way to add one.
 *
 * Memoised: the month view mounts one per employee and day (≈2,700). Every
 * prop is a primitive, a stable reference or a stable callback, so a single
 * assignment re-renders one cell instead of the whole grid.
 */
const EmployeeDayCell = memo(function EmployeeDayCell({
  doctor,
  dateStr,
  entries,
  compact,
  useFullName,
  canEdit,
  abbreviationFor,
  timeslotById,
  pickerGroups,
  onAssign,
  onReplace,
  onRemove,
  colorFor,
  chipLabelMode,
  wishes,
  note,
  showWishSuggestions,
  onAssignSuggestion,
  absences,
  onDecideAbsence,
  onEditNote,
  onEditMarker,
}: EmployeeDayCellProps) {
  // Wünsche färben die Auswahl und stehen als Hinweis über der Liste.
  const picker = useMemo(
    () => applyWishesToPickerGroups(pickerGroups, wishes),
    [pickerGroups, wishes],
  );

  // Nur in einer leeren Zelle: der Mitarbeiterplan hält einen Eintrag pro Tag,
  // ein Vorschlag neben einem bestehenden Dienst wäre ein zweiter Dienst.
  const suggestions = useMemo(
    () => (showWishSuggestions && entries.length === 0
      ? suggestionsForEmployeeDay(wishes, doctor.id, dateStr)
      : []),
    [showWishSuggestions, entries.length, wishes, doctor.id, dateStr],
  );

  return (
    <div className="relative flex min-h-[26px] flex-wrap items-center gap-0.5">
      <PlanReleaseChangeMarker date={dateStr} doctorId={doctor.id} />
      {entries.map((entry) => {
        const absence = isAbsencePosition(entry.position);
        // Abwesenheiten nennt der Helper mit ihrem Namen, Dienste mit Kürzel,
        // Zeitfenster und Arbeitszeit.
        const title = shiftTooltip(entry, timeslotById, abbreviationFor);
        const colorClassName = absence
          ? (ABSENCE_STYLES[entry.position] ?? 'bg-slate-100 border-slate-200 text-slate-700')
          : 'border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-100';
        // The day view has room for the full name, so that doubles as the
        // fallback when the wanted time information is missing.
        const shortLabel = !absence && useFullName ? entry.position : abbreviationFor(entry.position);
        const timeslot = entry.timeslot_id ? timeslotById.get(entry.timeslot_id) : null;
        const label = resolveStaffPlanChipLabel({
          mode: chipLabelMode,
          abbreviation: shortLabel,
          timeslotLabel: timeslot?.label,
          // Kompakt ("7-14"): ein Tagesspalten-Chip ist sehr schmal.
          timeRange: formatCompactTimeRange(
            entry.start_time || timeslot?.start_time,
            entry.end_time || timeslot?.end_time,
          ),
        });
        const customColor = colorFor(entry.position);
        // Eigene Zeiten (7-14 → 8-15) müssen auffallen: als rote Zeitangabe
        // neben dem Kürzel, unabhängig davon, was der Chip sonst zeigt.
        const timeDeviation = absence
          ? { isDeviation: false, standardLabel: null }
          : resolveShiftTimeDeviation(entry, toReferenceWindow(timeslot));
        const deviationTime = timeDeviation.isDeviation
          ? formatCompactTimeRange(entry.start_time, entry.end_time) || null
          : null;
        const chipTitle = timeDeviation.isDeviation
          ? `${title} · Abweichend von ${timeDeviation.standardLabel}`
          : title;
        // Der Marker hängt am Eintrag, also auch hier — der Rechtsklick ist
        // derselbe wie im Wochenplan. Der Vermerk der Zelle steht im Hover;
        // der "!"-Badge am Chip verrät, dass es ihn gibt.
        const hoverTitle = note?.content ? `${chipTitle}\n${note.content}` : chipTitle;
        const markerTitle = canEdit
          ? [hoverTitle, 'Rechtsklick: Marker setzen'].filter(Boolean).join('\n')
          : hoverTitle;
        const openMarkerMenu = canEdit
          ? (event: React.MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            onEditMarker({
              shiftId: entry.id,
              marker: entry.marker ?? null,
              doctorId: doctor.id,
              doctorName: doctor.name,
              date: dateStr,
              x: event.clientX,
              y: event.clientY,
            });
          }
          : undefined;

        if (!canEdit) {
          return (
            <EntryChip
              key={entry.id}
              label={label}
              title={hoverTitle}
              colorClassName={colorClassName}
              customColor={customColor}
              compact={compact}
              deviationTime={deviationTime}
              marker={entry.marker}
              hasNote={Boolean(note?.content)}
            />
          );
        }

        // Once a cell holds entries there is no room for a separate "+":
        // the chip itself opens the change/add/remove popover.
        return (
          <ShiftPicker
            key={entry.id}
            groups={picker.groups}
            notice={picker.notice}
            testId={`staff-plan-entry-${doctor.id}-${dateStr}-${entry.id}`}
            trigger={(
              <button
                type="button"
                title={markerTitle}
                data-testid={`staff-plan-entry-${doctor.id}-${dateStr}-${entry.id}`}
                onContextMenu={openMarkerMenu}
                className={`${entryChipClassName(customColor ? '' : colorClassName, compact)} hover:border-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400`}
                style={customColor
                  ? { backgroundColor: customColor.bg, color: customColor.text, borderColor: customColor.bg }
                  : undefined}
              >
                <span className="truncate font-medium">{label}</span>
                {deviationTime && (
                  <span className="flex-shrink-0 font-semibold text-red-600">{deviationTime}</span>
                )}
                {note?.content && <CellNoteBadge />}
                <ShiftMarkerBadge marker={entry.marker} />
              </button>
            )}
            entry={{
              onReplace: (position) => { onReplace(doctor.id, entry, position); },
              onAdd: (position) => { onAssign(doctor.id, dateStr, position); },
              onRemove: () => { onRemove(entry.id); },
            }}
          />
        );
      })}
      {/* Leere Zelle mit Vermerk: der Text ersetzt das "+" und ist selbst der
          Auslöser der Auswahl — so bleibt beides erreichbar, obwohl eine
          Monatsspalte nur 44 px breit ist. Der volle Text steht im Tooltip,
          die Zelle zeigt nur eine gekürzte Zeile. */}
      {entries.length === 0 && note?.content && !canEdit && (
        <span
          title={note.content}
          data-testid={`staff-plan-note-${doctor.id}-${dateStr}`}
          className={cellNoteClassName(compact)}
        >
          <span className="min-w-0 truncate">{note.content}</span>
        </span>
      )}

      {/* Vorschläge offener Dienstwünsche: gestrichelt und nur in einer leeren
          Zelle. Ein Klick läuft durch dieselbe Zuordnung wie eine Auswahl im
          Picker (Validierung, Override-Dialog, Auto-Frei). */}
      {suggestions.map((suggestion) => {
        const position = String(suggestion.position ?? '');
        return (
          <WishSuggestionChip
            key={`wish-suggestion-${position}`}
            label={abbreviationFor(position)}
            title={describeSuggestion(suggestion, { interactive: canEdit })}
            onClick={canEdit ? () => { onAssignSuggestion(doctor.id, dateStr, suggestion); } : undefined}
            testId={`staff-plan-wish-suggestion-${doctor.id}-${dateStr}-${position}`}
            compact={compact}
          />
        );
      })}

      {/* Beantragte Abwesenheit: dieselbe Darstellung, andere Aktion —
          „Ja“ genehmigt den Antrag, es wird kein Dienst geschrieben. Nur in
          einer leeren Zelle: der Plan hält einen Eintrag pro Tag. */}
      {entries.length === 0 && absences.map((absence) => (
        <WishSuggestionChip
          key={`absence-suggestion-${absence.id}`}
          label={ABSENCE_ABBREVIATIONS[absence.position] ?? absence.position}
          title={describeAbsenceSuggestion(absence, { interactive: canEdit })}
          onClick={canEdit ? () => { onDecideAbsence(doctor.id, dateStr, absence); } : undefined}
          testId={`staff-plan-absence-suggestion-${doctor.id}-${dateStr}-${absence.id}`}
          compact={compact}
        />
      ))}

      {canEdit && entries.length === 0 && (
        <ShiftPicker
          groups={picker.groups}
          notice={picker.notice}
          // Ohne Vermerk bleibt es beim "+"; ein Wunsch färbt es schon vor
          // dem Öffnen.
          trigger={note?.content ? (
            <button
              type="button"
              title={note.content}
              data-testid={`staff-plan-note-${doctor.id}-${dateStr}`}
              className={`${cellNoteClassName(compact)} cursor-pointer hover:border-amber-400 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400`}
            >
              <span className="min-w-0 truncate">{note.content}</span>
            </button>
          ) : undefined}
          triggerTone={picker.cellTone}
          onSelect={(position) => { onAssign(doctor.id, dateStr, position); }}
          onEditNote={() => { onEditNote(doctor.id, doctor.name, dateStr); }}
          noteActionLabel={note ? 'Vermerk bearbeiten…' : 'Vermerk hinzufügen…'}
          testId={`staff-plan-add-${doctor.id}-${dateStr}`}
        />
      )}
    </div>
  );
});
