/**
 * CuraFlow — Auto-Frei next-day replacement
 *
 * Placing a shift on an auto-off workplace books a "Frei" on the next working
 * day. When that day already holds another entry, the scheduler has to decide
 * whether it may be replaced — unless the tenant switched the automatic
 * replacement on, or the user opted in for the current session.
 *
 * This module owns the decision, the setting key and the session flag; the UI
 * (dialog) and the write path live in the caller.
 *
 * @module schedule/autoFreiReplace
 */

/** Tenant setting: replace the next day automatically, without asking. */
export const AUTO_FREI_AUTO_REPLACE_SETTING_KEY = 'auto_frei_auto_replace';

/** Session-scoped opt-in, cleared when the browser tab is closed. */
const SESSION_STORAGE_KEY = 'curaflow:auto-frei-auto-replace';

/** The three answers the prompt offers. */
export type AutoFreiReplaceAnswer = 'yes' | 'no' | 'cancel';

/** The next working day already holding an entry that auto-Frei would replace. */
export interface AutoFreiReplaceRequest {
  /** ISO date (`yyyy-MM-dd`) of the conflicting next working day. */
  date: string;
  /** The position currently stored on that day. */
  position: string;
}

export interface AutoFreiReplaceSettings {
  /** Raw tenant setting value; `'true'` enables the automatic replacement. */
  settingValue?: string | null;
  /** Session-scoped opt-in chosen in a previous prompt. */
  sessionAutoReplace?: boolean;
}

/**
 * Whether the next day may be replaced without asking. The session opt-in wins
 * over the tenant default so a single click is enough for the current session.
 */
export function isAutoFreiAutoReplaceEnabled({
  settingValue,
  sessionAutoReplace = false,
}: AutoFreiReplaceSettings): boolean {
  return sessionAutoReplace || settingValue === 'true';
}

/** Read the session opt-in. Storage may be unavailable (private mode). */
export function readSessionAutoReplace(): boolean {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist the session opt-in. Failures must never break scheduling. */
export function writeSessionAutoReplace(enabled: boolean): void {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Storage unavailable — the prompt simply appears again next time.
  }
}
