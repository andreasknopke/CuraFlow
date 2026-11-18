import { format } from 'date-fns';
import { CalendarCheck, Heart, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

export type AbsenceEntryChoice = 'wish' | 'direct';

interface AbsenceEntryChoiceDialogProps {
    open: boolean;
    position: string;
    /** First day of the selection. */
    start: Date | null;
    /** Last day of the selection; equals `start` for a single click. */
    end: Date | null;
    onOpenChange: (open: boolean) => void;
    onChoose: (choice: AbsenceEntryChoice) => void;
}

/**
 * "Wunsch oder direkt?" for an admin entering an absence.
 *
 * Admins used to be able to book a vacation only directly, so a team with
 * several admins had no way to submit their own wishes and have a colleague
 * decide them — the request flow was reserved for read-only users. This dialog
 * offers both paths for the same click.
 */
export default function AbsenceEntryChoiceDialog({
    open,
    position,
    start,
    end,
    onOpenChange,
    onChoose,
}: AbsenceEntryChoiceDialogProps) {
    const isRange = Boolean(start && end && format(start, 'yyyy-MM-dd') !== format(end, 'yyyy-MM-dd'));
    const rangeLabel = start && end
        ? isRange
            ? `${format(start, 'dd.MM.yyyy')} – ${format(end, 'dd.MM.yyyy')}`
            : format(start, 'dd.MM.yyyy')
        : '';

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-md" data-testid="absence-entry-choice-dialog">
                <DialogHeader>
                    <DialogTitle>{position} eintragen</DialogTitle>
                    <DialogDescription>{rangeLabel}</DialogDescription>
                </DialogHeader>

                <p className="text-sm text-slate-600">
                    Als Wunsch eintragen, wenn jemand anderes entscheiden soll —
                    direkt eintragen, wenn der Eintrag sofort im Plan stehen soll.
                </p>

                <div className="grid gap-2">
                    <Button
                        variant="outline"
                        className="justify-start h-auto py-2.5 text-left"
                        data-testid="absence-entry-choice-wish"
                        onClick={() => { onChoose('wish'); }}
                    >
                        <Heart className="w-4 h-4 mr-2 shrink-0 text-rose-500" />
                        <span>
                            <span className="block font-medium">Als Wunsch eintragen</span>
                            <span className="block text-xs font-normal text-slate-500">
                                Wartet auf Genehmigung; erscheint mit Punkt im Plan
                            </span>
                        </span>
                    </Button>
                    <Button
                        variant="outline"
                        className="justify-start h-auto py-2.5 text-left"
                        data-testid="absence-entry-choice-direct"
                        onClick={() => { onChoose('direct'); }}
                    >
                        <CalendarCheck className="w-4 h-4 mr-2 shrink-0 text-emerald-600" />
                        <span>
                            <span className="block font-medium">Direkt eintragen</span>
                            <span className="block text-xs font-normal text-slate-500">
                                Sofort im Plan, ohne Genehmigung
                            </span>
                        </span>
                    </Button>
                </div>

                <DialogFooter>
                    <Button variant="ghost" onClick={() => { onOpenChange(false); }}>
                        <X className="w-4 h-4 mr-2" />
                        Abbrechen
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
