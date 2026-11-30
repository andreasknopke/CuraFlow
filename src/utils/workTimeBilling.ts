/**
 * CuraFlow — how much of a Dienst counts as working time.
 *
 * A Dienst carries a `work_time_percentage` (Rufbereitschaft 70 %, a pure
 * standby 0 %). Two billing modes override that number entirely:
 *
 * - **Pauschale** (`flat_rate`) — the Dienst is settled as a lump sum, so it
 *   contributes no measurable working time.
 * - **individuelle Abrechnung** (`individual_billing`) — the actual time is
 *   billed individually outside the plan, so the percentage must not be
 *   counted twice.
 *
 * When either flag is set the effective share is 0 %. The stored percentage is
 * kept, so clearing the flag restores the previous value instead of forcing the
 * planner to re-enter it.
 *
 * @module utils/workTimeBilling
 */

/** The fields the resolution reads. Accepts a full `Workplace`. */
export interface WorkTimeBillingSource {
  work_time_percentage?: number | string | null;
  flat_rate?: boolean | number | null;
  individual_billing?: boolean | number | null;
}

/** True when a billing mode replaces the percentage. */
export function hasBillingModeOverride(workplace?: WorkTimeBillingSource | null): boolean {
  if (!workplace) return false;
  return Boolean(workplace.flat_rate) || Boolean(workplace.individual_billing);
}

/**
 * Effective share of the Dienst that counts as working time, as a percentage.
 * Defaults to 100 when nothing is configured; 0 when a billing mode is active.
 */
export function effectiveWorkTimePercentage(workplace?: WorkTimeBillingSource | null): number {
  if (!workplace) return 100;
  if (hasBillingModeOverride(workplace)) return 0;
  const raw = workplace.work_time_percentage;
  const parsed = typeof raw === 'string' ? Number.parseFloat(raw) : raw;
  return Number.isFinite(parsed as number) ? (parsed as number) : 100;
}

/** The same value as a factor (0…1) for interval and cost calculations. */
export function effectiveWorkTimeFactor(workplace?: WorkTimeBillingSource | null): number {
  return effectiveWorkTimePercentage(workplace) / 100;
}
