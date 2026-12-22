/**
 * Shift placement — the decision core.
 *
 * Answers "what would this drop do?" without touching a mutation, a dialog or a
 * cache. The board calls it, renders what comes back, and hands the operations
 * to a write adapter. Keeping the decision pure is what finally gives the drop
 * path a test surface: `@hello-pangea/dnd` cannot be driven in happy-dom, so
 * every previous attempt to test a drag was skipped.
 *
 * The rules encoded here are the ones previously spread across
 * `useDragHandlers.handleDragEnd` and the board's `checkConflicts*` callbacks.
 * Behaviour is preserved exactly, including the two absence lists and the
 * order of the checks — a reordering here changes what the user sees first.
 *
 * @module schedule/placement/decide
 */

import { format, parseISO } from 'date-fns';
import { planAutoFreiPlacement } from '@/utils/autoFrei';
import { getWorkplaceCategoriesFromSettings, workplaceAllowsMultiple } from '@/utils/workplaceCategoryUtils';
import { resolvePlacement } from '@/components/validation/placement/placementDecision';
import { AUTO_FREI_NOTE, AUTO_FREI_POSITION } from '../autoFreiReplace';
import { findOpenPendingWishes, type PendingWishItem } from '../pendingWishAssignment';
import { ABSENCE_POSITIONS, NON_SERVICE_POSITIONS } from './types';
import type {
  PlacementCell,
  PlacementConfirmation,
  PlacementOperation,
  PlacementPlan,
  PlacementRequest,
  PlacementTarget,
  PlacementWorld,
} from './types';

const DEFAULT_ACTIVE_DAYS = [1, 2, 3, 4, 5];

/** A shift is an absence entry rather than a service. */
const isAbsencePosition = (position: string): boolean =>
  (ABSENCE_POSITIONS as readonly string[]).includes(position);

/** A shift is not a service at all (training, leave, availability). */
const isNonServicePosition = (position: string): boolean =>
  (NON_SERVICE_POSITIONS as readonly string[]).includes(position);

/** Does `position` accept work on `dateStr`? A holiday behaves like Sunday. */
export function isWorkplaceActiveOnDate(
  world: PlacementWorld,
  position: string,
  dateStr: string,
): boolean {
  const workplace = world.workplaces.find((w) => w.name === position);
  if (!workplace) return true;
  const activeDays =
    workplace.active_days && workplace.active_days.length > 0
      ? workplace.active_days
      : DEFAULT_ACTIVE_DAYS;
  const date = parseISO(`${dateStr}T00:00:00`);
  if (world.isPublicHoliday(date)) {
    return activeDays.some((d) => Number(d) === 0);
  }
  return activeDays.some((d) => Number(d) === date.getDay());
}

/** Shifts sharing the cell. Timeslot-aware when the workplace uses timeslots. */
function cellShifts(
  world: PlacementWorld,
  target: PlacementTarget,
  ignoreId?: string,
): PlacementWorld['shifts'] {
  const timeslotDriven = world.workplaces.find((w) => w.name === target.position)?.timeslots_enabled;
  return world.shifts.filter((s) => {
    if (s.date !== target.date || s.position !== target.position) return false;
    if (ignoreId && s.id === ignoreId) return false;
    if (timeslotDriven) {
      return target.timeslotId ? s.timeslot_id === target.timeslotId : !s.timeslot_id;
    }
    return true;
  });
}

/**
 * The shift currently occupying the cell, or null when the workplace allows
 * multiple occupants.
 */
export function findOccupyingShift(
  world: PlacementWorld,
  target: PlacementTarget,
  ignoreId?: string,
): PlacementWorld['shifts'][number] | null {
  const workplace = world.workplaces.find((w) => w.name === target.position);
  if (!workplace) return null;
  const customCategories = getWorkplaceCategoriesFromSettings([...world.systemSettings]);
  if (workplaceAllowsMultiple(workplace, customCategories)) return null;
  // Mirror rows are derived data (rotation workplaces), not manual bookings:
  // they never count as "occupying" a cell for displacement. The rotation-mirror
  // sync suppresses them once a manual row lands in the cell.
  return cellShifts(world, target, ignoreId).find((s) => !s.rotation_mirror) ?? null;
}

/** The shift shape `resolvePlacement` needs: only the identity fields. */
function toPlacementShift(shift: PlacementWorld['shifts'][number]) {
  return { id: shift.id!, date: shift.date, doctor_id: shift.doctor_id!, position: shift.position };
}

/** The next `order` value for a cell. */
function nextOrder(shiftsInCell: readonly { order?: number | null }[]): number {
  return shiftsInCell.reduce((max, s) => Math.max(max, s.order || 0), -1) + 1;
}

/** The doctor's other service entries on a date — cleared when they go absent. */
function otherShiftsOnDate(
  world: PlacementWorld,
  doctorId: string,
  dateStr: string,
  excludeId?: string,
) {
  return world.shifts.filter(
    (s) =>
      s.doctor_id === doctorId &&
      s.date === dateStr &&
      s.id !== excludeId &&
      !isAbsencePosition(s.position) &&
      // Mirror rows are derived data: removing them when the doctor goes absent
      // is the rotation-mirror sync's job (silent — no confirmation needed).
      !s.rotation_mirror,
  );
}

/** Staffing warnings for a hypothetical placement, as a single message. */
function staffingWarnings(world: PlacementWorld, doctorId: string, dateStr: string): string[] {
  return world.validate(doctorId, dateStr, 'Frei', {}).warnings;
}

/** Limit warnings for a hypothetical placement. */
function limitWarnings(world: PlacementWorld, doctorId: string, dateStr: string, position: string): string[] {
  return world
    .validate(doctorId, dateStr, position, {})
    .violations.filter((v) => v.ruleId === 'service_limits' && v.severity === 'warning')
    .map((v) => v.message);
}

/** The confirmation the override dialog needs for a verdict. */
function confirmationFromDecision(
  decision: ReturnType<typeof resolvePlacement>,
  base: Omit<PlacementConfirmation, 'blockers' | 'warnings' | 'doctorName' | 'removableAbsenceShiftId' | 'rotationShiftId' | 'supervisorName'>,
): PlacementConfirmation | null {
  if (decision.action !== 'override') return null;
  return {
    ...base,
    blockers: decision.blockers,
    warnings: decision.warnings,
    doctorName: decision.doctorName,
    removableAbsenceShiftId: decision.removableAbsence?.shiftId,
    rotationShiftId: decision.rotationShiftId,
    supervisorName: decision.supervisorName,
  };
}

/**
 * The local verdict plus the cross-tenant check. Mirrors the board's
 * `checkConflictsWithOverride`: cross-tenant conflicts are only consulted when
 * the local verdict proceeds, and only for service positions.
 */
async function decideConflicts(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
  excludeShiftId?: string,
  skipValidation = false,
): Promise<PlacementConfirmation | null> {
  if (skipValidation) return null;
  const result = world.validate(doctorId, target.date, target.position, {
    excludeShiftId,
  });
  const decision = resolvePlacement(result, {
    doctorId,
    dateStr: target.date,
    doctors: [...world.doctors],
    allShifts: world.allShifts.map(toPlacementShift),
    workplaces: [...world.workplaces],
  });

  const confirmation = confirmationFromDecision(decision, {
    doctorId,
    date: target.date,
    position: target.position,
  });
  if (confirmation) return confirmation;

  if (isNonServicePosition(target.position) || !world.crossTenantConflicts) return null;

  const conflicts = await world.crossTenantConflicts(doctorId, target.date);
  if (conflicts.length === 0) return null;

  const names = [
    ...new Set(
      conflicts
        .map((conflict) => (conflict as { related_employee_name?: unknown }).related_employee_name)
        .filter((name): name is string => typeof name === 'string'),
    ),
  ].join(', ');
  return {
    blockers: [
      `Dienstkonflikt (mandantenübergreifend): „${names}" hat eine Beziehung mit aktiviertem Dienstkonflikt und ist am selben Tag in einem anderen Mandanten ebenfalls für einen Dienst eingeteilt.`,
    ],
    warnings: [],
    doctorId,
    doctorName: world.doctors.find((d) => d.id === doctorId)?.name,
    date: target.date,
    position: target.position,
  };
}

/**
 * The confirmation shown before an absence placement: the entries that will be
 * deleted, plus staffing warnings. Mirrors `checkAbsenceDropConflicts`.
 */
function decideAbsenceConflicts(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
  excludeShiftId?: string,
): PlacementConfirmation | null {
  const toDelete = otherShiftsOnDate(world, doctorId, target.date, excludeShiftId);
  const warnings = staffingWarnings(world, doctorId, target.date);
  if (toDelete.length === 0 && warnings.length === 0) return null;

  const messages: string[] = [];
  if (toDelete.length > 0) {
    messages.push(`Bestehende Einträge werden gelöscht: ${toDelete.map((s) => `"${s.position}"`).join(', ')}`);
  }
  messages.push(...warnings);

  return {
    blockers: messages,
    warnings: [],
    doctorId,
    doctorName: world.doctors.find((d) => d.id === doctorId)?.name,
    date: target.date,
    position: target.position,
  };
}

/**
 * What the next working day becomes when a service lands on an auto-off
 * workplace. Mirrors `handlePostShiftOff` / the create path's auto-frei block.
 */
function planAutoFreiCreate(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
): { operations: PlacementOperation[]; warnings: string[]; confirmation?: PlacementConfirmation } {
  const plan = planAutoFreiPlacement({
    doctorId,
    dateStr: target.date,
    position: target.position,
    shifts: world.allShifts,
    workplaces: world.workplaces,
    isPublicHoliday: world.isPublicHoliday,
  });
  if (plan.kind !== 'create') return { operations: [], warnings: [] };

  const warnings: string[] = [];
  const staffing = staffingWarnings(world, doctorId, plan.date);
  if (staffing.length > 0) {
    const label = format(parseISO(plan.date), 'dd.MM.');
    warnings.push(`${staffing.join('\n')}\n(Durch automatischen Freizeitausgleich am ${label})`);
  }

  const existing = world.allShifts.find((s) => s.date === plan.date && s.doctor_id === doctorId);
  if (!existing) {
    return {
      operations: [{ op: 'create', data: { date: plan.date, position: AUTO_FREI_POSITION, doctor_id: doctorId, note: AUTO_FREI_NOTE } }],
      warnings,
    };
  }
  if (existing.position === 'Frei') return { operations: [], warnings };

  return {
    operations: [{ op: 'update', id: existing.id!, data: { position: AUTO_FREI_POSITION, note: AUTO_FREI_NOTE } }],
    warnings,
    confirmation: {
      blockers: [
        `Für den Folgetag (${format(parseISO(plan.date), 'dd.MM.')}) existiert bereits ein Eintrag "${existing.position}". Soll dieser durch "Frei" ersetzt werden?`,
      ],
      warnings: [],
      doctorId,
      doctorName: world.doctors.find((d) => d.id === doctorId)?.name,
      date: plan.date,
      position: AUTO_FREI_POSITION,
      autoFreiReplace: { existingPosition: existing.position, replaceShiftId: existing.id! },
    },
  };
}

/** The auto-frei entry that must go when a shift leaves an auto-off workplace. */
function autoFreiCleanupIds(world: PlacementWorld, doctorId: string, dateStr: string, position: string): string[] {
  const plan = planAutoFreiPlacement({
    doctorId,
    dateStr,
    position,
    shifts: world.shifts,
    workplaces: world.workplaces,
    isPublicHoliday: world.isPublicHoliday,
  });
  return plan.kind === 'cleanup' && plan.shift.id ? [plan.shift.id] : [];
}

/** Positions that are not a work assignment and therefore answer no wish. */
const isWishlessPosition = (position: string): boolean =>
  isNonServicePosition(position) || position === 'Schichturlaub';

/** The open wishes question for a placement, or null when there is none. */
function pendingWishConfirmation(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
  skip = false,
): PlacementConfirmation | null {
  if (skip || isWishlessPosition(target.position)) return null;
  const wishes = findOpenPendingWishes(world.wishes, doctorId, target.date);
  if (wishes.length === 0) return null;
  return {
    blockers: [],
    warnings: [],
    doctorId,
    doctorName: world.doctors.find((d) => d.id === doctorId)?.name,
    date: target.date,
    position: target.position,
    pendingWish: { wishes },
  };
}

/** Shared pre-flight: cell block + active-day checks. */
function decideGuards(world: PlacementWorld, target: PlacementTarget): PlacementPlan | null {
  const block = world.getScheduleBlock(target.date, target.position, target.timeslotId ?? undefined);
  if (block) {
    return { kind: 'blocked', reason: `Zelle gesperrt${block.reason ? `: ${block.reason}` : ''}` };
  }
  if (!isAbsencePosition(target.position) && !isWorkplaceActiveOnDate(world, target.position, target.date)) {
    return { kind: 'blocked', reason: 'Diese Position ist an diesem Tag nicht aktiv.' };
  }
  return null;
}

/** A create that lands on a cell. Shared by create and Ctrl-copy. */
function decideCreate(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
  extraData: Record<string, unknown> = {},
):
  | { blocked: string }
  | { operations: PlacementOperation[]; warnings: string[]; confirmation?: PlacementConfirmation } {
  const alreadyPlaced = world.shifts.some(
    (s) =>
      s.date === target.date &&
      s.position === target.position &&
      s.doctor_id === doctorId &&
      (target.timeslotId ? s.timeslot_id === target.timeslotId : !s.timeslot_id),
  );
  if (alreadyPlaced) return { blocked: 'Mitarbeiter ist in dieser Position bereits eingeteilt.' };

  const operations: PlacementOperation[] = [];
  const warnings: string[] = [];

  const occupying = findOccupyingShift(world, target);
  if (occupying) {
    operations.push({ op: 'delete', id: occupying.id! });
    operations.push(...autoFreiCleanupIds(world, occupying.doctor_id!, occupying.date, occupying.position).map((id) => ({ op: 'delete' as const, id })));
  }

  operations.push({
    op: 'create',
    data: {
      date: target.date,
      position: target.position,
      doctor_id: doctorId,
      order: nextOrder(cellShifts(world, target)),
      ...extraData,
      ...(target.timeslotId ? { timeslot_id: target.timeslotId } : {}),
    },
  });

  const autoFrei = planAutoFreiCreate(world, doctorId, target);
  operations.push(...autoFrei.operations);
  warnings.push(...autoFrei.warnings);
  return autoFrei.confirmation ? { operations, warnings, confirmation: autoFrei.confirmation } : { operations, warnings };
}

/** An absence placement: clear the day's services, then place the entry. */
function decideAbsence(
  world: PlacementWorld,
  doctorId: string,
  target: PlacementTarget,
  excludeShiftId?: string,
  extraData: Record<string, unknown> = {},
): { operations: PlacementOperation[]; warnings: string[] } | { blocked: string } {
  const alreadyPlaced = world.shifts.some(
    (s) => s.date === target.date && s.doctor_id === doctorId && s.position === target.position,
  );
  if (alreadyPlaced) return { blocked: 'Mitarbeiter ist in dieser Position bereits eingeteilt.' };

  const operations: PlacementOperation[] = otherShiftsOnDate(world, doctorId, target.date, excludeShiftId).map(
    (s) => ({ op: 'delete' as const, id: s.id! }),
  );
  operations.push({
    op: 'create',
    data: {
      date: target.date,
      position: target.position,
      doctor_id: doctorId,
      order: nextOrder(world.shifts.filter((s) => s.date === target.date && s.position === target.position)),
      ...extraData,
      ...(target.timeslotId ? { timeslot_id: target.timeslotId } : {}),
    },
  });
  return { operations, warnings: [] };
}

function decideCreateRequest(world: PlacementWorld, request: Extract<PlacementRequest, { kind: 'create' }>): Promise<PlacementPlan> | PlacementPlan {
  const { source, target, data, skipValidation, skipPendingWishPrompt } = request;
  const guard = decideGuards(world, target);
  if (guard) return guard;

  const doctorId = source.kind === 'grid-shift' ? world.shifts.find((s) => s.id === source.shiftId)?.doctor_id : source.doctorId;
  if (!doctorId) return { kind: 'noop' };

  const warnings: string[] = [];

  if (isAbsencePosition(target.position)) {
    const conflict = decideAbsenceConflicts(world, doctorId, target);
    const outcome = decideAbsence(world, doctorId, target, undefined, data);
    if ('blocked' in outcome) return { kind: 'blocked', reason: outcome.blocked };
    if (conflict) return { kind: 'confirm', confirmations: [conflict], operations: outcome.operations, warnings };
    return { kind: 'apply', operations: outcome.operations, warnings };
  }

  warnings.push(...limitWarnings(world, doctorId, target.date, target.position));

  const outcome = decideCreate(world, doctorId, target, data);
  if ('blocked' in outcome) return { kind: 'blocked', reason: outcome.blocked };
  warnings.push(...outcome.warnings);

  const confirmations: PlacementConfirmation[] = outcome.confirmation ? [outcome.confirmation] : [];
  const wishConfirmation = pendingWishConfirmation(world, doctorId, target, skipPendingWishPrompt);
  return decideConflicts(world, doctorId, target, undefined, skipValidation).then((conflict) => {
    if (conflict) confirmations.unshift(conflict);
    if (wishConfirmation) confirmations.unshift(wishConfirmation);
    if (confirmations.length > 0) {
      return { kind: 'confirm', confirmations, operations: outcome.operations, warnings } satisfies PlacementPlan;
    }
    return { kind: 'apply', operations: outcome.operations, warnings } satisfies PlacementPlan;
  });
}

function decideMoveRequest(world: PlacementWorld, request: Extract<PlacementRequest, { kind: 'move' }>): Promise<PlacementPlan> | PlacementPlan {
  const { shiftId, target, copy, data = {} } = request;
  const guard = decideGuards(world, target);
  if (guard) return guard;

  const shift = world.shifts.find((s) => s.id === shiftId);
  if (!shift) return { kind: 'noop' };
  const doctorId = shift.doctor_id!;
  const warnings: string[] = [];

  // Ctrl+copy behaves like a create, with the source shift's identity.
  if (copy) {
    const outcome = isAbsencePosition(target.position)
      ? decideAbsence(world, doctorId, target, undefined, data)
      : decideCreate(world, doctorId, target, data);
    if ('blocked' in outcome) return { kind: 'blocked', reason: outcome.blocked };
    const autoFreiConfirmation = 'confirmation' in outcome ? outcome.confirmation : undefined;

    if (isAbsencePosition(target.position)) {
      const conflict = decideAbsenceConflicts(world, doctorId, target);
      const confirmations = [conflict, autoFreiConfirmation].filter(Boolean) as PlacementConfirmation[];
      if (confirmations.length > 0) return { kind: 'confirm', confirmations, operations: outcome.operations, warnings };
      return { kind: 'apply', operations: outcome.operations, warnings };
    }
    warnings.push(...limitWarnings(world, doctorId, target.date, target.position));
    const wishConfirmation = pendingWishConfirmation(world, doctorId, target, request.skipPendingWishPrompt);
    return decideConflicts(world, doctorId, target).then((conflict) => {
      const confirmations = [
        ...(wishConfirmation ? [wishConfirmation] : []),
        conflict,
        autoFreiConfirmation,
      ].filter(Boolean) as PlacementConfirmation[];
      if (confirmations.length > 0) return { kind: 'confirm', confirmations, operations: outcome.operations, warnings } satisfies PlacementPlan;
      return { kind: 'apply', operations: outcome.operations, warnings } satisfies PlacementPlan;
    });
  }

  const operations: PlacementOperation[] = [];

  // Leaving an auto-off workplace takes the generated Frei with it.
  operations.push(...autoFreiCleanupIds(world, doctorId, shift.date, shift.position).map((id) => ({ op: 'delete' as const, id })));

  const positionOrTimeslotChanged = target.position !== shift.position || target.timeslotId !== (shift.timeslot_id ?? null);
  // A marker belongs to this person in this cell. Dragging the chip to another
  // day or position therefore drops it; a same-cell reorder keeps it.
  const movedToOtherCell = target.date !== shift.date || target.position !== shift.position;
  const markerReset = movedToOtherCell ? { marker: null } : {};
  if (positionOrTimeslotChanged) {
    const alreadyPlaced = world.shifts.some(
      (s) =>
        s.date === target.date &&
        s.position === target.position &&
        s.doctor_id === doctorId &&
        s.id !== shiftId &&
        (target.timeslotId ? s.timeslot_id === target.timeslotId : !s.timeslot_id),
    );
    if (alreadyPlaced) return { kind: 'blocked', reason: 'Mitarbeiter ist in dieser Position bereits eingeteilt.' };
  }

  if (isAbsencePosition(target.position)) {
    const conflict = decideAbsenceConflicts(world, doctorId, target, shiftId);
    const cleared = otherShiftsOnDate(world, doctorId, target.date, shiftId).map((s) => ({ op: 'delete' as const, id: s.id! }));
    const update: PlacementOperation = {
      op: 'update',
      id: shiftId,
      data: {
        date: target.date,
        position: target.position,
        order: nextOrder(world.shifts.filter((s) => s.date === target.date && s.position === target.position)),
        ...data,
        ...markerReset,
        timeslot_id: target.timeslotId,
      },
    };
    const ops = [...operations, ...cleared, update];
    if (conflict) return { kind: 'confirm', confirmations: [conflict], operations: ops, warnings };
    return { kind: 'apply', operations: ops, warnings };
  }

  warnings.push(...limitWarnings(world, doctorId, target.date, target.position));

  const occupying = findOccupyingShift(world, target, shiftId);
  if (occupying) {
    operations.push({ op: 'delete', id: occupying.id! });
    operations.push(...autoFreiCleanupIds(world, occupying.doctor_id!, occupying.date, occupying.position).map((id) => ({ op: 'delete' as const, id })));
  }

  operations.push({
    op: 'update',
    id: shiftId,
    data: {
      date: target.date,
      position: target.position,
      order: nextOrder(cellShifts(world, target, shiftId)),
      ...markerReset,
      ...data,
      timeslot_id: target.timeslotId,
    },
  });

  const autoFrei = planAutoFreiCreate(world, doctorId, target);
  operations.push(...autoFrei.operations);
  warnings.push(...autoFrei.warnings);
  const wishConfirmation = pendingWishConfirmation(world, doctorId, target, request.skipPendingWishPrompt);
  if (autoFrei.confirmation) {
    return decideConflicts(world, doctorId, target, shiftId).then((conflict) => {
      const confirmations = [
        ...(wishConfirmation ? [wishConfirmation] : []),
        conflict,
        autoFrei.confirmation,
      ].filter(Boolean) as PlacementConfirmation[];
      if (confirmations.length === 0) return { kind: 'apply', operations, warnings } satisfies PlacementPlan;
      return { kind: 'confirm', confirmations, operations, warnings } satisfies PlacementPlan;
    });
  }

  return decideConflicts(world, doctorId, target, shiftId).then((conflict) => {
    const confirmations = [
      ...(wishConfirmation ? [wishConfirmation] : []),
      conflict,
    ].filter(Boolean) as PlacementConfirmation[];
    return confirmations.length > 0
      ? { kind: 'confirm', confirmations, operations, warnings } satisfies PlacementPlan
      : { kind: 'apply', operations, warnings } satisfies PlacementPlan;
  });
}

function decideDeleteRequest(world: PlacementWorld, request: Extract<PlacementRequest, { kind: 'delete' }>): PlacementPlan {
  const shift = world.shifts.find((s) => s.id === request.shiftId);
  if (!shift) return { kind: 'noop' };
  const ids = [shift.id!];
  ids.push(...autoFreiCleanupIds(world, shift.doctor_id!, shift.date, shift.position));
  return { kind: 'apply', operations: ids.map((id) => ({ op: 'delete', id })), warnings: [] };
}

/** Row-header drop: assign the doctor to `position` on every active weekday. */
async function decideBatchRequest(world: PlacementWorld, request: Extract<PlacementRequest, { kind: 'batch-weekdays' }>): Promise<PlacementPlan> {
  const { source, position, timeslotId, weekDays, data = {} } = request;
  const doctorId = source.kind === 'grid-shift' ? world.shifts.find((s) => s.id === source.shiftId)?.doctor_id : source.doctorId;
  if (!doctorId) return { kind: 'noop' };

  const target = (date: string): PlacementTarget => ({ date, position, timeslotId });

  const activeDays = weekDays.filter((dateStr) => isWorkplaceActiveOnDate(world, position, dateStr));
  const assignableDays = activeDays.filter((dateStr) => !world.getScheduleBlock(dateStr, position, timeslotId ?? undefined));

  const operations: PlacementOperation[] = [];
  const warnings: string[] = [];
  const confirmations: PlacementConfirmation[] = [];
  const pendingWishItems = new Map<string, PendingWishItem>();
  let pendingWishDate: string | null = null;
  let skippedCount = 0;

  for (const dateStr of assignableDays) {
    const t = target(dateStr);

    if (!isWishlessPosition(position)) {
      for (const wish of findOpenPendingWishes(world.wishes, doctorId, dateStr)) {
        if (!pendingWishItems.has(wish.id)) {
          pendingWishItems.set(wish.id, wish);
          if (!pendingWishDate) pendingWishDate = dateStr;
        }
      }
    }

    const result = world.validate(doctorId, dateStr, position, {});
    const decision = resolvePlacement(result, {
      doctorId,
      dateStr,
      doctors: [...world.doctors],
      allShifts: world.allShifts.map(toPlacementShift),
      workplaces: [...world.workplaces],
    });
    if (decision.action === 'override') {
      confirmations.push({
        blockers: decision.blockers.map((b) => `${format(parseISO(dateStr), 'dd.MM.')}: ${b}`),
        warnings: decision.warnings.map((w) => `${format(parseISO(dateStr), 'dd.MM.')}: ${w}`),
        doctorId,
        doctorName: decision.doctorName,
        date: dateStr,
        position: `${position} (Mo–Fr Batch)`,
        removableAbsenceShiftId: decision.removableAbsence?.shiftId,
        rotationShiftId: decision.rotationShiftId,
        supervisorName: decision.supervisorName,
      });
    } else if (decision.warnings.length > 0) {
      warnings.push(...decision.warnings.map((w) => `${format(parseISO(dateStr), 'dd.MM.')}: ${w}`));
    }

    warnings.push(...limitWarnings(world, doctorId, dateStr, position).map((w) => `Limit Warnung (${dateStr}): ${w}`));

    if (isAbsencePosition(position)) {
      operations.push(...otherShiftsOnDate(world, doctorId, dateStr).map((s) => ({ op: 'delete' as const, id: s.id! })));
    } else {
      const occupying = findOccupyingShift(world, t);
      if (occupying) operations.push({ op: 'delete', id: occupying.id! });
    }

    const alreadyPlaced = world.shifts.some(
      (s) =>
        s.date === dateStr &&
        s.position === position &&
        s.doctor_id === doctorId &&
        (timeslotId ? s.timeslot_id === timeslotId : !s.timeslot_id),
    );
    if (alreadyPlaced) {
      skippedCount++;
      continue;
    }

    operations.push({
      op: 'create',
      data: {
        date: dateStr,
        position,
        doctor_id: doctorId,
        order: nextOrder(cellShifts(world, t)),
        ...data,
        ...(timeslotId ? { timeslot_id: timeslotId } : {}),
      },
    });
  }

  const skippedBlocked = weekDays.length - assignableDays.length;
  if (operations.length === 0) {
    return { kind: 'blocked', reason: `Keine Tage zum Zuweisen (${skippedBlocked + skippedCount} gesperrt, inaktiv oder bereits vorhanden).` };
  }
  if (pendingWishDate && pendingWishItems.size > 0) {
    confirmations.unshift({
      blockers: [],
      warnings: [],
      doctorId,
      doctorName: world.doctors.find((d) => d.id === doctorId)?.name,
      date: pendingWishDate,
      position,
      pendingWish: { wishes: [...pendingWishItems.values()] },
    });
  }
  if (confirmations.length > 0) return { kind: 'confirm', confirmations, operations, warnings };
  const summary: string[] = [];
  if (skippedCount > 0) summary.push(`${skippedCount} bereits vorhanden`);
  if (skippedBlocked > 0) summary.push(`${skippedBlocked} gesperrt oder inaktiv`);
  if (summary.length > 0) warnings.push(`${summary.join(', ')} übersprungen`);
  return { kind: 'apply', operations, warnings };
}

/**
 * Decide a placement. Pure with respect to the world: the only effect is the
 * optional cross-tenant lookup, which is a read.
 */
/** A cell a request touches — used to race-guard a drop before it is decided. */
export function placementCells(world: PlacementWorld, request: PlacementRequest): PlacementCell[] {
  const cells: PlacementCell[] = [];
  const push = (cell: PlacementCell) => {
    if (!cells.some((c) => c.date === cell.date && c.position === cell.position && (c.timeslotId ?? null) === (cell.timeslotId ?? null))) {
      cells.push(cell);
    }
  };

  switch (request.kind) {
    case 'create':
      push(request.target);
      break;
    case 'move': {
      push(request.target);
      const source = world.shifts.find((s) => s.id === request.shiftId);
      if (source) push({ date: source.date, position: source.position, timeslotId: source.timeslot_id ?? null });
      break;
    }
    case 'delete': {
      const source = world.shifts.find((s) => s.id === request.shiftId);
      if (source) push({ date: source.date, position: source.position, timeslotId: source.timeslot_id ?? null });
      break;
    }
    case 'reorder':
      for (const id of request.updates.map((u) => u.id)) {
        const shift = world.shifts.find((s) => s.id === id);
        if (shift) push({ date: shift.date, position: shift.position, timeslotId: shift.timeslot_id ?? null });
      }
      break;
    case 'batch-weekdays':
      for (const date of request.weekDays) push({ date, position: request.position, timeslotId: request.timeslotId });
      break;
  }
  return cells;
}

export async function decidePlacement(world: PlacementWorld, request: PlacementRequest): Promise<PlacementPlan> {
  return (() => {
    switch (request.kind) {
      case 'create':
        return decideCreateRequest(world, request);
      case 'move':
        return decideMoveRequest(world, request);
      case 'delete':
        return decideDeleteRequest(world, request);
      case 'reorder':
        return request.updates.length === 0
          ? { kind: 'noop' }
          : { kind: 'apply', operations: [{ op: 'reorder', updates: request.updates }], warnings: [] };
      case 'batch-weekdays':
        return decideBatchRequest(world, request);
    }
  })();
}
