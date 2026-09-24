/**
 * Shared helpers for the read-only absence-request flow in the
 * Abwesenheiten planner.
 *
 * Read-only users (non-admins with a linked employee) cannot edit the plan
 * directly; they submit AbsenceRequests that an admin approves. They may
 * withdraw their own requests while they are still `pending` or `rejected` —
 * `approved` requests have already become a real absence and are admin-only.
 */

/** Positions a read-only user may request (mirrors the server allow-list). */
export const READ_ONLY_ABSENCE_POSITIONS = ['Urlaub', 'Frei', 'Dienstreise'] as const;

/** Statuses a read-only user is allowed to withdraw. */
const WITHDRAWABLE_STATUSES = new Set(['pending', 'rejected']);

export interface WithdrawableRequestLike {
  id: string;
  date: string;
  position: string;
  status: string;
}

/**
 * Returns the requests from `requests` that fall on any of `dates` and that a
 * read-only user may withdraw (`pending` or `rejected`). Request order is
 * preserved and duplicates in `dates` are ignored.
 */
export function findWithdrawableRequests<T extends WithdrawableRequestLike>(
  requests: readonly T[],
  dates: readonly string[],
): T[] {
  if (dates.length === 0) return [];
  const dateSet = new Set(dates);
  return requests.filter(
    (request) => dateSet.has(request.date) && WITHDRAWABLE_STATUSES.has(request.status),
  );
}
