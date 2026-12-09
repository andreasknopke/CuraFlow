/**
 * Fetches and computes a single doctor's monthly Krank/Dienstreise history
 * over the last 5 years for the statistics "Fehlzeiten" drill-down.
 *
 * @module components/statistics/useDoctorAbsenceHistory
 */

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/api/client';
import { useHolidays } from '@/components/useHolidays';
import { computeDoctorMonthlyHistory } from '@/components/statistics/absenceStatsUtils';
import type { DoctorMonthlyHistoryPoint } from '@/components/statistics/absenceStatsUtils';
import type { ShiftEntry } from '@/types';

export const HISTORY_YEARS = 5;

/** The 5 calendar years shown in the history chart (oldest → newest). */
export function getHistoryYears(): number[] {
  const currentYear = new Date().getFullYear();
  return Array.from({ length: HISTORY_YEARS }, (_, i) => currentYear - HISTORY_YEARS + 1 + i);
}

export interface DoctorAbsenceHistory {
  history: DoctorMonthlyHistoryPoint[];
  isLoading: boolean;
}

/**
 * Returns the monthly absence history for `doctorId` over the last 5 years.
 * Fetching is disabled while `doctorId` is null (dialog closed).
 */
export function useDoctorAbsenceHistory(doctorId: string | null): DoctorAbsenceHistory {
  const years = useMemo(() => getHistoryYears(), []);
  const from = `${years[0]}-01-01`;
  const to = `${years[years.length - 1]}-12-31`;

  // One holiday source per year (fixed hook count — HISTORY_YEARS is constant).
  const holiday0 = useHolidays(years[0]);
  const holiday1 = useHolidays(years[1]);
  const holiday2 = useHolidays(years[2]);
  const holiday3 = useHolidays(years[3]);
  const holiday4 = useHolidays(years[4]);
  const holidayChecks = [
    holiday0.isPublicHoliday,
    holiday1.isPublicHoliday,
    holiday2.isPublicHoliday,
    holiday3.isPublicHoliday,
    holiday4.isPublicHoliday,
  ];
  const isLoadingHolidays = [holiday0, holiday1, holiday2, holiday3, holiday4].some(
    (h) => h.isLoading,
  );

  const isPublicHoliday = useCallback(
    (dateStr: string) => {
      const idx = years.indexOf(parseInt(dateStr.slice(0, 4), 10));
      if (idx < 0) return false;
      return Boolean(holidayChecks[idx](new Date(dateStr + 'T12:00:00')));
    },
    [years, holidayChecks],
  );

  const { data: shifts = [], isLoading: isLoadingShifts } = useQuery({
    queryKey: ['shifts', 'doctorAbsenceHistory', doctorId, from, to],
    enabled: Boolean(doctorId),
    queryFn: () =>
      db.ShiftEntry.filter({
        doctor_id: doctorId as string,
        date: { $gte: from, $lte: to },
      }) as Promise<ShiftEntry[]>,
  });

  const history = useMemo(
    () => (doctorId ? computeDoctorMonthlyHistory(doctorId, shifts, years, isPublicHoliday) : []),
    [doctorId, shifts, years, isPublicHoliday],
  );

  return { history, isLoading: isLoadingShifts || isLoadingHolidays };
}
