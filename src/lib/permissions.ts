/**
 * Permission-based access control — Frontend helpers.
 *
 * Mirrors the server-side constants in `server/utils/permissions.js`.
 * This is the single source of truth for both the tenant-Admin UI and
 * the Master-Frontend Admin config page.
 */

// ─── Permission keys (must match server/utils/permissions.js) ────────────────

export const PERMISSION_KEYS = [
  'can_manage_users',
  'can_approve_absence',
  'can_manage_master_data',
  'can_link_employees',
  'can_manage_groups',
  'can_manage_workplace_links',
  'can_manage_shift_vacation',
  'can_manage_system',
  // @deprecated CoWork is retired. The key stays in the list so stored
  // `app_users.permissions` objects keep validating; no route reads it anymore.
  'can_manage_cowork',
  'can_approve_wishes',
  'can_send_schedule_emails',
  'can_assign_pool_shifts',
  'can_edit_schedule',
  'can_release_plans',
] as const;

export const OPT_IN_PERMISSION_KEYS = ['can_release_plans'] as const;
export type OptInPermissionKey = (typeof OPT_IN_PERMISSION_KEYS)[number];

export function isOptInPermissionKey(key: string): key is OptInPermissionKey {
  return (OPT_IN_PERMISSION_KEYS as readonly string[]).includes(key);
}

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

// ─── Human-readable labels (German, for the UI) ─────────────────────────────

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  can_manage_users: 'Benutzer verwalten',
  can_approve_absence: 'Abwesenheitsanträge freigeben',
  can_manage_master_data: 'Stammdaten verwalten (Master-Frontend)',
  can_link_employees: 'Mitarbeiter-Verknüpfung (zentral ↔ Mandant)',
  can_manage_groups: 'Verbünde & Rotationen verwalten',
  can_manage_workplace_links: 'Arbeitsplatz-Links verwalten',
  can_manage_shift_vacation: 'Schichturlaub & Übertrag verwalten',
  can_manage_system: 'System-Einstellungen & Datenbank',
  // @deprecated CoWork is retired; the label is kept for legacy permission rows.
  can_manage_cowork: 'CoWork-Einladungen verwalten',
  can_approve_wishes: 'Dienstwünsche genehmigen',
  can_send_schedule_emails: 'Dienstplan-E-Mails versenden',
  can_assign_pool_shifts: 'Pool-Dienste besetzen',
  can_edit_schedule: 'Dienstplan bearbeiten (tenant-eigene Schichten)',
  can_release_plans: 'Pläne freigeben und Mindeststatus festlegen',
};

// ─── Helper ──────────────────────────────────────────────────────────────────

export type PermissionsObject = Partial<Record<PermissionKey, boolean>>;

// ─── Non-admin user rights ───────────────────────────────────────────────────
//
// Regular users have a small set of *visibility* rights. Their effective value
// when `app_users.permissions` carries no explicit boolean is declared in
// `USER_PERMISSION_DEFAULTS`; `can_view_other_schedules` ships default-on so
// every account keeps the visibility it had before the right existed and only
// an explicit `false` revokes it. Mirrors `server/utils/permissions.ts`.

export const USER_PERMISSION_KEYS = [
  'can_view_other_schedules',
] as const;

export type UserPermissionKey = (typeof USER_PERMISSION_KEYS)[number];

const USER_PERMISSION_DEFAULTS: Record<UserPermissionKey, boolean> = {
  can_view_other_schedules: true,
};

export const USER_PERMISSION_LABELS: Record<UserPermissionKey, string> = {
  can_view_other_schedules: 'Dienste anderer Mitarbeiter sichtbar',
};

export type UserPermissionsObject = Partial<Record<UserPermissionKey, boolean>>;

/** Minimal user shape these helpers need (AuthProvider user / AuthUser). */
export interface UserRightsViewer {
  role?: string | null;
  doctor_id?: unknown;
  permissions?: unknown;
}

/**
 * Check a non-admin user right. An explicit boolean in the stored permissions
 * wins; anything else falls back to the key's declared default.
 */
export function hasUserPermission(
  user: UserRightsViewer | null | undefined,
  key: UserPermissionKey,
): boolean {
  if (!user) return false;
  let perms: unknown = user.permissions;
  if (typeof perms === 'string') {
    try {
      perms = JSON.parse(perms);
    } catch {
      perms = null;
    }
  }
  const stored = (perms && typeof perms === 'object' && !Array.isArray(perms))
    ? (perms as Record<string, unknown>)[key]
    : undefined;
  return typeof stored === 'boolean' ? stored : USER_PERMISSION_DEFAULTS[key];
}

/**
 * Whether the viewer may see other employees' Dienstplan entries.
 * Admins always may; non-admins unless the right is explicitly revoked.
 */
export function canViewOtherSchedules(
  user: UserRightsViewer | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return hasUserPermission(user, 'can_view_other_schedules');
}

/**
 * Check whether a user has a specific permission.
 *
 * Non-admin users always return `false`.  A missing or `undefined` key
 * is treated as `true` for admins (lockout-safe — same logic as backend).
 *
 * @param user  The current user object (from AuthProvider).
 * @param key   The permission key to check.
 */
export function hasPermission(
  user: { role?: string; permissions?: PermissionsObject | null; is_super_admin?: boolean } | null,
  key: PermissionKey,
): boolean {
  if (!user || user.role !== 'admin') return false;
  if (user.is_super_admin) return true;

  const perms = user.permissions;
  if (isOptInPermissionKey(key)) return perms?.[key] === true;
  if (!perms || typeof perms !== 'object') return true; // lockout-safe
  // Every key defaults to true unless explicitly set to false
  return perms[key] !== false;
}
