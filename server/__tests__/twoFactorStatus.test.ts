/**
 * Unit tests for the pure 2FA status derivation.
 */
import { describe, it, expect } from 'vitest';
import { getTwoFactorStatus } from '../utils/twoFactor.js';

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
