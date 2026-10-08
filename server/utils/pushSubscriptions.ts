import crypto from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }).strict(),
}).strict();

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

export class PushSubscriptionConflictError extends Error {
  constructor() {
    super('Push endpoint is already registered to another account');
    this.name = 'PushSubscriptionConflictError';
  }
}

export function hashPushEndpoint(endpoint: string): string {
  return crypto.createHash('sha256').update(endpoint).digest('hex');
}

export async function savePushSubscription(
  pool: Pool,
  userId: string,
  tenantId: string,
  subscription: PushSubscriptionInput,
): Promise<void> {
  const endpointHash = hashPushEndpoint(subscription.endpoint);
  const id = crypto.randomUUID();

  await pool.execute(
    `INSERT INTO WebPushSubscription
      (id, user_id, tenant_id, endpoint_hash, endpoint, p256dh, auth)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE endpoint_hash = VALUES(endpoint_hash)`,
    [id, userId, tenantId, endpointHash, subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth],
  );

  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT user_id FROM WebPushSubscription WHERE endpoint_hash = ? AND tenant_id = ? LIMIT 1',
    [endpointHash, tenantId],
  );
  if (String(rows[0]?.user_id ?? '') !== userId) {
    throw new PushSubscriptionConflictError();
  }

  await pool.execute(
    `UPDATE WebPushSubscription
     SET endpoint = ?, p256dh = ?, auth = ?, updated_date = CURRENT_TIMESTAMP
     WHERE endpoint_hash = ? AND tenant_id = ? AND user_id = ?`,
    [subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, endpointHash, tenantId, userId],
  );
}

export async function removePushSubscription(pool: Pool, userId: string, endpoint: string): Promise<void> {
  await pool.execute(
    'DELETE FROM WebPushSubscription WHERE user_id = ? AND endpoint_hash = ?',
    [userId, hashPushEndpoint(endpoint)],
  );
}

/** Number of devices the server would notify for this account in this tenant. */
export async function countPushSubscriptions(pool: Pool, userId: string, tenantId: string): Promise<number> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT COUNT(*) AS total FROM WebPushSubscription WHERE user_id = ? AND tenant_id = ?',
    [userId, tenantId],
  );
  return Number(rows[0]?.total ?? 0);
}