/**
 * CuraFlow — Wünsche und die tatsächliche Einteilung
 *
 * Sobald eine Person für einen Tag eingeplant wird, ist ein offener Wunsch für
 * diesen Tag kein offener Punkt mehr: er ist entweder erfüllt oder nicht. Die
 * Aufgabenliste des Dashboards darf ihn deshalb nicht weiter anbieten, und die
 * Person muss erfahren, dass sie eingeteilt wurde — und was daraus für ihren
 * Wunsch folgt.
 *
 * Diese Regel liegt auf dem Server, weil drei Ansichten (Wochenplan,
 * Dienstbesetzung, Mitarbeiterplan) Dienste schreiben. Läuft sie im Client,
 * müsste jede Ansicht dieselbe Logik nochmal implementieren.
 *
 * Die Entscheidung selbst ist eine reine Funktion ohne DB-Zugriff
 * (`resolveWishDecisions`) und damit ohne MySQL testbar.
 *
 * @module utils/wishPlanSync
 */

import crypto from 'crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';

import { isCentralAbsencePosition } from './centralAbsences.js';

export interface PlannedShiftInput {
  id?: string | null;
  doctor_id?: string | null;
  date?: string | Date | null;
  position?: string | null;
}

export interface PendingWishInput {
  id: string;
  type?: string | null;
  position?: string | null;
}

/** How a wish turned out once the plan is fixed. */
export type WishOutcome = 'fulfilled' | 'not_fulfilled';

export interface WishDecision {
  id: string;
  /** `approved` when fulfilled, `rejected` when the plan contradicts the wish. */
  status: 'approved' | 'rejected';
  outcome: WishOutcome;
  /** German label for the message, e.g. "Dienstwunsch: Frühschicht". */
  label: string;
}

/** `yyyy-MM-dd` from a Date or a string, or null. */
export const toIsoDay = (value: string | Date | null | undefined): string | null => {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (match) return `${match[1]}-${match[2]}-${match[3]}`;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }
  return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
};

/** `dd.MM.yyyy` for a plan day, used in the employee-facing message. */
export const formatPlanDay = (isoDay: string): string => {
  const [year, month, day] = isoDay.split('-');
  return `${day}.${month}.${year}`;
};

const wishLabel = (wish: PendingWishInput): string => {
  if (wish.type === 'avoid_service') return `Dienst vermeiden: ${wish.position ?? 'Dienst'}`;
  if (wish.type === 'no_service') return 'Kein Dienst';
  return `Dienstwunsch: ${wish.position ?? 'Beliebiger Dienst'}`;
};

/**
 * Decide what the planned position means for each open wish of that day.
 *
 * - a service wish is fulfilled when the planned position is the wished one
 *   (a wish without a position accepts any service);
 * - an avoidance wish is fulfilled when the planned position is a *different*
 *   service than the one to avoid;
 * - "kein Dienst" can never be fulfilled: the person is working that day.
 *
 * Fulfilled wishes become `approved`, the others `rejected`. Both leave the
 * dashboard queue, which is the point: a wish that the plan already answered
 * must not keep asking for a decision.
 */
export function resolveWishDecisions(
  wishes: ReadonlyArray<PendingWishInput>,
  plannedPosition: string | null | undefined,
): WishDecision[] {
  const position = String(plannedPosition ?? '');
  if (!position) return [];

  return wishes.map((wish) => {
    const label = wishLabel(wish);
    const wishedPosition = wish.position == null ? '' : String(wish.position);

    let fulfilled: boolean;
    if (wish.type === 'avoid_service') {
      fulfilled = wishedPosition !== position;
    } else if (wish.type === 'no_service') {
      fulfilled = false;
    } else {
      fulfilled = !wishedPosition || wishedPosition === position;
    }

    return {
      id: wish.id,
      status: fulfilled ? 'approved' : 'rejected',
      outcome: fulfilled ? 'fulfilled' : 'not_fulfilled',
      label,
    };
  });
}

/**
 * One sentence for the employee's news feed: that they were scheduled and
 * what that means for their wish(es).
 */
export function buildAssignmentMessage(
  isoDay: string,
  position: string,
  decisions: ReadonlyArray<WishDecision>,
  wishesById: ReadonlyMap<string, PendingWishInput>,
): string {
  const head = `Eingeteilt am ${formatPlanDay(isoDay)}: ${position}`;
  if (decisions.length === 0) return head;

  const parts = decisions.map((decision) => {
    const wish = wishesById.get(decision.id);
    const label = wish ? wishLabel(wish) : decision.label;
    return decision.outcome === 'fulfilled'
      ? `${label} ist damit erfüllt`
      : `${label} ist damit nicht erfüllt`;
  });

  return `${head} – ${parts.join('; ')}.`;
}

interface WishRow extends RowDataPacket {
  id: string;
  type: string | null;
  position: string | null;
}

/**
 * Close the open wishes of a day and tell the employee about the placement.
 *
 * Every step is best-effort: a shift is already written at this point, so a
 * failing follow-up must never turn the write into an error. Problems are
 * logged without personal data.
 */
export async function syncWishesForPlannedShift(
  dbPool: Pool,
  shift: PlannedShiftInput,
  options: { notify?: boolean } = {},
): Promise<{ decided: number }> {
  const doctorId = shift.doctor_id ? String(shift.doctor_id) : '';
  const isoDay = toIsoDay(shift.date);
  const position = shift.position == null ? '' : String(shift.position);
  if (!doctorId || !isoDay || !position) return { decided: 0 };
  // An absence is not a placement ("Urlaub" does not answer a service wish).
  if (isCentralAbsencePosition(position)) return { decided: 0 };

  let rows: WishRow[] = [];
  try {
    const [result] = await dbPool.execute(
      `SELECT id, type, \`position\`
         FROM WishRequest
        WHERE doctor_id = ?
          AND status = 'pending'
          AND (
            DATE(\`date\`) = ?
            OR (range_start IS NOT NULL AND range_end IS NOT NULL
                AND DATE(range_start) <= ? AND DATE(range_end) >= ?)
          )`,
      [doctorId, isoDay, isoDay, isoDay],
    ) as [WishRow[], unknown];
    rows = Array.isArray(result) ? result : [];
  } catch (error) {
    console.warn('[wishPlanSync] could not load the day\'s wishes', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return { decided: 0 };
  }

  const decisions = resolveWishDecisions(rows, position);
  const wishesById = new Map(rows.map((row) => [String(row.id), row as PendingWishInput]));

  for (const decision of decisions) {
    try {
      await dbPool.execute(
        'UPDATE WishRequest SET status = ?, user_viewed = 0, admin_comment = ?, updated_date = NOW() WHERE id = ?',
        [
          decision.status,
          decision.status === 'approved'
            ? 'Durch die Diensteinteilung erfüllt'
            : 'Durch die Diensteinteilung nicht erfüllt',
          decision.id,
        ],
      );
    } catch (error) {
      console.warn('[wishPlanSync] could not update a wish', {
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  if (options.notify !== false) {
    await notifyEmployeeOfAssignment(dbPool, {
      doctorId,
      isoDay,
      shiftId: shift.id ? String(shift.id) : null,
      message: buildAssignmentMessage(isoDay, position, decisions, wishesById),
    });
  }

  return { decided: decisions.length };
}

async function notifyEmployeeOfAssignment(
  dbPool: Pool,
  input: { doctorId: string; isoDay: string; shiftId: string | null; message: string },
): Promise<void> {
  try {
    await dbPool.execute(
      `INSERT INTO ShiftNotification
         (id, shift_entry_id, doctor_id, \`date\`, type, message, acknowledged, created_date, updated_date)
       VALUES (?, ?, ?, ?, 'create', ?, 0, NOW(), NOW())`,
      [crypto.randomUUID(), input.shiftId, input.doctorId, input.isoDay, input.message],
    );
  } catch (error) {
    console.warn('[wishPlanSync] could not notify the employee', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
  }
}
