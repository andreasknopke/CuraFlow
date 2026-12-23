import { createContext, useContext, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  type PlanReleaseChange,
  type PlanReleasePeriod,
  type PlanReleaseRecord,
  type PlanType,
} from '@/types';

const PlanReleaseChangesContext = createContext<PlanReleaseChange[] | null>(null);
const EMPTY_CHANGES: PlanReleaseChange[] = [];
const actionLabels = { created: 'erstellt', updated: 'geändert', deleted: 'gelöscht' } as const;
const dateOnly = (value: string) => value.slice(0, 10);

interface PlanReleaseChangesProviderProps {
  planType: PlanType;
  startDate: string;
  endDate: string;
  children: ReactNode;
}

const periodPriority: Record<PlanReleasePeriod, number> = { day: 3, week: 2, month: 1 };

function changesForCurrentCycle(
  releases: PlanReleaseRecord[],
  changes: PlanReleaseChange[],
  planType: PlanType,
): PlanReleaseChange[] {
  return changes.filter((change) => {
    const date = dateOnly(change.date);
    const release = releases
      .filter((item) => item.plan_type === planType
        && dateOnly(item.start_date) <= date && dateOnly(item.end_date) >= date)
      .sort((left, right) => periodPriority[right.period] - periodPriority[left.period])[0];
    if (!release) return true;
    if (release.status !== 'released') return false;
    if (!release.released_at) return true;
    return new Date(change.created_date).getTime() >= new Date(release.released_at).getTime();
  });
}

/** Loads the audit list once for a visible plan range and shares it with cells. */
export function PlanReleaseChangesProvider({ planType, startDate, endDate, children }: PlanReleaseChangesProviderProps) {
  const { data } = useQuery({
    queryKey: ['plan-release', 'changes', planType, startDate, endDate],
    queryFn: () => api.getPlanReleaseStatus(planType, startDate, endDate),
  });
  const changes = data
    ? changesForCurrentCycle(data.releases, data.changes, planType)
    : EMPTY_CHANGES;

  return (
    <PlanReleaseChangesContext.Provider value={data ? changes : null}>
      {children}
    </PlanReleaseChangesContext.Provider>
  );
}

export function usePlanReleaseChanges(): PlanReleaseChange[] {
  return useContext(PlanReleaseChangesContext) ?? EMPTY_CHANGES;
}

interface PlanReleaseChangeMarkerProps {
  date: string;
  position?: string;
  doctorId?: string;
}

function formatPlanDate(value: string): string {
  const date = new Date(`${dateOnly(value)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? dateOnly(value) : date.toLocaleDateString('de-DE');
}

function formatChangeTime(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : ` · ${date.toLocaleString('de-DE')}`;
}

/** A cell-level audit badge, including cells whose last entry was deleted. */
export function PlanReleaseChangeMarker({ date, position, doctorId }: PlanReleaseChangeMarkerProps) {
  const changes = useContext(PlanReleaseChangesContext);
  if (!changes) return null;

  const matching = changes.filter((change) => {
    if (dateOnly(change.date) !== dateOnly(date)) return false;
    if (position && change.position !== position) return false;
    if (doctorId && String(change.doctor_id ?? '') !== doctorId) return false;
    return true;
  });
  if (matching.length === 0) return null;

  const subject = [position, doctorId ? `Person ${doctorId}` : null].filter(Boolean).join(' · ');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Planänderungen ${dateOnly(date)}${subject ? ` ${subject}` : ''}: ${matching.length}`}
          data-testid={`plan-release-change-${dateOnly(date)}`}
          className="absolute bottom-0.5 left-0.5 z-[5] inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-full border border-amber-300 bg-amber-100 px-1 text-[10px] font-bold leading-none text-amber-900 shadow-sm hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <span aria-hidden="true">✎</span>
          <span>{matching.length}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[28rem] max-w-[90vw] p-3 text-xs" data-testid="plan-release-change-details">
        <div className="mb-2 font-semibold text-amber-900">Änderungen nach der Freigabe</div>
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {matching.map((change) => (
            <li key={change.id} className="rounded border border-amber-200 bg-amber-50 p-2 text-amber-950">
              <div>{formatPlanDate(change.date)} · {change.doctor_name ?? change.doctor_id ?? change.shift_id}</div>
              <div>{change.position ?? 'Planeintrag'} · {actionLabels[change.action]} · {change.actor_name ? `${change.actor_name} (${change.actor_id ?? 'system'})` : change.actor_id ?? 'system'}{formatChangeTime(change.created_date)}</div>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
