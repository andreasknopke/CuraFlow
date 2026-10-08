import { describe, expect, it, vi } from 'vitest';
import {
  countPushSubscriptions,
  hashPushEndpoint,
  PushSubscriptionConflictError,
  pushSubscriptionSchema,
  removePushSubscription,
  savePushSubscription,
} from '../utils/pushSubscriptions.js';

const validSubscription = {
  endpoint: 'https://push.example.test/subscription/abc',
  keys: { p256dh: 'public-key', auth: 'auth-key' },
};

describe('push subscription storage', () => {
  it('validates subscription fields and rejects unexpected data', () => {
    expect(pushSubscriptionSchema.safeParse(validSubscription).success).toBe(true);
    expect(pushSubscriptionSchema.safeParse({ ...validSubscription, staffName: 'Sensitive' }).success).toBe(false);
    expect(pushSubscriptionSchema.safeParse({ endpoint: 'not-a-url', keys: validSubscription.keys }).success).toBe(false);
  });

  it('hashes endpoints without returning the endpoint itself', () => {
    const hash = hashPushEndpoint(validSubscription.endpoint);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(validSubscription.endpoint);
  });

  it('refuses to reassign an endpoint owned by another account', async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce([[], []])
      .mockResolvedValueOnce([[{ user_id: 'other-user' }], []]);
    const pool = { execute } as never;

    await expect(savePushSubscription(pool, 'user-1', 'tenant-1', validSubscription))
      .rejects.toBeInstanceOf(PushSubscriptionConflictError);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('removes an endpoint only for the authenticated account', async () => {
    const execute = vi.fn().mockResolvedValue([[], []]);
    await removePushSubscription({ execute } as never, 'user-1', validSubscription.endpoint);

    expect(execute).toHaveBeenCalledWith(
      'DELETE FROM WebPushSubscription WHERE user_id = ? AND endpoint_hash = ?',
      ['user-1', hashPushEndpoint(validSubscription.endpoint)],
    );
  });

  it('counts the subscriptions of one account within one tenant', async () => {
    const execute = vi.fn().mockResolvedValue([[{ total: 2 }], []]);

    await expect(countPushSubscriptions({ execute } as never, 'user-1', 'tenant-1')).resolves.toBe(2);
    expect(execute).toHaveBeenCalledWith(
      'SELECT COUNT(*) AS total FROM WebPushSubscription WHERE user_id = ? AND tenant_id = ?',
      ['user-1', 'tenant-1'],
    );
  });
});