import { describe, expect, it } from 'vitest';

import {
  USER_PERMISSION_LABELS,
  canViewOtherSchedules,
  hasUserPermission,
} from '@/lib/permissions';

describe('canViewOtherSchedules', () => {
  it('always allows admins regardless of stored permissions', () => {
    expect(canViewOtherSchedules({ role: 'admin' })).toBe(true);
    expect(canViewOtherSchedules({ role: 'admin', permissions: null })).toBe(true);
    expect(canViewOtherSchedules({
      role: 'admin',
      permissions: { can_view_other_schedules: false },
    })).toBe(true);
  });

  it('defaults to off for regular users', () => {
    expect(canViewOtherSchedules({ role: 'user' })).toBe(false);
    expect(canViewOtherSchedules({ role: 'user', permissions: null })).toBe(false);
    expect(canViewOtherSchedules({ role: 'user', permissions: {} })).toBe(false);
    expect(canViewOtherSchedules({ role: 'user', permissions: {
      can_view_other_schedules: false,
    } })).toBe(false);
  });

  it('allows regular users with the explicit right', () => {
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

  it('rejects unknown/malformed values instead of guessing', () => {
    expect(canViewOtherSchedules({ role: 'user', permissions: '{bad json' })).toBe(false);
    expect(canViewOtherSchedules({ role: 'user', permissions: [] })).toBe(false);
    expect(canViewOtherSchedules({ role: 'user', permissions: {
      can_view_other_schedules: 'true',
    } })).toBe(false);
    expect(canViewOtherSchedules(null)).toBe(false);
  });
});

describe('hasUserPermission', () => {
  it('is opt-in and reads explicit boolean true only', () => {
    expect(hasUserPermission({ permissions: { can_view_other_schedules: true } }, 'can_view_other_schedules')).toBe(true);
    expect(hasUserPermission({ permissions: {} }, 'can_view_other_schedules')).toBe(false);
    expect(hasUserPermission({}, 'can_view_other_schedules')).toBe(false);
  });

  it('labels the right for the admin UI', () => {
    expect(USER_PERMISSION_LABELS.can_view_other_schedules)
      .toBe('Dienste anderer Mitarbeiter sichtbar');
  });
});
