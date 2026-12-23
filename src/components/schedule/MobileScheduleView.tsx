import { useCallback, useEffect, useState, useMemo } from 'react';
import {
    addDays,
    addMonths,
    addWeeks,
    eachDayOfInterval,
    endOfMonth,
    endOfWeek,
    format,
    getISOWeek,
    isSameDay,
    isSameMonth,
    isSameWeek,
    isWeekend,
    startOfMonth,
    startOfWeek,
} from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Calendar, User, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import EmployeeSelect from '@/components/staff/EmployeeSelect';
import { useScheduleColors } from '@/hooks/useScheduleColors';
import { useViewStateBridge } from '@/hooks/useViewState';
import type { ScheduleMobileViewState } from '@/types/viewPreferences';
import { absenceAbbreviation, createShiftAbbreviationLookup } from '@/utils/shiftAbbreviation';
import { orderCellShifts } from '@/utils/shiftStartOrder';
import { orderSections } from '@/utils/sectionOrder';
import { useSectionConfig } from '@/components/settings/SectionConfigDialog';
import type { Doctor, MyRotationAssignment, PlanReleaseChange, ShiftEntry, Workplace, WorkplaceTimeslot } from '@/types';
import { getWorkplaceCategoriesFromSettings, workplaceAllowsMultiple } from '@/utils/workplaceCategoryUtils';
import { normalizeScheduleRowPosition } from '@/components/schedule/scheduleShiftLookup';
import WishSuggestionChip from '@/components/schedule/WishSuggestionChip';
import { PlanReleaseChangeMarker, usePlanReleaseChanges } from '@/components/schedule/PlanReleaseChanges';
import {
    describeSuggestion,
    suggestionsForServiceCell,
    type SuggestionWish,
} from '@/components/schedule/wishSuggestions';
import {
    describeAbsenceSuggestion,
    type AbsenceSuggestion,
} from '@/components/schedule/absenceSuggestions';
import { releasedDestinationLabel } from '@/components/schedule/releasedChipDisplay';
import {
    mergeRotationGroupsByName,
    releasedRotationEntriesForDate,
    releasedRotationGroupsForDate,
    rotationEntriesForDoctorOn,
    rotationEntryChipLabel,
    rotationEntryChipTitle,
    rotationEntryGroupsForDate,
    rotationEntryName,
    type MobileRotationAssignment,
    type MobileRotationEntry,
    type MobileRotationWorkplace,
} from '@/components/schedule/mobileRotationEntries';

// ── Local types ────────────────────────────────────────────────────────────

interface HolidayResult {
  name: string;
}

/**
 * Lesarten derselben Daten: eine Tagesliste für alle, oder Woche/Monat einer
 * einzelnen Person. Das ganze Team passt auf einem Telefon in keine Matrix.
 */
type MobileViewMode = 'day' | 'week' | 'month';

interface MobileScheduleViewProps {
  currentDate: Date;
  setCurrentDate: React.Dispatch<React.SetStateAction<Date>>;
  /** Alle Einträge des geladenen Bereichs (± ein Monat um `currentDate`). */
  shifts: ShiftEntry[];
  doctors: Doctor[];
  workplaces: Workplace[];
  /** Zeitfenster — sortiert die Mitarbeiter einer Zeile nach Schichtbeginn. */
  workplaceTimeslots?: WorkplaceTimeslot[];
  systemSettings: { key: string; value?: string | null }[];
  isPublicHoliday: (date: Date) => HolidayResult | null;
  isSchoolHoliday: (date: Date) => HolidayResult | null;
  /** Eigene Mitarbeiterzuordnung — Vorauswahl für Woche und Monat. */
  currentUserDoctorId?: string | null;
  /** Offene Dienstwünsche, die als Vorschlag erscheinen dürfen. */
  wishes?: SuggestionWish[];
  /** Offene Abwesenheitswünsche des Zeitraums. */
  absenceSuggestions?: AbsenceSuggestion[];
  /** Anzeige-Schalter aus „Ansicht anpassen". */
  showWishSuggestions?: boolean;
  /**
   * Springerpool-Rotationen (`rotation_workplace`). Ohne diese Daten existiert
   * im Telefon-Plan keine Pool-Zeile — die Zuweisungen sind keine
   * `ShiftEntry`-Zeilen des Mandanten und tauchen deshalb nirgends auf.
   */
  rotationWorkplaces?: MobileRotationWorkplace[];
  /** Springer-Zuweisungen zu diesen Rotationen (`rotation_assignment`). */
  rotationAssignments?: MobileRotationAssignment[];
  /**
   * Eigene Pool-Einsätze, die eine Station in ihren eigenen Dienst übernommen
   * hat (`/my-assignments`, `released`). Sie sind aus `visible-rotations`
   * ausgefiltert — ohne eigenen Pfad wäre der Tag im Wochenplan unsichtbar,
   * weil der übernehmende Mandant nicht sichtbar ist.
   */
  ownReleasedRotationAssignments?: MyRotationAssignment[];
  /** Synchronisiert die sichtbare Lesart mit der Freigabeleiste des Boards. */
  onViewModeChange?: (viewMode: MobileViewMode) => void;
  onSelectedDateChange?: (date: Date) => void;
}

interface CategoryStyle {
  headerColor: string;
  cardColor: string;
}

interface CategoryGroup {
  categoryName: string;
  shifts: ShiftEntry[];
  style: CategoryStyle;
}

/** Ein Block der Tagesansicht — Reihenfolge kommt aus der Panel-Konfiguration. */
type DaySection =
  | { key: string; title: string; kind: 'category'; group: CategoryGroup }
  | { key: string; title: string; kind: 'absences' }
  | { key: string; title: string; kind: 'rotations' }
  | { key: string; title: string; kind: 'other' };

// ── Constants ──────────────────────────────────────────────────────────────

const ABSENCE_POSITIONS = ["Frei", "Krank", "Urlaub", "Schichturlaub", "Dienstreise", "Nicht verfügbar"];

const VIEW_MODES: ReadonlyArray<{ value: MobileViewMode; label: string }> = [
  { value: 'day', label: 'Tag' },
  { value: 'week', label: 'Woche' },
  { value: 'month', label: 'Monat' },
];

const WEEKDAY_LABELS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

const BUILT_IN_CATEGORY_STYLES: Record<string, CategoryStyle> = {
  'Dienste': { headerColor: 'text-blue-600', cardColor: 'bg-blue-50' },
  'Rotationen': { headerColor: 'text-emerald-600', cardColor: 'bg-emerald-50' },
  'Demonstrationen & Konsile': { headerColor: 'text-amber-600', cardColor: 'bg-amber-50' },
};

const CUSTOM_CATEGORY_STYLES: CategoryStyle[] = [
  { headerColor: 'text-indigo-600', cardColor: 'bg-indigo-50' },
  { headerColor: 'text-teal-600', cardColor: 'bg-teal-50' },
  { headerColor: 'text-rose-600', cardColor: 'bg-rose-50' },
  { headerColor: 'text-cyan-600', cardColor: 'bg-cyan-50' },
  { headerColor: 'text-violet-600', cardColor: 'bg-violet-50' },
  { headerColor: 'text-orange-600', cardColor: 'bg-orange-50' },
];

// ── Component ──────────────────────────────────────────────────────────────

export default function MobileScheduleView({ 
    currentDate, 
    setCurrentDate, 
    shifts, 
    doctors, 
    workplaces,
    workplaceTimeslots = [],
    systemSettings,
    isPublicHoliday,
    isSchoolHoliday,
    currentUserDoctorId = null,
    wishes = [],
    absenceSuggestions = [],
    showWishSuggestions = false,
    rotationWorkplaces = [],
    rotationAssignments = [],
    ownReleasedRotationAssignments = [],
    onViewModeChange,
    onSelectedDateChange,
}: MobileScheduleViewProps) {
    const [viewMode, setViewMode] = useState<MobileViewMode>('day');
    const [selectedDay, setSelectedDay] = useState<Date>(() => {
        const today = new Date();
        return isSameWeek(today, currentDate, { weekStartsOn: 1 }) ? today : currentDate;
    });

    // Person für Woche/Monat: zuerst die eigene Zuordnung, sonst die erste
    // Person der Liste — die Ansicht ist so nie leer.
    const [selectedDoctorId, setSelectedDoctorId] = useState<string>(() => (
        currentUserDoctorId ?? doctors[0]?.id ?? ''
    ));
    useEffect(() => {
        if (selectedDoctorId) return;
        const fallback = currentUserDoctorId ?? doctors[0]?.id ?? '';
        if (fallback) setSelectedDoctorId(fallback);
    }, [currentUserDoctorId, doctors, selectedDoctorId]);
    useEffect(() => {
        setSelectedDay(prev => {
            if (isSameWeek(prev, currentDate, { weekStartsOn: 1 })) {
                return prev;
            }

            const today = new Date();
            return isSameWeek(today, currentDate, { weekStartsOn: 1 }) ? today : currentDate;
        });
    }, [currentDate]);

    // Ansicht und Person bleiben erhalten: auf dem Telefon ist die gewählte
    // Lesart ("meine Woche") der Einstieg beim nächsten Besuch.
    const seedMobileView = useCallback((stored: ScheduleMobileViewState) => {
        if (stored.viewMode === 'day' || stored.viewMode === 'week' || stored.viewMode === 'month') {
            setViewMode(stored.viewMode);
        }
        // Nur übernehmen, wenn die Person noch existiert — sonst bliebe die
        // Auswahl leer.
        if (stored.doctorId && doctors.some((doctor) => doctor.id === stored.doctorId)) {
            setSelectedDoctorId(stored.doctorId);
        }
    }, [doctors]);
    useViewStateBridge<ScheduleMobileViewState>(
        'scheduleMobile',
        { viewMode: 'day', doctorId: '' },
        { viewMode, doctorId: selectedDoctorId },
        seedMobileView,
    );
    useEffect(() => {
        onViewModeChange?.(viewMode);
    }, [onViewModeChange, viewMode]);
    useEffect(() => {
        onSelectedDateChange?.(selectedDay);
    }, [onSelectedDateChange, selectedDay]);

    const weekDays = useMemo(() => {
        const start = startOfWeek(currentDate, { weekStartsOn: 1 });
        return Array.from({ length: 7 }).map((_, i) => addDays(start, i));
    }, [currentDate]);

    const selectedDateStr = format(selectedDay, 'yyyy-MM-dd');
    
    const dayShifts = useMemo(() => {
        return shifts.filter(s => s.date === selectedDateStr);
    }, [shifts, selectedDateStr]);

    const releaseChanges = usePlanReleaseChanges();
    const dayReleaseGroups = useMemo(() => {
        const groups = new Map<string, PlanReleaseChange>();
        for (const change of releaseChanges) {
            if (change.date.slice(0, 10) !== selectedDateStr) continue;
            const representedByShift = dayShifts.some((shift) =>
                shift.position === change.position &&
                (shift.doctor_id == null || String(shift.doctor_id) === String(change.doctor_id ?? '')),
            );
            if (representedByShift) continue;
            const key = JSON.stringify([change.position ?? null, change.doctor_id ?? null]);
            if (!groups.has(key)) groups.set(key, change);
        }
        return Array.from(groups.values());
    }, [dayShifts, releaseChanges, selectedDateStr]);

    // Group shifts by category (dynamically from workplaces + custom categories)
    const absenceShifts = useMemo(() =>
        dayShifts.filter(s => ABSENCE_POSITIONS.includes(s.position)),
        [dayShifts]
    );

    const categoryGroups = useMemo((): CategoryGroup[] => {
        const customCategories = getWorkplaceCategoriesFromSettings(systemSettings);
        const builtInNames = ['Dienste', 'Rotationen', 'Demonstrationen & Konsile'];
        const allCategoryNames = [...new Set([...builtInNames, ...customCategories.map(c => c.name)])];

        const groups: CategoryGroup[] = [];

        for (let i = 0; i < allCategoryNames.length; i++) {
            const categoryName = allCategoryNames[i];
            const categoryShifts = dayShifts.filter(s => {
                const wp = workplaces.find(w => w.name === s.position);
                return wp?.category === categoryName;
            });
            if (categoryShifts.length === 0) continue;

            // Group by workplace so the employees of one Dienst stay together,
            // and inside a group follow the shift start — the day runs
            // Früh → Spät → Nacht.
            const timeslotById = new Map(workplaceTimeslots.map((slot) => [slot.id, slot]));
            const startOf = (shift: ShiftEntry): string | null => {
                if (shift.start_time) return shift.start_time;
                const slot = shift.timeslot_id ? timeslotById.get(shift.timeslot_id) : null;
                if (slot?.start_time) return slot.start_time;
                const workplace = workplaces.find(w => w.name === shift.position) as (Workplace & { timeslots_enabled?: boolean }) | undefined;
                if (!workplace?.timeslots_enabled) return null;
                return workplaceTimeslots.find(slot => slot.workplace_id === workplace.id)?.start_time ?? null;
            };
            const byPosition = new Map<string, ShiftEntry[]>();
            for (const shift of categoryShifts) {
                const list = byPosition.get(shift.position);
                if (list) list.push(shift);
                else byPosition.set(shift.position, [shift]);
            }
            const sorted = [...byPosition.entries()]
                .sort(([left], [right]) => left.localeCompare(right, 'de', { sensitivity: 'base' }))
                .flatMap(([, group]) => orderCellShifts(group, startOf));

            const style = BUILT_IN_CATEGORY_STYLES[categoryName]
                ?? CUSTOM_CATEGORY_STYLES[(i - builtInNames.length) % CUSTOM_CATEGORY_STYLES.length];

            groups.push({ categoryName, shifts: sorted, style });
        }

        return groups;
    }, [dayShifts, workplaces, systemSettings, workplaceTimeslots]);

    const otherShifts = useMemo(() =>
        dayShifts.filter(s =>
            !ABSENCE_POSITIONS.includes(s.position) &&
            !s.position.startsWith('__') &&
            !workplaces.some(w => w.name === s.position)
        ),
        [dayShifts, workplaces]
    );

    /**
     * Springerpool-Zellen des Tages. Sie sind keine `ShiftEntry`-Zeilen und
     * würden in der Tagesansicht sonst komplett fehlen — auch dann, wenn der
     * Tag ansonsten leer ist.
     */
    const dayRotationGroups = useMemo(
        () => rotationEntryGroupsForDate(rotationAssignments, rotationWorkplaces, selectedDateStr),
        [rotationAssignments, rotationWorkplaces, selectedDateStr],
    );

    /**
     * Dieselbe Trennung wie im Desktop-Board: der Pool-Planer (`canWrite`)
     * sieht seine Zeilen im Bereich „Rotationen", die Station und der normale
     * Pool-Mitarbeiter sehen ihre Zeile in „Pool-Rotationen".
     */
    const plannerRotationGroups = useMemo(
        () => dayRotationGroups.filter((group) => group.workplace.canWrite === true),
        [dayRotationGroups],
    );
    const wardRotationGroups = useMemo(() => {
        const groups = dayRotationGroups.filter((group) => group.workplace.canWrite !== true);
        // Eigene, von einer Station übernommene Einsätze stehen nicht in
        // `visible-rotations` (freigegeben) und fehlen hier sonst ganz.
        if (!currentUserDoctorId) return groups;
        return mergeRotationGroupsByName(
            groups,
            releasedRotationGroupsForDate(ownReleasedRotationAssignments, selectedDateStr),
        );
    }, [dayRotationGroups, currentUserDoctorId, ownReleasedRotationAssignments, selectedDateStr]);

    // Die Panel-Konfiguration (Einstellungen → Abschnitte) bestimmt auch auf
    // dem Telefon die Reihenfolge der Blöcke — sonst wichen Handy und Desktop
    // voneinander ab. Unbekannte Blöcke landen vor „Sonstiges".
    const { getSectionName, getSectionOrder } = useSectionConfig();
    const orderedDaySections = useMemo((): DaySection[] => {
        const sections: DaySection[] = categoryGroups.map((group) => ({
            key: `category:${group.categoryName}`,
            title: group.categoryName,
            kind: 'category',
            group,
        }));
        if (wardRotationGroups.length > 0) {
            sections.push({ key: 'rotations', title: 'Pool-Rotationen', kind: 'rotations' });
        }
        // Ohne lokale Rotations-Dienste gibt es keine „Rotationen"-Karte, in der
        // die Pool-Zeilen des Planers stehen könnten — dann eigener Block.
        if (plannerRotationGroups.length > 0 && !sections.some((section) => section.title === 'Rotationen')) {
            sections.push({ key: 'planner-rotations', title: 'Rotationen', kind: 'rotations' });
        }
        if (absenceShifts.length > 0) {
            sections.push({ key: 'absences', title: 'Abwesenheiten', kind: 'absences' });
        }
        if (otherShifts.length > 0) {
            sections.push({ key: 'other', title: 'Sonstiges', kind: 'other' });
        }
        return orderSections(sections, getSectionOrder(), (section) => section.title);
    }, [categoryGroups, wardRotationGroups, plannerRotationGroups, absenceShifts, otherShifts, getSectionOrder]);

    const getDoctor = (id: string | undefined | null): Doctor | undefined => doctors.find(d => d.id === id);

    /**
     * `/my-assignments` is personal data, so ward-owned stints may only be
     * shown while the selected person is the caller himself.
     */
    const isOwnDoctor = (doctor: Doctor | undefined | null): boolean =>
        Boolean(doctor && currentUserDoctorId && doctor.id === currentUserDoctorId);

    // ── Woche/Monat: Einträge je Person und Tag, Farbe und Kürzel ──────────
    const shiftsByDoctorAndDate = useMemo(() => {
        const map = new Map<string, ShiftEntry[]>();
        for (const shift of shifts) {
            const key = `${shift.doctor_id}|${String(shift.date).slice(0, 10)}`;
            const list = map.get(key) ?? [];
            list.push(shift);
            map.set(key, list);
        }
        return map;
    }, [shifts]);

    const shiftsForDoctorOn = useCallback(
        (doctorId: string, day: Date): ShiftEntry[] => (
            shiftsByDoctorAndDate.get(`${doctorId}|${format(day, 'yyyy-MM-dd')}`) ?? []
        ),
        [shiftsByDoctorAndDate],
    );

    // Dieselben Farben wie in den großen Ansichten, damit ein Dienst überall
    // gleich aussieht; ohne konfigurierte Farbe bleibt es neutral.
    const { workplaceColor, absenceColor } = useScheduleColors();
    const abbreviationFor = useMemo(
        () => createShiftAbbreviationLookup(workplaces),
        [workplaces],
    );

    const entryChipStyle = useCallback((shift: ShiftEntry): { label: string; bg: string; text: string } => {
        const absence = ABSENCE_POSITIONS.includes(shift.position);
        const color = absence ? absenceColor(shift.position) : workplaceColor(shift.position);
        const abbreviation = (absence ? absenceAbbreviation(shift.position) : null)
            ?? abbreviationFor(shift.position);
        return {
            label: abbreviation || normalizeScheduleRowPosition(shift.position),
            bg: color?.bg ?? (absence ? '#f1f5f9' : '#eff6ff'),
            text: color?.text ?? (absence ? '#334155' : '#1e3a8a'),
        };
    }, [abbreviationFor, absenceColor, workplaceColor]);

    const selectedDoctor = getDoctor(selectedDoctorId);

    const doctorOptions = useMemo(() => (
        doctors.map((doctor) => ({
            value: doctor.id,
            label: doctor.name,
            triggerLabel: doctor.initials ? `${doctor.name} (${doctor.initials})` : doctor.name,
            description: doctor.role || undefined,
            searchText: [doctor.role, doctor.initials].filter(Boolean).join(' '),
            sortLabel: doctor.name,
        }))
    ), [doctors]);

    /** Ein Tag, eine Woche oder ein Monat weiter — je nach Ansicht. */
    const step = (direction: 1 | -1) => {
        if (viewMode === 'month') {
            setCurrentDate((current) => addMonths(current, direction));
            return;
        }
        if (viewMode === 'week') {
            setCurrentDate((current) => addWeeks(current, direction));
            return;
        }
        // Tagesansicht: eine Woche weiter, derselbe Wochentag bleibt gewählt.
        setSelectedDay((day) => addDays(day, direction * 7));
        setCurrentDate((current) => addDays(current, direction * 7));
    };

    /** Zurück zum heute angezeigten Zeitraum — auf dem Telefon der häufigste Wunsch. */
    const jumpToToday = () => {
        const today = new Date();
        setCurrentDate(today);
        setSelectedDay(today);
    };

    const isCurrentPeriod = viewMode === 'month'
        ? isSameMonth(currentDate, new Date())
        : viewMode === 'week'
            ? isSameWeek(currentDate, new Date(), { weekStartsOn: 1 })
            : isSameDay(selectedDay, new Date());

    const periodLabel = (() => {
        if (viewMode === 'month') return format(currentDate, 'MMMM yyyy', { locale: de });
        if (viewMode === 'week') {
            const start = startOfWeek(currentDate, { weekStartsOn: 1 });
            const end = addDays(start, 6);
            return `KW ${getISOWeek(start)} · ${format(start, 'dd.MM.')}–${format(end, 'dd.MM.yyyy')}`;
        }
        return format(selectedDay, 'd. MMMM yyyy', { locale: de });
    })();

    const renderShiftCard = (shift: ShiftEntry, colorClass: string = "bg-slate-100") => {
        const doctor = getDoctor(shift.doctor_id);
        if (!doctor) return null;

        return (
            <div key={shift.id} className={`relative flex items-center justify-between p-3 rounded-lg ${colorClass}`}>
                <PlanReleaseChangeMarker date={shift.date} position={shift.position} doctorId={shift.doctor_id ?? undefined} />
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-surface flex items-center justify-center font-bold text-sm shadow-sm">
                        {doctor.initials || doctor.name.substring(0, 2)}
                    </div>
                    <div>
                        <div className="font-medium text-sm">{doctor.name}</div>
                        <div className="text-xs text-slate-500">{doctor.role}</div>
                    </div>
                </div>
                <Badge variant="outline" className="text-xs">
                    {normalizeScheduleRowPosition(shift.position)}
                </Badge>
            </div>
        );
    };

    /** Ein Eintrag als kleiner farbiger Chip (für Woche und Monat). */
    const renderEntryChip = (shift: ShiftEntry) => {
        const chip = entryChipStyle(shift);
        return (
            <span
                key={shift.id}
                className="inline-flex max-w-full items-center rounded px-1 py-0.5 text-[10px] font-medium leading-tight"
                style={{ backgroundColor: chip.bg, color: chip.text }}
                title={normalizeScheduleRowPosition(shift.position)}
            >
                <span className="truncate">{chip.label}</span>
            </span>
        );
    };

    /**
     * Eine Springerpool-Zelle in der Tagesansicht. Der Name kann von einem
     * fremden Mandanten kommen (Pool-Springer auf einer Stationszeile), deshalb
     * stehen Name und Kürzel bereits auf der Zuweisung.
     *
     * Ein *übernommener* Einsatz (Station hat ihn in einen eigenen Dienst
     * geholt) ist dagegen die eigene Zeile des Mitarbeiters: dort trägt der
     * Eintrag keinen Namen, sondern das Ziel.
     */
    const renderRotationCard = (entry: MobileRotationEntry) => {
        const { assignment, workplace } = entry;

        if (entry.released) {
            // Kein Hover auf dem Telefon: "wo und wann" steht sichtbar im Text,
            // die geänderte Farbe markiert den übernommenen Einsatz.
            const hasIdentity = Boolean(entry.assignment.employee_id || entry.assignment.employee_name);
            const name = hasIdentity ? rotationEntryName(entry) : null;
            const destination = releasedDestinationLabel(entry);
            const subtitle = [entry.slotLabel, destination, 'von der Station übernommen']
                .filter(Boolean)
                .join(' · ');

            return (
                <div
                    key={assignment.id}
                    data-testid={`mobile-rotation-${assignment.id}`}
                    data-released="true"
                    className="flex min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden rounded-lg border border-dashed border-emerald-300 bg-emerald-50 p-3"
                >
                    <div className={name ? 'flex min-w-0 flex-1 items-center gap-3' : 'min-w-0 flex-1'}>
                        {name && (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-bold shadow-sm">
                                {assignment.employee_initials || name.substring(0, 2)}
                            </div>
                        )}
                        <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium break-words">{name ?? workplace.name}</div>
                            <div className="text-xs text-slate-500 break-words">{subtitle || 'Rotation'}</div>
                        </div>
                    </div>
                    <div className="shrink-0 text-right">
                        <div className={`text-sm font-semibold ${entry.isDeviation ? 'text-red-600' : 'text-slate-700'}`}>
                            {entry.timeLabel ?? 'Zeit offen'}
                        </div>
                    </div>
                </div>
            );
        }

        const name = rotationEntryName(entry);
        const subtitle = [entry.slotLabel, workplace.name].filter(Boolean).join(' · ');

        return (
            <div
                key={assignment.id}
                data-testid={`mobile-rotation-${assignment.id}`}
                className="flex min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden rounded-lg bg-indigo-50 p-3"
            >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-sm font-bold shadow-sm">
                        {assignment.employee_initials || name.substring(0, 2)}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium break-words">{name}</div>
                        <div className="text-xs text-slate-500 break-words">{subtitle || 'Rotation'}</div>
                    </div>
                </div>
                <div className="shrink-0 text-right">
                    <div className={`text-sm font-semibold ${entry.isDeviation ? 'text-red-600' : 'text-slate-700'}`}>
                        {entry.timeLabel ?? 'Zeit offen'}
                    </div>
                </div>
            </div>
        );
    };

    /**
     * Springerpool-Eintrag als Chip für Woche und Monat. Diese Ansichten zeigen
     * eine Person — der Chip nennt deshalb das Ziel (Rotation) statt des
     * eigenen Namens.
     */
    const renderRotationChip = (entry: MobileRotationEntry) => (
        <span
            key={entry.assignment.id}
            data-testid={`mobile-rotation-chip-${entry.assignment.id}`}
            data-released={entry.released ? 'true' : undefined}
            className={`inline-flex min-w-0 max-w-full items-center rounded border px-1 py-0.5 text-[10px] font-medium leading-tight ${
                entry.released
                    ? 'border-dashed border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-700'
            }`}
            title={rotationEntryChipTitle(entry)}
        >
            <span className="min-w-0 whitespace-normal break-words">{rotationEntryChipLabel(entry)}</span>
        </span>
    );

    const isHoliday = isPublicHoliday(selectedDay);
    const isSchoolHol = isSchoolHoliday(selectedDay);

    /**
     * Dienstwünsche, die an diesem Tag in eine freie Zelle passen würden.
     * Die Telefonansicht zeigt sie nur — zugewiesen wird auf dem Desktop.
     */
    const daySuggestions = useMemo(() => {
        if (!showWishSuggestions) return [];
        const busy = new Set<string>();
        for (const shift of dayShifts) {
            if (shift.doctor_id) busy.add(shift.doctor_id);
        }
        const positions = [...new Set(
            wishes
                .map((wish) => wish.position)
                .filter((position): position is string => Boolean(position)),
        )];
        const seen = new Set<string>();
        const result: Array<{ wish: SuggestionWish; position: string }> = [];
        for (const position of positions) {
            const workplace = workplaces.find((entry) => entry.name === position);
            const shiftsInPosition = dayShifts.filter((shift) => shift.position === position);
            const assignedDoctorIds = new Set<string>();
            for (const shift of shiftsInPosition) {
                if (shift.doctor_id) assignedDoctorIds.add(shift.doctor_id);
            }
            const fitting = suggestionsForServiceCell(wishes, {
                date: selectedDateStr,
                position,
                assignedDoctorIds,
                busyDoctorIds: busy,
                allowsMultiple: workplace
                    ? workplaceAllowsMultiple(workplace, getWorkplaceCategoriesFromSettings(systemSettings))
                    : false,
                occupancy: shiftsInPosition.length,
            });
            for (const wish of fitting) {
                const key = `${wish.doctor_id}|${position}`;
                if (seen.has(key)) continue;
                seen.add(key);
                result.push({ wish, position });
            }
        }
        return result;
    }, [showWishSuggestions, wishes, dayShifts, workplaces, systemSettings, selectedDateStr]);

    /**
     * Beantragte Abwesenheiten des Tages. Wie die Dienstwünsche nur ein
     * Hinweis — entschieden wird am Desktop.
     */
    const dayAbsenceSuggestions = useMemo(() => {
        if (!showWishSuggestions) return [];
        return absenceSuggestions.filter((entry) => (
            entry.date === selectedDateStr
            && !dayShifts.some((shift) => shift.doctor_id === entry.doctorId)
        ));
    }, [showWishSuggestions, absenceSuggestions, selectedDateStr, dayShifts]);

    return (
        <div className="flex flex-col h-full bg-slate-50">
            {/* Header with Date Navigation */}
            <div className="bg-surface border-b border-slate-200 p-4 sticky top-0 z-10">
                {/* Tag / Woche / Monat */}
                <div className="mb-3 flex rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Ansicht">
                    {VIEW_MODES.map((mode) => (
                        <button
                            key={mode.value}
                            type="button"
                            role="tab"
                            aria-selected={viewMode === mode.value}
                            onClick={() => { setViewMode(mode.value); }}
                            className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                                viewMode === mode.value
                                    ? 'bg-surface text-indigo-700 shadow-sm'
                                    : 'text-slate-600'
                            }`}
                        >
                            {mode.label}
                        </button>
                    ))}
                </div>

                <div className="mb-4 flex items-center justify-between">
                    <Button variant="ghost" size="icon" onClick={() => { step(-1); }} aria-label="Zurück">
                        <ChevronLeft className="h-5 w-5" />
                    </Button>
                    <div className="min-w-0 flex-1 px-2 text-center">
                        {viewMode === 'day' && (
                            <div className="font-bold text-lg">
                                {format(selectedDay, 'EEEE', { locale: de })}
                            </div>
                        )}
                        <div className={`truncate ${viewMode === 'day' ? 'text-sm text-slate-500' : 'font-bold text-lg'}`}>
                            {periodLabel}
                        </div>
                        {!isCurrentPeriod && (
                            <button
                                type="button"
                                onClick={jumpToToday}
                                className="mt-0.5 text-[11px] font-medium text-indigo-600 underline decoration-dotted underline-offset-2"
                            >
                                zu heute
                            </button>
                        )}
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => { step(1); }} aria-label="Weiter">
                        <ChevronRight className="h-5 w-5" />
                    </Button>
                </div>

                {/* Woche und Monat zeigen eine Person — das ganze Team wäre auf
                    einem Telefon unlesbar. */}
                {viewMode !== 'day' && (
                    <div className="mb-3">
                        <EmployeeSelect
                            value={selectedDoctorId}
                            onValueChange={setSelectedDoctorId}
                            options={doctorOptions}
                            placeholder="Person auswählen"
                            searchPlaceholder="Person suchen..."
                            triggerClassName="w-full"
                            triggerTestId="mobile-schedule-doctor-select"
                            optionTestIdPrefix="mobile-schedule-doctor-option-"
                        />
                    </div>
                )}

                {/* Week Day Selector — nur in der Tagesansicht nötig */}
                {viewMode === 'day' && (
                <div className="flex gap-1 overflow-x-auto pb-2 -mx-4 px-4">
                    {weekDays.map(day => {
                        const isSelected = isSameDay(day, selectedDay);
                        const isToday = isSameDay(day, new Date());
                        const isWeekendDay = isWeekend(day);
                        const dayHoliday = isPublicHoliday(day);

                        return (
                            <button
                                key={day.toISOString()}
                                data-testid={`mobile-schedule-day-${format(day, 'yyyy-MM-dd')}`}
                                onClick={() => { setSelectedDay(day); }}
                                className={`flex-shrink-0 w-12 py-2 rounded-lg text-center transition-colors ${
                                    isSelected 
                                        ? 'bg-indigo-600 text-white' 
                                        : isToday 
                                            ? 'bg-indigo-100 text-indigo-700'
                                            : dayHoliday
                                                ? 'bg-blue-50 text-blue-700'
                                                : isWeekendDay
                                                    ? 'bg-orange-50 text-orange-700'
                                                    : 'bg-surface text-slate-700 border border-slate-200'
                                }`}
                            >
                                <div className="text-[10px] font-medium uppercase">
                                    {format(day, 'EEE', { locale: de })}
                                </div>
                                <div className="text-lg font-bold">
                                    {format(day, 'd')}
                                </div>
                            </button>
                        );
                    })}
                </div>
                )}

                {viewMode === 'day' && (isHoliday || isSchoolHol) && (
                    <div className={`mt-2 text-xs py-1 px-2 rounded text-center ${isHoliday ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>
                        {isHoliday ? '🎉 Feiertag' : '🏫 Schulferien'}
                    </div>
                )}
            </div>

            {/* Content */}
            {viewMode === 'day' && (
            <ScrollArea className="flex-1 p-4">
                <div className="space-y-4">
                    {/* Offene Dienstwünsche: gestrichelt, nicht Teil der
                        Besetzung. Zugewiesen wird auf dem Desktop. */}
                    {(daySuggestions.length > 0 || dayAbsenceSuggestions.length > 0) && (
                        <Card data-testid="mobile-wish-suggestions">
                            <CardHeader className="pb-2">
                                <CardTitle className="text-sm flex items-center gap-2 text-indigo-600">
                                    <MapPin className="w-4 h-4" />
                                    Dienstwünsche (Vorschläge)
                                </CardTitle>
                            </CardHeader>
                            <CardContent className="space-y-2">
                                {dayAbsenceSuggestions.map((absence) => {
                                    const doctor = getDoctor(absence.doctorId);
                                    return (
                                        <WishSuggestionChip
                                            key={`mobile-absence-suggestion-${absence.id}`}
                                            label={`${doctor?.name ?? absence.doctorId} · ${absence.position}`}
                                            title={describeAbsenceSuggestion(absence, { interactive: false })}
                                            testId={`mobile-absence-suggestion-${absence.id}`}
                                        />
                                    );
                                })}
                                {daySuggestions.map(({ wish, position }) => {
                                    const doctor = getDoctor(wish.doctor_id);
                                    return (
                                        <WishSuggestionChip
                                            key={`mobile-wish-suggestion-${wish.doctor_id}-${position}`}
                                            label={`${doctor?.name ?? String(wish.doctor_id ?? '')} · ${abbreviationFor(position)}`}
                                            title={describeSuggestion(wish, { interactive: false })}
                                            testId={`mobile-wish-suggestion-${wish.doctor_id}-${position}`}
                                        />
                                    );
                                })}
                            </CardContent>
                        </Card>
                    )}
                    {/* Dienste, Rotationen, eigene Bereiche, Abwesenheiten und
                        Sonstiges — in der Reihenfolge der Panel-Konfiguration. */}
                    {orderedDaySections.map((section) => {
                        if (section.kind === 'category') {
                            const byPosition = new Map<string, ShiftEntry[]>();
                            for (const shift of section.group.shifts) {
                                const existing = byPosition.get(shift.position) ?? [];
                                existing.push(shift);
                                byPosition.set(shift.position, existing);
                            }

                            return (
                                <Card key={section.key}>
                                    <CardHeader className="pb-2">
                                        <CardTitle className={`text-sm flex items-center gap-2 ${section.group.style.headerColor}`}>
                                            <MapPin className="w-4 h-4" />
                                            {getSectionName(section.title)}
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        {Array.from(byPosition.entries()).map(([position, posShifts]) => (
                                            <div key={position}>
                                                {byPosition.size > 1 && (
                                                    <div className="text-xs font-semibold text-slate-500 mb-1 uppercase tracking-wide">{position}</div>
                                                )}
                                                <div className="space-y-2">
                                                    {posShifts.map(s => renderShiftCard(s, section.group.style.cardColor))}
                                                </div>
                                            </div>
                                        ))}
                                        {/* Pool-Rotationszeilen des Planers gehören wie
                                            auf dem Desktop in „Rotationen“. */}
                                        {section.title === 'Rotationen' && plannerRotationGroups.map((group) => (
                                            <div key={`planner-rotation-${group.workplace.id}`} className="min-w-0">
                                                <div className="mb-1 truncate text-xs font-semibold uppercase tracking-wide text-slate-500">
                                                    {group.workplace.name}
                                                </div>
                                                <div className="space-y-2">
                                                    {group.entries.map(renderRotationCard)}
                                                </div>
                                            </div>
                                        ))}
                                    </CardContent>
                                </Card>
                            );
                        }

                        if (section.kind === 'rotations') {
                            const groups = section.title === 'Rotationen'
                                ? plannerRotationGroups
                                : wardRotationGroups;
                            return (
                                <Card key={section.key} data-testid="mobile-rotation-section">
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-sm flex items-center gap-2 text-indigo-600">
                                            <MapPin className="w-4 h-4" />
                                            {getSectionName(section.title)}
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-3">
                                        {groups.map((group) => (
                                            <div key={group.workplace.id} className="min-w-0">
                                                <div className="mb-1 truncate text-xs font-semibold uppercase tracking-wide text-slate-500">
                                                    {group.workplace.name}
                                                </div>
                                                <div className="space-y-2">
                                                    {group.entries.map(renderRotationCard)}
                                                </div>
                                            </div>
                                        ))}
                                    </CardContent>
                                </Card>
                            );
                        }

                        if (section.kind === 'absences') {
                            return (
                                <Card key={section.key}>
                                    <CardHeader className="pb-2">
                                        <CardTitle className="text-sm flex items-center gap-2">
                                            <User className="w-4 h-4 text-slate-600" />
                                            {getSectionName('Abwesenheiten')}
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-2">
                                        {absenceShifts.map(s => {
                                            let color = "bg-slate-100";
                                            const displayPosition = normalizeScheduleRowPosition(s.position);
                                            if (displayPosition === "Urlaub") color = "bg-green-50";
                                            else if (displayPosition === "Krank") color = "bg-red-50";
                                            else if (displayPosition === "Frei") color = "bg-yellow-50";
                                            return renderShiftCard(s, color);
                                        })}
                                    </CardContent>
                                </Card>
                            );
                        }

                        return (
                            <Card key={section.key}>
                                <CardHeader className="pb-2">
                                    <CardTitle className="text-sm flex items-center gap-2 text-purple-600">
                                        <Calendar className="w-4 h-4" />
                                        {getSectionName('Sonstiges')}
                                    </CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-2">
                                    {otherShifts.map(s => renderShiftCard(s, "bg-purple-50"))}
                                </CardContent>
                            </Card>
                        );
                    })}

                    {dayReleaseGroups.length > 0 && (
                        <Card data-testid="mobile-day-release-changes">
                            <CardContent className="space-y-2 py-3">
                                {dayReleaseGroups.map((change) => {
                                    const key = JSON.stringify([change.position ?? null, change.doctor_id ?? null]);
                                    return (
                                        <div key={key} className="relative h-6">
                                            <PlanReleaseChangeMarker
                                                date={selectedDateStr}
                                                position={change.position ?? undefined}
                                                doctorId={change.doctor_id ?? undefined}
                                            />
                                        </div>
                                    );
                                })}
                            </CardContent>
                        </Card>
                    )}

                    {dayShifts.length === 0 && dayRotationGroups.length === 0 && (
                        <div className="relative text-center py-12 text-slate-400">
                            <Calendar className="w-12 h-12 mx-auto mb-3 opacity-30" />
                            <p>Keine Einträge für diesen Tag</p>
                        </div>
                    )}
                </div>
            </ScrollArea>
            )}

            {/* Woche einer Person: Tag für Tag untereinander */}
            {viewMode === 'week' && (
                <ScrollArea className="flex-1 p-4">
                    {!selectedDoctor ? (
                        <div className="text-center py-12 text-slate-400">Bitte eine Person auswählen.</div>
                    ) : (
                        <div className="space-y-3">
                            {weekDays.map((day) => {
                                const entries = shiftsForDoctorOn(selectedDoctor.id, day);
                                // Springerpool-Stints derselben Person: sie stehen
                                // nicht in `shifts` und wären hier sonst unsichtbar.
                                const rotationEntries = rotationEntriesForDoctorOn(
                                    rotationAssignments,
                                    rotationWorkplaces,
                                    selectedDoctor,
                                    format(day, 'yyyy-MM-dd'),
                                );
                                // Eigene, von einer Station übernommene Pool-Einsätze.
                                // Bereits angezeigte Zuweisungen fallen raus (kein Doppel-Chip).
                                const releasedEntries = isOwnDoctor(selectedDoctor)
                                    ? releasedRotationEntriesForDate(
                                        ownReleasedRotationAssignments,
                                        format(day, 'yyyy-MM-dd'),
                                        rotationEntries.map((entry) => entry.assignment.id),
                                    )
                                    : [];
                                const entryCount = entries.length + rotationEntries.length + releasedEntries.length;
                                const holiday = isPublicHoliday(day);
                                const isToday = isSameDay(day, new Date());
                                return (
                                    <Card key={day.toISOString()} className={`relative ${isToday ? 'border-indigo-300' : ''}`}>
                                        <CardContent className="flex items-start gap-3 p-3">
                                            <PlanReleaseChangeMarker date={format(day, 'yyyy-MM-dd')} doctorId={selectedDoctor.id} />
                                            <button
                                                type="button"
                                                onClick={() => { setSelectedDay(day); setViewMode('day'); }}
                                                className={`flex w-12 shrink-0 flex-col items-center rounded-lg py-1 ${
                                                    isToday
                                                        ? 'bg-indigo-600 text-white'
                                                        : holiday
                                                            ? 'bg-blue-50 text-blue-700'
                                                            : isWeekend(day)
                                                                ? 'bg-orange-50 text-orange-700'
                                                                : 'bg-slate-100 text-slate-600'
                                                }`}
                                            >
                                                <span className="text-[10px] font-medium uppercase">{format(day, 'EE', { locale: de })}</span>
                                                <span className="text-lg font-bold leading-none">{format(day, 'd')}</span>
                                            </button>
                                            <div className="min-w-0 flex-1">
                                                <div className="mb-1 flex items-baseline justify-between gap-2 text-xs text-slate-500">
                                                    <span className="truncate">
                                                        {holiday ? holiday.name : format(day, 'MMMM', { locale: de })}
                                                    </span>
                                                    {entryCount > 0 && (
                                                        <span className="shrink-0 text-[10px] text-slate-400">
                                                            {entryCount} {entryCount === 1 ? 'Eintrag' : 'Einträge'}
                                                        </span>
                                                    )}
                                                </div>
                                                {entryCount === 0 ? (
                                                    <span className="text-xs text-slate-300">keine Einträge</span>
                                                ) : (
                                                    <div className="flex flex-wrap gap-1">
                                                        {entries.map(renderEntryChip)}
                                                        {rotationEntries.map(renderRotationChip)}
                                                        {releasedEntries.map(renderRotationChip)}
                                                    </div>
                                                )}
                                            </div>
                                        </CardContent>
                                    </Card>
                                );
                            })}
                        </div>
                    )}
                </ScrollArea>
            )}

            {/* Monat einer Person: 7 Spalten, Wochen als Zeilen — wie in der Wunschkiste */}
            {viewMode === 'month' && (() => {
                const monthStart = startOfMonth(currentDate);
                const monthDays = eachDayOfInterval({
                    start: startOfWeek(monthStart, { weekStartsOn: 1 }),
                    end: endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }),
                });
                const weeks: Date[][] = [];
                for (let index = 0; index < monthDays.length; index += 7) {
                    weeks.push(monthDays.slice(index, index + 7));
                }

                return (
                    <ScrollArea className="flex-1 p-3">
                        {!selectedDoctor ? (
                            <div className="text-center py-12 text-slate-400">Bitte eine Person auswählen.</div>
                        ) : (
                            <>
                                <div className="rounded-lg border border-slate-200 bg-surface p-2">
                                    <div className="mb-1 grid grid-cols-7 gap-1">
                                        {WEEKDAY_LABELS.map((label) => (
                                            <div key={label} className="text-center text-[10px] font-semibold uppercase text-slate-400">
                                                {label}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="space-y-1">
                                        {weeks.map((week) => (
                                            <div key={week[0].toISOString()} className="grid grid-cols-7 gap-1">
                                                {week.map((day) => {
                                                    const entries = shiftsForDoctorOn(selectedDoctor.id, day);
                                                    const rotationEntries = rotationEntriesForDoctorOn(
                                                        rotationAssignments,
                                                        rotationWorkplaces,
                                                        selectedDoctor,
                                                        format(day, 'yyyy-MM-dd'),
                                                    );
                                                    const releasedEntries = isOwnDoctor(selectedDoctor)
                                                        ? releasedRotationEntriesForDate(
                                                            ownReleasedRotationAssignments,
                                                            format(day, 'yyyy-MM-dd'),
                                                            rotationEntries.map((entry) => entry.assignment.id),
                                                        )
                                                        : [];
                                                    const entryCount = entries.length + rotationEntries.length + releasedEntries.length;
                                                    const inMonth = isSameMonth(day, currentDate);
                                                    const isToday = isSameDay(day, new Date());
                                                    const holiday = isPublicHoliday(day);
                                                    return (
                                                        <div key={day.toISOString()} className="relative">
                                                            <button
                                                                type="button"
                                                                onClick={() => { setSelectedDay(day); setViewMode('day'); }}
                                                            className={`flex min-h-[52px] flex-col items-start gap-0.5 rounded border p-1 text-left transition-colors ${
                                                                isToday
                                                                    ? 'border-indigo-500 bg-indigo-50'
                                                                    : holiday
                                                                        ? 'border-blue-200 bg-blue-50/60'
                                                                        : isWeekend(day)
                                                                            ? 'border-orange-100 bg-orange-50/40'
                                                                            : 'border-slate-200 bg-surface'
                                                            } ${inMonth ? '' : 'opacity-40'}`}
                                                        >
                                                            <span className={`text-[11px] font-semibold leading-none ${isToday ? 'text-indigo-700' : 'text-slate-500'}`}>
                                                                {format(day, 'd')}
                                                            </span>
                                                            <span className="flex w-full flex-col gap-px">
                                                                {entries.slice(0, 3).map(renderEntryChip)}
                                                                {rotationEntries
                                                                    .slice(0, Math.max(0, 3 - entries.length))
                                                                    .map(renderRotationChip)}
                                                                {releasedEntries
                                                                    .slice(0, Math.max(0, 3 - entries.length - rotationEntries.length))
                                                                    .map(renderRotationChip)}
                                                                {entryCount > 3 && (
                                                                    <span className="text-[9px] font-medium leading-none text-slate-500">
                                                                        +{entryCount - 3}
                                                                    </span>
                                                                )}
                                                            </span>
                                                            </button>
                                                            <PlanReleaseChangeMarker date={format(day, 'yyyy-MM-dd')} doctorId={selectedDoctor.id} />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <p className="mt-2 text-center text-[11px] text-slate-400">
                                    {selectedDoctor.name} · ein Tipp auf einen Tag öffnet die Tagesansicht
                                </p>
                            </>
                        )}
                    </ScrollArea>
                );
            })()}
        </div>
    );
}
