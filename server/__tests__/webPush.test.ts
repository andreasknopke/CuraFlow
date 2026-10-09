import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sendNotification = vi.fn();
vi.mock('web-push', () => ({
  default: { setVapidDetails: vi.fn(), sendNotification: (...args: unknown[]) => sendNotification(...args) },
}));

// Mocked to avoid loading '../index.js' (permissions pulls in the DB pool).
const perms = vi.hoisted(() => ({ listActiveAdminUserIdsForTenant: vi.fn() }));
vi.mock('../utils/permissions.js', () => ({
  listActiveAdminUserIdsForTenant: perms.listActiveAdminUserIdsForTenant,
}));

import {
  collectDoctorIds,
  notifyApprovers,
  notifyDashboardChange,
  sendDashboardPush,
  sendPushToPermission,
  sendPushToUser,
  sendPushToUsers,
} from '../utils/webPush.js';

const subscriptionRow = { id: 's1', user_id: 'u1', endpoint: 'https://push.example/1', p256dh: 'k', auth: 'a' };

function makePool(responses: unknown[][]) {
  const execute = vi.fn();
  for (const rows of responses) execute.mockResolvedValueOnce([rows]);
  return { execute } as never;
}

describe('collectDoctorIds', () => {
  it('collects doctor ids from records and arrays, skipping empty values', () => {
    expect(collectDoctorIds({ doctor_id: 'd1' }, [{ doctor_id: 'd2' }, { doctor_id: '' }, null], undefined))
      .toEqual(['d1', 'd2']);
  });
});

describe('push delivery', () => {
  beforeEach(() => {
    sendNotification.mockReset();
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'priv');
    vi.stubEnv('VAPID_SUBJECT', 'mailto:admin@example.org');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends a categorised payload without any shift details', async () => {
    const pool = makePool([[{ id: 'u1' }], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    await sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes');

    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(sendNotification.mock.calls[0][1]).toBe(JSON.stringify({ type: 'dashboard-update', category: 'shift_changes' }));
  });

  it('skips accounts that switched the category off', async () => {
    const pool = makePool([[{ id: 'u1', push_preferences: JSON.stringify({ shift_changes: false, wish_decisions: true }) }]]);
    sendNotification.mockResolvedValue({});

    await expect(sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes')).resolves.toEqual({
      subscriptions: 0, delivered: 0, removed: 0, failed: 0,
    });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('still notifies accounts whose preferences were never stored', async () => {
    const pool = makePool([[{ id: 'u1' }], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    await expect(sendDashboardPush(pool, 'tenant-1', ['d1'], 'wish_decisions')).resolves.toEqual({
      subscriptions: 1, delivered: 1, removed: 0, failed: 0,
    });
  });

  it('removes subscriptions the push service reports as gone', async () => {
    const pool = makePool([[{ id: 'u1' }], [subscriptionRow], []]);
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));

    await sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes');

    const execute = (pool as unknown as { execute: ReturnType<typeof vi.fn> }).execute;
    expect(execute).toHaveBeenLastCalledWith('DELETE FROM WebPushSubscription WHERE id = ?', ['s1']);
  });

  it('reports the delivery counts to the caller', async () => {
    const pool = makePool([[{ id: 'u1' }], [subscriptionRow], []]);
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));

    await expect(sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes')).resolves.toEqual({
      subscriptions: 1, delivered: 0, removed: 1, failed: 0,
    });
  });

  it('counts a failing delivery without throwing', async () => {
    const pool = makePool([[{ id: 'u1' }], [subscriptionRow]]);
    sendNotification.mockRejectedValue(Object.assign(new Error('unauthorized'), { statusCode: 403 }));

    await expect(sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes')).resolves.toEqual({
      subscriptions: 1, delivered: 0, removed: 0, failed: 1,
    });
  });

  it('does nothing when VAPID keys are not configured', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    const pool = makePool([]);

    await sendDashboardPush(pool, 'tenant-1', ['d1'], 'shift_changes');

    expect(sendNotification).not.toHaveBeenCalled();
    expect((pool as unknown as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
  });

  it('does not touch the database when push is unconfigured or no doctor is affected', () => {
    const pool = makePool([]);
    notifyDashboardChange(pool, 'token', 'shift_changes', { position: 'X' });
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    notifyDashboardChange(pool, 'token', 'shift_changes', { doctor_id: 'd1' });

    expect((pool as unknown as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
  });

  it('resolves the tenant and pushes for the affected doctor', async () => {
    const pool = makePool([[{ id: 'tenant-1' }], [{ id: 'u1' }], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    notifyDashboardChange(pool, 'token', 'shift_changes', { doctor_id: 'd1' });
    await vi.waitFor(() => expect(sendNotification).toHaveBeenCalledTimes(1));
  });

  it('pushes to every subscription of an account and reports the counts', async () => {
    const pool = makePool([[subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    await expect(sendPushToUser(pool, 'tenant-1', 'u1')).resolves.toEqual({
      subscriptions: 1, delivered: 1, removed: 0, failed: 0,
    });
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it('reports an empty result when the account has no subscription', async () => {
    const pool = makePool([[]]);

    await expect(sendPushToUser(pool, 'tenant-1', 'u1')).resolves.toEqual({
      subscriptions: 0, delivered: 0, removed: 0, failed: 0,
    });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('does not query the database when the tenant is unknown', async () => {
    const pool = makePool([]);

    await sendPushToUser(pool, null, 'u1');

    expect((pool as unknown as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
  });
});

describe('approver and explicit-user delivery', () => {
  beforeEach(() => {
    sendNotification.mockReset();
    perms.listActiveAdminUserIdsForTenant.mockReset();
    vi.stubEnv('VAPID_PUBLIC_KEY', 'pub');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'priv');
    vi.stubEnv('VAPID_SUBJECT', 'mailto:admin@example.org');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('pushes to explicit accounts, honouring their preferences', async () => {
    const pool = makePool([[
      { id: 'u1', push_preferences: null },
      { id: 'u2', push_preferences: JSON.stringify({ wish_approvals: false }) },
    ], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    await expect(sendPushToUsers(pool, 'tenant-1', ['u1', 'u2'], 'wish_approvals')).resolves.toEqual({
      subscriptions: 1, delivered: 1, removed: 0, failed: 0,
    });
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it('resolves approvers by permission and pushes the category payload', async () => {
    perms.listActiveAdminUserIdsForTenant.mockResolvedValue(['admin-1']);
    const pool = makePool([[{ id: 'admin-1', push_preferences: null }], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    await expect(sendPushToPermission(pool, 'tenant-1', 'can_approve_wishes', 'wish_approvals')).resolves.toEqual({
      subscriptions: 1, delivered: 1, removed: 0, failed: 0,
    });
    expect(perms.listActiveAdminUserIdsForTenant).toHaveBeenCalledWith(expect.anything(), 'tenant-1', 'can_approve_wishes');
    expect(sendNotification.mock.calls[0][1]).toBe(JSON.stringify({ type: 'dashboard-update', category: 'wish_approvals' }));
  });

  it('does nothing when no admin holds the permission', async () => {
    perms.listActiveAdminUserIdsForTenant.mockResolvedValue([]);
    const pool = makePool([]);

    await expect(sendPushToPermission(pool, 'tenant-1', 'can_approve_wishes', 'wish_approvals')).resolves.toEqual({
      subscriptions: 0, delivered: 0, removed: 0, failed: 0,
    });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('notifyApprovers resolves the tenant and delegates to pushToPermission', async () => {
    perms.listActiveAdminUserIdsForTenant.mockResolvedValue(['admin-1']);
    const pool = makePool([[{ id: 'tenant-1' }], [{ id: 'admin-1', push_preferences: null }], [subscriptionRow]]);
    sendNotification.mockResolvedValue({});

    notifyApprovers(pool, 'token', 'absence_approvals', 'can_approve_absence');

    await vi.waitFor(() => expect(sendNotification).toHaveBeenCalledTimes(1));
    expect(sendNotification.mock.calls[0][1]).toBe(JSON.stringify({ type: 'dashboard-update', category: 'absence_approvals' }));
  });
});
