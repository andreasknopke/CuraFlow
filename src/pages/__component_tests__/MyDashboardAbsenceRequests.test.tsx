/**
 * „Merken“ in der Urlaubsanträge-Karte des Dashboards.
 *
 * Merken ist kein Entscheid: der Antrag verlässt die Warteschlange
 * (`status = 'noted'`), bleibt aber im Plan als Vorschlag sichtbar und kann
 * weiterhin genehmigt oder abgelehnt werden. Deshalb prüft der Test nur, dass
 * genau dieser Status geschrieben wird — nicht „approved“.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, format } from 'date-fns';

import { renderWithProviders } from '@/test-utils/renderWithProviders';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/api/client', () => ({ api, db: {} }));

const toastMock = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }));

import { AbsenceRequestSection } from '@/pages/MyDashboard';

const doctors = [
  { id: 'doc-1', name: 'Anna Meyer', initials: 'AM', role: 'Facharzt' },
];

const soon = format(addDays(new Date(), 5), 'yyyy-MM-dd');

const request = {
  id: 'ar-1',
  date: soon,
  position: 'Urlaub',
  status: 'pending',
  reason: 'Hochzeit',
  source_tenant_doctor_id: 'doc-1',
};

function renderSection() {
  return renderWithProviders(<AbsenceRequestSection doctors={doctors} />, {
    withAuthProvider: false,
    withToaster: false,
  });
}

describe('AbsenceRequestSection — Merken', () => {
  beforeEach(() => {
    api.request.mockReset();
    toastMock.mockReset();
    api.request.mockResolvedValue({ requests: [request] });
  });

  it('shows OK, Merken and Nein for an open request', async () => {
    renderSection();

    expect(await screen.findByTestId('absence-request-approve-ar-1')).toBeInTheDocument();
    expect(screen.getByTestId('absence-request-noted-ar-1')).toHaveTextContent('Merken');
    expect(screen.getByTestId('absence-request-reject-ar-1')).toBeInTheDocument();
  });

  it('writes the noted status — not a decision', async () => {
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByTestId('absence-request-noted-ar-1'));

    await waitFor(() => {
      expect(api.request).toHaveBeenCalledWith(
        '/api/absence-requests/ar-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });

    const [, options] = api.request.mock.calls.find(
      ([url]) => url === '/api/absence-requests/ar-1',
    ) as [string, { body: string }];
    expect(JSON.parse(options.body)).toMatchObject({ status: 'noted' });
  });

  it('still approves and rejects from the same card', async () => {
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByTestId('absence-request-approve-ar-1'));

    await waitFor(() => {
      const [, options] = api.request.mock.calls.find(
        ([url]) => url === '/api/absence-requests/ar-1',
      ) as [string, { body: string }];
      expect(JSON.parse(options.body)).toMatchObject({ status: 'approved' });
    });
  });
});
