/* eslint-disable @typescript-eslint/no-explicit-any -- Extraction-only step: the
   body is moved verbatim from ScheduleBoard.tsx and preserves the original `any`
   propagation. Typing happens in a follow-up commit (plan step 6). */
import { isValid, format } from 'date-fns';
import { toast } from 'sonner';
import { useMemo } from 'react';
import type { ReactNode, CSSProperties } from 'react';
import { Draggable } from '@hello-pangea/dnd';
import type { DraggableProvided, DraggableStateSnapshot, DraggableRubric } from '@hello-pangea/dnd';
import { Plus, Link2 } from 'lucide-react';
import { resolveChipPaint, isTintedStyle, chipColorStyle } from '@/utils/colorTint';
import { api } from '@/api/client';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import DraggableShift from './DraggableShift';
import DroppableCell from './DroppableCell';
import { LateAvailabilityBadge } from './scheduleBoardHelpers';
import { getRotationTimeDisplay } from './rotationTimeDisplay';
import { releasedChipTitlePart } from './releasedChipDisplay';
import { getShiftTimeDeviation } from './scheduleBoardHelpers';
import { cn } from '@/lib/utils';
import {
  getShiftTimeRangeLabel,
  getShiftNameDisplay,
  getMultiStaffLayout,
  getMultiStaffNameDisplay,
  getDoctorNameLabel,
  MULTI_STAFF_BAR_GAP,
  normalizeDraggableId,
  stripPanelPrefix,
} from './scheduleBoardHelpers';
import type { ScheduleBoardContextValue } from './ScheduleBoardContext';
import { getShiftsForScheduleCell } from '@/components/schedule/scheduleShiftLookup';
import { holdsAllQual, holdsAnyQual, isFullyQualified, hasQualifiedColleague } from '@/components/validation/placement/placementPrimitives';
import { parseTrainingMode } from '@/components/validation/placement/placementSettings';
import { isNonWorkingShiftPosition } from '@/utils/shiftPositionUtils';
import { getTisowareDescription } from '@/utils/tisowareNote';
import { resolveScheduleTimeLabel } from '@/utils/scheduleTimeDisplay';
import { DEFAULT_COLORS } from '@/utils/colorDefaults';
import { resolveShiftAbbreviation } from '@/utils/shiftAbbreviation';
import { buildShiftHoverTitle } from '@/utils/shiftHoverTitle';
import { formatTimeslotTimeRange } from './scheduleBoardHelpers';
import WishSuggestionChip from './WishSuggestionChip';
import { describeSuggestion, suggestionsForServiceCell } from './wishSuggestions';
import {
  ABSENCE_REQUEST_POSITIONS,
  describeAbsenceSuggestion,
  suggestionsForAbsenceCell,
} from './absenceSuggestions';
import { getWorkplaceCategoriesFromSettings, workplaceAllowsMultiple } from '@/utils/workplaceCategoryUtils';

/** Stable empty set: a new Set on every render would defeat the cell memo. */
const EMPTY_DOCTOR_IDS: ReadonlySet<string> = new Set<string>();

/**
 * Zeilen, in denen ein beantragter Urlaub/Frei/Dienstreise erscheinen kann.
 * „Krank“ und „Nicht verfügbar“ fehlen bewusst: sie werden nicht beantragt.
 */
const ABSENCE_ROW_NAMES: ReadonlySet<string> = new Set(ABSENCE_REQUEST_POSITIONS);

export function useCellRenderers(ctx: ScheduleBoardContextValue) {
  const {
    isReadOnly,
    user,
    isCtrlPressed,
    draggingShiftId,
    highlightMyName,
    selectedDoctorId,
    nameMode,
    isSplitViewEnabled,
    isMonthView,
    isDayView,
    isEmbeddedSchedule,
    showWishSuggestions,
    wishSuggestionCandidates,
    absenceSuggestionCandidates,
    busyDoctorIdsByDate,
    acceptWishSuggestion,
    acceptAbsenceSuggestion,
    effectiveGridFontSize,
    shiftBoxSize,
    setRotationDemandDialog,
    setRotationAssignmentDialog,
    crossTenantShiftsByCell,
    linkedWorkplacesByName,
    partnerRoleColors,
    activeLinkTenantId,
    rotationAssignmentsByCell,
    rotationDemandsByCell,
    openReturnRequestByAssignmentId,
    jokerDoctorById,
    doctorByCentralEmployeeId,
    centralEmployeesById,
    doctorById,
    springerDoctorById,
    workplaceByName,
    lateRotationIndicatorByDoctorDay,
    allDisplayDocsByDate,
    currentWeekShiftLookup,
    currentWeekShifts,
    workplaceTimeslots,
    workTimeModelMap,
    colorSettings,
    isLoadingColors,
    systemSettings,
    updateShiftMutation,
    queryClient,
    openPoolEditDialog,
    getDoctorChipLabel,
    getRoleColor,
    getDoctorWithEffectiveFte,
    handleShiftTimeslotEdit,
    getFairnessInfo,
    getShiftWishMarker,
    getCellNote,
    openCellNoteEditor,
    getDoctorQualIds,
    getWpRequiredQualIds,
    getWpExcludedQualIds,
    timeDisplayMode,
    isPublicHoliday,
  } = ctx;

    const renderCrossTenantCell = (workplace: any, dateStr: any) => {
        const shifts = crossTenantShiftsByCell.get(`${workplace.id}|${dateStr}`) || [];
        const canWrite = !isReadOnly && (workplace.canWrite !== false);
        return (
            <div
                className={`min-h-[40px] p-1 flex flex-wrap gap-1 transition-colors ${canWrite ? 'cursor-pointer hover:bg-indigo-50/40' : ''}`}
                onClick={(e) => {
                    if (!canWrite) return;
                    // Only open "create" when clicking empty area
                    if (e.target === e.currentTarget) {
                        openPoolEditDialog(workplace, dateStr, null);
                    }
                }}
            >
                {shifts.map((shift: any) => (
                    <button
                        key={shift.id}
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (canWrite) openPoolEditDialog(workplace, dateStr, shift);
                        }}
                        className={`text-[10px] px-1.5 py-0.5 rounded border shadow-sm max-w-[140px] truncate ${shift.belongs_to_active_tenant ? 'bg-indigo-100 border-indigo-200 text-indigo-800' : 'bg-slate-100 border-slate-200 text-slate-700'}`}
                        title={`${shift.employee_name} · ${shift.workplace_name}`}
                        disabled={!canWrite}
                    >
                        {shift.employee_name}
                    </button>
                ))}
                {canWrite && shifts.length === 0 && (
                    <span
                        className="text-[10px] text-slate-400 inline-flex items-center gap-0.5 pointer-events-none"
                    >
                        <Plus className="w-3 h-3" />
                    </span>
                )}
            </div>
        );
    };

    // Returns the linked-workplace partners that should be shown for a row:
    // only partners from OTHER tenants — own tenant's workplaces are already
    // visible as separate rows in the schedule.
    const getLinkedWorkplacePartners = (rowName: any): any[] => {
        const rawPartners = linkedWorkplacesByName[rowName] || linkedWorkplacesByName[rowName.trim()];
        if (!rawPartners || rawPartners.length === 0) return [];
        const partners = activeLinkTenantId
            ? rawPartners.filter((p: any) => String(p.tenant_id) !== String(activeLinkTenantId))
            : rawPartners;
        return partners.length > 0 ? partners : [];
    };

    /**
     * Chip colour for a person assigned at a PARTNER tenant's workplace.
     * Uses the colours configured in that partner tenant ("Farben anpassen"),
     * falling back to its built-in defaults — e.g. "Azubi" renders blue when
     * the MTR tenant has configured a blue Azubi colour. Without any match
     * the neutral grey of regular uncoloured chips is used.
     */
    const resolvePartnerChipColor = (partnerTenantId: string | undefined, doctorRole: string | null | undefined): { backgroundColor: string; color: string } => {
        const roleName = String(doctorRole ?? '').trim();
        const rows = partnerTenantId && partnerRoleColors ? partnerRoleColors[String(partnerTenantId)] : undefined;
        if (rows && roleName) {
            const row = rows.find((r) => r.name === roleName);
            if (row?.bg_color && row.text_color) return { backgroundColor: row.bg_color, color: row.text_color };
        }
        const fallback = roleName ? DEFAULT_COLORS.roles[roleName] : undefined;
        if (fallback) return { backgroundColor: fallback.bg, color: fallback.text };
        return { backgroundColor: '#f3f4f6', color: '#1f2937' };
    };

    // Inline read-only panel showing the partner workplaces' staffing for one
    // day, rendered beside the own cell in day view. Returns two flex
    // children meant to sit next to the own cell in a flex row: a fixed-width
    // workplace-name column (styled like the row header via
    // headerClassName/headerStyle) and a flexible chips column. Both the own
    // cell and the chips column use flex-1, so the split stays symmetrical
    // with the name column centered between them.
    const renderLinkedWorkplacesPanel = (
        rowName: any,
        dateStr: any,
        headerClassName = '',
        headerStyle?: CSSProperties,
    ): ReactNode => {
        const partners = getLinkedWorkplacePartners(rowName);
        if (partners.length === 0) return null;
        return (
            <>
                <div className="w-24 shrink-0 flex flex-col divide-y divide-slate-100 border-l border-slate-200">
                    {partners.map((partner: any) => (
                        <div
                            key={`name-${partner.tenant_id}__${partner.workplace_name}`}
                            className={`flex-1 min-h-[30px] p-2 text-sm font-medium flex items-center justify-center ${headerClassName}`}
                            style={headerStyle}
                            title={partner.workplace_name}
                        >
                            <span className="truncate">{partner.workplace_name}</span>
                        </div>
                    ))}
                </div>
                <div
                    data-testid={`schedule-linked-workplaces-panel-${rowName}`}
                    className="flex-1 min-w-0 flex flex-col divide-y divide-teal-100"
                >
                    {partners.map((partner: any) => {
                        const shiftsForDay = (partner.shifts || []).filter((s: any) => s.date === dateStr);
                        return (
                            <div
                                key={`chips-${partner.tenant_id}__${partner.workplace_name}`}
                                className="flex-1 min-h-[30px] min-w-0 p-1 bg-teal-50/30"
                            >
                                {shiftsForDay.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                        {shiftsForDay.map((s: any, idx: any) => {
                                            const timeLabel = s.start_time && s.end_time
                                                ? `(${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})`
                                                : s.start_time
                                                    ? `(${s.start_time.slice(0, 5)})`
                                                    : '';
                                            const chipColor = resolvePartnerChipColor(partner.tenant_id, s.doctor_role);
                                            return (
                                                <Badge
                                                    key={idx}
                                                    className="border font-normal max-w-full truncate px-2 py-0.5 shadow-sm"
                                                    variant="outline"
                                                    style={{ backgroundColor: chipColor.backgroundColor, color: chipColor.color, borderColor: 'transparent', fontSize: `${effectiveGridFontSize}px` }}
                                                >
                                                    <span className="font-bold">{s.doctor_name}</span>
                                                    {timeLabel ? `\u00A0${timeLabel}` : ''}
                                                </Badge>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <p className="text-[10px] text-slate-400 italic p-1">nicht besetzt</p>
                                )}
                            </div>
                        );
                    })}
                </div>
            </>
        );
    };

    // Popover button for week view: positioned absolute top-right inside a
    // cell, visible only on row hover. (Day view shows the partners inline
    // beside the cell instead — see renderLinkedWorkplacesPanel.)
    const renderLinkedWorkplaceCellButton = (rowName: any, dateStr: any) => {
        const partners = getLinkedWorkplacePartners(rowName);
        if (partners.length === 0) return null;
        return (
            <Popover>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        className="absolute top-0.5 right-0.5 z-10 p-0.5 rounded bg-surface/80 text-teal-500 hover:text-teal-700 hover:bg-surface shadow-sm opacity-0 group-hover/cell:opacity-100 transition-opacity"
                        title="Verknüpfte Arbeitsplätze anzeigen"
                    >
                        <Link2 className="w-3 h-3" />
                    </button>
                </PopoverTrigger>
                <PopoverContent className="w-72 p-3" align="start" side="right">
                    <div className="space-y-3">
                        <h4 className="font-semibold text-sm text-slate-800 border-b pb-1.5 flex items-center gap-2">
                            <Link2 className="w-4 h-4 text-teal-600" />
                            Verknüpfte Arbeitsplätze
                        </h4>
                        {partners.map((partner: any) => {
                            const shiftsForDay = (partner.shifts || []).filter((s: any) => s.date === dateStr);
                            return (
                                <div key={`cell-${partner.tenant_id}__${partner.workplace_name}`}>
                                    <div className="flex items-center gap-2 mb-1">
                                        <Badge variant="outline" className="text-[10px] font-semibold text-teal-700 border-teal-200 bg-teal-50/50">
                                            {partner.tenant_name}
                                        </Badge>
                                        <span className="text-sm font-medium text-slate-700">{partner.workplace_name}</span>
                                    </div>
                                    {shiftsForDay.length > 0 ? (
                                        <div className="flex flex-wrap gap-1.5 ml-1">
                                            {shiftsForDay.map((s: any, idx: any) => (
                                                <Badge
                                                    key={idx}
                                                    className="border text-[11px] font-normal shadow-sm"
                                                    variant="outline"
                                                    style={{ backgroundColor: resolvePartnerChipColor(partner.tenant_id, s.doctor_role).backgroundColor, color: resolvePartnerChipColor(partner.tenant_id, s.doctor_role).color }}
                                                >
                                                    {s.doctor_name}
                                                    {s.start_time && s.end_time
                                                        ? ` (${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})`
                                                        : s.start_time
                                                            ? ` (${s.start_time.slice(0, 5)})`
                                                            : ''}
                                                </Badge>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-400 italic ml-1">nicht besetzt</p>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </PopoverContent>
            </Popover>
        );
    };

    // ================================================================
    //  Springerpool-Rotationen — Zellen-Rendering
    // ================================================================
    // Zwei Modi:
    //   Pool-Planer (canWrite=true)  → EXAKT wie normale Rotationen:
    //                                   Droppable, grüner Hintergrund,
    //                                   Chips mit getDoctorChipLabel,
    //                                   Zeit im Chip + Timeslot-Dialog
    //   Station (canWrite=false)      → Timeslot-Sub-Zeilen mit Bedarf
    // ================================================================

    const renderRotationCell = (workplace: any, dateStr: any, extraProps: any = {}) => {
        const assignments = rotationAssignmentsByCell.get(`${workplace.id}|${dateStr}`) || [];
        const canWrite = !isReadOnly && (workplace.canWrite !== false);
        const hasTimeslots = workplace.timeslots_enabled && workplace.timeslots?.length > 0;
        const { isToday, isWeekend, isAlternate, baseClassName, baseStyle } = extraProps;

        const resolveEmp = (a: any) => {
            // The server falls back to '#<employee_id>' when it cannot resolve a
            // name. Treat that as unresolved so the local maps get a chance —
            // otherwise the raw id leaks into the UI.
            const serverName = typeof a.employee_name === 'string' ? a.employee_name.trim() : '';
            const hasServerName = Boolean(serverName) && !serverName.startsWith('#');

            const localDoc = doctorById.get(String(a.employee_id))
                || jokerDoctorById.get(String(a.employee_id))
                || doctorByCentralEmployeeId.get(String(a.employee_id));

            const centralEmployee = centralEmployeesById.get(String(a.employee_id));
            const centralName = centralEmployee
                ? [centralEmployee.first_name, centralEmployee.last_name].filter(Boolean).join(' ').trim()
                : '';

            const name = (hasServerName ? serverName : '')
                || localDoc?.name
                || centralName
                || `#${a.employee_id}`;
            const initials = String(a.employee_initials || '').trim() || localDoc?.initials || '';

            return { name, initials, role: localDoc?.role };
        };

        const getEmpName = (a: any) => resolveEmp(a).name;

        // Compact chip label (Kürzel) — same helper the rest of the grid uses,
        // so the ward sees the same abbreviation as the pool planner.
        const getEmpChipLabel = (a: any) => {
            const { name, initials, role } = resolveEmp(a);
            const label = getDoctorChipLabel({ id: a.employee_id, name, initials, role } as any);
            return label || name;
        };

        // Collect demands for this cell
        const cellDemands: any[] = [];
        for (const [key, demand] of rotationDemandsByCell) {
            const [wpId, dDate] = key.split('|');
            if (wpId === String(workplace.id) && dDate === dateStr) {
                cellDemands.push(demand);
            }
        }

        const canDemand = !!(workplace as any).canDemand;
        const openDemandFor = (timeslot: any = null) => {
            if (!canDemand) return;
            const demandKey = `${workplace.id}|${dateStr}|${timeslot?.id || ''}`;
            const existing = rotationDemandsByCell.get(demandKey);
            setRotationDemandDialog({
                open: true, workplace, date: dateStr, timeslot,
                existingDemand: existing || null,
            });
        };

        // ============================================================
        //  POOL-PLANER (canWrite) — DROPPABLECELL + DRAGGABLE CHIPS
        //  Exakt wie normale Rotationszellen: gleiche Hoehe (60px),
        //  gleiches Styling, gleiches Drag-Verhalten.
        //  Zusaetzlich: Bedarfs-Anzeige aus Stations-Mandanten.
        // ============================================================
        if (canWrite) {
            const isOccupied = assignments.length > 0;

            // Sammle offene Bedarfsanforderungen fuer diese Zelle
            const openDemands = cellDemands.filter((d: any) => d.status === 'open');

            return (
                <DroppableCell
                    id={`rotationCell__${workplace.id}__${dateStr}`}
                    isToday={isToday}
                    isWeekend={isWeekend}
                    isDisabled={false}
                    isReadOnly={false}
                    isAlternate={isAlternate}
                    isOccupied={isOccupied}
                    baseClassName={baseClassName}
                    baseStyle={baseStyle}
                    isTrainingHighlight={false}
                    isBlocked={false}
                >
                    {() => {
                        const isSingleAssignment = assignments.length === 1 && openDemands.length === 0;

                        // Return-request demands are keyed to the WARD workplace,
                        // not this pool workplace. Scan the global lookup for any
                        // that reference assignments in this cell.
                        const globalReturnBadges = [];
                        const seenReturnDemandIds = new Set();
                        for (const a of assignments) {
                            const rd = openReturnRequestByAssignmentId.get(String(a.id));
                            if (rd && !seenReturnDemandIds.has(rd.id)) {
                                seenReturnDemandIds.add(rd.id);
                                const rTsLabel = rd.timeslot_label || (rd.timeslot_id
                                    ? workplace.timeslots?.find((t: any) => String(t.id) === String(rd.timeslot_id))?.label
                                    : null);
                                globalReturnBadges.push(
                                    <div key={`global-return-${rd.id}`}
                                         className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-300 font-medium"
                                         title={`Rückgabe angefordert: ${rd.note || ''}`.trim()}>
                                        <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                        {rTsLabel ? `Rückgabe ${rTsLabel}` : 'Rückgabe'}
                                    </div>
                                );
                            }
                        }

                        return assignments.map((assignment: any, idx: any) => {
                            const empName = getEmpName(assignment);
                            const ts = hasTimeslots && assignment.timeslot_id
                                ? workplace.timeslots.find((t: any) => String(t.id) === String(assignment.timeslot_id))
                                : null;
                            // A stored window deviating from the slot is flagged so the
                            // pool planner spots a late/early start at a glance.
                            const timeDisplay = getRotationTimeDisplay(assignment, ts);
                            const doctor = doctorById.get(assignment.employee_id)
                                || jokerDoctorById.get(String(assignment.employee_id))
                                || doctorByCentralEmployeeId.get(String(assignment.employee_id));
                            const doctorLike = doctor || { id: assignment.employee_id, name: empName };
                            const chipLabel = getDoctorChipLabel(doctorLike);
                            const roleColor = doctor
                                ? getRoleColor(doctor.role)
                                : { backgroundColor: '#f3f4f6', color: '#1f2937' };
                            // If the ward has already requested this Springer back,
                            // override the chip colour to red so the pool planner
                            // can spot the return-request at a glance.
                            const returnRequest = openReturnRequestByAssignmentId.get(String(assignment.id));
                            const isReleased = Boolean(assignment.released);
                            // Accepted/planned by a ward: the chip stays in the pool
                            // row, only the colour changes so the pool planner sees
                            // that the employee is taken care of.
                            const effectiveColor = isReleased
                                ? { backgroundColor: '#ecfdf5', color: '#047857' }
                                : returnRequest
                                    ? { backgroundColor: '#fef2f2', color: '#991b1b' }
                                    : roleColor;
                            const releasedPart = releasedChipTitlePart(assignment);
                            const deviationTitle = timeDisplay.isDeviation && timeDisplay.label
                                ? `Gewünschtes Zeitfenster: ${timeDisplay.label}`
                                : null;
                            const chipTitle = isReleased
                                ? [
                                    empName,
                                    deviationTitle ?? timeDisplay.label,
                                    releasedPart,
                                ].filter(Boolean).join(' · ')
                                : deviationTitle
                                    ? `${empName} · ${deviationTitle}`
                                    : empName;
                            const displayFontSize = effectiveGridFontSize;
                            const boxSize = shiftBoxSize;

                            return (
                                <Draggable
                                    key={assignment.id}
                                    draggableId={`rotation-assignment-${assignment.id}`}
                                    index={idx}
                                    isDragDisabled={isReleased}
                                >
                                    {(provided, snapshot) => {
                                        const isDragging = snapshot.isDragging;
                                        // Beim Drag: transparenter Container, der die dnd-transform uebernimmt.
                                        // Der sichtbare Chip wird als Kind gerendert (wie DraggableShift).
                                        const containerStyle = isDragging ? {
                                            ...provided.draggableProps.style,
                                            backgroundColor: 'transparent',
                                            border: 'none',
                                            boxShadow: 'none',
                                            zIndex: 9999,
                                            width: `${boxSize}px`,
                                            height: `${boxSize}px`,
                                        } : isSingleAssignment ? {
                                            ...provided.draggableProps.style,
                                            backgroundColor: effectiveColor.backgroundColor,
                                            color: effectiveColor.color,
                                            width: '100%',
                                            height: '100%',
                                            minHeight: `${boxSize * 0.8}px`,
                                            fontSize: `${displayFontSize}px`,
                                        } : {
                                            ...provided.draggableProps.style,
                                            backgroundColor: effectiveColor.backgroundColor,
                                            color: effectiveColor.color,
                                            width: `${boxSize}px`,
                                            height: `${boxSize}px`,
                                            fontSize: `${displayFontSize}px`,
                                        };
                                        const containerClass = isDragging
                                            ? 'flex items-center justify-center'
                                            : isSingleAssignment
                                                ? `relative flex items-center justify-start overflow-hidden rounded-md font-bold border shadow-sm transition-colors select-none${isReleased ? ' cursor-default border-emerald-300' : ''}`
                                                : `relative flex items-center justify-center rounded-md font-bold border shadow-sm transition-colors select-none${isReleased ? ' cursor-default border-emerald-300' : ' cursor-grab active:cursor-grabbing'}`;
                                        return (
                                            <div
                                                ref={provided.innerRef}
                                                {...provided.draggableProps}
                                                {...(isReleased || (isSingleAssignment && !isDragging) ? {} : provided.dragHandleProps)}
                                                onDoubleClick={isReleased ? undefined : (e) => {
                                                    e.stopPropagation();
                                                    (setRotationAssignmentDialog as any)({
                                                        open: true, workplace, date: dateStr,
                                                        assignment, timeslotId: assignment.timeslot_id || null,
                                                    });
                                                }}
                                                className={containerClass}
                                                style={containerStyle}
                                                title={chipTitle}
                                                data-released={isReleased ? 'true' : undefined}
                                            >
                                                {isDragging ? (
                                                    <div
                                                        className="relative flex items-center justify-center rounded-md font-bold border shadow-2xl ring-4 ring-indigo-400"
                                                        style={{
                                                            backgroundColor: effectiveColor.backgroundColor,
                                                            color: effectiveColor.color,
                                                            width: `${boxSize}px`,
                                                            height: `${boxSize}px`,
                                                            fontSize: `${displayFontSize}px`,
                                                        }}
                                                    >
                                                        <span className="whitespace-nowrap leading-none">{chipLabel}</span>
                                                    </div>
                                                ) : isSingleAssignment ? (
                                                    <>
                                                        <div
                                                            {...(isReleased ? {} : provided.dragHandleProps)}
                                                            className={`flex-shrink-0 font-bold flex items-center justify-center rounded-l-md h-full transition-colors ${isReleased ? 'cursor-default bg-surface/50' : 'cursor-grab active:cursor-grabbing bg-surface/50 hover:bg-black/10'}`}
                                                            style={{ width: `${boxSize}px`, fontSize: `${displayFontSize}px` }}
                                                            title={isReleased ? undefined : 'Ziehen zum Verschieben'}
                                                        >
                                                            {chipLabel}
                                                        </div>
                                                        <div className="relative flex flex-col items-center min-w-0 basis-0 flex-1 h-full leading-tight py-0.5">
                                                            <span
                                                                className="absolute inset-x-0 top-1/2 -translate-y-1/2 block min-w-0 px-1 text-center truncate"
                                                                style={{ fontSize: `${displayFontSize}px` }}
                                                            >
                                                                {empName}
                                                            </span>
                                                        </div>
                                                        {timeDisplay.label && (
                                                            <div
                                                                className={cn(
                                                                    'flex-shrink-0 flex items-center justify-end pr-1.5',
                                                                    timeDisplay.isDeviation ? 'font-bold text-red-600' : 'opacity-70',
                                                                )}
                                                                style={{ fontSize: `${Math.max(displayFontSize * 0.65, 8)}px` }}
                                                                title={timeDisplay.isDeviation ? `Gewünschtes Zeitfenster: ${timeDisplay.label}` : undefined}
                                                            >
                                                                {timeDisplay.label}
                                                            </div>
                                                        )}
                                                    </>
                                                ) : (
                                                    <>
                                                        <div className="absolute inset-0 rounded-md bg-surface/50 hover:bg-black/10 transition-colors z-0" />
                                                        <div className="flex flex-col items-center justify-center w-full relative z-10">
                                                            <span className="px-0.5 leading-none text-center whitespace-nowrap" style={{ fontSize: `${displayFontSize}px` }}>
                                                                {chipLabel}
                                                            </span>
                                                            {timeDisplay.label && (
                                                                <span
                                                                    className={cn(
                                                                        'leading-none text-center whitespace-nowrap',
                                                                        timeDisplay.isDeviation ? 'font-bold text-red-600' : 'opacity-60',
                                                                    )}
                                                                    style={{ fontSize: `${Math.max(displayFontSize * 0.55, 7)}px`, marginTop: '1px' }}
                                                                    title={timeDisplay.isDeviation ? `Gewünschtes Zeitfenster: ${timeDisplay.label}` : undefined}
                                                                >
                                                                    {timeDisplay.label}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        );
                                    }}
                                </Draggable>
                            );
                        }).concat(openDemands.filter((d: any) => !d.return_requested_assignment_id && !d.offered_employee_id).map((demand: any) => {
                            const tsLabel = demand.timeslot_label || (demand.timeslot_id
                                ? workplace.timeslots?.find((t: any) => String(t.id) === String(demand.timeslot_id))?.label
                                : null);
                            return (
                                <div key={`demand-${demand.id}`}
                                     className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700 border border-orange-200 font-medium"
                                     title={`Bedarf von Station: ${demand.note || ''}`.trim()}>
                                    <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                                    {tsLabel ? `Bedarf ${tsLabel}` : 'Bedarf'}
                                </div>
                            );
                        })).concat(openDemands.filter((d: any) => d.offered_employee_id).map((demand: any) => {
                            const tsLabel = demand.timeslot_label || (demand.timeslot_id
                                ? workplace.timeslots?.find((t: any) => String(t.id) === String(demand.timeslot_id))?.label
                                : null);
                            const centralEmp = demand.offered_employee_id
                                ? centralEmployeesById.get(String(demand.offered_employee_id))
                                : null;
                            const jokerName = (centralEmp
                                ? `${centralEmp.first_name || ''} ${centralEmp.last_name || ''}`.trim()
                                : '')
                                || (demand.note || '').replace(/^Übergabe von /, '').replace(/ an den Pool gewünscht$/, '')
                                || 'Mitarbeiter';
                            const jokerLabel = tsLabel ? `Übergabe ${tsLabel}` : `Übergabe ${jokerName}`;
                            const handleAcceptJoker = () => {
                                const confirmed = window.confirm(
                                    `Möchten Sie ${jokerName} an diesem Tag in den Springerpool übernehmen?`
                                );
                                if (!confirmed) return;
                                api.updateRotationDemand(demand.id, { status: 'fulfilled' }).then(() => {
                                    queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                                    queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                                    toast.success(`${jokerName} wurde in den Pool übernommen und steht in Anwesenheiten bereit.`);
                                }).catch((err) => {
                                    toast.error('Fehler beim Übernehmen: ' + (err?.message || ''));
                                });
                            };
                            return (
                                <div key={`joker-${demand.id}`}
                                     onClick={handleAcceptJoker}
                                     className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 border border-blue-300 font-medium cursor-pointer hover:bg-blue-200"
                                     title={`Klicken um ${jokerName} zu übernehmen`}> 
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                    {jokerLabel}
                                </div>
                            );
                        })).concat(openDemands.filter((d: any) => d.return_requested_assignment_id).map((demand: any) => {
                            const tsLabel = demand.timeslot_label || (demand.timeslot_id
                                ? workplace.timeslots?.find((t: any) => String(t.id) === String(demand.timeslot_id))?.label
                                : null);
                            return (
                                <div key={`return-${demand.id}`}
                                     className="inline-flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-300 font-medium"
                                     title={`Rückgabe angefordert: ${demand.note || ''}`.trim()}>
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                                    {tsLabel ? `Rückgabe ${tsLabel}` : 'Rückgabe'}
                                </div>
                            );
                        })).concat(globalReturnBadges);
                    }}
                </DroppableCell>
            );
        }

        // ── Ward chip (drag source) ────────────────────────────────────
        // Pulling a Springer out of the pool row into one of the ward's own
        // Dienst rows takes him out of the shared pool (see useDragHandlers).
        // Chips with an open return request must not be dragged again.
        const renderWardSpringerChip = (assignment: any, timeslot: any, index: number, isOpenReturn: boolean) => {
            const empName = getEmpName(assignment);
            const chipLabel = getEmpChipLabel(assignment);
            const timeDisplay = getRotationTimeDisplay(assignment, timeslot);
            const isReleased = Boolean(assignment.released);
            const chipTitle = [
                empName,
                timeDisplay.isDeviation && timeDisplay.label
                    ? `Gewünschtes Zeitfenster: ${timeDisplay.label}`
                    : timeDisplay.label,
                isOpenReturn ? 'Rückgabe angefordert' : null,
                releasedChipTitlePart(assignment),
            ].filter(Boolean).join(' · ');
            const chipClass = isReleased
                ? 'border-dashed bg-emerald-50 border-emerald-300 text-emerald-800'
                : isOpenReturn
                    ? 'bg-purple-100 border-purple-300 text-purple-800'
                    : 'bg-teal-100 border-teal-200 text-teal-800';

            const content = (
                <>
                    <span className="truncate">{chipLabel}</span>
                    {timeDisplay.isDeviation && timeDisplay.label && (
                        <span className="shrink-0 font-bold tabular-nums text-red-600">{timeDisplay.label}</span>
                    )}
                </>
            );

            // Already being returned → static, no second request from a drag.
            // Taken over by a ward → static personal marker, never draggable.
            if (isOpenReturn || isReleased) {
                return (
                    <span key={assignment.id} className={`inline-flex items-center gap-1 px-1 py-0.5 rounded border max-w-full font-medium ${chipClass}`} title={chipTitle} data-released={isReleased ? 'true' : undefined}>
                        {content}
                    </span>
                );
            }

            return (
                <Draggable key={assignment.id} draggableId={`pool-springer-${assignment.id}`} index={index}>
                    {(chipProvided: DraggableProvided, chipSnapshot: DraggableStateSnapshot) => (
                        <span
                            ref={chipProvided.innerRef}
                            {...chipProvided.draggableProps}
                            {...chipProvided.dragHandleProps}
                            className={cn(
                                'inline-flex items-center gap-1 px-1 py-0.5 rounded border max-w-full font-medium cursor-grab active:cursor-grabbing',
                                chipClass,
                                chipSnapshot.isDragging && 'shadow-lg ring-2 ring-indigo-400',
                            )}
                            style={chipProvided.draggableProps.style}
                            title={chipTitle}
                        >
                            {content}
                        </span>
                    )}
                </Draggable>
            );
        };

        // ============================================================
        //  STATIONS-ANSICHT (!canWrite) — Timeslot-Sub-Zeilen
        //  Jedes Timeslot-Sub-Feld ist einzeln droppable, damit ein
        //  Springer-Chip auf ein konkretes Timeslot gezogen werden kann,
        //  um die Rückgabe an den Pool anzufordern.
        // ============================================================
        if (hasTimeslots) {
            // Assignments without a timeslot_id can still exist (created while
            // the rotation had no timeslots, or by the retired "Individuell"
            // option). They belong to no sub-row, so surface them separately —
            // otherwise the ward would not see the Springer at all.
            const customWindowAssignments = assignments.filter((a: any) => !a.timeslot_id);
            return (
                <div className={`flex flex-col ${isMonthView ? 'min-h-[32px] gap-0 overflow-hidden p-0.5' : 'min-h-[40px] gap-0.5 p-0.5'}`}>
                    {workplace.timeslots.map((ts: any) => {
                        const tsAssignments = assignments.filter((a: any) =>
                            String(a.timeslot_id || '') === String(ts.id)
                        );
                        const tsDemand = cellDemands.find((d: any) =>
                            String(d.timeslot_id || '') === String(ts.id)
                        );
                        const isCovered = tsAssignments.length > 0;
                        const demandStatus = tsDemand?.status;
                        const hasReturnRequest = tsDemand?.status === 'open'
                            && tsDemand?.return_requested_assignment_id;
                        // The slot's own window is shown once in the row label, so
                        // chips only print a time when they deviate from it.
                        const standardRange = getRotationTimeDisplay(null, ts).standardLabel;
                        const cellTitle = `${ts.label}${standardRange ? ` (${standardRange})` : ''}${tsDemand ? ` · ${hasReturnRequest ? 'Rückgabe angefordert' : tsDemand.status === 'open' ? 'Bedarf offen' : 'Bedarf erfüllt'}` : ''}`;
                        const chips = tsAssignments.map((assignment: any, chipIndex: number) => {
                            const isOpenReturn = Boolean(
                                tsDemand?.status === 'open'
                                && tsDemand?.return_requested_assignment_id
                                && String(tsDemand.return_requested_assignment_id) === String(assignment.id)
                            );
                            return renderWardSpringerChip(assignment, ts, chipIndex, isOpenReturn);
                        });
                        const statusDots = (
                            <>
                                {demandStatus === 'open' && !hasReturnRequest && (
                                    <span className="shrink-0 w-2 h-2 rounded-full bg-orange-400 inline-block" title="Bedarf offen" />
                                )}
                                {demandStatus === 'fulfilled' && (
                                    <span className="shrink-0 w-2 h-2 rounded-full bg-green-500 inline-block" title="Bedarf erfüllt" />
                                )}
                            </>
                        );
                        return (
                            <DroppableCell
                                key={ts.id}
                                id={`rotationCellTslot__${workplace.id}__${dateStr}__${ts.id}`}
                                isToday={isToday}
                                isWeekend={isWeekend}
                                isDisabled={false}
                                isReadOnly={false}
                                isAlternate={isAlternate}
                                baseClassName={baseClassName}
                                baseStyle={baseStyle}
                                isTrainingHighlight={false}
                                isBlocked={false}
                                isCompact
                            >
                                {() => isMonthView ? (
                                    // Monat: 38–44 px pro Tag. Die Zeile trägt nur
                                    // das gekürzte Zeitfenster-Kürzel und Punkt-
                                    // Marker; alles Weitere steht im Hover.
                                    <div
                                        className={`flex min-w-0 flex-col gap-0.5 rounded px-0.5 py-0.5 text-[9px] transition-colors ${canDemand ? 'cursor-pointer hover:bg-amber-50/40' : ''} ${isCovered ? 'bg-teal-50/30' : ''}`}
                                        onClick={() => { openDemandFor(ts); }}
                                        title={cellTitle}
                                    >
                                        <div className="flex min-w-0 items-center gap-0.5">
                                            <span className="min-w-0 flex-1 truncate text-[8px] font-medium leading-tight text-slate-500">{ts.label}</span>
                                            {statusDots}
                                            {hasReturnRequest && (
                                                <span className="shrink-0 w-2 h-2 rounded-full bg-purple-500 inline-block" title="Rückgabe angefordert" />
                                            )}
                                            {!isCovered && !tsDemand && canDemand && (
                                                <span className="shrink-0 text-[9px] leading-none text-amber-500" title="Bedarf anmelden">+</span>
                                            )}
                                        </div>
                                        {chips.length > 0 && (
                                            <div className="flex min-w-0 flex-wrap gap-0.5">{chips}</div>
                                        )}
                                    </div>
                                ) : (
                                    <div
                                        className={`flex items-center gap-1 text-[10px] rounded px-1 py-0.5 transition-colors w-full ${canDemand ? 'cursor-pointer hover:bg-amber-50/40' : ''} ${isCovered ? 'bg-teal-50/30' : ''}`}
                                        onClick={() => { openDemandFor(ts); }}
                                        title={cellTitle}
                                    >
                                        <span className="flex w-12 shrink-0 flex-col leading-tight">
                                            <span className="truncate font-medium text-[9px] text-slate-500">{ts.label}</span>
                                            {standardRange && (
                                                <span className="text-[8px] tabular-nums text-slate-400">({standardRange})</span>
                                            )}
                                        </span>
                                        <div className="flex flex-1 flex-wrap gap-0.5">
                                            {chips}
                                        </div>
                                        {statusDots}
                                        {hasReturnRequest && (
                                            <span className="shrink-0 text-[8px] px-1 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200 font-medium" title="Rückgabe angefordert">
                                                Rückgabe
                                            </span>
                                        )}
                                        {!isCovered && !tsDemand && canDemand && (
                                            <span className="text-[9px] text-amber-500 shrink-0">+Bedarf</span>
                                        )}
                                    </div>
                                )}
                            </DroppableCell>
                        );
                    })}
                    {customWindowAssignments.length > 0 && (
                        // Eigene Zeiten ohne Zeitfenster sind trotzdem eine
                        // DnD-Zelle: die Chips sind Drag-Quellen für die
                        // Dienste des eigenen Hauses. Ohne Droppable fehlt dem
                        // Draggable der Context und der Wochenplan stürzt ab.
                        <DroppableCell
                            id={`rotationCell__${workplace.id}__${dateStr}`}
                            isToday={isToday}
                            isWeekend={isWeekend}
                            isDisabled={false}
                            isReadOnly={false}
                            isAlternate={isAlternate}
                            baseClassName={baseClassName}
                            baseStyle={baseStyle}
                            isTrainingHighlight={false}
                            isBlocked={false}
                            isCompact
                        >
                            {() => (
                                <div className={`flex gap-1 rounded bg-slate-50/60 w-full ${isMonthView ? 'min-w-0 flex-col items-start px-0.5 py-0.5 text-[9px]' : 'items-center px-1 py-0.5 text-[10px]'}`}>
                                    <span className={`font-medium text-slate-500 ${isMonthView ? 'truncate text-[8px]' : 'w-12 shrink-0 text-[9px]'}`}>Ohne Zeitfenster</span>
                                    <div className={`flex flex-wrap gap-0.5 ${isMonthView ? 'min-w-0' : 'flex-1'}`}>
                                        {customWindowAssignments.map((assignment: any, chipIndex: number) =>
                                            renderWardSpringerChip(assignment, null, chipIndex, false)
                                        )}
                                    </div>
                                </div>
                            )}
                        </DroppableCell>
                    )}
                </div>
            );
        }

        // Einfache Zelle (ohne Timeslots) — Station
        // Droppable, damit ein Springer-Chip aus der Verfügbar-Reihe hier
        // abgelegt werden kann, um die Rückgabe an den Pool anzufordern.
        const demand = cellDemands[0];
        return (
            <DroppableCell
                id={`rotationCell__${workplace.id}__${dateStr}`}
                isToday={isToday}
                isWeekend={isWeekend}
                isDisabled={false}
                isReadOnly={false}
                isAlternate={isAlternate}
                baseClassName={baseClassName}
                baseStyle={baseStyle}
                isTrainingHighlight={false}
                isBlocked={false}
                onContextMenu={canDemand && demand?.status !== 'fulfilled' ? (e: any) => {
                    e.preventDefault();
                    openDemandFor(null);
                } : undefined}
            >
                {() => (
                    <div
                        className={`w-full ${isMonthView ? 'min-h-[32px] p-0.5 overflow-hidden' : 'min-h-[40px] p-1'} ${canDemand && demand?.status !== 'fulfilled' ? 'cursor-pointer hover:bg-amber-50/40' : ''}`}
                        onClick={() => { openDemandFor(null); }}
                    >
                        <div className={`flex flex-wrap ${isMonthView ? 'gap-0.5' : 'gap-1'}`}>
                            {assignments.map((assignment: any) => {
                                const empName = getEmpName(assignment);
                                const isOpenReturn = cellDemands.some(
                                    (d) => d.status === 'open'
                                        && d.return_requested_assignment_id
                                        && String(d.return_requested_assignment_id) === String(assignment.id)
                                );
                                return (
                                    <span
                                        key={assignment.id}
                                        className={`inline-block text-[10px] px-1.5 py-0.5 rounded border shadow-sm truncate ${
                                            isMonthView ? 'max-w-full text-[9px] px-1' : 'max-w-[140px]'
                                        } ${
                                            assignment.released
                                                ? 'border-dashed bg-emerald-50 border-emerald-300 text-emerald-800'
                                                : isOpenReturn
                                                    ? 'bg-purple-100 border-purple-300 text-purple-800'
                                                    : 'bg-teal-100 border-teal-200 text-teal-800'
                                        }`}
                                        data-released={assignment.released ? 'true' : undefined}
                                        title={assignment.released
                                            ? [empName, releasedChipTitlePart(assignment)].filter(Boolean).join(' · ')
                                            : isOpenReturn ? `${empName} · Rückgabe angefordert` : empName}
                                    >
                                        {empName}
                                    </span>
                                );
                            })}
                            {/* Monat: 38–44 px pro Tag — Status nur als Punkt mit Tooltip. */}
                            {isMonthView ? (
                                <>
                                    {demand?.status === 'open' && !demand.return_requested_assignment_id && (
                                        <span className="shrink-0 w-2 h-2 rounded-full bg-orange-400 inline-block" title="Bedarf offen" />
                                    )}
                                    {demand?.status === 'open' && demand.return_requested_assignment_id && (
                                        <span className="shrink-0 w-2 h-2 rounded-full bg-purple-400 inline-block" title="Rückgabe angefordert" />
                                    )}
                                    {demand?.status === 'fulfilled' && (
                                        <span className="shrink-0 w-2 h-2 rounded-full bg-green-500 inline-block" title="Bedarf erfüllt" />
                                    )}
                                    {!demand && canDemand && (
                                        <span className="shrink-0 text-[9px] leading-none text-amber-500" title="Bedarf anmelden">+</span>
                                    )}
                                </>
                            ) : (
                                <>
                                    {demand?.status === 'open' && !demand.return_requested_assignment_id && (
                                        <span className="inline-flex items-center gap-1 text-[9px] px-1 py-0.5 rounded-full bg-orange-100 text-orange-700 border border-orange-200">
                                            <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                                            Bedarf offen
                                        </span>
                                    )}
                                    {demand?.status === 'open' && demand.return_requested_assignment_id && (
                                        <span className="inline-flex items-center gap-1 text-[9px] px-1 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200">
                                            <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
                                            Rückgabe angefordert
                                        </span>
                                    )}
                                    {demand?.status === 'fulfilled' && (
                                        <span className="inline-flex items-center gap-1 text-[9px] px-1 py-0.5 rounded-full bg-green-100 text-green-700 border border-green-200">
                                            <span className="w-1.5 h-1.5 rounded-full bg-green-500" />
                                            Erfüllt
                                        </span>
                                    )}
                                    {!demand && canDemand && (
                                        <span className="text-[10px] text-amber-500 inline-flex items-center gap-0.5">+Bedarf</span>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                )}
            </DroppableCell>
        );
    };

    const renderCellShifts = useMemo(() => (date: Date, rowName: string, isSectionFullWidth: boolean, timeslotId: string | null = null, allTimeslotIds: string[] | null = null, singleTimeslotId: string | null = null, dragIdPrefix: string = '', cellWidth: number | null = null): ReactNode => {
    // Wait for color settings to load
    if (isLoadingColors) return null;
    if (!isValid(date)) return null;
    const dateStr = format(date, 'yyyy-MM-dd');
    
        const workplace = workplaceByName.get(rowName) as any;
        const shifts = getShiftsForScheduleCell({
                shiftLookup: currentWeekShiftLookup,
                dateStr,
                rowName,
                timeslotId,
                allTimeslotIds,
                singleTimeslotId,
                timeslotsEnabled: Boolean(workplace?.timeslots_enabled),
        });

    const isSingleShift = shifts.length === 1;
    const isSplitModeActive = isEmbeddedSchedule || isSplitViewEnabled;
    const boxSize = shiftBoxSize;

    // Offene Dienstwünsche, die in diese Zelle passen: leer oder
    // Mehrfachbesetzung. Sie belegen nichts — der Planer entscheidet.
    // `workplaceAllowsMultiple` statt `allows_multiple`, damit die eigenen
    // Dienst-Kategorien des Mandanten dieselbe Regel bekommen wie jeder Drop.
    const suggestionWishes = showWishSuggestions
        ? suggestionsForServiceCell(wishSuggestionCandidates, {
            date: dateStr,
            position: rowName,
            assignedDoctorIds: new Set(shifts.map((shift: any) => shift.doctor_id)),
            busyDoctorIds: busyDoctorIdsByDate.get(dateStr) ?? EMPTY_DOCTOR_IDS,
            allowsMultiple: workplace
                ? workplaceAllowsMultiple(workplace, getWorkplaceCategoriesFromSettings(systemSettings))
                : false,
            occupancy: shifts.length,
        })
        : [];

    // Offene Abwesenheitswünsche gehören in die Zeile der beantragten
    // Abwesenheit (Urlaub/Frei/Dienstreise). Eine solche Zeile nimmt beliebig
    // viele Personen auf — begrenzt wird nur durch die Person selbst.
    const absenceSuggestions = showWishSuggestions && ABSENCE_ROW_NAMES.has(rowName)
        ? suggestionsForAbsenceCell(absenceSuggestionCandidates, {
            date: dateStr,
            position: rowName,
            assignedDoctorIds: new Set(
                shifts.map((shift: any) => shift.doctor_id).filter(Boolean),
            ),
            busyDoctorIds: busyDoctorIdsByDate.get(dateStr) ?? EMPTY_DOCTOR_IDS,
        })
        : [];

    // Mehrfachbesetzung in breiten Zellen: Wenn genügend horizontaler Platz
    // vorhanden ist, werden die Einträge nebeneinander mit Namen (statt
    // Kürzel-Chips) angezeigt — gemessen an der tatsächlichen Zellbreite
    // (cellWidth).
    // - Wochenübersicht: 'adaptive' behält das Legacy-Verhalten — Mehrfach-
    //   besetzung wird immer als kompakte Kürzel-Chips gerendert, volle Namen
    //   nur bei Einzelbesetzung in breiten Zellen.
    // - Tagesübersicht: 'adaptive' rendert bei genügend Platz auch Mehrfach-
    //   besetzung als große Namensbalken nebeneinander.
    const isSideBySideMultiStaff = (() => {
        if (isMonthView || isEmbeddedSchedule || isSingleShift || nameMode === 'initials') return false;
        if (nameMode === 'adaptive' && !isDayView) return false;
        const labels = shifts.map((s: any) => {
            const doc = doctorById.get(s.doctor_id) || springerDoctorById.get(s.doctor_id);
            if (!doc) return '';
            return getDoctorNameLabel(doc, nameMode);
        });
        return getMultiStaffLayout({
            labels,
            cellWidth,
            gridFontSize: effectiveGridFontSize,
            boxSize,
        }) === 'side-by-side';
    })();

    // Qualifikations-Status für diese Position ermitteln
    const wpRequiredQuals = workplace ? getWpRequiredQualIds((workplace).id) : [];
    const wpExcludedQuals = workplace ? getWpExcludedQualIds((workplace).id) : [];
    const hasQualRequirements = wpRequiredQuals.length > 0;

    // Ausbildungsmodus (Tenant-Einstellung `qualification_training_mode`, Default: aktiv):
    // Bei Mehrfachbesetzung werden die Qualifikations-Warnungen für unqualifizierte
    // Zusatz-Mitarbeiter ausgeblendet, sobald bereits mindestens ein qualifizierter
    // Kollege eingeteilt ist. Warnungen erscheinen nur, wenn kein qualifizierter
    // Mitarbeiter eingeteilt ist oder der Ausbildungsmodus deaktiviert wurde.
    const trainingModeActive = parseTrainingMode(systemSettings);
    const qualifiedColleaguePresent = hasQualRequirements && hasQualifiedColleague(
        shifts.map((s: any) => getDoctorQualIds(s.doctor_id)),
        wpRequiredQuals,
    );
    const warnForUnqualifiedOccupancy = !trainingModeActive || !qualifiedColleaguePresent;

    // Multiple occupancy: warn as soon as ANY assigned doctor is unqualified,
    // not only when no assigned doctor is qualified.
    let anyoneUnqualified = false;
    if (hasQualRequirements && shifts.length > 1 && warnForUnqualifiedOccupancy) {
        anyoneUnqualified = shifts.some((s: any) => {
            const docQuals = getDoctorQualIds(s.doctor_id);
            return !isFullyQualified(docQuals, wpRequiredQuals);
        });
    }

    const items = shifts.map((shift: any, index: any) => {
        const baseDoctor = doctorById.get(shift.doctor_id)
            || springerDoctorById.get(shift.doctor_id);
        const doctor = baseDoctor && !baseDoctor._isSpringer
            ? getDoctorWithEffectiveFte(baseDoctor, shift.date)
            : baseDoctor; // springer synthetic doc — no FTE calc needed
        if (!doctor) return null;
        const compactLabel = getDoctorChipLabel(doctor);
        
        const shiftTimeLabel = getShiftTimeRangeLabel(shift, doctor, workplace, workplaceTimeslots, workTimeModelMap, centralEmployeesById, isPublicHoliday as any);
        const shiftTimeslot = shift.timeslot_id
            ? workplaceTimeslots.find((entry: any) => entry.id === shift.timeslot_id) ?? null
            : null;
        const shiftTimeslotLabel = shiftTimeslot
            ? shiftTimeslot.label || formatTimeslotTimeRange(shiftTimeslot.start_time, shiftTimeslot.end_time)
            : null;
        // Eigene Zeiten am Eintrag (7-14 → 8-15) müssen ins Auge fallen. Als
        // Standard gilt das Fenster, das der Chip ohne eigene Zeiten zeigen
        // würde — inklusive FTE-Skalierung.
        const shiftTimeDeviation = getShiftTimeDeviation(
            shift, doctor, workplace, workplaceTimeslots, workTimeModelMap, centralEmployeesById, isPublicHoliday as any,
        );
        // "Zeitkonten-Information": keine Zeit, genaue Zeit oder Zeitfenster.
        // Die Einstellung ist eine Ansichtswahl des Betrachters, keine
        // Planungsberechtigung: sie gilt deshalb für alle Rollen und für alle
        // Zeilen — auch im schreibgeschützten Modus.
        const detailTimeLabel = resolveScheduleTimeLabel(timeDisplayMode, shiftTimeLabel, shiftTimeslotLabel);
        // Der Chip zeigt die Person (und höchstens eine Zeit). Dienst-Kürzel,
        // Zeitfenster und Arbeitszeit stehen deshalb im Hover-Text.
        const shiftHoverTitle = buildShiftHoverTitle({
            position: shift.position ?? rowName,
            abbreviation: resolveShiftAbbreviation(workplace ?? { name: shift.position ?? rowName }),
            timeslotLabel: shiftTimeslot?.label,
            timeRange: shiftTimeLabel,
        });
        const lateRotationTooltip = lateRotationIndicatorByDoctorDay.get(`${doctor.id}__${dateStr}`) || null;
        // Tisoware absence description for the hover tooltip: only relevant on
        // non-working (absence) rows, e.g. "[TISO:530] Krank ohne AU-Bescheinigung".
        const tisowareDescription = isNonWorkingShiftPosition(shift.position)
            ? getTisowareDescription(shift.note)
            : null;
        
        // Qualification indicator
        // 'excluded' when the doctor holds a NOT-qualification (hard error)
        // 'unqualified' when a mandatory qualification is missing (incl. multiple occupancy)
        let qualificationStatus = null;
        const docQuals = getDoctorQualIds(doctor.id);
        if (wpExcludedQuals.length > 0 && holdsAnyQual(docQuals, wpExcludedQuals)) {
            qualificationStatus = 'excluded';
        } else if (hasQualRequirements) {
            const hasAll = holdsAllQual(docQuals, wpRequiredQuals);
            if (!hasAll && (shifts.length === 1 || anyoneUnqualified)) {
                qualificationStatus = 'unqualified';
            }
        }

        const roleColor = getRoleColor(doctor.role);
        const isDraggingThis = draggingShiftId === shift.id;
        const showCopyGhost = isCtrlPressed && isDraggingThis;
        const nameDisplay = isSideBySideMultiStaff
            ? getMultiStaffNameDisplay({
                doctor,
                mode: nameMode,
                cellWidth,
                gridFontSize: effectiveGridFontSize,
                boxSize,
                count: shifts.length,
            })
            : getShiftNameDisplay({
                doctor,
                mode: nameMode,
                compactLabel,
                isSplitModeActive,
                isSingleShift,
                cellWidth,
                gridFontSize: effectiveGridFontSize,
                boxSize
            });
        const isFullWidth = nameDisplay.displayMode === 'full';

        return (
            <div key={shift.id} style={{ display: 'contents' }}>
                {showCopyGhost && (
                    <div 
                        className="flex items-center justify-center rounded-md font-bold border shadow-sm opacity-40 border-dashed border-slate-400 pointer-events-none"
                        style={{
                            fontSize: `${effectiveGridFontSize}px`,
                            backgroundColor: roleColor.backgroundColor,
                            color: roleColor.color,
                            width: isFullWidth ? (isSideBySideMultiStaff ? undefined : '100%') : `${boxSize}px`,
                            height: isFullWidth ? (nameMode === 'adaptive' ? '100%' : 'auto') : `${boxSize}px`,
                            minHeight: isFullWidth ? `${boxSize * 0.8}px` : undefined,
                            marginBottom: '4px',
                            ...(isFullWidth && isSideBySideMultiStaff ? { flex: '1 1 0px', minWidth: 0 } : {}),
                        }}
                    >
                        <span className={`${isMonthView ? 'whitespace-nowrap leading-none' : 'truncate'} px-1`}>
                            {nameDisplay.label}
                        </span>
                    </div>
                )}
                <DraggableShift 
                    shift={shift} 
                    doctor={doctor} 
                    index={index}
                    draggableIdPrefix={dragIdPrefix}
                    style={roleColor}
                    displayMode={nameDisplay.displayMode}
                    compactLabel={compactLabel}
                    nameLabel={nameDisplay.label}
                    nameFontSize={nameDisplay.fontSize}
                    flexibleWidth={isSideBySideMultiStaff}
                    hideHandle={isFullWidth && nameMode !== 'adaptive'}
                    fillHeight={nameMode === 'adaptive'}
                    isDragDisabled={isReadOnly}
                    fontSize={effectiveGridFontSize}
                    boxSize={boxSize}
                    currentUserDoctorId={user?.doctor_id as any}
                    // While a member is selected, the red ring belongs to that
                    // selection alone: two red rings at once made the ring look
                    // stuck to the planner's own name.
                    highlightMyName={highlightMyName && selectedDoctorId == null}
                    selectedDoctorId={selectedDoctorId}
                    isBeingDragged={isDraggingThis}
                    qualificationStatus={qualificationStatus as any}
                    fairnessInfo={shift.isPreview && !isMonthView ? getFairnessInfo(shift) : null}
                    wishMarker={getShiftWishMarker(shift)}
                    timeslotLabel={null}
                    timeLabelOverride={detailTimeLabel}
                    timeLabelDeviation={shiftTimeDeviation.isDeviation}
                    timeLabelStandard={shiftTimeDeviation.standardLabel}
                    onTimeLabelClick={!shift.isPreview && !isReadOnly && (detailTimeLabel || (workplace)?.timeslots_enabled) ? () => { handleShiftTimeslotEdit(shift, doctor, workplace); } : null}
                    onDoubleClick={!shift.isPreview && !isReadOnly && (workplace)?.timeslots_enabled ? () => { handleShiftTimeslotEdit(shift, doctor, workplace); } : null}
                    hideTimeLabel={timeDisplayMode === 'none'}
                    showLateStartIndicator={Boolean(lateRotationTooltip)}
                    lateStartTooltip={lateRotationTooltip}
                    tisowareDescription={tisowareDescription}
                    hoverTitle={shiftHoverTitle}
                    marker={shift.marker ?? null}
                    onMarkerChange={!isReadOnly && !shift.isPreview
                        ? (marker) => { updateShiftMutation.mutate({ id: shift.id, data: { marker } }); }
                        : null}
                    noteText={getCellNote(shift.doctor_id, shift.date)?.content ?? null}
                    onEditNote={!isReadOnly && !shift.isPreview && shift.doctor_id
                        ? () => { openCellNoteEditor(shift.doctor_id as string, doctor.name, shift.date); }
                        : null}
                    noteActionLabel={getCellNote(shift.doctor_id, shift.date)
                        ? 'Vermerk bearbeiten…'
                        : 'Vermerk hinzufügen…'}
                />
            </div>
        );
    });
    const suggestionChips = suggestionWishes.map((suggestion) => {
        const suggestedDoctor = doctorById.get(String(suggestion.doctor_id))
            || springerDoctorById.get(String(suggestion.doctor_id));
        return (
            <WishSuggestionChip
                key={`wish-suggestion-${suggestion.id}`}
                label={suggestedDoctor ? getDoctorNameLabel(suggestedDoctor, nameMode) : String(suggestion.doctor_id ?? '')}
                title={describeSuggestion(suggestion, { interactive: !isReadOnly })}
                onClick={isReadOnly ? undefined : () => {
                    acceptWishSuggestion(suggestion, dateStr, rowName, timeslotId);
                }}
                testId={`schedule-wish-suggestion-${suggestion.id}`}
                compact={isMonthView}
            />
        );
    });

    const absenceSuggestionChips = absenceSuggestions.map((suggestion) => {
        const suggestedDoctor = doctorById.get(suggestion.doctorId)
            || springerDoctorById.get(suggestion.doctorId);
        return (
            <WishSuggestionChip
                key={`absence-suggestion-${suggestion.id}`}
                label={suggestedDoctor ? getDoctorNameLabel(suggestedDoctor, nameMode) : suggestion.doctorId}
                title={describeAbsenceSuggestion(suggestion, { interactive: !isReadOnly })}
                onClick={isReadOnly ? undefined : () => {
                    acceptAbsenceSuggestion(suggestion, dateStr, rowName);
                }}
                testId={`schedule-absence-suggestion-${suggestion.id}`}
                compact={isMonthView}
            />
        );
    });

    if (!isSideBySideMultiStaff) return <>{items}{absenceSuggestionChips}{suggestionChips}</>;
    return (
        <div className="flex w-full flex-row" style={{ gap: MULTI_STAFF_BAR_GAP }}>
            {items}
            {absenceSuggestionChips}
            {suggestionChips}
        </div>
    );
    }, [currentWeekShiftLookup, doctorById, springerDoctorById, draggingShiftId, isCtrlPressed, shiftBoxSize, effectiveGridFontSize, isReadOnly, user, highlightMyName, selectedDoctorId, nameMode, timeDisplayMode, colorSettings, isLoadingColors, getRoleColor, workplaceByName, workplaceTimeslots, getDoctorQualIds, getWpRequiredQualIds, getWpExcludedQualIds, getFairnessInfo, getShiftWishMarker, getCellNote, openCellNoteEditor, isEmbeddedSchedule, isSplitViewEnabled, isMonthView, getDoctorChipLabel, lateRotationIndicatorByDoctorDay, currentWeekShifts, systemSettings, updateShiftMutation, workTimeModelMap, isPublicHoliday, showWishSuggestions, wishSuggestionCandidates, absenceSuggestionCandidates, busyDoctorIdsByDate, acceptWishSuggestion, acceptAbsenceSuggestion]);

  // Render clone for shift drags from cells - matches sidebar behavior
  const renderShiftClone = useMemo(() => (provided: DraggableProvided, snapshot: DraggableStateSnapshot, rubric: DraggableRubric): ReactNode => {
        const draggableId = normalizeDraggableId(rubric.draggableId);
        if (!draggableId.startsWith('shift-')) return null;
    
    const shiftId = draggableId.replace('shift-', '');
    const shift = currentWeekShiftLookup.byId.get(shiftId);
    if (!shift) return null;
    
    const doctor = shift.doctor_id
        ? doctorById.get(shift.doctor_id)
            || springerDoctorById.get(shift.doctor_id)
        : undefined;
    if (!doctor) return null;
    const compactLabel = doctor._isSpringer ? doctor._springerLabel : getDoctorChipLabel(doctor);
    const lateRotationTooltip = lateRotationIndicatorByDoctorDay.get(`${doctor.id}__${shift.date}`) || null;
    
    const roleColor = doctor._isSpringer
        ? chipColorStyle('#fef3c7', '#92400e')
        : getRoleColor(doctor.role);
    const clonePaint = resolveChipPaint(roleColor);
    const cloneColorStyle = isTintedStyle(roleColor)
        ? clonePaint.style
        : { backgroundColor: roleColor?.backgroundColor || '#f1f5f9', color: roleColor?.color || '#0f172a' };
    const cloneSize = shiftBoxSize;
    
    return (
      <div
        ref={provided.innerRef}
        {...provided.draggableProps}
        {...provided.dragHandleProps}
        className="flex items-center justify-center"
        style={{
          ...provided.draggableProps.style,
          backgroundColor: 'transparent',
          border: 'none',
          boxShadow: 'none',
          width: `${cloneSize}px`,
          height: `${cloneSize}px`,
        }}
      >
        <div 
                    className={`relative flex items-center justify-center rounded-md font-bold border shadow-2xl ring-4 ring-indigo-400 ${clonePaint.className}`}
          style={{
            ...cloneColorStyle,
            width: `${cloneSize}px`,
            height: `${cloneSize}px`,
                        fontSize: `${effectiveGridFontSize}px`,
            zIndex: 9999,
          }}
        >
                                                                                <span>{compactLabel}</span>
                    {lateRotationTooltip && <LateAvailabilityBadge tooltip={lateRotationTooltip} compact />}
        </div>
      </div>
    );
                                }, [currentWeekShiftLookup, doctorById, springerDoctorById, getRoleColor, shiftBoxSize, effectiveGridFontSize, getDoctorChipLabel, lateRotationIndicatorByDoctorDay]);

    const renderAvailableDoctorClone = useMemo(() => (provided: DraggableProvided, snapshot: DraggableStateSnapshot, rubric: DraggableRubric): ReactNode => {
        const droppableId = stripPanelPrefix(rubric.source.droppableId || '');
        const dateStr = droppableId.startsWith('available__') ? droppableId.replace('available__', '') : null;
        const doc = dateStr ? allDisplayDocsByDate.get(dateStr)?.[rubric.source.index] : null;
        if (!doc) return null;

        const isSpringer = doc._isSpringer;
        const roleStyle = isSpringer
            ? chipColorStyle('#fef3c7', '#92400e')
            : (getRoleColor(doc.role) || chipColorStyle('#f3f4f6', '#1f2937'));
        const availableClonePaint = resolveChipPaint(roleStyle);
        const availableCloneColorStyle = isTintedStyle(roleStyle)
            ? availableClonePaint.style
            : { backgroundColor: roleStyle.backgroundColor, color: roleStyle.color };
        const cloneSize = shiftBoxSize;
        const label = isSpringer ? doc._springerLabel : getDoctorChipLabel(doc);

        return (
            <div
                ref={provided.innerRef}
                {...provided.draggableProps}
                {...provided.dragHandleProps}
                className="flex items-center justify-center"
                style={{
                    ...provided.draggableProps.style,
                    backgroundColor: 'transparent',
                    border: 'none',
                    boxShadow: 'none',
                    width: `${cloneSize}px`,
                    height: `${cloneSize}px`,
                }}
            >
                <div
                    className={`relative flex items-center justify-center rounded-md font-bold border shadow-2xl ring-4 ring-indigo-400 ${availableClonePaint.className}`}
                    style={{
                        ...availableCloneColorStyle,
                        width: `${cloneSize}px`,
                        height: `${cloneSize}px`,
                        fontSize: `${effectiveGridFontSize}px`,
                        zIndex: 9999,
                    }}
                >
                    <span>{label}</span>
                </div>
            </div>
        );
    }, [allDisplayDocsByDate, effectiveGridFontSize, getDoctorChipLabel, getRoleColor, shiftBoxSize]);

  return {
    renderCrossTenantCell,
    getLinkedWorkplacePartners,
    renderLinkedWorkplacesPanel,
    renderLinkedWorkplaceCellButton,
    renderRotationCell,
    renderCellShifts,
    renderShiftClone,
    renderAvailableDoctorClone,
  };
}
