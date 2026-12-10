import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getPushConfig: vi.fn(),
  savePushSubscription: vi.fn(),
  removePushSubscription: vi.fn(),
  sendTestPush: vi.fn(),
}));
vi.mock('@/api/client', () => ({ api }));

import { urlBase64ToUint8Array, usePushNotifications } from '../usePushNotifications';

const subscription = {
  endpoint: 'https://push.example/abc',
  toJSON: () => ({ endpoint: 'https://push.example/abc', expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: vi.fn().mockResolvedValue(true),
};

const pushManager = { getSubscription: vi.fn(), subscribe: vi.fn() };

function stubBrowser(permission: NotificationPermission) {
  const registration = { pushManager };
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', Object.assign(vi.fn(), {
    permission,
    requestPermission: vi.fn().mockResolvedValue(permission),
  }));
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { register: vi.fn().mockResolvedValue(registration), ready: Promise.resolve(registration) },
  });
}

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url without padding', () => {
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array('-_8'))).toEqual([251, 255]);
  });
});

describe('usePushNotifications', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    subscription.unsubscribe.mockResolvedValue(true);
    api.getPushConfig.mockResolvedValue({ enabled: true, publicKey: 'AQID', linkedToStaff: true, availableForAccount: true });
    pushManager.getSubscription.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('reports unsupported when the browser has no push API', async () => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('unsupported'); });
  });

  it('reports unavailable with the account reason when nothing would be delivered', async () => {
    stubBrowser('default');
    api.getPushConfig.mockResolvedValue({
      enabled: true, publicKey: 'AQID', linkedToStaff: false, availableForAccount: false,
    });
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('unavailable'); });
    expect(result.current.unavailableReason).toBe('account');
  });

  it('reports unavailable with the server reason when VAPID keys are missing', async () => {
    stubBrowser('default');
    api.getPushConfig.mockResolvedValue({
      enabled: false, publicKey: null, linkedToStaff: true, availableForAccount: true,
    });
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('unavailable'); });
    expect(result.current.unavailableReason).toBe('server');
  });

  it('reports unavailable with the device reason when the status request fails', async () => {
    stubBrowser('default');
    api.getPushConfig.mockRejectedValue(new Error('403'));
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('unavailable'); });
    expect(result.current.unavailableReason).toBe('device');
  });

  it('allows an approval-only account without a staff link', async () => {
    stubBrowser('granted');
    api.getPushConfig.mockResolvedValue({
      enabled: true, publicKey: 'AQID', linkedToStaff: false, availableForAccount: true,
    });
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('off'); });
    expect(result.current.unavailableReason).toBeNull();
  });

  it('reports denied when the browser permission is blocked', async () => {
    stubBrowser('denied');
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('denied'); });
  });

  it('reports on when a subscription already exists', async () => {
    stubBrowser('granted');
    pushManager.getSubscription.mockResolvedValue(subscription);
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('on'); });
  });

  it('subscribes and sends only endpoint and keys to the server', async () => {
    stubBrowser('granted');
    pushManager.subscribe.mockResolvedValue(subscription);
    api.savePushSubscription.mockResolvedValue({ enabled: true });
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('off'); });

    await act(async () => { await result.current.enable(); });

    expect(api.savePushSubscription).toHaveBeenCalledWith({
      endpoint: 'https://push.example/abc',
      keys: { p256dh: 'p', auth: 'a' },
    });
    expect(result.current.status).toBe('on');
  });

  it('rolls back the browser subscription when saving on the server fails', async () => {
    stubBrowser('granted');
    pushManager.subscribe.mockResolvedValue(subscription);
    api.savePushSubscription.mockRejectedValue(new Error('409'));
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('off'); });

    await expect(act(async () => { await result.current.enable(); })).rejects.toThrow('409');

    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(result.current.status).toBe('off');
  });

  it('removes the server record and unsubscribes on disable', async () => {
    stubBrowser('granted');
    pushManager.getSubscription.mockResolvedValue(subscription);
    api.removePushSubscription.mockResolvedValue(undefined);
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('on'); });

    await act(async () => { await result.current.disable(); });

    expect(api.removePushSubscription).toHaveBeenCalledWith('https://push.example/abc');
    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(result.current.status).toBe('off');
  });

  it('forwards a test push and returns the delivery counts', async () => {
    stubBrowser('granted');
    pushManager.getSubscription.mockResolvedValue(subscription);
    api.sendTestPush.mockResolvedValue({ subscriptions: 2, delivered: 1, removed: 1, failed: 0 });
    const { result } = renderHook(() => usePushNotifications());
    await waitFor(() => { expect(result.current.status).toBe('on'); });

    await expect(result.current.sendTest()).resolves.toEqual({
      subscriptions: 2, delivered: 1, removed: 1, failed: 0,
    });
    expect(api.sendTestPush).toHaveBeenCalledTimes(1);
  });
});
