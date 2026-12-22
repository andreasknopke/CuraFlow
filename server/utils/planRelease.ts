export const PLAN_RELEASE_STATUSES = ['draft', 'review', 'released'] as const;
export type PlanReleaseStatus = (typeof PLAN_RELEASE_STATUSES)[number];
export type PlanReleasePeriod = 'day' | 'week' | 'month';
export type PlanType = 'schedule' | 'service_staffing';

export interface PlanReleaseRecord {
  id?: unknown;
  plan_type?: unknown;
  period?: unknown;
  start_date?: unknown;
  end_date?: unknown;
  status?: unknown;
}

export interface ResolvedPlanRelease {
  id?: string;
  status: PlanReleaseStatus;
  period: PlanReleasePeriod;
  startDate: string;
  endDate: string;
}

const PERIOD_PRIORITY: Record<PlanReleasePeriod, number> = {
  day: 3,
  week: 2,
  month: 1,
};

const dateString = (value: unknown): string => {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value ?? '').slice(0, 10);
};

export function resolvePlanRelease(
  releases: PlanReleaseRecord[],
  date: string,
  planType: PlanType,
): ResolvedPlanRelease {
  const matching = releases
    .filter((release) => {
      const startDate = dateString(release.start_date);
      const endDate = dateString(release.end_date);
      return release.plan_type === planType
        && PLAN_RELEASE_PERIODS.includes(release.period as PlanReleasePeriod)
        && PLAN_RELEASE_STATUSES.includes(release.status as PlanReleaseStatus)
        && startDate <= date && endDate >= date;
    })
    .sort((left, right) => (
      PERIOD_PRIORITY[right.period as PlanReleasePeriod]
      - PERIOD_PRIORITY[left.period as PlanReleasePeriod]
    ));

  const release = matching[0];
  if (!release) {
    return {
      status: 'released',
      period: 'day',
      startDate: date,
      endDate: date,
    };
  }

  return {
    id: String(release.id),
    status: release.status as PlanReleaseStatus,
    period: release.period as PlanReleasePeriod,
    startDate: dateString(release.start_date),
    endDate: dateString(release.end_date),
  };
}

const PLAN_RELEASE_PERIODS: PlanReleasePeriod[] = ['day', 'week', 'month'];
