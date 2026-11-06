/**
 * CuraFlow — per-user view state
 *
 * Each page remembers how the user left it (Wochenplan granularity, the
 * Wunschkiste doctor/filter, the Dienstplan view mode, …). The values are
 * personal and cosmetic, so they live on the account
 * (`app_users.view_preferences`) as one JSON object keyed by page.
 *
 * The schema is deliberately open: adding a toggle to a page must not require
 * a migration. What is *not* open is the page list and the value shape — the
 * endpoint only accepts the pages below with flat, JSON-serialisable values,
 * so a client cannot smuggle arbitrary data into the profile.
 *
 * @module utils/viewPreferences
 */

/** Pages allowed to store a view state. Keep in sync with `src/types/viewPreferences.ts`. */
export const VIEW_PREFERENCE_PAGES = [
  'staffPlan',
  'schedule',
  'scheduleMobile',
  'wishList',
  'serviceStaffing',
  'vacation',
  'statistics',
  'admin',
] as const;

export type ViewPreferencePage = (typeof VIEW_PREFERENCE_PAGES)[number];

export type ViewPageState = Record<string, string | number | boolean | null | string[]>;

export type ViewPreferences = Partial<Record<ViewPreferencePage, ViewPageState>>;

/** Serialized cap; the client stores a handful of ids and dates per page. */
const MAX_SERIALIZED_LENGTH = 8192;

/** A view state is a flat record, not a tree. */
const MAX_KEYS_PER_PAGE = 24;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isViewPreferencePage(value: string): value is ViewPreferencePage {
  return (VIEW_PREFERENCE_PAGES as readonly string[]).includes(value);
}

function isValidStateValue(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (Array.isArray(value)) {
    return value.every((entry) => typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean');
  }
  return false;
}

function isValidPageState(value: unknown): value is ViewPageState {
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > MAX_KEYS_PER_PAGE) return false;
  return entries.every(([key, entry]) => !FORBIDDEN_KEYS.has(key) && isValidStateValue(entry));
}

/**
 * Accepts the stored value as an object (already parsed by mysql2's JSON
 * handling) or as a JSON string.
 */
function parseCandidate(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Whether the payload can be written to `app_users.view_preferences`. */
export function isValidViewPreferences(raw: unknown): boolean {
  const candidate = parseCandidate(raw);
  if (!isPlainObject(candidate)) return false;

  const keys = Object.keys(candidate);
  if (keys.length > VIEW_PREFERENCE_PAGES.length) return false;

  for (const key of keys) {
    if (!isViewPreferencePage(key)) return false;
    if (!isValidPageState(candidate[key])) return false;
  }

  try {
    return JSON.stringify(candidate).length <= MAX_SERIALIZED_LENGTH;
  } catch {
    return false;
  }
}
