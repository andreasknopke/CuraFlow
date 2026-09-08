/**
 * Doctor name/initials conflict detection (Phase 2, PR 2.4; registry migration
 * in PR 2.9).
 *
 * The Doctor CRUD itself runs through the entity registry (default adapter +
 * a conflict-handling wrapper in dbProxy). What stays HERE is the one piece
 * the generic dispatch cannot express: the name/initials uniqueness pre-check
 * and the ER_DUP_ENTRY race fallback, both answering with a 409 and a German
 * error message plus the offending `field`.
 *
 * Out of scope (different layer): the ~30 direct-SQL sites on Doctor in
 * staff.js / master.js / schedule.js / centralAbsences.js / groups.js — those
 * are `central_employee_id` link management (master-DB coordination) and read
 * projections, not tenant Doctor CRUD. `loadDoctorLink` stays in dbProxy (it
 * serves the ShiftEntry central-absence router).
 */

import type { Pool, RowDataPacket } from 'mysql2/promise';

type SqlRow = Record<string, unknown>;

interface DoctorConflictRow extends RowDataPacket {
  id: string;
  name: string;
  initials: string;
}

interface DoctorConflict {
  status: number;
  payload: {
    error: string;
    field: string;
  };
}

// ─── Conflict detection (moved verbatim from dbProxy.js) ────────────────────

/**
 * Find Doctor rows conflicting on name or initials.
 */
export const findDoctorConflicts = async (
  dbPool: Pool,
  data: SqlRow,
  excludeId: string | null = null
): Promise<{ nameConflict: DoctorConflictRow | null; initialsConflict: DoctorConflictRow | null } | null> => {
  const name = typeof data?.name === 'string' ? data.name.trim() : '';
  const initials = typeof data?.initials === 'string' ? data.initials.trim() : '';

  if (!name && !initials) {
    return null;
  }

  const conditions: string[] = [];
  const params: string[] = [];

  if (name) {
    conditions.push('name = ?');
    params.push(name);
  }

  if (initials) {
    conditions.push('initials = ?');
    params.push(initials);
  }

  let sql = `SELECT id, name, initials FROM Doctor WHERE (${conditions.join(' OR ')})`;
  if (excludeId) {
    sql += ' AND id != ?';
    params.push(excludeId);
  }
  sql += ' LIMIT 20';

  const [rows] = await dbPool.execute<DoctorConflictRow[]>(sql, params);
  const nameConflict = name ? rows.find((row) => row.name === name) || null : null;
  const initialsConflict = initials ? rows.find((row) => row.initials === initials) || null : null;

  return {
    nameConflict,
    initialsConflict,
  };
};

/**
 * Build a 409 conflict response if name/initials collide, else null.
 */
export const buildDoctorConflictResponse = async (
  dbPool: Pool,
  data: SqlRow,
  excludeId: string | null = null
): Promise<DoctorConflict | null> => {
  const conflicts = await findDoctorConflicts(dbPool, data, excludeId);
  if (!conflicts) {
    return null;
  }

  if (conflicts.nameConflict) {
    return {
      status: 409,
      payload: {
        error: `Ein Mitarbeiter mit dem Namen "${String(data.name).trim()}" existiert bereits. Bitte wählen Sie einen anderen Namen.`,
        field: 'name'
      }
    };
  }

  if (conflicts.initialsConflict) {
    return {
      status: 409,
      payload: {
        error: `Das Kürzel "${String(data.initials).trim()}" wird bereits verwendet. Bitte wählen Sie ein anderes Kürzel.`,
        field: 'initials'
      }
    };
  }

  return null;
};
