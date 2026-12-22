/**
 * CuraFlow — offener Dienstwunsch vor dem Eintragen
 *
 * Zeigt der Wochenplan einen offenen Dienstwunsch, soll das Ziehen einer Person
 * auf diesen Tag den Wunsch nicht mehr stillschweigend beantworten. Vor dem
 * Schreiben fragt ein Dialog:
 *  - „Mitarbeiter eintragen und Dienstwunsch merken“ → `noted`
 *  - „Dienstwunsch ablehnen“ → `rejected`
 *  - „Abbrechen“ → nichts wird geschrieben
 *
 * Die reinen Regeln (welche Wünsche gelten, welche Status geschrieben wird,
 * Labels) liegen hier ohne React, damit Dialog und Placement dieselbe Sicht
 * auf denselben Tag haben.
 *
 * @module components/schedule/pendingWishAssignment
 */

import { isWishOnDate } from '@/utils/wishRange';

/** Wünsche, die als „offen“ gelten (weder bestätigt noch abgelehnt). */
export const OPEN_PENDING_WISH_STATUSES = ['pending', 'noted'] as const;

/** Die drei Antworten des Dialogs. */
export type PendingWishAnswer = 'remember' | 'reject' | 'cancel';

/** Der Status, der für den Wunsch geschrieben wird; `null` bei Abbruch. */
export type PendingWishDecisionStatus = 'noted' | 'rejected';

export interface PendingWishLike {
  id: string;
  doctor_id?: string | null;
  date?: string | Date | null;
  range_start?: string | Date | null;
  range_end?: string | Date | null;
  type?: string | null;
  position?: string | null;
  status?: string | null;
}

/** Minimaler Wunsch, den Dialog und Placement weiterreichen. */
export interface PendingWishItem {
  id: string;
  type?: string | null;
  position?: string | null;
}

export interface PendingWishQuestion {
  doctorId: string;
  doctorName?: string | null;
  date: string;
  position: string;
  wishes: PendingWishItem[];
}

const isOpenStatus = (status: string | null | undefined): boolean =>
  (OPEN_PENDING_WISH_STATUSES as readonly string[]).includes(String(status ?? ''));

/**
 * Alle offenen Dienstwünsche eines Mitarbeiters an einem Tag.
 *
 * Zeitraumswünsche zählen an jedem Tag des Zeitraums (`isWishOnDate`), genau
 * wie die Plananzeige sie berechnet.
 */
export function findOpenPendingWishes(
  wishes: ReadonlyArray<PendingWishLike> | null | undefined,
  doctorId: string,
  dateStr: string,
): PendingWishItem[] {
  if (!wishes || wishes.length === 0 || !doctorId || !dateStr) return [];

  return wishes
    .filter((wish) => Boolean(wish)
      && String(wish.doctor_id ?? '') === String(doctorId)
      && isOpenStatus(wish.status)
      && isWishOnDate(wish, dateStr))
    .map((wish) => ({
      id: String(wish.id),
      type: wish.type ?? null,
      position: wish.position ?? null,
    }));
}

/** Maps a dialog answer to the wish status written before the shift. */
export function wishStatusForAnswer(answer: PendingWishAnswer): PendingWishDecisionStatus | null {
  if (answer === 'remember') return 'noted';
  if (answer === 'reject') return 'rejected';
  return null;
}

/** German label for one wish, matching the plan's own wording. */
export function describePendingWish(wish: PendingWishItem): string {
  if (wish.type === 'avoid_service') {
    return `Dienst vermeiden: ${wish.position ?? 'Dienst'}`;
  }
  if (wish.type === 'no_service') {
    return 'Kein Dienst';
  }
  return `Dienstwunsch: ${wish.position ?? 'Beliebiger Dienst'}`;
}

/** Comma-separated list for the dialog description. */
export function describePendingWishes(wishes: ReadonlyArray<PendingWishItem>): string {
  return wishes.map(describePendingWish).join(', ');
}
