import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import VacationOverview from '@/components/vacation/VacationOverview';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { Doctor, ShiftEntry } from '@/types';
import type { ContractInfo } from '@/components/training/trainingContractUtils';

/**
 * A pending absence request must stay decidable even when its date falls
 * outside the contract window: contracts are routinely extended after the
 * vacation planning has already happened, and the planner still has to answer
 * the request. Creating a new absence stays blocked outside the contract.
 */

const DOCTOR: Doctor & { vacation_days?: number } = {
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
  vacation_days: 30,
};

// The contract ends mid-year; 2026-09-15 lies outside it.
const CONTRACT: ContractInfo = {
  contractStart: '2026-01-01',
  contractEnd: '2026-06-30',
  contractRangeLabel: '01.01.2026 – 30.06.2026',
  remainingLabel: 'Vertrag beendet',
  remainingTone: 'text-slate-500',
};

const REQUEST_ID = 'req-1';

function renderOverview({
  requestDate,
}: {
  requestDate?: string;
} = {}) {
  const onApproveRequest = vi.fn();
  const onRejectRequest = vi.fn();
  const onToggle = vi.fn();

  renderWithProviders(
    <VacationOverview
      year={2026}
      doctors={[DOCTOR]}
      shifts={[] as ShiftEntry[]}
      contractInfoByDoctorId={{ 'doc-1': CONTRACT }}
      entitlementByDoctorId={{ 'doc-1': 30 }}
      isSchoolHoliday={() => false}
      isPublicHoliday={() => false}
      onToggle={onToggle}
      onRangeSelect={vi.fn()}
      monthsPerRow={12}
      isAdmin
      requestByCellKey={requestDate ? {
        [`doc-1_${requestDate}`]: { id: REQUEST_ID, status: 'pending', position: 'Urlaub' },
      } : {}}
      onApproveRequest={onApproveRequest}
      onRejectRequest={onRejectRequest}
    />,
    { withAuthProvider: false, withToaster: false },
  );

  return { onApproveRequest, onRejectRequest, onToggle };
}

describe('VacationOverview — deciding a request outside the contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens the decision dialog for a pending request outside the contract', async () => {
    const user = userEvent.setup();
    renderOverview({ requestDate: '2026-09-15' });

    const cell = screen.getByTestId('vacation-overview-cell-doc-1-2026-09-15');
    await user.click(cell);

    // The decision dialog — not the ordinary toggle — handled the click.
    expect(await screen.findByText('Antrag bearbeiten')).toBeInTheDocument();
  });

  it('rejects the request from that dialog', async () => {
    const user = userEvent.setup();
    const { onRejectRequest } = renderOverview({ requestDate: '2026-09-15' });

    await user.click(screen.getByTestId('vacation-overview-cell-doc-1-2026-09-15'));
    await user.click(await screen.findByRole('button', { name: /Ablehnen/ }));

    expect(onRejectRequest).toHaveBeenCalledWith(REQUEST_ID);
  });

  it('approves the request from that dialog', async () => {
    const user = userEvent.setup();
    const { onApproveRequest } = renderOverview({ requestDate: '2026-09-15' });

    await user.click(screen.getByTestId('vacation-overview-cell-doc-1-2026-09-15'));
    await user.click(await screen.findByRole('button', { name: /Genehmigen/ }));

    expect(onApproveRequest).toHaveBeenCalledWith(REQUEST_ID);
  });

  it('keeps a day outside the contract without a request inert', async () => {
    const user = userEvent.setup();
    const { onToggle } = renderOverview();

    await user.click(screen.getByTestId('vacation-overview-cell-doc-1-2026-09-15'));

    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.queryByText('Antrag bearbeiten')).not.toBeInTheDocument();
  });
});

describe('VacationOverview — deciding a request inside the contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('still opens the decision dialog on a regular in-contract day', async () => {
    const user = userEvent.setup();
    renderOverview({ requestDate: '2026-05-05' });

    await user.click(screen.getByTestId('vacation-overview-cell-doc-1-2026-05-05'));

    expect(await screen.findByText('Antrag bearbeiten')).toBeInTheDocument();
  });
});
