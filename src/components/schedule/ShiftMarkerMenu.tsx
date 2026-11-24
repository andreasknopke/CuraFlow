import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
 */
export interface ShiftMarkerOption {
  value: string;
  label: string;
}

/** Fixed palette: short, legible on a chip, and unambiguous in a plan. */
export const SHIFT_MARKER_OPTIONS: ShiftMarkerOption[] = [
  { value: '☀️', label: 'Tag' },
  { value: '🌙', label: 'Nacht' },
  { value: '🌴', label: 'Abwesend' },
  { value: '🎓', label: 'Fortbildung' },
  { value: '🏥', label: 'Externer Einsatz' },
  { value: '⚠️', label: 'Achtung' },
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
}

/**
 * Menu anchored at the pointer.
 *
 * Not a Radix `ContextMenu`: in the Wochenplan the chip is a
 * `@hello-pangea/dnd` draggable, and wrapping it in a context-menu trigger
 * breaks the drag measurement. A controlled dropdown on a 1×1 fixed anchor
 * leaves the draggable element untouched.
 */
export function ShiftMarkerMenu({ open, position, marker, onSelect, onClose }: ShiftMarkerMenuProps) {
  if (!open || !position) return null;

  return (
    <DropdownMenu open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DropdownMenuTrigger asChild>
        <span
          aria-hidden="true"
          style={{ position: 'fixed', left: position.x, top: position.y, width: 1, height: 1 }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48" data-testid="shift-marker-menu">
        <DropdownMenuLabel>Marker für diesen Eintrag</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {SHIFT_MARKER_OPTIONS.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onSelect={() => { onSelect(option.value); onClose(); }}
            className={option.value === marker ? 'bg-slate-100 font-semibold' : undefined}
            data-testid={`shift-marker-option-${option.label}`}
          >
            <span className="mr-2" aria-hidden="true">{option.value}</span>
            {option.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={!marker}
          onSelect={() => { onSelect(null); onClose(); }}
          data-testid="shift-marker-option-none"
        >
          Kein Marker
        </DropdownMenuItem>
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
