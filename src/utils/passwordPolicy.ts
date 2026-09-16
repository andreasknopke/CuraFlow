/**
 * Client-side password policy validation (mirrors server/utils/passwordPolicy.ts).
 * Used for immediate UI feedback before submitting to the API.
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

export function validatePasswordPolicy(password: string): PasswordPolicyResult {
  const errors: PasswordPolicyError[] = [];

  for (const rule of POLICY_RULES) {
    if (!rule.test(password)) {
      errors.push({ code: rule.code, message: rule.message });
    }
  }

  return { valid: errors.length === 0, errors };
}
