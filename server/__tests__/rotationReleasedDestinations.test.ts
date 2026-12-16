/**
 * Ziel-Infos für freigegebene Springerpool-Einsätze.
 *
 * Der Pool-Planer sieht nach der Übernahme durch eine Station weiterhin den
 * Chip in der Pool-Zeile und will im Tooltip wissen, wohin der Mitarbeiter
 * eingetragen wurde: Station (aus `db_tokens`) und Dienst (aus dem
 * `ShiftEntry` des übernehmenden Mandanten).
 */
import { describe, expect, it, vi } from 'vitest';

import {
  enrichReleasedDestinations,
  type ReleasedDestinationRow,
} from '../utils/rotationReleasedDestinations.js';

const row = (overrides: Partial<ReleasedDestinationRow> = {}): ReleasedDestinationRow => ({
  id: 'a-1',
  date: '2026-12-15',
  employee_id: 'pool-doc-7',
  released: true,
  released_tenant_id: 'tenant-ward',
  released_tenant_name: null,
  released_position: null,
  ...overrides,
});

describe('enrichReleasedDestinations', () => {
  it('resolves the station name and the ward Dienst position', async () => {
    const masterExecute = vi.fn().mockResolvedValueOnce([
      [{ id: 'tenant-ward', name: 'Station Gyn' }],
      [],
    ]);
    const tenantExecute = vi.fn().mockResolvedValueOnce([
      [{ doctor_id: 'pool-doc-7', date: '2026-12-15', position: 'Notaufnahme' }],
      [],
    ]);
    const withTenant = vi.fn(async (_token: unknown, callback: (pool: unknown) => Promise<unknown>) => (
      callback({ execute: tenantExecute })
    ));
    const rows = [row()];

    await enrichReleasedDestinations(
      { execute: masterExecute } as never,
      rows,
      {
        loadTenantToken: vi.fn().mockResolvedValue({ token: 'tenant-token' }),
        withTenant: withTenant as never,
      },
    );

    expect(rows[0].released_tenant_name).toBe('Station Gyn');
    expect(rows[0].released_position).toBe('Notaufnahme');
    expect(withTenant).toHaveBeenCalledTimes(1);
    expect(tenantExecute.mock.calls[0][1]).toEqual([
      '2026-12-15', 'pool-doc-7',
    ]);
  });

  it('joins multiple Dienste of the same day and ignores unrelated rows', async () => {
    const masterExecute = vi.fn().mockResolvedValueOnce([
      [{ id: 'tenant-ward', name: 'Station Gyn' }],
      [],
    ]);
    const tenantExecute = vi.fn().mockResolvedValueOnce([
      [
        { doctor_id: 'pool-doc-7', date: '2026-12-15', position: 'Notaufnahme' },
        { doctor_id: 'pool-doc-7', date: '2026-12-15', position: 'Gyn 1' },
        { doctor_id: 'pool-doc-7', date: '2026-12-15', position: 'Gyn 1' },
        { doctor_id: 'pool-doc-8', date: '2026-12-15', position: 'CT' },
      ],
      [],
    ]);
    const rows = [row()];

    await enrichReleasedDestinations(
      { execute: masterExecute } as never,
      rows,
      {
        loadTenantToken: vi.fn().mockResolvedValue({ token: 'tenant-token' }),
        withTenant: (async (_token, callback) => callback({
          execute: tenantExecute,
        } as never)) as never,
      },
    );

    expect(rows[0].released_position).toBe('Notaufnahme · Gyn 1');
  });

  it('does nothing for rows that are not released', async () => {
    const masterExecute = vi.fn();
    const withTenant = vi.fn();
    const rows = [row({ released: false })];

    await enrichReleasedDestinations(
      { execute: masterExecute } as never,
      rows,
      { withTenant: withTenant as never },
    );

    expect(masterExecute).not.toHaveBeenCalled();
    expect(withTenant).not.toHaveBeenCalled();
    expect(rows[0].released_tenant_name).toBeNull();
  });

  it('keeps the station name even when the ward DB or token is unavailable', async () => {
    const masterExecute = vi.fn().mockResolvedValueOnce([
      [{ id: 'tenant-ward', name: 'Station Gyn' }],
      [],
    ]);
    const rows = [row()];

    await enrichReleasedDestinations(
      { execute: masterExecute } as never,
      rows,
      {
        loadTenantToken: vi.fn().mockResolvedValue(null),
        withTenant: vi.fn() as never,
      },
    );

    expect(rows[0].released_tenant_name).toBe('Station Gyn');
    expect(rows[0].released_position).toBeNull();
  });

  it('never throws when the ward lookup fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const masterExecute = vi.fn().mockResolvedValueOnce([
      [{ id: 'tenant-ward', name: 'Station Gyn' }],
      [],
    ]);
    const rows = [row()];

    await enrichReleasedDestinations(
      { execute: masterExecute } as never,
      rows,
      {
        loadTenantToken: vi.fn().mockResolvedValue({ token: 'tenant-token' }),
        withTenant: vi.fn().mockRejectedValue(new Error('DB unreachable')) as never,
      },
    );

    expect(rows[0].released_tenant_name).toBe('Station Gyn');
    expect(rows[0].released_position).toBeNull();
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
