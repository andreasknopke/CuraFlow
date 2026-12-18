import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent } from 'react';
import { format, startOfYear, endOfYear, eachMonthOfInterval, startOfMonth, endOfMonth, startOfWeek, isWeekend, parseISO, isAfter, addDays } from 'date-fns';
import { de } from 'date-fns/locale';
import { AVOID_STRIKE_STYLE, buildServiceColorStripes, collectDayServiceWishes } from '@/components/wishlist/wishCellResolution';
import { cn } from "@/lib/utils";
import { isWishOnDate, hasWishRange, getWishStartDate, getWishEndDate } from '@/utils/wishRange';
import { isDateWithinContract } from '@/components/training/trainingContractUtils';
import WishHoursSettingsPopover from '@/components/wishlist/WishHoursSettingsPopover';
import { useWishlistHoursSettings } from '@/components/wishlist/useWishlistHoursSettings';
import {
  formatHours,
  formatHoursSegments,
  HOURS_METRIC_LABELS,
  HOURS_METRIC_TOOLTIPS,
  isHourMetric,
  monthRange,
  summariseWishlistHours,
  weekRangesInMonth,
} from '@/components/wishlist/wishlistHours';
import type { HoursMetric, HoursSegment } from '@/components/wishlist/wishlistHours';
import HoursSegments, { HOURS_TONE_CLASSES } from '@/components/wishlist/HoursSegments';
import type { Doctor, WishRequest, ShiftEntry, Workplace, WorkplaceTimeslot } from '@/types/models';

interface ContractInfo {
  contractStart?: string;
  contractEnd?: string;
  contractRangeLabel: string;
  remainingLabel: string;
  remainingTone: string;
}

interface DayStatus {
  type: 'absence' | 'wish';
  label: string;
  data?: WishRequest;
  /** Alle Dienstwünsche des Tages — Grundlage für die Farbsegmente. */
  serviceWishes?: WishRequest[];
}

interface WishYearViewProps {
  doctor: Doctor;
  year: number;
  wishes: WishRequest[];
  shifts: ShiftEntry[];
  contractInfo?: ContractInfo | null;
  occupiedWishDates?: Set<string>;
  onToggle?: (date: Date, wish: WishRequest | null, dateKeys?: string[]) => void;
  onRangeSelect?: (start: Date, end: Date) => void;
  minSelectableDate?: Date | null;
  activeType?: string;
  isSchoolHoliday?: (date: Date) => boolean;
  isPublicHoliday?: (date: Date) => boolean;
  workplaces?: Workplace[];
  workplaceTimeslots?: WorkplaceTimeslot[];
  /**
   * Farbe je Dienstname. Die Farbe trägt hier die Information, *welcher* Dienst
   * gewünscht ist — deshalb gilt sie unabhängig von den Häkchen in der Liste.
   * Rot bleibt für „Kein Dienst" reserviert.
   */
  serviceColors?: Record<string, { bg: string; text: string }>;  /** Vertragliche Wochenstunden des angezeigten Mitarbeiters (Soll-Kennzahl). */
  targetWeeklyHours?: number | null;}

interface MonthCalendarProps {
  month: Date;
  getDayStatus: (date: Date) => DayStatus | null;
  occupiedWishDates?: Set<string>;
  onDateClick?: WishYearViewProps['onToggle'];
  onDayMouseDown?: (date: Date, event: MouseEvent) => void;
  onDayMouseEnter?: (date: Date) => void;
  onDayMouseUp?: () => void;
  dragSelectedDateKeys?: Set<string>;
  minSelectableDate?: Date | null;
  contractInfo?: ContractInfo | null;
  isSchoolHoliday?: (date: Date) => boolean;
  isPublicHoliday?: (date: Date) => boolean;
  showOccupiedDates: boolean;
  /** Segments for the month, or null when the summary is off. */
  hoursLabel?: HoursSegment[] | null;
  /**
   * Per calendar week of this month, in display order. Just the hours — the
   * gutter sitzt neben den Tageszellen, und die Kalenderwoche ("KW 09") sagt
   * im Muster nicht mehr als die Position der Zeile.
   */
  weekHoursLabels?: Array<{ key: string; segments: HoursSegment[] }>;
  /** Farbe je Dienstname; siehe {@link WishYearViewProps.serviceColors}. */
  serviceColors?: Record<string, { bg: string; text: string }>;
}

export default function WishYearView({ doctor, year, wishes, shifts, contractInfo, occupiedWishDates, onToggle, onRangeSelect, minSelectableDate, activeType, isSchoolHoliday, isPublicHoliday, workplaces = [], workplaceTimeslots = [], serviceColors = {}, targetWeeklyHours = null }: WishYearViewProps) {
  // Wunschmarkierung ist immer ausgeschaltet
  const showOccupiedDates = false;

  const months = eachMonthOfInterval({
    start: startOfYear(new Date(year, 0, 1)),
    end: endOfYear(new Date(year, 0, 1))
  });

  // ── Stundenübersicht (optional, standardmäßig aus) ──────────────────
  const { settings: hoursSettings, update: updateHoursSettings } = useWishlistHoursSettings();

  const enabledHourMetrics = useMemo(
    () => (Object.keys(HOURS_METRIC_LABELS) as HoursMetric[]).filter((m) => hoursSettings.metrics[m]),
    [hoursSettings.metrics],
  );

  const looks = useMemo(() => {
    const timeslotById = new Map<string, { id: string; weekday?: number | null; order?: number | null; label?: string | null; start_time?: string | null; end_time?: string | null }>();
    const timeslotsByWorkplaceName = new Map<string, { id: string; weekday?: number | null; order?: number | null; label?: string | null; start_time?: string | null; end_time?: string | null }[]>();
    for (const ts of workplaceTimeslots) timeslotById.set(String(ts.id), ts);
    for (const ts of [...workplaceTimeslots].sort((a, b) => (a.order || 0) - (b.order || 0))) {
      const workplace = workplaces.find((w) => String(w.id) === String(ts.workplace_id));
      if (!workplace?.name) continue;
      const list = timeslotsByWorkplaceName.get(workplace.name) || [];
      list.push(ts);
      timeslotsByWorkplaceName.set(workplace.name, list);
    }
    return {
      timeslotById,
      timeslotsByWorkplaceName,
      isHolidayDate: isPublicHoliday
        ? (dateStr: string) => Boolean(isPublicHoliday(new Date(`${dateStr}T00:00:00`)))
        : undefined,
    };
  }, [workplaceTimeslots, workplaces, isPublicHoliday]);

  const today = format(new Date(), 'yyyy-MM-dd');

  const summariseRange = useMemo(() => (
    (from: string, to: string) => summariseWishlistHours({
      shifts,
      wishes,
      doctorId: String(doctor.id),
      from,
      to,
      today,
      lookups: looks,
      targetWeeklyHours,
    })
  ), [shifts, wishes, doctor.id, today, looks, targetWeeklyHours]);

  /** Segments for a range: worked (grey) + planned (dark green) + wished (light green). */
  const rangeSegments = useMemo(() => (
    (from: string, to: string): HoursSegment[] =>
      formatHoursSegments(summariseRange(from, to), hoursSettings.metrics)
  ), [summariseRange, hoursSettings.metrics]);

  /** Month → its segments plus the segments of each calendar week. */
  const hoursByMonth = useMemo(() => {
    const map = new Map<string, {
      monthSegments: HoursSegment[] | null;
      weeks: Array<{ key: string; segments: HoursSegment[] }>;
    }>();
    if (!hoursSettings.enabled || enabledHourMetrics.length === 0) return map;

    const showMonth = hoursSettings.period !== 'week';
    const showWeeks = hoursSettings.period !== 'month';

    for (const month of months) {
      const range = monthRange(month.getFullYear(), month.getMonth());
      const weeks = showWeeks
        ? weekRangesInMonth(month.getFullYear(), month.getMonth()).map((week) => ({
          key: week.key,
          segments: rangeSegments(week.from, week.to),
        }))
        : [];
      map.set(format(month, 'yyyy-MM'), {
        monthSegments: showMonth ? rangeSegments(range.from, range.to) : null,
        weeks,
      });
    }
    return map;
  }, [hoursSettings.enabled, hoursSettings.period, enabledHourMetrics.length, months, rangeSegments]);

  const yearSummary = useMemo(
    () => (hoursSettings.enabled ? summariseRange(`${year}-01-01`, `${year}-12-31`) : null),
    [hoursSettings.enabled, summariseRange, year],
  );

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [dragStartDate, setDragStartDate] = useState<Date | null>(null);
  const [dragCurrentDate, setDragCurrentDate] = useState<Date | null>(null);

  const dragSelectedDateKeys = useMemo(() => {
    if (!dragStartDate || !dragCurrentDate) return new Set<string>();

    let start = parseISO(format(dragStartDate, 'yyyy-MM-dd'));
    let end = parseISO(format(dragCurrentDate, 'yyyy-MM-dd'));
    if (!start || !end) return new Set<string>();

    if (isAfter(start, end)) {
      const temp = start;
      start = end;
      end = temp;
    }

    const keys = new Set<string>();
    let cursor = start;
    while (!isAfter(cursor, end)) {
      keys.add(format(cursor, 'yyyy-MM-dd'));
      cursor = addDays(cursor, 1);
    }
    return keys;
  }, [dragStartDate, dragCurrentDate]);

  const finishDragSelection = () => {
    if (!isDragging || !dragStartDate || !dragCurrentDate) return;

    const sortedDateKeys = Array.from(dragSelectedDateKeys).sort();

    if (onRangeSelect) {
      const start = parseISO(sortedDateKeys[0]);
      const end = parseISO(sortedDateKeys[sortedDateKeys.length - 1]);
      onRangeSelect(start, end);
    } else if (onToggle && sortedDateKeys.length > 0) {
      // Passieren der gesamten Drag-Auswahl an den Parent,
      // damit der Dialog den Zeitraum vorausfüllen kann
      onToggle(parseISO(sortedDateKeys[0]), null, sortedDateKeys);
    }

    setIsDragging(false);
    setDragStartDate(null);
    setDragCurrentDate(null);
  };

  useEffect(() => {
    const handleWindowMouseUp = () => {
      finishDragSelection();
    };

    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => { window.removeEventListener('mouseup', handleWindowMouseUp); };
  });

  const handleDayMouseDown = (date: Date, event: MouseEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    setIsDragging(true);
    setDragStartDate(date);
    setDragCurrentDate(date);
  };

  const handleDayMouseEnter = (date: Date) => {
    if (!isDragging) return;
    setDragCurrentDate(date);
  };

  const handleDayMouseUp = () => {
    finishDragSelection();
  };

  const getDayStatus = (date: Date): DayStatus | null => {
    const dateStr = format(date, 'yyyy-MM-dd');
    
    // 1. Check Absences (ShiftEntry)
    const absencePositions = ["Urlaub", "Frei", "Krank", "Dienstreise", "Nicht verfügbar"];
    const shift = shifts.find(s => s.date === dateStr && absencePositions.includes(s.position));
    if (shift) return { type: 'absence', label: shift.position };

    // 2. Check Wishes
    const dateWishes = wishes.filter(w => isWishOnDate(w, dateStr));
    // Ein abgelehnter Wunsch bleibt sichtbar (der Planer soll sehen, dass er
    // abgelehnt hat), darf aber einen noch offenen oder genehmigten Wunsch
    // desselben Tages nicht verdrängen.
    const activeWishes = dateWishes.filter(w => w.status !== 'rejected');
    const visibleWishes = activeWishes.length > 0 ? activeWishes : dateWishes;
    const wish = visibleWishes.find(w => w.type === 'no_service')
      || visibleWishes.find(w => w.type === 'avoid_service')
      || visibleWishes[0];
    if (wish) {
      return {
        type: 'wish',
        label: wish.type,
        data: wish,
        serviceWishes: collectDayServiceWishes(wishes, dateStr),
      };
    }

    return null;
  };

  return (
    <div className="bg-surface rounded-lg shadow-sm border border-slate-200 p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <div className={`w-12 h-12 rounded-full flex items-center justify-center text-lg font-bold shadow-sm ${doctor.color || "bg-slate-100"}`}>
              {doctor.initials}
          </div>
          <div>
              <h2 className="text-xl font-bold text-slate-900">{doctor.name}</h2>
              <p className="text-slate-500">{doctor.role} • Wunschkiste {year}</p>
              {contractInfo && (
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="text-slate-500">Vertrag: {contractInfo.contractRangeLabel}</span>
                  <span className={contractInfo.remainingTone}>{contractInfo.remainingLabel}</span>
                </div>
              )}
          </div>
        </div>
        <WishHoursSettingsPopover settings={hoursSettings} onChange={updateHoursSettings} />
      </div>

      {yearSummary && enabledHourMetrics.length > 0 && (
        <div
          className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
          data-testid="wishlist-hours-summary"
        >
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Jahr {year}</span>
          {(Object.keys(HOURS_METRIC_LABELS) as HoursMetric[])
            .filter((metric) => hoursSettings.metrics[metric])
            .map((metric) => (
              <span
                key={metric}
                className="text-sm text-slate-700"
                title={HOURS_METRIC_TOOLTIPS[metric]}
                data-testid={`wishlist-year-hours-${metric}`}
              >
                <span className="text-slate-500">{HOURS_METRIC_LABELS[metric]}:</span>{' '}
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    HOURS_TONE_CLASSES[
                      metric === 'planned' ? 'planned'
                        : metric === 'wished' ? 'wished'
                          : metric === 'weekends' ? 'weekends'
                            : metric === 'target' ? 'target'
                              : 'worked'
                    ],
                  )}
                >
                  {metric === 'worked' ? formatHours(yearSummary.workedMinutes)
                    : metric === 'planned' ? formatHours(yearSummary.plannedMinutes)
                      : metric === 'wished' ? formatHours(yearSummary.wishedMinutes)
                        : metric === 'target'
                          ? (yearSummary.targetMinutes === null ? '–' : formatHours(yearSummary.targetMinutes))
                          : String(yearSummary.weekendsWorked)}
                  {isHourMetric(metric) && !(metric === 'target' && yearSummary.targetMinutes === null) ? ' h' : ''}
                </span>
              </span>
            ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {months.map(month => (
          <MonthCalendar 
            key={month.toString()} 
            month={month} 
            getDayStatus={getDayStatus}
            occupiedWishDates={occupiedWishDates}
            onDateClick={onToggle}
            onDayMouseDown={handleDayMouseDown}
            onDayMouseEnter={handleDayMouseEnter}
            onDayMouseUp={handleDayMouseUp}
            dragSelectedDateKeys={dragSelectedDateKeys}
            minSelectableDate={minSelectableDate}
            contractInfo={contractInfo}
            isSchoolHoliday={isSchoolHoliday}
            isPublicHoliday={isPublicHoliday}
            showOccupiedDates={showOccupiedDates}
            serviceColors={serviceColors}
            hoursLabel={hoursByMonth.get(format(month, 'yyyy-MM'))?.monthSegments ?? null}
            weekHoursLabels={hoursByMonth.get(format(month, 'yyyy-MM'))?.weeks ?? []}
          />
        ))}
      </div>
    </div>
  );
}

function MonthCalendar({ month, getDayStatus, occupiedWishDates, onDateClick, onDayMouseDown, onDayMouseEnter, onDayMouseUp, dragSelectedDateKeys, minSelectableDate, contractInfo, isSchoolHoliday: checkSchoolHoliday, isPublicHoliday: checkPublicHoliday, showOccupiedDates, hoursLabel, weekHoursLabels = [], serviceColors = {} }: MonthCalendarProps) {
  const weeks = useMemo(() => {
    const firstOfMonth = startOfMonth(month);
    const lastOfMonth = endOfMonth(month);
    const result: Array<{ key: string; days: Array<Date | null> }> = [];
    let cursor = startOfWeek(firstOfMonth, { weekStartsOn: 1 });
    while (cursor <= lastOfMonth) {
      const weekDays: Array<Date | null> = [];
      for (let offset = 0; offset < 7; offset += 1) {
        const day = addDays(cursor, offset);
        weekDays.push(day >= firstOfMonth && day <= lastOfMonth ? day : null);
      }
      result.push({ key: format(cursor, "yyyy-'W'II"), days: weekDays });
      cursor = addDays(cursor, 7);
    }
    return result;
  }, [month]);

  // The hours gutter is only reserved while week labels are shown.
  const hasWeekLabels = weekHoursLabels.length > 0;
  const weekColumn = hasWeekLabels ? '2.9rem repeat(7, minmax(0, 1fr))' : 'repeat(7, minmax(0, 1fr))';
  const weekHoursByKey = new Map(weekHoursLabels.map((week) => [week.key, week]));

  const renderDayCell = (date: Date) => {
    const status = getDayStatus(date);
    const isWeekendDay = isWeekend(date);
    const isHoliday = checkPublicHoliday ? checkPublicHoliday(date) : false;
    const isSchoolHoliday = checkSchoolHoliday ? checkSchoolHoliday(date) : false;

    let colorClass = "";
    const content = format(date, 'd');
    let title = isHoliday ? 'Feiertag' : isSchoolHoliday ? 'Ferien' : '';
    let style: React.CSSProperties = {};
    let isNegativeWish = false;

    // Green border if ANYONE has a wish here (only if enabled)
    const dateStr = format(date, 'yyyy-MM-dd');
    const minSelectableDateStr = minSelectableDate ? format(minSelectableDate, 'yyyy-MM-dd') : null;
    const isBeforeDeadline = !!minSelectableDateStr && dateStr < minSelectableDateStr;
    const isBoundaryDate = !!minSelectableDateStr && dateStr === minSelectableDateStr;
    const isContractDisabled = !isDateWithinContract(date, contractInfo?.contractStart, contractInfo?.contractEnd);
    const isContractEnd = Boolean(contractInfo?.contractEnd) && dateStr === contractInfo!.contractEnd;
    const isOccupied = showOccupiedDates && occupiedWishDates && occupiedWishDates.has(dateStr);
    const borderClass = isOccupied ? "ring-2 ring-emerald-400/60 z-10" : "";
    const isDragSelected = dragSelectedDateKeys?.has(dateStr);

    // Find the actual wish object if status is 'wish'
    // We need to pass the wish object in getDayStatus to access priority/status
    // But getDayStatus currently returns { type, label }. 
    // Let's modify getDayStatus in parent or fetch it here if passed.
    // Actually, status currently comes from parent getDayStatus. 
    // We need to update getDayStatus signature in parent WishList.js (wait, it's in WishYearView.js)

    // Wait, `getDayStatus` is defined inside `WishYearView` component in the same file.
    // I need to update `getDayStatus` in `WishYearView` to return the full wish object.

    // Wait, `getDayStatus` is defined inside `WishYearView` component in the same file.
    // I need to update `getDayStatus` in `WishYearView` to return the full wish object.

      if (isContractDisabled) {
        colorClass = "text-slate-300 cursor-not-allowed";
        style = {
          backgroundColor: '#f8fafc',
          backgroundImage: 'repeating-linear-gradient(135deg, rgba(148, 163, 184, 0.22) 0, rgba(148, 163, 184, 0.22) 4px, transparent 4px, transparent 10px)'
        };
        title = 'Außerhalb der Vertragslaufzeit';
      } else if (status) {
        if (status.type === 'absence') {
            colorClass = "bg-slate-100 text-slate-400 cursor-not-allowed"; 
            title = `${status.label} (Abwesenheit)`;
        } else if (status.type === 'wish') {
            const wish = status.data; // Needs update in getDayStatus
            const isApproved = wish?.status === 'approved';
            const isRejected = wish?.status === 'rejected';
            const isPending = wish?.status === 'pending' || !wish?.status;

            let baseColor = "";
            let ringColor = "";
            // Ein Dienstwunsch trägt die Farbe seines Dienstes; Rot bleibt dem
            // „Kein Dienst"-Wunsch. Ohne konfigurierte Farbe bleibt das grüne
            // Standardfeld, damit ein unbekannter Dienst lesbar bleibt.
            const isPositionWish = status.label === 'service' || status.label === 'avoid_service';
            const serviceColor = isPositionWish && wish?.position
                ? serviceColors[wish.position]
                : undefined;

            if (isPositionWish) {
              isNegativeWish = status.label === 'avoid_service';
                if (serviceColor) {
                    baseColor = "";
                    // Abgelehnt wird nur abgeschwächt statt umgefärbt — die
                    // Dienstfarbe bleibt erkennbar. `opacity` statt eines
                    // Alpha-Suffixes, weil die Farbe aus den Einstellungen
                    // jedes gültige CSS-Format haben darf.
                    style = {
                        backgroundColor: serviceColor.bg,
                        color: serviceColor.text,
                        ...(isRejected ? { opacity: 0.45 } : {}),
                    };
                } else {
                    baseColor = isRejected ? "bg-green-50 text-green-300" : "bg-green-100 text-green-700";
                }
                ringColor = isNegativeWish ? 'ring-red-600' : "ring-slate-700";
                title = isNegativeWish
                  ? `Dienst vermeiden: ${wish?.position ?? 'Dienst'} (${wish?.priority || 'mittel'})`
                  : `Dienstwunsch: ${wish?.position ?? 'Dienst'} (${wish?.priority || 'mittel'})`;

                // Mehrere Dienstwünsche am selben Tag: die Zelle wird in
                // Farbsegmente geteilt — dieselbe Darstellung wie der Chip im
                // Wochenplan. Ein einzelner Wunsch bleibt einfarbig.
                const dayServiceWishes = status.serviceWishes ?? [];
                const stripes = buildServiceColorStripes(
                  dayServiceWishes.map((entry) => (entry.position ? serviceColors[entry.position]?.bg : undefined) ?? ''),
                );
                if (stripes) {
                  style = { ...style, backgroundImage: stripes };
                  const parts = dayServiceWishes.map((entry) => (
                    `${entry.type === 'avoid_service' ? 'vermeiden' : 'wünscht'}: ${entry.position}`
                  ));
                  title = `${dayServiceWishes.length} Dienstwünsche — ${parts.join(' · ')}`;
                }
            } else {
                baseColor = isRejected ? "bg-red-50 text-red-300" : "bg-red-100 text-red-700";
                ringColor = "ring-red-600";
                title = `Kein Dienst (${wish?.priority || 'mittel'})`;
            }

            if (isRejected) {
                // Abgelehnt bleibt sichtbar, aber unübersehbar markiert: die
                // Tageszahl ist durchgestrichen und ein rotes Kreuz sitzt in
                // der Ecke. Abblenden allein war nicht als Ablehnung lesbar.
                colorClass = `${baseColor} ring-1 ring-slate-200 relative overflow-hidden line-through decoration-2`;
                title += " - Abgelehnt";
            } else if (isApproved) {
                colorClass = `${baseColor} ring-2 ${ringColor} font-extrabold hover:brightness-95`;
                title += " - Genehmigt";
            } else {
                // Ausstehend oder nur vermerkt: beides ist noch offen, der
                // Tooltip nennt den Unterschied.
                colorClass = `${baseColor} ring-1 ${ringColor} border-dashed border-2 border-white hover:brightness-95`;
                title += wish?.status === 'noted' ? " - Vermerkt" : " - Ausstehend";
            }

            if (wish?.reason) title += `\nGrund: ${wish.reason}`;
              if (hasWishRange(wish)) title += `\nZeitraum: ${getWishStartDate(wish)} bis ${getWishEndDate(wish)}`;
            if (wish?.admin_comment) title += `\nAdmin: ${wish.admin_comment}`;
        }
    } else {
        // Base colors
        if (isHoliday) {
            colorClass = "text-blue-900 hover:bg-blue-100";
            style = { 
                backgroundColor: '#eff6ff', // blue-50
                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(59, 130, 246, 0.1) 5px, rgba(59, 130, 246, 0.1) 10px)'
            };
        } else if (isSchoolHoliday) {
            colorClass = "text-green-900 hover:bg-green-100";
            style = { 
                backgroundColor: '#f0fdf4', // green-50
                backgroundImage: 'repeating-linear-gradient(45deg, transparent, transparent 5px, rgba(34, 197, 94, 0.1) 5px, rgba(34, 197, 94, 0.1) 10px)'
            };
        } else if (isWeekendDay) {
            colorClass = "bg-slate-50 text-slate-400 hover:bg-slate-100";
        } else {
            colorClass = "hover:bg-slate-100 text-slate-700";
        }
    }

    const finalStyle: React.CSSProperties = {
        ...style,
        ...(status ? {} : (isOccupied ? { boxShadow: "inset 0 0 0 2px #34d399" } : {}))
    };

    return (
      <button
        key={date.toString()}
        data-testid={`wishlist-day-${dateStr}`}
        data-wish-status={status?.type === 'wish' ? (status.data?.status ?? 'pending') : undefined}
        onMouseDown={(e) => !isBeforeDeadline && !isContractDisabled && onDayMouseDown?.(date, e)}
        onMouseEnter={() => !isBeforeDeadline && !isContractDisabled && onDayMouseEnter?.(date)}
        onMouseUp={() => onDayMouseUp?.()}
        onDragStart={(e) => { e.preventDefault(); }}
        className={cn(
          "aspect-square flex items-center justify-center rounded-sm transition-colors text-xs sm:text-sm select-none relative",
          colorClass,
          !status && borderClass,
          isDragSelected && !isContractDisabled && "ring-2 ring-indigo-500 bg-indigo-100 text-indigo-900",
          isBeforeDeadline && "opacity-35 cursor-not-allowed hover:bg-transparent",
          isBoundaryDate && "ring-2 ring-cyan-500"
        )}
        style={finalStyle}
        title={
          (isBeforeDeadline ? `Gesperrt bis ${minSelectableDateStr}. ` : '') +
          (isContractDisabled ? 'Außerhalb der Vertragslaufzeit. ' : '') +
          title + ' ' + format(date, 'dd.MM.yyyy') +
          (isBoundaryDate ? ' (ab hier aktiv)' : '') +
          (isOccupied ? ' (Wunsch vorhanden)' : '')
        }
      >
        {content}
        {status?.type === 'wish' && status.data?.status === 'rejected' && (
          <span
            data-testid="wishlist-day-rejected-marker"
            aria-label="Wunsch abgelehnt"
            className="pointer-events-none absolute bottom-0 right-0 flex items-center justify-center rounded-tl-sm bg-surface/70 px-[1px] text-[9px] font-bold leading-none text-red-600"
          >
            ✕
          </span>
        )}
        {isNegativeWish && <span className="pointer-events-none absolute inset-0 rounded-sm ring-2 ring-inset ring-red-600" style={AVOID_STRIKE_STYLE} aria-hidden="true" />}
        {isContractEnd && (
            <span className="pointer-events-none absolute inset-y-0 right-0 w-[2px] bg-rose-500" aria-hidden="true" />
        )}
      </button>
    );
  };

  return (
    <div className="border rounded-md p-3">
      <div className="font-bold text-center mb-2 text-slate-700 capitalize">
        {format(month, 'MMMM', { locale: de })}
        {hoursLabel && (
          <HoursSegments
            segments={hoursLabel}
            className="ml-1.5 text-xs font-normal"
            testId={`wishlist-year-month-hours-${format(month, 'yyyy-MM')}`}
            parentheses
          />
        )}
      </div>
      <div className="grid gap-x-1 gap-y-1 text-xs mb-1" style={{ gridTemplateColumns: weekColumn }}>
        {hasWeekLabels && <div />}
        {['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => (
          <div key={d} className="text-center text-slate-400 font-medium">{d}</div>
        ))}
      </div>
      <div className="grid gap-1 text-sm" style={{ gridTemplateColumns: weekColumn }}>
        {weeks.map(week => {
          const weekHours = weekHoursByKey.get(week.key);
          return (
            <div key={week.key} className="contents">
              {hasWeekLabels && (
                <div
                  className="flex flex-col items-end justify-center pr-1 text-[9px] leading-tight text-slate-400"
                  data-testid={`wishlist-year-week-hours-${week.key}`}
                >
                  {weekHours && (
                    <HoursSegments segments={weekHours.segments} className="text-[9px]" layout="stacked" />
                  )}
                </div>
              )}
              {week.days.map((day, dayIndex) => (day ? renderDayCell(day) : <div key={`gap-${week.key}-${dayIndex}`} />))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
