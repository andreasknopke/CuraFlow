/**
 * Absence-assignment conflict reconciliation.
 *
 * The nightly Tisoware import writes central absences (illness, vacation, …)
 * into the master database only. It never touches tenant shift assignments, so
 * an employee who is marked sick centrally but already placed in a workplace
 * shows up as "sick AND assigned" in the scheduler — the frontend validation
 * rules never run during the backend-side sync.
 *
 * This route exposes a read-only scan of those conflicts for the current
 * tenant. The frontend presents them one-by-one after login so an admin can
 * remove the conflicting assignment (or skip it for now).
 */
import type { Pool } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';
import express from 'express';
import { authMiddleware } from './auth.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { db } from '../index.js';
import { scanAbsenceAssignmentConflicts } from '../utils/absenceAssignmentConflicts.js';

interface CuraRequest extends Request {
  db?: Pool;
  dbToken?: string;
  /** False when tenantDbMiddleware fell back to the master pool. */
  isCustomDb?: boolean;
  user?: {
    sub?: string;
    email?: string;
    role?: string;
  };
}

const router = express.Router();

router.use(authMiddleware);

/**
 * GET /api/absence-conflicts
 *
 * Returns hard absence/assignment conflicts for the current tenant, from today
 * onwards. Resolving a conflict means deleting the tenant ShiftEntry, so access
 * is gated on the same `can_edit_schedule` permission the delete path enforces.
 */
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as CuraRequest;
  try {
    // The scan reads tenant tables (Doctor, Workplace, ShiftEntry). Without a
    // tenant token tenantDbMiddleware leaves the master pool on the request, so
    // the scan would hit tables that only exist per tenant and fail with a SQL
    // error - which the client reports as a database problem. Deny instead.
    if (!curaReq.db || !curaReq.isCustomDb) {
      res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
      return;
    }

    // Authoritative check: role/is_active from the DB row, not the JWT.
    // Fail-closed, mirroring the ShiftEntry delete guard in atomic.ts.
    let allowed = false;
    try {
      allowed = (await checkAdminPermission(db, curaReq.user?.sub as string, 'can_edit_schedule')).allowed;
    } catch {
      allowed = false;
    }
    if (!allowed) {
      res.status(403).json({ error: 'Ihnen fehlt die Berechtigung für diese Aktion', missingPermission: 'can_edit_schedule' });
      return;
    }

    const conflicts = await scanAbsenceAssignmentConflicts(curaReq.db, db);
    res.json({ data: conflicts });
  } catch (err) {
    next(err);
  }
});

export default router;
