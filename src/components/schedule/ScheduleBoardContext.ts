/* eslint-disable @typescript-eslint/no-explicit-any -- Context type mirrors
   the `any`-typed deps from useCellRenderers/useDragHandlers. Proper typing
   happens in a follow-up (plan step 6). */
import { createContext, useContext } from 'react';
import type { ChipColorStyle } from '@/utils/colorTint';
import type { Dispatch, SetStateAction } from 'react';
import type { Doctor, ShiftEntry, Workplace, WorkplaceTimeslot, WorkTimeModel, SystemSetting } from '@/types';
import type { CentralEmployee } from '@/types/master';
import type { ScheduleNameMode, ScheduleTimeDisplayMode } from '@/types/schedule';
import type { QueryClient } from '@tanstack/react-query';
import type { SuggestionWish } from './wishSuggestions';
import type { AbsenceSuggestion } from './absenceSuggestions';

// ── ScheduleBoard shared-context types ─────────────────────────────
//
// This context is the seam between ScheduleBoard and its extracted
// sub-units (cell renderers, drag handlers). The provider in
// ScheduleBoard.tsx fills every field; consumers (useCellRenderers,
// later useDragHandlers) receive the value as a single parameter.
//
// Fields are required: the provider always fills them, and the first
// consumer (useCellRenderers) relies on them being present.

export interface ScheduleBoardContextValue {
  // Read-only flags
  isReadOnly: boolean;

  // Core query data
  currentWeekShifts: ShiftEntry[];
  workplaceTimeslots: WorkplaceTimeslot[];
  systemSettings: SystemSetting[];

  // Lookup maps (computed via useMemo in the provider)
  doctorById: Map<string, Doctor>;
  workplaceByName: Map<string, Workplace>;
  centralEmployeesById: Map<string, CentralEmployee>;
  workTimeModelMap: Map<string, WorkTimeModel>;
  allDisplayDocsByDate: Map<any, any>;

  // Display sizing
  effectiveGridFontSize: number;
  shiftBoxSize: number;

  // Helpers (signatures match the provider-side implementations)
  getDoctorChipLabel: (doctor: Doctor | undefined) => string;
  getRoleColor: (doctorId: string) => ChipColorStyle;

  // ── Cell renderer deps (migrated from CellRenderersDeps) ──────────

  // State values
  user: any;
  isCtrlPressed: boolean;
  draggingShiftId: string | null;
  highlightMyName: boolean;
  selectedDoctorId: string | null;
  nameMode: ScheduleNameMode;
  isSplitViewEnabled: boolean;
  isMonthView: boolean;
  isDayView: boolean;
  isEmbeddedSchedule: boolean;

  /** Offene Dienstwünsche als Vorschlag in der Dienstzelle anzeigen. */
  showWishSuggestions: boolean;
  /** Kandidaten: positiver Dienstwunsch, Status vermerkt oder ausstehend. */
  wishSuggestionCandidates: SuggestionWish[];
  /** Offene Abwesenheitswünsche (Master-DB), normalisiert für die Pläne. */
  absenceSuggestionCandidates: AbsenceSuggestion[];
  /** Mitarbeiter mit einem Eintrag je Tag (Map Tag → Set von doctor_id). */
  busyDoctorIdsByDate: Map<string, Set<string>>;
  /** Klick auf einen Vorschlag — fragt nach und schreibt dann wie ein Drop. */
  acceptWishSuggestion: (
    suggestion: SuggestionWish,
    date: string,
    position: string,
    timeslotId: string | null,
  ) => void;
  /**
   * Klick auf einen Abwesenheits-Vorschlag — fragt nach (genehmigen/ablehnen)
   * und übernimmt erst nach „Ja“.
   */
  acceptAbsenceSuggestion: (
    suggestion: AbsenceSuggestion,
    date: string,
    position: string,
  ) => void;

  // State setters
  setRotationDemandDialog: Dispatch<SetStateAction<any>>;
  setRotationAssignmentDialog: Dispatch<SetStateAction<any>>;

  // Query / computed data
  crossTenantShiftsByCell: Map<any, any>;
  linkedWorkplacesByName: Record<string, any>;
  /** Configured role colours per partner tenant id (from /visible-links). */
  partnerRoleColors: Record<string, Array<{ name: string; bg_color: string | null; text_color: string | null }>>;
  activeLinkTenantId: string | null;
  rotationAssignmentsByCell: Map<any, any>;
  rotationDemandsByCell: Map<any, any>;
  openReturnRequestByAssignmentId: Map<any, any>;
  jokerDoctorById: Map<any, any>;
  doctorByCentralEmployeeId: Map<any, any>;
  springerDoctorById: Map<any, any>;
  lateRotationIndicatorByDoctorDay: Map<any, any>;
  currentWeekShiftLookup: any;
  colorSettings: any;
  isLoadingColors: boolean;
  updateShiftMutation: any;
  queryClient: QueryClient;

  // Component-level functions
  openPoolEditDialog: (...args: any[]) => any;
  getDoctorWithEffectiveFte: (...args: any[]) => any;
  handleShiftTimeslotEdit: (...args: any[]) => any;
  getFairnessInfo: (...args: any[]) => any;
  getShiftWishMarker: (...args: any[]) => any;
  /** Planner note of one employee on one day; hover only, never a chip. */
  getCellNote: (doctorId?: string | null, dateStr?: string | null) => { content: string } | null;
  /** Opens the note editor of that employee/day. */
  openCellNoteEditor: (doctorId: string, doctorName: string, dateStr: string) => void;
  getDoctorQualIds: (...args: any[]) => any;
  getWpRequiredQualIds: (...args: any[]) => any;
  getWpExcludedQualIds: (...args: any[]) => any;
  /** Was in den Zellen neben dem Namen steht (keine Zeit / genaue Zeit / Zeitfenster). */
  timeDisplayMode: ScheduleTimeDisplayMode;
  /** Feiertags-Prüfung für wochentags-/feiertagsspezifische Zeitfenster. */
  isPublicHoliday?: (date: Date) => unknown;
}

export const ScheduleBoardContext = createContext<ScheduleBoardContextValue | null>(null);

export function useScheduleBoard(): ScheduleBoardContextValue {
  const ctx = useContext(ScheduleBoardContext);
  if (!ctx) {
    throw new Error('useScheduleBoard must be used within a ScheduleBoardContext.Provider');
  }
  return ctx;
}
