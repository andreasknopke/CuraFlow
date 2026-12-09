import { StickyNote } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/**
 * Plan marker (emoji) for one employee chip in Wochenplan/Dienstbesetzung.
 *
 * A marker belongs to a single `ShiftEntry` — it marks *this person in this
 * cell*. Moving the chip to another day/position clears it (see
 * `decideMoveRequest`), so a marker never travels with the shift.
 *
 * The palette deliberately carries no meaning: a team decides for itself what
 * a sun or a palm tree means in its plan. The labels below exist for screen
 * readers only, never as visible text.
 */
export interface ShiftMarkerOption {
  value: string;
  /** Accessible name only; not rendered. */
  label: string;
}

/** The plan-relevant emoji offered in the picker. */
export const SHIFT_MARKER_OPTIONS: ShiftMarkerOption[] = [
  { value: '☀️', label: 'Sonne' },
  { value: '🌙', label: 'Mond' },
  { value: '🌴', label: 'Palme' },
  { value: '🏖️', label: 'Strand' },
  { value: '🤒', label: 'Krank' },
  { value: '🎓', label: 'Fortbildung' },
  { value: '🏥', label: 'Krankenhaus' },
  { value: '🚑', label: 'Rettung' },
  { value: '✈️', label: 'Flugzeug' },
  { value: '📞', label: 'Telefon' },
  { value: '💻', label: 'Laptop' },
  { value: '📋', label: 'Klemmbrett' },
  { value: '🔧', label: 'Werkzeug' },
  { value: '🕐', label: 'Uhr' },
  { value: '⚠️', label: 'Warnung' },
  { value: '❗', label: 'Ausrufezeichen' },
  { value: '🔒', label: 'Schloss' },
  { value: '⭐', label: 'Stern' },
  { value: '🎯', label: 'Zielscheibe' },
  { value: '🚫', label: 'Verboten' },
];

/** Screen position of the right click that opened the menu. */
export interface ShiftMarkerMenuPosition {
  x: number;
  y: number;
}

interface ShiftMarkerMenuProps {
  open: boolean;
  position: ShiftMarkerMenuPosition | null;
  marker?: string | null;
  onSelect: (marker: string | null) => void;
  onClose: () => void;
  /**
   * Opens the note editor for the cell this chip sits in. Omitted where the
   * view has no planner notes (Wochenplan, Dienstbesetzung).
   */
  onEditNote?: (() => void) | null;
  /** Wording of the note action; differs once a note exists. */
  noteActionLabel?: string;
}

/**
 * Menu anchored at the pointer.
 *
 * Not a Radix `ContextMenu`: in the Wochenplan the chip is a
 * `@hello-pangea/dnd` draggable, and wrapping it in a context-menu trigger
 * breaks the drag measurement. A controlled dropdown on a 1×1 fixed anchor
 * leaves the draggable element untouched.
 */
export function ShiftMarkerMenu({
  open,
  position,
  marker,
  onSelect,
  onClose,
  onEditNote,
  noteActionLabel = 'Vermerk hinzufügen…',
}: ShiftMarkerMenuProps) {
  if (!open || !position) return null;

  return (
    <DropdownMenu open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: position.x, top: position.y, width: 1, height: 1 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto p-1" data-testid="shift-marker-menu">
        <DropdownMenuLabel className="px-1 py-0.5 text-[11px]">Marker</DropdownMenuLabel>
        <div className="grid grid-cols-5 gap-0.5" data-testid="shift-marker-grid">
          {SHIFT_MARKER_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-label={option.label}
              aria-pressed={option.value === marker}
              onClick={() => { onSelect(option.value); onClose(); }}
              className={`flex h-8 w-8 items-center justify-center rounded text-lg leading-none transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${option.value === marker ? 'bg-indigo-100 ring-1 ring-inset ring-indigo-300' : ''}`}
              data-testid={`shift-marker-option-${option.label}`}
            >
              <span aria-hidden="true">{option.value}</span>
            </button>
          ))}
        </div>
        {onEditNote && (
          <>
            <DropdownMenuSeparator />
            <button
              type="button"
              onClick={() => { onClose(); onEditNote(); }}
              className="flex w-full items-center gap-2 rounded px-1 py-1 text-left text-[11px] text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              data-testid="shift-marker-edit-note"
            >
              <StickyNote className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">{noteActionLabel}</span>
            </button>
          </>
        )}
        <DropdownMenuSeparator />
        <button
          type="button"
          disabled={!marker}
          onClick={() => { onSelect(null); onClose(); }}
          className="w-full rounded px-1 py-1 text-left text-[11px] text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          data-testid="shift-marker-option-none"
        >
          Kein Marker
        </button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Small corner badge showing the marker on a chip. */
export function ShiftMarkerBadge({ marker }: { marker?: string | null }) {
  if (!marker) return null;
  return (
    <span
      className="pointer-events-none absolute -bottom-1 -left-1 z-20 rounded-full bg-surface px-0.5 text-[9px] leading-none shadow"
      aria-hidden="true"
      data-testid="shift-marker-badge"
    >
      {marker}
    </span>
  );
}
