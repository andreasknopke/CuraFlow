/**
 * CuraFlow — Auto-Frei next-day replacement
 *
 * Placing a shift on an auto-off workplace books a "Frei" on the next working
 * day. When that day already holds another entry, the scheduler has to decide
 * whether it may be replaced — unless the tenant switched the automatic
 * replacement on, or the user opted in for the current session.
 *
 * All three plan views (Wochenplan, Dienstbesetzung, Mitarbeiterplan) write the
 * same rows, so the question is answered here once: `findAutoFreiReplaceRequest`
 * detects it, `decideAutoFreiReplace` asks (or auto-approves) and returns what
 * may be written. The dialog and the writes stay with the caller.
 *
 * @module schedule/autoFreiReplace
 */

import { planAutoFreiPlacement, type AutoFreiShift, type AutoFreiWorkplace } from '@/utils/autoFrei';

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

/** The position the auto-Frei generator books. */
export const AUTO_FREI_POSITION = 'Frei';

/** The note it books with. */
export const AUTO_FREI_NOTE = 'Autom. Freizeitausgleich';

export interface AutoFreiReplaceLookup<T extends AutoFreiShift> {
  /** Employee whose placement would generate the Frei. */
  doctorId: string;
  /** ISO day of the placement. */
  dateStr: string;
  /** Workplace of the placement (its `auto_off` decides). */
  position: string;
  shifts: readonly T[];
  workplaces: readonly AutoFreiWorkplace[];
  isPublicHoliday?: (date: Date) => unknown;
}

/**
 * The question this placement raises, or `null` when there is nothing to ask —
 * either the workplace books no Frei, or the next working day is free.
 */
export function findAutoFreiReplaceRequest<T extends AutoFreiShift>({
  doctorId,
  dateStr,
  position,
  shifts,
  workplaces,
  isPublicHoliday,
}: AutoFreiReplaceLookup<T>): AutoFreiReplaceRequest | null {
  const plan = planAutoFreiPlacement({ doctorId, dateStr, position, shifts, workplaces, isPublicHoliday });
  if (plan.kind !== 'create') return null;

  const existing = shifts.find((shift) => shift.date === plan.date && shift.doctor_id === doctorId);
  if (!existing || existing.position === AUTO_FREI_POSITION) return null;
  return { date: plan.date, position: existing.position };
}

/** What the caller may write after the question was answered. */
export interface AutoFreiReplaceDecision {
  /** False only on "Abbrechen": nothing at all may be written. */
  proceed: boolean;
  /** Whether the occupied next day may be replaced with "Frei". */
  replace: boolean;
}

/** Maps a raw answer to the write decision. */
export function answerToDecision(answer: AutoFreiReplaceAnswer): AutoFreiReplaceDecision {
  return { proceed: answer !== 'cancel', replace: answer === 'yes' };
}

/**
 * Answers "may I replace the next day?" for one placement.
 *
 * @param conflict - result of `findAutoFreiReplaceRequest`; `null` skips the ask.
 * @param autoReplace - tenant switch or session opt-in.
 * @param ask - shows the prompt; only called when neither answers for us.
 */
export async function decideAutoFreiReplace({
  conflict,
  autoReplace,
  ask,
}: {
  conflict: AutoFreiReplaceRequest | null;
  autoReplace: boolean;
  ask: (request: AutoFreiReplaceRequest) => Promise<AutoFreiReplaceAnswer>;
}): Promise<AutoFreiReplaceDecision> {
  if (!conflict || autoReplace) return { proceed: true, replace: true };
  return answerToDecision(await ask(conflict));
}
