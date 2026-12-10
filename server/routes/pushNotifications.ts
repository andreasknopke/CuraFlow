import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { db } from '../index.js';
import { resolveTenantAccess } from '../utils/tenantAccess.js';
import {
  PushSubscriptionConflictError,
  countPushSubscriptions,
  pushSubscriptionSchema,
  removePushSubscription,
  savePushSubscription,
} from '../utils/pushSubscriptions.js';
import { getVapidPublicKey, isWebPushConfigured, sendPushToUser } from '../utils/webPush.js';
import { checkAdminPermission } from '../utils/permissions.js';
import { isPushAccountEligible } from '../utils/pushEligibility.js';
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

interface PushAccount {
  userId: string;
  tenantId: string;
  doctorId: string | null;
  /** Holds an approval permission, so approval queues reach this account. */
  canReceiveApprovals: boolean;
  /** The account receives at least one push category. */
  availableForAccount: boolean;
}

/**
 * Tenant context plus everything push needs to decide eligibility. Approval
 * pushes are addressed by permission, so an account without a staff profile may
 * still qualify — that is why the old `doctorId`-only guard was wrong for
 * planning accounts.
 */
async function loadPushAccount(req: PushRequest): Promise<PushAccount | null> {
  const context = await resolvePushContext(req);
  if (!context) return null;

  const [users] = await db.execute(
    'SELECT doctor_id FROM app_users WHERE id = ? AND is_active = 1 LIMIT 1',
    [context.userId],
  ) as [Array<{ doctor_id: string | null }>, unknown];

  const [wishApprover, absenceApprover] = await Promise.all([
    checkAdminPermission(db, context.userId, 'can_approve_wishes'),
    checkAdminPermission(db, context.userId, 'can_approve_absence'),
  ]);

  const doctorId = users[0]?.doctor_id ?? null;
  const canReceiveApprovals = wishApprover.allowed || absenceApprover.allowed;

  return {
    ...context,
    doctorId,
    canReceiveApprovals,
    availableForAccount: isPushAccountEligible({ linkedToStaff: Boolean(doctorId), canReceiveApprovals }),
  };
}

router.get('/config', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const account = await loadPushAccount(req as PushRequest);
    if (!account) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }

    res.json({
      enabled: isWebPushConfigured(),
      publicKey: getVapidPublicKey(),
      linkedToStaff: Boolean(account.doctorId),
      availableForAccount: account.availableForAccount,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Diagnose the push setup: tells a missing server configuration, a missing
 * staff link and a device that never registered apart — otherwise all three
 * look identical from the client.
 */
router.get('/status', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const account = await loadPushAccount(req as PushRequest);
    if (!account) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }

    res.json({
      enabled: isWebPushConfigured(),
      linkedToStaff: Boolean(account.doctorId),
      availableForAccount: account.availableForAccount,
      subscriptions: await countPushSubscriptions(db, account.userId, account.tenantId),
    });
  } catch (error) {
    next(error);
  }
});

/** Send one push to every device of the signed-in account, to verify delivery end to end. */
router.post('/test', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!isWebPushConfigured()) {
      res.status(503).json({ error: 'Push-Mitteilungen sind auf dem Server nicht konfiguriert' });
      return;
    }

    const account = await loadPushAccount(req as PushRequest);
    if (!account) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }
    if (!account.availableForAccount) {
      res.status(422).json({ error: 'Dieses Konto erhält keine Push-Mitteilungen: weder ein Mitarbeiterprofil noch eine Freigabe-Berechtigung ist hinterlegt' });
      return;
    }

    const result = await sendPushToUser(db, account.tenantId, account.userId);
    if (result.subscriptions === 0) {
      res.status(404).json({ error: 'Für dieses Konto ist kein Push-Abonnement gespeichert' });
      return;
    }

    res.json(result);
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

    const account = await loadPushAccount(req as PushRequest);
    if (!account) {
      res.status(403).json({ error: 'Kein Zugriff auf den ausgewählten Mandanten' });
      return;
    }
    if (!account.availableForAccount) {
      res.status(422).json({ error: 'Dieses Konto erhält keine Push-Mitteilungen: weder ein Mitarbeiterprofil noch eine Freigabe-Berechtigung ist hinterlegt' });
      return;
    }

    const parsed = pushSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Ungültiges Push-Abonnement' });
      return;
    }

    try {
      await savePushSubscription(db, account.userId, account.tenantId, parsed.data);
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