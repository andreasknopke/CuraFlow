/**
 * CuraFlow — Dienstbesetzung: which roles a Dienst accepts.
 *
 * A Dienst that has no qualification requirements of its own falls back to the
 * team-role capability ("kann Vordergrunddienst" / "kann Hintergrunddienst").
 * That fallback must *narrow* the employee picker, never empty it.
 *
 * The two lists come from different imports: `Doctor.role` is often written by
 * the central staff import, while the capability list is built from the
 * tenant's `TeamRole` rows. When the names diverge the intersection is empty —
 * and an empty picker gives the planner no way to book the Dienst at all, and
 * no signal about what to fix. So a list that matches nobody counts as "not
 * configured" (the same "keep them as fallback" rule the preferred/discouraged
 * qualification filters already follow).
 *
 * @module utils/serviceStaffingCandidates
 */

/** Anything with a role name — a `Doctor` satisfies this. */
export interface DutyRoleCandidate {
  role: string;
}

/**
 * Narrows candidates to the roles a Dienst allows.
 *
 * - `undefined` / `null` / empty list → no restriction, everyone is returned.
 * - at least one candidate matches → only the matching candidates.
 * - nobody matches → everyone again (configuration gap, not a statement that
 *   nobody may work the Dienst).
 *
 * The input order is preserved, so downstream sorting keeps working.
 */
export function filterByDutyRoles<T extends DutyRoleCandidate>(
  doctors: readonly T[],
  dutyRoles: readonly string[] | null | undefined,
): T[] {
  if (!dutyRoles || dutyRoles.length === 0) return [...doctors];

  const allowed = new Set(dutyRoles);
  const matching = doctors.filter((doctor) => allowed.has(doctor.role));

  return matching.length > 0 ? matching : [...doctors];
}
