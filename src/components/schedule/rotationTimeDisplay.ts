/**
 * Time display for Springerpool rotation chips.
 *
 * An assignment normally shows its slot's window. When the planner adjusted the
 * window for one employee (see the Zeitfenster dialog), the chip shows that
 * deviation and must be flagged so it stands out in the weekly schedule.
 */

export interface RotationTimeslotLike {
  start_time?: unknown;
  end_time?: unknown;
}

export interface RotationAssignmentLike {
  start_time?: unknown;
  end_time?: unknown;
}

export interface RotationTimeDisplay {
  /** What the chip renders, or null when there is nothing to show. */
  label: string | null;
  /** The slot's own window — the reference for "is this a deviation?". */
  standardLabel: string | null;
  /** True when the shown window differs from the slot's window. */
  isDeviation: boolean;
}

/** 'HH:MM' / 'HH:MM:SS' → compact form ('7' for a full hour, else '7:30'). */
export const formatRotationTime = (timeValue: unknown): string | null => {
  if (!timeValue) return null;
  const parts = String(timeValue).split(':');
  if (parts.length < 2) return null;
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1], 10);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return minutes === 0 ? `${hours}` : `${hours}:${String(minutes).padStart(2, '0')}`;
};

const formatRange = (start: string | null, end: string | null): string | null =>
  start && end ? `${start}–${end}` : null;

/**
 * Resolve what a rotation chip shows and whether it deviates from the slot.
 *
 * @param assignment the rotation_assignment (carries the optional override)
 * @param timeslot the referenced rotation_timeslot, or null when there is none
 */
export const getRotationTimeDisplay = (
  assignment: RotationAssignmentLike | null | undefined,
  timeslot: RotationTimeslotLike | null | undefined,
): RotationTimeDisplay => {
  const standardLabel = timeslot
    ? formatRange(formatRotationTime(timeslot.start_time), formatRotationTime(timeslot.end_time))
    : null;
  const overrideLabel = formatRange(
    formatRotationTime(assignment?.start_time),
    formatRotationTime(assignment?.end_time),
  );

  if (!overrideLabel) {
    return { label: standardLabel, standardLabel, isDeviation: false };
  }

  // Without a slot there is nothing to deviate from — show the window as-is.
  if (!standardLabel) {
    return { label: overrideLabel, standardLabel: null, isDeviation: false };
  }

  // A stored window equal to the slot's own times is not a deviation.
  if (overrideLabel === standardLabel) {
    return { label: standardLabel, standardLabel, isDeviation: false };
  }

  return { label: overrideLabel, standardLabel, isDeviation: true };
};
