import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { useDoctorAbsenceHistory, HISTORY_YEARS } from '@/components/statistics/useDoctorAbsenceHistory';

interface DoctorAbsenceHistoryDialogProps {
  doctorId: string | null;
  doctorName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Drill-down dialog for the statistics "Fehlzeiten" report: shows one
 * doctor's monthly Krank/Dienstreise days over the last 5 years as a chart.
 */
export default function DoctorAbsenceHistoryDialog({
  doctorId,
  doctorName,
  open,
  onOpenChange,
}: DoctorAbsenceHistoryDialogProps) {
  const { history, isLoading } = useDoctorAbsenceHistory(open ? doctorId : null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" data-testid="doctor-absence-history-dialog">
        <DialogHeader>
          <DialogTitle>Fehlzeiten &amp; Dienstreisen — {doctorName}</DialogTitle>
          <DialogDescription>
            Monatsverlauf der letzten {HISTORY_YEARS} Jahre (Krank nur Arbeitstage, Dienstreise alle Kalendertage)
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="h-[320px] flex items-center justify-center text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin mr-2" />
            Daten werden geladen...
          </div>
        ) : (
          <div className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={5} />
                <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line
                  type="monotone"
                  dataKey="sickDays"
                  stroke="#dc2626"
                  strokeWidth={2}
                  dot={false}
                  name="Krank"
                />
                <Line
                  type="monotone"
                  dataKey="tripDays"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                  name="Dienstreise"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
