import { useMemo, useState } from 'react';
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
import { computeMean, computeLinearTrend } from '@/components/statistics/absenceStatsUtils';

interface DoctorAbsenceHistoryDialogProps {
  doctorId: string | null;
  doctorName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Chart data point: raw values plus per-series average and trend line. */
interface HistoryChartPoint {
  label: string;
  sickDays: number;
  tripDays: number;
  avgSick: number;
  sickTrend: number;
  avgTrip: number;
  tripTrend: number;
}

/**
 * Drill-down dialog for the statistics "Fehlzeiten" report: shows one
 * doctor's monthly Krank/Dienstreise days over the last 5 years as a chart.
 * Each series (with its 5-year average and trend line) can be toggled by
 * clicking its legend entry.
 */
export default function DoctorAbsenceHistoryDialog({
  doctorId,
  doctorName,
  open,
  onOpenChange,
}: DoctorAbsenceHistoryDialogProps) {
  const { history, isLoading } = useDoctorAbsenceHistory(open ? doctorId : null);
  const [visibleSick, setVisibleSick] = useState(true);
  const [visibleTrip, setVisibleTrip] = useState(true);

  const chartData: HistoryChartPoint[] = useMemo(() => {
    if (history.length === 0) return [];
    const sickValues = history.map((p) => p.sickDays);
    const tripValues = history.map((p) => p.tripDays);
    const avgSick = computeMean(sickValues);
    const avgTrip = computeMean(tripValues);
    const sickTrend = computeLinearTrend(sickValues);
    const tripTrend = computeLinearTrend(tripValues);
    return history.map((p, i) => ({
      label: p.label,
      sickDays: p.sickDays,
      tripDays: p.tripDays,
      avgSick,
      sickTrend: sickTrend[i],
      avgTrip,
      tripTrend: tripTrend[i],
    }));
  }, [history]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" data-testid="doctor-absence-history-dialog">
        <DialogHeader>
          <DialogTitle>Fehlzeiten &amp; Dienstreisen — {doctorName}</DialogTitle>
          <DialogDescription>
            Monatsverlauf der letzten {HISTORY_YEARS} Jahre (Krank nur Arbeitstage, Dienstreise alle Kalendertage).
            Legendeneintrag anklicken, um eine Serie ein-/auszublenden.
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
              <LineChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={5} />
                <YAxis tick={{ fontSize: 12 }} allowDecimals={false} />
                <Tooltip />
                <Legend
                  wrapperStyle={{ fontSize: '12px', cursor: 'pointer' }}
                  payload={[
                    { value: 'Krank', type: 'line', color: '#dc2626' },
                    { value: 'Dienstreise', type: 'line', color: '#2563eb' },
                  ]}
                  onClick={(entry) => {
                    if (entry.value === 'Krank') setVisibleSick((v) => !v);
                    else if (entry.value === 'Dienstreise') setVisibleTrip((v) => !v);
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="sickDays"
                  stroke="#dc2626"
                  strokeWidth={2}
                  dot={false}
                  name="Krank"
                  hide={!visibleSick}
                />
                <Line
                  type="monotone"
                  dataKey="avgSick"
                  stroke="#dc2626"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  dot={false}
                  name="Krank Ø (5 Jahre)"
                  hide={!visibleSick}
                />
                <Line
                  type="monotone"
                  dataKey="sickTrend"
                  stroke="#f87171"
                  strokeWidth={1.5}
                  strokeDasharray="2 4"
                  dot={false}
                  name="Krank Trend"
                  hide={!visibleSick}
                />
                <Line
                  type="monotone"
                  dataKey="tripDays"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                  name="Dienstreise"
                  hide={!visibleTrip}
                />
                <Line
                  type="monotone"
                  dataKey="avgTrip"
                  stroke="#2563eb"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  dot={false}
                  name="Dienstreise Ø (5 Jahre)"
                  hide={!visibleTrip}
                />
                <Line
                  type="monotone"
                  dataKey="tripTrend"
                  stroke="#60a5fa"
                  strokeWidth={1.5}
                  strokeDasharray="2 4"
                  dot={false}
                  name="Dienstreise Trend"
                  hide={!visibleTrip}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
