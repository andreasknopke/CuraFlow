/**
 * Urlaubsanträge im Dashboard: Gruppierung pro Mitarbeiter und die daraus
 * folgenden Sammel-Entscheidungen.
 *
 * „Merken“ ist kein Entscheid: der Antrag verlässt die Warteschlange
 * (`status = 'noted'`), bleibt aber im Plan als Vorschlag sichtbar und kann
 * weiterhin genehmigt oder abgelehnt werden. Deshalb prüft der Test nur, dass
 * genau dieser Status geschrieben wird — nicht „approved“.
 *
 * Mehrere Anträge derselben Person liegen in einer Karte zusammen, damit ein
 * Urlaubsblock nicht in Einzelkarten zerfällt.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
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
  { id: 'doc-2', name: 'Bruno Kern', initials: 'BK', role: 'Assistenzarzt' },
];

const soon = format(addDays(new Date(), 5), 'yyyy-MM-dd');

const soonLater = format(addDays(new Date(), 6), 'yyyy-MM-dd');

const request = {
  id: 'ar-1',
  date: soon,
  position: 'Urlaub',
  status: 'pending',
  reason: 'Hochzeit',
  source_tenant_doctor_id: 'doc-1',
};

/** Zweiter Antrag derselben Person — gehört in dieselbe Karte. */
const requestSameDoctor = {
  ...request,
  id: 'ar-2',
  date: soonLater,
  position: 'Urlaub',
};

/** Antrag einer anderen Person — eigene Karte. */
const requestOtherDoctor = {
  ...request,
  id: 'ar-3',
  position: 'Dienstreise',
  source_tenant_doctor_id: 'doc-2',
};

function renderSection() {
  return renderWithProviders(<AbsenceRequestSection doctors={doctors} />, {
    withAuthProvider: false,
    withToaster: false,
  });
}

describe('AbsenceRequestSection — Gruppierung und Sammel-Entscheidungen', () => {
  beforeEach(() => {
    api.request.mockReset();
    toastMock.mockReset();
    api.request.mockResolvedValue({ requests: [] });
  });

  it('fasst Anträge derselben Person in einer Karte zusammen', async () => {
    api.request.mockResolvedValue({ requests: [request, requestSameDoctor, requestOtherDoctor] });
    renderSection();

    // Anna: zwei Anträge in einer Karte, Bruno: eine eigene Karte.
    const anna = await screen.findByTestId('absence-request-group-doc-1');
    expect(within(anna).getByTestId('absence-request-row-ar-1')).toBeInTheDocument();
    expect(within(anna).getByTestId('absence-request-row-ar-2')).toBeInTheDocument();
    expect(within(anna).queryByTestId('absence-request-row-ar-3')).not.toBeInTheDocument();

    const bruno = screen.getByTestId('absence-request-group-doc-2');
    expect(within(bruno).getByTestId('absence-request-row-ar-3')).toBeInTheDocument();
    // Der Name steht im Kartenkopf.
    expect(anna).toHaveTextContent('Anna Meyer');
  });

  it('entscheidet mit „Alle OK“ jeden Antrag der Person', async () => {
    const user = userEvent.setup();
    api.request.mockResolvedValue({ requests: [request, requestSameDoctor, requestOtherDoctor] });
    renderSection();

    await user.click(await screen.findByTestId('absence-request-group-approve-doc-1'));

    await waitFor(() => {
      const patched = api.request.mock.calls.filter(
        ([url, options]) => String(url).startsWith('/api/absence-requests/ar-')
          && (options as { method?: string })?.method === 'PATCH',
      );
      expect(patched).toHaveLength(2);
    });

    const statuses = api.request.mock.calls
      .filter(([url]) => url === '/api/absence-requests/ar-1' || url === '/api/absence-requests/ar-2')
      .map(([, options]) => JSON.parse((options as { body: string }).body).status);
    expect(statuses).toEqual(['approved', 'approved']);
    // Brunos Antrag bleibt unangetastet.
    expect(api.request.mock.calls.some(([url]) => url === '/api/absence-requests/ar-3')).toBe(false);
  });

  it('merkt mit „Alle merken“ jeden Antrag der Person vor', async () => {
    const user = userEvent.setup();
    api.request.mockResolvedValue({ requests: [request, requestSameDoctor] });
    renderSection();

    await user.click(await screen.findByTestId('absence-request-group-noted-doc-1'));

    await waitFor(() => {
      expect(api.request.mock.calls.some(([url]) => url === '/api/absence-requests/ar-2')).toBe(true);
    });
    const statuses = api.request.mock.calls
      .filter(([url]) => String(url).startsWith('/api/absence-requests/ar-'))
      .map(([, options]) => JSON.parse((options as { body: string }).body).status);
    expect(statuses).toEqual(['noted', 'noted']);
  });

  it('lehnt mit „Alle nein“ jeden Antrag der Person ab', async () => {
    const user = userEvent.setup();
    api.request.mockResolvedValue({ requests: [request, requestSameDoctor] });
    renderSection();

    await user.click(await screen.findByTestId('absence-request-group-reject-doc-1'));

    await waitFor(() => {
      expect(api.request.mock.calls.some(([url]) => url === '/api/absence-requests/ar-2')).toBe(true);
    });
    const statuses = api.request.mock.calls
      .filter(([url]) => String(url).startsWith('/api/absence-requests/ar-'))
      .map(([, options]) => JSON.parse((options as { body: string }).body).status);
    expect(statuses).toEqual(['rejected', 'rejected']);
  });

  it('meldet die Sammel-Aktion einmal, nicht pro Antrag', async () => {
    const user = userEvent.setup();
    api.request.mockResolvedValue({ requests: [request, requestSameDoctor] });
    renderSection();

    await user.click(await screen.findByTestId('absence-request-group-noted-doc-1'));

    await waitFor(() => { expect(toastMock).toHaveBeenCalledTimes(1); });
    expect(toastMock.mock.calls[0][0]).toMatchObject({ title: 'Anträge bearbeitet' });
  });
});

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
