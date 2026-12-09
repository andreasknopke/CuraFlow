import { useEffect, useState } from 'react';
import { StickyNote } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

export interface StaffPlanNoteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Employee and day the note belongs to, used in the title only. */
  employeeName: string;
  dateLabel: string;
  /** Current text, empty when the cell has no note yet. */
  initialValue: string;
  /** Saves a non-empty, trimmed text. */
  onSave: (content: string) => void;
  /** Offered only when a note already exists. */
  onDelete?: () => void;
}

/**
 * Free-text note for one employee/day, reachable from all three plan views.
 *
 * The note is planner information — it is not a Dienst: it never becomes a
 * chip, takes no part in validation and is only revealable on hover. An empty
 * text on save removes the note.
 */
export default function StaffPlanNoteDialog({
  open,
  onOpenChange,
  employeeName,
  dateLabel,
  initialValue,
  onSave,
  onDelete,
}: StaffPlanNoteDialogProps) {
  const [value, setValue] = useState(initialValue);

  // Re-seed whenever the dialog opens for another cell.
  useEffect(() => {
    if (open) setValue(initialValue);
  }, [initialValue, open]);

  const trimmed = value.trim();

  const handleSave = () => {
    if (!trimmed) {
      onDelete?.();
    } else {
      onSave(trimmed);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="staff-plan-note-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <StickyNote className="h-4 w-4 text-slate-500" />
            Vermerk
          </DialogTitle>
          <DialogDescription>
            {employeeName} · {dateLabel}
          </DialogDescription>
        </DialogHeader>

        <Textarea
          autoFocus
          value={value}
          onChange={(event) => { setValue(event.target.value); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              handleSave();
            }
          }}
          placeholder="Vermerk für die Planung, z. B. „Kongress“"
          rows={4}
          maxLength={1000}
          data-testid="staff-plan-note-input"
        />

        <DialogFooter className="gap-2 sm:justify-between">
          {onDelete ? (
            <Button
              type="button"
              variant="ghost"
              className="text-red-600 hover:text-red-700"
              onClick={() => { onDelete(); onOpenChange(false); }}
              data-testid="staff-plan-note-delete"
            >
              Entfernen
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => { onOpenChange(false); }}>
              Abbrechen
            </Button>
            <Button type="button" onClick={handleSave} data-testid="staff-plan-note-save">
              Speichern
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
