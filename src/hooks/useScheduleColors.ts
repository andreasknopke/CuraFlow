/**
 * CuraFlow — colour settings for the plan views.
 *
 * All three views read the same `ColorSetting` rows through the same query key,
 * so a colour changed in one view is immediately correct in the others: the
 * dialog invalidates `['colorSettings']`, and every mounted view re-renders
 * from the shared cache.
 *
 * @module hooks/useScheduleColors
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { db } from '@/api/client';
import type { ColorSetting, Workplace } from '@/types';
import {
  resolveAbsenceColor,
  resolveRoleColor,
  resolveWorkplaceColor,
  type ResolvedColor,
} from '@/utils/scheduleColors';

export interface UseScheduleColorsReturn {
  /** Person chip colour (role-based). */
  roleColor: (role: string | null | undefined) => ResolvedColor;
  /** Workplace colour, or `null` when nothing is configured for it. */
  workplaceColor: (position: string) => ResolvedColor | null;
  /** Absence colour, or `null` when nothing is configured for it. */
  absenceColor: (position: string) => ResolvedColor | null;
  isLoading: boolean;
}

/**
 * Loads the colour rows once per view and exposes resolvers.
 *
 * The workplace list is needed only to know a position's category (rotation vs.
 * service), so it comes from the already-cached `['workplaces']` query.
 */
export function useScheduleColors(): UseScheduleColorsReturn {
  const { data: colorSettings = [], isLoading } = useQuery<ColorSetting[]>({
    queryKey: ['colorSettings'],
    queryFn: () => db.ColorSetting.list(),
  });

  const { data: workplaces = [] } = useQuery<Workplace[]>({
    queryKey: ['workplaces'],
    queryFn: () => db.Workplace.list() as Promise<Workplace[]>,
  });

  return useMemo(() => {
    const byName = new Map<string, Pick<Workplace, 'name' | 'category'>>();
    for (const workplace of workplaces) byName.set(workplace.name, workplace);

    // Rotation palette defaults are indexed in the workplace order, matching
    // the "Rotationen" tab of the colour dialog.
    const rotationIndexByName = new Map<string, number>();
    workplaces
      .filter((workplace) => workplace.category === 'Rotationen')
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .forEach((workplace, index) => rotationIndexByName.set(workplace.name, index));

    return {
      isLoading,
      roleColor: (role) => resolveRoleColor(role, colorSettings),
      workplaceColor: (position) => resolveWorkplaceColor(
        position,
        byName.get(position),
        colorSettings,
        rotationIndexByName.get(position) ?? 0,
      ),
      absenceColor: (position) => resolveAbsenceColor(position, colorSettings),
    };
  }, [colorSettings, isLoading, workplaces]);
}
