import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { db, getTenantDb } from '../index.js';
import { broadcastUserEvent, buildRealtimeScope, registerRealtimeClient } from '../utils/realtime.js';
import { getEmailProviderInfo, sendEmail, escapeEmailHtml } from '../utils/email.js';
import { loadUserGroupContext, listUserGroups } from '../utils/tenantGroups.js';
import { parseAllowedTenants, listAccessibleTenantTokens, checkTenantGrant, isUserVisibleToGranter } from '../utils/tenantAccess.js';
import { requirePermission, isSuperAdmin, loadPermissions, clampPermissionsToGranter, diffPermissionChanges, DEFAULT_ADMIN_PERMISSIONS, requireSuperAdmin, denySuperAdmin } from '../utils/permissions.js';
import { logAuthEvent, logPermissionChange, logPersonalDataDeletion, requestContext } from '../utils/auditEvents.js';
import { writeAuditLog } from '../utils/auditLog.js';
import {
  getTwoFactorStatus,
  startTotpSetup,
  confirmTotpSetup,
  disableTwoFactor,
  sendLoginEmailCode,
  verifyLoginSecondFactor,
  maySkipSecondFactor,
  isTotpEnabled,
  verifyCurrentTotp,
} from '../utils/twoFactor.js';
import { describeConnection } from '../utils/trustedNetwork.js';
import {
  isTrustedDeviceToken,
  issueTrustedDeviceToken,
  revokeAllTrustedDevices,
  revokeTrustedDevice,
  listTrustedDevices,
  resolveTrustedDeviceDays,
} from '../utils/trustedDevice.js';
import { coworkGone } from '../utils/coworkDeprecated.js';
import { validatePasswordPolicy, generateCompliantPassword } from '../utils/passwordPolicy.js';
import { isValidPushPreferences } from '../utils/pushPreferences.js';
import { isValidViewPreferences } from '../utils/viewPreferences.js';

const router = express.Router();

// ── Retired feature: CoWork / Jitsi ─────────────────────────────────────────
// CoWork is switched off. This guard must stay registered before any handler
// below so that every `/cowork*` and `/jitsi-token` request is terminated with
// HTTP 410 Gone. See `utils/coworkDeprecated.ts`.
router.use(['/cowork', '/jitsi-token'], coworkGone);

type AuthRequest = Request & { user?: Record<string, unknown> };

// JWT Helper Functions
const JWT_SECRET = process.env.JWT_SECRET;
const TOKEN_EXPIRY = '24h';
// Short-lived token issued after a correct password when 2FA is pending. It is
// NOT a session: it only unlocks the /2fa/verify-login endpoint.
const TWO_FACTOR_TOKEN_EXPIRY = '5m';
// @deprecated CoWork is retired — these Jitsi settings are only read by the
// unreachable handlers kept as reference. Do not add new Jitsi configuration.
const JITSI_JWT_APP_ID = process.env.JITSI_JWT_APP_ID;
const JITSI_JWT_APP_SECRET = process.env.JITSI_JWT_APP_SECRET;
const JITSI_JWT_AUDIENCE = process.env.JITSI_JWT_AUDIENCE || 'jitsi';
const JITSI_JWT_SUB = process.env.JITSI_JWT_SUB;
const parsedJitsiJwtExpirySeconds = parseInt(process.env.JITSI_JWT_EXPIRY_SECONDS || '1800', 10);
const JITSI_JWT_EXPIRY_SECONDS = Math.max(Number.isFinite(parsedJitsiJwtExpirySeconds) ? parsedJitsiJwtExpirySeconds : 1800, 1800);
// @deprecated CoWork is retired — see `router.use(['/cowork', '/jitsi-token'])` above.
const COWORK_INVITE_EXPIRY_MINUTES = parseInt(process.env.COWORK_INVITE_EXPIRY_MINUTES || '10', 10);
const COWORK_ONLINE_WINDOW_SECONDS = parseInt(process.env.COWORK_ONLINE_WINDOW_SECONDS || '120', 10);

// A real bcrypt hash of a random value, compared against when the login e-mail
// is unknown so both branches cost the same. Never matches any input.
const DUMMY_PASSWORD_HASH = '$2a$12$qfBzgnXsPmqQu9sVF7Po2.LUTVD6VSZLKFw2rTNE2vyXUNXmlrl4K';

function createToken(payload: Record<string, unknown>): string {
  return jwt.sign(payload, JWT_SECRET as string, { expiresIn: TOKEN_EXPIRY });
}

function createTwoFactorToken(payload: Record<string, unknown>): string {
  return jwt.sign(payload, JWT_SECRET as string, { expiresIn: TWO_FACTOR_TOKEN_EXPIRY });
}

function verifyToken(token: string): Record<string, unknown> | null {
  try {
    return jwt.verify(token, JWT_SECRET as string) as Record<string, unknown>;
  } catch (e) {
    return null;
  }
}

function resolveAuthPayload(req: Request): Record<string, unknown> | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    return verifyToken(authHeader.substring(7));
  }

  if (typeof req.query?.access_token === 'string' && req.query.access_token) {
    return verifyToken(req.query.access_token);
  }

  return null;
}

function streamAuthMiddleware(req: AuthRequest, res: Response, next: NextFunction): void {
  const payload = resolveAuthPayload(req);
  if (!payload) {
    res.status(401).json({ error: 'Nicht autorisiert' });
    return;
  }

  // Pending 2FA tokens are not sessions (see authMiddleware).
  if (payload.twofactor_pending === true) {
    res.status(401).json({ error: 'Zwei-Faktor-Authentifizierung ausstehend' });
    return;
  }

  req.user = payload;
  next();
}

function parseTenantSlug(allowedTenants: unknown): string {
  if (!allowedTenants) return 'default';

  try {
    const parsed = typeof allowedTenants === 'string' ? JSON.parse(allowedTenants) : allowedTenants;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed[0].toString().toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 40);
    }
  } catch (error) {
    // Fallback below for non-JSON values.
  }

  return allowedTenants.toString().toLowerCase().replace(/[^a-z0-9]/g, '-').slice(0, 40);
}

function usersShareTenantAccess(firstAllowedTenants: unknown, secondAllowedTenants: unknown): boolean {
  const first = parseAllowedTenants(firstAllowedTenants);
  const second = parseAllowedTenants(secondAllowedTenants);

  // Full access (null/empty allow-list) shares access with everyone.
  if (first.fullAccess || second.fullAccess) return true;

  return first.tenantIds.some((tenantId) => second.tenantIds.includes(tenantId));
}

// ── DEPRECATED: CoWork / Jitsi helpers ──────────────────────────────────────
// CoWork is retired. These helpers exist only for the unreachable handlers
// below and for the legacy `CoWorkInvite` cleanup. Do not reuse them.

function buildCoworkRoomName(tenantSlug: string): string {
  return `curaflow-support-${tenantSlug}-${crypto.randomUUID().slice(0, 8)}`;
}

function isUserOnline(lastSeenAt: unknown): boolean {
  if (!lastSeenAt) return false;
  const lastSeen = new Date(lastSeenAt as string).getTime();
  if (Number.isNaN(lastSeen)) return false;
  return Date.now() - lastSeen <= COWORK_ONLINE_WINDOW_SECONDS * 1000;
}

async function expireStaleCoworkInvites(): Promise<void> {
  await db.execute(
    `UPDATE CoWorkInvite
     SET status = 'expired', responded_date = COALESCE(responded_date, UTC_TIMESTAMP())
     WHERE status = 'pending' AND expires_date IS NOT NULL AND expires_date < UTC_TIMESTAMP()`
  );
}

function uuidCompareSql(columnName: string): string {
  return `${columnName} COLLATE utf8mb4_unicode_ci = CAST(? AS CHAR(36) CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci`;
}

function createJitsiToken({ roomName, user }: { roomName: string; user: Record<string, unknown> }): string {
  const now = Math.floor(Date.now() / 1000);

  return jwt.sign({
    aud: JITSI_JWT_AUDIENCE,
    iss: JITSI_JWT_APP_ID,
    sub: JITSI_JWT_SUB,
    room: roomName,
    nbf: now - 10,
    exp: now + JITSI_JWT_EXPIRY_SECONDS,
    context: {
      user: {
        id: user.id,
        name: user.full_name || user.email || 'CuraFlow Admin',
        email: user.email,
        moderator: user.role === 'admin',
      },
    },
  }, JITSI_JWT_APP_SECRET as string, { algorithm: 'HS256' });
}

async function getCoworkAudienceUserIds({ allowedTenants, includeUserIds = [] }: {
  allowedTenants: unknown;
  includeUserIds?: string[];
}): Promise<string[]> {
  const [rows] = await db.execute(
    `SELECT id, allowed_tenants
     FROM app_users
     WHERE is_active = 1 AND role = 'admin'`
  ) as [Record<string, unknown>[], unknown];

  const audience = rows
    .filter((candidate) => usersShareTenantAccess(allowedTenants, candidate.allowed_tenants))
    .map((candidate) => candidate.id as string);

  for (const userId of includeUserIds) {
    if (userId && !audience.includes(userId)) {
      audience.push(userId);
    }
  }

  return audience;
}

// @deprecated CoWork is retired. Kept only for the unreachable handlers below.
async function broadcastCoworkUpdate({ type, actor = null, allowedTenants = null, includeUserIds = [], invite = null }: {
  type: string;
  actor?: Record<string, unknown> | null;
  allowedTenants?: string | null;
  includeUserIds?: string[];
  invite?: Record<string, unknown> | null;
}): Promise<void> {
  const userIds = await getCoworkAudienceUserIds({ allowedTenants, includeUserIds });

  broadcastUserEvent({
    eventName: 'cowork-update',
    userIds,
    payload: {
      type,
      changedAt: new Date().toISOString(),
      actor: actor ? {
        id: actor.id || null,
        email: actor.email || null,
      } : null,
      invite: invite ? {
        id: invite.id || null,
        roomName: invite.roomName || null,
        status: invite.status || null,
      } : null,
    },
  });
}

// ─── Session state (revocation) ─────────────────────────────────────────────
// A JWT is a bearer credential valid for 24 h. Without a server-side state
// check, deactivating an account or changing/resetting its password left every
// issued token fully usable (there is no session store). The state is cached
// for a few seconds so revocation lands quickly without a master-DB query on
// every single request.
const SESSION_STATE_TTL_MS = 30_000;

interface SessionState {
  active: boolean;
  tokenVersion: number;
  expiresAt: number;
}

const sessionStateCache = new Map<string, SessionState>();

/** Drop the cached revocation state for a user (call after any auth change). */
export function invalidateSessionState(userId: string): void {
  sessionStateCache.delete(userId);
}

async function loadSessionState(userId: string): Promise<SessionState> {
  const cached = sessionStateCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }
  const [rows] = await db.execute(
    'SELECT is_active, token_version FROM app_users WHERE id = ? LIMIT 1',
    [userId],
  ) as [Record<string, unknown>[], unknown];
  const row = rows[0];
  const state: SessionState = {
    active: !!row && (row.is_active === 1 || row.is_active === true),
    tokenVersion: Number(row?.token_version ?? 0) || 0,
    expiresAt: Date.now() + SESSION_STATE_TTL_MS,
  };
  sessionStateCache.set(userId, state);
  return state;
}

export type SessionAuthResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; status: number; error: string };

/**
 * Authenticate a bearer token as a *session*: valid signature, not a pending
 * 2FA token, an active account, and no password change since the token was
 * issued. Shared by `authMiddleware` and the `/api/db` handler so every
 * token-accepting surface applies the same rules.
 */
export async function authenticateSession(token: string | undefined): Promise<SessionAuthResult> {
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    return { ok: false, status: 401, error: 'Token ungültig oder abgelaufen' };
  }

  // A pending 2FA token is NOT a session: it only unlocks /2fa/verify-login.
  if (payload.twofactor_pending === true) {
    return { ok: false, status: 401, error: 'Zwei-Faktor-Authentifizierung ausstehend' };
  }

  const userId = payload.sub ? String(payload.sub) : '';
  if (!userId) {
    return { ok: false, status: 401, error: 'Token ungültig oder abgelaufen' };
  }

  let state: SessionState;
  try {
    state = await loadSessionState(userId);
  } catch (err) {
    // Fail closed: an unavailable revocation check must not authenticate.
    console.error('[auth] session state lookup failed:', (err as Error).message);
    return { ok: false, status: 503, error: 'Sitzungsprüfung nicht möglich' };
  }

  if (!state.active) {
    return { ok: false, status: 401, error: 'Konto ist deaktiviert' };
  }
  if (Number(payload.tv ?? 0) !== state.tokenVersion) {
    return { ok: false, status: 401, error: 'Sitzung abgelaufen. Bitte erneut anmelden.' };
  }

  return { ok: true, payload };
}

/**
 * Issue a replacement session token for the *acting* session.
 *
 * A self-service password change bumps `token_version`, which revokes every
 * token of the account — including the one the client is currently using.
 * Returning a fresh token keeps the acting session alive while every other
 * session stays revoked.
 */
async function reissueSessionToken(user: Record<string, unknown> | undefined): Promise<string | null> {
  const userId = user?.sub ? String(user.sub) : '';
  if (!userId) return null;

  const [rows] = await db.execute(
    'SELECT token_version FROM app_users WHERE id = ? LIMIT 1',
    [userId],
  ) as [Record<string, unknown>[], unknown];

  return createToken({
    sub: userId,
    email: user?.email,
    role: user?.role,
    doctor_id: user?.doctor_id,
    tv: Number(rows[0]?.token_version ?? 0) || 0,
  });
}

// Middleware to verify authentication
export async function authMiddleware(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Nicht autorisiert' });
    return;
  }

  const result = await authenticateSession(authHeader.substring(7));
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  req.user = result.payload;
  next();
}

// Middleware to verify admin role
export function adminMiddleware(req: AuthRequest, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Nur Administratoren haben Zugriff' });
    return;
  }
  next();
}

// Sanitize user object (remove sensitive data)
function sanitizeUser(user: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!user) return null;
  
  const { password_hash, totp_secret, ...safe } = user;
  
  // Parse JSON fields
  const jsonFields = ['allowed_tenants', 'allowed_groups', 'group_admin_groups', 'collapsed_sections', 'schedule_hidden_rows', 'wish_hidden_doctors', 'permissions', 'push_preferences', 'schedule_custom_doctor_order', 'view_preferences'];
  for (const field of jsonFields) {
    if (safe[field] && typeof safe[field] === 'string') {
      try {
        safe[field] = JSON.parse(safe[field] as string);
      } catch (e) {}
    }
  }
  
  // Convert boolean fields
  const boolFields = ['schedule_show_sidebar', 'schedule_show_time_account', 'schedule_initials_only', 'schedule_sort_doctors_alphabetically', 'highlight_my_name', 'wish_show_occupied', 'wish_show_absences', 'is_active', 'must_change_password', 'email_verified'];
  for (const field of boolFields) {
    if (safe[field] !== undefined) {
      safe[field] = !!safe[field];
    }
  }
  
  // Super-admin flag (read-only, calculated from env)
  (safe as Record<string, unknown>).is_super_admin = isSuperAdmin(safe.email as string);

  // Effective two-factor state, not the raw TINYINT columns: `enabled` means
  // the flags are set AND a confirmed secret exists. Clients can therefore act
  // on a plain boolean without knowing the enrolment internals.
  (safe as Record<string, unknown>).two_factor_enabled = getTwoFactorStatus(user as never).enabled;

  return safe;
}

function generateTemporaryPassword(): string {
  return generateCompliantPassword(16);
}

/** Sort modes accepted for `schedule_doctor_sort_mode`. Mirrors `DoctorSortMode`. */
const VALID_DOCTOR_SORT_MODES = ['order', 'fullName', 'lastName', 'custom'];

/** Upper bound for the personal doctor order, well above any real team size. */
const MAX_CUSTOM_ORDER_ENTRIES = 500;

/**
 * Validates the personal staff order (`schedule_custom_doctor_order`).
 *
 * It is a plain array of `Doctor.id` values, stored as JSON. Anything that is
 * not an id string would end up in the sort comparator, so it is rejected
 * here rather than silently ignored on read.
 */
function isValidCustomDoctorOrder(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  if (value.length > MAX_CUSTOM_ORDER_ENTRIES) return false;
  return value.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 64);
}

// Load the requesting admin's ("granter's") authoritative permissions from the
// master DB by their user id — NOT from `req.user` (the JWT carries no
// `permissions`, so `loadPermissions(req.user)` would hit the lockout-safe
// branch and return ALL_PERMISSIONS_TRUE, enabling privilege escalation).
// Returns null for a non-existent / inactive / non-admin granter.
async function loadGranterPermissions(granterUser: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const [rows] = await db.execute(
    'SELECT email, role, is_active, permissions FROM app_users WHERE id = ?',
    [granterUser?.sub],
  ) as [Record<string, unknown>[], unknown];
  const row = rows[0];
  if (!row || !row.is_active || row.role !== 'admin') return null;
  return loadPermissions({ ...row, role: row.role, permissions: row.permissions });
}

// Load the requesting admin's ("granter's") authoritative allowed_tenants from
// the master DB. Used to clamp tenant grants at user creation so a restricted
// admin can never grant a tenant they cannot access themselves. Returns the raw
// column value (null/''/[] ⇒ full access via parseAllowedTenants).
async function loadGranterAllowedTenants(granterUser: Record<string, unknown>): Promise<unknown> {
  const [rows] = await db.execute(
    'SELECT allowed_tenants FROM app_users WHERE id = ?',
    [granterUser?.sub],
  ) as [Record<string, unknown>[], unknown];
  return rows[0]?.allowed_tenants ?? null;
}

interface ManageableTarget {
  id: string;
  email: string;
  role: string;
  allowed_tenants: unknown;
}

type ManageableTargetResult =
  | { ok: true; target: ManageableTarget }
  | { ok: false; status: number; error: string };

/**
 * Authorize a user-administration action against its target account.
 *
 * `requirePermission('can_manage_users')` only proves that the *actor* may
 * manage users. Without a target check, an admin scoped to one department can
 * rewrite, reset or delete any account in any tenant — including super-admins.
 * This loads the target row from the DB and fails closed:
 * missing target (404), super-admin target for a non-super-admin actor (403),
 * or a target outside the actor's tenant scope (403).
 */
async function loadManageableTarget(
  actor: Record<string, unknown> | undefined,
  userId: string,
): Promise<ManageableTargetResult> {
  const [rows] = await db.execute(
    'SELECT id, email, role, allowed_tenants FROM app_users WHERE id = ?',
    [userId],
  ) as [Record<string, unknown>[], unknown];

  const row = rows[0];
  if (!row) {
    return { ok: false, status: 404, error: 'Benutzer nicht gefunden' };
  }

  const target: ManageableTarget = {
    id: String(row.id),
    email: String(row.email ?? ''),
    role: String(row.role ?? 'user'),
    allowed_tenants: row.allowed_tenants,
  };

  // Super-admin accounts are never manageable by a lesser admin: they hold the
  // master-DB and Tisoware surfaces and are identified by an env allow-list.
  if (isSuperAdmin(target.email) && !isSuperAdmin(actor?.email as string | undefined)) {
    return { ok: false, status: 403, error: 'Kein Zugriff auf dieses Konto' };
  }

  const granterAllowedTenants = await loadGranterAllowedTenants(actor ?? {});
  if (!isUserVisibleToGranter(granterAllowedTenants, target.allowed_tenants)) {
    return { ok: false, status: 403, error: 'Kein Zugriff auf dieses Konto' };
  }

  return { ok: true, target };
}

async function sendTemporaryPasswordEmail({ email, fullName, tempPassword }: {
  email: string;
  fullName: string;
  tempPassword: string;
}): Promise<void> {
  const providerInfo = getEmailProviderInfo();
  if (!providerInfo.configured) {
    const error = new Error('E-Mail nicht konfiguriert. Bitte BREVO_API_KEY oder SMTP_HOST + SMTP_USER + SMTP_PASS setzen.');
    (error as unknown as Record<string, unknown>).statusCode = 503;
    throw error;
  }

  const displayName = fullName?.trim() || email;
  const appUrl = (process.env.APP_URL || process.env.PUBLIC_APP_URL || '').replace(/\/$/, '');
  const loginHint = appUrl
    ? `<p>Login: <a href="${appUrl}">${appUrl}</a></p>`
    : '<p>Bitte melden Sie sich in CuraFlow mit dem neuen Passwort an.</p>';

  await sendEmail({
    to: email,
    subject: 'CuraFlow: Neues temporäres Passwort',
    text: [
      `Hallo ${displayName},`,
      '',
      'für Ihr CuraFlow-Konto wurde ein neues temporäres Passwort erstellt.',
      `Temporäres Passwort: ${tempPassword}`,
      '',
      'Bitte melden Sie sich damit an und ändern Sie Ihr Passwort direkt anschließend.',
      appUrl ? `Login: ${appUrl}` : '',
    ].filter(Boolean).join('\n'),
    html: `
      <p>Hallo ${escapeEmailHtml(displayName)},</p>
      <p>für Ihr CuraFlow-Konto wurde ein neues temporäres Passwort erstellt.</p>
      <p><strong>Temporäres Passwort:</strong> ${tempPassword}</p>
      <p>Bitte melden Sie sich damit an und ändern Sie Ihr Passwort direkt anschließend.</p>
      ${loginHint}
    `,
  });
}

// ============ LOGIN ============
router.post('/login', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      res.status(400).json({ error: 'Email und Passwort erforderlich' });
      return;
    }
    
    const normalizedEmail = email.toLowerCase().trim();
    const context = requestContext(req);

    const [rows] = await db.execute(
      'SELECT * FROM app_users WHERE email = ? AND is_active = 1',
      [normalizedEmail]
    ) as [Record<string, unknown>[], unknown];
    
    if (rows.length === 0) {
      // Burn the same bcrypt cost as a real comparison. Without it the response
      // time reveals whether the address exists, turning login into a staff
      // e-mail enumeration oracle.
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);

      // P1: failed authentication attempts are protocoled so that brute-force
      // attacks and account probing become detectable (Abschnitt 5.2a).
      await logAuthEvent(db, {
        action: 'login',
        result: 'failure',
        attemptedEmail: normalizedEmail,
        reason: 'unknown_user',
        context,
      });
      res.status(401).json({ error: 'Ungültige Anmeldedaten' });
      return;
    }
    
    const user = rows[0];
    const validPassword = await bcrypt.compare(password, user.password_hash as string);
    
    if (!validPassword) {
      await logAuthEvent(db, {
        action: 'login',
        result: 'failure',
        actorId: user.id as string,
        attemptedEmail: normalizedEmail,
        reason: 'invalid_password',
        context,
      });
      res.status(401).json({ error: 'Ungültige Anmeldedaten' });
      return;
    }
    
    // Update last login and presence for CoWork online detection.
    await db.execute(
      'UPDATE app_users SET last_login = NOW(), last_seen_at = NOW() WHERE id = ?',
      [user.id]
    );

    // Two-factor: when enabled, the password alone is not enough. Issue a
    // short-lived pending token (NOT a session) and require the second factor
    // via /2fa/verify-login before a real JWT is returned.
    //
    // Two independent bypasses skip the second factor, both evaluated
    // server-side (a client-supplied flag would be trivially forgeable):
    //  1. Trusted network — the client IP is inside the hospital LAN
    //     (TRUSTED_NETWORKS).
    //  2. Trusted device — this browser presented a valid, unexpired device
    //     token issued after a previous successful second factor. Covers
    //     logins from outside the LAN without weakening the first login.
    //
    // Neither applies to super-admins: they can read arbitrary external HR data
    // or dump the master database, so their second factor is unconditional
    // (see `maySkipSecondFactor`).
    const twoFactorStatus = getTwoFactorStatus(user as never);
    const connection = describeConnection(req);
    const isPrivileged = isSuperAdmin(typeof user.email === 'string' ? user.email : null);
    const trustedNetwork = connection.matched;
    // Skipped entirely for super-admins: the bypass is denied by policy, so the
    // lookup would only waste a query (and touch last_used_date for nothing).
    const trustedDevice = !isPrivileged && twoFactorStatus.enabled
      ? await isTrustedDeviceToken({ pool: db, userId: String(user.id), rawToken: req.body?.trustedDeviceToken })
      : false;
    const bypassTwoFactor = maySkipSecondFactor({ isPrivileged, trustedNetwork, trustedDevice });

    // A super-admin cannot satisfy "second factor always" without having
    // enrolled. Refusing the login would deadlock them — enrolment needs a
    // session — so the gap is logged and surfaced through
    // `two_factor_enabled` in the user payload, where the account menu turns it
    // into a visible prompt.
    if (isPrivileged && !twoFactorStatus.enabled) {
      console.warn('[Auth] Super-admin without two-factor enrolled', { userId: user.id });
    }

    // Record the origin of every credential-valid login. Which address the
    // server evaluates decides whether the LAN bypass can work at all, and
    // that depends on the number of proxies in front of the app — a mismatch
    // is invisible from the client side. Deliberately logged by user id only
    // (no email/name): the IP plus the verdict is all the diagnosis needs.
    console.log('[Auth] Login origin', {
      userId: user.id,
      clientIp: connection.clientIp,
      verdict: connection.verdict,
      socketRemoteAddress: connection.socketRemoteAddress,
      trustProxy: connection.trustProxy,
      trustedNetworksEnabled: connection.trustedNetworks.enabled,
      matchedNetwork: connection.matchedNetwork,
      isPrivileged,
      trustedNetwork,
      trustedDevice,
      secondFactorRequired: twoFactorStatus.enabled && !bypassTwoFactor,
    });

    if (twoFactorStatus.enabled && !bypassTwoFactor) {
      const twoFactorToken = createTwoFactorToken({
        sub: user.id,
        email: user.email,
        role: user.role,
        doctor_id: user.doctor_id,
        twofactor_pending: true,
      });
      res.json({
        requiresTwoFactor: true,
        twoFactorToken,
        methods: twoFactorStatus.emailFallbackAvailable ? ['totp', 'email'] : ['totp'],
      });
      return;
    }

    // 2FA is voluntary: a user without 2FA logs in directly with the password.
    // There is deliberately no enrolment deadline and no "setup required" flag —
    // enabling 2FA is an opt-in action from the account menu.
    //
    // `app_users.two_factor_setup_required_by` is a legacy column from the
    // removed grace-period rollout. It is no longer read or written.
    const token = createToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      doctor_id: user.doctor_id,
      // Session generation: bumping `app_users.token_version` revokes every
      // token issued before a password change or reset.
      tv: Number(user.token_version ?? 0) || 0,
    });
    
    await logAuthEvent(db, {
      action: 'login',
      result: 'success',
      actorId: user.id as string,
      context,
    });

    res.json({
      token,
      user: sanitizeUser(user),
      must_change_password: !!user.must_change_password,
    });
  } catch (error) {
    next(error);
  }
});

// ============ LOGOUT ============
// Sessions are stateless JWTs, so there is nothing to invalidate server-side.
// The endpoint exists so the client can record the logout before it discards
// its token (P1: Anmeldung/Abmeldung).
router.post('/logout', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    await logAuthEvent(db, {
      action: 'logout',
      result: 'success',
      actorId: authReq.user?.sub as string | undefined,
      context: requestContext(req),
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// ============ TWO-FACTOR: VERIFY LOGIN ============
// Exchanges a short-lived pending token (from /login) plus a valid second
// factor for a real session JWT.
router.post('/2fa/verify-login', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { twoFactorToken, code, method = 'totp', rememberDevice = false } = req.body;

    if (!twoFactorToken || !code) {
      res.status(400).json({ error: 'twoFactorToken und Code erforderlich' });
      return;
    }
    if (method !== 'totp' && method !== 'email') {
      res.status(400).json({ error: 'Ungueltige Methode' });
      return;
    }

    const payload = verifyToken(twoFactorToken);
    if (!payload || payload.twofactor_pending !== true) {
      res.status(401).json({ error: 'Sitzung abgelaufen. Bitte erneut anmelden.' });
      return;
    }

    const [rows] = await db.execute(
      'SELECT * FROM app_users WHERE id = ? AND is_active = 1',
      [payload.sub]
    ) as [Record<string, unknown>[], unknown];
    const user = rows[0];
    if (!user) {
      res.status(401).json({ error: 'Sitzung abgelaufen. Bitte erneut anmelden.' });
      return;
    }

    try {
      await verifyLoginSecondFactor({ pool: db, user: user as never, code, method });
    } catch (error) {
      await logAuthEvent(db, {
        action: 'login_2fa',
        result: 'failure',
        actorId: user.id as string,
        reason: 'invalid_second_factor',
        context: requestContext(req),
      });
      throw error;
    }

    const token = createToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      doctor_id: user.doctor_id,
      tv: Number(user.token_version ?? 0) || 0,
    });

    await logAuthEvent(db, {
      action: 'login_2fa',
      result: 'success',
      actorId: user.id as string,
      context: requestContext(req),
    });

    // Opt-in "remember this browser": the second factor was just proven, so
    // this is the only point where a device token may be issued. The raw token
    // goes to the browser; the database keeps only its hash.
    let trustedDeviceToken: string | undefined;
    let trustedDeviceExpires: string | undefined;
    if (rememberDevice === true) {
      const issued = await issueTrustedDeviceToken({
        pool: db,
        userId: String(user.id),
        userAgent: req.headers['user-agent'],
      });
      trustedDeviceToken = issued.token;
      trustedDeviceExpires = issued.expiresDate.toISOString();
    }

    res.json({
      token,
      user: sanitizeUser(user),
      must_change_password: !!user.must_change_password,
      ...(trustedDeviceToken ? { trustedDeviceToken, trustedDeviceExpires } : {}),
    });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode) {
      res.status(statusCode).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

// ============ TWO-FACTOR: SEND EMAIL CODE ============
// Requires the pending token so an attacker cannot spam codes for arbitrary users.
router.post('/2fa/send-email-code', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { twoFactorToken } = req.body;
    if (!twoFactorToken) {
      res.status(400).json({ error: 'twoFactorToken erforderlich' });
      return;
    }

    const payload = verifyToken(twoFactorToken);
    if (!payload || payload.twofactor_pending !== true) {
      res.status(401).json({ error: 'Sitzung abgelaufen. Bitte erneut anmelden.' });
      return;
    }

    const [rows] = await db.execute(
      'SELECT * FROM app_users WHERE id = ? AND is_active = 1',
      [payload.sub]
    ) as [Record<string, unknown>[], unknown];
    const user = rows[0];
    if (!user) {
      res.status(401).json({ error: 'Sitzung abgelaufen. Bitte erneut anmelden.' });
      return;
    }

    await sendLoginEmailCode({ pool: db, user: user as never });
    res.json({ data: { sent: true } });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode) {
      res.status(statusCode).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

// ============ TWO-FACTOR: SETUP (start) ============
// Authenticated. Generates a pending TOTP secret + otpauth URI for the QR code.
//
// Re-binding an EXISTING factor requires a currently-valid code: the call below
// overwrites `totp_secret`, so without proof of possession a stolen session
// could point the second factor at an attacker-known authenticator, lock the
// real owner out, and defeat the super-admin "always present a second factor"
// rule.
router.post('/2fa/setup', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.sub as string;
    const accountName = (authReq.user?.email as string) || userId;

    if (await isTotpEnabled(db, userId)) {
      const code = typeof req.body?.code === 'string' ? req.body.code : '';
      if (!code) {
        res.status(403).json({
          error: 'Für die Neueinrichtung ist der aktuelle Bestätigungscode erforderlich',
          requiresCurrentCode: true,
        });
        return;
      }
      if (!(await verifyCurrentTotp({ pool: db, userId, code }))) {
        res.status(401).json({ error: 'Code ungueltig oder abgelaufen' });
        return;
      }
    }

    const { secret, otpauthUri } = await startTotpSetup({ pool: db, userId, accountName });
    res.json({ data: { secret, otpauthUri } });
  } catch (error) {
    next(error);
  }
});

// ============ TWO-FACTOR: SETUP (confirm) ============
router.post('/2fa/verify-setup', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const { code } = req.body;
    if (!code) {
      res.status(400).json({ error: 'Code erforderlich' });
      return;
    }
    await confirmTotpSetup({ pool: db, userId: authReq.user?.sub as string, code });
    res.json({ data: { enabled: true } });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode) {
      res.status(statusCode).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

// ============ TWO-FACTOR: DISABLE ============
// Super-admins are excluded: they must always present the second factor at
// login, so letting them switch 2FA off would cancel that requirement. See
// `denySuperAdmin`.
router.post('/2fa/disable', authMiddleware, denySuperAdmin(), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const { code } = req.body;
    if (!code) {
      res.status(400).json({ error: 'Code erforderlich' });
      return;
    }
    await disableTwoFactor({ pool: db, userId: authReq.user?.sub as string, code });

    // Trusted devices were issued to skip the second factor. With 2FA off they
    // have no purpose left, and leaving them would re-arm silently if 2FA is
    // enabled again later.
    await revokeAllTrustedDevices(db, String(authReq.user?.sub));

    res.json({ data: { enabled: false } });
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode) {
      res.status(statusCode).json({ error: (error as Error).message });
      return;
    }
    next(error);
  }
});

// ============ REGISTER (Admin only) ============
/**
 * P2: creating or reactivating an admin assigns a role plus a permission set,
 * which is a permission change. Paths that do not touch the admin role (plain
 * user creation) are not a permission change and are skipped — as is any
 * assignment that leaves role and permissions untouched.
 */
async function logAdminRoleAssignment(
  actor: AuthRequest,
  targetUserId: string,
  roleBefore: string | null,
  target: Record<string, unknown> | undefined,
  permissionsBefore?: unknown,
): Promise<void> {
  if (!target) return;
  const roleAfter = (target.role as string | undefined) ?? null;
  if (roleBefore !== 'admin' && roleAfter !== 'admin') return;

  const { granted, revoked } = diffPermissionChanges(permissionsBefore, target.permissions);
  await logPermissionChange(db, {
    actorId: actor.user?.sub as string,
    targetUserId,
    roleBefore,
    roleAfter,
    granted,
    revoked,
  });
}

router.post('/register', authMiddleware, requirePermission('can_manage_users'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { email, password, full_name, role = 'user', doctor_id, allowed_tenants } = req.body;
    const authReq = req as AuthRequest;
    
    if (!email || !password) {
      res.status(400).json({ error: 'Email und Passwort erforderlich' });
      return;
    }

    const policyResult = validatePasswordPolicy(password);
    if (!policyResult.valid) {
      res.status(422).json({ error: policyResult.errors[0].message, details: policyResult.errors });
      return;
    }
    
    // Permission inheritance (F1): if the new user is an admin, load the
    // granter's AUTHORITATIVE permissions from the DB (not the JWT — the JWT
    // has no `permissions`, so the old `loadPermissions(req.user)` returned
    // ALL_PERMISSIONS_TRUE and let a restricted granter create a full admin).
    // A new admin can never hold a permission the granter lacks.
    let permissions: string | null = null;
    if (role === 'admin') {
      const granterPerms = await loadGranterPermissions(authReq.user!);
      permissions = JSON.stringify(granterPerms ?? DEFAULT_ADMIN_PERMISSIONS);
    }

    // Tenant scoping (mandatory): a new account must be granted at least one
    // tenant. Previously allowed_tenants was omitted on INSERT, defaulting to
    // NULL ⇒ full access to every tenant — the "new admin/user sees all
    // tenants" bug. Fail-closed; a restricted granter may only grant tenants
    // they themselves hold.
    const granterAllowedTenants = await loadGranterAllowedTenants(authReq.user!);
    const tenantGrant = checkTenantGrant(allowed_tenants, granterAllowedTenants);
    if (!tenantGrant.ok) {
      res.status(tenantGrant.reason === 'empty' ? 422 : 403).json({
        error: tenantGrant.reason === 'empty'
          ? 'Mindestens ein Mandant muss zugewiesen werden'
          : 'Kein Zugriff auf einen der gewählten Mandanten',
      });
      return;
    }
    const allowedTenantsJson = JSON.stringify(tenantGrant.tenants);

    // Check if user exists
    const [existing] = await db.execute(
      'SELECT id, is_active, role, permissions FROM app_users WHERE email = ?',
      [email.toLowerCase().trim()]
    ) as [Record<string, unknown>[], unknown];
    
    if (existing.length > 0) {
      const existingUser = existing[0];
      if (existingUser.is_active) {
        res.status(409).json({ error: 'Benutzer existiert bereits' });
        return;
      }
      // Soft-deleted user → reaktivieren mit neuen Daten
      const password_hash = await bcrypt.hash(password, 12);
      await db.execute(
        `UPDATE app_users
            SET password_hash = ?, full_name = ?, role = ?,
                doctor_id = ?, is_active = 1, updated_date = NOW(),
                email_verified = 0,
                allowed_tenants = ?,
                permissions = COALESCE(?, permissions)
          WHERE id = ?`,
        [password_hash, full_name || '', role, doctor_id || null, allowedTenantsJson, permissions, existingUser.id]
      );
      const [updated] = await db.execute('SELECT * FROM app_users WHERE id = ?', [existingUser.id]) as [Record<string, unknown>[], unknown];
      await logAdminRoleAssignment(
        authReq,
        existingUser.id as string,
        (existingUser.role as string | undefined) ?? null,
        updated[0],
        existingUser.permissions,
      );
      res.status(201).json({ user: sanitizeUser(updated[0]) });
      return;
    }
    
    // Hash password
    const password_hash = await bcrypt.hash(password, 12);
    const id = crypto.randomUUID();
    
    await db.execute(
      `INSERT INTO app_users (id, email, password_hash, full_name, role, doctor_id, is_active, allowed_tenants, permissions) 
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [id, email.toLowerCase().trim(), password_hash, full_name || '', role, doctor_id || null, allowedTenantsJson, permissions]
    );
    
    const [newUser] = await db.execute('SELECT * FROM app_users WHERE id = ?', [id]) as [Record<string, unknown>[], unknown];
    
    await logAdminRoleAssignment(authReq, id, null, newUser[0]);

    res.status(201).json({ user: sanitizeUser(newUser[0]) });
  } catch (error) {
    next(error);
  }
});

// ============ ME (Get current user) ============
router.get('/me', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const [rows] = await db.execute(
      'SELECT * FROM app_users WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];
    
    if (rows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }
    
    res.json(sanitizeUser(rows[0]));
  } catch (error) {
    next(error);
  }
});

// ============ CONNECTION DIAGNOSTICS ============
// Reports what the server actually sees about the caller's network origin:
// the address the trusted-network decision uses, the forwarding chain it was
// taken from, the raw TCP peer, and the resulting internal/external verdict.
//
// Restricted to **super-admins**: the payload describes the proxy topology in
// front of the app (peer address, forwarded chain, configured networks). That
// is deployment knowledge, not tenant administration.
router.get('/connection-info', authMiddleware, requireSuperAdmin(), (req: Request, res: Response): void => {
  res.json(describeConnection(req));
});

// ============ TRUSTED DEVICES ============
// Management surface for the "diesem Gerät vertrauen" feature. Every handler is
// scoped to the calling user: the device id alone can never reach another
// account's row (the queries all carry `AND user_id = ?`).
router.get('/trusted-devices', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const devices = await listTrustedDevices(db, String(authReq.user?.sub));
    res.json({ devices, validDays: resolveTrustedDeviceDays() });
  } catch (error) {
    next(error);
  }
});

router.delete('/trusted-devices/:deviceId', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const removed = await revokeTrustedDevice({
      pool: db,
      userId: String(authReq.user?.sub),
      deviceId: String(req.params.deviceId),
    });
    if (!removed) {
      res.status(404).json({ error: 'Gerät nicht gefunden' });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// ============ UPDATE ME ============
router.patch('/me', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { data } = req.body;
    const authReq = req as AuthRequest;
    
    if (!data || Object.keys(data).length === 0) {
      res.status(400).json({ error: 'Keine Daten zum Aktualisieren' });
      return;
    }
    
    // Whitelist allowed fields for self-update
    const allowedFields = [
      'full_name', 'theme', 'section_config', 'collapsed_sections',
      'schedule_hidden_rows', 'schedule_show_sidebar', 'schedule_show_time_account', 'highlight_my_name',
      'grid_font_size', 'wish_show_occupied', 'wish_show_absences', 'wish_hidden_doctors', 'wish_default_position',
      'schedule_initials_only', 'schedule_sort_doctors_alphabetically',
      'schedule_name_mode_week', 'schedule_name_mode_day',
      'schedule_doctor_sort_mode', 'schedule_custom_doctor_order', 'schedule_time_display_mode',
      'staff_plan_chip_label_mode',
      'wish_hours_display', 'push_preferences', 'view_preferences',
      'auto_logout_minutes', 'auto_logout_disabled_until'
    ];

    // Validate name-mode values before persisting
    const validNameModes = ['adaptive', 'initials', 'fullName', 'lastName', 'lastNameWithInitial'];
    for (const key of ['schedule_name_mode_week', 'schedule_name_mode_day']) {
      const value = (data as Record<string, unknown>)[key];
      if (value !== undefined && !validNameModes.includes(value as string)) {
        res.status(400).json({ error: `Ungültiger Wert für ${key}` });
        return;
      }
    }

    // Validate sort-mode values before persisting
    const validSortModes = VALID_DOCTOR_SORT_MODES;
    if (data.schedule_doctor_sort_mode !== undefined && !validSortModes.includes(data.schedule_doctor_sort_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_doctor_sort_mode' });
      return;
    }

    // Validate the personal staff order (sort mode "custom").
    const customDoctorOrder = (data as Record<string, unknown>).schedule_custom_doctor_order;
    if (customDoctorOrder !== undefined && customDoctorOrder !== null && !isValidCustomDoctorOrder(customDoctorOrder)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_custom_doctor_order' });
      return;
    }

    // Validate the time display mode (none | time | timeslot).
    const validTimeDisplayModes = ['none', 'time', 'timeslot'];
    if (data.schedule_time_display_mode !== undefined && !validTimeDisplayModes.includes(data.schedule_time_display_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_time_display_mode' });
      return;
    }

    // Validate the Mitarbeiterplan chip label (abbreviation | timeslot | time).
    const validChipLabelModes = ['abbreviation', 'timeslot', 'time'];
    if (data.staff_plan_chip_label_mode !== undefined && !validChipLabelModes.includes(data.staff_plan_chip_label_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für staff_plan_chip_label_mode' });
      return;
    }

    // Validate auto-logout preferences before persisting.
    const autoLogoutMinutes = (data as Record<string, unknown>).auto_logout_minutes;
    if (autoLogoutMinutes !== undefined && autoLogoutMinutes !== null) {
      const allowedMinutes = [15, 30, 60];
      if (typeof autoLogoutMinutes !== 'number' || !allowedMinutes.includes(autoLogoutMinutes)) {
        res.status(400).json({ error: 'Ungültiger Wert für auto_logout_minutes' });
        return;
      }
    }
    const autoLogoutDisabledUntil = (data as Record<string, unknown>).auto_logout_disabled_until;
    if (autoLogoutDisabledUntil !== undefined && autoLogoutDisabledUntil !== null) {
      if (typeof autoLogoutDisabledUntil !== 'string' || Number.isNaN(Date.parse(autoLogoutDisabledUntil))) {
        res.status(400).json({ error: 'Ungültiger Wert für auto_logout_disabled_until' });
        return;
      }
    }
    
    // Validate the Wunschkiste hours preference before persisting. Accepts an
    // object (stored as JSON) or a JSON string.
    const wishHoursDisplay = (data as Record<string, unknown>).wish_hours_display;
    if (wishHoursDisplay !== undefined && wishHoursDisplay !== null) {
      let parsedHours: unknown = wishHoursDisplay;
      if (typeof wishHoursDisplay === 'string') {
        try {
          parsedHours = JSON.parse(wishHoursDisplay);
        } catch {
          res.status(400).json({ error: 'Ungültiger Wert für wish_hours_display' });
          return;
        }
      }
      const candidate = parsedHours as Record<string, unknown> | null;
      const validPeriods = ['week', 'month', 'both'];
      const metrics = candidate?.metrics as Record<string, unknown> | undefined;
      const metricsValid = metrics === undefined
        || (typeof metrics === 'object' && metrics !== null
          && Object.values(metrics).every((value) => typeof value === 'boolean'));
      if (!candidate || typeof candidate !== 'object'
        || (candidate.enabled !== undefined && typeof candidate.enabled !== 'boolean')
        || (candidate.period !== undefined && !validPeriods.includes(candidate.period as string))
        || !metricsValid) {
        res.status(400).json({ error: 'Ungültiger Wert für wish_hours_display' });
        return;
      }
    }

    // Validate the push preferences: a JSON object of known categories mapped
    // to booleans. Accepts an object (stored as JSON) or a JSON string.
    const pushPreferences = (data as Record<string, unknown>).push_preferences;
    if (pushPreferences !== undefined && pushPreferences !== null) {
      let parsedPreferences: unknown = pushPreferences;
      if (typeof pushPreferences === 'string') {
        try {
          parsedPreferences = JSON.parse(pushPreferences);
        } catch {
          res.status(400).json({ error: 'Ungültiger Wert für push_preferences' });
          return;
        }
      }
      if (!isValidPushPreferences(parsedPreferences)) {
        res.status(400).json({ error: 'Ungültiger Wert für push_preferences' });
        return;
      }
    }

    // Validate the per-page view state. Page keys and value shapes are fixed
    // (see utils/viewPreferences.ts); a page cannot store arbitrary data.
    const viewPreferences = (data as Record<string, unknown>).view_preferences;
    if (viewPreferences !== undefined && viewPreferences !== null) {
      if (!isValidViewPreferences(viewPreferences)) {
        res.status(400).json({ error: 'Ungültiger Wert für view_preferences' });
        return;
      }
    }

    const updates: string[] = [];
    const values: unknown[] = [];
    
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (allowedFields.includes(key)) {
        updates.push(`\`${key}\` = ?`);
        // Serialize arrays/objects
        if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
          values.push(JSON.stringify(value));
        } else {
          values.push(value);
        }
      }
    }
    
    if (updates.length === 0) {
      res.status(400).json({ error: 'Keine gültigen Felder zum Aktualisieren' });
      return;
    }
    
    values.push(authReq.user?.sub);
    
    await db.execute(
      `UPDATE app_users SET ${updates.join(', ')}, updated_date = NOW() WHERE id = ?`,
      values
    );
    
    const [rows] = await db.execute('SELECT * FROM app_users WHERE id = ?', [authReq.user?.sub]) as [Record<string, unknown>[], unknown];
    
    res.json(sanitizeUser(rows[0]));
  } catch (error) {
    next(error);
  }
});
// ============ REPORT DATA ISSUE (Art. 16 DSGVO) ============
// Einfache Einweg-Meldung an die Administratoren: Nutzer melden fehlerhafte
// personenbezogene Daten. Die Meldung wird per E-Mail an die für den AKTUELLEN
// Mandanten zuständigen Admins und an die konfigurierten Super-Admins gesendet
// und zusätzlich als SystemLog-Eintrag vermerkt (ohne den Freitext-Inhalt, um
// keine personenbezogenen Daten in das Log zu ziehen).
//
// Wichtig: Der Empfängerkreis hängt am Mandanten, in dem der Melder gerade
// arbeitet — nicht an seiner gesamten Allowlist. Ein Nutzer mit Zugriff auf
// mehrere Abteilungen würde sonst die Admins fremder Abteilungen anschreiben,
// und ein Konto mit Vollzugriff (leere Allowlist) sogar alle Admins.
router.post('/report-data-issue', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const { description, correction, tenantId } = (req.body ?? {}) as Record<string, unknown>;

    const desc = typeof description === 'string' ? description.trim() : '';
    const corr = typeof correction === 'string' ? correction.trim() : '';

    if (!desc) {
      res.status(400).json({ error: 'Bitte beschreiben Sie, welche Daten fehlerhaft sind.' });
      return;
    }
    if (desc.length > 2000 || corr.length > 2000) {
      res.status(422).json({ error: 'Die Meldung ist zu lang (max. 2000 Zeichen).' });
      return;
    }

    const [reporterRows] = await db.execute(
      'SELECT id, email, full_name FROM app_users WHERE id = ?',
      [authReq.user?.sub],
    ) as [Record<string, unknown>[], unknown];
    const reporter = reporterRows[0];
    const reporterEmail = typeof reporter?.email === 'string' ? reporter.email : '';
    const reporterName = (typeof reporter?.full_name === 'string' && reporter.full_name.trim())
      ? reporter.full_name
      : reporterEmail;

    // Der Client schickt den Mandanten, in dem er gerade arbeitet
    // (db_tokens.id der aktivierten Verbindung). Er wird nur akzeptiert, wenn
    // er in der Allowlist des Melders liegt — sonst könnte ein Konto die
    // Meldung gezielt in eine fremde Abteilung schicken. `listAccessibleTenantTokens`
    // liefert genau diese Sicht (fail-closed bei kaputter Allowlist).
    const { fullAccess: reporterFullAccess, tokens: accessibleTenants } = await listAccessibleTenantTokens(
      db,
      typeof authReq.user?.sub === 'string' ? authReq.user.sub : null,
    );

    const requestedTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
    let targetTenant = requestedTenantId
      ? accessibleTenants.find((tenant) => String(tenant.id) === requestedTenantId)
      : undefined;

    if (requestedTenantId && !targetTenant) {
      // Unbekannter Mandant und fremder Mandant bekommen dieselbe Antwort, damit
      // sich die Existenz fremder Mandanten nicht ausprobieren lässt.
      res.status(403).json({ error: 'Der gewählte Mandant gehört nicht zu Ihrem Zugang.' });
      return;
    }
    if (!targetTenant && !reporterFullAccess && accessibleTenants.length === 1) {
      // Kein Mandant vom Client (z. B. älterer Build), aber die Allowlist lässt
      // nur einen zu — dann ist er eindeutig.
      targetTenant = accessibleTenants[0];
    }

    if (!targetTenant) {
      res.status(409).json({
        error: 'Bitte wählen Sie zuerst einen Mandanten aus, damit die Meldung die zuständigen Administratoren erreicht.',
      });
      return;
    }

    const targetTenantId = String(targetTenant.id);
    const targetTenantName = typeof targetTenant.name === 'string' ? targetTenant.name : null;

    // Empfänger: aktive Admins mit Zugriff auf GENAU DIESEN Mandanten, plus die
    // konfigurierten Super-Admins (dedupliziert). Vollzugriff-Admins
    // (leere/null-Allowlist) haben Zugriff auf jeden Mandanten und bleiben
    // deshalb im Empfängerkreis — ein Admin einer anderen Abteilung nicht.
    const [adminRows] = await db.execute(
      "SELECT email, allowed_tenants FROM app_users WHERE is_active = 1 AND role = 'admin'",
    ) as [Record<string, unknown>[], unknown];

    const superAdminEmails = (process.env.SUPER_ADMINS_EMAILS || '')
      .split(';')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    const recipients = new Set<string>();
    for (const row of adminRows) {
      const email = String(row.email ?? '').trim().toLowerCase();
      if (!email) continue;
      const adminAccess = parseAllowedTenants(row.allowed_tenants);
      if (adminAccess.fullAccess || adminAccess.tenantIds.includes(targetTenantId)) {
        recipients.add(email);
      }
    }
    for (const email of superAdminEmails) recipients.add(email);

    if (recipients.size === 0) {
      res.status(503).json({ error: 'Kein zuständiger Administrator für Ihre Abteilung gefunden.' });
      return;
    }

    await sendEmail({
      to: [...recipients],
      subject: `[CuraFlow] Meldung fehlerhafter Daten von ${reporterEmail || 'unbekannt'}`,
      text: [
        'Meldung fehlerhafter personenbezogener Daten (Art. 16 DSGVO)',
        '',
        `Gemeldet von: ${reporterName}${reporterEmail ? ` <${reporterEmail}>` : ''}`,
        `Mandant: ${targetTenantName || targetTenantId}`,
        '',
        'Beschreibung des Fehlers:',
        desc,
        corr ? `\nKorrekturvorschlag:\n${corr}` : '',
      ].join('\n'),
    });

    await writeAuditLog(db, {
      level: 'audit',
      source: 'Datenkorrektur',
      message: `Meldung fehlerhafter Daten an Administratoren gesendet (${desc.length} Zeichen, Mandant ${targetTenantId})`,
      actorId: typeof authReq.user?.sub === 'string' ? authReq.user.sub : undefined,
    });

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// ============ GET MY PERSONAL DATA (Art. 15 DSGVO – Auskunft) ============
// Read-only view of the calling user's own stored data. Resolves, in order:
//   1. the account row (`app_users`, master) — email / full name / role;
//   2. the linked doctor (`Doctor`, tenant via the active pool) — name / email
//      / phone / role;
//   3. the central employee (`Employee`, master) via `Doctor.central_employee_id`
//      — the HR master data (name, birth date, address, contract, …).
// Only ever returns the CURRENT user's own data (resolved from the JWT), never
// another person's. Missing links simply yield `null` for that section.
router.get('/my-personal-data', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest & { db?: Pool; isCustomDb?: boolean };
    const userId = typeof authReq.user?.sub === 'string' ? authReq.user.sub : '';
    const doctorId = typeof authReq.user?.doctor_id === 'string' ? authReq.user.doctor_id : '';

    const [accountRows] = await db.execute<RowDataPacket[]>(
      'SELECT email, full_name, role FROM app_users WHERE id = ?',
      [userId],
    );
    const account = accountRows[0] ?? null;

    let doctor: RowDataPacket | null = null;
    let employee: RowDataPacket | null = null;
    // Der Stellenplan liegt im Mandanten-DB, nicht im Master. Der echte
    // Stellenanteil steht dort pro Monat — `Doctor.fte` ist oft nur der
    // Ausgangswert und nicht der gelebte Anteil.
    let staffingPlanEntries: RowDataPacket[] = [];

    if (doctorId) {
      // The Doctor lives in a tenant DB. `/api/auth/*` requests do NOT carry
      // the X-DB-Token header (`shouldAttachDbToken` in the client excludes
      // them), so `req.db` is the master pool here and can never find the
      // doctor. Resolve it instead by scanning the tenant pools the user is
      // actually allowed to access — `doctor_id` is globally unique (UUID), so
      // the first tenant that contains it is the right one.
      const staffingYear = new Date().getFullYear();
      const { tokens } = await listAccessibleTenantTokens(db, userId);
      for (const token of tokens) {
        let pool: Pool;
        try {
          pool = getTenantDb(String(token.token));
        } catch {
          continue;
        }
        if (!pool || pool === db) continue;
        try {
          const [doctorRows] = await pool.execute<RowDataPacket[]>(
            'SELECT * FROM Doctor WHERE id = ? LIMIT 1',
            [doctorId],
          );
          if (doctorRows.length > 0) {
            doctor = doctorRows[0];
            try {
              const [planRows] = await pool.execute<RowDataPacket[]>(
                'SELECT doctor_id, year, month, value, status_start_day, status_end_day FROM StaffingPlanEntry WHERE doctor_id = ? AND year = ? ORDER BY month ASC',
                [doctorId, staffingYear],
              );
              staffingPlanEntries = planRows;
            } catch {
              // Kein Stellenplan in diesem Mandanten — dann bleibt es bei `Doctor.fte`.
            }
            break;
          }
        } catch {
          // Table missing / schema drift on this tenant — try the next one.
        }
      }

      let centralEmployeeId = doctor?.central_employee_id ? String(doctor.central_employee_id) : '';
      if (!centralEmployeeId) {
        // Fallback: EmployeeTenantAssignment links the tenant doctor id to the
        // central employee, and lives in the master DB.
        const [assignmentRows] = await db.execute<RowDataPacket[]>(
          'SELECT employee_id FROM EmployeeTenantAssignment WHERE tenant_doctor_id = ? ORDER BY is_primary DESC LIMIT 1',
          [doctorId],
        );
        centralEmployeeId = assignmentRows[0]?.employee_id ? String(assignmentRows[0].employee_id) : '';
      }

      if (centralEmployeeId) {
        const [employeeRows] = await db.execute<RowDataPacket[]>(
          `SELECT e.first_name, e.last_name, e.former_name, e.date_of_birth, e.email, e.phone,
                  e.address, e.contract_type, e.position, e.payroll_id, e.target_hours_per_week,
                  e.vacation_days_annual, e.contract_start, e.contract_end,
                  wtm.hours_per_week AS model_hours_per_week
             FROM Employee e
             LEFT JOIN WorkTimeModel wtm ON e.work_time_model_id = wtm.id
            WHERE e.id = ? LIMIT 1`,
          [centralEmployeeId],
        );
        employee = employeeRows[0] ?? null;
      }
    }

    res.json({
      account,
      doctor: doctor ? {
        id: doctor.id ?? null,
        name: doctor.name ?? null,
        initials: doctor.initials ?? null,
        email: doctor.email ?? null,
        phone: doctor.phone ?? null,
        role: doctor.role ?? null,
        fte: doctor.fte ?? null,
        target_weekly_hours: doctor.target_weekly_hours ?? null,
        // Entscheidet, ob `target_weekly_hours` der Vollzeit-Vertragswert ist
        // (zentral verknüpft) oder bereits die absolute Verpflichtung.
        central_employee_id: doctor.central_employee_id ?? null,
        part_time_model: doctor.part_time_model ?? null,
      } : null,
      employee,
      // Rohdaten des laufenden Jahres: der Client löst den Monatswert mit
      // derselben Regel auf wie der Stellenplan (Codes wie EZ/MS/KO/BV).
      staffing_plan: staffingPlanEntries,
    });
  } catch (error) {
    next(error);
  }
});

// ============ 
// ============ CHANGE PASSWORD ============
router.post('/change-password', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { currentPassword, newPassword } = req.body;
    const authReq = req as AuthRequest;
    
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Aktuelles und neues Passwort erforderlich' });
      return;
    }
    
    const policyResult = validatePasswordPolicy(newPassword);
    if (!policyResult.valid) {
      res.status(422).json({ error: policyResult.errors[0].message, details: policyResult.errors });
      return;
    }
    
    const [rows] = await db.execute('SELECT * FROM app_users WHERE id = ?', [authReq.user?.sub]) as [Record<string, unknown>[], unknown];
    
    if (rows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }
    
    const validPassword = await bcrypt.compare(currentPassword, rows[0].password_hash as string);
    
    if (!validPassword) {
      res.status(401).json({ error: 'Aktuelles Passwort ist falsch' });
      return;
    }
    
    const newHash = await bcrypt.hash(newPassword, 12);
    await db.execute(
      'UPDATE app_users SET password_hash = ?, must_change_password = 0, updated_date = NOW(), token_version = token_version + 1 WHERE id = ?',
      [newHash, authReq.user?.sub]
    );
    invalidateSessionState(String(authReq.user?.sub));

    // A password change invalidates the basis on which devices were trusted.
    await revokeAllTrustedDevices(db, String(authReq.user?.sub));

    // Every other session is now revoked; keep this one alive.
    const replacement = await reissueSessionToken(authReq.user);
    res.json({ success: true, ...(replacement ? { token: replacement } : {}) });
  } catch (error) {
    next(error);
  }
});

// ============ FORCE CHANGE PASSWORD ============
router.post('/force-change-password', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { newPassword } = req.body;
    const authReq = req as AuthRequest;

    if (!newPassword) {
      res.status(400).json({ error: 'Neues Passwort erforderlich' });
      return;
    }

    const policyResult = validatePasswordPolicy(newPassword);
    if (!policyResult.valid) {
      res.status(422).json({ error: policyResult.errors[0].message, details: policyResult.errors });
      return;
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await db.execute(
      'UPDATE app_users SET password_hash = ?, must_change_password = 0, updated_date = NOW(), token_version = token_version + 1 WHERE id = ?',
      [newHash, authReq.user?.sub]
    );
    invalidateSessionState(String(authReq.user?.sub));

    // See /change-password: new credentials invalidate trusted devices.
    await revokeAllTrustedDevices(db, String(authReq.user?.sub));

    const replacement = await reissueSessionToken(authReq.user);
    res.json({ success: true, ...(replacement ? { token: replacement } : {}) });
  } catch (error) {
    next(error);
  }
});

// ============ LIST USERS (Admin only) ============
// Scoped to the requesting admin's tenant access: a full-access admin sees
// every user; a restricted admin only sees users that share (at least) one of
// their tenants — and never full-access (super-admin) accounts, which span all
// tenants. Without this a restricted admin saw users of all tenants.
router.get('/users', authMiddleware, requirePermission('can_manage_users'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const granterAllowedTenants = await loadGranterAllowedTenants(authReq.user!);

    const [rows] = await db.execute('SELECT * FROM app_users WHERE is_active = 1 ORDER BY created_date DESC') as [Record<string, unknown>[], unknown];

    const visible = rows.filter((row) => isUserVisibleToGranter(granterAllowedTenants, row.allowed_tenants));

    res.json(visible.map(sanitizeUser));
  } catch (error) {
    next(error);
  }
});

// ============ UPDATE USER (Admin only) ============
router.patch('/users/:userId', authMiddleware, requirePermission('can_manage_users'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { userId } = req.params;
    const { data } = req.body;
    const authReq = req as AuthRequest;
    
    if (!data || Object.keys(data).length === 0) {
      res.status(400).json({ error: 'Keine Daten zum Aktualisieren' });
      return;
    }

    // The actor's permission is not enough: the target account must be visible
    // to them and must not be a super-admin. Fails closed (403/404).
    const targetResult = await loadManageableTarget(authReq.user, String(userId));
    if (!targetResult.ok) {
      res.status(targetResult.status).json({ error: targetResult.error });
      return;
    }
    const target = targetResult.target;

    // Self-editing role, permissions or tenant scope crosses a privilege
    // boundary; those changes must come from another administrator.
    if (target.id === String(authReq.user?.sub)) {
      const selfEscalating = ['role', 'permissions', 'allowed_tenants', 'is_active']
        .some((key) => (data as Record<string, unknown>)[key] !== undefined);
      if (selfEscalating) {
        res.status(403).json({ error: 'Eigene Rolle, Berechtigungen und Mandanten können nicht geändert werden' });
        return;
      }
    }

    // Admin can update more fields
    const allowedFields = [
      'full_name', 'email', 'role', 'doctor_id', 'is_active', 'allowed_tenants', 'allowed_groups', 'group_admin_groups',
      'theme', 'section_config', 'collapsed_sections',
      'schedule_hidden_rows', 'schedule_show_sidebar', 'schedule_show_time_account', 'highlight_my_name',
      'grid_font_size', 'wish_show_occupied', 'wish_show_absences', 'wish_hidden_doctors', 'wish_default_position',
      'schedule_initials_only', 'schedule_sort_doctors_alphabetically',
      'schedule_name_mode_week', 'schedule_name_mode_day',
      'schedule_doctor_sort_mode', 'schedule_custom_doctor_order', 'schedule_time_display_mode',
      'staff_plan_chip_label_mode',
      'permissions',
    ];

    // Validate name-mode values before persisting
    const validNameModes = ['adaptive', 'initials', 'fullName', 'lastName', 'lastNameWithInitial'];
    for (const key of ['schedule_name_mode_week', 'schedule_name_mode_day']) {
      const value = (data as Record<string, unknown>)[key];
      if (value !== undefined && !validNameModes.includes(value as string)) {
        res.status(400).json({ error: `Ungültiger Wert für ${key}` });
        return;
      }
    }

    // Validate sort-mode values before persisting
    const validSortModes = VALID_DOCTOR_SORT_MODES;
    if (data.schedule_doctor_sort_mode !== undefined && !validSortModes.includes(data.schedule_doctor_sort_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_doctor_sort_mode' });
      return;
    }

    // Validate the personal staff order (sort mode "custom").
    const customDoctorOrder = (data as Record<string, unknown>).schedule_custom_doctor_order;
    if (customDoctorOrder !== undefined && customDoctorOrder !== null && !isValidCustomDoctorOrder(customDoctorOrder)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_custom_doctor_order' });
      return;
    }

    // Validate the time display mode (none | time | timeslot).
    const validTimeDisplayModes = ['none', 'time', 'timeslot'];
    if (data.schedule_time_display_mode !== undefined && !validTimeDisplayModes.includes(data.schedule_time_display_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für schedule_time_display_mode' });
      return;
    }

    // Validate the Mitarbeiterplan chip label (abbreviation | timeslot | time).
    const validChipLabelModes = ['abbreviation', 'timeslot', 'time'];
    if (data.staff_plan_chip_label_mode !== undefined && !validChipLabelModes.includes(data.staff_plan_chip_label_mode as string)) {
      res.status(400).json({ error: 'Ungültiger Wert für staff_plan_chip_label_mode' });
      return;
    }
    
    const updates: string[] = [];
    const values: unknown[] = [];
    
    // Normalize email early for uniqueness check
    if (data.email) {
      data.email = String(data.email).toLowerCase().trim();
      const [existingWithEmail] = await db.execute(
        'SELECT id FROM app_users WHERE email = ? AND id != ? LIMIT 1',
        [data.email, userId]
      ) as [Record<string, unknown>[], unknown];
      if (existingWithEmail.length > 0) {
        res.status(409).json({ error: 'E-Mail-Adresse wird bereits von einem anderen Benutzer verwendet' });
        return;
      }
    }
    
    // Tenant grant clamp: the same rule as user creation (`/register`).
    // Without it a restricted admin could write `allowed_tenants = []` — which
    // `parseAllowedTenants` reads as full access — and reach every tenant.
    if (data.allowed_tenants !== undefined) {
      const granterAllowedTenants = await loadGranterAllowedTenants(authReq.user!);
      const tenantGrant = checkTenantGrant(data.allowed_tenants, granterAllowedTenants);
      if (!tenantGrant.ok) {
        res.status(tenantGrant.reason === 'empty' ? 422 : 403).json({
          error: tenantGrant.reason === 'empty'
            ? 'Mindestens ein Mandant muss zugewiesen werden'
            : 'Kein Zugriff auf einen der gewählten Mandanten',
        });
        return;
      }
      data.allowed_tenants = tenantGrant.tenants;
    }

    // Permission inheritance + clamp (F2/F3): for an admin target, load the
    // granter's AUTHORITATIVE permissions from the DB (the JWT has none, so the
    // old `loadPermissions(req.user)` returned ALL_PERMISSIONS_TRUE and enabled
    // escalation). If no explicit permissions were sent, inherit the granter's.
    // If explicit permissions were sent (the dialog path), force-revoke any key
    // the granter lacks — the granter can never grant a capability they do not
    // hold. The clamp is the authoritative control; the dialog disabling (F3)
    // is UX.
    //
    // The decision keys on the *resulting* role of the target row, not on the
    // submitted `role`: omitting `role` for an account that is already an admin
    // used to skip the clamp entirely.
    const resultingRole = typeof data.role === 'string' ? data.role : target.role;
    const promotingToAdmin = data.role === 'admin' && target.role !== 'admin';
    if (resultingRole === 'admin' && (promotingToAdmin || data.permissions !== undefined)) {
      const granterPerms = await loadGranterPermissions(authReq.user!);
      if (data.permissions === undefined) {
        data.permissions = granterPerms ?? DEFAULT_ADMIN_PERMISSIONS;
      } else {
        const incoming = typeof data.permissions === 'string'
          ? JSON.parse(data.permissions)
          : data.permissions;
        data.permissions = clampPermissionsToGranter(incoming, (granterPerms ?? DEFAULT_ADMIN_PERMISSIONS) as Parameters<typeof clampPermissionsToGranter>[1]);
      }
    }
    
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (allowedFields.includes(key)) {
        updates.push(`\`${key}\` = ?`);
        if (Array.isArray(value) || (typeof value === 'object' && value !== null)) {
          values.push(JSON.stringify(value));
        } else {
          values.push(value);
        }
      }
    }
    
    if (data.password) {
      const policyResult = validatePasswordPolicy(data.password);
      if (!policyResult.valid) {
        res.status(422).json({ error: policyResult.errors[0].message, details: policyResult.errors });
        return;
      }
      updates.push('password_hash = ?');
      values.push(await bcrypt.hash(data.password, 12));
    }
    
    if (updates.length === 0) {
      res.status(400).json({ error: 'Keine gültigen Felder' });
      return;
    }
    
    // P2: capture role/permissions before the write so the change is protocolable.
    const [beforeRows] = await db.execute(
      'SELECT role, permissions, is_active FROM app_users WHERE id = ?',
      [userId]
    ) as [Record<string, unknown>[], unknown];
    const before = beforeRows[0];

    values.push(userId);
    
    await db.execute(
      `UPDATE app_users SET ${updates.join(', ')}, updated_date = NOW() WHERE id = ?`,
      values
    );
    // Role / active-state changes must take effect on the next request, not
    // after the revocation cache expires.
    invalidateSessionState(String(userId));

    const [rows] = await db.execute('SELECT * FROM app_users WHERE id = ?', [userId]) as [Record<string, unknown>[], unknown];
    const updated = rows[0];

    // P2: logPermissionChange itself skips no-op updates, so the UI-preference
    // writes that share this endpoint stay out of the audit log.
    if (before && updated) {
      const { granted, revoked } = diffPermissionChanges(before.permissions, updated.permissions);
      await logPermissionChange(db, {
        actorId: authReq.user?.sub as string,
        targetUserId: String(userId),
        roleBefore: (before.role as string | undefined) ?? null,
        roleAfter: (updated.role as string | undefined) ?? null,
        activeBefore: Boolean(before.is_active),
        activeAfter: Boolean(updated.is_active),
        granted,
        revoked,
      });
    }

    res.json(sanitizeUser(updated));
  } catch (error) {
    next(error);
  }
});

// ============ DELETE USER (Admin only) ============
// Hard delete — users are not doctors; they can be fully removed
// so the same email can be used to create a new account.
router.delete('/users/:userId', authMiddleware, requirePermission('can_manage_users'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { userId } = req.params;
    const authReq = req as AuthRequest;

    // The target must be inside the actor's tenant scope and must not be a
    // super-admin. Without this a department admin can erase foreign accounts.
    const targetResult = await loadManageableTarget(authReq.user, String(userId));
    if (!targetResult.ok) {
      res.status(targetResult.status).json({ error: targetResult.error });
      return;
    }

    // P3: read the account before deleting it — afterwards the protocol entry
    // is the only remaining evidence of whose personal data was erased.
    const [rows] = await db.execute(
      'SELECT email FROM app_users WHERE id = ?',
      [userId]
    ) as [Record<string, unknown>[], unknown];

    await db.execute('DELETE FROM app_users WHERE id = ?', [userId]);
    invalidateSessionState(String(userId));

    if (rows[0]) {
      await logPersonalDataDeletion(db, {
        actorId: authReq.user?.sub as string,
        source: 'Benutzerverwaltung',
        subjectType: 'app_user',
        subjectId: String(userId),
        subjectLabel: rows[0].email as string,
      });
    }

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// ============ RESET USER PASSWORD (Admin only) ============
router.post('/users/:userId/reset-password', authMiddleware, requirePermission('can_manage_users'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { userId } = req.params;
    const authReq = req as AuthRequest;

    // Same target scoping as PATCH/DELETE: a reset mails a temporary password,
    // so an unscoped target would let an admin take over a foreign account.
    const targetResult = await loadManageableTarget(authReq.user, String(userId));
    if (!targetResult.ok) {
      res.status(targetResult.status).json({ error: targetResult.error });
      return;
    }

    const [rows] = await db.execute(
      'SELECT id, email, full_name, is_active FROM app_users WHERE id = ?',
      [userId]
    ) as [Record<string, unknown>[], unknown];

    if (rows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    const user = rows[0];
    if (!user.is_active) {
      res.status(400).json({ error: 'Passwort kann nur für aktive Benutzer zurückgesetzt werden' });
      return;
    }

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    await sendTemporaryPasswordEmail({
      email: user.email as string,
      fullName: user.full_name as string,
      tempPassword,
    });

    await db.execute(
      'UPDATE app_users SET password_hash = ?, must_change_password = 1, updated_date = NOW(), token_version = token_version + 1 WHERE id = ?',
      [passwordHash, userId]
    );
    // Revoke every token that was issued against the old credential.
    invalidateSessionState(String(userId));

    // A trusted device token skips the second factor. It was issued for the
    // old credential, so it must not survive an administrative reset.
    await revokeAllTrustedDevices(db, String(userId));

    res.json({ success: true, message: `Passwort-E-Mail an ${user.email} gesendet` });
  } catch (error) {
    next(error);
  }
});

// ============ GET MY ALLOWED TENANTS ============
// Returns the tenants that the current user is allowed to access
router.get('/my-tenants', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.sub as string | undefined;
    const { fullAccess, tokens: tokenRows } = await listAccessibleTenantTokens(
      db,
      userId,
    );

    if (!fullAccess) {
      // Distinguish "unknown/inactive user" (404) from "restricted but valid"
      // (200 with a possibly-empty list). A valid restricted user still gets
      // their allowed tenants; only a missing user is a 404.
      const [userRows] = await db.execute(
        'SELECT 1 FROM app_users WHERE id = ? AND is_active = 1',
        [authReq.user?.sub],
      ) as [Record<string, unknown>[], unknown];
      if (userRows.length === 0) {
        res.status(404).json({ error: 'Benutzer nicht gefunden' });
        return;
      }
    }

    // Project to display metadata (no token value) and normalize is_active.
    const tokens = tokenRows.map((row) => ({
      id: row.id,
      name: row.name,
      host: row.host,
      db_name: row.db_name,
      description: row.description,
      is_active: Boolean(row.is_active),
    }));

    res.json({
      hasFullAccess: fullAccess,
      tenants: tokens,
    });
  } catch (error) {
    next(error);
  }
});

// ============ GET MY ALLOWED GROUPS ============
// Returns the cross-tenant pool groups the user is allowed to see.
router.get('/my-groups', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    const ctx = await loadUserGroupContext(db, authReq.user?.sub as string | null | undefined);
    if (!ctx) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }
    const groups = await listUserGroups(db, ctx);
    res.json({
      hasFullAccess: ctx.isMasterAdmin,
      groups: groups.map((g) => ({
        ...g,
        is_active: Boolean(g.is_active),
        // canWrite signals whether the user may modify pool data for this group
        canWrite: ctx.isMasterAdmin
          || (Array.isArray(ctx.adminGroups) && ctx.adminGroups.includes(Number(g.id))),
      })),
    });
  } catch (error) {
    next(error);
  }
});

// Activate a tenant for the current user (checks tenant access)
router.post('/activate-tenant/:tokenId', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { tokenId } = req.params;
    const authReq = req as AuthRequest;

    // Check user's allowed tenants
    const [userRows] = await db.execute(
      'SELECT allowed_tenants FROM app_users WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];
    if (userRows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    const allowedTenants = userRows[0].allowed_tenants;
    const { fullAccess, tenantIds } = parseAllowedTenants(allowedTenants);

    // If user has restricted access, verify this tenant is allowed.
    // Fail-closed: a corrupt allow-list denies rather than 500.
    if (!fullAccess && !tenantIds.includes(tokenId as string)) {
      res.status(403).json({ error: 'Kein Zugriff auf diesen Mandanten' });
      return;
    }

    // Find the token
    const [existing] = await db.execute('SELECT id, token, name, host, db_name FROM db_tokens WHERE id = ?', [tokenId]) as [Record<string, unknown>[], unknown];
    if (existing.length === 0) {
      res.status(404).json({ error: 'Token nicht gefunden' });
      return;
    }

    // NOTE: this endpoint deliberately does NOT flip the global
    // `db_tokens.is_active` flag. That flag is a *single* server-wide default,
    // so writing it here let any authenticated user of one tenant change the
    // default tenant for every other user (cross-tenant state mutation), and
    // the server never reads it when resolving a request — tenant resolution is
    // per request via `x-db-token`. The client remembers its own selection.
    // Managing the default remains an admin action under /api/admin/db-tokens.
    console.log(`[Auth] Tenant "${existing[0].name}" selected by user ${authReq.user?.sub}`);

    res.json({
      success: true,
      token: existing[0].token,
      name: existing[0].name,
      host: existing[0].host,
      db_name: existing[0].db_name
    });
  } catch (error) {
    next(error);
  }
});

// ============ VERIFY TOKEN ============
// Answers only whether the caller's own session is valid. It deliberately does
// not echo the decoded payload: this route needs no authentication, so echoing
// `sub`/`email`/`role`/`doctor_id` turned it into a token-confirmation oracle.
router.get('/verify', authMiddleware, (_req: Request, res: Response): void => {
  res.json({ valid: true });
});

router.post('/presence', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    // `last_seen_at` is still maintained for audit/session purposes. The former
    // CoWork "presence-updated" broadcast was removed with the feature: it
    // fanned one event out to every admin of the tenant on each heartbeat.
    await db.execute(
      'UPDATE app_users SET last_seen_at = NOW() WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    );

    res.json({ success: true, lastSeenAt: new Date().toISOString() });
  } catch (error) {
    next(error);
  }
});

// ── DEPRECATED: CoWork / Jitsi reference implementation ─────────────────────
// Everything from here down to the end of `/cowork/session/:inviteId` is
// unreachable — the guard registered at the top of this router answers every
// `/cowork*` and `/jitsi-token` request with HTTP 410 Gone. The code is kept
// solely as documentation of the retired flow and will be deleted together
// with the `CoWorkInvite` table.

router.get('/jitsi-token', authMiddleware, adminMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    if (!JITSI_JWT_APP_ID || !JITSI_JWT_APP_SECRET || !JITSI_JWT_SUB) {
      res.status(503).json({
        error: 'Jitsi JWT ist nicht vollständig konfiguriert. Bitte JITSI_JWT_APP_ID, JITSI_JWT_APP_SECRET und JITSI_JWT_SUB setzen.'
      });
      return;
    }

    const [rows] = await db.execute(
      'SELECT id, email, full_name, role, allowed_tenants FROM app_users WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    if (rows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    const user = rows[0];
    const tenantSlug = parseTenantSlug(user.allowed_tenants);
    const roomName = `curaflow-support-${tenantSlug}`;
    const token = createJitsiToken({ roomName, user });
    const expiresAt = Math.floor(Date.now() / 1000) + JITSI_JWT_EXPIRY_SECONDS;

    res.json({
      token,
      roomName,
      tenantSlug,
      expiresAt,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/events/stream', streamAuthMiddleware, async (req: Request, res: Response): Promise<void> => {
  const authReq = req as AuthRequest;
  const dbToken = typeof req.query?.db_token === 'string' ? req.query.db_token : null;
  const scope = buildRealtimeScope(dbToken);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const unregister = registerRealtimeClient({
    scope,
    res,
    userId: (authReq.user?.sub as string) || '',
  });

  req.on('close', unregister);
  req.on('end', unregister);
});

router.get('/cowork/contacts', authMiddleware, requirePermission('can_manage_cowork'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

    const [adminRows] = await db.execute(
      'SELECT id, email, full_name, role, allowed_tenants, last_seen_at FROM app_users WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    if (adminRows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    const adminUser = adminRows[0];
    const [rows] = await db.execute(
      `SELECT id, email, full_name, role, allowed_tenants, last_seen_at
       FROM app_users
       WHERE is_active = 1 AND id <> ?
       ORDER BY full_name ASC, email ASC`,
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    const contacts = rows
      .filter((candidate) => candidate.role === 'admin')
      .filter((candidate) => usersShareTenantAccess(adminUser.allowed_tenants, candidate.allowed_tenants))
      .map((candidate) => ({
        id: candidate.id,
        email: candidate.email,
        full_name: candidate.full_name,
        role: candidate.role,
        last_seen_at: candidate.last_seen_at,
        is_online: isUserOnline(candidate.last_seen_at),
      }));

    res.json(contacts);
  } catch (error) {
    next(error);
  }
});

router.get('/cowork/invites', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

    await expireStaleCoworkInvites();

    const [incomingRows] = await db.execute(
      `SELECT ci.*, inviter.full_name AS inviter_name, inviter.email AS inviter_email
       FROM CoWorkInvite ci
       INNER JOIN app_users inviter ON inviter.id COLLATE utf8mb4_unicode_ci = ci.inviter_user_id COLLATE utf8mb4_unicode_ci
       WHERE ${uuidCompareSql('ci.invitee_user_id')}
         AND ci.status IN ('pending', 'accepted')
         AND (ci.expires_date IS NULL OR ci.expires_date >= UTC_TIMESTAMP())
       ORDER BY ci.created_date DESC
       LIMIT 10`,
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    const [outgoingRows] = await db.execute(
      `SELECT ci.*, invitee.full_name AS invitee_name, invitee.email AS invitee_email, invitee.last_seen_at AS invitee_last_seen_at
       FROM CoWorkInvite ci
       INNER JOIN app_users invitee ON invitee.id COLLATE utf8mb4_unicode_ci = ci.invitee_user_id COLLATE utf8mb4_unicode_ci
       WHERE ${uuidCompareSql('ci.inviter_user_id')}
         AND ci.status IN ('pending', 'accepted')
         AND (ci.expires_date IS NULL OR ci.expires_date >= UTC_TIMESTAMP())
       ORDER BY ci.created_date DESC
       LIMIT 10`,
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    res.json({
      incoming: incomingRows.map((invite) => ({
        id: invite.id,
        room_name: invite.room_name,
        tenant_slug: invite.tenant_slug,
        status: invite.status,
        created_date: invite.created_date,
        responded_date: invite.responded_date,
        expires_date: invite.expires_date,
        inviter_name: invite.inviter_name,
        inviter_email: invite.inviter_email,
      })),
      outgoing: outgoingRows.map((invite) => ({
        id: invite.id,
        room_name: invite.room_name,
        tenant_slug: invite.tenant_slug,
        status: invite.status,
        created_date: invite.created_date,
        responded_date: invite.responded_date,
        expires_date: invite.expires_date,
        invitee_name: invite.invitee_name,
        invitee_email: invite.invitee_email,
        invitee_last_seen_at: invite.invitee_last_seen_at,
        invitee_is_online: isUserOnline(invite.invitee_last_seen_at),
      })),
    });
  } catch (error) {
    next(error);
  }
});

router.post('/cowork/invites', authMiddleware, requirePermission('can_manage_cowork'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    if (!JITSI_JWT_APP_ID || !JITSI_JWT_APP_SECRET || !JITSI_JWT_SUB) {
      res.status(503).json({
        error: 'Jitsi JWT ist nicht vollständig konfiguriert. Bitte JITSI_JWT_APP_ID, JITSI_JWT_APP_SECRET und JITSI_JWT_SUB setzen.'
      });
      return;
    }

    const { inviteeUserId } = req.body || {};
    if (!inviteeUserId) {
      res.status(400).json({ error: 'inviteeUserId ist erforderlich' });
      return;
    }

    if (inviteeUserId === authReq.user?.sub) {
      res.status(400).json({ error: 'Sie koennen sich nicht selbst einladen' });
      return;
    }

    const [userRows] = await db.execute(
      `SELECT id, email, full_name, role, allowed_tenants
       FROM app_users
       WHERE id IN (?, ?) AND is_active = 1`,
      [authReq.user?.sub, inviteeUserId]
    ) as [Record<string, unknown>[], unknown];

    const inviter = userRows.find((row) => row.id === authReq.user?.sub);
    const invitee = userRows.find((row) => row.id === inviteeUserId);

    if (!inviter || !invitee) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    if (invitee.role !== 'admin') {
      res.status(400).json({ error: 'CoWork-Einladungen koennen aktuell nur an Admins gesendet werden' });
      return;
    }

    if (!usersShareTenantAccess(inviter.allowed_tenants, invitee.allowed_tenants)) {
      res.status(403).json({ error: 'Der Benutzer liegt ausserhalb Ihres Mandantenkontexts' });
      return;
    }

    await expireStaleCoworkInvites();

    await db.execute(
      `UPDATE CoWorkInvite
       SET status = 'cancelled', responded_date = UTC_TIMESTAMP()
       WHERE ${uuidCompareSql('inviter_user_id')}
         AND ${uuidCompareSql('invitee_user_id')}
         AND status = 'pending'
         AND (expires_date IS NULL OR expires_date >= UTC_TIMESTAMP())`,
      [authReq.user?.sub, inviteeUserId]
    );

    const tenantSlug = parseTenantSlug(inviter.allowed_tenants || invitee.allowed_tenants);
    const roomName = buildCoworkRoomName(tenantSlug);
    const inviteId = crypto.randomUUID();

    await db.execute(
      `INSERT INTO CoWorkInvite (
        id, room_name, tenant_slug, inviter_user_id, invitee_user_id, status, expires_date
      ) VALUES (?, ?, ?, ?, ?, 'pending', DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE))`,
      [inviteId, roomName, tenantSlug, authReq.user?.sub, inviteeUserId, COWORK_INVITE_EXPIRY_MINUTES]
    );

    const token = createJitsiToken({ roomName, user: inviter });
    const expiresAt = Math.floor(Date.now() / 1000) + JITSI_JWT_EXPIRY_SECONDS;

    await broadcastCoworkUpdate({
      type: 'invite-created',
      actor: inviter,
      allowedTenants: inviter.allowed_tenants as string,
      includeUserIds: [inviter.id as string, invitee.id as string],
      invite: {
        id: inviteId,
        roomName,
        status: 'pending',
      },
    });

    res.status(201).json({
      invite: {
        id: inviteId,
        room_name: roomName,
        tenant_slug: tenantSlug,
        status: 'pending',
        expires_date: new Date(Date.now() + COWORK_INVITE_EXPIRY_MINUTES * 60 * 1000),
        invitee_name: invitee.full_name,
        invitee_email: invitee.email,
      },
      session: {
        inviteId,
        roomName,
        tenantSlug,
        token,
        expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post('/cowork/invites/:inviteId/decline', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { inviteId } = req.params;
    const authReq = req as AuthRequest;

    const [rows] = await db.execute(
      `SELECT ci.id, ci.inviter_user_id, ci.invitee_user_id, ci.status, ci.expires_date, ci.room_name
       FROM CoWorkInvite ci
       WHERE ${uuidCompareSql('ci.id')}`,
      [inviteId]
    ) as [Record<string, unknown>[], unknown];

    if (rows.length === 0) {
      res.status(404).json({ error: 'Einladung nicht gefunden' });
      return;
    }

    const invite = rows[0];
    if (invite.invitee_user_id !== authReq.user?.sub) {
      res.status(403).json({ error: 'Nur der eingeladene Benutzer kann ablehnen' });
      return;
    }

    if (invite.status === 'expired') {
      res.status(410).json({ error: 'Die Einladung ist bereits abgelaufen' });
      return;
    }

    await db.execute(
      `UPDATE CoWorkInvite
       SET status = 'declined', responded_date = UTC_TIMESTAMP()
       WHERE ${uuidCompareSql('id')}
         AND status = 'pending'
         AND (expires_date IS NULL OR expires_date >= UTC_TIMESTAMP())`,
      [inviteId]
    );

    const [userRows] = await db.execute(
      `SELECT id, email, allowed_tenants
       FROM app_users
       WHERE id = ? AND is_active = 1`,
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    if (userRows.length > 0) {
      await broadcastCoworkUpdate({
        type: 'invite-declined',
        actor: userRows[0],
        allowedTenants: userRows[0].allowed_tenants as string,
        includeUserIds: [invite.inviter_user_id as string, invite.invitee_user_id as string],
        invite: {
          id: inviteId,
          roomName: invite.room_name as string,
          status: 'declined',
        },
      });
    }

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post('/cowork/invites/:inviteId/cancel', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { inviteId } = req.params;
    const authReq = req as AuthRequest;

    const [rows] = await db.execute(
      `SELECT ci.id, ci.inviter_user_id, ci.invitee_user_id, ci.status, ci.room_name,
              inviter.allowed_tenants AS inviter_allowed_tenants
       FROM CoWorkInvite ci
       INNER JOIN app_users inviter ON inviter.id COLLATE utf8mb4_unicode_ci = ci.inviter_user_id COLLATE utf8mb4_unicode_ci
       WHERE ${uuidCompareSql('ci.id')}`,
      [inviteId]
    ) as [Record<string, unknown>[], unknown];

    if (rows.length === 0) {
      res.status(404).json({ error: 'Einladung nicht gefunden' });
      return;
    }

    const invite = rows[0];
    const isParticipant = invite.inviter_user_id === authReq.user?.sub || invite.invitee_user_id === authReq.user?.sub;
    if (!isParticipant) {
      res.status(403).json({ error: 'Nur Teilnehmer dieser CoWork-Einladung koennen sie beenden' });
      return;
    }

    await db.execute(
      `UPDATE CoWorkInvite
       SET status = 'cancelled', responded_date = UTC_TIMESTAMP()
       WHERE ${uuidCompareSql('id')} AND status IN ('pending', 'accepted')`,
      [inviteId]
    );

    await broadcastCoworkUpdate({
      type: 'invite-cancelled',
      actor: { id: authReq.user?.sub, email: authReq.user?.email || null },
      allowedTenants: invite.inviter_allowed_tenants as string,
      includeUserIds: [invite.inviter_user_id as string, invite.invitee_user_id as string],
      invite: {
        id: inviteId,
        roomName: invite.room_name as string,
        status: 'cancelled',
      },
    });

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

router.post('/cowork/session/:inviteId', authMiddleware, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authReq = req as AuthRequest;
    if (!JITSI_JWT_APP_ID || !JITSI_JWT_APP_SECRET || !JITSI_JWT_SUB) {
      res.status(503).json({
        error: 'Jitsi JWT ist nicht vollständig konfiguriert. Bitte JITSI_JWT_APP_ID, JITSI_JWT_APP_SECRET und JITSI_JWT_SUB setzen.'
      });
      return;
    }

    await expireStaleCoworkInvites();

    const { inviteId } = req.params;
    const [inviteRows] = await db.execute(
      `SELECT ci.*, inviter.full_name AS inviter_name, inviter.email AS inviter_email,
              invitee.full_name AS invitee_name, invitee.email AS invitee_email
       FROM CoWorkInvite ci
       INNER JOIN app_users inviter ON inviter.id COLLATE utf8mb4_unicode_ci = ci.inviter_user_id COLLATE utf8mb4_unicode_ci
       INNER JOIN app_users invitee ON invitee.id COLLATE utf8mb4_unicode_ci = ci.invitee_user_id COLLATE utf8mb4_unicode_ci
       WHERE ${uuidCompareSql('ci.id')}`,
      [inviteId]
    ) as [Record<string, unknown>[], unknown];

    if (inviteRows.length === 0) {
      res.status(404).json({ error: 'Einladung nicht gefunden' });
      return;
    }

    const invite = inviteRows[0];
    const isInviter = invite.inviter_user_id === authReq.user?.sub;
    const isInvitee = invite.invitee_user_id === authReq.user?.sub;

    if (!isInviter && !isInvitee) {
      res.status(403).json({ error: 'Kein Zugriff auf diese Einladung' });
      return;
    }

    if (['declined', 'cancelled', 'expired'].includes(invite.status as string)) {
      res.status(410).json({ error: 'Diese Einladung ist nicht mehr gueltig' });
      return;
    }

    if (invite.expires_date && new Date(invite.expires_date as string).getTime() < Date.now()) {
      await db.execute(
        `UPDATE CoWorkInvite SET status = 'expired', responded_date = UTC_TIMESTAMP() WHERE ${uuidCompareSql('id')}`,
        [inviteId]
      );
      res.status(410).json({ error: 'Diese Einladung ist abgelaufen' });
      return;
    }

    const [userRows] = await db.execute(
      'SELECT id, email, full_name, role, allowed_tenants FROM app_users WHERE id = ? AND is_active = 1',
      [authReq.user?.sub]
    ) as [Record<string, unknown>[], unknown];

    if (userRows.length === 0) {
      res.status(404).json({ error: 'Benutzer nicht gefunden' });
      return;
    }

    let inviteStatus = invite.status;
    if (isInvitee && invite.status === 'pending') {
      inviteStatus = 'accepted';
      await db.execute(
        `UPDATE CoWorkInvite
         SET status = 'accepted', responded_date = UTC_TIMESTAMP()
         WHERE ${uuidCompareSql('id')}`,
        [inviteId]
      );
    }

    await db.execute(
      'UPDATE app_users SET last_seen_at = NOW() WHERE id = ?',
      [authReq.user?.sub]
    );

    await broadcastCoworkUpdate({
      type: inviteStatus === 'accepted' ? 'invite-accepted' : 'session-opened',
      actor: userRows[0],
      allowedTenants: userRows[0].allowed_tenants as string,
      includeUserIds: [invite.inviter_user_id as string, invite.invitee_user_id as string],
      invite: {
        id: inviteId,
        roomName: invite.room_name as string,
        status: inviteStatus as string,
      },
    });

    const token = createJitsiToken({ roomName: invite.room_name as string, user: userRows[0] });
    const expiresAt = Math.floor(Date.now() / 1000) + JITSI_JWT_EXPIRY_SECONDS;

    res.json({
      inviteId,
      roomName: invite.room_name,
      tenantSlug: invite.tenant_slug,
      token,
      expiresAt,
      inviteStatus,
      inviterName: invite.inviter_name,
      inviterEmail: invite.inviter_email,
      inviteeName: invite.invitee_name,
      inviteeEmail: invite.invitee_email,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
