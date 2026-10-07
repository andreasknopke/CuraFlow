import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db } from '../index.js';
import { resolveTenantAccess } from '../utils/tenantAccess.js';
import {
  PushSubscriptionConflictError,
  pushSubscriptionSchema,
  removePushSubscription,
  savePushSubscription,
} from '../utils/pushSubscriptions.js';
import { getVapidPublicKey, isWebPushConfigured } from '../utils/webPush.js';
import { authMiddleware } from './auth.js';

interface PushRequest extends Request {
  user?: { sub?: string };
}

const router = express.Router();
const endpointSchema = z.object({ endpoint: z.string().url().max(2048) }).strict();

router.use(authMiddleware);

async function resolvePushContext(req: PushRequest): Promise<{ userId: string; tenantId: string } | null> {
  const userId = req.user?.sub;
  const dbToken = req.headers['x-db-token'];
  if (!userId || typeof dbToken !== 'string') return null;

  const access = await resolveTenantAccess(db, dbToken, userId);
  if (!access.authorized || !access.tenantId) return null;
  return { userId, tenantId: access.tenantId };
}

router.get('/config', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const context = await resolvePushContext(req as PushRequest);
    if (!context) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }

    const [users] = await db.execute(
      'SELECT doctor_id FROM app_users WHERE id = ? AND is_active = 1 LIMIT 1',
      [context.userId],
    ) as [Array<{ doctor_id: string | null }>, unknown];

    res.json({
      enabled: isWebPushConfigured(),
      publicKey: getVapidPublicKey(),
      linkedToStaff: Boolean(users[0]?.doctor_id),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/subscriptions', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!isWebPushConfigured()) {
      res.status(503).json({ error: 'Push-Mitteilungen sind auf dem Server nicht konfiguriert' });
      return;
    }

    const context = await resolvePushContext(req as PushRequest);
    if (!context) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }

    const [users] = await db.execute(
      'SELECT doctor_id FROM app_users WHERE id = ? AND is_active = 1 LIMIT 1',
      [context.userId],
    ) as [Array<{ doctor_id: string | null }>, unknown];
    if (!users[0]?.doctor_id) {
      res.status(422).json({ error: 'Dem Konto ist kein Mitarbeitendenprofil zugeordnet' });
      return;
    }

    const parsed = pushSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ungültiges Push-Abonnement' });
      return;
    }

    try {
      await savePushSubscription(db, context.userId, context.tenantId, parsed.data);
    } catch (error) {
      if (error instanceof PushSubscriptionConflictError) {
        res.status(409).json({ error: 'Dieses Gerät ist bereits einem anderen Konto zugeordnet' });
        return;
      }
      throw error;
    }

    res.status(201).json({ enabled: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/subscriptions', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = (req as PushRequest).user?.sub;
    if (!userId) {
      res.status(401).json({ error: 'Nicht autorisiert' });
      return;
    }

    const parsed = endpointSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ungültiges Push-Abonnement' });
      return;
    }

    await removePushSubscription(db, userId, parsed.data.endpoint);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

export default router;