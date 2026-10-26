import { formatTimeslotTimeRange, parseTimeToMinutes } from './scheduleBoardHelpers';

/** A rotation_timeslot as returned by GET /api/rotations/visible-rotations. */
export interface RotationTimeslotLike {
  id: string;
  label: string;
  start_time: string;
  end_time: string;
}

/** Option shape consumed by the shared Zeitfenster selection dialog. */
export interface PoolTimeslotOption {
  id: string;
  label: string;
  start_time?: string;
  end_time?: string;
  timeRange: string | null;
  slotStartMinutes: number | null;
  slotEndMinutes: number | null;
  effectiveStartMinutes: number | null;
  effectiveEndMinutes: number | null;
  canCustomize: boolean;
  customBreakMinutes: number;
  /** Forward compatible: TimeslotDialogOption accepts arbitrary extra fields. */
  [key: string]: unknown;
}

/**
 * Build the Zeitfenster options for a Springerpool rotation from its
 * configured rotation_timeslots (Früh/Mittel/Nacht…).
 *
 * Every option is customizable: the planner applies the slot as-is, or
 * adjusts its start/end for this one employee (e.g. Früh 07:00–14:00 → 08:00–15:00).
 * The slot reference is kept even when adjusted, so the assignment still
 * fulfils a ward demand for that slot.
 */
export const buildPoolTimeslotOptions = (timeslots: RotationTimeslotLike[] = []): PoolTimeslotOption[] => {
  return timeslots.map((ts) => {
    const rawStart = parseTimeToMinutes(ts.start_time);
    let rawEnd = parseTimeToMinutes(ts.end_time);
    // Overnight slots (e.g. Nacht 23:00–07:00) end on the next day.
    if (rawStart !== null && rawEnd !== null && rawEnd <= rawStart) {
      rawEnd += 24 * 60;
    }
    return {
      id: ts.id,
      label: ts.label,
      start_time: ts.start_time,
      end_time: ts.end_time,
      timeRange: formatTimeslotTimeRange(ts.start_time, ts.end_time),
      slotStartMinutes: rawStart,
      slotEndMinutes: rawEnd,
      effectiveStartMinutes: rawStart,
      effectiveEndMinutes: rawEnd,
      canCustomize: true,
      customBreakMinutes: 0,
    };
  });
};
