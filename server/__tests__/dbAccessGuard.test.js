import { describe, expect, it } from 'vitest';
import { dbProxyDenialReason, isAccountLevelTable } from '../utils/dbAccessGuard.js';

/**
 * Regression tests for the master-DB access guard on the generic DB-proxy
 * endpoints (/api/db, /api/atomic).
 *
 * Exploit being closed: a normal tenant user POSTs to /api/db (or /api/atomic)
 * WITHOUT an x-db-token. tenantDbMiddleware then resolves req.db to the master
 * pool, and the generic CRUD dispatch writes app_users (role='admin') or reads
 * db_tokens. The guard must deny master-pool requests and hard-block the
 * account/auth tables by name.
 */
describe('dbAccessGuard — master-DB / account-table block', () => {
  describe('isAccountLevelTable', () => {
    it('blocks app_users and db_tokens', () => {
      expect(isAccountLevelTable('app_users')).toBe(true);
      expect(isAccountLevelTable('db_tokens')).toBe(true);
    });

    it('matches case-insensitively', () => {
      expect(isAccountLevelTable('App_Users')).toBe(true);
      expect(isAccountLevelTable('DB_TOKENS')).toBe(true);
    });

    it('allows ordinary tenant tables', () => {
      expect(isAccountLevelTable('Doctor')).toBe(false);
      expect(isAccountLevelTable('ShiftEntry')).toBe(false);
      expect(isAccountLevelTable('SystemSetting')).toBe(false);
    });

    it('rejects non-string values', () => {
      expect(isAccountLevelTable(undefined)).toBe(false);
      expect(isAccountLevelTable(null)).toBe(false);
      expect(isAccountLevelTable(42)).toBe(false);
    });
  });

  describe('dbProxyDenialReason', () => {
    it('denies a master-pool request (no tenant token) for any table', () => {
      // The core privilege-escalation vector: update app_users with no token.
      expect(dbProxyDenialReason('app_users', false)).toBeTypeOf('string');
      // Even an ordinary table is denied against the master pool.
      expect(dbProxyDenialReason('Doctor', false)).toBeTypeOf('string');
    });

    it('denies isCustomDb=undefined (treated as master pool)', () => {
      expect(dbProxyDenialReason('Doctor', undefined)).toBeTypeOf('string');
    });

    it('hard-blocks account/auth tables even on a tenant pool (defence in depth)', () => {
      expect(dbProxyDenialReason('app_users', true)).toBeTypeOf('string');
      expect(dbProxyDenialReason('db_tokens', true)).toBeTypeOf('string');
    });

    it('blocks plan release tables and the release setting from generic CRUD', () => {
      expect(dbProxyDenialReason('PlanRelease', true)).toBeTypeOf('string');
      expect(dbProxyDenialReason('PlanReleaseChange', true)).toBeTypeOf('string');
      expect(dbProxyDenialReason('PlanReleaseSetting', true)).toBeTypeOf('string');
      expect(dbProxyDenialReason('SystemSetting', true, { key: 'plan_release_minimum_status' })).toBeNull();
    });

    it('allows an ordinary tenant table on a tenant pool', () => {
      expect(dbProxyDenialReason('Doctor', true)).toBeNull();
      expect(dbProxyDenialReason('ShiftEntry', true)).toBeNull();
      expect(dbProxyDenialReason('SystemSetting', true)).toBeNull();
    });
  });
});
