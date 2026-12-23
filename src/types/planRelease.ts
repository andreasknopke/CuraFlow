import type { ShiftEntry } from './models';

export const PLAN_RELEASE_STATUSES = ['draft', 'review', 'released'] as const;
export type PlanReleaseStatus = (typeof PLAN_RELEASE_STATUSES)[number];
export type PlanReleasePeriod = 'day' | 'week' | 'month';
export type PlanType = 'schedule' | 'service_staffing';

export interface PlanReleaseInput {
  planType: PlanType;
  period: PlanReleasePeriod;
  startDate: string;
  endDate: string;
  status: PlanReleaseStatus;
}

export interface PlanReleaseRecord {
  id: string;
  plan_type: PlanType;
  period: PlanReleasePeriod;
  start_date: string;
  end_date: string;
  status: PlanReleaseStatus;
  version?: number;
  released_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_date?: string;
  updated_date?: string;
}

export interface PlanReleaseChange {
  id: string;
  plan_type: PlanType;
  shift_id: string;
  doctor_id?: string | null;
  date: string;
  action: 'created' | 'updated' | 'deleted';
  actor_id?: string | null;
  actor_name?: string | null;
  position?: string | null;
  doctor_name?: string | null;
  created_date: string;
}

export interface PlanReleaseStatusResponse {
  releases: PlanReleaseRecord[];
  minimumStatus: PlanReleaseStatus;
  changes: PlanReleaseChange[];
}

export interface PlanEntriesResponse {
  entries: ShiftEntry[];
  minimumStatus: PlanReleaseStatus;
  planType: PlanType;
}

export const PLAN_RELEASE_STATUS_LABELS: Record<PlanReleaseStatus, string> = {
  draft: 'Entwurf',
  review: 'In Prüfung',
  released: 'Freigegeben',
};
