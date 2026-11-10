/**
 * CuraFlow — session-scoped schedule anchor
 *
 * The Dienstplan remembers the visible day/week while the user is working, but
 * that must NOT survive the session: returning the next morning to a week left
 * over from yesterday confuses people ("where is today?").
 *
 * The anchor therefore lives in `sessionStorage`, not on the account:
 *  - same session (navigation, reloads) → the period is kept,
 *  - new session (new tab, browser restarted) → back to today.
 *
 * `viewMode` and the section tab are genuine preferences and stay on the
 * account (see `useViewState`).
 *
 * @module utils/scheduleAnchor
 */

import { format, isValid, parseISO } from 'date-fns';

const STORAGE_KEY = 'curaflow_schedule_anchor';

const getStorage = (): Storage | null => {
    try {
        return globalThis.sessionStorage ?? null;
    } catch {
        return null;
    }
};

/** The period the user last looked at in this session, or `null` for "start on today". */
export function readScheduleAnchor(): Date | null {
    try {
        const raw = getStorage()?.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = parseISO(raw);
        return isValid(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/** Remember the visible period for the rest of this session. Invalid dates are ignored. */
export function writeScheduleAnchor(date: Date): void {
    try {
        if (!isValid(date)) return;
        getStorage()?.setItem(STORAGE_KEY, format(date, 'yyyy-MM-dd'));
    } catch {
        // Storage is optional; without it the board simply starts on today.
    }
}
