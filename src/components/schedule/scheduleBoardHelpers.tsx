import type { CSSProperties } from 'react';
import { format, isValid } from 'date-fns';
import { de } from 'date-fns/locale';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { Doctor, ShiftEntry, Workplace, WorkplaceTimeslot, WorkTimeModel } from '@/types';
import type { CentralEmployee } from '@/types/master';
import { isScheduleNameMode, type DoctorSortMode, type ScheduleNameMode } from '@/types/schedule';
import { isFullDaysOffModel, isPartTimeDoctor, resolveDoctorTargetDailyHours } from '@/components/schedule/doctorWorkTime';
import { splitDoctorName } from '@/utils/doctorSorting';
import { effectiveWorkTimeFactor } from '@/utils/workTimeBilling';
import { selectTimeslotsForDate } from '@/utils/timeslotDays';
import { formatCompactTimeRange } from '@/utils/timeRange';
import { resolveShiftTimeDeviation, type ShiftTimeDeviation as ShiftTimeDeviationResult } from '@/utils/shiftTimeDeviation';

// ── Types used by helpers ──────────────────────────────────────────

export type ScheduleViewMode = 'week' | 'day' | 'month';

export interface SectionTab {
  id: string;
  sectionTitle: string;
}

interface TimeslotOption {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  isCustom?: boolean;
}

interface TimeslotSelectionNormalized {
  timeslotId: string | null;
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number | null;
  isCustom: boolean;
}

// ── Constants used by helpers ──────────────────────────────────────


const SPLIT_PANEL_PREFIX = 'split::';

const SPLIT_DRAG_PREFIX = 'split-';

const DEFAULT_BREAK_MINUTES = 30;
const ROUTINE_SERVICE_START_MINUTES = 7 * 60;
const LATE_ROTATION_THRESHOLD_MINUTES = ROUTINE_SERVICE_START_MINUTES + (4 * 60);

// ── ID encoding / decoding helpers ──────────────────────────────────

export const withPanelPrefix = (id: string, prefix: string = ''): string => `${prefix}${id}`;

export const stripPanelPrefix = (id: string = ''): string => (id.startsWith(SPLIT_PANEL_PREFIX) ? id.slice(SPLIT_PANEL_PREFIX.length) : id);

export const normalizeDraggableId = (id: string = ''): string => (id.startsWith(SPLIT_DRAG_PREFIX) ? id.slice(SPLIT_DRAG_PREFIX.length) : id);

export const encodeScheduleTargetId = (value: string = ''): string => encodeURIComponent(String(value));

export const parseAvailableDoctorId = (draggableId: string = ''): string | null => {
    const normalized = normalizeDraggableId(draggableId);
    if (!normalized.startsWith('available-doc-')) return null;
    return normalized.substring(14, normalized.length - 11);
};

// ── Query / state parsing helpers ──────────────────────────────────

export const parseSectionTabs = (rawValue: string | null | undefined): SectionTab[] => {
    if (!rawValue) return [];

    try {
        const parsed = JSON.parse(rawValue);
        if (Array.isArray(parsed)) {
            return parsed.filter((tab: SectionTab) => tab?.id && tab?.sectionTitle);
        }
    } catch {
        return [];
    }

    return [];
};

const parseDateFromQuery = (rawDate: string | null): Date | null => {
    if (!rawDate) return null;

    const match = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;

    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return isValid(parsed) ? parsed : null;
};

export const getInitialScheduleState = (
  searchParams: URLSearchParams
): { currentDate: Date; viewMode: ScheduleViewMode; activeSectionTabId: string } => {
    const initialDate = parseDateFromQuery(searchParams.get('date'));
    const rawView = searchParams.get('view');
    const initialViewMode: ScheduleViewMode = rawView === 'day' || rawView === 'month' ? rawView : 'week';

    return {
        // The anchor is the day the user is looking at; every view derives its own
        // window from it (`startOfWeek` / `startOfMonth`). Snapping the anchor to the
        // week start here would move it into the previous month whenever the current
        // week straddles a month boundary, which titles a month view with the wrong month.
        currentDate: initialDate || new Date(),
        viewMode: initialViewMode,
        activeSectionTabId: searchParams.get('sectionTab') || 'main',
    };
};

// ── Chip label helpers ──────────────────────────────────────────────

export const getDoctorShortLabel = (doctor: Doctor | undefined): string => doctor?.initials || doctor?.name?.substring(0, 3) || '';

export const normalizeChipSource = (doctor: Doctor): string => {
    const rawSource = `${doctor?.initials || ''}${doctor?.name || ''}${doctor?.id || ''}`;
    const normalized = rawSource
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase();

    return normalized || 'DOC';
};

export const formatChipLabel = (value: string = ''): string => {
    const normalized = String(value)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase();

    if (!normalized) return 'DOC';
    if (normalized.length >= 3) return normalized.slice(0, 3);
    return normalized.padEnd(3, normalized[normalized.length - 1] || 'X');
};

/**
 * Build a chip label for an employee with the naming convention
 * "Vorname Nachname" (first name, last name).
 *
 * Produces up to 4 characters: last name (up to 4 chars, capitalized)
 * + first letter of the first name (uppercase).
 * Example: "Sandra Müller" → "MüllS".
 *
 * Falls back to formatChipLabel behaviour for single-word names or
 * when the first-name initial would be non-alphabetic.
 */
export const formatEmployeeChipLabel = (value: string = ''): string => {
    const parts = String(value).trim().split(/\s+/).filter(Boolean);

    if (parts.length >= 2) {
        const firstNameInitial = parts[0].charAt(0).toUpperCase();
        const lastName = parts[parts.length - 1];
        const lastNameCapitalized = lastName.charAt(0).toUpperCase() + lastName.slice(1, 4);

        if (lastNameCapitalized && /^[A-ZÄÖÜ]$/.test(firstNameInitial)) {
            return `${lastNameCapitalized}${firstNameInitial}`;
        }
    }

    return formatChipLabel(value);
};

const getUniqueChipCandidates = (doctor: Doctor): string[] => {
    const source = normalizeChipSource(doctor);
    const candidates: string[] = [];
    const seen = new Set<string>();

    const pushCandidate = (value: string) => {
        const candidate = formatChipLabel(value);
        if (!seen.has(candidate)) {
            seen.add(candidate);
            candidates.push(candidate);
        }
    };

    pushCandidate(source.slice(0, 3));

    if (source.length < 3) {
        return candidates;
    }

    const indexPairs = [];

    for (let first = 1; first < source.length; first += 1) {
        for (let second = first + 1; second < source.length; second += 1) {
            indexPairs.push([first, second]);
        }
    }

    indexPairs.sort((left, right) => {
        const leftScore = Math.abs(left[0] - 3) + Math.abs(left[1] - 4);
        const rightScore = Math.abs(right[0] - 3) + Math.abs(right[1] - 4);
        if (leftScore !== rightScore) return leftScore - rightScore;
        if (left[0] !== right[0]) return left[0] - right[0];
        return left[1] - right[1];
    });

    indexPairs.forEach(([first, second]) => {
        pushCandidate(`${source[0]}${source[first]}${source[second]}`);
    });

    for (let index = 1; index < source.length; index += 1) {
        pushCandidate(`${source[0]}${source[index]}${source[source.length - 1]}`);
    }

    return candidates;
};

export const buildDoctorChipLabelMap = (doctors: Doctor[] = []): Map<string, string> => {
    const labelMap = new Map<string, string>();
    const usedLabels = new Set<string>();
    const groupedDoctors = new Map<string, Doctor[]>();

    doctors.forEach((doctor) => {
        const baseLabel = formatChipLabel(normalizeChipSource(doctor).slice(0, 3));
        if (!groupedDoctors.has(baseLabel)) {
            groupedDoctors.set(baseLabel, []);
        }
        groupedDoctors.get(baseLabel)!.push(doctor);
    });

    groupedDoctors.forEach((group, baseLabel) => {
        if (group.length === 1) {
            labelMap.set(group[0].id, baseLabel);
            usedLabels.add(baseLabel);
        }
    });

    const conflictingGroups = Array.from(groupedDoctors.entries())
        .filter(([, group]) => group.length > 1)
        .sort((left, right) => right[1].length - left[1].length);

    conflictingGroups.forEach(([, group]) => {
        group.forEach((doctor, groupIndex) => {
            const candidate = getUniqueChipCandidates(doctor).find((label) => !usedLabels.has(label));
            if (candidate) {
                labelMap.set(doctor.id, candidate);
                usedLabels.add(candidate);
                return;
            }

            const fallbackSource = normalizeChipSource(doctor);
            for (let index = 0; index < fallbackSource.length; index += 1) {
                const fallback = formatChipLabel(`${fallbackSource[0]}${fallbackSource[index]}${String.fromCharCode(97 + ((groupIndex + index) % 26))}`);
                if (!usedLabels.has(fallback)) {
                    labelMap.set(doctor.id, fallback);
                    usedLabels.add(fallback);
                    return;
                }
            }
        });
    });

    return labelMap;
};

// ── Text measurement ───────────────────────────────────────────────

const measureTextWidth = (() => {
    let canvas: HTMLCanvasElement | null = null;

    return (text: string, fontSize: number): number => {
        if (!text) return 0;
        if (typeof document === 'undefined') return text.length * fontSize * 0.62;

        if (!canvas) {
            canvas = document.createElement('canvas');
        }

        const context = canvas.getContext('2d');
        if (!context) return text.length * fontSize * 0.62;

        context.font = `700 ${fontSize}px ui-sans-serif, system-ui, sans-serif`;
        return context.measureText(text).width;
    };
})();

export const getShiftDisplayMode = ({ doctor, isSplitModeActive, isSingleShift, forceInitialsOnly, cellWidth, gridFontSize, boxSize }: {
    doctor: Doctor | undefined;
    isSplitModeActive: boolean;
    isSingleShift: boolean;
    forceInitialsOnly: boolean;
    cellWidth: number | null;
    gridFontSize: number;
    boxSize: number;
}): 'full' | 'compact' => {
    // Mehrfachbesetzung: IMMER compact — jeder Chip braucht eigenen Platz.
    if (forceInitialsOnly || isSplitModeActive || !isSingleShift) {
        return 'compact';
    }

    if (!doctor?.name || !cellWidth) {
        return 'full';
    }

    const requiredWidth = boxSize + measureTextWidth(doctor.name, gridFontSize) + 40;
    return cellWidth >= requiredWidth ? 'full' : 'compact';
};

// ── Name display modes (per-view user preference) ──────────────────

/** Smallest font size used for fitted name labels. */
export const MIN_NAME_FONT_SIZE = 9;

/** Horizontal padding reserved inside a full-width name bar (px). */
const NAME_LABEL_PADDING = 16;

/**
 * Build the display label for a doctor according to the requested name mode.
 * Only used for the name modes (fullName/lastName/lastNameWithInitial);
 * 'adaptive' and 'initials' fall back to the full name defensively.
 */
export const getDoctorNameLabel = (doctor: Doctor | undefined, mode: ScheduleNameMode): string => {
    const name = doctor?.name || '';
    if (mode === 'lastName') {
        return splitDoctorName(name).lastName;
    }
    if (mode === 'lastNameWithInitial') {
        const { firstName, lastName } = splitDoctorName(name);
        if (firstName && lastName) return `${firstName.charAt(0).toUpperCase()}. ${lastName}`;
        return name;
    }
    return name;
};

/**
 * Shrink a name's font size until it fits the available cell width
 * (one name per line, no wrapping). Never goes below MIN_NAME_FONT_SIZE.
 */
export const fitNameFontSize = (label: string, cellWidth: number | null, baseFontSize: number, reservedWidth: number = 0): number => {
    if (!cellWidth || !label) return baseFontSize;
    const availableWidth = Math.max(cellWidth - reservedWidth, MIN_NAME_FONT_SIZE);
    let fontSize = baseFontSize;
    while (fontSize > MIN_NAME_FONT_SIZE && measureTextWidth(label, fontSize) > availableWidth) {
        fontSize -= 1;
    }
    return Math.max(fontSize, MIN_NAME_FONT_SIZE);
};

export interface ShiftNameDisplayResult {
    displayMode: 'full' | 'compact';
    label: string;
    fontSize: number;
}

/**
 * Decide how a single shift is rendered in a schedule cell based on the
 * user's per-view name mode:
 *
 * - `initials` / split views → always compact chips (Kürzel).
 * - `adaptive` → current behavior: full name bar when the cell is wide
 *   enough and the shift is the only one in the cell, otherwise a chip.
 * - `fullName` / `lastName` / `lastNameWithInitial` → always a full-width
 *   name bar (one name per line, font fitted to the cell width).
 */
export const getShiftNameDisplay = ({ doctor, mode, compactLabel, isSplitModeActive, isSingleShift, cellWidth, gridFontSize, boxSize }: {
    doctor: Doctor | undefined;
    mode: ScheduleNameMode;
    compactLabel: string;
    isSplitModeActive: boolean;
    isSingleShift: boolean;
    cellWidth: number | null;
    gridFontSize: number;
    boxSize: number;
}): ShiftNameDisplayResult => {
    if (isSplitModeActive || mode === 'initials') {
        return { displayMode: 'compact', label: compactLabel, fontSize: gridFontSize };
    }

    if (mode === 'adaptive') {
        const displayMode = getShiftDisplayMode({
            doctor,
            isSplitModeActive,
            isSingleShift,
            forceInitialsOnly: false,
            cellWidth,
            gridFontSize,
            boxSize,
        });
        if (displayMode === 'full') {
            return { displayMode: 'full', label: doctor?.name || '', fontSize: gridFontSize };
        }
        return { displayMode: 'compact', label: compactLabel, fontSize: gridFontSize };
    }

    const label = getDoctorNameLabel(doctor, mode);
    const fontSize = fitNameFontSize(label, cellWidth, gridFontSize, NAME_LABEL_PADDING);
    return { displayMode: 'full', label, fontSize };
};

/** Horizontal gap between side-by-side name bars in a multi-staff cell (px). */
export const MULTI_STAFF_BAR_GAP = 4;

/** Minimum width of a single side-by-side name bar (px). */
export const MIN_MULTI_STAFF_BAR_WIDTH = 64;

/**
 * Decide how multiple staff entries in a single cell are laid out when the
 * cell is wide (typically the day view):
 *
 * - `side-by-side` — enough room to render every staff member as a name bar in
 *   one horizontal row (every label still fits at MIN_NAME_FONT_SIZE at worst).
 * - `stacked` — not enough room; fall back to compact chips.
 */
export const getMultiStaffLayout = ({ labels, cellWidth, gridFontSize, boxSize }: {
    labels: string[];
    cellWidth: number | null;
    gridFontSize: number;
    boxSize: number;
}): 'stacked' | 'side-by-side' => {
    if (labels.length <= 1 || !cellWidth) return 'stacked';
    const count = labels.length;
    const gaps = (count - 1) * MULTI_STAFF_BAR_GAP;
    const perBar = Math.max((cellWidth - gaps) / count, 0);
    const minBar = Math.max(MIN_MULTI_STAFF_BAR_WIDTH, boxSize * 0.8);
    if (perBar < minBar) return 'stacked';
    const availablePerBar = perBar - NAME_LABEL_PADDING;
    if (availablePerBar <= 0) return 'stacked';
    return labels.every((label) =>
        !label || measureTextWidth(label, MIN_NAME_FONT_SIZE) <= availablePerBar
    ) ? 'side-by-side' : 'stacked';
};

/**
 * Name display for one staff member in a multi-staff cell that is wide enough
 * for side-by-side name bars. Each bar shares the row width equally and its
 * label font is fitted to that share.
 */
export const getMultiStaffNameDisplay = ({ doctor, mode, cellWidth, gridFontSize, boxSize, count }: {
    doctor: Doctor | undefined;
    mode: ScheduleNameMode;
    cellWidth: number | null;
    gridFontSize: number;
    boxSize: number;
    count: number;
}): ShiftNameDisplayResult => {
    const label = getDoctorNameLabel(doctor, mode);
    const share = cellWidth && count > 1
        ? Math.max((cellWidth - (count - 1) * MULTI_STAFF_BAR_GAP) / count, 0)
        : cellWidth;
    const fontSize = fitNameFontSize(label, share, gridFontSize, NAME_LABEL_PADDING);
    return { displayMode: 'full', label, fontSize };
};

/**
 * Resolve the initial per-view name mode when the schedule board mounts:
 * user profile → localStorage → legacy "Nur Kürzel" flag → 'adaptive'.
 */
export const getInitialNameMode = (
    userValue: unknown,
    localStorageValue: unknown,
    legacyInitialsOnly: unknown,
): ScheduleNameMode => {
    if (isScheduleNameMode(userValue)) return userValue;
    if (isScheduleNameMode(localStorageValue)) return localStorageValue;
    if (legacyInitialsOnly === true || legacyInitialsOnly === 'true') return 'initials';
    return 'adaptive';
};

// ── Time formatting helpers ─────────────────────────────────────────

export const formatTimeslotTimeRange = (startTime: string | undefined | null, endTime: string | undefined | null): string => {
    if (!startTime || !endTime) return '';
    return `${startTime.substring(0, 5)}-${endTime.substring(0, 5)}`;
};

/**
 * Header label for a week range, e.g. "20. Dez - 26. Dez 2026".
 * The year is always shown — the board restores the last viewed week, so a
 * bare "20. Dez - 26. Dez" would not reveal whether it is this or another
 * year. A week that spans the turn of the year shows both years.
 */
export const formatWeekRangeLabel = (start: Date, end: Date): string => {
    const startLabel = format(start, 'd. MMM', { locale: de });
    const endLabel = format(end, 'd. MMM yyyy', { locale: de });
    if (start.getFullYear() === end.getFullYear()) return `${startLabel} - ${endLabel}`;
    return `${startLabel} ${start.getFullYear()} - ${endLabel}`;
};

export const formatTimeslotStartTime = (startTime: string | undefined | null): string | null => {
    if (!startTime) return null;
    return startTime.substring(0, 5);
};

export const formatMinutesAsTime = (minutes: number | null | undefined): string | null => {
    if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) {
        return null;
    }

    const normalizedMinutes = ((Math.round(Number(minutes)) % (24 * 60)) + (24 * 60)) % (24 * 60);
    const hours = Math.floor(normalizedMinutes / 60);
    const remainingMinutes = normalizedMinutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(remainingMinutes).padStart(2, '0')}`;
};

const formatDurationMinutes = (minutes: number): string => {
    const roundedMinutes = Math.max(0, Math.round(Number(minutes) || 0));
    const hours = Math.floor(roundedMinutes / 60);
    const restMinutes = roundedMinutes % 60;

    if (hours > 0 && restMinutes > 0) {
        return `${hours}h ${restMinutes}min`;
    }
    if (hours > 0) {
        return `${hours}h`;
    }
    return `${restMinutes}min`;
};

export const parseTimeToMinutes = (timeStr: string | null | undefined): number | null => {
    if (!timeStr) return null;
    const parts = String(timeStr).split(':');
    if (parts.length < 2) return null;
    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
    return hours * 60 + minutes;
};

// ── Interval / shift computation helpers ────────────────────────────

export const mergePlannedIntervals = (intervals: Array<{ start: number; end: number }>): number => {
    if (!intervals.length) return 0;

    const sorted = [...intervals].sort((left, right) => left.start - right.start);
    const merged = [{ ...sorted[0] }];

    for (let index = 1; index < sorted.length; index += 1) {
        const current = sorted[index];
        const last = merged[merged.length - 1];

        if (current.start <= last.end) {
            last.end = Math.max(last.end, current.end);
            continue;
        }

        merged.push({ ...current });
    }

    return merged.reduce((sum, interval) => sum + (interval.end - interval.start), 0);
};

const getDoctorTargetDailyHours = (doctor: Doctor | undefined, workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>): number | null => {
    if (!doctor) return null;

    const model = doctor.work_time_model_id ? workTimeModelMap.get(doctor.work_time_model_id) : null;
    const centralEmployee = doctor.central_employee_id ? centralEmployeesById.get(String(doctor.central_employee_id)) : null;
    return resolveDoctorTargetDailyHours(doctor, model, centralEmployee);
};

const getDoctorTargetDailyMinutes = (doctor: Doctor | undefined, workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>): number | null => {
    const dailyHours = getDoctorTargetDailyHours(doctor, workTimeModelMap, centralEmployeesById);
    if (dailyHours === null || dailyHours === undefined) return null;

    const parsedDailyHours = Number(dailyHours);
    if (!Number.isFinite(parsedDailyHours) || parsedDailyHours <= 0) return null;

    return Math.round(parsedDailyHours * 60);
};

const getTimeslotDerivedTimeRange = (timeslot: WorkplaceTimeslot | undefined | null, doctor: Doctor | undefined, workplace: Workplace | undefined | null, workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>): { start: number; end: number; displayEnd: number; workMinutes: number; appliedBreakMinutes: number } | null => {
    if (!timeslot?.start_time || !timeslot?.end_time) return null;

    const start = parseTimeToMinutes(timeslot.start_time);
    let end = parseTimeToMinutes(timeslot.end_time);
    if (start === null || end === null) return null;

    if (end <= start) {
        end += 24 * 60;
    }

    const slotDurationMinutes = end - start;
    const workTimeFactor = effectiveWorkTimeFactor(workplace);
    const scaledWorkMinutes = Math.round(slotDurationMinutes * workTimeFactor);
    // Die Tagesreduktion gilt nur für Teilzeitkräfte im Modell "täglich
    // reduziert". Bei Vollzeit (FTE >= 1) ist das Modell irrelevant und darf
    // einen Dienst weder verkürzen noch verlängern.
    const applyDailyReduction = !isFullDaysOffModel(doctor) && isPartTimeDoctor(doctor);
    const doctorDailyMinutes = applyDailyReduction
        ? getDoctorTargetDailyMinutes(doctor, workTimeModelMap, centralEmployeesById)
        : null;

    // Bei full_days_off wird die Reduktion ueber ganze freie Tage abgebildet,
    // nicht ueber verkuerzte Schichten. Daher immer den vollen Slot anzeigen.
    if (doctorDailyMinutes === null || scaledWorkMinutes <= doctorDailyMinutes) {
        return {
            start,
            end: start + scaledWorkMinutes,
            displayEnd: end,
            workMinutes: scaledWorkMinutes,
            appliedBreakMinutes: 0,
        };
    }

    // Die Tagesarbeitszeit macht nur Sinn, wenn sie kürzer als der Dienst ist.
    // Anzeigeende ist Tagesarbeitszeit + Pause, darf aber nie über das Ende
    // des Dienstanzeigefensters hinausgehen — sonst würde ein kurzer Dienst
    // optisch verlängert, sobald das Tagesziel knapp darunter liegt (Standard
    // 7,7 h + 30 Min Pause = 8,2 h bei einem 8-h-Dienst). Die Pause kürzt sich
    // dann auf den verbleibenden Rest.
    const displayEnd = Math.min(end, start + doctorDailyMinutes + DEFAULT_BREAK_MINUTES);
    const appliedBreakMinutes = Math.max(0, Math.round(displayEnd - start - doctorDailyMinutes));

    return {
        start,
        end: start + doctorDailyMinutes,
        displayEnd,
        workMinutes: doctorDailyMinutes,
        appliedBreakMinutes,
    };
};

/**
 * Zeitintervall eines Eintrags für die Stundenzählung.
 *
 * Die Dauer kommt aus dem Eintrag (eigene Zeiten → Zeitfenster → Tagesziel),
 * der **Arbeitszeit-Anteil des Arbeitsplatzes** wird in allen drei Fällen
 * angewendet. Vorher fehlte er bei eigenen Zeiten und beim Tagesziel, weshalb
 * der Prozentsatz bei Diensten ohne Zeitfenster wirkungslos war.
 */
export const buildShiftInterval = (shift: ShiftEntry, doctor: Doctor, workplace: Workplace, timeslot: WorkplaceTimeslot | undefined | null, workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>): { start: number; end: number } | null => {
    if (shift.start_time && shift.end_time) {
        const start = parseTimeToMinutes(shift.start_time);
        let end = parseTimeToMinutes(shift.end_time);
        if (start !== null && end !== null) {
            if (end < start) {
                end += 24 * 60;
            }

            const breakMinutes = Number(shift.break_minutes) || 0;
            const presenceMinutes = Math.max(start, end - breakMinutes) - start;
            return {
                start,
                end: start + (presenceMinutes * effectiveWorkTimeFactor(workplace)),
            };
        }
    }

    if (timeslot?.start_time && timeslot?.end_time) {
        // getTimeslotDerivedTimeRange wendet den Anteil bereits an (und deckelt
        // zusätzlich auf das Teilzeit-Tagesziel) — hier nicht erneut skalieren.
        const timeRange = getTimeslotDerivedTimeRange(timeslot, doctor, workplace, workTimeModelMap, centralEmployeesById);
        if (timeRange) {
            return {
                start: timeRange.start,
                end: timeRange.end,
            };
        }
    }

    const fallbackHours = getDoctorTargetDailyHours(doctor, workTimeModelMap, centralEmployeesById);
    if (!fallbackHours) return null;

    const fallbackMinutes = fallbackHours * 60 * effectiveWorkTimeFactor(workplace);
    return {
        start: 8 * 60,
        end: (8 * 60) + fallbackMinutes,
    };
};

// ── Row label helpers ──────────────────────────────────────────────

export const getExpandedTimeslotRowLabel = (rowObj: { isTimeslotRow?: boolean; isUnassignedRow?: boolean; startTime?: string; endTime?: string; timeslotLabel?: string }, rowDisplayName: string): string => {
    if (!rowObj?.isTimeslotRow || rowObj?.isUnassignedRow) {
        return rowDisplayName;
    }

    const timeRange = formatTimeslotTimeRange(rowObj.startTime, rowObj.endTime);
    const label = rowObj.timeslotLabel || rowDisplayName;
    return timeRange ? `${label} ${timeRange}` : label;
};

export const getRowLabelPresentation = (label: string, isCompactMode: boolean = false): { className: string; style: CSSProperties } => {
    const normalizedLabel = String(label || '').trim();
    const words = normalizedLabel.split(/\s+/).filter(Boolean);
    const longestWordLength = words.reduce((maxLength, word) => Math.max(maxLength, word.length), 0);

    let fontSizePx = isCompactMode ? 11 : 14;
    if (normalizedLabel.length > (isCompactMode ? 18 : 24)) fontSizePx -= 1;
    if (normalizedLabel.length > (isCompactMode ? 24 : 32)) fontSizePx -= 1;
    if (longestWordLength > (isCompactMode ? 12 : 18)) fontSizePx -= 1;

    const allowWrap = !isCompactMode && (normalizedLabel.length > 18 || longestWordLength > 14);
    const minFontSizePx = isCompactMode ? 9 : 11;
    const safeFontSizePx = Math.max(fontSizePx, minFontSizePx);

    return {
        className: allowWrap
            ? 'min-w-0 overflow-hidden break-words [overflow-wrap:anywhere]'
            : 'min-w-0 truncate whitespace-nowrap',
        style: allowWrap
            ? {
                fontSize: `${safeFontSizePx}px`,
                lineHeight: 1.1,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                maxHeight: '2.2em',
              }
            : {
                fontSize: `${safeFontSizePx}px`,
                lineHeight: 1.1,
              }
    };
};

// ── Timeslot selection helpers ─────────────────────────────────────

export const buildTimeslotSelectionOption = (timeslot: WorkplaceTimeslot, doctor: Doctor, workplace: Workplace, workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>) => {
    const rawStartMinutes = parseTimeToMinutes(timeslot?.start_time);
    let rawEndMinutes = parseTimeToMinutes(timeslot?.end_time);
    if (rawStartMinutes === null || rawEndMinutes === null) {
        return {
            ...timeslot,
            timeRange: formatTimeslotTimeRange(timeslot?.start_time, timeslot?.end_time),
            effectiveTimeRange: null,
            leavesEarly: false,
            earlyLeaveLabel: null,
            canCustomize: false,
            customBreakMinutes: 0,
        };
    }

    if (rawEndMinutes <= rawStartMinutes) {
        rawEndMinutes += 24 * 60;
    }

    const derivedRange = getTimeslotDerivedTimeRange(timeslot, doctor, workplace, workTimeModelMap, centralEmployeesById);
    const slotStartLabel = formatMinutesAsTime(rawStartMinutes);
    const slotEndLabel = formatMinutesAsTime(rawEndMinutes);
    const effectiveStartMinutes = derivedRange?.start ?? rawStartMinutes;
    const effectiveEndMinutes = derivedRange?.displayEnd ?? derivedRange?.end ?? rawEndMinutes;
    const effectiveStartLabel = formatMinutesAsTime(effectiveStartMinutes);
    const effectiveEndLabel = formatMinutesAsTime(effectiveEndMinutes);
    const slotDurationMinutes = rawEndMinutes - rawStartMinutes;
    const effectivePresenceMinutes = Math.max(0, effectiveEndMinutes - effectiveStartMinutes);
    const leavesEarly = Boolean(derivedRange) && effectiveEndMinutes < rawEndMinutes;
    const dailyMinutes = getDoctorTargetDailyMinutes(doctor, workTimeModelMap, centralEmployeesById);

    return {
        ...timeslot,
        timeRange: slotStartLabel && slotEndLabel ? `${slotStartLabel}-${slotEndLabel}` : formatTimeslotTimeRange(timeslot?.start_time, timeslot?.end_time),
        effectiveTimeRange: effectiveStartLabel && effectiveEndLabel ? `${effectiveStartLabel}-${effectiveEndLabel}` : null,
        leavesEarly,
        earlyLeaveLabel: leavesEarly && effectiveEndLabel && slotEndLabel
            ? `Bleibt bis ${effectiveEndLabel} statt bis ${slotEndLabel}`
            : null,
        shorterShiftNote: leavesEarly && dailyMinutes
            ? `Tagesarbeitszeit ${formatDurationMinutes(dailyMinutes)} + ${DEFAULT_BREAK_MINUTES} Min Pause`
            : null,
        slotStartMinutes: rawStartMinutes,
        slotEndMinutes: rawEndMinutes,
        slotDurationMinutes,
        effectiveStartMinutes,
        effectiveEndMinutes,
        effectivePresenceMinutes,
        canCustomize: effectiveEndMinutes > effectiveStartMinutes,
        customBreakMinutes: derivedRange?.appliedBreakMinutes ?? 0,
    };
};

export const normalizeTimeslotSelection = (selection: unknown): TimeslotSelectionNormalized => {
    if (selection && typeof selection === 'object' && !Array.isArray(selection)) {
        const obj = selection as Record<string, unknown>;
        return {
            timeslotId: (obj.timeslotId as string) ?? null,
            startTime: (obj.startTime as string) ?? null,
            endTime: (obj.endTime as string) ?? null,
            breakMinutes: (obj.breakMinutes as number) ?? null,
            isCustom: Boolean(obj.isCustom),
        };
    }

    return {
        timeslotId: selection === '__unassigned__' ? null : (selection as string ?? null),
        startTime: null,
        endTime: null,
        breakMinutes: null,
        isCustom: false,
    };
};

export const applyTimeslotSelectionToCreateData = (data: Record<string, unknown>, selection: unknown): Record<string, unknown> => {
    const normalizedSelection = normalizeTimeslotSelection(selection);
    const nextData: Record<string, unknown> = { ...data };

    if (normalizedSelection.timeslotId) {
        nextData.timeslot_id = normalizedSelection.timeslotId;
    }

    if (normalizedSelection.isCustom) {
        nextData.start_time = normalizedSelection.startTime;
        nextData.end_time = normalizedSelection.endTime;
        nextData.break_minutes = normalizedSelection.breakMinutes ?? DEFAULT_BREAK_MINUTES;
    }

    return nextData;
};

export const applyTimeslotSelectionToUpdateData = (data: Record<string, unknown>, selection: unknown): Record<string, unknown> => {
    const normalizedSelection = normalizeTimeslotSelection(selection);
    const nextData: Record<string, unknown> = {
        ...data,
        timeslot_id: normalizedSelection.timeslotId || null,
    };

    if (normalizedSelection.isCustom) {
        nextData.start_time = normalizedSelection.startTime;
        nextData.end_time = normalizedSelection.endTime;
        nextData.break_minutes = normalizedSelection.breakMinutes ?? DEFAULT_BREAK_MINUTES;
    } else {
        nextData.start_time = null;
        nextData.end_time = null;
        nextData.break_minutes = null;
    }

    return nextData;
};

// ── Shift display helpers ──────────────────────────────────────────

export interface ShiftTimeWindow {
    startTime: string;
    endTime: string;
}

/** Resolve a timeslot (or the workplace's default one) to a concrete window. */
const resolveTimeslotWindow = (
    timeslot: WorkplaceTimeslot | undefined,
    doctor: Doctor | undefined,
    workplace: Workplace | undefined | null,
    workTimeModelMap: Map<string, WorkTimeModel>,
    centralEmployeesById: Map<string, CentralEmployee>,
): ShiftTimeWindow | null => {
    if (!timeslot) return null;
    const timeRange = getTimeslotDerivedTimeRange(timeslot, doctor, workplace, workTimeModelMap, centralEmployeesById);
    if (!timeRange) {
        const rawRange = formatTimeslotTimeRange(timeslot.start_time, timeslot.end_time);
        if (!rawRange) return null;
        const [startTime, endTime] = rawRange.split('-');
        return startTime && endTime ? { startTime, endTime } : null;
    }

    const startLabel = formatMinutesAsTime(timeRange.start);
    const endLabel = formatMinutesAsTime(timeRange.displayEnd ?? timeRange.end);
    if (!startLabel || !endLabel) return null;
    return { startTime: startLabel, endTime: endLabel };
};

/**
 * Effective working window of a shift: its explicit times when set, otherwise
 * the window of its timeslot (FTE-scaled), otherwise the workplace's default
 * timeslot. This is what the chip shows and what the Zeit-Transfer offers.
 */
export const getShiftTimeWindow = (
    shift: ShiftEntry,
    doctor: Doctor | undefined,
    workplace: Workplace | undefined | null,
    workplaceTimeslots: WorkplaceTimeslot[],
    workTimeModelMap: Map<string, WorkTimeModel>,
    centralEmployeesById: Map<string, CentralEmployee>,
    isPublicHoliday?: (date: Date) => unknown,
): ShiftTimeWindow | null => {
    if (shift?.start_time && shift?.end_time) {
        const startTime = formatTimeslotStartTime(shift.start_time);
        const endTime = formatTimeslotStartTime(shift.end_time);
        if (startTime && endTime) return { startTime, endTime };
    }

    if (shift?.timeslot_id) {
        // The shift points at a specific slot — never silently substitute a
        // different one when it cannot be resolved.
        return resolveTimeslotWindow(
            workplaceTimeslots.find((entry) => entry.id === shift.timeslot_id),
            doctor, workplace, workTimeModelMap, centralEmployeesById,
        );
    }

    // Fallback fuer bestehende Shifts ohne timeslot_id bei Workplaces mit
    // timeslots_enabled=true (z.B. nach Backfill-Migration): nutze den ersten
    // Timeslot des Arbeitsplatzes, der am Shift-Tag gilt (Wochentag/Feiertag).
    if (workplace?.timeslots_enabled && workplace?.id) {
        let isHoliday: boolean | undefined;
        if (isPublicHoliday && shift.date) {
            try {
                isHoliday = Boolean(isPublicHoliday(new Date(`${shift.date}T00:00:00`)));
            } catch {
                isHoliday = undefined;
            }
        }

        const applicable = selectTimeslotsForDate(
            workplaceTimeslots.filter((entry) => entry.workplace_id === workplace.id),
            shift.date,
            { isHoliday },
        );
        return resolveTimeslotWindow(
            applicable[0],
            doctor, workplace, workTimeModelMap, centralEmployeesById,
        );
    }

    return null;
};

export const getShiftTimeRangeLabel = (shift: ShiftEntry, doctor: Doctor | undefined, workplace: Workplace | undefined | null, workplaceTimeslots: WorkplaceTimeslot[], workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>, isPublicHoliday?: (date: Date) => unknown): string | null => {
    const window = getShiftTimeWindow(shift, doctor, workplace, workplaceTimeslots, workTimeModelMap, centralEmployeesById, isPublicHoliday);
    // Kompakt ("7-15" statt "07:00-15:00"): die Angabe steht neben dem Namen
    // in einer schmalen Zelle.
    return window ? formatCompactTimeRange(window.startTime, window.endTime) : null;
};

/**
 * Hat der Eintrag eigene Zeiten, die vom Standardfenster abweichen?
 *
 * Der Planer kann für einen Mitarbeiter 8–15 Uhr statt 7–14 Uhr setzen. Der Chip
 * zeigt diese Zeit dann rot, damit die Abweichung beim Prüfen des Plans auffällt.
 * Als Standard gilt genau das Fenster, das der Chip ohne eigene Zeiten zeigen
 * würde — derselbe Auflösungsweg, damit auch FTE-Skalierung und
 * Feiertags-Zeitfenster stimmen.
 */
export const getShiftTimeDeviation = (shift: ShiftEntry, doctor: Doctor | undefined, workplace: Workplace | undefined | null, workplaceTimeslots: WorkplaceTimeslot[], workTimeModelMap: Map<string, WorkTimeModel>, centralEmployeesById: Map<string, CentralEmployee>, isPublicHoliday?: (date: Date) => unknown): ShiftTimeDeviationResult => {
    if (!shift?.start_time || !shift?.end_time) {
        return { isDeviation: false, standardLabel: null };
    }

    const standard = getShiftTimeWindow(
        { ...shift, start_time: null, end_time: null },
        doctor, workplace, workplaceTimeslots, workTimeModelMap, centralEmployeesById, isPublicHoliday,
    );
    if (!standard) return { isDeviation: false, standardLabel: null };

    return resolveShiftTimeDeviation(shift, {
        start_time: standard.startTime,
        end_time: standard.endTime,
    });
};

export const getLateRotationIndicator = (shift: ShiftEntry, workplace: Workplace | undefined | null, workplaceTimeslots: WorkplaceTimeslot[]): { show: boolean; tooltip: string | null } => {
    if (!shift?.timeslot_id || workplace?.allows_rotation_concurrently !== true) {
        return { show: false, tooltip: null };
    }

    const timeslot = workplaceTimeslots.find((entry) => entry.id === shift.timeslot_id);
    const startMinutes = parseTimeToMinutes(timeslot?.start_time);
    if (startMinutes === null || startMinutes < LATE_ROTATION_THRESHOLD_MINUTES) {
        return { show: false, tooltip: null };
    }

    const startLabel = formatTimeslotStartTime(timeslot!.start_time);
    return {
        show: true,
        tooltip: startLabel
            ? `Später Dienst mit Rotationsmöglichkeit ab ${startLabel} — Mitarbeiter ist nicht von Anfang an da.`
            : 'Später Dienst mit Rotationsmöglichkeit — Mitarbeiter ist nicht von Anfang an da.'
    };
};

// ── Presentational sub-components ──────────────────────────────────

export const LateAvailabilityBadge = ({ tooltip, compact = false }: { tooltip: string | null; compact?: boolean }) => (
    <TooltipProvider delayDuration={0}>
        <Tooltip>
            <TooltipTrigger asChild>
                <span
                    className={compact
                        ? 'absolute -top-1 -left-1 z-20 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-black/60 text-[9px] leading-none text-white cursor-help'
                        : 'ml-1 inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-black/60 text-[10px] leading-none text-white cursor-help'}
                    aria-label={tooltip ?? undefined}
                >
                    🌙
                </span>
            </TooltipTrigger>
            <TooltipContent side={compact ? 'top' : 'bottom'}>
                {tooltip}
            </TooltipContent>
        </Tooltip>
    </TooltipProvider>
);

export const TimeslotSummaryHint = ({ summary, details = [], count = 0 }: { summary: string | null; details?: string[]; count?: number }) => {
    if (!summary) return null;

    const tooltipLines = Array.isArray(details) && details.length > 0 ? details : [summary];
    const ariaLabel = count > 0 ? `Multi-Slot mit ${count} Zeitfenstern` : 'Multi-Slot';

    return (
        <TooltipProvider delayDuration={100}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span
                        className="w-fit cursor-help text-[10px] font-normal text-slate-500 underline decoration-dotted underline-offset-2"
                        aria-label={ariaLabel}
                    >
                        Multi-Slot
                    </span>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs px-3 py-2 text-left">
                    <div className="space-y-1">
                        <div className="font-medium">Zeitfenster</div>
                        {tooltipLines.map((line) => (
                            <div key={line} className="text-xs leading-snug">
                                {line}
                            </div>
                        ))}
                    </div>
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
};

/** Options shown in the per-view name display selectors and the Excel export settings dialog. */
export const NAME_MODE_OPTIONS: ReadonlyArray<{ value: ScheduleNameMode; label: string }> = [
    { value: 'adaptive', label: 'Adaptiv' },
    { value: 'initials', label: 'Nur Kürzel' },
    { value: 'fullName', label: 'Volle Namen' },
    { value: 'lastName', label: 'Nur Nachname' },
    { value: 'lastNameWithInitial', label: 'Nachname + Vorname (A. Köhler)' },
];

/** Options shown in the staff-list sort selector. */
export const DOCTOR_SORT_MODE_OPTIONS: ReadonlyArray<{ value: DoctorSortMode; label: string }> = [
    { value: 'order', label: 'Teamsortierung' },
    { value: 'fullName', label: 'Name (A-Z)' },
    { value: 'lastName', label: 'Nachname (A-Z)' },
];
