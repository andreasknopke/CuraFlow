/**
 * Protocol event helpers for the logging concept
 * (`docs/datenschutz/protokollierungskonzept.md`, Abschnitt 3.2).
 *
 * One helper per required protocol:
 *
 * | Helper | Protokoll | Zweck |
 * |---|---|---|
 * | `logAuthEvent` | P1 | Anmeldung / Abmeldung / fehlgeschlagene Anmeldung |
 * | `logPermissionChange` | P2 | Rollen- und Berechtigungsvergabe/-entzug |
 * | `logPersonalDataDeletion` | P3 | Löschung personenbezogener Daten (Art. 17) |
 * | `logDataExport` | P4 | Datenexport / Auskunft (Art. 15) |
 * | `logPlanChange` | P5 | Planrelevante Änderungen (Wünsche, Abwesenheiten) |
 * | `logAdminAction` | P6 | Migrationen, Mandantenverwaltung, manuelle Jobs |
 *
 * Every entry stores the structured fields the concept asks for (`event`,
 * `actor_id`, `object_type`, `object_id`, `result`) in the `details` JSON and
 * identifies the actor by internal user id — never by e-mail address.
 *
 * All helpers delegate to `writeAuditLog`, which never throws: a failing
 * protocol write must never break the operation being logged.
 */

import type { Pool } from 'mysql2/promise';
import type { Request } from 'express';
import { writeAuditLog } from './auditLog.js';

/**
 * `SystemLog.level` values for the required protocols. Distinct levels keep
 * the categories separable for the retention rules in Abschnitt 6.2
 * (`level` is `VARCHAR(20)`, so every value stays well below the limit).
 */
export const AUDIT_LEVELS = {
  /** P1 — Authentifizierung */
  auth: 'auth',
  /** P2 — Berechtigungsänderungen */
  permission: 'permission',
  /** P3 — Löschung personenbezogener Daten */
  deletion: 'deletion',
  /** P4 — Datenexport / Auskunft */
  dataExport: 'export',
  /** P5 — Planrelevante Änderungen */
  plan: 'plan',
  /** P6 — Admin-/Systemaktionen */
  adminAction: 'admin',
} as const;

export type AuditLevel = typeof AUDIT_LEVELS[keyof typeof AUDIT_LEVELS];
export type AuditResult = 'success' | 'failure';

/** Request metadata recorded for every protocol entry. */
export interface RequestContext {
  ip: string | null;
  user_agent: string | null;
}

// An attacker controls the User-Agent header; cap it so a single request
// cannot inflate a log row with an arbitrarily large value.
const MAX_USER_AGENT_LENGTH = 255;

/**
 * Extract client IP and User-Agent for a protocol entry.
 *
 * `req.ip` relies on `app.set('trust proxy', 1)` in `server/index.ts`; behind
 * the reverse proxy it resolves to the real client address.
 */
export function requestContext(req: Request): RequestContext {
  const ip = req.ip || req.socket?.remoteAddress || null;
  const userAgent = req.get('user-agent') ?? null;
  return {
    ip: ip || null,
    user_agent: userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
  };
}

// ─── P1: Authentifizierung ───────────────────────────────────────────────────

export type AuthAction = 'login' | 'login_2fa' | 'logout';

const AUTH_ACTION_LABELS: Record<AuthAction, string> = {
  login: 'Anmeldung',
  login_2fa: 'Zwei-Faktor-Anmeldung',
  logout: 'Abmeldung',
};

export interface AuthEventInput {
  action: AuthAction;
  result: AuditResult;
  /** `app_users.id`; absent when the account does not exist. */
  actorId?: string | null;
  /**
   * Attempted e-mail. Only set for failed password logins, where no user id
   * can be resolved — without it a per-account brute-force attack (the
   * alerting trigger from Abschnitt 5.2a) would not be detectable.
   */
  attemptedEmail?: string | null;
  /** Machine-readable reason, e.g. `unknown_user`, `invalid_password`. */
  reason?: string | null;
  context?: RequestContext;
}

/** Record a login, logout or failed authentication attempt (P1). */
export async function logAuthEvent(dbPool: Pool, input: AuthEventInput): Promise<void> {
  const { action, result, actorId, attemptedEmail, reason, context } = input;
  const identifier = actorId ? `Benutzer ${actorId}` : attemptedEmail ? attemptedEmail : null;
  const message = [
    `${AUTH_ACTION_LABELS[action]} ${result === 'success' ? 'erfolgreich' : 'fehlgeschlagen'}`,
    identifier ? `(${identifier})` : '',
    reason ? `– ${reason}` : '',
  ].filter(Boolean).join(' ');

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.auth,
    source: 'Authentifizierung',
    message,
    actorId: actorId ?? undefined,
    details: {
      event: `auth.${action}`,
      actor_id: actorId ?? null,
      object_type: 'app_user',
      object_id: actorId ?? null,
      result,
      reason: reason ?? null,
      attempted_email: attemptedEmail ?? null,
      ip: context?.ip ?? null,
      user_agent: context?.user_agent ?? null,
    },
  });
}

// ─── P2: Berechtigungsänderungen ─────────────────────────────────────────────

export interface PermissionChangeInput {
  /** Admin performing the change (`app_users.id`). */
  actorId: string;
  /** Affected user (`app_users.id`). */
  targetUserId: string;
  roleBefore?: string | null;
  roleAfter?: string | null;
  /** Account activation state — deactivation revokes all access. */
  activeBefore?: boolean | null;
  activeAfter?: boolean | null;
  /** Permission keys explicitly granted by this change. */
  granted?: string[];
  /** Permission keys explicitly revoked by this change. */
  revoked?: string[];
}

/**
 * Record a role, activation or permission grant/revoke (P2).
 *
 * Writes nothing when nothing about role, activation or permissions changed:
 * the same admin endpoint also stores UI preferences, which are not a
 * permission change and must not flood the audit log.
 */
export async function logPermissionChange(dbPool: Pool, input: PermissionChangeInput): Promise<void> {
  const {
    actorId,
    targetUserId,
    roleBefore,
    roleAfter,
    activeBefore,
    activeAfter,
    granted = [],
    revoked = [],
  } = input;

  const changes: string[] = [];
  if (roleAfter != null && roleBefore !== roleAfter) {
    changes.push(roleBefore != null ? `Rolle ${roleBefore} → ${roleAfter}` : `Rolle: ${roleAfter}`);
  }
  if (activeBefore != null && activeAfter != null && activeBefore !== activeAfter) {
    changes.push(activeAfter ? 'Konto aktiviert' : 'Konto deaktiviert');
  }
  for (const key of granted) changes.push(`erteilt: ${key}`);
  for (const key of revoked) changes.push(`entzogen: ${key}`);

  if (changes.length === 0) return;

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.permission,
    source: 'Benutzerverwaltung',
    message: `Berechtigungen geändert für Benutzer ${targetUserId} (${changes.join('; ')})`,
    actorId,
    details: {
      event: 'permission.change',
      actor_id: actorId,
      object_type: 'app_user',
      object_id: targetUserId,
      result: 'success',
      role_before: roleBefore ?? null,
      role_after: roleAfter ?? null,
      active_before: activeBefore ?? null,
      active_after: activeAfter ?? null,
      permissions_granted: granted,
      permissions_revoked: revoked,
    },
  });
}

// ─── P3: Löschung personenbezogener Daten (Art. 17) ──────────────────────────

export interface PersonalDataDeletionInput {
  /** User performing the erasure (`app_users.id`). */
  actorId: string;
  /** Log source, e.g. `Benutzerverwaltung` or `Mitarbeiterverwaltung`. */
  source: string;
  /** Entity holding the erased personal data, e.g. `Employee`. */
  subjectType: string;
  subjectId: string;
  /**
   * Name / e-mail of the data subject. For a completed erasure this entry is
   * the only remaining record of who was affected, so it is kept deliberately
   * (anonymised after 6 months per Abschnitt 6.2).
   */
  subjectLabel?: string | null;
  /** Rows deleted per affected table. */
  deleted?: Record<string, number> | null;
}

/** Record the erasure of personal data (P3). */
export async function logPersonalDataDeletion(
  dbPool: Pool,
  input: PersonalDataDeletionInput,
): Promise<void> {
  const { actorId, source, subjectType, subjectId, subjectLabel, deleted } = input;
  const deletedTotal = deleted
    ? Object.values(deleted).reduce((sum, count) => sum + count, 0)
    : null;

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.deletion,
    source,
    message: `Löschung personenbezogener Daten (Art. 17): ${subjectType} `
      + `${subjectLabel || subjectId}${deletedTotal !== null ? ` – ${deletedTotal} Datensätze` : ''}`,
    actorId,
    details: {
      event: 'personal_data.deleted',
      actor_id: actorId,
      object_type: subjectType,
      object_id: subjectId,
      subject_label: subjectLabel ?? null,
      result: 'success',
      deleted_records: deleted ?? null,
      deleted_total: deletedTotal,
    },
  });
}

// ─── P4: Datenexport / Auskunft (Art. 15) ────────────────────────────────────

export interface DataExportInput {
  /** User creating the export (`app_users.id`). */
  actorId: string;
  /** Machine-readable export name, e.g. `schedule_excel`, `ppugv_inek`. */
  exportType: string;
  format: string;
  /** Number of exported records, when known. */
  recordCount?: number | null;
  /** Export scope, e.g. `{ from, to }` or `{ year }`. */
  scope?: Record<string, unknown> | null;
}

/** Record a data export (P4). */
export async function logDataExport(dbPool: Pool, input: DataExportInput): Promise<void> {
  const { actorId, exportType, format, recordCount, scope } = input;

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.dataExport,
    source: 'Datenexport',
    message: `Datenexport erstellt (Art. 15): ${exportType} (${format})`
      + (recordCount != null ? ` – ${recordCount} Datensätze` : ''),
    actorId,
    details: {
      event: 'data.exported',
      actor_id: actorId,
      object_type: 'export',
      object_id: exportType,
      result: 'success',
      format,
      record_count: recordCount ?? null,
      scope: scope ?? null,
    },
  });
}

// ─── P5: Planrelevante Änderungen ────────────────────────────────────────────

export type PlanAction = 'created' | 'updated' | 'deleted';

const PLAN_ACTION_LABELS: Record<PlanAction, string> = {
  created: 'erstellt',
  updated: 'geändert',
  deleted: 'gelöscht',
};

export interface PlanChangeInput {
  /** User making the change (`app_users.id`). */
  actorId: string;
  /** Fachliche Quelle, z. B. `Dienstwünsche` oder `Abwesenheiten`. */
  source: string;
  /** Betroffene Tabelle, z. B. `WishRequest` oder `AbsenceRequest`. */
  objectType: string;
  objectId: string;
  action: PlanAction;
  /**
   * Kurze, PII-freie Beschreibung des Vorgangs (z. B. `12.03.2026 · Dienst: CT`).
   * Bewusst KEINE Namen: die Nachvollziehbarkeit läuft über `object_id`.
   */
  summary?: string | null;
  /** Weitere fachliche Felder ohne Personenbezug. */
  details?: Record<string, unknown> | null;
}

/**
 * Record a plan-relevant change (P5 — Nachvollziehbarkeit von
 * Planentscheidungen, § 26 BDSG / ArbZG § 16).
 *
 * Umfang laut Abstimmung: Anlegen und Ändern von Dienstwünschen und
 * Abwesenheiten sowie alle Löschungen. Schichtänderungen werden bewusst NICHT
 * bei jedem Vorgang protokolliert — ein Drag&Drop im Plan darf den Log nicht
 * fluten; Schichtlöschungen erfasst der Lösch-Audit.
 */
export async function logPlanChange(dbPool: Pool, input: PlanChangeInput): Promise<void> {
  const { actorId, source, objectType, objectId, action, summary, details } = input;

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.plan,
    source,
    message: `${source}: ${objectType} ${PLAN_ACTION_LABELS[action]}`
      + (summary ? ` – ${summary}` : ''),
    actorId,
    details: {
      event: `plan.${action}`,
      actor_id: actorId,
      object_type: objectType,
      object_id: objectId,
      result: 'success',
      summary: summary ?? null,
      ...details,
    },
  });
}

// ─── P6: Admin-/Systemaktionen ───────────────────────────────────────────────

export interface AdminActionInput {
  /** User triggering the action (`app_users.id`). */
  actorId: string;
  /** Log source, e.g. `Migrationen` or `Mandantenverwaltung`. */
  source: string;
  /** Machine-readable action, e.g. `migration.master_db`. */
  action: string;
  /** Human-readable German description for the log list. */
  message: string;
  objectType?: string | null;
  objectId?: string | null;
  result?: AuditResult;
  details?: Record<string, unknown> | null;
}

/** Record an administrative or system action (P6). */
export async function logAdminAction(dbPool: Pool, input: AdminActionInput): Promise<void> {
  const { actorId, source, action, message, objectType, objectId, result = 'success', details } = input;

  await writeAuditLog(dbPool, {
    level: AUDIT_LEVELS.adminAction,
    source,
    message,
    actorId,
    details: {
      event: action,
      actor_id: actorId,
      object_type: objectType ?? null,
      object_id: objectId ?? null,
      result,
      ...details,
    },
  });
}
