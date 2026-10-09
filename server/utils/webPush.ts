import type { Pool, RowDataPacket } from 'mysql2/promise';
import webPush from 'web-push';

import { resolveTenantIdFromToken } from './tenantAccess.js';
import { normalizePushPreferences, wantsPush, type PushCategory } from './pushPreferences.js';
import type { PermissionKey } from './permissions.js';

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

/** Delivery counts, so callers and the diagnostics endpoint can see what actually happened. */
export interface PushDeliveryResult {
  subscriptions: number;
  delivered: number;
  removed: number;
  failed: number;
}

const EMPTY_DELIVERY: PushDeliveryResult = { subscriptions: 0, delivered: 0, removed: 0, failed: 0 };

const DASHBOARD_PAYLOADS: Record<PushCategory, string> = {
  shift_changes: JSON.stringify({ type: 'dashboard-update', category: 'shift_changes' }),
  absence_decisions: JSON.stringify({ type: 'dashboard-update', category: 'absence_decisions' }),
  wish_reminder: JSON.stringify({ type: 'dashboard-update', category: 'wish_reminder' }),
  wish_approvals: JSON.stringify({ type: 'dashboard-update', category: 'wish_approvals' }),
  absence_approvals: JSON.stringify({ type: 'dashboard-update', category: 'absence_approvals' }),
  wish_decisions: JSON.stringify({ type: 'dashboard-update', category: 'wish_decisions' }),
};

/** Self-test push, not tied to any change, so it bypasses the user's preferences. */
const TEST_PAYLOAD = JSON.stringify({ type: 'dashboard-update', category: 'test' });

/**
 * One user action can write two records that each push on their own: approving
 * a service wish flips the `WishRequest` (wish_decisions) *and* creates the
 * `ShiftEntry` (shift_changes), and assigning a shift does the same in reverse.
 * Both reach the same person within milliseconds.
 *
 * Correlated categories: when a user just received one of a pair, the sibling
 * arriving inside the window is dropped. Unrelated categories and genuinely
 * separate changes (later than the window) are unaffected.
 */
const COALESCE_WINDOW_MS = 15_000;
const CORRELATED_CATEGORIES: Partial<Record<PushCategory, PushCategory>> = {
  shift_changes: 'wish_decisions',
  wish_decisions: 'shift_changes',
};

/** Most recent push per `tenantId:userId` — only read within the short window. */
const lastPushByUser = new Map<string, { category: PushCategory; at: number }>();
const MAX_TRACKED_USERS = 5_000;

function coalesceKey(tenantId: string, userId: string): string {
  return `${tenantId}:${userId}`;
}

/** True when the sibling of `category` was pushed to this user within the window. */
function isCoalesced(tenantId: string, userId: string, category: PushCategory): boolean {
  const sibling = CORRELATED_CATEGORIES[category];
  if (!sibling) return false;
  const last = lastPushByUser.get(coalesceKey(tenantId, userId));
  return Boolean(last && last.category === sibling && (Date.now() - last.at) < COALESCE_WINDOW_MS);
}

function markPushed(tenantId: string, userId: string, category: PushCategory): void {
  const now = Date.now();
  lastPushByUser.set(coalesceKey(tenantId, userId), { category, at: now });
  if (lastPushByUser.size <= MAX_TRACKED_USERS) return;
  for (const [key, entry] of lastPushByUser) {
    if (now - entry.at >= COALESCE_WINDOW_MS) lastPushByUser.delete(key);
  }
}

/** Test hook: clears the coalescing memory so tests start from a clean slate. */
export function resetPushCoalescing(): void {
  lastPushByUser.clear();
}

let unconfiguredWarningLogged = false;

function logStep(message: string, meta: Record<string, unknown> = {}): void {
  console.info(`[web-push] ${message}`, meta);
}

function logProblem(message: string, meta: Record<string, unknown> = {}): void {
  console.warn(`[web-push] ${message}`, meta);
}

/** Logged once per process: without keys every notification would be skipped silently. */
function warnUnconfiguredOnce(): void {
  if (unconfiguredWarningLogged) return;
  unconfiguredWarningLogged = true;
  logProblem('disabled: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY or VAPID_SUBJECT is not set');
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
  category: PushCategory,
  ...records: unknown[]
): void {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return;
  }
  const doctorIds = collectDoctorIds(...records);
  if (doctorIds.length === 0) {
    logStep('skipped: the changed records carry no doctor_id');
    return;
  }

  void resolveTenantIdFromToken(masterDb, dbToken)
    .then((tenantId) => sendDashboardPush(masterDb, tenantId, doctorIds, category))
    .catch((error: unknown) => {
      logProblem('notification trigger failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    });
}

/**
 * Fire-and-forget: notify every active admin who holds `permission` in the
 * tenant behind `dbToken` — used for approval queues, where the recipients are
 * planners rather than the person a record belongs to.
 */
export function notifyApprovers(
  masterDb: Pool,
  dbToken: string | undefined,
  category: PushCategory,
  permission: PermissionKey,
): void {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return;
  }

  void resolveTenantIdFromToken(masterDb, dbToken)
    .then((tenantId) => sendPushToPermission(masterDb, tenantId, permission, category))
    .catch((error: unknown) => {
      logProblem('approver notification failed', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    });
}

function applyVapidDetails(): void {
  webPush.setVapidDetails(
    process.env.VAPID_SUBJECT!.trim(),
    process.env.VAPID_PUBLIC_KEY!.trim(),
    process.env.VAPID_PRIVATE_KEY!.trim(),
  );
}

/**
 * Deliver the neutral dashboard payload to every given subscription.
 * A push service answering 404/410 means the device is gone for good, so the
 * record is dropped; any other failure is counted and logged.
 */
async function deliverSubscriptions(
  masterDb: Pool,
  subscriptions: PushSubscriptionRow[],
  payload: string,
  track?: { tenantId: string; category: PushCategory },
): Promise<PushDeliveryResult> {
  const result: PushDeliveryResult = { ...EMPTY_DELIVERY, subscriptions: subscriptions.length };

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webPush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload, { TTL: 60 });
      result.delivered += 1;
      if (track) markPushed(track.tenantId, subscription.user_id, track.category);
    } catch (error) {
      const failure = error as WebPushFailure;
      if (failure.statusCode === 404 || failure.statusCode === 410) {
        await masterDb.execute('DELETE FROM WebPushSubscription WHERE id = ?', [subscription.id]);
        result.removed += 1;
        return;
      }
      result.failed += 1;
      logProblem('delivery failed', {
        userId: subscription.user_id,
        statusCode: failure.statusCode ?? null,
      });
    }
  }));

  return result;
}

/** Keep only the accounts that still want this kind of message. */
async function filterUserIdsByCategory(
  masterDb: Pool,
  userIds: string[],
  category: PushCategory,
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const placeholders = userIds.map(() => '?').join(', ');
  const [rows] = await masterDb.execute<RowDataPacket[]>(
    `SELECT id, push_preferences FROM app_users WHERE is_active = 1 AND id IN (${placeholders})`,
    userIds,
  );
  return rows
    .filter((row) => wantsPush(normalizePushPreferences(row.push_preferences), category))
    .map((row) => String(row.id));
}

/** Deliver a category payload to every device of the given accounts. */
async function deliverToUserIds(
  masterDb: Pool,
  tenantId: string,
  userIds: string[],
  category: PushCategory,
): Promise<PushDeliveryResult> {
  if (userIds.length === 0) return EMPTY_DELIVERY;

  // Drop accounts that already received the correlated category a moment ago
  // (approving a wish writes both the wish and the shift).
  const targets = userIds.filter((userId) => !isCoalesced(tenantId, userId, category));
  if (targets.length === 0) {
    logStep('skipped: coalesced with the correlated notification', {
      category,
      accounts: userIds.length,
    });
    return EMPTY_DELIVERY;
  }

  const placeholders = targets.map(() => '?').join(', ');
  const [subscriptions] = await masterDb.execute<PushSubscriptionRow[]>(
    `SELECT id, user_id, endpoint, p256dh, auth
     FROM WebPushSubscription
     WHERE tenant_id = ? AND user_id IN (${placeholders})`,
    [tenantId, ...targets],
  );
  if (subscriptions.length === 0) {
    logStep('skipped: no push subscription stored for the affected accounts', {
      accounts: targets.length,
    });
    return EMPTY_DELIVERY;
  }

  return deliverSubscriptions(masterDb, subscriptions, DASHBOARD_PAYLOADS[category], { tenantId, category });
}

export async function sendDashboardPush(
  masterDb: Pool,
  tenantId: string | null,
  doctorIds: string[],
  category: PushCategory,
): Promise<PushDeliveryResult> {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return EMPTY_DELIVERY;
  }
  if (!tenantId) {
    logProblem('skipped: tenant could not be resolved from the db token');
    return EMPTY_DELIVERY;
  }

  const uniqueDoctorIds = [...new Set(doctorIds.filter(Boolean))];
  if (uniqueDoctorIds.length === 0) {
    logStep('skipped: no affected staff');
    return EMPTY_DELIVERY;
  }

  applyVapidDetails();

  const doctorPlaceholders = uniqueDoctorIds.map(() => '?').join(', ');
  const [users] = await masterDb.execute<RowDataPacket[]>(
    `SELECT id, push_preferences FROM app_users WHERE is_active = 1 AND doctor_id IN (${doctorPlaceholders})`,
    uniqueDoctorIds,
  );
  // Only accounts that kept this message category switched on receive a push.
  const userIds = users
    .filter((user) => wantsPush(normalizePushPreferences(user.push_preferences), category))
    .map((user) => String(user.id));
  if (userIds.length === 0) {
    logStep('skipped: no active app account wants this notification', {
      category,
      staff: uniqueDoctorIds.length,
    });
    return EMPTY_DELIVERY;
  }

  const result = await deliverToUserIds(masterDb, tenantId, userIds, category);
  logStep('delivered', { category, ...result });
  return result;
}

/** Push a category payload to an explicit set of accounts (honours preferences). */
export async function sendPushToUsers(
  masterDb: Pool,
  tenantId: string | null,
  userIds: string[],
  category: PushCategory,
): Promise<PushDeliveryResult> {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return EMPTY_DELIVERY;
  }
  if (!tenantId) {
    logProblem('skipped: tenant could not be resolved from the db token');
    return EMPTY_DELIVERY;
  }

  applyVapidDetails();

  const eligible = await filterUserIdsByCategory(masterDb, [...new Set(userIds)], category);
  if (eligible.length === 0) {
    logStep('skipped: no account wants this notification', { category });
    return EMPTY_DELIVERY;
  }

  const result = await deliverToUserIds(masterDb, tenantId, eligible, category);
  logStep('delivered', { category, ...result });
  return result;
}

/** Push to every active admin of the tenant who holds `permission`. */
export async function sendPushToPermission(
  masterDb: Pool,
  tenantId: string | null,
  permission: PermissionKey,
  category: PushCategory,
): Promise<PushDeliveryResult> {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return EMPTY_DELIVERY;
  }
  if (!tenantId) {
    logProblem('skipped: tenant could not be resolved from the db token');
    return EMPTY_DELIVERY;
  }

  // Imported lazily on purpose: a static import would create a module cycle
  // (index → routes → registry → webPush → permissions → index) that breaks
  // `requirePermission`'s evaluation order at boot.
  const { listActiveAdminUserIdsForTenant } = await import('./permissions.js');
  const userIds = await listActiveAdminUserIdsForTenant(masterDb, tenantId, permission);
  if (userIds.length === 0) {
    logStep('skipped: no admin account holds this permission', { category, permission });
    return EMPTY_DELIVERY;
  }

  return sendPushToUsers(masterDb, tenantId, userIds, category);
}

/** Push to every device of a single account — used by the self-test endpoint. */
export async function sendPushToUser(
  masterDb: Pool,
  tenantId: string | null,
  userId: string,
): Promise<PushDeliveryResult> {
  if (!isWebPushConfigured()) {
    warnUnconfiguredOnce();
    return EMPTY_DELIVERY;
  }
  if (!tenantId) {
    logProblem('skipped: tenant could not be resolved from the db token');
    return EMPTY_DELIVERY;
  }

  applyVapidDetails();

  const [subscriptions] = await masterDb.execute<PushSubscriptionRow[]>(
    `SELECT id, user_id, endpoint, p256dh, auth
     FROM WebPushSubscription
     WHERE tenant_id = ? AND user_id = ?`,
    [tenantId, userId],
  );
  if (subscriptions.length === 0) {
    logStep('skipped: no push subscription stored for this account', { userId });
    return EMPTY_DELIVERY;
  }

  const result = await deliverSubscriptions(masterDb, subscriptions, TEST_PAYLOAD);
  logStep('test push delivered', { ...result });
  return result;
}