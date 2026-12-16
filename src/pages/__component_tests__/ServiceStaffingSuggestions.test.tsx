/**
 * Dienstbesetzung — offene Dienstwünsche als Vorschlag in der Dienstzelle.
 *
 * Dieselben Regeln wie im Wochenplan und im Mitarbeiterplan (siehe
 * `components/schedule/wishSuggestions`): nur positive Dienstwünsche im Status
 * vermerkt/ausstehend, nur wenn die Zelle leer ist oder Mehrfachbesetzung
 * erlaubt, und nie für jemanden, der an dem Tag schon etwas hat.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createAuthHandlers,
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';
import ServiceStaffing from '@/pages/ServiceStaffing';

const ADMIN_USER = {
  id: 'user-admin',
  email: 'admin@test.local',
  role: 'admin',
  must_change_password: false,
};

/** The month the page opens on, so the columns are predictable. */
const TODAY = new Date();
const TODAY_STR = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}-${String(TODAY.getDate()).padStart(2, '0')}`;

function createEntities() {
  return {
    Doctor: [
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1.0, order: 1 },
      { id: 'doc-2', name: 'Dr. Ben Braun', initials: 'BB', active: true, role: 'Facharzt', fte: 1.0, order: 2 },
    ],
    Workplace: [
      {
        id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1,
        canWrite: true, active_days: [0, 1, 2, 3, 4, 5, 6], allows_multiple: false,
      },
    ],
    ShiftEntry: [],
    WorkplaceTimeslot: [],
    SystemSetting: [],
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: [],
    ScheduleNote: [],
    ScheduleBlock: [],
    Qualification: [],
    DoctorQualification: [],
    WorkplaceQualification: [],
    TeamRole: [
      { id: 'tr-1', name: 'Facharzt', priority: 1 },
    ],
    Holiday: [],
    StaffPlanCellNote: [],
  };
}

/** Antwort von `GET /api/absence-requests`, steuerbar je Test. */
let absenceRequestsResponse: unknown[] = [];

const catchAllGet = createRouteHandler('get', '*/api/*', (request: { request: Request }) => {
  if (request.request.url.includes('/api/absence-requests')) {
    return Response.json({ requests: absenceRequestsResponse });
  }
  return Response.json([]);
});
const catchAllPatch = createRouteHandler('patch', '*/api/*', () => Response.json({ success: true }));

function renderPage(entities: Record<string, unknown>) {
  localStorage.setItem('radioplan_jwt_token', 'stored-test-token');
  server.use(
    ...createDbHandlers({ entities }),
    ...createAuthHandlers({ user: ADMIN_USER }),
    createRouteHandler('get', '*/api/auth/my-groups', () => Response.json({ groups: [] })),
    createRouteHandler('post', '*/api/auth/presence', () => Response.json({ success: true })),
    catchAllGet,
    // PATCH /api/auth/me returns the full updated user in the real app.
    createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
      const body = (await request.json()) as { data?: Record<string, unknown> };
      return Response.json({ ...ADMIN_USER, ...(body.data ?? {}) });
    }),
    catchAllPatch,
  );
  return renderWithProviders(<ServiceStaffing />, {
    route: '/service-staffing',
    withAuthProvider: true,
    withToaster: true,
  });
}

describe('ServiceStaffing — Dienstwünsche als Vorschläge', () => {
  beforeEach(() => {
    server.resetHandlers();
    localStorage.clear();
    absenceRequestsResponse = [];
  });

  it('shows no suggestion while the switch is off', async () => {
    const entities = { ...createEntities(), WishRequest: [] };
    renderPage(entities);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    expect(screen.queryByTestId(/^service-staffing-wish-suggestion-/)).not.toBeInTheDocument();
  });

  it('shows the wanted employee in the free Dienst cell once switched on', async () => {
    const entities = {
      ...createEntities(),
      WishRequest: [{
        id: 'wish-1', doctor_id: 'doc-2', date: TODAY_STR, type: 'service',
        position: 'Notaufnahme', status: 'noted', priority: 'medium',
      }],
    };
    const user = userEvent.setup();
    renderPage(entities);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await user.click(screen.getByTestId('service-staffing-view-settings'));
    await user.click(await screen.findByTestId('service-staffing-show-wish-suggestions'));

    const chip = await screen.findByTestId('service-staffing-wish-suggestion-wish-1');
    expect(within(chip).getByText('Dr. Ben Braun')).toBeInTheDocument();
  });

  it('keeps the suggestion out of a cell that is taken and cannot hold more', async () => {
    const entities = {
      ...createEntities(),
      ShiftEntry: [
        { id: 'shift-1', date: TODAY_STR, position: 'Notaufnahme', doctor_id: 'doc-1' },
      ],
      WishRequest: [{
        id: 'wish-2', doctor_id: 'doc-2', date: TODAY_STR, type: 'service',
        position: 'Notaufnahme', status: 'noted', priority: 'medium',
      }],
    };
    const user = userEvent.setup();
    renderPage(entities);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await user.click(screen.getByTestId('service-staffing-view-settings'));
    await user.click(await screen.findByTestId('service-staffing-show-wish-suggestions'));

    // The Dienst allows one person and doc-1 holds it.
    await waitFor(() => {
      expect(screen.queryByTestId('service-staffing-wish-suggestion-wish-2')).not.toBeInTheDocument();
    });
  });

  /**
   * Ein offener Abwesenheitswunsch wird hier **nicht** als Vorschlag in die
   * Zelle gelegt: die Person bleibt im Personen-Picker auswählbar, ihre Zeile
   * trägt dort nur einen Vermerk (Text "Urlaub beantragt", geprüft in
   * `absenceSuggestions.test.ts`). Ob sie eingeteilt wird, entscheidet der
   * Planer — das lehnt den Antrag nicht ab.
   */
  it('does not turn an open absence request into a cell suggestion', async () => {
    absenceRequestsResponse = [{
      id: 'ar-1',
      source_tenant_doctor_id: 'doc-2',
      date: TODAY_STR,
      position: 'Urlaub',
      status: 'pending',
    }];
    const entities = { ...createEntities(), WishRequest: [] };
    const user = userEvent.setup();
    renderPage(entities);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await user.click(screen.getByTestId('service-staffing-view-settings'));
    await user.click(await screen.findByTestId('service-staffing-show-wish-suggestions'));

    expect(screen.queryByTestId(/^service-staffing-absence-suggestion-/)).not.toBeInTheDocument();
    expect(screen.queryByTestId(/^service-staffing-wish-suggestion-/)).not.toBeInTheDocument();
    // Das Anzeigen allein entscheidet nichts.
    expect(screen.queryByTestId('wish-suggestion-dialog')).not.toBeInTheDocument();
  });
});
