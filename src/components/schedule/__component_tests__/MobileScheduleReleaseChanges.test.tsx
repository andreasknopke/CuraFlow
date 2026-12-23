import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { Doctor, ShiftEntry, Workplace } from '@/types';

const getStatusMock = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({ api: { getPlanReleaseStatus: getStatusMock } }));
vi.mock('@/components/settings/SectionConfigDialog', () => ({
  useSectionConfig: () => ({
    config: null,
    getSectionName: (name: string) => name,
    getSectionOrder: () => [],
  }),
}));
vi.mock('@/hooks/useScheduleColors', () => ({
  useScheduleColors: () => ({
    roleColor: () => null,
    workplaceColor: () => null,
    absenceColor: () => null,
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useViewState', () => ({ useViewStateBridge: () => undefined }));

import MobileScheduleView from '@/components/schedule/MobileScheduleView';
import { PlanReleaseChangesProvider } from '@/components/schedule/PlanReleaseChanges';

const DAY = '2026-07-06';
const doctor: Doctor = {
  id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', role: 'Facharzt', fte: 1,
  exclude_from_staffing_plan: false, order: 1, is_active: true,
  created_date: DAY, updated_date: DAY,
};
const workplace: Workplace = {
  id: 'wp-1', name: 'Notaufnahme', category: 'Dienste', allows_multiple: false,
  timeslots_enabled: false, default_overlap_tolerance_minutes: 0,
  work_time_percentage: 100, affects_availability: true, min_staff: 1,
  optimal_staff: 1, consecutive_days_mode: 'allowed', order: 1, is_active: true,
  auto_off: false, created_date: DAY, updated_date: DAY,
};

function renderMobile(shifts: ShiftEntry[] = []) {
  return renderWithProviders(
    <PlanReleaseChangesProvider planType="schedule" startDate="2026-07-06" endDate="2026-07-12">
      <MobileScheduleView
        currentDate={new Date(`${DAY}T12:00:00`)}
        setCurrentDate={() => undefined}
        shifts={shifts}
        doctors={[doctor]}
        workplaces={[workplace]}
        systemSettings={[]}
        isPublicHoliday={() => null}
        isSchoolHoliday={() => null}
      />
    </PlanReleaseChangesProvider>,
    { withAuthProvider: false, withToaster: false },
  );
}

describe('MobileScheduleView plan release changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getStatusMock.mockResolvedValue({
      releases: [],
      minimumStatus: 'released',
      changes: [{
        id: 'change-1', plan_type: 'schedule', shift_id: 'shift-1', doctor_id: 'doc-1',
        doctor_name: 'Dr. Anna Adler', position: 'Notaufnahme', date: DAY,
        action: 'deleted', actor_id: 'admin-1', created_date: '2026-07-06T10:00:00.000Z',
      }],
    });
  });

  it('keeps a marker in an empty week cell after a deletion', async () => {
    const user = userEvent.setup();
    renderMobile();

    await user.click(screen.getByRole('tab', { name: 'Woche' }));

    expect(await screen.findByRole('button', { name: /Planänderungen 2026-07-06/ })).toBeInTheDocument();
  });
});
