/**
 * Cost-center filtering for the master employee list.
 * Kept as a pure function so it can be unit-tested independently.
 */

export interface CostCenterFilterable {
  cost_center?: string | null;
}

/**
 * Return only employees whose cost center code is included in `selectedCodes`.
 * Employees without a cost center are excluded when a filter is active.
 * When `selectedCodes` is empty, the list is returned unchanged.
 */
export function filterByCostCenters<T extends CostCenterFilterable>(
  list: T[],
  selectedCodes: string[],
): T[] {
  if (selectedCodes.length === 0) return list;
  return list.filter(
    (item) => item.cost_center != null && selectedCodes.includes(item.cost_center.trim()),
  );
}
