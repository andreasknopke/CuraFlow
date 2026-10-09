/**
 * CuraFlow — News feed date formatting
 *
 * Small, dependency-light formatter for the news feed. Kept separate from
 * `newsFeed.ts` so the aggregation rules stay free of presentation concerns.
 *
 * @module utils/newsFeedFormat
 */

/** Format an ISO date string as a German short date, or null when unusable. */
export function formatNewsDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${parsed.getUTCFullYear()}`;
}
