import { describe, expect, it } from 'vitest';

import {
  USER_PERMISSION_LABELS,
  canViewOtherSchedules,
  hasPermission,
  hasUserPermission,
} from '@/lib/permissions';

describe('can_release_plans', () => {
  it('is opt-in for admins and remains available to super-admins', () => {
    expect(hasPermission({ role: 'admin', permissions: null }, 'can_release_plans')).toBe(false);
    expect(hasPermission({ role: 'admin', permissions: {} }, 'can_release_plans')).toBe(false);
    expect(hasPermission({ role: 'admin', permissions: { can_release_plans: true } }, 'can_release_plans')).toBe(true);
    expect(hasPermission({ role: 'admin', is_super_admin: true, permissions: null }, 'can_release_plans')).toBe(true);
  });
});

describe('canViewOtherSchedules', () => {
  it('always allows admins regardless of stored permissions', () => {
    expect(canViewOtherSchedules({ role: 'admin' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'admin', permissions: null })).toBe(true);
    expect(canViewOtherSchedules({
      role: 'admin',
      permissions: { can_view_other_schedules: false },
    })).toBe(true);
  });

  it('defaults to on for regular users', () => {
    expect(canViewOtherSchedules({ role: 'user' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: null })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: {} })).toBe(true);
  });

  it('revokes the right only with an explicit false', () => {
    expect(canViewOtherSchedules({ role: 'user', permissions: {
      can_view_other_schedules: false,
    } })).toBe(false);
    expect(canViewOtherSchedules({ role: 'readonly', permissions: '{"can_view_other_schedules":false}' })).toBe(false);
  });

  it('keeps the right for an explicit grant', () => {
    expect(canViewOtherSchedules({
      role: 'user',
      permissions: { can_view_other_schedules: true },
    })).toBe(true);
    // Permissions may still arrive as a JSON string from older payloads.
    expect(canViewOtherSchedules({
      role: 'user',
      permissions: '{"can_view_other_schedules":true}',
    })).toBe(true);
  });

  it('falls back to the default for values that are not a boolean', () => {
    expect(canViewOtherSchedules({ role: 'user', permissions: '{bad json' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: [] })).toBe(true);
    expect(canViewOtherSchedules({ role: 'user', permissions: {
      can_view_other_schedules: 'true',
    } })).toBe(true);
    expect(canViewOtherSchedules(null)).toBe(false);
  });
});

describe('hasUserPermission', () => {
  it('prefers an explicit boolean over the default', () => {
    expect(hasUserPermission({ permissions: { can_view_other_schedules: true } }, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission({ permissions: { can_view_other_schedules: false } }, 'can_view_other_schedules')).toBe(false);
  });

  it('falls back to the declared default for a missing key and denies without a user', () => {
    expect(hasUserPermission({ permissions: {} }, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission({}, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission(null, 'can_view_other_schedules')).toBe(false);
  });

  it('labels the right for the admin UI', () => {
    expect(USER_PERMISSION_LABELS.can_view_other_schedules)
      .toBe('Dienste anderer Mitarbeiter sichtbar');
  });
});
