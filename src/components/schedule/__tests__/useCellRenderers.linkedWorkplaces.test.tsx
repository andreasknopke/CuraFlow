// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useCellRenderers } from '../useCellRenderers';
import type { ScheduleBoardContextValue } from '../ScheduleBoardContext';

vi.mock('@/api/client', () => ({ api: {} }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function makeCtx(overrides: Partial<ScheduleBoardContextValue> = {}): ScheduleBoardContextValue {
  return {
    isReadOnly: false,
    user: null,
    isCtrlPressed: false,
    draggingShiftId: null,
    highlightMyName: false,
    selectedDoctorId: null,
    nameMode: 'lastname',
    isSplitViewEnabled: false,
    isMonthView: false,
    isDayView: true,
    isEmbeddedSchedule: false,
    effectiveGridFontSize: 12,
    shiftBoxSize: 28,
    setRotationDemandDialog: vi.fn(),
    setRotationAssignmentDialog: vi.fn(),
    crossTenantShiftsByCell: new Map(),
    linkedWorkplacesByName: {},
    activeLinkTenantId: 'tenant-a',
    rotationAssignmentsByCell: new Map(),
    rotationDemandsByCell: new Map(),
    openReturnRequestByAssignmentId: new Map(),
    jokerDoctorById: new Map(),
    doctorByCentralEmployeeId: new Map(),
    doctorById: new Map(),
    springerDoctorById: new Map(),
    workplaceByName: new Map(),
    lateRotationIndicatorByDoctorDay: new Map(),
    allDisplayDocsByDate: new Map(),
    currentWeekShiftLookup: null,
    currentWeekShifts: [],
    workplaceTimeslots: [],
    workTimeModelMap: new Map(),
    colorSettings: [],
    isLoadingColors: false,
    systemSettings: [],
    updateShiftMutation: {},
    queryClient: {} as never,
    openPoolEditDialog: vi.fn(),
    getDoctorChipLabel: () => '',
    getRoleColor: () => ({ backgroundColor: '#fff', color: '#000' }),
    getDoctorWithEffectiveFte: (d: unknown) => d,
    handleShiftTimeslotEdit: vi.fn(),
    getFairnessInfo: () => null,
    getShiftWishMarker: () => null,
    getDoctorQualIds: () => [],
    getWpRequiredQualIds: () => [],
    getWpExcludedQualIds: () => [],
    timeDisplayMode: 'none',
    ...overrides,
  } as unknown as ScheduleBoardContextValue;
}

const partnerWithShifts = {
  tenant_id: 'tenant-b',
  tenant_name: 'MTR',
  workplace_name: 'CT1',
  shifts: [
    { date: '2026-10-26', doctor_name: 'Dr. Meier', start_time: '07:00:00', end_time: '15:00:00' },
    { date: '2026-10-27', doctor_name: 'Dr. NichtHeute', start_time: '07:00:00', end_time: '15:00:00' },
  ],
};

describe('useCellRenderers — linked workplaces (day view)', () => {
  it('getLinkedWorkplacePartners returns only partners from other tenants', () => {
    const ctx = makeCtx({
      linkedWorkplacesByName: {
        CT: [
          partnerWithShifts,
          { tenant_id: 'tenant-a', tenant_name: 'Radiologie', workplace_name: 'CT2', shifts: [] },
        ],
      },
    });
    const { result } = renderHook(() => useCellRenderers(ctx));
    const partners = result.current.getLinkedWorkplacePartners('CT');
    expect(partners).toHaveLength(1);
    expect(partners[0].workplace_name).toBe('CT1');
  });

  it('getLinkedWorkplacePartners returns empty array for unlinked rows', () => {
    const { result } = renderHook(() => useCellRenderers(makeCtx()));
    expect(result.current.getLinkedWorkplacePartners('CT')).toEqual([]);
  });

  it('renderLinkedWorkplacesPanel shows partner name, tenant and shifts for the given date', () => {
    const ctx = makeCtx({ linkedWorkplacesByName: { CT: [partnerWithShifts] } });
    const { result } = renderHook(() => useCellRenderers(ctx));
    const panel = result.current.renderLinkedWorkplacesPanel('CT', '2026-10-26') as ReactNode;
    render(<div>{panel}</div>);

    expect(screen.getByTestId('schedule-linked-workplaces-panel-CT')).toBeTruthy();
    // Doctor name is rendered bold, time range separately (not bold).
    const nameEl = screen.getByText('Dr. Meier');
    expect(nameEl.className).toContain('font-bold');
    expect(nameEl.parentElement?.textContent).toContain('Dr. Meier\u00A0(07:00–15:00)');
    // Workplace name is shown so it's clear what "nicht besetzt" belongs to,
    // but the tenant badge stays hidden.
    expect(screen.getAllByText('CT1').length).toBeGreaterThan(0);
    expect(screen.queryByText('MTR')).toBeNull();
    // Shifts of other dates must not leak into the panel.
    expect(screen.queryByText('Dr. NichtHeute')).toBeNull();
  });

  it('renderLinkedWorkplacesPanel shows "nicht besetzt" when no shifts on that date', () => {
    const ctx = makeCtx({ linkedWorkplacesByName: { CT: [partnerWithShifts] } });
    const { result } = renderHook(() => useCellRenderers(ctx));
    const panel = result.current.renderLinkedWorkplacesPanel('CT', '2026-12-24') as ReactNode;
    render(<div>{panel}</div>);

    expect(screen.getByText('nicht besetzt')).toBeTruthy();
    // The workplace name labels which partner the "nicht besetzt" refers to.
    expect(screen.getAllByText('CT1').length).toBeGreaterThan(0);
  });

  it('renderLinkedWorkplacesPanel returns null when the row has no foreign partners', () => {
    const ctx = makeCtx({
      linkedWorkplacesByName: {
        CT: [{ tenant_id: 'tenant-a', tenant_name: 'Radiologie', workplace_name: 'CT2', shifts: [] }],
      },
    });
    const { result } = renderHook(() => useCellRenderers(ctx));
    expect(result.current.renderLinkedWorkplacesPanel('CT', '2026-10-26')).toBeNull();
  });
});
