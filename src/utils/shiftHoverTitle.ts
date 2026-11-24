/**
 * CuraFlow — Hover text for a planned entry.
 *
 * A chip has room for one thing only: the person (Wochenplan,
 * Dienstbesetzung) or the service (Mitarbeiterplan), plus at most a compact
 * time. Everything else lives in the hover text, so a planner can identify an
 * entry without opening it:
 *
 *   RFr · Früh · 7-14
 *
 * In the Mitarbeiterplan the chip *is* the service, so the full name joins the
 * Kürzel there:
 *
 *   Röntgen Früh (RFr) · Früh · 7-14
 *
 * Absences are the exception: their code (U, K, F, …) is already the chip and
 * carries no additional meaning, so the hover shows the full name alone.
 *
 * @module utils/shiftHoverTitle
 */

import { isAbsencePosition } from './shiftAbbreviation';

export interface ShiftHoverTitleInput {
  /** Full service name (the workplace name), e.g. "Röntgen Früh". */
  position?: string | null;
  /** Short label of that service, e.g. "RFr". */
  abbreviation?: string | null;
  /** Name of the chosen Zeitfenster, e.g. "Früh". */
  timeslotLabel?: string | null;
  /** Working time, compact, e.g. "7-14". */
  timeRange?: string | null;
}

export interface ShiftHoverTitleOptions {
  /**
   * Set when the chip represents the service itself (Mitarbeiterplan). The
   * Wochenplan and Dienstbesetzung show a person, so the name would duplicate
   * the row header there.
   */
  includeFullName?: boolean;
}

/** Trims a value and treats the derivation's "no name" placeholder as absent. */
const clean = (value: string | null | undefined): string => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed === '?' ? '' : trimmed;
};

/**
 * Builds the hover line for one entry. Missing parts are dropped instead of
 * leaving separators behind; an entry without any information yields `''`.
 */
export function buildShiftHoverTitle(
  input: ShiftHoverTitleInput,
  { includeFullName = false }: ShiftHoverTitleOptions = {},
): string {
  const position = clean(input.position);
  const abbreviation = clean(input.abbreviation);
  const timeslotLabel = clean(input.timeslotLabel);
  const timeRange = clean(input.timeRange);

  // An absence code explains nothing the chip does not already say.
  const qualified = abbreviation && abbreviation !== position
    ? `${position} (${abbreviation})`
    : '';
  const head = isAbsencePosition(position)
    ? position
    : includeFullName
      ? (qualified || position || abbreviation)
      : (abbreviation || position);

  return [head, timeslotLabel, timeRange].filter(Boolean).join(' · ');
}
