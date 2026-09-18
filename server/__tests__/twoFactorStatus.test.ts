/**
 * Unit tests for the pure 2FA status derivation.
 */
import { describe, it, expect } from 'vitest';
import { getTwoFactorStatus, maySkipSecondFactor } from '../utils/twoFactor.js';

describe('getTwoFactorStatus', () => {
  it('reports enabled only when both flags are set and a secret exists', () => {
    const status = getTwoFactorStatus({
      id: 'u1',
      email: 'a@b.de',
      two_factor_enabled: 1,
      totp_enabled: 1,
      totp_secret: 'encrypted',
    });
    expect(status).toEqual({ enabled: true, totpEnabled: true, emailFallbackAvailable: true });
  });

  it('is disabled when two_factor_enabled is 0', () => {
    const status = getTwoFactorStatus({
      id: 'u1',
      email: 'a@b.de',
      two_factor_enabled: 0,
      totp_enabled: 1,
      totp_secret: 'encrypted',
    });
    expect(status.enabled).toBe(false);
  });

  it('is disabled when the secret is missing even if flags are set', () => {
    const status = getTwoFactorStatus({
      id: 'u1',
      email: 'a@b.de',
      two_factor_enabled: 1,
      totp_enabled: 1,
      totp_secret: null,
    });
    expect(status.enabled).toBe(false);
    expect(status.totpEnabled).toBe(false);
  });

  it('treats a pending (unconfirmed) secret as not enabled', () => {
    const status = getTwoFactorStatus({
      id: 'u1',
      email: 'a@b.de',
      two_factor_enabled: 0,
      totp_enabled: 0,
      totp_secret: 'pending-secret',
    });
    expect(status.enabled).toBe(false);
  });

  it('accepts boolean true values', () => {
    const status = getTwoFactorStatus({
      id: 'u1',
      email: 'a@b.de',
      two_factor_enabled: true,
      totp_enabled: true,
      totp_secret: 'x',
    });
    expect(status.enabled).toBe(true);
  });
});

describe('maySkipSecondFactor', () => {
  it('lets a normal user skip the second factor inside the trusted network', () => {
    expect(maySkipSecondFactor({
      isPrivileged: false,
      trustedNetwork: true,
      trustedDevice: false,
    })).toBe(true);
  });

  it('lets a normal user skip the second factor from a trusted device', () => {
    expect(maySkipSecondFactor({
      isPrivileged: false,
      trustedNetwork: false,
      trustedDevice: true,
    })).toBe(true);
  });

  it('never lets a super-admin skip via the trusted network', () => {
    // Super-admins can read arbitrary external HR data or dump the master DB,
    // so the LAN convenience does not extend to them.
    expect(maySkipSecondFactor({
      isPrivileged: true,
      trustedNetwork: true,
      trustedDevice: false,
    })).toBe(false);
  });

  it('never lets a super-admin skip via a trusted device', () => {
    expect(maySkipSecondFactor({
      isPrivileged: true,
      trustedNetwork: false,
      trustedDevice: true,
    })).toBe(false);
  });

  it('requires the second factor when neither bypass applies', () => {
    expect(maySkipSecondFactor({
      isPrivileged: false,
      trustedNetwork: false,
      trustedDevice: false,
    })).toBe(false);
  });

  it('denies a super-admin even when both bypasses are available', () => {
    expect(maySkipSecondFactor({
      isPrivileged: true,
      trustedNetwork: true,
      trustedDevice: true,
    })).toBe(false);
  });
});
