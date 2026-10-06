/**
 * Helpers for wall-clock "time of day" values that end up in MySQL TIME
 * columns (e.g. the individual time window of a rotation assignment).
 *
 * Accepts 'HH:MM' as typed by an <input type="time"> and 'HH:MM:SS' as
 * MySQL returns it. Returns null for anything else so callers can reject
 * the request instead of writing a malformed TIME value.
 */

const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** True when the value is a valid 24h time of day. */
export function isValidTimeOfDay(value: unknown): boolean {
  return typeof value === 'string' && TIME_OF_DAY_PATTERN.test(value.trim());
}

/**
 * Normalize a time of day to the 'HH:MM:SS' form MySQL stores.
 * Returns null when the value is not a valid time.
 */
export function normalizeTimeOfDay(value: unknown): string | null {
  if (!isValidTimeOfDay(value)) return null;
  const trimmed = (value as string).trim();
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
}
