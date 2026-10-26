/**
 * CuraFlow — Mitarbeiterplan picker ordering.
 *
 * The plan lists every service for every employee, but a service the employee
 * may not perform must not sit at the top of the list where the planner picks
 * first. This module splits the services into the ones the employee is
 * qualified for and the ones that would hit a qualification blocker, so the
 * caller can render the latter further down and tinted.
 *
 * The qualification verdict itself is not re-implemented here: the buckets and
 * the two blocker predicates come from `placementPrimitives`, which is the one
 * definition shared with `QualificationRule`, auto-fill and the cost function.
 * This is a *hint* for ordering, not a gate — the write still runs through the
 * full validation pipeline.
 *
 * @module components/schedule/staffPlanServiceOptions
 */

import type { Workplace, WorkplaceQualification } from '@/types';
import {
  classifyWorkplaceQuals,
  hasExcludedQual,
  missingMandatoryQuals,
} from '@/components/validation/placement/placementPrimitives';
import type { ShiftPickerOption } from './ShiftPicker';

/** The slice of a workplace the option list needs. */
type ServiceWorkplace = Pick<Workplace, 'id' | 'name' | 'short_name'>;

export interface StaffPlanServiceOptionSources {
  /** Services shown in the plan, in display order. */
  workplaces: ServiceWorkplace[];
  /** Qualification ids the employee holds. */
  doctorQualIds: string[];
  /** Qualification rows of one workplace. */
  qualsForWorkplace: (workplaceId: string) => WorkplaceQualification[];
  /** Qualification id → display name. */
  qualificationName: (qualificationId: string) => string;
  /** Position name → abbreviation used as the option label. */
  labelFor: (position: string) => string;
  /**
   * False while the qualification data is still loading. Without it every
   * service would look unqualified, so everything stays in `allowed`.
   */
  qualificationsReady: boolean;
}

export interface StaffPlanServiceOptions {
  /** Services the employee may perform — listed first. */
  allowed: ShiftPickerOption[];
  /** Services that would hit a qualification blocker — listed last, tinted. */
  conflicted: ShiftPickerOption[];
}

/** Red tint shared by conflicted options. */
const CONFLICT_ITEM_CLASS =
  'bg-red-50/70 text-red-700 data-[selected=true]:bg-red-100 data-[selected=true]:text-red-800';

/** Names the qualification blocker, or null when the employee may serve here. */
function conflictNote(
  doctorQualIds: string[],
  buckets: ReturnType<typeof classifyWorkplaceQuals>,
  qualificationName: (id: string) => string,
): string | null {
  const names = (ids: string[]): string => ids.map(qualificationName).join(', ');

  // Same order as QualificationRule: a hard exclusion wins over a missing
  // mandatory qualification.
  if (hasExcludedQual(doctorQualIds, buckets.excluded)) {
    const hit = buckets.excluded.filter((id) => doctorQualIds.includes(id));
    return `Ausgeschlossen: ${names(hit)}`;
  }

  const missing = missingMandatoryQuals(doctorQualIds, buckets.mandatory);
  if (missing.length > 0) {
    return `Fehlende Pflicht-Qualifikation: ${names(missing)}`;
  }

  return null;
}

/** Splits the services of one employee into "allowed" and "conflict". */
export function splitServiceOptionsForEmployee({
  workplaces,
  doctorQualIds,
  qualsForWorkplace,
  qualificationName,
  labelFor,
  qualificationsReady,
}: StaffPlanServiceOptionSources): StaffPlanServiceOptions {
  const allowed: ShiftPickerOption[] = [];
  const conflicted: ShiftPickerOption[] = [];

  for (const workplace of workplaces) {
    const option: ShiftPickerOption = {
      value: workplace.name,
      label: labelFor(workplace.name),
      description: workplace.name,
      keywords: workplace.short_name ?? undefined,
    };

    const note = qualificationsReady
      ? conflictNote(
        doctorQualIds,
        classifyWorkplaceQuals(qualsForWorkplace(workplace.id)),
        qualificationName,
      )
      : null;

    if (note) {
      conflicted.push({ ...option, note, itemClassName: CONFLICT_ITEM_CLASS });
    } else {
      allowed.push(option);
    }
  }

  return { allowed, conflicted };
}
