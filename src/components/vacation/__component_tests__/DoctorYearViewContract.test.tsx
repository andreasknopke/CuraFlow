import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import DoctorYearView from '@/components/vacation/DoctorYearView';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { ContractInfo } from '@/components/training/trainingContractUtils';
import type { Doctor } from '@/types';

vi.mock('@/api/client', () => ({
  api: {
    me: vi.fn(async () => ({})),
    updateMe: vi.fn(async () => ({})),
    request: vi.fn(async () => ({})),
  },
  db: {
    ColorSetting: { list: vi.fn(async () => []) },
    ShiftEntry: { filter: vi.fn(async () => []), create: vi.fn(async () => ({})) },
    Doctor: { update: vi.fn(async () => ({})) },
  },
}));

const DOCTOR = {
  id: 'doc-1',
  name: 'Dr. Anna Adler',
  initials: 'AA',
  role: 'Facharzt',
  fte: 1,
  exclude_from_staffing_plan: false,
  order: 1,
  is_active: true,
  created_date: '',
  updated_date: '',
} as Doctor;

// Contract ends mid-year; September lies outside it.
const CONTRACT: ContractInfo = {
  contractStart: '2026-01-01',
  contractEnd: '2026-06-30',
  contractRangeLabel: '01.01.2026 – 30.06.2026',
  remainingLabel: 'Vertrag beendet',
  remainingTone: 'text-slate-500',
};

function renderYear(pendingRequestsByDate: Record<string, unknown> = {}) {
  const onToggle = vi.fn();
  renderWithProviders(
    <DoctorYearView
      doctor={DOCTOR}
      year={2026}
      shifts={[]}
      onToggle={onToggle}
      contractInfo={CONTRACT}
      dayTestIdPrefix="vacation-day"
      isSchoolHoliday={() => false}
      isPublicHoliday={() => false}
      pendingRequestsByDate={pendingRequestsByDate as never}
    />,
    { withAuthProvider: false, withToaster: false },
  );
  return { onToggle };
}

/**
 * Outside the contract a day stays inert — except when a pending absence
 * request sits on it. The planner has to be able to answer that request; the
 * contract is often extended only later, after the planning has happened.
 */
describe('DoctorYearView outside the contract window', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens a day that carries a pending request', async () => {
    const user = userEvent.setup();
    const { onToggle } = renderYear({
      '2026-09-15': { id: 'req-1', date: '2026-09-15', position: 'Urlaub', status: 'pending' },
    });

    await user.click(screen.getByTestId('vacation-day-2026-09-15'));

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('keeps a day without a request inert', async () => {
    const user = userEvent.setup();
    const { onToggle } = renderYear();

    await user.click(screen.getByTestId('vacation-day-2026-09-16'));

    expect(onToggle).not.toHaveBeenCalled();
  });

  it('keeps the contract-end marker visible on such a day', async () => {
    const user = userEvent.setup();
    renderYear({
      '2026-09-15': { id: 'req-1', date: '2026-09-15', position: 'Urlaub', status: 'pending' },
    });

    expect(screen.getByTestId('vacation-day-2026-09-15')).toHaveAttribute(
      'title',
      expect.stringContaining('außerhalb der Vertragslaufzeit'),
    );
    await user.click(screen.getByTestId('vacation-day-2026-09-15'));
  });
});
