import { useMemo, useCallback, useState, useRef } from 'react';
import type { ReactNode, CSSProperties, MouseEvent } from 'react';
import { Draggable } from '@hello-pangea/dnd';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { getShiftTimeDeviationTitle } from '@/utils/shiftTimeDeviation';
import { resolveChipPaint, isTintedStyle } from '@/utils/colorTint';
import { ShiftMarkerBadge, ShiftMarkerMenu, type ShiftMarkerMenuPosition } from './ShiftMarkerMenu';
import type { Doctor, ShiftEntry } from '@/types';

// ── Local types ────────────────────────────────────────────────────────────

interface ShiftWithPreview extends ShiftEntry {
  isPreview?: boolean;
}

interface FairnessInfo {
  fg: number;
  bg: number;
  total: number;
  weekend: number;
  wishText?: string | null;
}

interface WishMarker {
  color: 'green' | 'red';
  title: string;
}

interface DraggableShiftStyleProps {
  style?: CSSProperties;
  [key: string]: unknown;
}

interface DraggableShiftProps extends DraggableShiftStyleProps {
  shift: ShiftWithPreview;
  doctor: Doctor;
  index: number;
  onRemove?: unknown;
  displayMode?: 'compact' | 'full';
  compactLabel?: string | null;
  nameLabel?: string | null;
  nameFontSize?: number;
  /** Share the cell row with other full-width bars (multi-staff side-by-side). */
  flexibleWidth?: boolean;
  hideHandle?: boolean;
  /** Fill the whole cell height (adaptive single-shift bars). Name-mode
   *  stacks are content-sized so the cell can grow with each entry. */
  fillHeight?: boolean;
  isDragDisabled?: boolean;
  fontSize?: number;
  boxSize?: number;
  currentUserDoctorId?: string;
  highlightMyName?: boolean;
  selectedDoctorId?: string | null;
  isBeingDragged?: boolean;
  qualificationStatus?: 'excluded' | 'unqualified' | null;
  fairnessInfo?: FairnessInfo | null;
  wishMarker?: WishMarker | null;
  draggableIdPrefix?: string;
  timeslotLabel?: string | null;
  timeslotLabelTone?: 'default' | 'warning';
  timeLabelOverride?: string | null;
  /** Eigene Zeiten weichen vom Zeitfenster ab — rot darstellen. */
  timeLabelDeviation?: boolean;
  /** Standardfenster für den Hover-Text („Abweichend von 7-14"). */
  timeLabelStandard?: string | null;
  onTimeLabelClick?: ((event: MouseEvent) => void) | null;
  onDoubleClick?: ((event: MouseEvent) => void) | null;
  showLateStartIndicator?: boolean;
  lateStartTooltip?: string;
  hideTimeLabel?: boolean;
  /** Tisoware absence description (after the [TISO:CODE] prefix), or null. */
  tisowareDescription?: string | null;
  /**
   * Dienst, Zeitfenster and working time for the hover text, built by
   * `buildShiftHoverTitle`. The chip itself has no room for all three.
   */
  hoverTitle?: string | null;
  /** Emoji marker stored on this entry, if any. */
  marker?: string | null;
  /**
   * Enables the right-click marker menu. Omitted for read-only chips and for
   * chips outside a plan cell (the sidebar shows the same component shape).
   */
  onMarkerChange?: ((marker: string | null) => void) | null;
  /** Planner note of this employee on this day; hover only, never a chip. */
  noteText?: string | null;
  /** Adds "Vermerk bearbeiten…" under the marker palette. */
  onEditNote?: (() => void) | null;
  /** Wording of that action; differs once a note exists. */
  noteActionLabel?: string;
}

interface LateStartIndicatorProps {
  tooltip: string;
  compact?: boolean;
}

// ── Helpers ────────────────────────────────────────────────────────────────

const getDoctorShortLabel = (doctor: Doctor | undefined | null): string =>
  doctor?.initials || doctor?.name?.substring(0, 3) || '';

// Format TIME value (HH:MM:SS or HH:MM) to compact display (H:MM or HH:MM)
const formatShiftTime = (timeStr: string | undefined | null): string | null => {
  if (!timeStr) return null;
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return null;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  return m === 0 ? `${h}` : `${h}:${String(m).padStart(2, '0')}`;
};

const getTimeLabel = (shift: ShiftWithPreview): string | null => {
  const start = formatShiftTime(shift.start_time);
  const end = formatShiftTime(shift.end_time);
  if (!start || !end) return null;
  return `${start}–${end}`;
};

// ── Sub-component ──────────────────────────────────────────────────────────

function LateStartIndicator({ tooltip, compact = false }: LateStartIndicatorProps): ReactNode {
  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={compact
              ? 'absolute -top-1 -left-1 z-20 flex h-3 w-3 items-center justify-center rounded-full bg-black/50 text-[8px] leading-none text-white cursor-help opacity-70'
              : 'inline-flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-black/50 text-[10px] leading-none text-white cursor-help opacity-70'}
            aria-label={tooltip}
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
}

// ── Main component ─────────────────────────────────────────────────────────

export default function DraggableShift({ shift, doctor, index, onRemove: _onRemove, displayMode = 'compact', compactLabel = null, nameLabel = null, nameFontSize, flexibleWidth = false, hideHandle = false, fillHeight = true, isDragDisabled, fontSize = 14, boxSize = 48, currentUserDoctorId, highlightMyName = true, selectedDoctorId = null, isBeingDragged = false, qualificationStatus = null, fairnessInfo = null, wishMarker = null, draggableIdPrefix = '', timeslotLabel = null, timeslotLabelTone = 'default', timeLabelOverride = null, timeLabelDeviation = false, timeLabelStandard = null, onTimeLabelClick = null, onDoubleClick = null, showLateStartIndicator = false, lateStartTooltip = 'Später Dienst mit Rotationsmöglichkeit', hideTimeLabel = false, tisowareDescription = null, hoverTitle = null, marker = null, onMarkerChange = null, noteText = null, onEditNote = null, noteActionLabel, ...props }: DraggableShiftProps) {
  const isPreview = shift.isPreview;
  const isCurrentUser = currentUserDoctorId != null && doctor.id === currentUserDoctorId;
  const isSelectedDoctor = selectedDoctorId != null && doctor.id === selectedDoctorId;
  const isFullWidth = displayMode === 'full';
  const chipLabel = compactLabel || getDoctorShortLabel(doctor);
  const displayText = isFullWidth ? (nameLabel ?? doctor.name) : chipLabel;
  const displayFontSize = isFullWidth ? (nameFontSize ?? fontSize) : fontSize;
  /** Screen position of the open marker menu; null while closed. */
  const [markerMenuPosition, setMarkerMenuPosition] = useState<ShiftMarkerMenuPosition | null>(null);
  const timeLabel = (timeLabelOverride || getTimeLabel(shift));
  const effectiveTimeLabel = hideTimeLabel ? null : timeLabel;
  // Abweichende Arbeitszeit: rote Schrift plus Hover-Erklärung, damit der
  // Planer beim Prüfen sofort sieht, dass hier jemand anders arbeitet.
  // Die Uhrzeit trägt Information (wann arbeitet die Person?) und muss auf
  // einen Blick lesbar sein. Sie erbt deshalb die Vordergrundfarbe des Chips
  // (statt eines festen Slate-Tons): die ist in beiden Themes passend — hell
  // auf dunklem Chip, dunkel auf einem hellen Wunsch-Chip — und bleibt auch
  // dann lesbar, wenn ein Chip seine Farbe aus einem Wunsch bezieht.
  const timeLabelToneClass = timeLabelDeviation
    ? 'font-semibold text-red-600'
    : 'font-medium opacity-80';

  /** Smallest legible size for the time on a chip, in px. */
  const MIN_TIME_FONT_SIZE = 9;
  const timeLabelTitle = timeLabelDeviation
    ? getShiftTimeDeviationTitle(timeLabelStandard) ?? undefined
    : undefined;
  const timeslotBadgeClasses = timeslotLabelTone === 'warning'
    ? 'bg-amber-300 text-amber-950'
    : 'bg-indigo-600 text-white';

  // A role colour arrives as a configured pastel pair plus the tint variables.
  // Painting it through `cf-tint` keeps the light theme identical while the
  // dark theme keeps the hue and drops the luminance — an inline background
  // would pin the chip to the light theme and leave the time label unreadable
  // on it.
  const chipPaint = resolveChipPaint(props.style as CSSProperties | undefined);
  const chipColorStyle: CSSProperties = isTintedStyle(props.style as CSSProperties | undefined)
    ? chipPaint.style
    : {
        backgroundColor: (props.style as CSSProperties)?.backgroundColor || '#f1f5f9',
        color: (props.style as CSSProperties)?.color || '#0f172a',
      };

  // Build fairness tooltip text for preview service shifts
  const fairnessTooltip = useMemo(() => {
    if (!fairnessInfo) return null;
    const lines = [`Dienste (4 Wo. + Vorschläge): ${fairnessInfo.total}`];
    if (fairnessInfo.fg > 0 || fairnessInfo.bg > 0) {
      lines.push(`  VG: ${fairnessInfo.fg} | HG: ${fairnessInfo.bg}`);
    }
    lines.push(`Wochenende: ${fairnessInfo.weekend}`);
    if (fairnessInfo.wishText) {
      lines.push(fairnessInfo.wishText);
    }
    return lines.join('\n');
  }, [fairnessInfo]);

  const combinedTooltip = [
    hoverTitle,
    tisowareDescription,
    fairnessTooltip,
    wishMarker?.title,
    // Der Vermerk der Zelle ist Planner-Information, kein Chip: er erscheint
    // nur im Hover, damit die Zelle nicht höher wird.
    noteText,
    // Mirror-mode chips are derived from the training rotation planner; surface
    // that on hover so planners understand why the chip follows the rotation.
    shift.rotation_mirror ? 'Aus dem Rotationsplaner übernommen (Spiegelmodus)' : null,
    onMarkerChange && !isPreview ? 'Rechtsklick: Marker setzen' : null,
  ].filter(Boolean).join('\n');
  
  // Qualification warning/error indicator
  const QualWarning = qualificationStatus === 'excluded' ? (
    <div 
      data-testid={`schedule-shift-qualification-warning-${shift.id}`}
      className="absolute -top-0.5 -right-0.5 z-20 text-red-600"
      style={{ fontSize: Math.max(fontSize * 0.7, 8) }}
      title="NOT-Qualifikation: Arzt darf hier nicht eingeteilt werden!"
    >
      ⊘
    </div>
  ) : qualificationStatus === 'unqualified' ? (
    <div 
      data-testid={`schedule-shift-qualification-warning-${shift.id}`}
      className="absolute -top-0.5 -right-0.5 z-20 text-amber-600"
      style={{ fontSize: Math.max(fontSize * 0.7, 8) }}
      title="Fehlende Pflicht-Qualifikation (Override)"
    >
      ⚠
    </div>
  ) : null;

  const wishMarkerColor = wishMarker?.color === 'green' ? '#22c55e' : '#ef4444';

  /**
   * The time on a chip serves two gestures: a click opens the Zeitfenster
   * dialog, a press-and-drag lifts the chip.
   *
   * Both work because the chip's `Draggable` sets
   * `disableInteractiveElementBlocking` — the library otherwise ignores every
   * mousedown that starts on a `<button>` and the time would stay a dead zone
   * for dragging. The mousedown must also reach the sensor, so this handler
   * only records the press point instead of stopping propagation.
   *
   * That recording separates the two gestures: the library blocks the click
   * after a real drop, but a two-pixel nudge that ends back on the label still
   * fires one.
   */
  const timeLabelPress = useRef<{ x: number; y: number } | null>(null);

  const handleTimeLabelMouseDown = useCallback((event: MouseEvent) => {
    timeLabelPress.current = { x: event.clientX, y: event.clientY };
  }, []);

  const handleTimeLabelClick = useCallback((event: MouseEvent) => {
    event.stopPropagation();
    const press = timeLabelPress.current;
    timeLabelPress.current = null;
    // 5 px is the threshold at which the drag sensor lifts the chip; a release
    // beyond it was a drag, not a click on the time.
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 5) return;
    onTimeLabelClick?.(event);
  }, [onTimeLabelClick]);

  const dynamicStyle: CSSProperties = {
      fontSize: `${fontSize}px`,
      ...(isFullWidth 
          ? flexibleWidth
              ? { flex: '1 1 0px', minWidth: 0, minHeight: `${boxSize * 0.8}px`, ...(fillHeight ? { height: '100%' } : {}) }
              : { width: '100%', minHeight: `${boxSize * 0.8}px`, ...(fillHeight ? { height: '100%' } : {}) } 
          : { width: `${boxSize}px`, height: `${boxSize}px` }
      )
  };

  // When isBeingDragged (from central state) - compact dimensions for correct measurement
  // This runs BEFORE react-beautiful-dnd measures the element
  if (isBeingDragged) {
    return (
      <Draggable draggableId={`${draggableIdPrefix}shift-${shift.id}`} index={index} isDragDisabled={isDragDisabled}>
        {(provided) => (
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
              width: `${boxSize}px`,
              height: `${boxSize}px`,
              zIndex: 9999,
            }}
          >
            <div 
              className={`flex items-center justify-center rounded-md font-bold border shadow-2xl ring-4 ring-indigo-400 ${chipPaint.className}`}
              style={{
                ...chipColorStyle,
                width: `${boxSize}px`,
                height: `${boxSize}px`,
                fontSize: `${fontSize}px`,
              }}
            >
              <span className="whitespace-nowrap leading-none">{chipLabel}</span>
            </div>
          </div>
        )}
      </Draggable>
    );
  }

  return (
    <Draggable
      draggableId={`${draggableIdPrefix}shift-${shift.id}`}
      index={index}
      isDragDisabled={isDragDisabled}
      // Die Zeitangabe ist ein <button>; ohne diese Option startet ein
      // Mousedown darauf keinen Drag und die Uhrzeit bliebe eine tote Zone.
      disableInteractiveElementBlocking
    >
      {(provided, snapshot) => {
        // When dragging, use compact dimensions to fix cursor offset issue.
        // The drag clone should be small so its center aligns with cursor.

        const isDragging = snapshot.isDragging;

        // Style for the outer container (the "Ghost")
        // If dragging: compact size for better cursor alignment
        // If not dragging: use dynamicStyle and normal colors
        const containerStyle = isDragging ? {
             ...provided.draggableProps.style,
             backgroundColor: 'transparent',
             border: 'none',
             boxShadow: 'none',
             zIndex: 9999,
             cursor: 'none',
             width: `${boxSize}px`,
             height: `${boxSize}px`,
        } : {
             ...provided.draggableProps.style,
             ...dynamicStyle, // Apply normal layout dimensions
             ...chipColorStyle,
             backgroundImage: wishMarker ? `linear-gradient(135deg, ${wishMarkerColor} 0, ${wishMarkerColor} 50%, transparent 50%, transparent 100%)` : undefined,
             backgroundRepeat: 'no-repeat' as const,
             backgroundSize: wishMarker ? '14px 14px' : undefined,
             backgroundPosition: wishMarker ? 'top left' : undefined,
             zIndex: 'auto'
        };

        const containerClass = isDragging 
            ? `flex items-center justify-center cursor-none` // Center the badge
          : `relative flex items-center ${isFullWidth ? 'justify-start overflow-hidden' : 'justify-center'} rounded-md font-bold border shadow-sm transition-colors ${chipPaint.className} ${isPreview ? 'opacity-50 border-dashed border-indigo-400 cursor-grab hover:opacity-80 hover:border-indigo-600' : ''} ${!isDragging && (isCurrentUser && highlightMyName || isSelectedDoctor) ? 'ring-2 ring-red-500 ring-offset-1 z-10' : ''} ${isFullWidth ? '' : 'cursor-grab active:cursor-grabbing'}`;

        const chip = (
          <div
            ref={provided.innerRef}
            {...provided.draggableProps}
            {...(isFullWidth && !hideHandle ? {} : provided.dragHandleProps)}
            data-testid={`schedule-shift-${shift.id}`}
            className={containerClass}
            style={containerStyle}
            title={combinedTooltip || (isPreview ? 'Vorschlag — per Drag & Drop verschieben' : undefined)}
            onDoubleClick={!isDragging && onDoubleClick ? (e) => { e.stopPropagation(); onDoubleClick(e); } : undefined}
            onContextMenu={onMarkerChange && !isPreview ? (event) => {
              event.preventDefault();
              event.stopPropagation();
              setMarkerMenuPosition({ x: event.clientX, y: event.clientY });
            } : undefined}
          >
            {isDragging ? (
                // The visual badge - square like small chips
                <div className={`
                  relative flex items-center justify-center rounded-md font-bold border shadow-2xl ring-4 ring-indigo-400 z-[9999]
                `}
                style={{
                    backgroundColor: (props.style as CSSProperties)?.backgroundColor || '#f1f5f9',
                    color: (props.style as CSSProperties)?.color || '#0f172a',
                    width: `${boxSize}px`,
                    height: `${boxSize}px`,
                    fontSize: `${fontSize}px`,
                }}
                >
                  <span className="whitespace-nowrap leading-none">
                   {chipLabel}
                    </span>
                    {showLateStartIndicator && <LateStartIndicator tooltip={lateStartTooltip} compact />}
                </div>
            ) : isFullWidth ? (
                <>
                    {QualWarning}
                    {!hideHandle && (
                        <div 
                            {...provided.dragHandleProps}
                            className="flex-shrink-0 self-stretch font-bold flex items-center justify-center cursor-grab active:cursor-grabbing rounded-l-md bg-surface/50 hover:bg-black/10 transition-colors"
                            style={{ width: `${boxSize}px`, fontSize: `${fontSize}px` }}
                            title={combinedTooltip || "Ziehen zum Verschieben"}
                        >
                          {chipLabel}
                        </div>
                    )}
                    <div className="relative flex flex-col items-center justify-center min-w-0 basis-0 flex-1 leading-tight py-0.5">
                      <span 
                        className="block min-w-0 px-1 text-center truncate" 
                          style={{ fontSize: `${displayFontSize}px` }}
                      >
                          {displayText}
                      </span>
                      {effectiveTimeLabel && (
                        onTimeLabelClick ? (
                          <button
                            type="button"
                            data-testid="shift-time-label"
                            className={`block min-w-0 w-full px-1 text-center whitespace-nowrap underline decoration-dotted underline-offset-2 hover:text-indigo-700 ${timeLabelToneClass}`}
                            style={{ fontSize: `${Math.max(fontSize * 0.72, MIN_TIME_FONT_SIZE)}px`, lineHeight: '1.25' }}
                            title={timeLabelTitle}
                            onMouseDown={handleTimeLabelMouseDown}
                            onClick={handleTimeLabelClick}
                          >
                            {effectiveTimeLabel}
                          </button>
                        ) : (
                          <span
                            data-testid="shift-time-label"
                            className={`block min-w-0 w-full px-1 text-center whitespace-nowrap ${timeLabelToneClass}`}
                            style={{ fontSize: `${Math.max(fontSize * 0.72, MIN_TIME_FONT_SIZE)}px`, lineHeight: '1.25' }}
                            title={timeLabelTitle}
                          >
                            {effectiveTimeLabel}
                          </span>
                        )
                      )}
                    </div>
                    {showLateStartIndicator && <LateStartIndicator tooltip={lateStartTooltip} />}
                    {marker && (
                      <span
                        className="flex-shrink-0 px-0.5 text-[10px] leading-none"
                        aria-hidden="true"
                        data-testid="shift-marker-badge"
                      >
                        {marker}
                      </span>
                    )}
                    {timeslotLabel && (
                      <span
                        className={`flex-shrink-0 rounded px-1 font-semibold mr-1 whitespace-nowrap ${timeslotBadgeClasses}`}
                        style={{ fontSize: `${Math.max(fontSize * 0.72, 9)}px`, lineHeight: '1.4', maxWidth: `${boxSize * 1.7}px`, overflow: 'hidden', textOverflow: 'ellipsis' }}
                        title={timeslotLabel}
                      >
                        {timeslotLabel}
                      </span>
                    )}
                    {fairnessInfo && (
                        <span
                            className="flex-shrink-0 rounded px-1 text-white font-semibold mr-1"
                            style={{ fontSize: `${Math.max(fontSize * 0.65, 8)}px`, backgroundColor: fairnessInfo.total >= 4 ? '#ef4444' : fairnessInfo.total >= 2 ? '#f59e0b' : '#22c55e', lineHeight: '1.4' }}
                        title={fairnessTooltip ?? undefined}
                        >
                            {fairnessInfo.total}D{fairnessInfo.weekend > 0 ? ` ${fairnessInfo.weekend}W` : ''}{fairnessInfo.wishText ? ' ★' : ''}
                        </span>
                    )}
                </>
            ) : (
                <div className="absolute inset-0 rounded-md bg-surface/50 hover:bg-black/10 transition-colors z-0" />
            )}
            {!isDragging && !isFullWidth && (
                <>
                {QualWarning}
                <div className="flex flex-col items-center justify-center w-full relative z-10">
                  <span 
                    className="px-0.5 leading-none text-center whitespace-nowrap" 
                      style={{ fontSize: `${displayFontSize}px` }}
                  >
                      {displayText}
                  </span>
                  {effectiveTimeLabel && (
                    onTimeLabelClick ? (
                      <button
                        type="button"
                        data-testid="shift-time-label"
                        className={`leading-none text-center whitespace-nowrap underline decoration-dotted underline-offset-2 hover:text-indigo-700 ${timeLabelToneClass}`}
                        style={{ fontSize: `${Math.max(displayFontSize * 0.62, MIN_TIME_FONT_SIZE)}px`, marginTop: '1px' }}
                        title={timeLabelTitle}
                        onMouseDown={handleTimeLabelMouseDown}
                        onClick={handleTimeLabelClick}
                      >
                        {effectiveTimeLabel}
                      </button>
                    ) : (
                      <span 
                        data-testid="shift-time-label"
                        className={`leading-none text-center whitespace-nowrap ${timeLabelToneClass}`}
                        style={{ fontSize: `${Math.max(displayFontSize * 0.62, MIN_TIME_FONT_SIZE)}px`, marginTop: '1px' }}
                        title={timeLabelTitle}
                      >
                        {effectiveTimeLabel}
                      </span>
                    )
                  )}
                </div>
                {showLateStartIndicator && <LateStartIndicator tooltip={lateStartTooltip} compact />}
                {fairnessInfo && (
                    <div
                        className="absolute -bottom-1 -right-1 z-20 rounded-full px-1 text-white font-bold leading-none"
                        style={{ fontSize: `${Math.max(fontSize * 0.55, 7)}px`, backgroundColor: fairnessInfo.total >= 4 ? '#ef4444' : fairnessInfo.total >= 2 ? '#f59e0b' : '#22c55e', padding: '1px 3px' }}
                        title={fairnessTooltip ?? undefined}
                    >
                        {fairnessInfo.total}
                    </div>
                )}
                {timeslotLabel && (
                    <div
                    className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 z-20 rounded px-1 font-semibold leading-none whitespace-nowrap ${timeslotBadgeClasses}`}
                    style={{ fontSize: `${Math.max(fontSize * 0.62, 8)}px`, padding: '1px 4px', maxWidth: `${boxSize + 12}px`, overflow: 'hidden', textOverflow: 'ellipsis' }}
                        title={timeslotLabel}
                    >
                        {timeslotLabel}
                    </div>
                )}
                </>
            )}
            {!isDragging && !isFullWidth && <ShiftMarkerBadge marker={marker} />}
            {onMarkerChange && (
              <ShiftMarkerMenu
                open={markerMenuPosition !== null}
                position={markerMenuPosition}
                marker={marker}
                onSelect={onMarkerChange}
                onClose={() => { setMarkerMenuPosition(null); }}
                onEditNote={onEditNote
                  ? () => { setMarkerMenuPosition(null); onEditNote(); }
                  : null}
                noteActionLabel={noteActionLabel}
              />
            )}
          </div>
        );

        return chip;
      }}
    </Draggable>
  );
}
