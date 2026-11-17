import { describe, expect, it } from 'vitest';
import { runTenantMigrations, setUnavailableAbsenceBlocking } from '../utils/tenantMigrations.js';

describe('runTenantMigrations', () => {
  it('aborts immediately on fatal pool errors instead of continuing with a closed pool', async () => {
    const fatalError = new Error('Pool is closed.');
    const tenantPool = {
      execute: async () => {
        throw fatalError;
      },
    };

    await expect(runTenantMigrations(tenantPool, 'tenant-token')).rejects.toThrow('Pool is closed.');
  });

  it('adds the weekday column to WorkplaceTimeslot', async () => {
    const statements = [];
    const tenantPool = {
      execute: async (sql) => {
        statements.push(String(sql).replace(/\s+/g, ' ').trim());
        return [[], []];
      },
    };

    await runTenantMigrations(tenantPool, 'tenant-token');

    const created = statements.find((sql) => sql.startsWith('CREATE TABLE IF NOT EXISTS WorkplaceTimeslot'));
    expect(created).toContain('weekday TINYINT UNSIGNED DEFAULT NULL');

    const alter = statements.find((sql) => sql.startsWith('ALTER TABLE WorkplaceTimeslot ADD COLUMN weekday'));
    expect(alter).toBe('ALTER TABLE WorkplaceTimeslot ADD COLUMN weekday TINYINT UNSIGNED DEFAULT NULL AFTER label');

    const days = statements.find((sql) => sql.startsWith('ALTER TABLE WorkplaceTimeslot ADD COLUMN days'));
    expect(days).toBe('ALTER TABLE WorkplaceTimeslot ADD COLUMN days VARCHAR(32) DEFAULT NULL AFTER weekday');
    expect(created).toContain('days VARCHAR(32) DEFAULT NULL');
  });

  it('renames the auto-created default window from "Standard" to "F1"', async () => {
    const statements = [];
    const params = [];
    const tenantPool = {
      execute: async (sql, values) => {
        statements.push(String(sql).replace(/\s+/g, ' ').trim());
        params.push(values);
        return [[], []];
      },
    };

    await runTenantMigrations(tenantPool, 'tenant-token');

    const rename = statements.find((sql) => sql.startsWith('UPDATE WorkplaceTimeslot SET label ='));
    expect(rename).toBe('UPDATE WorkplaceTimeslot SET label = ? WHERE label = ?');

    // Idempotent: the statement itself is a no-op once nothing carries the old
    // name, and new rows are seeded as "F1" already.
    const values = params[statements.indexOf(rename)];
    expect(values).toEqual(['F1', 'Standard']);
  });

  it('adds the day-set column to WorkplaceTimeslot', async () => {
    const statements = [];
    const tenantPool = {
      execute: async (sql) => {
        statements.push(String(sql).replace(/\s+/g, ' ').trim());
        return [[], []];
      },
    };

    await runTenantMigrations(tenantPool, 'tenant-token');

    const created = statements.find((sql) => sql.startsWith('CREATE TABLE IF NOT EXISTS WorkplaceTimeslot'));
    expect(created).toContain('days VARCHAR(32) DEFAULT NULL');

    const alter = statements.find((sql) => sql.startsWith('ALTER TABLE WorkplaceTimeslot ADD COLUMN days'));
    expect(alter).toBe('ALTER TABLE WorkplaceTimeslot ADD COLUMN days VARCHAR(32) DEFAULT NULL AFTER weekday');
  });
});

describe('setUnavailableAbsenceBlocking', () => {
  function mockPool({ settingValue, updateError }) {
    const calls = [];
    const pool = {
      calls,
      execute: async (sql, params) => {
        calls.push({ sql: String(sql), params });
        if (String(sql).startsWith('SELECT id')) {
          if (settingValue === undefined) return [[]];
          return [[{ id: 7, value: settingValue }]];
        }
        if (String(sql).startsWith('UPDATE SystemSetting')) {
          if (updateError) throw updateError;
          return [];
        }
        return [[]];
      },
    };
    return pool;
  }

  it('sets "Nicht verfügbar" to true in a stored setting (like Frei)', async () => {
    const pool = mockPool({ settingValue: '{"Urlaub":true,"Krank":true,"Frei":true,"Nicht verfügbar":false}' });

    const result = await setUnavailableAbsenceBlocking(pool);

    expect(result.updated).toBe(true);
    const updateCall = pool.calls.find((c) => c.sql.startsWith('UPDATE SystemSetting'));
    expect(updateCall).toBeTruthy();
    expect(updateCall.params[0]).toContain('"Nicht verfügbar":true');
    expect(updateCall.params[1]).toBe(7);
  });

  it('is idempotent — skips when "Nicht verfügbar" is already true', async () => {
    const pool = mockPool({ settingValue: '{"Urlaub":true,"Nicht verfügbar":true}' });

    const result = await setUnavailableAbsenceBlocking(pool);

    expect(result).toEqual({ updated: false, skipped: 'Already blocking' });
    expect(pool.calls.some((c) => c.sql.startsWith('UPDATE SystemSetting'))).toBe(false);
  });

  it('skips when no setting is stored (code default already blocks)', async () => {
    const pool = mockPool({ settingValue: undefined });

    const result = await setUnavailableAbsenceBlocking(pool);

    expect(result).toEqual({ updated: false, skipped: 'No stored setting' });
  });

  it('propagates fatal pool errors', async () => {
    const fatalError = new Error('Pool is closed.');
    const pool = {
      execute: async () => {
        throw fatalError;
      },
    };

    await expect(setUnavailableAbsenceBlocking(pool)).rejects.toThrow('Pool is closed.');
  });
});