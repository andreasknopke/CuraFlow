import { describe, expect, it, vi } from 'vitest';

vi.mock('../index.js', () => ({
  db: { execute: async () => [[], []] },
  getTenantDb: () => ({}),
  removeTenantPool: () => {},
}));

import {
  USER_PERMISSION_KEYS,
  canViewOtherSchedules,
  hasUserPermission,
  loadScheduleVisibility,
} from '../utils/permissions.js';

const fakeMasterDb = (rows: unknown[]) => ({
  execute: vi.fn(async () => [rows, []]),
});

describe('canViewOtherSchedules', () => {
  it('names the user right key', () => {
    expect(USER_PERMISSION_KEYS).toContain('can_view_other_schedules');
  });

  it('always allows admins', () => {
    expect(canViewOtherSchedules({ role: 'admin' })).toBe(true);
    expect(canViewOtherSchedules({
      role: 'admin',
      permissions: { can_view_other_schedules: false },
    })).toBe(true);
  });

  it('is default-on for non-admin accounts', () => {
    expect(canViewOtherSchedules({ role: 'user' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: null })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: '{}' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: '{bad' })).toBe(true);
    expect(canViewOtherSchedules({
      role: 'user',
      permissions: { can_view_other_schedules: true },
    })).toBe(true);
    expect(canViewOtherSchedules({
      role: 'user',
      permissions: '{"can_view_other_schedules":true}',
    })).toBe(true);
  });

  it('revokes the right only with an explicit false', () => {
    expect(canViewOtherSchedules({
      role: 'user',
      permissions: { can_view_other_schedules: false },
    })).toBe(false);
    expect(canViewOtherSchedules({
      role: 'readonly',
      permissions: '{"can_view_other_schedules":false}',
    })).toBe(false);
  });
});

describe('hasUserPermission', () => {
  it('prefers an explicit boolean over the default', () => {
    expect(hasUserPermission({ permissions: { can_view_other_schedules: false } }, 'can_view_other_schedules')).toBe(false);
    expect(hasUserPermission({ permissions: { can_view_other_schedules: true } }, 'can_view_other_schedules')).toBe(true);
  });

  it('falls back to the declared default for a missing key and denies without a user', () => {
    expect(hasUserPermission({ permissions: {} }, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission({}, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission(null, 'can_view_other_schedules')).toBe(false);
  });
});

describe('loadScheduleVisibility', () => {
  it('returns the DB-backed decision and doctor link for an active user with the right', async () => {
    const masterDb = fakeMasterDb([{
      role: 'user',
      is_active: 1,
      permissions: '{"can_view_other_schedules":true}',
      doctor_id: 'doc-1',
    }]);

    await expect(loadScheduleVisibility(masterDb as never, 'u-1')).resolves.toEqual({
      allowed: true,
      doctorId: 'doc-1',
    });
  });

  it('grants an active user whose permissions object has no entry for the right', async () => {
    const masterDb = fakeMasterDb([{
      role: 'user',
      is_active: 1,
      permissions: null,
      doctor_id: 'doc-7',
    }]);

    await expect(loadScheduleVisibility(masterDb as never, 'u-1')).resolves.toEqual({
      allowed: true,
      doctorId: 'doc-7',
    });
  });

  it('revokes the right and keeps the doctor link for the own scope', async () => {
    const masterDb = fakeMasterDb([{
      role: 'user',
      is_active: 1,
      permissions: '{"can_view_other_schedules":false}',
      doctor_id: 'doc-7',
    }]);

    await expect(loadScheduleVisibility(masterDb as never, 'u-1')).resolves.toEqual({
      allowed: false,
      doctorId: 'doc-7',
    });
  });

  it('allows admins and prefers the DB role over a stale JWT', async () => {
    const masterDb = fakeMasterDb([{
      role: 'admin',
      is_active: 1,
      permissions: null,
      doctor_id: null,
    }]);

    await expect(loadScheduleVisibility(masterDb as never, 'u-1')).resolves.toEqual({
      allowed: true,
      isAdmin: true,
      doctorId: null,
    });
  });

  it('fails closed for missing or inactive accounts', async () => {
    await expect(loadScheduleVisibility(fakeMasterDb([]) as never, 'u-1')).resolves.toEqual({
      allowed: false,
      doctorId: null,
    });
    await expect(loadScheduleVisibility(fakeMasterDb([{
      role: 'user',
      is_active: 0,
      permissions: '{"can_view_other_schedules":true}',
      doctor_id: 'doc-1',
    }]) as never, 'u-1')).resolves.toEqual({
      allowed: false,
      doctorId: null,
    });
  });

  it('fails closed and logs when the DB query fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const masterDb = { execute: vi.fn(async () => { throw new Error('db down'); }) };

    await expect(loadScheduleVisibility(masterDb as never, 'u-1')).resolves.toEqual({
      allowed: false,
      doctorId: null,
    });
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
