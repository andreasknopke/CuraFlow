/**
 * Dienstbesetzung — farbliche Wunsch-Einordnung im Personen-Dropdown.
 *
 * Wer genau diesen Dienst wünscht, erscheint grün markiert oben; wer den
 * Dienst ausdrücklich vermeiden will ("kein Dienst"), rot markiert unten.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { endOfMonth, format, startOfMonth } from 'date-fns';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createAuthHandlers,
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';
import ServiceStaffing from '@/pages/ServiceStaffing';

vi.mock('@radix-ui/react-dropdown-menu', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    Portal: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  };
});

const ADMIN_USER = {
  id: 'user-admin',
  email: 'admin@test.local',
  role: 'admin',
  must_change_password: false,
};

type TestUser = typeof ADMIN_USER & {
  permissions?: { can_release_plans?: boolean };
};

const TODAY = new Date();
const TODAY_STR = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}-${String(TODAY.getDate()).padStart(2, '0')}`;

function createEntities() {
  return {
    Doctor: [
      // Alphabetisch käme Adler (doc-1) vor Braun (doc-2).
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
    TeamRole: [{ id: 'tr-1', name: 'Facharzt', priority: 1 }],
    Holiday: [],
    StaffPlanCellNote: [],
  };
}

/** Alle db-Aktionen, die die Seite absetzt (für Schreib-Assertions). */
interface DbCall { action: string; table: string; id?: string; data?: Record<string, unknown> }

function renderPage(
  entities: Record<string, unknown>,
  dbCalls: DbCall[] = [],
  overrideHandlers: Array<Parameters<typeof server.use>[number]> = [],
  user: TestUser = ADMIN_USER,
) {
  localStorage.setItem('radioplan_jwt_token', 'stored-test-token');
  server.use(
    ...overrideHandlers,
    ...createDbHandlers({
      entities,
      onRequest: (payload: DbCall) => dbCalls.push(payload),
    }),
    ...createAuthHandlers({ user }),
    createRouteHandler('get', '*/api/auth/my-groups', () => Response.json({ groups: [] })),
    createRouteHandler('post', '*/api/auth/presence', () => Response.json({ success: true })),
    createRouteHandler('get', '*/api/*', () => Response.json([])),
    createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
      const body = await request.json() as { data?: Record<string, unknown> };
      return Response.json({ ...user, ...(body.data ?? {}) });
    }),
    createRouteHandler('patch', '*/api/*', () => Response.json({ success: true })),
  );
  return renderWithProviders(<ServiceStaffing />, {
    route: '/service-staffing',
    withAuthProvider: true,
    withToaster: true,
  });
}

describe('ServiceStaffing — Wunsch-Färbung im Personen-Dropdown', () => {
  beforeEach(() => {
    server.resetHandlers();
    localStorage.clear();
  });

  it('marks the wished employee green on top and the contradicting wish red at the bottom', async () => {
    const entities = {
      ...createEntities(),
      WishRequest: [
        {
          id: 'wish-1', doctor_id: 'doc-2', date: TODAY_STR, type: 'service',
          position: 'Notaufnahme', status: 'pending', priority: 'medium',
        },
        {
          id: 'wish-2', doctor_id: 'doc-1', date: TODAY_STR, type: 'no_service',
          position: null, status: 'pending', priority: 'medium',
        },
      ],
    };
    renderPage(entities);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    fireEvent.click(
      screen.getByTestId(`service-staffing-select-${TODAY_STR}-Notaufnahme`),
    );

    const matchOption = await screen.findByTestId('service-staffing-option-doc-2');
    const contradictOption = await screen.findByTestId('service-staffing-option-doc-1');

    expect(matchOption.className).toContain('bg-emerald-100');
    expect(contradictOption.className).toContain('bg-rose-100');

    // Wunsch schlägt Alphabet: der Treffer steht vor dem Widerspruch.
    const allOptions = screen.getAllByTestId(/^service-staffing-option-doc-/);
    const positions = allOptions.map((el) => el.getAttribute('data-testid'));
    expect(positions.indexOf('service-staffing-option-doc-2'))
      .toBeLessThan(positions.indexOf('service-staffing-option-doc-1'));
  });
});

describe('ServiceStaffing — Freigabe des aktuellen Monats', () => {
  beforeEach(() => {
    server.resetHandlers();
    localStorage.clear();
  });

  it('uses only the visible month and has no separate release period', async () => {
    const user = userEvent.setup();
    const writes: Array<Record<string, unknown>> = [];
    const monthStart = format(startOfMonth(TODAY), 'yyyy-MM-dd');
    const monthEnd = format(endOfMonth(TODAY), 'yyyy-MM-dd');
    const handlers = [
      createRouteHandler('get', '*/api/plan-release/*', async () => Response.json({
        data: { releases: [], minimumStatus: 'released', changes: [] },
      })),
      createRouteHandler('put', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
        writes.push(await request.json() as Record<string, unknown>);
        return Response.json({ data: null });
      }),
    ];
    renderPage(createEntities(), [], handlers, {
      ...ADMIN_USER,
      permissions: { can_release_plans: true },
    });

    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);
    expect(screen.queryByLabelText('Freigabezeitraum')).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Planfreigabe: Freigegeben' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Entwurf' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      planType: 'service_staffing',
      period: 'month',
      startDate: monthStart,
      endDate: monthEnd,
      status: 'draft',
    });
  });
});

describe('ServiceStaffing — Warnung bei widersprüchlicher Einteilung', () => {
  beforeEach(() => {
    server.resetHandlers();
    localStorage.clear();
  });

  const entitiesWithNoServiceWish = () => ({
    ...createEntities(),
    WishRequest: [{
      id: 'wish-1', doctor_id: 'doc-1', date: TODAY_STR, type: 'no_service',
      position: null, status: 'pending', priority: 'medium',
    }],
  });

  const openPickerAndPickDoc1 = async () => {
    fireEvent.click(
      screen.getByTestId(`service-staffing-select-${TODAY_STR}-Notaufnahme`),
    );
    fireEvent.click(await screen.findByTestId('service-staffing-option-doc-1'));
  };

  it('asks before assigning someone with an explicit "Kein Dienst" wish', async () => {
    const dbCalls: DbCall[] = [];
    renderPage(entitiesWithNoServiceWish(), dbCalls);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await openPickerAndPickDoc1();

    await screen.findByTestId('pending-wish-dialog');

    const user = userEvent.setup();
    await user.click(screen.getByTestId('pending-wish-cancel'));

    // Abbrechen schreibt weder Dienst noch Wunsch (Seed-Anlagen ausgenommen).
    await waitFor(() => expect(dbCalls.length).toBeGreaterThan(0));
    expect(dbCalls.filter(
      c => (c.action === 'create' && c.table === 'ShiftEntry')
        || (c.action === 'update' && c.table === 'WishRequest'),
    )).toEqual([]);
  });

  it('rejects the wish and writes the shift when the planner confirms', async () => {
    const dbCalls: DbCall[] = [];
    renderPage(entitiesWithNoServiceWish(), dbCalls);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await openPickerAndPickDoc1();
    await screen.findByTestId('pending-wish-dialog');

    const user = userEvent.setup();
    await user.click(screen.getByTestId('pending-wish-reject'));

    await waitFor(() => {
      const wishUpdate = dbCalls.find(
        c => c.action === 'update' && c.table === 'WishRequest' && c.id === 'wish-1',
      );
      expect(wishUpdate).toBeDefined();
      expect(wishUpdate?.data).toMatchObject({ status: 'rejected' });
      expect(dbCalls.some(
        c => c.action === 'create' && c.table === 'ShiftEntry'
          && c.data?.doctor_id === 'doc-1' && c.data?.position === 'Notaufnahme',
      )).toBe(true);
    });
  });

  it('does not ask for a wish that does not contradict this service', async () => {
    const dbCalls: DbCall[] = [];
    const entities = {
      ...createEntities(),
      WishRequest: [{
        id: 'wish-2', doctor_id: 'doc-1', date: TODAY_STR, type: 'avoid_service',
        position: 'Röntgen', status: 'pending', priority: 'medium',
      }],
    };
    renderPage(entities, dbCalls);
    await screen.findByTestId(`service-staffing-cell-${TODAY_STR}-Notaufnahme`);

    await openPickerAndPickDoc1();

    // Einteilung in Notaufnahme widerspricht dem Vermeidungswunsch nicht.
    await waitFor(() => {
      expect(dbCalls.some(
        c => c.action === 'create' && c.table === 'ShiftEntry' && c.data?.doctor_id === 'doc-1',
      )).toBe(true);
    });
    expect(screen.queryByTestId('pending-wish-dialog')).not.toBeInTheDocument();
  });
});
