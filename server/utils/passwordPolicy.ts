import crypto from 'crypto';

/**
 * Password policy for CuraFlow.
 *
 * Requirements (IT security policy, effective 2026-09-16):
 * - Minimum 12 characters
 * - Must contain uppercase, lowercase, at least one digit, at least one special character
 * - No maximum length limit
 *
 * Legacy passwords (set before this policy) remain valid for login.
 * The policy is enforced only when a password is newly set or changed.
 */

export interface PasswordPolicyError {
  code: string;
  message: string;
}

export interface PasswordPolicyResult {
  valid: boolean;
  errors: PasswordPolicyError[];
}

const MIN_LENGTH = 12;

const POLICY_RULES = [
  { code: 'MIN_LENGTH', test: (p: string) => p.length >= MIN_LENGTH, message: 'Das Passwort muss mindestens 12 Zeichen lang sein.' },
  { code: 'UPPERCASE', test: (p: string) => /[A-Z]/.test(p), message: 'Das Passwort muss mindestens einen Großbuchstaben enthalten.' },
  { code: 'LOWERCASE', test: (p: string) => /[a-z]/.test(p), message: 'Das Passwort muss mindestens einen Kleinbuchstaben enthalten.' },
  { code: 'DIGIT', test: (p: string) => /[0-9]/.test(p), message: 'Das Passwort muss mindestens eine Zahl enthalten.' },
  { code: 'SPECIAL_CHAR', test: (p: string) => /[^a-zA-Z0-9]/.test(p), message: 'Das Passwort muss mindestens ein Sonderzeichen enthalten.' },
];

/**
 * Validate a password against the current policy.
 * Returns a result object with `valid` flag and a list of unmet requirements.
 */
export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const errors: PasswordPolicyError[] = [];

  for (const rule of POLICY_RULES) {
    if (!rule.test(password)) {
      errors.push({ code: rule.code, message: rule.message });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Generate a cryptographically secure random password that satisfies the policy.
 * Used for temporary passwords sent via email.
 */
export function generateCompliantPassword(length = 16): string {
  const uppercase = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lowercase = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '!@#$%^&*()-_=+[]{}';

  const all = uppercase + lowercase + digits + special;

  const randIndex = (poolLength: number): number =>
    crypto.randomInt(0, poolLength);

  // Ensure at least one of each required category
  const pools = [uppercase, lowercase, digits, special];
  const chars: string[] = pools.map((pool) => pool[randIndex(pool.length)]);

  // Fill remaining characters from the full pool
  for (let i = chars.length; i < length; i++) {
    chars.push(all[randIndex(all.length)]);
  }

  // Shuffle (Fisher-Yates)
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}
