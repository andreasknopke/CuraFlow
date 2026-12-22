import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { authMiddleware } from './auth.js';
import { db } from '../index.js';
import { loadScheduleVisibility } from '../utils/permissions.js';
import {
  filterEntriesByPlanType,
  filterVisiblePlanEntries,
  getMinimumReleaseStatus,
  getPlanReleases,
  recordReleasedPlanChanges,
} from '../utils/planReleaseService.js';
import { listShiftEntriesWithCentralAbsences } from '../utils/centralAbsences.js';
import type { PlanType, PlanReleaseRecord } from '../utils/planRelease.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { dispatchEntityAction, type EntityAction, type EntityContext } from '../repos/registry.js';
import { registerAllEntityDescriptors } from '../repos/entityDescriptors.js';
import { buildRealtimeScope } from '../utils/realtime.js';

registerAllEntityDescriptors();

interface PlanEntriesRequest extends Request {
  db?: Pool;
  dbToken?: string;
  isCustomDb?: boolean;
  user?: { sub?: string; email?: string; role?: string };
}

function planEntityContext(req: PlanEntriesRequest, action: EntityAction): EntityContext {
  const realtimeHeader = req.headers['x-realtime-client-id'];
  return {
    tableName: 'ShiftEntry',
    action,
    dbPool: req.db!,
    masterDb: db,
    isTenantDb: true,
    dbToken: req.dbToken,
    cacheKey: req.dbToken || 'plan-entry',
    scope: buildRealtimeScope(req.dbToken),
    actor: { id: req.user?.sub, email: req.user?.email || 'system' },
    userEmail: req.user?.email,
    originClientId: typeof realtimeHeader === 'string' ? realtimeHeader : undefined,
    id: typeof req.params.id === 'string' ? req.params.id : undefined,
  };
}

async function writePlanEntry(
  req: PlanEntriesRequest,
  action: Extract<EntityAction, 'get' | 'create' | 'update' | 'delete'>,
  data?: Record<string, unknown>,
): Promise<unknown> {
  return dispatchEntityAction({ ...planEntityContext(req, action), data });
}

async function writePlanBulk(
  req: PlanEntriesRequest,
  action: Extract<EntityAction, 'bulkCreate' | 'bulkDelete'>,
  values: Array<Record<string, unknown>> | string[],
): Promise<unknown> {
  const context = planEntityContext(req, action);
  if (action === 'bulkCreate') context.bulkData = values as Array<Record<string, unknown>>;
  else context.bulkIds = values as string[];
  return dispatchEntityAction(context);
}

const router = express.Router();
router.use(authMiddleware);

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const rangeSchema = z.object({
  planType: z.enum(['schedule', 'service_staffing']),
  startDate: dateSchema,
  endDate: dateSchema,
  limit: z.coerce.number().int().min(1).max(5000).optional(),
}).strict();

async function tenantContext(req: PlanEntriesRequest, res: Response): Promise<{ pool: Pool; planType: PlanType } | null> {
  if (!req.db || !req.isCustomDb) {
    res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
    return null;
  }
  if (!req.user?.sub) {
    res.status(401).json({ error: 'Nicht autorisiert' });
    return null;
  }
  return { pool: req.db, planType: 'schedule' };
}

router.get('/:planType', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    const context = await tenantContext(curaReq, res);
    if (!context) return;
    const parsed = rangeSchema.safeParse({ ...req.query, planType: req.params.planType });
    if (!parsed.success || parsed.data.startDate > parsed.data.endDate) {
      res.status(422).json({ error: 'Ungültiger Plan oder Zeitraum' });
      return;
    }
    const { planType, startDate, endDate } = parsed.data;
    const user = curaReq.user!;
    const visibility = await loadScheduleVisibility(db, user.sub!);
    const isAdmin = visibility.isAdmin === true;
    const filters: Record<string, unknown> = {
      date: { $gte: startDate, $lte: endDate },
      ...(!isAdmin && !visibility.allowed ? { doctor_id: visibility.doctorId || '__no_schedule_scope__' } : {}),
    };
    const entries = await listShiftEntriesWithCentralAbsences({
      tenantDb: context.pool,
      masterDb: db,
      filters,
    });
    const [planEntries, releases, minimumStatus] = await Promise.all([
      filterEntriesByPlanType(context.pool, entries, planType),
      getPlanReleases(context.pool, startDate, endDate, planType),
      getMinimumReleaseStatus(context.pool),
    ]);
    let visibleEntries = isAdmin
      ? planEntries
      : filterVisiblePlanEntries(planEntries, releases as unknown as PlanReleaseRecord[], planType, minimumStatus, false);
    if (!isAdmin && planType === 'service_staffing') {
      const scheduleReleases = await getPlanReleases(context.pool, startDate, endDate, 'schedule');
      const scheduleVisible = filterVisiblePlanEntries(
        entries,
        scheduleReleases as unknown as PlanReleaseRecord[],
        'schedule',
        minimumStatus,
        false,
      );
      const scheduleVisibleSet = new Set(scheduleVisible);
      visibleEntries = visibleEntries.filter((entry) => scheduleVisibleSet.has(entry));
    }
    if (!isAdmin && planType === 'schedule') {
      const [serviceReleases, serviceEntries] = await Promise.all([
        getPlanReleases(context.pool, startDate, endDate, 'service_staffing'),
        filterEntriesByPlanType(context.pool, entries, 'service_staffing'),
      ]);
      const serviceVisible = filterVisiblePlanEntries(
        serviceEntries,
        serviceReleases as unknown as PlanReleaseRecord[],
        'service_staffing',
        minimumStatus,
        false,
      );
      const serviceEntriesSet = new Set(serviceEntries);
      const serviceVisibleSet = new Set(serviceVisible);
      visibleEntries = visibleEntries.filter((entry) => (
        !serviceEntriesSet.has(entry) || serviceVisibleSet.has(entry)
      ));
    }
    const entriesWithLimit = parsed.data.limit === undefined
      ? visibleEntries
      : visibleEntries.slice(0, parsed.data.limit);
    res.json({ data: { entries: entriesWithLimit, minimumStatus, planType } });
  } catch (error) {
    next(error);
  }
});

const shiftSchema = z.object({
  id: z.string().max(36).optional(),
  doctor_id: z.string().max(36).nullable().optional(),
  date: dateSchema,
  position: z.string().min(1).max(255),
}).passthrough();

async function canWritePlan(req: PlanEntriesRequest, res: Response): Promise<boolean> {
  const context = await tenantContext(req, res);
  if (!context) return false;
  const permission = await checkAdminPermission(db, req.user!.sub!, 'can_edit_schedule');
  if (!permission.allowed) {
    res.status(403).json({ error: 'Ihnen fehlt die Berechtigung für diese Aktion', missingPermission: 'can_edit_schedule' });
    return false;
  }
  return true;
}

async function validatePlanEntryType(
  req: PlanEntriesRequest,
  res: Response,
  planType: PlanType,
  entries: Array<Record<string, unknown>>,
): Promise<boolean> {
  if (planType === 'schedule') return true;
  const matching = await filterEntriesByPlanType(req.db!, entries, 'service_staffing');
  if (matching.length === entries.length) return true;
  res.status(422).json({ error: 'Planeintrag passt nicht zur Planart' });
  return false;
}

async function loadPlanEntriesByIds(
  req: PlanEntriesRequest,
  ids: string[],
): Promise<Array<Record<string, unknown>>> {
  return await listShiftEntriesWithCentralAbsences({
    tenantDb: req.db!,
    masterDb: db,
    filters: { id: { $in: ids } },
  }) as Array<Record<string, unknown>>;
}

router.post('/:planType/bulk', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    if (!await canWritePlan(curaReq, res)) return;
    const planType = req.params.planType as PlanType;
    if (!['schedule', 'service_staffing'].includes(planType)) {
      res.status(422).json({ error: 'Ungültiger Plan' });
      return;
    }
    const parsed = z.object({ data: z.array(shiftSchema).min(1) }).strict().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültige Planeinträge' });
      return;
    }
    if (!await validatePlanEntryType(curaReq, res, planType, parsed.data.data)) return;
    const entries = await writePlanBulk(curaReq, 'bulkCreate', parsed.data.data) as Array<Record<string, unknown>>;
    await recordReleasedPlanChanges(curaReq.db!, entries, 'created', { id: curaReq.user?.sub, email: curaReq.user?.email });
    res.status(201).json({ data: entries });
  } catch (error) {
    next(error);
  }
});

router.post('/:planType', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    if (!await canWritePlan(curaReq, res)) return;
    const parsed = shiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültiger Planeintrag' });
      return;
    }
    const planType = req.params.planType as PlanType;
    if (!['schedule', 'service_staffing'].includes(planType)) {
      res.status(422).json({ error: 'Ungültiger Plan' });
      return;
    }
    if (!await validatePlanEntryType(curaReq, res, planType, [parsed.data])) return;
    const entry = await writePlanEntry(curaReq, 'create', parsed.data);
    await recordReleasedPlanChanges(curaReq.db!, [entry as Record<string, unknown>], 'created', { id: curaReq.user?.sub, email: curaReq.user?.email });
    res.status(201).json({ data: entry });
  } catch (error) {
    next(error);
  }
});

router.put('/:planType/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    if (!await canWritePlan(curaReq, res)) return;
    const planType = req.params.planType as PlanType;
    if (!['schedule', 'service_staffing'].includes(planType)) {
      res.status(422).json({ error: 'Ungültiger Plan' });
      return;
    }
    const previous = (await loadPlanEntriesByIds(curaReq, [String(req.params.id)]))[0] ?? null;
    if (!previous) {
      res.status(404).json({ error: 'Planeintrag nicht gefunden' });
      return;
    }
    const parsed = shiftSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültiger Planeintrag' });
      return;
    }
    const updatedEntry = { ...previous, ...parsed.data };
    if (!await validatePlanEntryType(curaReq, res, planType, [updatedEntry])) return;
    const updated = await writePlanEntry(curaReq, 'update', parsed.data) as Record<string, unknown>;
    await recordReleasedPlanChanges(curaReq.db!, [previous, updated], 'updated', { id: curaReq.user?.sub, email: curaReq.user?.email });
    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});

router.delete('/:planType/bulk', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    if (!await canWritePlan(curaReq, res)) return;
    const planType = req.params.planType as PlanType;
    if (!['schedule', 'service_staffing'].includes(planType)) {
      res.status(422).json({ error: 'Ungültiger Plan' });
      return;
    }
    const parsed = z.object({ ids: z.array(z.string().max(36)).min(1) }).strict().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ error: 'Ungültige Planeintrags-IDs' });
      return;
    }
    const existingEntries = await loadPlanEntriesByIds(curaReq, parsed.data.ids);
    if (!await validatePlanEntryType(curaReq, res, planType, existingEntries)) return;
    const entries = await writePlanBulk(curaReq, 'bulkDelete', parsed.data.ids) as Array<Record<string, unknown>>;
    await recordReleasedPlanChanges(curaReq.db!, entries, 'deleted', { id: curaReq.user?.sub, email: curaReq.user?.email });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

router.delete('/:planType/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const curaReq = req as PlanEntriesRequest;
  try {
    if (!await canWritePlan(curaReq, res)) return;
    const planType = req.params.planType as PlanType;
    if (!['schedule', 'service_staffing'].includes(planType)) {
      res.status(422).json({ error: 'Ungültiger Plan' });
      return;
    }
    const previous = (await loadPlanEntriesByIds(curaReq, [String(req.params.id)]))[0] ?? null;
    if (!previous) {
      res.status(404).json({ error: 'Planeintrag nicht gefunden' });
      return;
    }
    if (!await validatePlanEntryType(curaReq, res, planType, [previous])) return;
    await writePlanEntry(curaReq, 'delete');
    await recordReleasedPlanChanges(curaReq.db!, [previous], 'deleted', { id: curaReq.user?.sub, email: curaReq.user?.email });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;
