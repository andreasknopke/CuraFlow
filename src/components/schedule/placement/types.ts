/**
 * Shift placement — the module's interface values.
 *
 * A request names concepts (who, where, when, copy-or-move). It never mentions
 * `DropResult`, `droppableId` prefixes or draggable-id encoding: the board
 * translates those at the edge, so the module stays testable without a drag
 * library.
 *
 * @module schedule/placement/types
 */

import type { Doctor, ShiftEntry, SystemSetting, WishRequest, Workplace } from '@/types';
import type { PendingWishItem } from '../pendingWishAssignment';

/** Where the placement comes from. */
export type PlacementSource =
  /** A doctor pulled from the ward's sidebar list. */
  | { kind: 'sidebar'; doctorId: string }
  /** A doctor pulled from the "Verfügbar" row of a date. */
  | { kind: 'available'; doctorId: string }
  /** A Springer chip pulled out of the shared pool. */
  | { kind: 'pool-springer'; doctorId: string; assignmentId: string; groupId: string }
  /** An existing shift already placed on the grid. */
  | { kind: 'grid-shift'; shiftId: string };

/** The cell a placement lands on. `timeslotId` is already resolved. */
export interface PlacementTarget {
  date: string;
  position: string;
  timeslotId: string | null;
}

/**
 * A cell a request touches, whether it is the target or the source. The board
 * locks these for the duration of the drop, so a second drop onto the same cell
 * is refused rather than racing the first.
 */
export type PlacementCell = PlacementTarget;

/**
 * What the caller wants to do.
 *
 * `data` carries the fields the module has no opinion about — the resolved
 * timeslot window (`start_time`, `end_time`, `break_minutes`) that the board's
 * timeslot dialog produced. It is merged into the created or updated shift.
 */
export type PlacementRequest =
  | {
      kind: 'create';
      source: PlacementSource;
      target: PlacementTarget;
      data?: Record<string, unknown>;
      skipValidation?: boolean;
      /** Used when the wish was already decided in another dialog (e.g. suggestion click). */
      skipPendingWishPrompt?: boolean;
    }
  | { kind: 'move'; shiftId: string; target: PlacementTarget; copy?: boolean; data?: Record<string, unknown>; skipValidation?: boolean; skipPendingWishPrompt?: boolean }
  | { kind: 'delete'; shiftId: string }
  /** Re-indexing inside one cell. The board computes the order from the drag
   *  indices; the module owns the write. */
  | { kind: 'reorder'; updates: { id: string; order: number; order_manual?: boolean }[] }
  /** Row-header drop: assign the doctor to `position` on every active weekday. */
  | {
      kind: 'batch-weekdays';
      source: PlacementSource;
      position: string;
      timeslotId: string | null;
      weekDays: string[];
      data?: Record<string, unknown>;
    };

/** A single write the module decided on. */
export type PlacementOperation =
  | { op: 'create'; data: Record<string, unknown> }
  | { op: 'update'; id: string; data: Record<string, unknown> }
  | { op: 'delete'; id: string }
  | { op: 'reorder'; updates: { id: string; order: number; order_manual?: boolean }[] };

/**
 * A question the user must answer before the operations may run. The module
 * returns these; it never renders a dialog. `removableAbsenceShiftId` is the
 * blocking "Nicht verfügbar" entry the dialog may offer to delete, and
 * `rotationShiftId` the same-day rotation entry to release first.
 */
export interface PlacementConfirmation {
  blockers: string[];
  warnings: string[];
  doctorId: string;
  doctorName?: string;
  date: string;
  position: string;
  removableAbsenceShiftId?: string;
  rotationShiftId?: string;
  supervisorName?: string;
  /**
   * Set when the question is the auto-Frei next-day replacement, so the runtime
   * asks it with the shared Ja/Nein/Abbrechen prompt instead of the generic
   * override dialog. `replaceShiftId` is the entry on the next day that "Nein"
   * leaves untouched.
   */
  autoFreiReplace?: { existingPosition: string; replaceShiftId: string };
  /**
   * Open service wishes of the employee on that day. Their status is written
   * before the create so the server-side wish sync cannot answer them silently.
   */
  pendingWish?: { wishes: PendingWishItem[] };
}

/**
 * The plan a placement resolves to.
 *  - `noop`: nothing to do (same cell, already placed).
 *  - `blocked`: a hard stop the user must fix (locked cell, inactive day, duplicate).
 *  - `confirm`: operations exist but need a decision first.
 *  - `apply`: run the operations, then surface `warnings`.
 */
export type PlacementPlan =
  | { kind: 'noop' }
  | { kind: 'blocked'; reason: string }
  | { kind: 'confirm'; confirmations: PlacementConfirmation[]; operations: PlacementOperation[]; warnings: string[] }
  | { kind: 'apply'; operations: PlacementOperation[]; warnings: string[] };

/** The read-only world a decision is made against. */
export interface PlacementWorld {
  /** Shifts visible in the current view. */
  shifts: readonly ShiftEntry[];
  /** Every shift in the fetch range, including other weeks. */
  allShifts: readonly ShiftEntry[];
  doctors: readonly Doctor[];
  workplaces: readonly Workplace[];
  /** Tenant settings — the custom workplace categories that drive occupancy. */
  systemSettings: readonly SystemSetting[];
  /** Wishes in the visible range; open ones are asked about before assignment. */
  wishes?: readonly WishRequest[];
  isPublicHoliday: (date: Date) => unknown;
  /** Persistent DB block on a cell, if any. */
  getScheduleBlock: (date: string, position: string, timeslotId?: string) => { reason?: string | null } | undefined;
  /** The validator verdict for a hypothetical placement. */
  validate: (
    doctorId: string,
    dateStr: string,
    position: string,
    options?: Record<string, unknown>,
  ) => import('@/components/validation/ShiftValidation').ValidationResult;
  /** Cross-tenant conflicts; only consulted when the local verdict proceeds. */
  crossTenantConflicts?: (doctorId: string, dateStr: string) => Promise<unknown[]>;
}

/** Positions that mark an absence rather than a service. */
export const ABSENCE_POSITIONS = ['Frei', 'Krank', 'Urlaub', 'Dienstreise', 'Nicht verfügbar'] as const;

/**
 * Positions that are not a service at all. Wider than `ABSENCE_POSITIONS`:
 * the cross-tenant conflict check skips it for training, leave and availability
 * entries, while the placement checks treat only the five above as absences.
 * The two lists are deliberately distinct — see the note in the module.
 */
export const NON_SERVICE_POSITIONS = [
  'Frei', 'Krank', 'Urlaub', 'Dienstreise', 'Nicht verfügbar',
  'Fortbildung', 'Kongress', 'Elternzeit', 'Mutterschutz', 'Verfügbar',
] as const;
