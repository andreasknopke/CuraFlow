import type { Pool, RowDataPacket } from 'mysql2/promise';
import webPush from 'web-push';

import { resolveTenantIdFromToken } from './tenantAccess.js';

interface PushSubscriptionRow extends RowDataPacket {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface WebPushFailure extends Error {
  statusCode?: number;
}

export function getVapidPublicKey(): string | null {
  return isWebPushConfigured() ? process.env.VAPID_PUBLIC_KEY!.trim() : null;
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY?.trim()
    && process.env.VAPID_PRIVATE_KEY?.trim()
    && process.env.VAPID_SUBJECT?.trim(),
  );
}

export function collectDoctorIds(...records: unknown[]): string[] {
  const ids: string[] = [];
  for (const record of records.flat()) {
    const doctorId = (record as { doctor_id?: unknown } | null | undefined)?.doctor_id;
    if (typeof doctorId === 'string' && doctorId) ids.push(doctorId);
  }
  return ids;
}

/** Fire-and-forget: a push failure must never fail the schedule write. */
export function notifyDashboardChange(
  masterDb: Pool,
  dbToken: string | undefined,
  ...records: unknown[]
): void {
  if (!isWebPushConfigured()) return;
  const doctorIds = collectDoctorIds(...records);
  if (doctorIds.length === 0) return;

  void resolveTenantIdFromToken(masterDb, dbToken)
    .then((tenantId) => sendDashboardPush(masterDb, tenantId, doctorIds))
    .catch((error: unknown) => {
      console.warn('[web-push] Shift change notification failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    });
}

export async function sendDashboardPush(
  masterDb: Pool,
  tenantId: string | null,
  doctorIds: string[],
): Promise<void> {
  if (!tenantId || doctorIds.length === 0 || !isWebPushConfigured()) return;

  const uniqueDoctorIds = [...new Set(doctorIds.filter(Boolean))];
  if (uniqueDoctorIds.length === 0) return;

  webPush.setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    process.env.VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );

  const doctorPlaceholders = uniqueDoctorIds.map(() => '?').join(', ');
  const [users] = await masterDb.execute<RowDataPacket[]>(
    `SELECT id FROM app_users WHERE is_active = 1 AND doctor_id IN (${doctorPlaceholders})`,
    uniqueDoctorIds,
  );
  const userIds = users.map((user) => String(user.id));
  if (userIds.length === 0) return;

  const userPlaceholders = userIds.map(() => '?').join(', ');
  const [subscriptions] = await masterDb.execute<PushSubscriptionRow[]>(
    `SELECT id, user_id, endpoint, p256dh, auth
     FROM WebPushSubscription
     WHERE tenant_id = ? AND user_id IN (${userPlaceholders})`,
    [tenantId, ...userIds],
  );

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webPush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, JSON.stringify({ type: 'dashboard-update' }), { TTL: 60 });
    } catch (error) {
      const failure = error as WebPushFailure;
      if (failure.statusCode === 404 || failure.statusCode === 410) {
        await masterDb.execute('DELETE FROM WebPushSubscription WHERE id = ?', [subscription.id]);
        return;
      }
      console.warn('[web-push] Delivery failed', {
        userId: subscription.user_id,
        statusCode: failure.statusCode ?? null,
      });
    }
  }));
}