import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { authMiddleware } from './auth.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { db } from '../index.js';
import {
  getMinimumReleaseStatus,
  getPlanRelease,
  getPlanReleases,
  listPlanReleaseChanges,
  resolvePlanReleaseActorNames,
  savePlanRelease,
  setMinimumReleaseStatus,
  type PlanReleaseActor,
} from '../utils/planReleaseService.js';
import { logPlanChange } from '../utils/auditEvents.js';
import type { PlanType } from '../utils/planRelease.js';

interface PlanReleaseRequest extends Request {
  db?: Pool;
  isCustomDb?: boolean;
  user?: { sub?: string; email?: string; role?: string };
}

const router = express.Router();
router.use(authMiddleware);

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const planTypeSchema = z.enum(['schedule', 'service_staffing']);
const statusSchema = z.enum(['draft', 'review', 'released']);
const releaseSchema = z.object({
  planType: planTypeSchema,
  period: z.enum(['day', 'week', 'month']),
  startDate: dateSchema,
  endDate: dateSchema,
  status: statusSchema,
}).strict();
const minimumStatusSchema = z.object({ status: statusSchema }).strict();

function actor(req: PlanReleaseRequest): PlanReleaseActor {
  return { id: req.user?.sub, email: req.user?.email };
}

async function authorize(req: PlanReleaseRequest, res: Response, readOnly = false): Promise<{ pool: Pool; canManage: boolean } | null> {
  if (!req.db || !req.isCustomDb) {
    res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
    return null;
  }
  if (!req.user?.sub) {
    res.status(401).json({ error: 'Nicht autorisiert' });
    return null;
  }
  const permission = await checkAdminPermission(db, req.user.sub, 'can_release_plans');
  if (!permission.allowed && !readOnly) {
    res.status(permission.reason === 'error' ? 500 : 403).json({
      error: 'Ihnen fehlt die Berechtigung für diese Aktion',
      missingPermission: 'can_release_plans',
    });
    return null;
  }
  return { pool: req.db, canManage: permission.allowed };
}

function validRange(startDate: string, endDate: string): boolean {
  return startDate <= endDate;
}

router.get('/:planType/:startDate/:endDate', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanReleaseRequest;
  try {
    const context = await authorize(curaReq, res, true);
    if (!context) return;
    const tenantDb = context.pool;
    const parsed = z.object({
      planType: planTypeSchema,
      startDate: dateSchema,
      endDate: dateSchema,
    }).safeParse({ ...req.params });
    if (!parsed.success || !validRange(parsed.data.startDate, parsed.data.endDate)) {
      res.status(422).json({ error: 'Ungültiger Plan oder Zeitraum' });
      return;
    }
    const { planType, startDate, endDate } = parsed.data;
    const [releases, minimumStatus] = await Promise.all([
      getPlanReleases(tenantDb, startDate, endDate, planType),
      getMinimumReleaseStatus(tenantDb),
    ]);
    const storedChanges = await listPlanReleaseChanges(tenantDb, startDate, endDate, planType);
    const changes = await resolvePlanReleaseActorNames(db, storedChanges);
    res.json({ data: { releases, minimumStatus, changes } });
  } catch (error) {
    next(error);
  }
});

router.get('/minimum-status', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanReleaseRequest;
  try {
    const context = await authorize(curaReq, res, true);
    if (!context) return;
    const status = await getMinimumReleaseStatus(context.pool);
    res.json({ data: status });
  } catch (error) {
    next(error);
  }
});

router.get('/:planType/:date', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanReleaseRequest;
  try {
    const context = await authorize(curaReq, res, true);
    if (!context) return;
    const tenantDb = context.pool;
    const parsed = z.object({ planType: planTypeSchema, date: dateSchema }).safeParse(req.params);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültiger Plan oder Datum' });
      return;
    }
    const release = await getPlanRelease(tenantDb, parsed.data.date, parsed.data.planType as PlanType);
    res.json({ data: release });
  } catch (error) {
    next(error);
  }
});

router.put('/:planType/:startDate/:endDate', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanReleaseRequest;
  try {
    const context = await authorize(curaReq, res);
    if (!context) return;
    const tenantDb = context.pool;
    const parsed = releaseSchema.safeParse({ ...req.body, ...req.params });
    if (!parsed.success || !validRange(parsed.data.startDate, parsed.data.endDate)) {
      res.status(422).json({ error: 'Ungültige Planfreigabe' });
      return;
    }
    const input = parsed.data;
    await savePlanRelease(tenantDb, input, actor(curaReq));
    await logPlanChange(tenantDb, {
      actorId: curaReq.user?.sub ?? 'system',
      source: 'Planfreigabe',
      objectType: input.planType,
      objectId: `${input.startDate}/${input.endDate}`,
      action: 'updated',
      summary: `${input.period}: ${input.status}`,
      details: { plan_type: input.planType, period: input.period, status: input.status },
    });
    res.json({ data: input });
  } catch (error) {
    next(error);
  }
});

router.put('/minimum-status', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanReleaseRequest;
  try {
    const context = await authorize(curaReq, res);
    if (!context) return;
    const tenantDb = context.pool;
    const parsed = minimumStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültiger Mindeststatus' });
      return;
    }
    await setMinimumReleaseStatus(tenantDb, parsed.data.status, actor(curaReq));
    await logPlanChange(tenantDb, {
      actorId: curaReq.user?.sub ?? 'system',
      source: 'Planfreigabe',
      objectType: 'minimum_status',
      objectId: parsed.data.status,
      action: 'updated',
      summary: `Mindeststatus: ${parsed.data.status}`,
    });
    res.json({ data: parsed.data });
  } catch (error) {
    next(error);
  }
});

export default router;
