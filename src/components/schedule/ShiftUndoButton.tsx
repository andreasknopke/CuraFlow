/**
 * CuraFlow — "Schritt zurück" toolbar button
 *
 * The Wochenplan, the Dienstbesetzung and the Mitarbeiterplan undo the same
 * `ShiftEntry` writes, so the affordance is rendered here once instead of being
 * re-typed per view.
 *
 * @module schedule/ShiftUndoButton
 */

import { Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';

export interface ShiftUndoButtonProps {
  canUndo: boolean;
  isUndoing: boolean;
  onUndo: () => void;
  /** View-specific test id, e.g. `staff-plan-undo`. */
  testId: string;
}

export default function ShiftUndoButton({
  canUndo,
  isUndoing,
  onUndo,
  testId,
}: ShiftUndoButtonProps) {
  return (
    <Button
      variant="outline"
      size="icon"
      onClick={onUndo}
      disabled={!canUndo || isUndoing}
      title="Rückgängig (Ctrl+Z)"
      aria-label="Rückgängig"
      data-testid={testId}
      className={`h-9 w-9 ${canUndo ? 'text-indigo-600 border-indigo-200 hover:bg-indigo-50' : 'opacity-50'}`}
    >
      <Undo2 className="h-4 w-4" />
    </Button>
  );
}
