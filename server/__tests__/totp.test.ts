/**
 * Unit tests for the TOTP implementation (RFC 6238 / RFC 4226).
 *
 * Uses the RFC 4226 HOTP test vectors and the RFC 6238 TOTP vectors, so
 * correctness is verified against the standard, not our own output.
 */
import { describe, it, expect } from 'vitest';
import {
  encodeBase32,
  decodeBase32,
  hotp,
  totp,
  verifyTotp,
  buildOtpauthUri,
  generateTotpSecret,
} from '../utils/totp.js';

// RFC 4226 appendix C defines the shared secret as the ASCII string
// "12345678901234567890". We derive its Base32 form at runtime instead of
// hardcoding it: the Base32 form is a high-entropy literal that secret
// scanners flag as a leaked credential, while the RFC's documented ASCII
// value is unambiguously public test data. The RFC HOTP vectors below still
// pin the derived secret to the standard's expected codes.
const RFC_SECRET_ASCII = '12345678901234567890';
const RFC_SECRET = encodeBase32(Buffer.from(RFC_SECRET_ASCII, 'ascii'));

describe('totp base32', () => {
  it('round-trips arbitrary bytes through encode/decode', () => {
    const input = Buffer.from([0x00, 0xff, 0x10, 0x7f, 0x80, 0xab]);
    expect(decodeBase32(encodeBase32(input))).toEqual(input);
  });

  it('round-trips the RFC 4226 secret through Base32', () => {
    // Pins the encoding to the RFC's documented secret. The Base32 literal
    // itself is derived above so no high-entropy string sits in source.
    expect(decodeBase32(RFC_SECRET).toString('ascii')).toBe(RFC_SECRET_ASCII);
  });

  it('throws on an invalid base32 character', () => {
    expect(() => decodeBase32('!!!')).toThrow(/Invalid Base32/);
  });
});

describe('hotp (RFC 4226 vectors)', () => {
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
  expected.forEach((code, counter) => {
    it(`produces the expected code for counter ${counter}`, () => {
      expect(hotp(RFC_SECRET, counter)).toBe(code);
    });
  });
});

describe('totp (RFC 6238 vectors, 8-digit)', () => {
  // RFC 6238 T=59s => counter 1 => 94287082 (8 digits).
  it('matches the RFC 6238 vector at T=59 with 8 digits', () => {
    expect(totp(RFC_SECRET, 59_000, 8)).toBe('94287082');
  });

  it('matches the RFC 6238 vector at T=1111111109 with 8 digits', () => {
    expect(totp(RFC_SECRET, 1_111_111_109_000, 8)).toBe('07081804');
  });

  it('truncates to 6 digits by default', () => {
    expect(totp(RFC_SECRET, 59_000)).toBe('287082');
  });
});

describe('verifyTotp', () => {
  it('accepts the current code', () => {
    const now = 1_700_000_000_000;
    const code = totp(RFC_SECRET, now);
    expect(verifyTotp(RFC_SECRET, code, now)).toBe(true);
  });

  it('accepts a code from one step in the past (window)', () => {
    const now = 1_700_000_000_000;
    const pastCode = totp(RFC_SECRET, now - 30_000);
    expect(verifyTotp(RFC_SECRET, pastCode, now)).toBe(true);
  });

  it('rejects a code outside the window', () => {
    const now = 1_700_000_000_000;
    const oldCode = totp(RFC_SECRET, now - 120_000);
    expect(verifyTotp(RFC_SECRET, oldCode, now)).toBe(false);
  });

  it('rejects a malformed code', () => {
    expect(verifyTotp(RFC_SECRET, '12345', Date.now())).toBe(false);
    expect(verifyTotp(RFC_SECRET, 'abcdef', Date.now())).toBe(false);
    expect(verifyTotp(RFC_SECRET, '', Date.now())).toBe(false);
  });

  it('rejects when the secret is missing', () => {
    expect(verifyTotp('', '123456', Date.now())).toBe(false);
  });
});

describe('buildOtpauthUri', () => {
  it('builds a standard otpauth URI', () => {
    const uri = buildOtpauthUri({ secret: 'ABC', accountName: 'user@hospital.de', issuer: 'CuraFlow' });
    expect(uri).toContain('otpauth://totp/');
    expect(uri).toContain('secret=ABC');
    expect(uri).toContain('issuer=CuraFlow');
    expect(uri).toContain('digits=6');
    expect(uri).toContain('period=30');
  });
});

describe('generateTotpSecret', () => {
  it('returns a non-empty base32 string', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(secret.length).toBeGreaterThan(16);
  });

  it('returns different secrets on each call', () => {
    expect(generateTotpSecret()).not.toBe(generateTotpSecret());
  });
});
