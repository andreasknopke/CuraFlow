import { describe, expect, it } from 'vitest';
import {
  PLAN_RELEASE_STATUSES,
  resolvePlanRelease,
} from '../utils/planRelease.js';

describe('Planfreigabe', () => {
  it('lädt den mandantenweiten Mindeststatus aus der geschützten PlanReleaseSetting-Tabelle', async () => {
    const { getMinimumReleaseStatus } = await import('../utils/planReleaseService.js');
    const pool = {
      execute: async (sql: string) => {
        expect(sql).toContain('PlanReleaseSetting');
        expect(sql).not.toContain('SystemSetting');
        return [[{ status: 'review' }], []];
      },
    };

    await expect(getMinimumReleaseStatus(pool as never)).resolves.toBe('review');
  });
  it('legt die Freigabe-Tabellen beim Mandanten-Setup an', async () => {
    const { ensureTenantBaseTables } = await import('../scripts/seed-runtime-shared.js');
    const statements: string[] = [];
    const pool = {
      execute: async (sql: string) => {
        statements.push(sql);
        return [[], []];
      },
    };

    await ensureTenantBaseTables(pool);

    expect(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS PlanRelease'))).toBe(true);
    expect(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS PlanReleaseChange'))).toBe(true);
    expect(statements.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS PlanReleaseSetting'))).toBe(true);
    const releaseTable = statements.find((sql) => sql.includes('CREATE TABLE IF NOT EXISTS PlanRelease ('));
    expect(releaseTable).toContain('UNIQUE KEY uq_plan_release_period (plan_type, period, start_date)');
  });

  it('trennt Dienstbesetzungs-Einträge anhand der Arbeitsplatzkategorien', async () => {
    const { filterEntriesByPlanType } = await import('../utils/planReleaseService.js');
    const pool = {
      execute: async () => [[{ name: 'Früh' }, { name: 'Konsil' }], []],
    };
    const entries = [
      { id: 'service', position: 'Früh' },
      { id: 'consile', position: 'Konsil' },
      { id: 'absence', position: 'Urlaub' },
    ];

    await expect(filterEntriesByPlanType(pool as never, entries, 'service_staffing'))
      .resolves.toEqual([entries[0], entries[1]]);
    await expect(filterEntriesByPlanType(pool as never, entries, 'schedule'))
      .resolves.toEqual(entries);
  });

  it('filtert generische Einsatzplan-Lesezugriffe nach beiden Planfreigaben', async () => {
    const { filterShiftEntriesByReleaseVisibility } = await import('../utils/planReleaseService.js');
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM PlanReleaseSetting')) return [[{ status: 'released' }], []];
        if (sql.includes('FROM PlanRelease')) {
          if (params[0] === 'service_staffing') {
            return [[{
              id: 'service-draft', plan_type: 'service_staffing', period: 'day',
              start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft',
            }], []];
          }
          return [[], []];
        }
        if (sql.includes('FROM Workplace')) return [[{ name: 'Früh' }], []];
        throw new Error(`Unexpected query: ${sql}`);
      },
    };
    const entries = [
      { id: 'service', date: '2026-04-15', position: 'Früh' },
      { id: 'absence', date: '2026-04-15', position: 'Urlaub' },
    ];

    await expect(filterShiftEntriesByReleaseVisibility(pool as never, entries, false))
      .resolves.toEqual([entries[1]]);
    await expect(filterShiftEntriesByReleaseVisibility(pool as never, entries, true))
      .resolves.toEqual(entries);
  });

  it('filtert Diensttage für Nicht-Admins nach Mindeststatus', async () => {
    const { filterVisiblePlanEntries } = await import('../utils/planReleaseService.js');
    const releases = [
      { id: 'draft', plan_type: 'schedule', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'draft' },
      { id: 'review', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'review' },
      { id: 'released', plan_type: 'schedule', period: 'month', start_date: '2026-04-01', end_date: '2026-04-30', status: 'released' },
    ];
    const entries = [
      { id: 'draft-entry', date: '2026-04-15' },
      { id: 'review-entry', date: '2026-04-16' },
      { id: 'released-entry', date: '2026-04-17' },
    ];

    expect(filterVisiblePlanEntries(entries, releases, 'schedule', 'review', false))
      .toEqual([entries[1], entries[2]]);
    expect(filterVisiblePlanEntries(entries, releases, 'schedule', 'released', true))
      .toEqual(entries);
  });

  it('verwendet die Status Entwurf, In Prüfung und Freigegeben', () => {
    expect(PLAN_RELEASE_STATUSES).toEqual(['draft', 'review', 'released']);
  });

  it('behandelt bestehende Pläne ohne Datensatz als freigegeben', () => {
    expect(resolvePlanRelease([], '2026-04-15', 'schedule')).toEqual({
      status: 'released',
      period: 'day',
      startDate: '2026-04-15',
      endDate: '2026-04-15',
    });
  });

  it('bevorzugt bei überlappenden Freigaben Tag vor Woche vor Monat', () => {
    const releases = [
      { id: 'month', plan_type: 'schedule', period: 'month', start_date: '2026-04-01', end_date: '2026-04-30', status: 'released' },
      { id: 'week', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'draft' },
      { id: 'day', plan_type: 'schedule', period: 'day', start_date: '2026-04-15', end_date: '2026-04-15', status: 'released' },
    ];

    expect(resolvePlanRelease(releases, '2026-04-15', 'schedule')).toMatchObject({
      id: 'day', status: 'released', period: 'day',
    });
  });

  it('trennt Gesamteinsatzplan und Dienstbesetzung', () => {
    const releases = [
      { id: 'schedule', plan_type: 'schedule', period: 'month', start_date: '2026-04-01', end_date: '2026-04-30', status: 'released' },
    ];

    expect(resolvePlanRelease(releases, '2026-04-15', 'service_staffing').status).toBe('released');
  });

  it('normalisiert Date-Objekte beim Filtern der sichtbaren Diensttage', async () => {
    const { filterVisiblePlanEntries } = await import('../utils/planReleaseService.js');
    const releases = [
      { id: 'draft', plan_type: 'schedule', period: 'day', start_date: new Date('2026-04-15T00:00:00.000Z'), end_date: new Date('2026-04-15T00:00:00.000Z'), status: 'draft' },
    ];
    const entries = [{ id: 'entry', date: new Date('2026-04-15T00:00:00.000Z') }];

    expect(filterVisiblePlanEntries(entries, releases, 'schedule', 'review', false)).toEqual([]);
  });

  it('protokolliert freigegebene Änderungen für jedes Datum eines Batches', async () => {
    const { recordReleasedPlanChanges } = await import('../utils/planReleaseService.js');
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM PlanRelease')) {
          return [[
            { id: 'week', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'released' },
          ], []];
        }
        return [[], []];
      },
    };

    await recordReleasedPlanChanges(pool as never, [
      { id: 'one', doctor_id: 'doctor-1', date: '2026-04-15' },
      { id: 'two', doctor_id: 'doctor-2', date: new Date('2026-04-16T00:00:00.000Z') },
    ], 'updated', { id: 'admin-1' });

    const insert = calls.find((call) => call.sql.includes('INSERT INTO PlanReleaseChange'));
    expect(insert?.params).toEqual(expect.arrayContaining(['one', 'two', '2026-04-15', '2026-04-16']));
  });

  it('protokolliert Vorher- und Nachher-Zelle einer Aktualisierung im selben Tag', async () => {
    const { recordReleasedPlanChanges } = await import('../utils/planReleaseService.js');
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM PlanRelease')) {
          return [[{
            id: 'week', plan_type: 'schedule', period: 'week',
            start_date: '2026-04-13', end_date: '2026-04-19', status: 'released',
          }], []];
        }
        return [[], []];
      },
    };

    await recordReleasedPlanChanges(pool as never, [
      { id: 'shift-1', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' },
      { id: 'shift-1', doctor_id: 'doctor-2', date: '2026-04-15', position: 'Spät' },
    ], 'updated', { id: 'admin-1' });

    const insert = calls.find((call) => call.sql.includes('INSERT INTO PlanReleaseChange'));
    expect(insert?.params.filter((value) => value === 'shift-1')).toHaveLength(2);
    expect(insert?.params).toContain('doctor-1');
    expect(insert?.params).toContain('doctor-2');
    expect(insert?.params).toContain('Früh');
    expect(insert?.params).toContain('Spät');
  });

  it('protokolliert eine Dienstschicht nach einer Admin-Änderung in beiden Plaenen', async () => {
    const { recordReleasedPlanChanges } = await import('../utils/planReleaseService.js');
    const inserts: Array<{ planType: unknown; shiftId: unknown }> = [];
    const auditParams: unknown[][] = [];
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('FROM Workplace')) return [[{ name: 'Früh' }], []];
        if (sql.includes('FROM Doctor')) return [[{ id: 'doctor-1', name: 'Dr. Beispiel' }], []];
        if (sql.includes('FROM PlanRelease')) {
          return [[{
            id: `${params[0]}-released`, plan_type: params[0], period: 'week',
            start_date: '2026-04-13', end_date: '2026-04-19', status: 'released',
          }], []];
        }
        if (sql.includes('INSERT INTO PlanReleaseChange')) {
          inserts.push({ planType: params[1], shiftId: params[2] });
          auditParams.push(params);
        }
        return [[], []];
      },
    };

    await recordReleasedPlanChanges(pool as never, [
      { id: 'shift-1', doctor_id: 'doctor-1', date: '2026-04-15', position: 'Früh' },
    ], 'updated', { id: 'admin-1' });

    expect(inserts).toEqual(expect.arrayContaining([
      { planType: 'schedule', shiftId: 'shift-1' },
      { planType: 'service_staffing', shiftId: 'shift-1' },
    ]));
    expect(inserts).toHaveLength(2);
    expect(auditParams.flat()).toEqual(expect.arrayContaining(['Früh', 'Dr. Beispiel']));
  });

  it('protokolliert keine Änderung ohne explizite Freigabe', async () => {
    const { recordReleasedPlanChanges } = await import('../utils/planReleaseService.js');
    const statements: string[] = [];
    const pool = {
      execute: async (sql: string) => {
        statements.push(sql);
        return [[], []];
      },
    };

    await recordReleasedPlanChanges(pool as never, [
      { id: 'one', date: '2026-04-15' },
    ], 'updated', { id: 'admin-1' });

    expect(statements.some((sql) => sql.includes('INSERT INTO PlanReleaseChange'))).toBe(false);
  });

  it('speichert mehrere Wochenfreigaben und aktualisiert nur denselben Zeitraum atomar', async () => {
    const { savePlanRelease } = await import('../utils/planReleaseService.js');
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        return [[], []];
      },
    };

    await savePlanRelease(pool as never, {
      planType: 'schedule', period: 'week', startDate: '2026-04-13', endDate: '2026-04-19', status: 'released',
    }, { id: 'admin-1' });
    await savePlanRelease(pool as never, {
      planType: 'schedule', period: 'week', startDate: '2026-04-20', endDate: '2026-04-26', status: 'review',
    }, { id: 'admin-1' });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.sql).toContain('INSERT INTO PlanRelease');
      expect(call.sql).toContain('ON DUPLICATE KEY UPDATE');
    }
    expect(calls[0].params).toEqual(expect.arrayContaining(['schedule', 'week', '2026-04-13', '2026-04-19', 'released']));
    expect(calls[1].params).toEqual(expect.arrayContaining(['schedule', 'week', '2026-04-20', '2026-04-26', 'review']));
  });

  it('versioniert Freigabe und Rücknahme atomar mit neuem Freigabezeitpunkt', async () => {
    const { savePlanRelease } = await import('../utils/planReleaseService.js');
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        return [[], []];
      },
    };

    await savePlanRelease(pool as never, {
      planType: 'schedule', period: 'week', startDate: '2026-04-13', endDate: '2026-04-19', status: 'released',
    }, { id: 'admin-1' });

    const insert = calls.find((call) => call.sql.includes('INSERT INTO PlanRelease'));
    expect(insert?.sql).toContain('version = CASE');
    expect(insert?.sql).toContain("VALUES(status) = 'released'");
    expect(insert?.sql).toContain('released_at');
    expect(insert?.sql).toContain('CURRENT_TIMESTAMP(3)');
    expect(insert?.sql.indexOf('version = CASE')).toBeLessThan(insert?.sql.indexOf('status = VALUES(status)') ?? -1);
  });

  it('ordnet Admin-IDs ihre Namen aus dem Kontoverzeichnis zu', async () => {
    const { resolvePlanReleaseActorNames } = await import('../utils/planReleaseService.js');
    const pool = {
      execute: async (sql: string, params: unknown[] = []) => {
        expect(sql).toContain('FROM app_users');
        expect(params).toEqual(['admin-1', 'admin-2']);
        return [[{ id: 'admin-1', email: 'admin@example.com', full_name: 'Dr. Admin' }], []];
      },
    };
    const changes = [{ id: 'change-1', actor_id: 'admin-1' }, { id: 'change-2', actor_id: 'admin-2' }];

    await expect(resolvePlanReleaseActorNames(pool as never, changes))
      .resolves.toEqual([
        { id: 'change-1', actor_id: 'admin-1', actor_name: 'Dr. Admin' },
        { id: 'change-2', actor_id: 'admin-2', actor_name: null },
      ]);
  });

  it('failt bei einem Datenbankfehler beim Mindeststatus geschlossen', async () => {
    const { getMinimumReleaseStatus } = await import('../utils/planReleaseService.js');
    const pool = { execute: async () => { throw new Error('database unavailable'); } };

    await expect(getMinimumReleaseStatus(pool as never)).rejects.toThrow('database unavailable');
  });
});
