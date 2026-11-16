/**
 * CuraFlow — "Mitarbeiter sortieren" menu, shared by all staff lists.
 *
 * The ordering options were only reachable from the Wochenplan's view menu, and
 * every view kept its own copy of the radio group. This module is the single
 * definition: the items for the view menu plus the drag & drop dialog.
 *
 * Two shapes are offered, because the surrounding menus differ: the Wochenplan
 * groups its options into submenus (`Namensdarstellung`, `Zeitkonten-
 * Information`), so `DoctorSortSubmenu` matches that arrow-out pattern; the
 * other views have a single flat menu where the same items are the content, so
 * `DoctorSortSection` renders inline instead of hiding them one click deeper.
 *
 * The arrangement dialog deliberately lives in `useDoctorOrderDialog`, rendered
 * by the *page*, not inside the menu: Radix unmounts `DropdownMenuContent` when
 * it closes, which would take the dialog with it. The menu therefore only asks
 * the page to open it (`onEditOrder`).
 *
 * The personal order is stored per user (`schedule_custom_doctor_order`) and
 * never touches `Doctor.order`, so one planner arranging their list does not
 * reorder the team's shared order.
 *
 * @module components/schedule/DoctorSortMenu
 */

import { useState, type ReactNode } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import type { DropResult } from '@hello-pangea/dnd';
import { GripVertical, ListOrdered } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import type { Doctor, DoctorSortMode } from '@/types';
import { DOCTOR_SORT_MODE_OPTIONS } from '@/components/schedule/scheduleBoardHelpers';
import { moveItem } from '@/utils/doctorSorting';
import { cn } from '@/lib/utils';

/** The options shown in the menu — the base list plus the personal order. */
export const DOCTOR_SORT_OPTIONS: ReadonlyArray<{ value: DoctorSortMode; label: string }> = [
  ...DOCTOR_SORT_MODE_OPTIONS,
  { value: 'custom', label: 'Individuell (eigene Reihenfolge)' },
];

export interface DoctorSortMenuProps {
  mode: DoctorSortMode;
  onModeChange: (mode: DoctorSortMode) => void;
  /**
   * Whether the planner already arranged an order. Selecting "Individuell"
   * again must not re-open the dialog — only the explicit entry does that.
   */
  hasCustomOrder: boolean;
  /** Opens the arrangement dialog — owned by the page, not by the menu. */
  onEditOrder: () => void;
  /** Prefix for data-testids, e.g. `schedule` or `staff-plan`. */
  testIdPrefix: string;
}

/** The radio group and the "arrange" entry, shared by both menu shapes. */
function DoctorSortControls({
  mode,
  onModeChange,
  hasCustomOrder,
  onEditOrder,
  testIdPrefix,
}: DoctorSortMenuProps) {
  return (
    <>
      <DropdownMenuRadioGroup
        value={mode}
        onValueChange={(value) => {
          const next = DOCTOR_SORT_OPTIONS.find((option) => option.value === value);
          if (!next) return;
          onModeChange(next.value);
          // Only ask for an arrangement when there is none yet. Picking the
          // mode again to switch back to it must not nag with a dialog.
          if (next.value === 'custom' && !hasCustomOrder) onEditOrder();
        }}
        data-testid={`${testIdPrefix}-doctor-sort-mode`}
      >
        {DOCTOR_SORT_OPTIONS.map((option) => (
          <DropdownMenuRadioItem key={option.value} value={option.value}>
            {option.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>

      {mode === 'custom' && (
        <DropdownMenuItem
          onSelect={(event) => {
            // Keep the menu out of the way: the dialog takes over.
            event.preventDefault();
            onEditOrder();
          }}
          data-testid={`${testIdPrefix}-doctor-order-edit`}
        >
          <ListOrdered className="mr-2 h-4 w-4 text-slate-500" />
          Reihenfolge festlegen…
        </DropdownMenuItem>
      )}
    </>
  );
}

/**
 * Inline variant: a labelled section inside an otherwise flat menu.
 *
 * Used where the ordering is the menu's content (Mitarbeiterplan) or one of few
 * sections (Dienstbesetzung, Team) — nesting it would only add a click.
 */
export function DoctorSortSection(props: DoctorSortMenuProps) {
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-slate-500">
        Mitarbeiter sortieren
      </DropdownMenuLabel>
      <DoctorSortControls {...props} />
    </>
  );
}

/**
 * Submenu variant with the arrow-out trigger, matching the Wochenplan's other
 * options (`Namensdarstellung`, `Zeitkonten-Information`).
 */
export function DoctorSortSubmenu(props: DoctorSortMenuProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <span>Mitarbeiter sortieren</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        <DoctorSortControls {...props} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export interface UseDoctorOrderDialogOptions {
  /** Employees in the order currently displayed — the dialog's starting point. */
  doctors: Doctor[];
  customOrder: string[];
  onCustomOrderChange: (order: string[]) => void;
  onModeChange: (mode: DoctorSortMode) => void;
  testIdPrefix: string;
}

export interface UseDoctorOrderDialogReturn {
  /** Open the dialog, starting from the current display order. */
  openDialog: () => void;
  /** Render this at page level, outside the dropdown. */
  dialog: ReactNode;
}

/**
 * Owns the arrangement dialog's state.
 *
 * Kept apart from the menu items so the dialog survives the dropdown closing,
 * and so every view wires it the same way (two lines), instead of each one
 * re-implementing the drag list.
 */
export function useDoctorOrderDialog({
  doctors,
  customOrder,
  onCustomOrderChange,
  onModeChange,
  testIdPrefix,
}: UseDoctorOrderDialogOptions): UseDoctorOrderDialogReturn {
  const [open, setOpen] = useState(false);
  // Working copy: dragging must not write to the profile on every move.
  const [draft, setDraft] = useState<Doctor[]>([]);

  const openDialog = () => {
    setDraft(doctors);
    setOpen(true);
  };

  const handleDragEnd = (result: DropResult) => {
    const destination = result.destination;
    if (!destination) return;
    setDraft((current) => moveItem(current, result.source.index, destination.index));
  };

  const save = () => {
    onCustomOrderChange(draft.map((doctor) => doctor.id));
    onModeChange('custom');
    setOpen(false);
  };

  const reset = () => {
    onCustomOrderChange([]);
    setOpen(false);
  };

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>Reihenfolge der Mitarbeiter</DialogTitle>
          <DialogDescription>
            Ziehen Sie die Einträge in die gewünschte Reihenfolge. Die
            Reihenfolge gilt nur für Sie und wird in allen Ansichten verwendet,
            in denen „Individuell“ gewählt ist.
          </DialogDescription>
        </DialogHeader>

        <DragDropContext onDragEnd={handleDragEnd}>
          <Droppable droppableId={`${testIdPrefix}-doctor-order`}>
            {(provided) => (
              <div
                {...provided.droppableProps}
                ref={provided.innerRef}
                className="max-h-[50vh] w-full min-w-0 space-y-1 overflow-y-scroll overflow-x-hidden pr-1"
                data-testid={`${testIdPrefix}-doctor-order-list`}
              >
                {draft.map((doctor, index) => (
                  <Draggable key={doctor.id} draggableId={doctor.id} index={index}>
                    {(dragProvided, snapshot) => (
                      <div
                        {...dragProvided.draggableProps}
                        {...dragProvided.dragHandleProps}
                        ref={dragProvided.innerRef}
                        className={cn(
                          'flex items-center gap-2 rounded border border-slate-200 bg-surface px-2 py-1.5 text-sm',
                          snapshot.isDragging && 'border-indigo-400 shadow',
                        )}
                        data-testid={`${testIdPrefix}-doctor-order-item-${doctor.id}`}
                      >
                        <GripVertical className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1 truncate">{doctor.name}</span>
                        {doctor.initials && (
                          <span className="shrink-0 text-[10px] text-slate-400">{doctor.initials}</span>
                        )}
                      </div>
                    )}
                  </Draggable>
                ))}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>

        {draft.length === 0 && (
          <p className="py-4 text-center text-sm text-slate-500">Keine Mitarbeiter vorhanden.</p>
        )}

        {/* `min-w-0`: the dialog is a grid, and a grid item defaults to
            `min-width: auto`, so a long button label would widen the whole
            column and push everything (including the list's scrollbar)
            sideways. Wrapping keeps the footer inside at any width. */}
        <DialogFooter className="w-full min-w-0 flex-wrap gap-2 sm:justify-between">
          {customOrder.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={reset}
              title="Auf Teamsortierung zurücksetzen"
              data-testid={`${testIdPrefix}-doctor-order-reset`}
            >
              Zurücksetzen
            </Button>
          ) : <span />}
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <Button type="button" onClick={save} data-testid={`${testIdPrefix}-doctor-order-save`}>
              Speichern
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { openDialog, dialog };
}
