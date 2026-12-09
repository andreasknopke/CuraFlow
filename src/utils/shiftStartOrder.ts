/**
 * CuraFlow — Chip order inside one Dienst/Rotation cell.
 *
 * A cell can hold several employees (a Dienst with `allows_multiple`, a
 * rotation, a demo). Which order they appear in matters: the day runs from the
 * Frühschicht through the Spätschicht to the Nachtschicht, so the chips follow
 * the start of the shift they represent.
 *
 * The start time is resolved by the caller — the entry's own `start_time`
 * wins, otherwise the Zeitfenster's start, otherwise the workplace default.
 * Every view resolves it the way that view displays the time, so the hover
 * text, the chip label and the order never disagree.
 *
 * Entries without a resolvable start keep the planner's own order (`order`,
 * written by an in-cell drag) and sort after the timed ones.
 *
 * The planner can override the day order by dragging a chip inside its cell:
 * that writes `order_manual` on the entries of the cell, and from then on the
 * cell follows `order`. Resetting the order clears the flag again. Use
 * `orderCellShifts` for rendering and `isManualCellOrder` to show the hand
 * badge.
 *
 * @module utils/shiftStartOrder
 */

/** The fields the comparator reads. */
export interface ShiftStartOrderEntry {
  /** Own start of the entry (`HH:MM` / `HH:MM:SS`). */
  start_time?: string | null;
  /** Manual in-cell order; the tie-break between equal start times. */
  order?: number | null;
  /**
   * The planner set this cell's chip order by hand. Stored on the entry so
   * every view and every planner sees the same override.
   */
  order_manual?: boolean | number | null;
}

/** Resolves the effective start of one entry; `null` when unknown. */
export type ShiftStartResolver<T> = (shift: T) => string | null | undefined;

/** Minutes since midnight for a `HH:MM[:SS]` value, or `null`. */
export function shiftStartMinutes(value?: string | null): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Früh → Spät → Nacht: sorts copies of `shifts` by their start time.
 *
 * Same start (or no start at all) falls back to `order`, so a planner's
 * in-cell drag still decides between two entries that begin together.
 */
export function sortShiftsByStartTime<T extends ShiftStartOrderEntry>(
  shifts: readonly T[],
  startTimeOf: ShiftStartResolver<T>,
): T[] {
  return [...shifts].sort((a, b) => {
    const aStart = shiftStartMinutes(startTimeOf(a));
    const bStart = shiftStartMinutes(startTimeOf(b));

    if (aStart !== null && bStart !== null && aStart !== bStart) return aStart - bStart;
    // An entry without a time cannot be placed in the day; keep it at the end.
    if (aStart !== null && bStart === null) return -1;
    if (aStart === null && bStart !== null) return 1;

    return (a.order ?? 0) - (b.order ?? 0);
  });
}

/** The planner's own order, ignoring the clock. */
export function sortShiftsByManualOrder<T extends ShiftStartOrderEntry>(shifts: readonly T[]): T[] {
  return [...shifts].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * Has the planner overridden the day order of this cell?
 *
 * Read from the stored flag, never derived: a cell filled from the late shift
 * backwards has an `order` that contradicts the clock without anyone having
 * dragged anything.
 */
export function isManualCellOrder(shifts: readonly ShiftStartOrderEntry[]): boolean {
  return shifts.some((shift) => Boolean(shift.order_manual));
}

/**
 * Do the entries of one cell span more than one effective start?
 *
 * The hand badge only makes sense when the clock could order the chips: if
 * every entry resolves to the same start — or none resolves — the day order
 * falls back to `order` anyway, so the manual override is invisible and the
 * badge would be noise.
 *
 * Without a resolver the starts cannot be compared, so the answer is `true`
 * (the badge keeps showing, as before).
 */
export function hasDifferingStarts<T extends ShiftStartOrderEntry>(
  shifts: readonly T[],
  startTimeOf?: ShiftStartResolver<T> | null,
): boolean {
  if (!startTimeOf) return true;
  if (shifts.length <= 1) return false;

  const first = shiftStartMinutes(startTimeOf(shifts[0]));
  return shifts.some((shift) => shiftStartMinutes(startTimeOf(shift)) !== first);
}

/**
 * Display order of one cell: the planner's override when set, otherwise the
 * course of the day. Every view uses this, so a manual order set in the
 * Wochenplan shows up identically in the Dienstbesetzung and on mobile.
 */
export function orderCellShifts<T extends ShiftStartOrderEntry>(
  shifts: readonly T[],
  startTimeOf?: ShiftStartResolver<T> | null,
): T[] {
  if (!startTimeOf || isManualCellOrder(shifts)) return sortShiftsByManualOrder(shifts);
  return sortShiftsByStartTime(shifts, startTimeOf);
}
