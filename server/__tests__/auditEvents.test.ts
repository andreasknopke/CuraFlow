import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Pool } from 'mysql2/promise';
import type { Request } from 'express';

vi.mock('../utils/auditLog.js', () => ({
  writeAuditLog: vi.fn(async () => {}),
}));

import { writeAuditLog } from '../utils/auditLog.js';
import {
  AUDIT_LEVELS,
  logAdminAction,
  logAuthEvent,
  logDataExport,
  logPermissionChange,
  logPersonalDataDeletion,
  logPlanChange,
  requestContext,
} from '../utils/auditEvents.js';

const writeAuditLogMock = vi.mocked(writeAuditLog);

/** Minimal fake pool — the helpers only forward it to writeAuditLog. */
const pool = {} as Pool;

/** Build a request stub exposing only what requestContext reads. */
function fakeRequest(overrides: { ip?: string; userAgent?: string } = {}): Request {
  return {
    ip: overrides.ip,
    socket: { remoteAddress: '10.0.0.9' },
    get: (header: string) => (header === 'user-agent' ? overrides.userAgent : undefined),
  } as unknown as Request;
}

/** First argument of the (single) writeAuditLog call. */
function lastAuditEntry(): Record<string, unknown> {
  const call = writeAuditLogMock.mock.calls.at(-1);
  if (!call) throw new Error('writeAuditLog was not called');
  return call[1] as Record<string, unknown>;
}

beforeEach(() => {
  writeAuditLogMock.mockClear();
});

describe('requestContext', () => {
  it('returns the resolved ip and user agent', () => {
    expect(requestContext(fakeRequest({ ip: '192.168.1.5', userAgent: 'Mozilla/5.0' })))
      .toEqual({ ip: '192.168.1.5', user_agent: 'Mozilla/5.0' });
  });

  it('falls back to the socket address when req.ip is undefined', () => {
    expect(requestContext(fakeRequest({ userAgent: 'curl/8' })).ip).toBe('10.0.0.9');
  });

  it('truncates an oversized user agent to 255 characters', () => {
    const context = requestContext(fakeRequest({ userAgent: 'x'.repeat(1000) }));
    expect(context.user_agent).toHaveLength(255);
  });

  it('returns null for a missing user agent', () => {
    expect(requestContext(fakeRequest()).user_agent).toBeNull();
  });
});

describe('logAuthEvent (P1)', () => {
  it('records a successful login with actor id, ip and user agent', async () => {
    await logAuthEvent(pool, {
      action: 'login',
      result: 'success',
      actorId: 'user-1',
      context: { ip: '10.1.2.3', user_agent: 'Mozilla/5.0' },
    });

    expect(writeAuditLogMock).toHaveBeenCalledTimes(1);
    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.auth);
    expect(entry.source).toBe('Authentifizierung');
    expect(entry.actorId).toBe('user-1');
    expect(entry.message).toBe('Anmeldung erfolgreich (Benutzer user-1)');
    expect(entry.details).toEqual({
      event: 'auth.login',
      actor_id: 'user-1',
      object_type: 'app_user',
      object_id: 'user-1',
      result: 'success',
      reason: null,
      attempted_email: null,
      ip: '10.1.2.3',
      user_agent: 'Mozilla/5.0',
    });
  });

  it('records a failed login by attempted e-mail when no user id exists', async () => {
    await logAuthEvent(pool, {
      action: 'login',
      result: 'failure',
      attemptedEmail: 'unbekannt@example.org',
      reason: 'unknown_user',
    });

    const entry = lastAuditEntry();
    expect(entry.actorId).toBeUndefined();
    expect(entry.message)
      .toBe('Anmeldung fehlgeschlagen (unbekannt@example.org) – unknown_user');
    expect(entry.details).toMatchObject({
      event: 'auth.login',
      actor_id: null,
      result: 'failure',
      reason: 'unknown_user',
      attempted_email: 'unbekannt@example.org',
    });
  });

  it('records a failed second factor with the user id and reason', async () => {
    await logAuthEvent(pool, {
      action: 'login_2fa',
      result: 'failure',
      actorId: 'user-7',
      reason: 'invalid_code',
    });

    const entry = lastAuditEntry();
    expect(entry.message).toBe('Zwei-Faktor-Anmeldung fehlgeschlagen (Benutzer user-7) – invalid_code');
    expect(entry.actorId).toBe('user-7');
  });

  it('records a logout without a reason suffix', async () => {
    await logAuthEvent(pool, { action: 'logout', result: 'success', actorId: 'user-3' });

    expect(lastAuditEntry().message).toBe('Abmeldung erfolgreich (Benutzer user-3)');
  });
});

describe('logPermissionChange (P2)', () => {
  it('records role change plus granted and revoked permissions', async () => {
    await logPermissionChange(pool, {
      actorId: 'admin-1',
      targetUserId: 'user-2',
      roleBefore: 'user',
      roleAfter: 'admin',
      granted: ['can_manage_users'],
      revoked: ['can_edit_schedule'],
    });

    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.permission);
    expect(entry.source).toBe('Benutzerverwaltung');
    expect(entry.actorId).toBe('admin-1');
    expect(entry.message).toBe(
      'Berechtigungen geändert für Benutzer user-2 '
      + '(Rolle user → admin; erteilt: can_manage_users; entzogen: can_edit_schedule)',
    );
    expect(entry.details).toMatchObject({
      event: 'permission.change',
      actor_id: 'admin-1',
      object_type: 'app_user',
      object_id: 'user-2',
      result: 'success',
      role_before: 'user',
      role_after: 'admin',
      permissions_granted: ['can_manage_users'],
      permissions_revoked: ['can_edit_schedule'],
    });
  });

  it('writes nothing when neither role, activation nor permissions changed', async () => {
    await logPermissionChange(pool, {
      actorId: 'admin-1',
      targetUserId: 'user-2',
      roleBefore: 'admin',
      roleAfter: 'admin',
      activeBefore: true,
      activeAfter: true,
    });

    expect(writeAuditLogMock).not.toHaveBeenCalled();
  });

  it('records a deactivation as a revoked access state', async () => {
    await logPermissionChange(pool, {
      actorId: 'admin-1',
      targetUserId: 'user-2',
      roleBefore: 'admin',
      roleAfter: 'admin',
      activeBefore: true,
      activeAfter: false,
    });

    const entry = lastAuditEntry();
    expect(entry.message).toBe(
      'Berechtigungen geändert für Benutzer user-2 (Konto deaktiviert)',
    );
    expect(entry.details).toMatchObject({ active_before: true, active_after: false });
  });

  it('reports a one-sided role assignment as a plain role change', async () => {
    await logPermissionChange(pool, {
      actorId: 'admin-1',
      targetUserId: 'user-2',
      roleAfter: 'admin',
      granted: ['can_manage_system'],
    });

    const entry = lastAuditEntry();
    expect(entry.message).toBe(
      'Berechtigungen geändert für Benutzer user-2 (Rolle: admin; erteilt: can_manage_system)',
    );
    expect(entry.details).toMatchObject({ role_before: null, role_after: 'admin' });
  });
});

describe('logPersonalDataDeletion (P3)', () => {
  it('records the data subject, scope and resolving actor', async () => {
    await logPersonalDataDeletion(pool, {
      actorId: 'admin-1',
      source: 'Mitarbeiterverwaltung',
      subjectType: 'Employee',
      subjectId: 'emp-9',
      subjectLabel: 'Mustermann, Erika',
      deleted: { EmployeeTenantAssignment: 2, TimeAccount: 1 },
    });

    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.deletion);
    expect(entry.source).toBe('Mitarbeiterverwaltung');
    expect(entry.actorId).toBe('admin-1');
    expect(entry.message)
      .toBe('Löschung personenbezogener Daten (Art. 17): Employee Mustermann, Erika – 3 Datensätze');
    expect(entry.details).toMatchObject({
      event: 'personal_data.deleted',
      actor_id: 'admin-1',
      object_type: 'Employee',
      object_id: 'emp-9',
      subject_label: 'Mustermann, Erika',
      result: 'success',
      deleted_records: { EmployeeTenantAssignment: 2, TimeAccount: 1 },
      deleted_total: 3,
    });
  });

  it('falls back to the subject id and omits the record count when unknown', async () => {
    await logPersonalDataDeletion(pool, {
      actorId: 'admin-1',
      source: 'Benutzerverwaltung',
      subjectType: 'app_user',
      subjectId: 'user-4',
    });

    const entry = lastAuditEntry();
    expect(entry.message).toBe('Löschung personenbezogener Daten (Art. 17): app_user user-4');
    expect(entry.details).toMatchObject({ subject_label: null, deleted_total: null });
  });
});

describe('logDataExport (P4)', () => {
  it('records the export type, format, scope and actor', async () => {
    await logDataExport(pool, {
      actorId: 'user-5',
      exportType: 'schedule_excel',
      format: 'xlsx',
      recordCount: 42,
      scope: { from: '2026-01-01', to: '2026-01-31' },
    });

    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.dataExport);
    expect(entry.source).toBe('Datenexport');
    expect(entry.actorId).toBe('user-5');
    expect(entry.message).toBe('Datenexport erstellt (Art. 15): schedule_excel (xlsx) – 42 Datensätze');
    expect(entry.details).toMatchObject({
      event: 'data.exported',
      actor_id: 'user-5',
      object_type: 'export',
      object_id: 'schedule_excel',
      result: 'success',
      format: 'xlsx',
      record_count: 42,
      scope: { from: '2026-01-01', to: '2026-01-31' },
    });
  });

  it('omits the record count when it is not known', async () => {
    await logDataExport(pool, { actorId: 'user-5', exportType: 'master_db_dump', format: 'sql' });

    expect(lastAuditEntry().message).toBe('Datenexport erstellt (Art. 15): master_db_dump (sql)');
  });
});

describe('logPlanChange (P5)', () => {
  it('records a created wish with a PII-free summary', async () => {
    await logPlanChange(pool, {
      actorId: 'user-4',
      source: 'Dienstwünsche',
      objectType: 'WishRequest',
      objectId: 'wish-1',
      action: 'created',
      summary: '2026-03-12 · Dienst: CT',
      details: { doctor_id: 'doc-1', status: 'pending' },
    });

    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.plan);
    expect(entry.source).toBe('Dienstwünsche');
    expect(entry.actorId).toBe('user-4');
    expect(entry.message).toBe('Dienstwünsche: WishRequest erstellt – 2026-03-12 · Dienst: CT');
    expect(entry.details).toMatchObject({
      event: 'plan.created',
      actor_id: 'user-4',
      object_type: 'WishRequest',
      object_id: 'wish-1',
      result: 'success',
      summary: '2026-03-12 · Dienst: CT',
      doctor_id: 'doc-1',
      status: 'pending',
    });
  });

  it('records an updated absence request', async () => {
    await logPlanChange(pool, {
      actorId: 'admin-1',
      source: 'Abwesenheiten',
      objectType: 'AbsenceRequest',
      objectId: 'req-7',
      action: 'updated',
      summary: '2026-04-01 · urlaub',
      details: { status: 'approved' },
    });

    const entry = lastAuditEntry();
    expect(entry.source).toBe('Abwesenheiten');
    expect(entry.message).toBe('Abwesenheiten: AbsenceRequest geändert – 2026-04-01 · urlaub');
    expect(entry.details).toMatchObject({ event: 'plan.updated', status: 'approved' });
  });

  it('records a deletion without a summary', async () => {
    await logPlanChange(pool, {
      actorId: 'admin-1',
      source: 'Verbund-Dienstwünsche',
      objectType: 'CentralWishRequest',
      objectId: 'cw-3',
      action: 'deleted',
    });

    const entry = lastAuditEntry();
    expect(entry.message).toBe('Verbund-Dienstwünsche: CentralWishRequest gelöscht');
    expect(entry.details).toMatchObject({ object_id: 'cw-3', summary: null });
  });

  it('never puts the actor id in the message as an e-mail', async () => {
    await logPlanChange(pool, {
      actorId: 'admin-1',
      source: 'Dienstwünsche',
      objectType: 'WishRequest',
      objectId: 'wish-9',
      action: 'updated',
    });

    expect(JSON.stringify(lastAuditEntry())).not.toContain('@');
  });
});

describe('logAdminAction (P6)', () => {
  it('records the action, object and merged extra details', async () => {
    await logAdminAction(pool, {
      actorId: 'admin-1',
      source: 'Migrationen',
      action: 'migration.master_db',
      message: 'Master-Migrationen ausgeführt',
      objectType: 'database',
      objectId: 'master',
      details: { applied: ['add_allowed_tenants'] },
    });

    const entry = lastAuditEntry();
    expect(entry.level).toBe(AUDIT_LEVELS.adminAction);
    expect(entry.source).toBe('Migrationen');
    expect(entry.message).toBe('Master-Migrationen ausgeführt');
    expect(entry.details).toMatchObject({
      event: 'migration.master_db',
      actor_id: 'admin-1',
      object_type: 'database',
      object_id: 'master',
      result: 'success',
      applied: ['add_allowed_tenants'],
    });
  });

  it('defaults to a successful result and null object fields', async () => {
    await logAdminAction(pool, {
      actorId: 'admin-1',
      source: 'Systemeinstellungen',
      action: 'settings.updated',
      message: 'Einstellung geändert',
    });

    expect(lastAuditEntry().details).toMatchObject({
      object_type: null,
      object_id: null,
      result: 'success',
    });
  });

  it('records a failed action when a result is passed explicitly', async () => {
    await logAdminAction(pool, {
      actorId: 'admin-1',
      source: 'Mandantenverwaltung',
      action: 'tenant_token.created',
      message: 'Mandanten-Token konnte nicht angelegt werden',
      result: 'failure',
    });

    expect(lastAuditEntry().details).toMatchObject({ result: 'failure' });
  });
});
