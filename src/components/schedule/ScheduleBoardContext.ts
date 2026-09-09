/* eslint-disable @typescript-eslint/no-explicit-any -- Context type mirrors
   the `any`-typed deps from useCellRenderers/useDragHandlers. Proper typing
   happens in a follow-up (plan step 6). */
import { createContext, useContext } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Doctor, ShiftEntry, Workplace, WorkplaceTimeslot, WorkTimeModel, SystemSetting } from '@/types';
import type { CentralEmployee } from '@/types/master';
import type { ScheduleNameMode } from '@/types/schedule';
import type { QueryClient } from '@tanstack/react-query';

// ── ScheduleBoard shared-context types ─────────────────────────────
//
// This context exists to break the closure coupling between ScheduleBoard
// and its extracted sub-units (cell renderers, drag handlers). Step 1
// (this file) introduces the plumbing only — no logic moves. Subsequent
// steps populate the value and move consumers into their own modules.
//
// Every field is optional today so the provider can be introduced without
// wiring up every dependency at once. Fields become required as consumers
// are extracted and the provider fills them in.

export interface DisplayDoc {
  doctor: Doctor;
  shift?: ShiftEntry;
}

export interface ScheduleBoardContextValue {
  // Read-only flags
  isReadOnly?: boolean;

  // Core query data
  doctors?: Doctor[];
  currentWeekShifts?: ShiftEntry[];
  workplaces?: Workplace[];
  workplaceTimeslots?: WorkplaceTimeslot[];
  systemSettings?: SystemSetting[];

  // Lookup maps (computed via useMemo in the provider)
  doctorById?: Map<string, Doctor>;
  workplaceByName?: Map<string, Workplace>;
  centralEmployeesById?: Map<string, CentralEmployee>;
  workTimeModelMap?: Map<string, WorkTimeModel>;
  allDisplayDocsByDate?: Map<string, DisplayDoc[]>;

  // Display sizing
  effectiveGridFontSize?: number;
  shiftBoxSize?: number;

  // Helpers (signatures match the provider-side implementations)
  getDoctorChipLabel?: (doctor: Doctor | undefined) => string;
  getRoleColor?: (doctorId: string) => { backgroundColor: string; color: string };

  // ── Cell renderer deps (migrated from CellRenderersDeps) ──────────

  // State values
  user?: any;
  isCtrlPressed?: boolean;
  draggingShiftId?: string | null;
  highlightMyName?: boolean;
  selectedDoctorId?: string | null;
  nameMode?: ScheduleNameMode;
  isSplitViewEnabled?: boolean;
  isMonthView?: boolean;
  isDayView?: boolean;
  isEmbeddedSchedule?: boolean;

  // State setters
  setRotationDemandDialog?: Dispatch<SetStateAction<any>>;
  setRotationAssignmentDialog?: Dispatch<SetStateAction<any>>;

  // Query / computed data
  crossTenantShiftsByCell?: Map<any, any>;
  linkedWorkplacesByName?: Record<string, any>;
  activeLinkTenantId?: string | null;
  rotationAssignmentsByCell?: Map<any, any>;
  rotationDemandsByCell?: Map<any, any>;
  openReturnRequestByAssignmentId?: Map<any, any>;
  jokerDoctorById?: Map<any, any>;
  doctorByCentralEmployeeId?: Map<any, any>;
  springerDoctorById?: Map<any, any>;
  lateRotationIndicatorByDoctorDay?: Map<any, any>;
  currentWeekShiftLookup?: any;
  colorSettings?: any;
  isLoadingColors?: boolean;
  updateShiftMutation?: any;
  queryClient?: QueryClient;

  // Component-level functions
  openPoolEditDialog?: (...args: any[]) => any;
  getDoctorWithEffectiveFte?: (...args: any[]) => any;
  handleShiftTimeslotEdit?: (...args: any[]) => any;
  getFairnessInfo?: (...args: any[]) => any;
  getShiftWishMarker?: (...args: any[]) => any;
  getDoctorQualIds?: (...args: any[]) => any;
  getWpRequiredQualIds?: (...args: any[]) => any;
  getWpExcludedQualIds?: (...args: any[]) => any;
  showSidebarTimeAccount?: boolean;
}

export const ScheduleBoardContext = createContext<ScheduleBoardContextValue | null>(null);

export function useScheduleBoard(): ScheduleBoardContextValue {
  const ctx = useContext(ScheduleBoardContext);
  if (!ctx) {
    throw new Error('useScheduleBoard must be used within a ScheduleBoardContext.Provider');
  }
  return ctx;
}
