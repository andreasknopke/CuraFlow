/**
 * Tests for the push handling in `public/sw.js`.
 *
 * The service worker is a plain static file (no bundling), so it is loaded
 * into a VM sandbox with a fake `self` and its listeners are invoked directly.
 * This keeps `public/sw.js` the single source of truth for push wording and
 * deep links instead of duplicating the mapping in the test.
 */

import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

type Listener = (event: unknown) => void;

interface Harness {
  listeners: Map<string, Listener>;
  notifications: Array<{ title: string; options: Record<string, unknown> }>;
  showNotification: ReturnType<typeof vi.fn>;
  openWindow: ReturnType<typeof vi.fn>;
  matchAll: ReturnType<typeof vi.fn>;
}

/** Load public/sw.js with a fake `self` and return the registered listeners. */
function loadServiceWorker(): Harness {
  const source = readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
  const listeners = new Map<string, Listener>();
  const notifications: Array<{ title: string; options: Record<string, unknown> }> = [];
  const showNotification = vi.fn(
    (title: string, options: Record<string, unknown>): Promise<void> => {
      notifications.push({ title, options });
      return Promise.resolve();
    },
  );
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn().mockResolvedValue([]);

  const sandbox = {
    self: {
      addEventListener: (type: string, listener: Listener) => { listeners.set(type, listener); },
      registration: { showNotification },
      clients: { matchAll, openWindow },
    },
  };

  vm.runInNewContext(source, sandbox);
  return { listeners, notifications, showNotification, openWindow, matchAll };
}

/** Dispatch a push event carrying a raw payload string (or null for no data). */
async function dispatchPush(harness: Harness, raw: string | null) {
  let waited: Promise<unknown> = Promise.resolve();
  const event = {
    data: raw === null ? null : { json: (): unknown => JSON.parse(raw) },
    waitUntil: (promise: Promise<unknown>) => { waited = promise; },
  };
  harness.listeners.get('push')!(event);
  await waited;
}

function lastNotification(harness: Harness) {
  return harness.notifications[harness.notifications.length - 1];
}

describe('service worker push handling', () => {
  it('uses the category wording and deep link for a known category', async () => {
    const harness = loadServiceWorker();

    await dispatchPush(harness, JSON.stringify({ type: 'dashboard-update', category: 'shift_changes' }));

    const { title, options } = lastNotification(harness);
    expect(title).toBe('Dienstplan aktualisiert');
    expect(options.body).toBe('Ihr Dienstplan wurde geändert.');
    expect(options.tag).toBe('curaflow-shift_changes');
    expect(options.data).toEqual({ url: '/schedule' });
  });

  it('deep links approval categories to the dashboard', async () => {
    const harness = loadServiceWorker();

    await dispatchPush(harness, JSON.stringify({ category: 'absence_approvals' }));

    expect(lastNotification(harness).options.data).toEqual({ url: '/mydashboard' });
  });

  it('falls back to the neutral message for an unknown category', async () => {
    const harness = loadServiceWorker();

    await dispatchPush(harness, JSON.stringify({ category: 'something-new' }));

    const { title, options } = lastNotification(harness);
    expect(title).toBe('CuraFlow');
    expect(options.body).toBe('Es gibt Neuigkeiten in Ihrem Dashboard.');
    expect(options.data).toEqual({ url: '/' });
  });

  it('falls back to the neutral message when there is no payload at all', async () => {
    const harness = loadServiceWorker();

    await dispatchPush(harness, null);

    expect(lastNotification(harness).title).toBe('CuraFlow');
  });

  it('does not throw on a malformed payload', async () => {
    const harness = loadServiceWorker();

    await expect(dispatchPush(harness, '{not json')).resolves.toBeUndefined();

    expect(lastNotification(harness).title).toBe('CuraFlow');
  });
});

describe('service worker notification click', () => {
  it('opens the deep-linked page in a new window when none is open', async () => {
    const harness = loadServiceWorker();
    harness.matchAll.mockResolvedValue([]);
    let waited: Promise<unknown> = Promise.resolve();

    harness.listeners.get('notificationclick')!({
      notification: { close: vi.fn(), data: { url: '/wishlist' } },
      waitUntil: (promise: Promise<unknown>) => { waited = promise; },
    });
    await waited;

    expect(harness.openWindow).toHaveBeenCalledWith('/wishlist');
  });

  it('navigates and focuses an already-open window', async () => {
    const harness = loadServiceWorker();
    const focus = vi.fn().mockResolvedValue(undefined);
    const navigate = vi.fn().mockResolvedValue({ focus });
    harness.matchAll.mockResolvedValue([{ focus, navigate }]);
    let waited: Promise<unknown> = Promise.resolve();

    harness.listeners.get('notificationclick')!({
      notification: { close: vi.fn(), data: { url: '/vacation' } },
      waitUntil: (promise: Promise<unknown>) => { waited = promise; },
    });
    await waited;

    expect(navigate).toHaveBeenCalledWith('/vacation');
    expect(focus).toHaveBeenCalled();
    expect(harness.openWindow).not.toHaveBeenCalled();
  });

  it('falls back to the root page when the notification carries no url', async () => {
    const harness = loadServiceWorker();
    harness.matchAll.mockResolvedValue([]);
    let waited: Promise<unknown> = Promise.resolve();

    harness.listeners.get('notificationclick')!({
      notification: { close: vi.fn(), data: undefined },
      waitUntil: (promise: Promise<unknown>) => { waited = promise; },
    });
    await waited;

    expect(harness.openWindow).toHaveBeenCalledWith('/');
  });
});
