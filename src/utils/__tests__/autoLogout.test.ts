import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AUTO_LOGOUT_CHOICE_KEY_PREFIX,
  getCachedAutoLogoutChoice,
  isAutoLogoutSuspended,
  resolveAutoLogoutChoice,
  resolveIdleMinutes,
  setCachedAutoLogoutChoice,
  suspensionUntilMysqlDateTime,
  toMysqlDateTime,
} from '../autoLogout';

/** A fixed "now" so the tests do not depend on the wall clock. */
const NOW = new Date('2026-09-28T10:00:00');

/**
 * The unit project runs in the `node` environment, so `localStorage` is
 * installed as an in-memory stand-in matching the subset the util uses.
 */
function installMemoryStorage(): void {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      store.set(key, value);
    },
    removeItem: (key: string): void => {
      store.delete(key);
    },
    clear: (): void => {
      store.clear();
    },
  });
}

function mysqlOf(date: Date): string {
  return toMysqlDateTime(date);
}

describe('isAutoLogoutSuspended', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it('accepts a future MySQL DATETIME', () => {
    expect(isAutoLogoutSuspended(mysqlOf(new Date('2026-09-28T23:59:59')))).toBe(true);
  });

  it('rejects an expired timestamp from yesterday', () => {
    expect(isAutoLogoutSuspended(mysqlOf(new Date('2026-09-27T23:59:59')))).toBe(false);
  });

  it('rejects null, empty and unparseable values', () => {
    expect(isAutoLogoutSuspended(null)).toBe(false);
    expect(isAutoLogoutSuspended(undefined)).toBe(false);
    expect(isAutoLogoutSuspended('')).toBe(false);
    expect(isAutoLogoutSuspended('kein datum')).toBe(false);
  });

  it('accepts a future Date object from a differently-serialised API value', () => {
    expect(isAutoLogoutSuspended(new Date(Date.now() + 60 * 60 * 1000))).toBe(true);
    expect(isAutoLogoutSuspended(new Date(Date.now() - 60 * 1000))).toBe(false);
    expect(isAutoLogoutSuspended(new Date('ungültig'))).toBe(false);
  });
});

describe('cached choice storage', () => {
  beforeEach(() => {
    installMemoryStorage();
    localStorage.clear();
  });

  it('round-trips a choice per user', () => {
    setCachedAutoLogoutChoice('u1', 'off');
    expect(getCachedAutoLogoutChoice('u1')).toBe('off');
  });

  it('does not leak the choice across users on a shared device', () => {
    setCachedAutoLogoutChoice('u1', 'off');
    expect(getCachedAutoLogoutChoice('u2')).toBe(null);
  });

  it('ignores an unknown stored value', () => {
    localStorage.setItem(`${AUTO_LOGOUT_CHOICE_KEY_PREFIX}:u1`, 'quatsch');
    expect(getCachedAutoLogoutChoice('u1')).toBe(null);
  });

  it('returns null when no user id is known', () => {
    setCachedAutoLogoutChoice(undefined, 'off');
    expect(getCachedAutoLogoutChoice(undefined)).toBe(null);
  });
});

describe('resolveAutoLogoutChoice', () => {
  beforeEach(() => {
    installMemoryStorage();
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it('prefers an unexpired server-side suspension', () => {
    setCachedAutoLogoutChoice('u1', '15');
    const user = { id: 'u1', auto_logout_minutes: 15, auto_logout_disabled_until: mysqlOf(new Date('2026-09-28T23:59:59')) };
    expect(resolveAutoLogoutChoice(user)).toBe('off');
  });

  it('falls back to the cached choice after the suspension expired overnight', () => {
    setCachedAutoLogoutChoice('u1', 'off');
    const user = { id: 'u1', auto_logout_minutes: null, auto_logout_disabled_until: mysqlOf(new Date('2026-09-27T23:59:59')) };
    expect(resolveAutoLogoutChoice(user)).toBe('off');
  });

  it('uses the cached duration when the server value is missing', () => {
    setCachedAutoLogoutChoice('u1', '60');
    expect(resolveAutoLogoutChoice({ id: 'u1' })).toBe('60');
  });

  it('maps the stored duration when nothing is cached', () => {
    expect(resolveAutoLogoutChoice({ id: 'u1', auto_logout_minutes: 30 })).toBe('30');
    expect(resolveAutoLogoutChoice({ id: 'u1', auto_logout_minutes: 60 })).toBe('60');
    expect(resolveAutoLogoutChoice({ id: 'u1', auto_logout_minutes: 15 })).toBe('15');
  });

  it('defaults to 15 minutes for a user with no preferences at all', () => {
    expect(resolveAutoLogoutChoice(null)).toBe('15');
    expect(resolveAutoLogoutChoice({})).toBe('15');
  });
});

describe('resolveIdleMinutes', () => {
  beforeEach(() => {
    installMemoryStorage();
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it('returns null while the suspension is active', () => {
    const user = { id: 'u1', auto_logout_minutes: null, auto_logout_disabled_until: mysqlOf(new Date('2026-09-28T23:59:59')) };
    expect(resolveIdleMinutes(user)).toBe(null);
  });

  it('keeps the suspension on the following day instead of dropping to 15', () => {
    setCachedAutoLogoutChoice('u1', 'off');
    const user = { id: 'u1', auto_logout_minutes: null, auto_logout_disabled_until: mysqlOf(new Date('2026-09-27T23:59:59')) };
    expect(resolveIdleMinutes(user)).toBe(null);
  });

  it('prefers the cached duration over the stored one', () => {
    setCachedAutoLogoutChoice('u1', '30');
    expect(resolveIdleMinutes({ id: 'u1', auto_logout_minutes: 15 })).toBe(30);
  });

  it('falls back to the stored duration when nothing is cached', () => {
    expect(resolveIdleMinutes({ id: 'u1', auto_logout_minutes: 60 })).toBe(60);
  });

  it('returns null when neither cache nor server value exists', () => {
    expect(resolveIdleMinutes({ id: 'u1' })).toBe(null);
    expect(resolveIdleMinutes(null)).toBe(null);
  });
});

describe('suspensionUntilMysqlDateTime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  it('produces a timestamp exactly 24 hours after selection', () => {
    expect(suspensionUntilMysqlDateTime()).toBe('2026-09-29 10:00:00');
  });

  it('is still in the future when stored as a suspension', () => {
    expect(isAutoLogoutSuspended(suspensionUntilMysqlDateTime())).toBe(true);
  });

  it('keeps the suspension active the following morning', () => {
    // 8 hours after selecting "Heute nicht" the suspension must still hold —
    // the old end-of-day expiry would already have lapsed here.
    vi.setSystemTime(new Date('2026-09-29T08:00:00'));
    expect(isAutoLogoutSuspended('2026-09-29 10:00:00')).toBe(true);
    vi.setSystemTime(new Date('2026-09-29T10:00:01'));
    expect(isAutoLogoutSuspended('2026-09-29 10:00:00')).toBe(false);
  });
});
