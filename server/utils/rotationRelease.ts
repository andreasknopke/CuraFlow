import type { Pool } from 'mysql2/promise';

/**
 * Release / return of a Springer in the shared pool.
 *
 * The pool is a **shared availability container** between the Springerpool
 * tenant and the receiving ward tenant. Once the ward schedules the Springer in
 * one of its own Dienste, he must no longer be offered on the pool side — but
 * the assignment row is kept (soft release) so that deleting that Dienst entry
 * can put him back into the pool.
 *
 * A released assignment is invisible until `returnReleasedPoolAssignment`
 * clears the release.
 */

/** Mark an assignment as taken out of the shared pool by a ward. */
export async function releasePoolAssignment(
  masterDb: Pool,
  assignmentId: string,
  tenantId: string | null
): Promise<number> {
  const [result] = await masterDb.execute(
    `UPDATE rotation_assignment
        SET released_at = CURRENT_TIMESTAMP(3), released_tenant_id = ?
      WHERE id = ? AND released_at IS NULL`,
    [tenantId, assignmentId]
  ) as [any, unknown];
  return Number(result?.affectedRows ?? 0);
}

/**
 * Put a Springer back into the pool because the ward removed its Dienst entry.
 *
 * Matches on the employee and date the ward scheduled him for, restricted to
 * assignments that this tenant released. Returns the number of assignments
 * returned (0 when the deleted shift had nothing to do with the pool).
 */
export async function returnReleasedPoolAssignment(
  masterDb: Pool,
  { tenantId, employeeId, date }: { tenantId: string | null; employeeId: string | null; date: string | null }
): Promise<number> {
  if (!tenantId || !employeeId || !date) return 0;

  const [result] = await masterDb.execute(
    `UPDATE rotation_assignment
        SET released_at = NULL, released_tenant_id = NULL
      WHERE released_tenant_id = ?
        AND employee_id = ?
        AND date = ?
        AND released_at IS NOT NULL`,
    [tenantId, employeeId, date]
  ) as [any, unknown];
  return Number(result?.affectedRows ?? 0);
}
