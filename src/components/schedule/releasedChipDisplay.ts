/**
 * Display helpers for a Springerpool assignment a ward took over.
 *
 * On the pool planner's board the chip stays in its pool row (colour marks it
 * as accepted/planned). Hovering it answers "where did the ward put him?" —
 * the Dienst and the station come from the server-enriched row.
 *
 * @module components/schedule/releasedChipDisplay
 */

export interface ReleasedChipFields {
  released?: boolean;
  released_tenant_name?: string | null;
  released_position?: string | null;
}

/** "Dienst · Station" (whichever parts are known), or null. */
export function releasedDestinationLabel(
  assignment: ReleasedChipFields | null | undefined,
): string | null {
  const station = assignment?.released_tenant_name?.trim();
  const dienst = assignment?.released_position?.trim();
  if (station && dienst) return `${dienst} · ${station}`;
  return dienst || station || null;
}

/**
 * Tooltip part for a released chip: where the ward scheduled the Springer, or
 * the generic "von der Station übernommen" when the destination is unknown.
 * Null for normal (non-released) chips.
 */
export function releasedChipTitlePart(
  assignment: ReleasedChipFields | null | undefined,
): string | null {
  if (!assignment?.released) return null;
  const destination = releasedDestinationLabel(assignment);
  return destination ? `übernommen: ${destination}` : 'von der Station übernommen';
}
