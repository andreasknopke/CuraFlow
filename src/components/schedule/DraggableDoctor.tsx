import { Draggable } from '@hello-pangea/dnd';
import { User, Clock } from 'lucide-react';
import { resolveChipPaint, isTintedStyle } from '@/utils/colorTint';
import { resolveDoctorTargetWeeklyHours } from '@/components/schedule/doctorWorkTime';
import type { CSSProperties } from 'react';
import type { Doctor, WorkTimeModel, CentralEmployee } from '@/types';

interface DoctorStyle {
  backgroundColor?: string;
  color?: string;
}

interface DraggableDoctorProps {
  doctor: Doctor;
  index: number;
  style?: DoctorStyle | undefined;
  isDragDisabled?: boolean;
  isBeingDragged?: boolean;
  compactLabel?: string | null;
  isCompactMode?: boolean;
  /**
   * Name shown in the card body. The board passes the label that matches the
   * active sort order ("Nachname, Vorname" when sorting by surname); without it
   * the stored name is used. Optional so the component stays usable without
   * that knowledge.
   */
  displayName?: string;
  workTimeModel?: WorkTimeModel | null;
  centralEmployee?: CentralEmployee | null;
  plannedHours?: number | undefined;
  targetHours?: number | undefined;
  showTimeAccount?: boolean;
  hintRingClass?: string | null;
  hintKind?: 'preferred' | 'discouraged' | null;
  /** This doctor is the one whose chips carry the red ring in the plan. */
  isSelected?: boolean;
  onDoubleClick?: (doctorId: string) => void;
}

// ── Component ───────────────────────────────────────────────────────────────

export default function DraggableDoctor({ doctor, index, style, isDragDisabled, isBeingDragged, compactLabel, isCompactMode = false, displayName, workTimeModel, centralEmployee = null, plannedHours, targetHours, showTimeAccount = false, hintRingClass = null, hintKind = null, isSelected = false, onDoubleClick }: DraggableDoctorProps) {
  const chipLabel = compactLabel || doctor.initials || doctor.name.substring(0, 3);
  // Falls back to the stored name; the list label only differs in last-name mode.
  const listName = displayName ?? doctor.name;
  const resolvedTargetHours = targetHours ?? resolveDoctorTargetWeeklyHours(doctor, workTimeModel, centralEmployee);
  const planned = plannedHours || 0;
  const pct = resolvedTargetHours ? (planned / resolvedTargetHours) * 100 : null;

  const hintTitle = hintKind === 'preferred'
    ? 'Sollte (bevorzugt)'
    : hintKind === 'discouraged'
      ? 'Sollte nicht (möglich, aber ungünstig)'
      : null;

  // Without this the planner can see red chips but has no way to find out
  // whose selection caused them — and therefore no way to switch it off.
  const doubleClickHint = onDoubleClick
    ? (isSelected ? 'Doppelklick: Markierung aufheben' : 'Doppelklick: im Plan hervorheben')
    : null;

  // The role colour is a configured pastel pair; painting it through
  // `cf-tint` lets the dark theme keep the hue without the glare.
  const chipPaint = resolveChipPaint(style as CSSProperties | undefined);
  const chipColorStyle: CSSProperties = isTintedStyle(style as CSSProperties | undefined)
    ? chipPaint.style
    : {
        backgroundColor: style?.backgroundColor || '#ffffff',
        color: style?.color || '#000000',
      };

  return (
    <Draggable draggableId={`sidebar-doc-${doctor.id}`} index={index} isDragDisabled={isDragDisabled}>
      {(provided, snapshot) => {
        const isDragging = snapshot.isDragging;
        // Show compact version when being dragged (from central state) or snapshot says dragging
        const isCompact = isBeingDragged || isDragging;

        const containerStyle = {
          ...provided.draggableProps.style,
          ...(isCompact ? { backgroundColor: 'transparent' } : chipColorStyle),
          border: isCompact ? 'none' : undefined,
          boxShadow: isCompact ? 'none' : undefined,
          zIndex: isDragging ? 9999 : 'auto',
          // When compact (dragging), match grid chip size
          width: isCompact ? '49px' : undefined,
          height: isCompact ? '49px' : undefined,
        };

        // The selection ring wins over the qualification hint: two ring
        // utilities on one element give an unpredictable colour.
        const ringClass = isSelected ? 'ring-2 ring-red-500 ring-offset-1' : (hintRingClass || '');

        const containerClass = isCompact
          ? 'flex items-center justify-center mb-2'
          : `flex items-center rounded-md shadow-sm border border-slate-200 hover:opacity-90 transition-colors select-none mb-2 ${chipPaint.className} ${ringClass}`;

        return (
          <div
            ref={provided.innerRef}
            {...provided.draggableProps}
            {...(isCompact ? provided.dragHandleProps : {})}
            data-testid={`schedule-sidebar-doctor-${doctor.id}`}
            className={containerClass}
            style={containerStyle}
            title={isCompact ? undefined : ([hintTitle, doubleClickHint].filter(Boolean).join(' — ') || undefined)}
            onDoubleClick={onDoubleClick ? (e) => { e.stopPropagation(); onDoubleClick(doctor.id); } : undefined}
          >
            {isCompact ? (
              <div
                className={`flex items-center justify-center rounded-md font-bold border shadow-lg ring-2 ring-indigo-400 w-full h-full ${chipPaint.className}`}
                style={{
                  ...chipColorStyle,
                  fontSize: '14px',
                }}
              >
                <span className="whitespace-nowrap leading-none">{chipLabel}</span>
              </div>
            ) : (
              <>
                <div
                  {...provided.dragHandleProps}
                  data-testid={`schedule-sidebar-doctor-handle-${doctor.id}`}
                  className={`flex-shrink-0 font-bold text-xs h-full py-2 bg-surface/50 rounded-l-md flex items-center justify-center cursor-grab active:cursor-grabbing hover:bg-black/10 transition-colors ${isCompactMode ? 'w-11' : 'w-10'}`}
                  title="Ziehen zum Verschieben"
                >
                  {chipLabel || <User size={12} />}
                </div>
                <div className="flex-1 min-w-0 px-2 py-1.5">
                  <span className="text-sm font-medium truncate block">{listName}</span>
                  {showTimeAccount && resolvedTargetHours !== null && (
                    <div className="flex items-center gap-1 text-[10px] leading-tight mt-0.5">
                      <Clock size={9} className="text-slate-400 flex-shrink-0" />
                      <span className={
                        (pct ?? 0) > 100 ? 'text-red-600 font-semibold' :
                        (pct ?? 0) >= 80 ? 'text-emerald-600' :
                        'text-slate-400'
                      }>
                        {planned > 0 ? `${planned.toFixed(1)}` : '0'}
                      </span>
                      <span className="text-slate-400">/ {resolvedTargetHours}h</span>
                      {(pct ?? 0) > 100 && <span className="text-red-500" title="Überplanung!">⚠</span>}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        );
      }}
    </Draggable>
  );
}
