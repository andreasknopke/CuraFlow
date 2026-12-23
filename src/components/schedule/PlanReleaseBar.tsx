import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, FilePenLine, LockKeyhole } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/components/AuthProvider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  PLAN_RELEASE_STATUS_LABELS,
  PLAN_RELEASE_STATUSES,
  type PlanReleasePeriod,
  type PlanReleaseRecord,
  type PlanReleaseStatus,
  type PlanType,
} from '@/types';

export const planReleaseQueryKey = (
  planType: PlanType,
  period: PlanReleasePeriod,
  startDate: string,
  endDate: string,
) => ['plan-release', planType, period, startDate, endDate] as const;

export interface PlanReleaseBarProps {
  planType: PlanType;
  period: PlanReleasePeriod;
  startDate: string;
  endDate: string;
  onPeriodChange?: (period: PlanReleasePeriod) => void;
  onNavigate?: (direction: -1 | 1) => void;
}

const periodLabels: Record<PlanReleasePeriod, string> = { day: 'Tag', week: 'Woche', month: 'Monat' };
const dateOnly = (value: string) => value.slice(0, 10);
const statusIcons = {
  draft: FilePenLine,
  review: ClipboardCheck,
  released: LockKeyhole,
} as const;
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
  const { data, isLoading, error } = useQuery({
    queryKey: planReleaseQueryKey(planType, period, startDate, endDate),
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
  const StatusIcon = statusIcons[status];
  const statusButton = (
    <button
      type="button"
      aria-label={`Planfreigabe: ${PLAN_RELEASE_STATUS_LABELS[status]}`}
      title={`Planfreigabe: ${PLAN_RELEASE_STATUS_LABELS[status]}`}
      aria-disabled={!canManage}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md border ${status === 'released' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : status === 'review' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-700'} ${canManage ? 'cursor-pointer hover:bg-slate-100' : 'cursor-default'}`}
      data-testid="plan-release-status-button"
    >
      <StatusIcon className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  return (
    <section aria-label="Planfreigabe" className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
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
      {canManage ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{statusButton}</DropdownMenuTrigger>
          <DropdownMenuContent align="start" aria-label="Freigabestatus">
            <DropdownMenuRadioGroup value={status} onValueChange={(value) => { void changeStatus(value as PlanReleaseStatus); }}>
              {PLAN_RELEASE_STATUSES.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {PLAN_RELEASE_STATUS_LABELS[option]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : statusButton}
      {mutationError ? <div role="alert" className="text-red-700">{mutationError}</div> : null}
    </section>
  );
}
