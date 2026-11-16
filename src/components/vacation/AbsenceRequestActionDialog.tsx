import { format } from 'date-fns';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

export interface AbsenceRequestAction {
    requestId: string;
    date: Date;
    /** The requested absence type, e.g. "Urlaub". */
    position: string;
}

interface AbsenceRequestActionDialogProps {
    open: boolean;
    /** The pending request being decided; `null` while the dialog is closed. */
    request: AbsenceRequestAction | null;
    onOpenChange: (open: boolean) => void;
    onApprove: (requestId: string) => void;
    onReject: (requestId: string) => void;
}

/**
 * Admin decision for a single pending absence request. Shared by the
 * multi-doctor overview and the single-person year plan so both views offer
 * the same Genehmigen/Ablehnen choice.
 */
export default function AbsenceRequestActionDialog({
    open,
    request,
    onOpenChange,
    onApprove,
    onReject,
}: AbsenceRequestActionDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-sm">
                <DialogHeader>
                    <DialogTitle>Antrag bearbeiten</DialogTitle>
                    <DialogDescription>
                        {request ? `${request.position} für den ${format(request.date, 'dd.MM.yyyy')}` : ''}
                    </DialogDescription>
                </DialogHeader>
                <div className="text-sm text-slate-600">
                    Möchten Sie den Antrag genehmigen (Abwesenheit eintragen) oder ablehnen?
                </div>
                <DialogFooter className="flex flex-wrap gap-1.5 sm:gap-1.5">
                    <Button
                        variant="outline"
                        size="sm"
                        className="text-xs px-2"
                        onClick={() => { onOpenChange(false); }}
                    >
                        Abbrechen
                    </Button>
                    <Button
                        variant="destructive"
                        size="sm"
                        className="text-xs px-2"
                        onClick={() => {
                            if (request) onReject(request.requestId);
                            onOpenChange(false);
                        }}
                    >
                        <X className="w-3 h-3 mr-0.5" /> Ablehnen
                    </Button>
                    <Button
                        size="sm"
                        className="text-xs px-2 bg-green-600 hover:bg-green-700"
                        onClick={() => {
                            if (request) onApprove(request.requestId);
                            onOpenChange(false);
                        }}
                    >
                        <Check className="w-3 h-3 mr-0.5" /> Genehmigen
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
