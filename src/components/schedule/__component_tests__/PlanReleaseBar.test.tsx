import type { ComponentProps } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PlanReleaseBar from '../PlanReleaseBar';

const canMock = vi.hoisted(() => vi.fn());
const getStatusMock = vi.hoisted(() => vi.fn());
const saveReleaseMock = vi.hoisted(() => vi.fn());

vi.mock('@/api/client', () => ({
  api: {
    getPlanReleaseStatus: getStatusMock,
    savePlanRelease: saveReleaseMock,
  },
}));
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => ({ can: canMock }) }));

function renderBar(props: Partial<ComponentProps<typeof PlanReleaseBar>> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PlanReleaseBar planType="schedule" period="week" startDate="2026-04-13" endDate="2026-04-19" {...props} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  canMock.mockReturnValue(false);
  getStatusMock.mockResolvedValue({
    releases: [{ id: 'release-1', plan_type: 'schedule', period: 'week', start_date: '2026-04-13', end_date: '2026-04-19', status: 'released' }],
    minimumStatus: 'review',
    changes: [{ id: 'change-1', plan_type: 'schedule', shift_id: 'shift-1', doctor_id: 'doctor-1', doctor_name: 'Dr. Beispiel', position: 'Früh', date: '2026-04-13', action: 'updated', actor_id: 'admin-1', created_date: '2026-04-13T10:00:00.000Z' }],
  });
  saveReleaseMock.mockResolvedValue(undefined);
});

describe('PlanReleaseBar', () => {
  it('zeigt Nicht-Admins den Status als Symbol ohne Verwaltungsfelder', async () => {
    renderBar();

    const statusButton = await screen.findByRole('button', { name: 'Planfreigabe: Freigegeben' });
    expect(statusButton).toHaveAttribute('aria-disabled', 'true');
    expect(statusButton).not.toHaveTextContent('Freigegeben');
    expect(screen.queryByLabelText('Freigabestatus')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mindeststatus')).not.toBeInTheDocument();
    expect(screen.queryByText(/Änderungen nach der Freigabe/)).not.toBeInTheDocument();
  });

  it('erlaubt berechtigten Admins die Statuswahl nur nach dem Klick auf das Symbol', async () => {
    canMock.mockReturnValue(true);
    renderBar();

    expect(screen.queryByLabelText('Freigabestatus')).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Planfreigabe: Freigegeben' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Entwurf' }));
    await waitFor(() => expect(saveReleaseMock).toHaveBeenCalledWith({
      planType: 'schedule', period: 'week', startDate: '2026-04-13', endDate: '2026-04-19', status: 'draft',
    }));
  });

  it('bietet Tages-, Wochen- und Monatsfreigaben mit Navigation an', async () => {
    const onPeriodChange = vi.fn();
    const onNavigate = vi.fn();
    renderBar({ onPeriodChange, onNavigate });

    fireEvent.change(await screen.findByLabelText('Freigabezeitraum'), { target: { value: 'day' } });
    expect(onPeriodChange).toHaveBeenCalledWith('day');
    fireEvent.click(screen.getByLabelText('Nächster Freigabezeitraum'));
    expect(onNavigate).toHaveBeenCalledWith(1);
  });

  it('erkennt Freigaben auch bei ISO-Datetime-Werten aus der Datenbank', async () => {
    getStatusMock.mockResolvedValue({
      releases: [{ id: 'release-1', plan_type: 'schedule', period: 'week', start_date: '2026-04-13T00:00:00.000Z', end_date: '2026-04-19T00:00:00.000Z', status: 'draft' }],
      minimumStatus: 'review',
      changes: [],
    });
    renderBar();

    expect(await screen.findByRole('button', { name: 'Planfreigabe: Entwurf' })).toBeInTheDocument();
  });

  it('zeigt den wirksamen Status einer übergeordneten Freigabe', async () => {
    getStatusMock.mockResolvedValue({
      releases: [{ id: 'release-week', plan_type: 'schedule', period: 'week', start_date: '2026-04-01', end_date: '2026-04-30', status: 'draft' }],
      minimumStatus: 'review',
      changes: [],
    });
    renderBar({ period: 'month', startDate: '2026-04-01', endDate: '2026-04-30' });

    expect(await screen.findByRole('button', { name: 'Planfreigabe: Entwurf' })).toBeInTheDocument();
  });

  it('zeigt Fehler bei einer fehlgeschlagenen Statusänderung', async () => {
    canMock.mockReturnValue(true);
    saveReleaseMock.mockRejectedValue(new Error('network'));
    renderBar();

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Planfreigabe: Freigegeben' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Entwurf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Freigabe konnte nicht gespeichert werden');
  });
});
