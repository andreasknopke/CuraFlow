/**
 * CuraFlow — Push notification preferences
 *
 * Users decide which kinds of messages reach their push devices. The choice is
 * stored per account in `app_users.push_preferences` as a JSON object. Missing
 * or unknown keys fall back to the defaults, so adding a category later is
 * opt-out rather than a breaking change.
 *
 * @module utils/pushPreferences
 */

export const PUSH_CATEGORIES = [
  'shift_changes',
  'wish_decisions',
  'absence_decisions',
  'wish_reminder',
  'wish_approvals',
  'absence_approvals',
] as const;

/** The kinds of push messages a user can switch on or off. */
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export type PushPreferences = Record<PushCategory, boolean>;

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  shift_changes: true,
  wish_decisions: true,
  absence_decisions: true,
  wish_reminder: true,
  wish_approvals: true,
  absence_approvals: true,
};

function isPushCategory(value: string): value is PushCategory {
  return (PUSH_CATEGORIES as readonly string[]).includes(value);
}

/** Turn the stored value (JSON string or object) into a complete preference set. */
export function normalizePushPreferences(raw: unknown): PushPreferences {
  let source: unknown = raw;
  if (typeof raw === 'string') {
    try {
      source = JSON.parse(raw);
    } catch {
      source = null;
    }
  }

  const result: PushPreferences = { ...DEFAULT_PUSH_PREFERENCES };
  if (source && typeof source === 'object') {
    for (const category of PUSH_CATEGORIES) {
      const value = (source as Record<string, unknown>)[category];
      if (typeof value === 'boolean') result[category] = value;
    }
  }
  return result;
}

/** Whether the (already normalized) preferences allow the given category. */
export function wantsPush(preferences: PushPreferences, category: PushCategory): boolean {
  return preferences[category];
}

/**
 * Validate a client-supplied preference object: a plain object whose keys are
 * known categories mapped to booleans. Unknown keys are rejected so a typo
 * surfaces instead of silently storing a no-op setting.
 */
export function isValidPushPreferences(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  return Object.entries(raw as Record<string, unknown>).every(
    ([key, value]) => isPushCategory(key) && typeof value === 'boolean',
  );
}
