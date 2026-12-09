/**
 * CuraFlow — how much of a Dienst counts as working time (server twin).
 *
 * Mirrors `src/utils/workTimeBilling.ts`. The Arbeitszeit-Anteil of a Dienst is
 * replaced by 0 % when a billing mode is active:
 *
 * - `flat_rate`           — the Dienst is settled as a lump sum.
 * - `individual_billing`  — billed individually outside the plan.
 *
 * @module server/utils/workTimeBilling
 */

export interface WorkTimeBillingRow {
  work_time_percentage?: number | string | null;
  flat_rate?: boolean | number | null;
  individual_billing?: boolean | number | null;
}

/** True when a billing mode replaces the percentage. */
export function hasBillingModeOverride(row?: WorkTimeBillingRow | null): boolean {
  if (!row) return false;
  return Boolean(row.flat_rate) || Boolean(row.individual_billing);
}

/** Effective share as a percentage; 100 when unset, 0 with a billing mode. */
export function effectiveWorkTimePercentage(row?: WorkTimeBillingRow | null): number {
  if (!row) return 100;
  if (hasBillingModeOverride(row)) return 0;
  const raw = row.work_time_percentage;
  const parsed = typeof raw === 'string' ? Number.parseFloat(raw) : raw;
  return Number.isFinite(parsed as number) ? (parsed as number) : 100;
}

/** The same value as a factor (0…1). */
export function effectiveWorkTimeFactor(row?: WorkTimeBillingRow | null): number {
  return effectiveWorkTimePercentage(row) / 100;
}
