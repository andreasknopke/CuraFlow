/* eslint-disable @typescript-eslint/no-explicit-any -- Extraction-only step: the
   body is moved verbatim from ScheduleBoard.tsx and preserves the original `any`
   propagation. Typing happens in a follow-up commit (plan step 6). */
import { format, addDays, startOfWeek } from 'date-fns';
import { toast } from 'sonner';
import type { DropResult } from '@hello-pangea/dnd';
import { api } from '@/api/client';
import type { Doctor, ShiftEntry, Workplace } from '@/types';
import {
  stripPanelPrefix,
  normalizeDraggableId,
  parseAvailableDoctorId,
  normalizeTimeslotSelection,
  applyTimeslotSelectionToCreateData,
  applyTimeslotSelectionToUpdateData,
  getShiftTimeWindow,
} from './scheduleBoardHelpers';
import { buildPoolTimeslotOptions } from './poolTimeslotOptions';
import { orderCellShifts } from '@/utils/shiftStartOrder';
import type { PlacementOutcome } from './placement/usePlacement';
import type { PlacementRequest } from './placement/types';

// Re-using the mutations result type via structural typing. We import the
// hook's return type indirectly by typing the deps below.
import type { useScheduleMutations as UseScheduleMutations } from './useScheduleMutations';
type Mutations = ReturnType<typeof UseScheduleMutations>;

export interface DragHandlersDeps {
  // State values read
  isReadOnly: boolean;
  user: any;
  isCtrlPressed: boolean;
  previewShifts: ShiftEntry[] | null;
  currentDate: Date;

  // State setters
  setIsDraggingFromGrid: (value: boolean) => void;
  setDraggingDoctorId: (value: string | null) => void;
  setDraggingShiftId: (value: string | null) => void;
  setHiddenSpringerChipIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setHiddenJokerDoctorIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setPreviewShifts: React.Dispatch<React.SetStateAction<ShiftEntry[] | null>>;
  setPreviewCategories: React.Dispatch<React.SetStateAction<string[] | null>>;
  setTimeslotSelectionDialog: React.Dispatch<React.SetStateAction<any>>;

  // Query data / computed values
  allShifts: any;
  workplaces: Workplace[];
  fetchRange: { start: string; end: string };
  currentWeekShifts: any;
  sidebarDoctors: Doctor[];
  doctorById: Map<any, Doctor>;
  workplaceByName: Map<any, Workplace>;
  springerDoctorById: Map<any, any>;
  allDisplayDocsByDate: Map<any, any>;
  workplaceTimeslotsByWorkplaceId: Map<any, any>;
  workTimeModelMap: Map<string, any>;
  centralEmployeesById: Map<string, any>;
  rotationWorkplaces: any[];
  rotationAssignments: any[];
  queryClient: import('@tanstack/react-query').QueryClient;

  // Component-level functions
  getScheduleBlock: (dateStr: string, position: string, timeslotId?: string) => any;
  /**
   * Effective start of one entry, resolved the way the cell displays it. The
   * in-cell drop indices are positions in that order, so the reorder has to
   * rebuild it instead of sorting by `order`.
   */
  shiftStartTimeOf: (shift: { start_time?: string | null; timeslot_id?: string | null; position: string }) => string | null;
  resolveTimeslotSelection: (config: any) => any;
  isAutoOffPosition: (position: string) => boolean;
  validate: (doctorId: string, dateStr: string, position: string, options: Record<string, unknown>) => any;
  addPreviewAutoFrei: (doctorId: string, dateStr: string, positionName: string, currentPreviews: ShiftEntry[]) => ShiftEntry[];
  removePreviewAutoFrei: (doctorId: string, dateStr: string, positionName: string, currentPreviews: ShiftEntry[]) => ShiftEntry[];
  requestOverride: (params: any) => Promise<any>;
  isPublicHoliday: (date: Date) => any;

  /** The placement module: decides, confirms and writes a drop in one call. */
  place: (request: PlacementRequest) => Promise<PlacementOutcome>;

  // Mutations
  mutations: Mutations;

  // Refs
  pendingTimeslotSelectionRef: React.MutableRefObject<any>;
}

export function useDragHandlers(deps: DragHandlersDeps) {
  const {
    isReadOnly,
    user,
    isCtrlPressed,
    previewShifts,
    currentDate,
    setIsDraggingFromGrid,
    setDraggingDoctorId,
    setDraggingShiftId,
    setHiddenSpringerChipIds,
    setHiddenJokerDoctorIds,
    setPreviewShifts,
    setPreviewCategories,
    setTimeslotSelectionDialog,
    allShifts,
    workplaces,
    fetchRange,
    currentWeekShifts,
    sidebarDoctors,
    doctorById,
    workplaceByName,
    springerDoctorById,
    allDisplayDocsByDate,
    workplaceTimeslotsByWorkplaceId,
    workTimeModelMap,
    centralEmployeesById,
    rotationWorkplaces,
    rotationAssignments,
    queryClient,
    getScheduleBlock,
    shiftStartTimeOf,
    resolveTimeslotSelection,
    isAutoOffPosition,
    validate,
    addPreviewAutoFrei,
    removePreviewAutoFrei,
    requestOverride,
    isPublicHoliday,
    pendingTimeslotSelectionRef,
  } = deps;

  const mutations = deps.mutations;
  const place = deps.place;

  const handleDragEnd = async (result: DropResult): Promise<void> => {
    setIsDraggingFromGrid(false);
    console.log('DEBUG: Drag Operation Ended', { 
        draggableId: result.draggableId,
        source: result.source,
        destination: result.destination,
        reason: result.reason 
    });
    
    setDraggingDoctorId(null);
    setDraggingShiftId(null);
    const { source, destination, draggableId } = result;

    // Permission guard: admin without can_edit_schedule cannot modify Dienste positions
    if (!isReadOnly && user?.role === 'admin') {
      const perms = user.permissions;
      const canEditSchedule = !perms || typeof perms !== 'object' || perms.can_edit_schedule !== false;
      if (!canEditSchedule) {
        // Only block if the target/modified position is a "Dienste" workplace
        const destPos = destination ? stripPanelPrefix(destination.droppableId).split('__')[1] : null;
        const srcPos = source.droppableId !== 'sidebar' && source.droppableId !== 'available__' && !source.droppableId.startsWith('available__')
          ? stripPanelPrefix(source.droppableId).split('__')[1] : null;
        const checkPos = destPos || srcPos;
        const isDienste = checkPos && workplaces.some((w: any) => w.name === checkPos && w.category === 'Dienste');
        if (isDienste) {
          console.warn('[Permissions] Admin ohne can_edit_schedule, Dienste-Drag blockiert:', user.email, 'position:', checkPos);
          alert('Ihre Berechtigung "Dienstplan bearbeiten" ist deaktiviert. Bitte wenden Sie sich an einen Super-Admin.');
          return;
        }
      }
    }

    const normalizedDraggableId = normalizeDraggableId(draggableId);
    const sourceDroppableId = stripPanelPrefix(source.droppableId);
    const destinationDroppableId = destination ? stripPanelPrefix(destination.droppableId) : null;

    // ============================================================
    //  SPRINGER HIDE-ON-TRASH (Ward-Tenant Rotation Network)
    //  A Springer chip dragged to the trash / sidebar is merely hidden
    //  from the Verfügbar row. The rotation assignment is NOT deleted.
    //  Grid-drops on station workplaces are handled by the regular
    //  available-doc handler below (same draggableId format).
    // ============================================================
    if ((destinationDroppableId! === 'trash' || destinationDroppableId! === 'trash-overlay' || destinationDroppableId! === 'sidebar') && sourceDroppableId.startsWith('available__')) {
        const hideDateStr = sourceDroppableId.replace('available__', '');
        const hideDoc = (allDisplayDocsByDate.get(hideDateStr) || [])[source.index];
        if (hideDoc?._isSpringer) {
            setHiddenSpringerChipIds((prev) => new Set([...prev, hideDoc._assignmentId]));
            toast.success('Springer aus Verfügbar entfernt');
            return;
        }
    }

    // ============================================================
    //  ROTATION ASSIGNMENT DRAG-OUT (Pool-Rotationen)
    //  Detect rotation-assignment-* dragged to trash or available.
    // ============================================================
    if (normalizedDraggableId.startsWith('rotation-assignment-')) {
        const assignmentId = normalizedDraggableId.replace('rotation-assignment-', '');
        const assignment = rotationAssignments.find((a: any) => String(a.id) === String(assignmentId));
        if (!assignment) return;

        // Dropped outside or to Verfügbar/sidebar/trash → delete
        if (!destination || destinationDroppableId! === 'sidebar' || destinationDroppableId!.startsWith('available__') || destinationDroppableId!.endsWith('__Verfügbar') || destinationDroppableId! === 'trash' || destinationDroppableId! === 'trash-overlay') {
            try {
                await api.deleteRotationAssignment(String(assignment.group_id), assignmentId);
                queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                toast.success('Einteilung entfernt');
            } catch (err) {
                toast.error('Fehler beim Entfernen: ' + (err instanceof Error ? err.message : ''));
            }
        }
        return;
    }

    // ============================================================
    //  ROTATION CELL DROP (Pool-Rotationen)
    //  Timeslot-Auswahl wie bei normalen Rotationen.
    //  Für Ward-Tenants: Springer-Chip → Rückgabe an den Pool anfordern.
    // ============================================================
    if (destinationDroppableId && (destinationDroppableId.startsWith('rotationCell__') || destinationDroppableId.startsWith('rotationCellTslot__'))) {
        const isTimeslotCell = destinationDroppableId.startsWith('rotationCellTslot__');
        const parts = destinationDroppableId.split('__');
        const wpId = isTimeslotCell ? parts[1] : parts[1];
        const destDate = isTimeslotCell ? parts[2] : parts[2];
        const tsId = isTimeslotCell ? parts[3] : null;
        if (!wpId || !destDate) return;

        // Resolve doctor from sidebar, available, or shift drag
        let doctorId = null;
        // The dragged source shift, when the drop came from the tenant grid.
        // Its window is offered as a transfer in the Zeitfenster dialog.
        let sourceShift = null;
        if (normalizedDraggableId.startsWith('sidebar-doc-')) {
            doctorId = normalizedDraggableId.replace('sidebar-doc-', '');
        } else if (normalizedDraggableId.startsWith('available-doc-')) {
            doctorId = parseAvailableDoctorId(normalizedDraggableId);
        } else if (normalizedDraggableId.startsWith('shift-')) {
            const shift = currentWeekShifts.find((s: any) => s.id === normalizedDraggableId.replace('shift-', ''));
            if (shift) {
                doctorId = shift.doctor_id;
                sourceShift = shift;
            }
        }

        if (!doctorId) return;

        // Find the rotation workplace
        const wp = rotationWorkplaces.find((w: any) => String(w.id) === String(wpId));
        if (!wp) return;

        // ────────────────────────────────────────────────────────────
        //  WARD-TENANT: Springer zurück an den Pool anfordern
        //  Im Ward-Tenant (wp.canWrite === false) gibt es keine
        //  createRotationAssignment-Berechtigung. Statt dessen kann
        //  ein Springer-Chip aus der Verfügbar-Reihe auf die
        //  Pool-Tageszelle gezogen werden, um eine Rückgabe-Anfrage
        //  (Demand mit return_requested_assignment_id) zu stellen.
        // ────────────────────────────────────────────────────────────
        if (wp.canWrite === false && normalizedDraggableId.startsWith('available-doc-')) {
            const springerDoc = (allDisplayDocsByDate.get(sourceDroppableId.replace('available__', '')) || [])
                .find((d: any) => d._isSpringer && d.id === doctorId);
            if (springerDoc?._assignmentId) {
                const assignmentId = springerDoc._assignmentId;
                const confirmed = window.confirm('Wollen Sie den Springer an den Pool zurückgeben?');
                if (!confirmed) return;
                // Optimistically hide the chip so the user can't re-trigger
                // the request while the network round-trip is in flight (which
                // would otherwise produce a 409 "already requested").
                setHiddenSpringerChipIds((prev) => new Set([...prev, assignmentId]));
                api.createRotationDemand({
                    rotation_workplace_id: wp.id,
                    date: destDate,
                    timeslot_id: tsId || null,
                    return_requested_assignment_id: assignmentId,
                    note: 'Rückgabe an den Pool angefordert',
                }).then(() => {
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                    toast.success('Rückgabe angefordert — Pool wurde benachrichtigt.');
                }).catch((err) => {
                    // On error: re-show the chip so the user can retry.
                    setHiddenSpringerChipIds((prev) => {
                        const next = new Set(prev);
                        next.delete(assignmentId);
                        return next;
                    });
                    const msg = err?.status === 409
                        ? 'Für diesen Springer wurde bereits eine Rückgabe angefordert.'
                        : 'Fehler beim Anfordern der Rückgabe: ' + (err?.message || '');
                    toast.error(msg);
                });
                return;
            }
        }

        // ────────────────────────────────────────────────────────────
        //  WARD-TENANT: Joker an den Pool übergeben
        //  Ein regulärer Mitarbeiter (kein Springer) wird aus der
        //  Verfügbar-Leiste auf eine Pool-Timeslot-Zelle gezogen,
        //  um ihn dem Springerpool als "Joker" anzubieten.
        // ────────────────────────────────────────────────────────────
        if (wp.canWrite === false && normalizedDraggableId.startsWith('available-doc-')) {
            // Only regular doctors (not Springer chips) can be offered as Joker
            const isSpringer = (allDisplayDocsByDate.get(sourceDroppableId.replace('available__', '')) || [])
                .some((d: any) => d._isSpringer && d.id === doctorId);
            if (!isSpringer) {
                const doctor = doctorById.get(doctorId);
                const doctorName = doctor?.name || doctorId;
                const centralEmployeeId = doctor?.central_employee_id;
                if (!centralEmployeeId) {
                    toast.error('Dieser Mitarbeiter hat keine zentrale Verknüpfung und kann nicht an den Pool übergeben werden.');
                    return;
                }
                const confirmed = window.confirm(
                    `Wollen Sie ${doctorName} an den Springerpool übergeben?`
                );
                if (!confirmed) return;
                // Hide the doctor chip from Verfügbar for this date so the
                // ward can't accidentally re-offer the same person.
                const sourceDateKey = sourceDroppableId.replace('available__', '');
                const hideKey = `${doctorId}|${sourceDateKey}`;
                setHiddenJokerDoctorIds((prev) => new Set([...prev, hideKey]));
                api.createRotationDemand({
                    rotation_workplace_id: wp.id,
                    date: destDate,
                    timeslot_id: tsId || null,
                    offered_employee_id: centralEmployeeId,
                    note: `Übergabe von ${doctorName} an den Pool gewünscht`,
                }).then(() => {
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                    toast.success(`${doctorName} wurde dem Pool angeboten.`);
                }).catch((err) => {
                    // Re-show the chip so the user can retry
                    setHiddenJokerDoctorIds((prev) => {
                        const next = new Set(prev);
                        next.delete(hideKey);
                        return next;
                    });
                    const msg = err?.status === 409
                        ? 'Für diesen Mitarbeiter existiert bereits ein Angebot in dieser Zelle.'
                        : 'Fehler bei der Joker-Übergabe: ' + (err?.message || '');
                    toast.error(msg);
                });
                return;
            }
        }

        const hasTimeslots = Boolean(wp.timeslots_enabled) && (wp.timeslots?.length ?? 0) > 0;

        // Build callback for timeslot selection (or direct creation).
        // Receives a bare timeslot id (string) when the slot is applied as-is,
        // or a full selection object when its times were adjusted.
        const doCreate = (selection: any) => {
            const normalized = normalizeTimeslotSelection(selection);
            const executeCreate = () => {
                api.createRotationAssignment(String(wp.group_id), {
                    rotation_workplace_id: wp.id,
                    date: destDate,
                    employee_id: doctorId,
                    timeslot_id: normalized.timeslotId || null,
                    ...(normalized.isCustom
                        ? { start_time: normalized.startTime, end_time: normalized.endTime }
                        : {}),
                }).then(() => {
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                    toast.success('Springer eingeteilt');
                }).catch((err) => {
                    toast.error('Fehler: ' + (err?.message || ''));
                });
            };

            // Springer-/Joker-Chips tragen eine zentrale employee_id, die der
            // lokale Validator nicht kennt — dort wird die Prüfung übersprungen
            // (gleiches Muster wie im normalen Grid-Drop-Pfad).
            const springerSourceDate = sourceDroppableId.startsWith('available__')
                ? sourceDroppableId.replace('available__', '')
                : '';
            const isSpringerDrop = springerSourceDate
                && ((allDisplayDocsByDate.get(springerSourceDate) || [])[source.index] || {})._isSpringer;

            // Lokale Mitarbeiter werden gegen Abwesenheiten/Blocker validiert.
            // 'Nicht verfügbar' blockiert wie 'Frei' — per Override überschreibbar,
            // wobei der Dialog anbietet, den Eintrag gleich zu entfernen.
            if (!isSpringerDrop && doctorById.has(doctorId)) {
                const result = validate(doctorId, destDate, wp.name, {});
                if (result.blockers.length > 0) {
                    const removableAbsence = result.removableAbsence;
                    requestOverride({
                        blockers: result.blockers,
                        warnings: result.warnings,
                        doctorId,
                        doctorName: doctorById.get(doctorId)?.name,
                        date: destDate,
                        position: wp.name,
                        unavailableConflict: !!removableAbsence,
                        onConfirm: async (removeUnavailable?: boolean) => {
                            if (removeUnavailable && removableAbsence) {
                                await mutations.deleteShiftMutation.mutateAsync(removableAbsence.shiftId);
                            }
                            executeCreate();
                        },
                    });
                    return;
                }
            }

            executeCreate();
        };

        // Drop on a specific timeslot cell → no dialog, create directly
        if (isTimeslotCell) {
            doCreate(tsId);
            return;
        }

        if (hasTimeslots) {
            const options = buildPoolTimeslotOptions(wp.timeslots ?? []);
            pendingTimeslotSelectionRef.current = doCreate;

            // Offer the employee's current window for transfer. A shift with a
            // standard Dienst time stores no start/end — resolve it from its
            // timeslot (or the workplace default) like the chip does.
            const sourceWorkplace = sourceShift
                ? workplaceByName.get(sourceShift.position)
                : null;
            const sourceWindow = sourceShift
                ? getShiftTimeWindow(
                    sourceShift,
                    doctorById.get(String(doctorId)),
                    sourceWorkplace as any,
                    (workplaceTimeslotsByWorkplaceId.get((sourceWorkplace as any)?.id) || []) as any,
                    workTimeModelMap as any,
                    centralEmployeesById as any,
                    isPublicHoliday,
                )
                : null;

            (setTimeslotSelectionDialog as any)({
                open: true,
                workplaceName: wp.name,
                description: `${wp.name} · ${format(new Date(destDate + 'T00:00:00'), 'dd.MM.yyyy')}`,
                options,
                allowCustomEditing: true,
                customEndMinutesByOptionId: {},
                customStartMinutesByOptionId: {},
                suggestedWindow: sourceWindow
                    ? {
                        startTime: sourceWindow.startTime,
                        endTime: sourceWindow.endTime,
                        label: sourceShift.position || null,
                    }
                    : null,
            });
        } else {
            doCreate(null);
        }
        return;
    }

    // ============================================================
    //  PREVIEW SHIFT DRAG HANDLING
    //  Preview shifts are modified in-memory (no DB operations)
    // ============================================================
    if (normalizedDraggableId.startsWith('shift-preview-')) {
        const shiftId = normalizedDraggableId.replace('shift-', '');
        const previewShift = previewShifts?.find((s: any) => s.id === shiftId);
        if (!previewShift || !previewShifts) return;

        // Dropped outside or to trash/sidebar → remove from preview
        if (!destination || destinationDroppableId! === 'sidebar' || destinationDroppableId! === 'trash' || destinationDroppableId! === 'trash-overlay' || destinationDroppableId!.startsWith('available__') || destinationDroppableId!.endsWith('__Verfügbar')) {
            let remaining = previewShifts.filter((s) => s.id !== shiftId);
            // Auto-Frei cleanup: if removed shift was on an auto-off position, remove its auto-frei too
            if (isAutoOffPosition(previewShift.position)) {
                remaining = removePreviewAutoFrei(previewShift.doctor_id!, previewShift.date, previewShift.position, remaining);
            }
            if (remaining.length === 0) {
                setPreviewShifts(null);
                setPreviewCategories(null);
            } else {
                setPreviewShifts(remaining);
            }
            toast.info('Vorschlag entfernt');
            return;
        }

        // Dropped on row header → assign Mo-Fr (skip for preview)
        if (destinationDroppableId!.startsWith('rowHeader__')) {
            return;
        }

        // Dropped to same position → no change
        if (sourceDroppableId === destinationDroppableId && source.index === destination.index) return;

        // Dropped to a grid cell → move preview entry
        const destParts = destinationDroppableId!.split('__');
        const newDateStr = destParts[0];
        const newPosition = destParts[1];
        const rawNewTimeslotId = destParts[2] || null;
        if (!newDateStr || !newPosition) return;

        const executePreviewMove = (selection: any) => {
            const normalizedSelection = normalizeTimeslotSelection(selection);
            const resolvedPreviewTimeslotId = normalizedSelection.timeslotId;
            const absencePositions = ["Frei", "Krank", "Urlaub", "Dienstreise", "Nicht verfügbar"];
            if (!absencePositions.includes(newPosition)) {
                const wp = workplaces.find((w: any) => w.name === newPosition);
                if (wp) {
                    const activeDays = (wp.active_days && wp.active_days.length > 0) ? wp.active_days : [1, 2, 3, 4, 5];
                    const date = new Date(newDateStr + 'T00:00:00');
                    const dayOfWeek = date.getDay();
                    const isActive = isPublicHoliday(date)
                        ? activeDays.some((d: any) => Number(d) === 0)
                        : activeDays.some((d: any) => Number(d) === dayOfWeek);
                    if (!isActive) {
                        toast.error('Diese Position ist an diesem Tag nicht aktiv.');
                        return;
                    }
                }
            }

            const previewBlock = getScheduleBlock(newDateStr, newPosition, resolvedPreviewTimeslotId ?? undefined);
            if (previewBlock) {
                toast.error('Zelle gesperrt' + (previewBlock.reason ? `: ${previewBlock.reason}` : ''));
                return;
            }

            const allMerged = [...(currentWeekShifts || [])];
            const duplicate = allMerged.find((s: any) => 
                s.id !== shiftId &&
                s.date === newDateStr && 
                s.position === newPosition && 
                s.doctor_id === previewShift.doctor_id &&
                (resolvedPreviewTimeslotId ? s.timeslot_id === resolvedPreviewTimeslotId : !s.timeslot_id)
            );
            if (duplicate) {
                toast.error('Arzt ist dort bereits eingeteilt.');
                return;
            }

            let updated = previewShifts.map((s: any) => {
                if (s.id !== shiftId) return s;
                const nextShift = applyTimeslotSelectionToUpdateData(
                    { ...s, date: newDateStr, position: newPosition },
                    normalizedSelection
                );
                if (resolvedPreviewTimeslotId) {
                    nextShift.timeslot_id = resolvedPreviewTimeslotId;
                } else {
                    delete nextShift.timeslot_id;
                }
                return nextShift;
            });

            if (isAutoOffPosition(previewShift.position)) {
                updated = removePreviewAutoFrei(previewShift.doctor_id!, previewShift.date, previewShift.position, updated);
            }
            if (isAutoOffPosition(newPosition)) {
                updated = addPreviewAutoFrei(previewShift.doctor_id!, newDateStr, newPosition, updated);
            }

            setPreviewShifts(updated);
        };

        if (!resolveTimeslotSelection({
            positionName: newPosition,
            dateStr: newDateStr,
            requestedTimeslotId: rawNewTimeslotId,
            onResolved: executePreviewMove,
            doctorId: previewShift.doctor_id,
        })) {
            return;
        }
        return;
    }

    // Dropped outside any droppable (e.g. locked/blocked cell, or empty area).
    // The chip should snap back to its original position — never delete it.
    // Users can remove a shift by dragging it to the sidebar/available area,
    // which is handled separately.
    if (!destination) {
        return;
    }

    // Handle Drop on Row Header (Assign Mo-Fr)
    if (destinationDroppableId!.startsWith('rowHeader__')) {
        // Format: rowHeader__position oder rowHeader__position__timeslotId
        const headerParts = destinationDroppableId!.replace('rowHeader__', '').split('__');
        const rowName = headerParts[0];
        const rawHeaderTimeslotId = headerParts[1] || null;
        const rowHeaderTimeslotId = rawHeaderTimeslotId;

        // Springer chips cannot be assigned Mo-Fr — they apply to one day only
        if (sourceDroppableId.startsWith('available__')) {
            const springerSourceDate = sourceDroppableId.replace('available__', '');
            const springerDoc = (allDisplayDocsByDate.get(springerSourceDate) || [])[source.index];
            if (springerDoc?._isSpringer) {
                toast.error('Springer kann nicht für die ganze Woche eingeteilt werden');
                return;
            }
        }

        let doctorId = null;

           if (sourceDroppableId === 'sidebar') {
               doctorId = normalizedDraggableId.replace('sidebar-doc-', '');
           } else if (normalizedDraggableId.startsWith('shift-')) {
               const shift = currentWeekShifts.find((s: any) => s.id === normalizedDraggableId.replace('shift-', ''));
             doctorId = shift?.doctor_id;
           } else if (normalizedDraggableId.startsWith('available-doc-')) {
               doctorId = parseAvailableDoctorId(normalizedDraggableId);
        }

        if (!doctorId) return;

        // The row header assigns the whole visible week, so only windows that
        // are valid on every day of that week may be offered.
        const monday = startOfWeek(currentDate, { weekStartsOn: 1 });
        const weekDays = [0, 1, 2, 3, 4, 5, 6].map((offset) => format(addDays(monday, offset), 'yyyy-MM-dd'));

        const assignWeekdaysToTimeslot = async (selection: any) => {
            const normalizedSelection = normalizeTimeslotSelection(selection);
            const resolvedTimeslotId = normalizedSelection.timeslotId === '__unassigned__' ? null : normalizedSelection.timeslotId;

            const outcome = await place({
                kind: 'batch-weekdays',
                source: sourceDroppableId === 'sidebar'
                    ? { kind: 'sidebar', doctorId }
                    : { kind: 'available', doctorId },
                position: rowName,
                timeslotId: resolvedTimeslotId,
                weekDays,
                data: applyTimeslotSelectionToCreateData({}, normalizedSelection),
            });

            if (outcome.status !== 'applied') return;
            const created = outcome.operations.filter((op) => op.op === 'create').length;
            if (created > 0) toast.success(`${created} Tage zugewiesen (Mo–Fr)`);
        };

        const onRowHeaderResolved = (selection: any) => {
            void assignWeekdaysToTimeslot(selection).catch((err) => {
                console.error('[RowHeader Drop] assignWeekdaysToTimeslot failed', err);
                toast.error('Fehler beim Zuweisen der Wochentage');
            });
        };

        resolveTimeslotSelection({
            positionName: rowName,
            dateStr: weekDays,
            requestedTimeslotId: rowHeaderTimeslotId,
            onResolved: onRowHeaderResolved,
            doctorId,
        });
        return;
    }

    // 1. Reordering in Sidebar
    if (sourceDroppableId === 'sidebar' && destinationDroppableId! === 'sidebar') {
        if (source.index === destination.index) return;

        const newDoctors = Array.from(sidebarDoctors);
        const [movedDoctor] = newDoctors.splice(source.index, 1);
        newDoctors.splice(destination.index, 0, movedDoctor);

        newDoctors.forEach((doc: any, index: any) => {
            if (doc.order !== index) {
                mutations.updateDoctorMutation.mutate({ id: doc.id, data: { order: index } });
            }
        });
        return;
    }

    // Dragged from Grid to Available or Sidebar (Delete/Return)
    // Note: Available droppableId format is `available__${dateStr)}
    const isDestAvailable = destinationDroppableId!.startsWith('available__') || destinationDroppableId!.endsWith('__Verfügbar');
    const isSourceFromGrid = sourceDroppableId !== 'sidebar' && !sourceDroppableId.startsWith('available__');

    if (isSourceFromGrid && (isDestAvailable || destinationDroppableId! === 'sidebar')) {
         const shiftId = normalizedDraggableId.replace('shift-', '');

         // Preview shift → remove from preview state (not DB)
         if (shiftId.startsWith('preview-') && previewShifts) {
             const removedShift = previewShifts.find((s) => s.id === shiftId);
             let remaining = previewShifts.filter((s) => s.id !== shiftId);
             // Auto-Frei cleanup: if removed shift was on an auto-off position, remove its auto-frei too
             if (removedShift && isAutoOffPosition(removedShift.position)) {
                 remaining = removePreviewAutoFrei(removedShift.doctor_id!, removedShift.date, removedShift.position, remaining);
             }
             if (remaining.length === 0) {
                 setPreviewShifts(null);
                 setPreviewCategories(null);
             } else {
                 setPreviewShifts(remaining);
             }
             toast.info('Vorschlag entfernt');
             return;
         }

         const shift = currentWeekShifts.find((s: any) => s.id === shiftId)
             // Optimistic updates that have not persisted yet are removed from the
             // cache, not from the database.
             ?? (shiftId.startsWith('temp-') ? { id: shiftId } as ShiftEntry : null);

         console.log(`[DEBUG-LOG] Drop to Trash/Sidebar. ShiftID: ${shiftId}, Found: ${!!shift}`);

         if (shift) {
             // If this is a springer shift, unhide the Verfügbar chip
             const springerDoc = springerDoctorById.get(shift.doctor_id);
	             if (springerDoc?._isSpringer) {
	                 setHiddenSpringerChipIds((prev) => {
	                     const next = new Set(prev);
	                     next.delete(springerDoc._assignmentId);
	                     return next;
	                 });
	             }
	             if (shift.id?.startsWith('temp-')) {
	                 queryClient.setQueryData(['shifts', fetchRange.start, fetchRange.end], (old: any) =>
	                     (old as any[])?.filter((s: any) => s.id !== shift.id) || []
	                 );
	             } else {
	                 await place({ kind: 'delete', shiftId: shift.id! });
	             }
	         } else {
	             console.error(`[DEBUG-LOG] Shift ${shiftId} not found in currentWeekShifts! Available IDs:`, currentWeekShifts.map((s: any) => s.id));
	             // Fallback: Try finding in allShifts directly as safety net
	             const fallbackShift = allShifts.find((s: any) => s.id === shiftId);
	             if (fallbackShift) {
	                 console.log(`[DEBUG-LOG] Found shift in allShifts fallback. Deleting.`);
	                 const fallbackSpringerDoc = springerDoctorById.get(fallbackShift.doctor_id);
	                 if (fallbackSpringerDoc?._isSpringer) {
	                     setHiddenSpringerChipIds((prev) => {
	                         const next = new Set(prev);
	                         next.delete(fallbackSpringerDoc._assignmentId);
	                         return next;
	                     });
                 }
                 await place({ kind: 'delete', shiftId: fallbackShift.id! });
             }
         }
         return;
    }

    // 2. Dragged from Sidebar OR Available to Grid (Create)
    if (sourceDroppableId === 'sidebar' || sourceDroppableId.startsWith('available__') || normalizedDraggableId.startsWith('pool-springer-')) {
        // Ignore dragging to trash, unknown destinations, available lists, or back to sidebar
        if (destinationDroppableId! === 'trash' || destinationDroppableId! === 'trash-overlay' || destinationDroppableId! === 'sidebar' || !destinationDroppableId!.includes('__') || destinationDroppableId!.endsWith('__Verfügbar') || destinationDroppableId!.startsWith('available__')) return;

        let doctorId;
        // Drag source: the ward's own pool-rotation row. Resolved below.
        let poolSpringerAssignment = null;
        if (sourceDroppableId === 'sidebar') {
            doctorId = normalizedDraggableId.replace('sidebar-doc-', '');
        } else if (normalizedDraggableId.startsWith('pool-springer-')) {
            const poolAssignmentId = normalizedDraggableId.replace('pool-springer-', '');
            poolSpringerAssignment = rotationAssignments.find((a: any) => String(a.id) === poolAssignmentId) || null;
            doctorId = poolSpringerAssignment ? String(poolSpringerAssignment.employee_id) : null;
        } else {
            doctorId = parseAvailableDoctorId(normalizedDraggableId);
        }
        if (!doctorId) return;

        const dropParts = destinationDroppableId!.split('__');
        const dateStr = dropParts[0];
        const position = dropParts[1];
        const rawTimeslotId = dropParts[2] || null;
        if (!dateStr || !position) return;

        // Springer chips are only valid on the day they come from.
        // Also capture the assignment ID so we can hide the chip on success.
        let springerAssignmentId = null;
        if (poolSpringerAssignment) {
            springerAssignmentId = poolSpringerAssignment.id;
        } else if (sourceDroppableId.startsWith('available__')) {
            const springerSourceDate = sourceDroppableId.replace('available__', '');
            const springerDoc = (allDisplayDocsByDate.get(springerSourceDate) || [])[source.index];
            if (springerDoc?._isSpringer) {
                if (springerSourceDate !== dateStr) {
                    toast.error('Springer kann nur am selben Tag eingeteilt werden');
                    return;
                }
                springerAssignmentId = springerDoc._assignmentId;
            }
        }

        // PREVIEW MODE: Add to previewShifts instead of creating DB entry
        if (previewShifts) {
            const executePreviewCreate = (selection: any) => {
                const normalizedSelection = normalizeTimeslotSelection(selection);
                const resolvedPreviewTimeslotId = normalizedSelection.timeslotId;
                const duplicate = currentWeekShifts.find((shift: any) => {
                    if (shift.date !== dateStr || shift.position !== position || shift.doctor_id !== doctorId) return false;
                    if (resolvedPreviewTimeslotId) return shift.timeslot_id === resolvedPreviewTimeslotId;
                    return !shift.timeslot_id;
                });
                if (duplicate) {
                    toast.error('Arzt ist dort bereits eingeteilt.');
                    return;
                }

                const newId = `preview-add-${Date.now()}`;
                const newPreviewShift = {
                    ...applyTimeslotSelectionToCreateData(
                        { id: newId, date: dateStr, position, doctor_id: doctorId },
                        normalizedSelection
                    ),
                    isPreview: true,
                };

                let updatedPreviews: any = [...previewShifts, newPreviewShift];
                if (isAutoOffPosition(position)) {
                    updatedPreviews = addPreviewAutoFrei(doctorId, dateStr, position, updatedPreviews) as any;
                }
                setPreviewShifts(updatedPreviews);
                toast.info('Vorschlag hinzugefügt');
            };

            if (!resolveTimeslotSelection({
                positionName: position,
                dateStr,
                requestedTimeslotId: rawTimeslotId,
                onResolved: executePreviewCreate,
                doctorId,
            })) {
                return;
            }
            return;
        }

        const executeCreateDrop = async (selection: any) => {
            const normalizedSelection = normalizeTimeslotSelection(selection);
            const timeslotId = normalizedSelection.timeslotId;
            console.log('Dropping Doctor:', doctorId, 'to', dateStr, position, 'timeslotId:', timeslotId);

            // Springer chips from rotation networks use the central employee ID
            // as doctor_id. The local doctors table doesn't know them, so the
            // "Person nicht gefunden" validator check would block. Skip validation
            // for springer drops — the backend shift_entry table accepts any
            // doctor_id (no FK constraint in the MySQL schema).
            const springerSourceDate = sourceDroppableId.startsWith('available__')
                ? sourceDroppableId.replace('available__', '')
                : '';
            const isSpringerDrop = Boolean(poolSpringerAssignment)
                || Boolean(springerSourceDate
                    && ((allDisplayDocsByDate.get(springerSourceDate) || [])[source.index] || {})._isSpringer);

            const outcome = await place({
                kind: 'create',
                source: poolSpringerAssignment
                    ? { kind: 'pool-springer', doctorId, assignmentId: String(poolSpringerAssignment.id), groupId: String(poolSpringerAssignment.group_id ?? '') }
                    : sourceDroppableId === 'sidebar'
                        ? { kind: 'sidebar', doctorId }
                        : { kind: 'available', doctorId },
                target: { date: dateStr, position, timeslotId: timeslotId === '__unassigned__' ? null : timeslotId },
                data: applyTimeslotSelectionToCreateData({}, normalizedSelection),
                skipValidation: isSpringerDrop,
            });

            if (outcome.status !== 'applied') return;

            if (springerAssignmentId) {
                setHiddenSpringerChipIds((prev) => new Set([...prev, springerAssignmentId]));
            }
            // The pool is a shared availability container: taking the Springer out
            // of it for this Dienst releases him on the pool side immediately — no
            // confirmation round-trip.
            if (poolSpringerAssignment) {
                api.releaseRotationAssignment(
                    String(poolSpringerAssignment.group_id ?? ''),
                    String(poolSpringerAssignment.id),
                ).then(() => {
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'visible-rotations'] });
                    queryClient.invalidateQueries({ queryKey: ['rotations', 'demands'] });
                    toast.success('Aus dem Springerpool übernommen', {
                        description: 'Der Mitarbeiter ist im Pool freigegeben.',
                    });
                }).catch((releaseErr: any) => {
                    toast.error('Freigabe im Pool fehlgeschlagen: ' + (releaseErr?.message || ''));
                });
            }
        };

        // Pool-row drags carry the Springer's pool window so the ward can
        // transfer it into their own Dienst.
        const poolSpringerWorkplace = poolSpringerAssignment
            ? rotationWorkplaces.find((w: any) => String(w.id) === String(poolSpringerAssignment.rotation_workplace_id))
            : null;
        const poolSpringerSlot = poolSpringerWorkplace?.timeslots?.find(
            (t: any) => String(t.id) === String(poolSpringerAssignment?.timeslot_id)
        );
        const poolSpringerWindow = poolSpringerAssignment
            ? (poolSpringerAssignment.start_time && poolSpringerAssignment.end_time
                ? { startTime: String(poolSpringerAssignment.start_time), endTime: String(poolSpringerAssignment.end_time) }
                : (poolSpringerSlot?.start_time && poolSpringerSlot?.end_time
                    ? { startTime: String(poolSpringerSlot.start_time), endTime: String(poolSpringerSlot.end_time) }
                    : null))
            : null;

        if (!resolveTimeslotSelection({
            positionName: position,
            dateStr,
            requestedTimeslotId: rawTimeslotId,
            onResolved: executeCreateDrop,
            doctorId,
            // Let the ward transfer/adjust the Springer's pool window.
            allowCustomEditing: Boolean(poolSpringerWindow),
            suggestedWindow: poolSpringerWindow
                ? { ...poolSpringerWindow, label: poolSpringerAssignment?.employee_name || null }
                : null,
        })) {
            return;
        }

        return;
    }

    // Dragged from Grid to Grid
    if (sourceDroppableId !== 'sidebar' && !sourceDroppableId.startsWith('available__') && destinationDroppableId !== 'sidebar' && destinationDroppableId !== 'trash' && destinationDroppableId !== 'trash-overlay' && !destinationDroppableId!.endsWith('__Verfügbar') && !destinationDroppableId!.startsWith('available__')) {
        const shiftId = normalizedDraggableId.replace('shift-', '');
        const movingShift = currentWeekShifts.find((s: any) => s.id === shiftId);
        // Format: date__position oder date__position__timeslotId
        const destParts = destinationDroppableId!.split('__');
        const newDateStr = destParts[0];
        const newPosition = destParts[1];
        const rawNewTimeslotId = destParts[2] || null;
        const executeGridDrop = async (selection: any) => {
            const normalizedSelection = normalizeTimeslotSelection(selection);
            const newTimeslotId = normalizedSelection.timeslotId;
            const target = { date: newDateStr, position: newPosition, timeslotId: newTimeslotId === '__unassigned__' ? null : newTimeslotId };
            // The dialog's window fields belong on the shift whether it is created
            // (copy) or moved in place.
            const shiftData: Record<string, unknown> = {
                ...applyTimeslotSelectionToCreateData({}, normalizedSelection),
                ...applyTimeslotSelectionToUpdateData({}, normalizedSelection),
            };

            // Same-cell reorder: the cell renders ALL shifts in ONE droppable
            // (all timeslots merged), so source.index / destination.index are
            // global indices across all shifts in the cell regardless of timeslot.
            // Filter by date+position only — no timeslot filter — so the indices
            // match the rendered order.
            if (sourceDroppableId === destinationDroppableId) {
                if (source.index === destination.index) return;

                // The indices are positions in the *rendered* order, which is
                // the day order (or the planner's override). Sorting by `order`
                // would splice the wrong chip whenever both differ.
                const cellShifts: any[] = orderCellShifts(
                    currentWeekShifts.filter((s: any) => s.date === newDateStr && s.position === newPosition),
                    shiftStartTimeOf,
                );

                const newShifts = Array.from(cellShifts);
                const [movedShift] = newShifts.splice(source.index, 1);
                newShifts.splice(destination.index, 0, movedShift);

                // Dragging inside a cell is the planner overriding the day
                // order, so the cell keeps this order from now on.
                const updates = newShifts
                    .map((s: any, index: number) => ({ id: s.id as string, order: index, order_manual: true }))
                    .filter((update: { id: string; order: number }, index: number) => (
                        newShifts[index].order !== update.order || !newShifts[index].order_manual
                    ));
                await place({ kind: 'reorder', updates });
                return;
            }

            const shift = currentWeekShifts.find((s: any) => s.id === shiftId);
            if (!shift) return;

            await place({
                kind: 'move',
                shiftId,
                target,
                copy: isCtrlPressed,
                data: shiftData,
            });
        };

        // Same-cell reorder: if the shift already has a timeslot, skip the
        // redundant timeslot dialog — the time window info is already known.
        if (sourceDroppableId === destinationDroppableId && movingShift?.timeslot_id) {
            executeGridDrop(movingShift.timeslot_id);
            return;
        }

        if (!resolveTimeslotSelection({
            positionName: newPosition,
            dateStr: newDateStr,
            requestedTimeslotId: rawNewTimeslotId,
            onResolved: executeGridDrop,
            doctorId: movingShift?.doctor_id || null,
        })) {
            return;
        }
        return;
    }
  };

  return { handleDragEnd };
}
