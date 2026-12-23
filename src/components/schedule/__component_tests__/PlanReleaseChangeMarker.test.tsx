import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getStatusMock = vi.hoisted(() => vi.fn());
vi.mock('@/api/client', () => ({ api: { getPlanReleaseStatus: getStatusMock } }));

import { PlanReleaseChangesProvider, PlanReleaseChangeMarker } from '../PlanReleaseChanges';

function renderMarker(children: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PlanReleaseChangesProvider planType="schedule" startDate="2026-04-13" endDate="2026-04-19">
        {children}
      </PlanReleaseChangesProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getStatusMock.mockResolvedValue({
    releases: [],
    minimumStatus: 'released',
    changes: [
      { id: 'change-1', plan_type: 'schedule', shift_id: 'shift-1', doctor_id: 'doctor-1', doctor_name: 'Dr. Beispiel', position: 'Früh', date: '2026-04-13', action: 'updated', actor_id: 'admin-1', actor_name: 'Dr. Admin', created_date: '2026-04-13T10:00:00.000Z' },
      { id: 'change-2', plan_type: 'schedule', shift_id: 'shift-2', doctor_id: 'doctor-2', doctor_name: 'Dr. Anders', position: 'Spät', date: '2026-04-14', action: 'deleted', actor_id: 'admin-2', created_date: '2026-04-14T11:00:00.000Z' },
    ],
  });
});

describe('PlanReleaseChangeMarker', () => {
  it('shows changes for the cell and opens their details', async () => {
    const user = userEvent.setup();
    renderMarker(<PlanReleaseChangeMarker date="2026-04-13" position="Früh" />);

    const marker = await screen.findByRole('button', { name: /Planänderungen.*2026-04-13.*Früh/ });
    await user.click(marker);

    const details = await screen.findByTestId('plan-release-change-details');
    expect(details).toHaveTextContent('Dr. Beispiel');
    expect(details).toHaveTextContent('Früh · geändert · Dr. Admin (admin-1)');
    expect(details).toHaveTextContent(/13\.4\.2026/);
  });

  it('keeps a marker in an empty cell after an entry was deleted', async () => {
    renderMarker(<PlanReleaseChangeMarker date="2026-04-14" position="Spät" />);

    expect(await screen.findByRole('button', { name: /Planänderungen.*2026-04-14.*Spät/ })).toBeInTheDocument();
  });

  it('hides markers after the release is revoked without deleting history', async () => {
    getStatusMock.mockResolvedValue({
      releases: [{ id: 'release-1', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'draft', version: 2 }],
      minimumStatus: 'released',
      changes: [{ id: 'change-1', plan_type: 'schedule', shift_id: 'shift-1', doctor_id: 'doctor-1', position: 'Früh', date: '2026-04-13', action: 'updated', actor_id: 'admin-1', created_date: '2026-04-13T10:00:00.000Z' }],
    });
    renderMarker(<PlanReleaseChangeMarker date="2026-04-13" position="Früh" />);

    await waitFor(() => { expect(getStatusMock).toHaveBeenCalled(); });
    expect(screen.queryByRole('button', { name: /Planänderungen/ })).not.toBeInTheDocument();
  });

  it('shows only changes made since the current release cycle', async () => {
    getStatusMock.mockResolvedValue({
      releases: [{ id: 'release-1', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'released', version: 2, released_at: '2026-04-13T12:00:00.000Z' }],
      minimumStatus: 'released',
      changes: [
        { id: 'old', plan_type: 'schedule', shift_id: 'shift-1', doctor_id: 'doctor-1', position: 'Früh', date: '2026-04-13', action: 'updated', actor_id: 'admin-1', created_date: '2026-04-13T10:00:00.000Z' },
        { id: 'new', plan_type: 'schedule', shift_id: 'shift-2', doctor_id: 'doctor-2', position: 'Früh', date: '2026-04-13', action: 'updated', actor_id: 'admin-2', created_date: '2026-04-13T13:00:00.000Z' },
      ],
    });
    renderMarker(<PlanReleaseChangeMarker date="2026-04-13" position="Früh" />);

    const marker = await screen.findByRole('button', { name: /Planänderungen.*2026-04-13.*Früh/ });
    expect(marker).toHaveTextContent('1');
  });

  it('does not show changes from another cell', async () => {
    renderMarker(<PlanReleaseChangeMarker date="2026-04-13" position="Spät" />);

    await waitFor(() => { expect(getStatusMock).toHaveBeenCalled(); });
    expect(screen.queryByRole('button', { name: /Planänderungen/ })).not.toBeInTheDocument();
  });
});
