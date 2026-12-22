/**
 * Rotation mirror mode (Spiegelmodus) — sync endpoint.
 *
 * Materializes the training-rotation workplaces into the scheduler as
 * `ShiftEntry` rows flagged `rotation_mirror = 1` (see
 * server/utils/rotationMirror.ts). The primary triggers are server-side
 * (rotation changes, absence writes); this endpoint is the manual / safety-net
 * trigger the plan views call to correct any drift.
 */
import type { Pool } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';
import express from 'express';
import { z } from 'zod';
import { authMiddleware } from './auth.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { db } from '../index.js';
import { buildRealtimeScope } from '../utils/realtime.js';
import { defaultMirrorWindow, syncTrainingRotationMirror } from '../utils/rotationMirror.js';

interface CuraRequest extends Request {
  db?: Pool;
  dbToken?: string;
  isCustomDb?: boolean;
  user?: {
    sub?: string;
    email?: string;
    role?: string;
  };
}

const router = express.Router();

router.use(authMiddleware);

const syncSchema = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  doctorId: z.string().min(1).max(255).optional(),
});

/** Upper bound for one sync request (three years) so a client cannot force an unbounded reconcile. */
const MAX_SYNC_WINDOW_DAYS = 1096;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

async function canEditSchedule(userId: string | undefined): Promise<boolean> {
  try {
    return (await checkAdminPermission(db, userId as string, 'can_edit_schedule')).allowed;
  } catch (error) {
    console.error(
      '[rotationMirror] ' +
        JSON.stringify({
          context: 'canEditSchedule',
          userId: userId ?? null,
          message: (error as Error).message,
        }),
    );
    return false;
  }
}

function validateWindow(dateFrom: string, dateTo: string): string | null {
  const from = Date.parse(`${dateFrom}T00:00:00.000Z`);
  const to = Date.parse(`${dateTo}T00:00:00.000Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return 'Ungültiges Datum';
  if (from > to) return 'dateFrom darf nicht nach dateTo liegen';
  if ((to - from) / MS_PER_DAY + 1 > MAX_SYNC_WINDOW_DAYS) {
    return `Der Zeitraum darf höchstens ${MAX_SYNC_WINDOW_DAYS} Tage umfassen`;
  }
  return null;
}

/**
 * POST /api/rotation-mirror/sync
 *
 * Reconciles the materialized mirror rows for a window. Idempotent. Gated on
 * `can_edit_schedule` because it writes ShiftEntry rows.
 */
router.post('/sync', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as CuraRequest;
  try {
    if (!curaReq.db || !curaReq.isCustomDb) {
      res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
      return;
    }

    if (!(await canEditSchedule(curaReq.user?.sub))) {
      res.status(403).json({ error: 'Keine Berechtigung zum Bearbeiten des Dienstplans.' });
      return;
    }

    const parsed = syncSchema.safeParse(curaReq.body ?? {});
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültige Parameter', details: parsed.error.flatten() });
      return;
    }

    const defaults = defaultMirrorWindow();
    const dateFrom = parsed.data.dateFrom ?? defaults.dateFrom;
    const dateTo = parsed.data.dateTo ?? defaults.dateTo;
    const windowError = validateWindow(dateFrom, dateTo);
    if (windowError) {
      res.status(422).json({ error: windowError });
      return;
    }

    const result = await syncTrainingRotationMirror({
      tenantDb: curaReq.db,
      masterDb: db,
      actor: { id: curaReq.user?.sub, email: curaReq.user?.email },
      dateFrom,
      dateTo,
      doctorId: parsed.data.doctorId,
      realtimeScope: buildRealtimeScope(curaReq.dbToken),
    });

    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
