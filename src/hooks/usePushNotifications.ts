/**
 * CuraFlow — usePushNotifications Hook
 *
 * Registers the service worker and lets the user opt in/out of push
 * notifications for dashboard changes on this device.
 *
 * @module hooks/usePushNotifications
 */

import * as React from 'react';
import { api } from '@/api/client';
import type { PushTestResult } from '@/types';

export type PushStatus =
  | 'loading'
  | 'unsupported'
  | 'unavailable'
  | 'denied'
  | 'off'
  | 'on';

/**
 * Why push is unavailable. Three different causes produced the same
 * "für dieses Konto nicht verfügbar" message, which sent users looking for an
 * account setting that does not exist:
 * - `server`: the backend has no VAPID keys → affects every user.
 * - `account`: neither a staff link nor an approval permission → nothing to
 *   deliver to this account.
 * - `device`: the status request or the service worker registration failed.
 */
export type PushUnavailableReason = 'server' | 'account' | 'device';

interface ResolvedPushStatus {
  status: PushStatus;
  reason: PushUnavailableReason | null;
}

export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function resolveStatus(): Promise<ResolvedPushStatus> {
  if (!isPushSupported()) return { status: 'unsupported', reason: null };
  const registration = await getRegistration();
  const config = await api.getPushConfig();
  if (!config.enabled) return { status: 'unavailable', reason: 'server' };
  if (!config.availableForAccount) return { status: 'unavailable', reason: 'account' };
  if (Notification.permission === 'denied') return { status: 'denied', reason: null };
  const subscription = await registration.pushManager.getSubscription();
  return { status: subscription ? 'on' : 'off', reason: null };
}

function toPayload(subscription: PushSubscription) {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) {
    throw new Error('Ungültiges Push-Abonnement');
  }
  return { endpoint: json.endpoint, keys: { p256dh, auth } };
}

export interface UsePushNotifications {
  status: PushStatus;
  /** Set only while `status === 'unavailable'`. */
  unavailableReason: PushUnavailableReason | null;
  isBusy: boolean;
  enable: () => Promise<void>;
  disable: () => Promise<void>;
  sendTest: () => Promise<PushTestResult>;
}

export function usePushNotifications(): UsePushNotifications {
  const [status, setStatus] = React.useState<PushStatus>('loading');
  const [unavailableReason, setUnavailableReason] = React.useState<PushUnavailableReason | null>(null);
  const [isBusy, setIsBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    resolveStatus()
      .then((next) => {
        if (cancelled) return;
        setStatus(next.status);
        setUnavailableReason(next.reason);
      })
      .catch(() => {
        if (cancelled) return;
        setStatus('unavailable');
        setUnavailableReason('device');
      });
    return () => { cancelled = true; };
  }, []);

  const enable = React.useCallback(async () => {
    setIsBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');
        setUnavailableReason(null);
        return;
      }
      const config = await api.getPushConfig();
      if (!config.publicKey) throw new Error('Push nicht konfiguriert');
      const registration = await getRegistration();
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.publicKey),
      });
      try {
        await api.savePushSubscription(toPayload(subscription));
      } catch (error) {
        await subscription.unsubscribe();
        throw error;
      }
      setStatus('on');
      setUnavailableReason(null);
    } finally {
      setIsBusy(false);
    }
  }, []);

  const disable = React.useCallback(async () => {
    setIsBusy(true);
    try {
      const registration = await getRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api.removePushSubscription(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setStatus('off');
      setUnavailableReason(null);
    } finally {
      setIsBusy(false);
    }
  }, []);

  const sendTest = React.useCallback(async (): Promise<PushTestResult> => {
    setIsBusy(true);
    try {
      return await api.sendTestPush();
    } finally {
      setIsBusy(false);
    }
  }, []);

  return { status, unavailableReason, isBusy, enable, disable, sendTest };
}
