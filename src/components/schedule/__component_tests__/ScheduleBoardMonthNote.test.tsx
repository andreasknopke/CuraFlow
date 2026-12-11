/**
 * „Sonstiges“ im Wochenplan — Notiz in der Monatsansicht.
 *
 * In Woche und Tag ist das ein Textfeld in der Zelle. Eine Monatsspalte ist
 * dafür zu schmal (rund 44 px), weshalb die Zelle dort früher read-only war —
 * Eintragen ging im Monat also gar nicht. Jetzt öffnet das Symbol den
 * Vermerk-Dialog für genau diesen Tag.
 *
 * Die Auth ist hier gemockt: In den großen Render-Tests lädt der echte
 * AuthProvider das Konto nicht zuverlässig, dann ist das Board read-only und
 * der Klick landet auf der nicht interaktiven Variante.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isReadOnly: false,
    user: { id: 'user-admin', email: 'admin@test.local', role: 'admin', must_change_password: false },
    can: () => true,
    updateMe: vi.fn(() => Promise.resolve(null)),
  }),
}));

import ScheduleBoard from '@/components/schedule/ScheduleBoard';

const FOCUS_DATE = '2026-07-06'; // Montag

/** Minimaler Seed: nur die „Sonstiges“-Zeile ist relevant. */
function createEntities(notes: unknown[] = []) {
  return {
    Doctor: [],
    Workplace: [],
    WorkplaceTimeslot: [],
    ShiftEntry: [],
    SystemSetting: [],
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: [],
    ScheduleNote: notes,
    ScheduleBlock: [],
    Qualification: [],
    DoctorQualification: [],
    WorkplaceQualification: [],
    TeamRole: [],
    Holiday: [],
  };
}

const catchAllGet = createRouteHandler('get', '*/api/*', () => Response.json([]));
const catchAllPatch = createRouteHandler('patch', '*/api/*', () => Response.json({ success: true }));
const catchAllPost = createRouteHandler('post', '*/api/*', () => Response.json({ success: true }));

function renderMonthBoard(notes: unknown[] = []) {
  localStorage.setItem('radioplan_jwt_token', 'stored-test-token');
  server.use(
    ...createDbHandlers({ entities: createEntities(notes) }),
    createRouteHandler('get', '*/api/auth/my-groups', () => Response.json({ groups: [] })),
    catchAllGet,
    catchAllPatch,
    catchAllPost,
  );
  return renderWithProviders(<ScheduleBoard />, {
    route: `/schedule?view=month&date=${FOCUS_DATE}`,
    withAuthProvider: false,
    withToaster: true,
  });
}

describe('Wochenplan — Sonstiges-Notiz im Monat', () => {
  beforeEach(() => {
    server.resetHandlers();
    sessionStorage.clear();
  });

  it('offers a note button instead of the old read-only cell', async () => {
    renderMonthBoard();

    const cell = await screen.findByTestId(`schedule-sonstiges-note-${FOCUS_DATE}`);
    expect(cell.tagName).toBe('BUTTON');
  });

  it('opens the editor and stores the text it saves', async () => {
    const user = userEvent.setup();
    renderMonthBoard();

    await user.click(await screen.findByTestId(`schedule-sonstiges-note-${FOCUS_DATE}`));

    const dialog = await screen.findByTestId('staff-plan-note-dialog');
    expect(within(dialog).getByText('Vermerk')).toBeInTheDocument();

    await user.type(screen.getByTestId('staff-plan-note-input'), 'Kongress');
    await user.click(screen.getByTestId('staff-plan-note-save'));

    // Der Dialog schließt und die Zelle trägt den Text danach als Hover — die
    // Notiz wurde also wirklich gespeichert, nicht nur getippt.
    await waitFor(() => {
      expect(screen.queryByTestId('staff-plan-note-dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByTestId(`schedule-sonstiges-note-${FOCUS_DATE}`).getAttribute('title'))
        .toBe('Kongress');
    });
  });

  it('opens an existing note prefilled', async () => {
    const user = userEvent.setup();
    renderMonthBoard([
      { id: 'note-1', date: FOCUS_DATE, position: 'Sonstiges', content: 'Kongress' },
    ]);

    await user.click(await screen.findByTestId(`schedule-sonstiges-note-${FOCUS_DATE}`));

    const input = await screen.findByTestId('staff-plan-note-input');
    expect(input).toHaveValue('Kongress');
    // Eine vorhandene Notiz lässt sich auch entfernen.
    expect(screen.getByTestId('staff-plan-note-delete')).toBeInTheDocument();
  });
});
