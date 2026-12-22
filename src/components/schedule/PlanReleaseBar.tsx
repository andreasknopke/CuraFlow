import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import {
  PLAN_RELEASE_STATUS_LABELS,
  PLAN_RELEASE_STATUSES,
  type PlanReleasePeriod,
  type PlanReleaseRecord,
  type PlanReleaseStatus,
  type PlanType,
} from '@/types';

export interface PlanReleaseBarProps {
  planType: PlanType;
  period: PlanReleasePeriod;
  startDate: string;
  endDate: string;
  onPeriodChange?: (period: PlanReleasePeriod) => void;
  onNavigate?: (direction: -1 | 1) => void;
}

const statusOptions = PLAN_RELEASE_STATUSES.map((status) => ({ value: status, label: PLAN_RELEASE_STATUS_LABELS[status] }));
const changeActionLabels = { created: 'erstellt', updated: 'geändert', deleted: 'gelöscht' } as const;
const periodLabels: Record<PlanReleasePeriod, string> = { day: 'Tag', week: 'Woche', month: 'Monat' };
const dateOnly = (value: string) => value.slice(0, 10);
const changeTimestamp = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : ` · ${date.toLocaleString('de-DE')}`;
};
const periodPriority: Record<PlanReleasePeriod, number> = { day: 3, week: 2, month: 1 };

function releaseForPeriod(
  releases: PlanReleaseRecord[],
  period: PlanReleasePeriod,
  startDate: string,
  endDate: string,
): PlanReleaseRecord | undefined {
  const exact = releases.find((item) => item.period === period
    && dateOnly(item.start_date) === startDate && dateOnly(item.end_date) === endDate);
  if (exact) return exact;
  return releases
    .filter((item) => dateOnly(item.start_date) <= startDate && dateOnly(item.end_date) >= startDate)
    .sort((left, right) => periodPriority[right.period] - periodPriority[left.period])[0];
}

export default function PlanReleaseBar({ planType, period, startDate, endDate, onPeriodChange, onNavigate }: PlanReleaseBarProps) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [mutationError, setMutationError] = useState<string | null>(null);
  const canManage = can('can_release_plans');
  const releaseQueryKey = ['plan-release', planType, period, startDate, endDate] as const;
  const { data, isLoading, error } = useQuery({
    queryKey: releaseQueryKey,
    queryFn: () => api.getPlanReleaseStatus(planType, startDate, endDate),
  });

  if (isLoading) return <div aria-label="Planfreigabe wird geladen">Planfreigabe wird geladen …</div>;
  if (error || !data) return <div role="alert">Der Freigabestatus konnte nicht geladen werden.</div>;

  const release = releaseForPeriod(data.releases, period, startDate, endDate);
  const status = release?.status ?? 'released';

  const refreshPlanData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['plan-release'] }),
      queryClient.invalidateQueries({ queryKey: ['shifts'] }),
    ]);
  };
  const changeStatus = async (nextStatus: PlanReleaseStatus) => {
    setMutationError(null);
    try {
      await api.savePlanRelease({ planType, period, startDate, endDate, status: nextStatus });
      await refreshPlanData();
    } catch {
      setMutationError('Freigabe konnte nicht gespeichert werden. Bitte erneut versuchen.');
    }
  };
  const changeMinimumStatus = async (nextStatus: PlanReleaseStatus) => {
    setMutationError(null);
    try {
      await api.setMinimumReleaseStatus(nextStatus);
      await refreshPlanData();
    } catch {
      setMutationError('Mindeststatus konnte nicht gespeichert werden. Bitte erneut versuchen.');
    }
  };

  return (
    <section aria-label="Planfreigabe" className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
      <strong>Planfreigabe</strong>
      {onPeriodChange ? (
        <label>
          Freigabezeitraum{' '}
          <select
            aria-label="Freigabezeitraum"
            value={period}
            onChange={(event) => onPeriodChange(event.target.value as PlanReleasePeriod)}
          >
            {(['day', 'week', 'month'] as const).map((option) => (
              <option key={option} value={option}>{periodLabels[option]}</option>
            ))}
          </select>
        </label>
      ) : null}
      {onNavigate ? (
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Vorheriger Freigabezeitraum" onClick={() => onNavigate(-1)}>‹</button>
          <button type="button" aria-label="Nächster Freigabezeitraum" onClick={() => onNavigate(1)}>›</button>
        </div>
      ) : null}
      <span>Status: {PLAN_RELEASE_STATUS_LABELS[status]}</span>
      {canManage ? (
        <label>
          Status ändern{' '}
          <select
            aria-label="Freigabestatus"
            value={status}
            onChange={(event) => void changeStatus(event.target.value as PlanReleaseStatus)}
          >
            {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      ) : null}
      {canManage ? (
        <label>
          Mindeststatus für Nicht-Admins{' '}
          <select
            aria-label="Mindeststatus"
            value={data.minimumStatus}
            onChange={(event) => void changeMinimumStatus(event.target.value as PlanReleaseStatus)}
          >
            {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
      ) : <span>Mindeststatus: {PLAN_RELEASE_STATUS_LABELS[data.minimumStatus]}</span>}
      {mutationError ? <div role="alert" className="text-red-700">{mutationError}</div> : null}
      {data.changes.length > 0 ? (
        <div className="w-full font-medium text-amber-700">
          <div role="status">Änderungen nach der Freigabe: {data.changes.length}</div>
          <ul aria-label="Änderungen nach der Freigabe" className="mt-1 space-y-1 font-normal">
            {data.changes.map((change) => (
              <li key={change.id}>
                {dateOnly(change.date)} · {change.doctor_name || change.doctor_id || change.shift_id}
                {' · '}{change.position || 'Planeintrag'} · {changeActionLabels[change.action]}
                {' · '}{change.actor_id || 'system'}{changeTimestamp(change.created_date)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
