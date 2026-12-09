/**
 * Per-tab identifier sent with database writes so the realtime broadcaster can
 * tell the writer's own echo apart from another client's change.
 *
 * Kept in `sessionStorage`: a new tab means a new id, so a second tab of the
 * same user still receives the other tab's writes.
 */

export const REALTIME_CLIENT_ID_HEADER = 'x-realtime-client-id';

const STORAGE_KEY = 'curaflow.realtimeClientId';

let fallbackId: string | null = null;

const createId = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `client-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
};

/** Stable id of this tab, created on first use. */
export function getRealtimeClientId(): string {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
    const created = createId();
    sessionStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    // Private mode / blocked storage: stay stable for the lifetime of the tab.
    fallbackId ??= createId();
    return fallbackId;
  }
}
