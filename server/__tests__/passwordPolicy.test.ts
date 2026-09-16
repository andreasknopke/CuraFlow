import { describe, it, expect } from 'vitest';
import { validatePasswordPolicy, generateCompliantPassword } from '../utils/passwordPolicy.js';

describe('validatePasswordPolicy', () => {
  it('accepts a compliant password (12+ chars, upper, lower, digit, special)', () => {
    const result = validatePasswordPolicy('Abcdef1!ghij2#');
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects a password shorter than 12 characters', () => {
    const result = validatePasswordPolicy('Ab1!xyz');
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'MIN_LENGTH')).toBe(true);
  });

  it('rejects a password without uppercase', () => {
    const result = validatePasswordPolicy('abcdef1!ghij2#');
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'UPPERCASE')).toBe(true);
  });

  it('rejects a password without lowercase', () => {
    const result = validatePasswordPolicy('ABCDEF1!GHIJ2#');
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'LOWERCASE')).toBe(true);
  });

  it('rejects a password without a digit', () => {
    const result = validatePasswordPolicy('Abcdefgh!ijklm');
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'DIGIT')).toBe(true);
  });

  it('rejects a password without a special character', () => {
    const result = validatePasswordPolicy('Abcdefgh1ijklm');
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'SPECIAL_CHAR')).toBe(true);
  });

  it('returns multiple errors for a very weak password', () => {
    const result = validatePasswordPolicy('abc');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });

  it('accepts a very long password (no max length limit)', () => {
    const longPassword = 'Aa1!' + 'x'.repeat(100);
    const result = validatePasswordPolicy(longPassword);
    expect(result.valid).toBe(true);
  });

  it('accepts exactly 12 characters if all rules are met', () => {
    const result = validatePasswordPolicy('Aa1!bcdefghi');
    expect(result.valid).toBe(true);
  });

  it('rejects empty string', () => {
    const result = validatePasswordPolicy('');
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBe(5);
  });
});

describe('generateCompliantPassword', () => {
  it('generates a password that passes the policy', () => {
    const password = generateCompliantPassword(16);
    const result = validatePasswordPolicy(password);
    expect(result.valid).toBe(true);
  });

  it('generates a password of the requested length', () => {
    const password = generateCompliantPassword(20);
    expect(password.length).toBe(20);
  });

  it('generates different passwords on successive calls', () => {
    const p1 = generateCompliantPassword(16);
    const p2 = generateCompliantPassword(16);
    expect(p1).not.toBe(p2);
  });

  it('generates a password with at least 12 characters by default', () => {
    const password = generateCompliantPassword();
    expect(password.length).toBeGreaterThanOrEqual(12);
  });
});
