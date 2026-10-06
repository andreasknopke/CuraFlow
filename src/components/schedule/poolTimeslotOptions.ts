import { formatTimeslotTimeRange, parseTimeToMinutes } from './scheduleBoardHelpers';

/** Sentinel option id for the free "Individuell" time window in the pool dialog. */
export const CUSTOM_TIMESLOT_OPTION_ID = '__custom__';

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
  isCustomOption?: boolean;
}

/**
 * Build the Zeitfenster options for a Springerpool rotation: one entry per
 * configured rotation_timeslot (Früh/Mittel/…) plus a trailing "Individuell"
 * entry that lets the planner define a free window for this employee.
 *
 * slotStart/EndMinutes drive the dialog's default and its input bounds.
 */
export const buildPoolTimeslotOptions = (timeslots: RotationTimeslotLike[] = []): PoolTimeslotOption[] => {
  const options: PoolTimeslotOption[] = timeslots.map((ts) => {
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
      canCustomize: false,
      customBreakMinutes: 0,
    };
  });

  // "Individuell" spans the whole day (0:00–24:00) so the planner is not
  // clamped to a slot's own range. Defaults follow the first real slot.
  const firstOption = options[0];
  options.push({
    id: CUSTOM_TIMESLOT_OPTION_ID,
    label: 'Individuell',
    isCustomOption: true,
    timeRange: null,
    slotStartMinutes: 0,
    slotEndMinutes: 24 * 60,
    effectiveStartMinutes: firstOption?.effectiveStartMinutes ?? 7 * 60,
    effectiveEndMinutes: firstOption?.effectiveEndMinutes ?? (15 * 60 + 30),
    canCustomize: true,
    customBreakMinutes: 0,
  });

  return options;
};
