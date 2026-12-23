/**
 * Pre-PR 3.0B — ScheduleBoard rendering component tests.
 *
 * These tests verify that ScheduleBoard renders correctly with seeded data,
 * switches views, displays section headers, shows qualification warnings,
 * and exposes auto-fill trigger / undo UI. They protect Phase 3 TypeScript
 * conversion (ScheduleBoard.jsx → .tsx) against rendering regressions.
 *
 * DnD interactions are NOT tested here (infeasible in happy-dom; see
 * ScheduleDragDrop.spike.test.jsx for evidence).
 *
 * Run:  npx vitest run --project component src/components/schedule/__component_tests__/ScheduleBoardRender.test.jsx
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { addDays, format, startOfWeek } from 'date-fns';
import { de } from 'date-fns/locale';

import { renderWithProviders } from '@/test-utils/renderWithProviders';
import {
  createAuthHandlers,
  createDbHandlers,
  createRouteHandler,
  server,
} from '@/test-utils/server';

// ---------------------------------------------------------------------------
// Mock Radix DropdownMenu Portal — renders content inline instead of using
// a detached DOM portal. This makes dropdown items accessible to happy-dom
// queries. The real Radix Root/Trigger/Item components remain intact so that
// asChild slot cloning and ref forwarding work correctly.
//
// Known limitation: happy-dom does not trigger Radix's pointer-event-based
// dropdown toggle when clicking the trigger. Content inside a closed dropdown
// remains hidden. Tests that need dropdown interaction verify the trigger
// element is present and functional.
// ---------------------------------------------------------------------------
vi.mock('@radix-ui/react-dropdown-menu', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...(actual as object),
    Portal: ({ children }: any) => React.createElement(React.Fragment, null, children),
  };
});

// ---------------------------------------------------------------------------
// Mock autoFillEngine so we can control what handleAutoFill produces
// ---------------------------------------------------------------------------
const autoFillMocks = vi.hoisted(() => ({
  generateSuggestions: vi.fn(),
}));

vi.mock('@/components/schedule/autoFillEngine', () => ({
  generateSuggestions: autoFillMocks.generateSuggestions,
}));

// Import ScheduleBoard AFTER the mocks are set up
import ScheduleBoard from '@/components/schedule/ScheduleBoard';

// ---------------------------------------------------------------------------
// Shared test infrastructure
// ---------------------------------------------------------------------------

const ADMIN_USER = {
  id: 'user-admin',
  email: 'admin@test.local',
  role: 'admin',
  must_change_password: false,
};

/**
 * A regular (non-admin) account that has chosen the exact time as its
 * Zeitkonten-Information. It is not linked to an employee, so only one rule
 * can be in play: the display setting itself.
 */
const VIEWER_USER = {
  id: 'user-viewer',
  email: 'viewer@test.local',
  role: 'user',
  must_change_password: false,
  // "Dienste anderer Mitarbeiter sichtbar" is granted by default, so this
  // account sees the whole team; the restricted case passes an explicit false.
  doctor_id: 'doc-1',
  schedule_time_display_mode: 'time',
};

/** Catch-all handlers for unhandled API endpoints. */
const catchAllGet = createRouteHandler('get', '*/api/*', () =>
  Response.json([])
);
const catchAllPatch = createRouteHandler('patch', '*/api/*', () =>
  Response.json({ success: true })
);

/**
 * Answers a profile PATCH with the merged admin profile, like the real route.
 * Without it the catch-all returns `{}`, the auth user loses its role and the
 * board silently falls back to read-only.
 */
function adminProfilePatch() {
  return createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
    const body = (await request.json()) as { data?: Record<string, unknown> };
    return Response.json({ ...ADMIN_USER, ...body.data });
  });
}

function seedAdminToken() {
  localStorage.setItem('radioplan_jwt_token', 'stored-test-token');
}

/** The period label the board renders for a week view anchored on `anchor`. */
function expectedWeekLabel(anchor: Date): string {
  const start = startOfWeek(anchor, { weekStartsOn: 1 });
  const end = addDays(start, 6);
  const endLabel = format(end, 'd. MMM yyyy', { locale: de });
  if (start.getFullYear() === end.getFullYear()) {
    return `${format(start, 'd. MMM', { locale: de })} - ${endLabel}`;
  }
  return `${format(start, 'd. MMM', { locale: de })} ${start.getFullYear()} - ${endLabel}`;
}

/**
 * Override the element width measured by DroppableCell (happy-dom reports 0),
 * so multi-staff cells are treated as wide enough for side-by-side name bars.
 * Returns a restore function that puts the original descriptor back.
 */
function mockCellWidth(width: number) {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() { return width; },
  });
  return () => {
    if (original) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', original);
    }
  };
}

/**
 * Mock `new Date()` (no-arg "today") to a fixed date while leaving all other
 * Date constructions (with args) and the real timers untouched. This lets us
 * assert "current week" behavior deterministically without freezing the timers
 * that `findByTestId`/`waitFor` rely on. Restored by `vi.restoreAllMocks()`.
 */
function mockToday(today: Date) {
  const RealDate = Date;
  // Cast to `typeof Date` because the constructor's overloads do not match a
  // rest-parameter signature; the body only branches on the no-arg call.
  vi.spyOn(globalThis, 'Date').mockImplementation(
    function (
      this: Date,
      ...args: [string | number | Date] | []
    ) {
      if (args.length === 0) return new RealDate(today.getTime());
      return new RealDate(...args);
    } as unknown as typeof Date
  );
}

// ---------------------------------------------------------------------------
// Seed data factories
// ---------------------------------------------------------------------------

const FOCUS_DATE = '2026-07-06'; // Monday

/** Minimal entity seed for a rendered ScheduleBoard with 4 shift chips. */
function createSeedEntities() {
  return {
    Doctor: [
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1.0 },
      { id: 'doc-2', name: 'Dr. Ben Braun', initials: 'BB', active: true, role: 'Facharzt', fte: 1.0 },
      { id: 'doc-3', name: 'Dr. Clara Chen', initials: 'CC', active: true, role: 'Assistenzarzt', fte: 0.5 },
    ],
    Workplace: [
      { id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5] },
      { id: 'wp-ct', name: 'CT', category: 'Dienste', order: 2, canWrite: true, active_days: [1, 2, 3, 4, 5] },
      { id: 'wp-mrt', name: 'MRT', category: 'Dienste', order: 3, canWrite: true, active_days: [1, 2, 3, 4, 5] },
      { id: 'wp-sonne', name: 'Sonnensaal', category: 'Dienste', order: 4, canWrite: true, active_days: [1, 2, 3, 4, 5] },
    ],
    ShiftEntry: [
      { id: 'shift-fg', date: FOCUS_DATE, position: 'Notaufnahme', doctor_id: 'doc-1', start_time: '07:00', end_time: '15:00' },
      { id: 'shift-ct', date: '2026-07-07', position: 'CT', doctor_id: 'doc-2', start_time: '08:00', end_time: '16:00' },
      { id: 'shift-mrt', date: '2026-07-08', position: 'MRT', doctor_id: 'doc-1', start_time: '08:00', end_time: '14:00' },
      { id: 'shift-sonne', date: '2026-07-09', position: 'Sonnensaal', doctor_id: 'doc-3', start_time: '07:00', end_time: '15:00' },
    ],
    WorkplaceTimeslot: [],
    SystemSetting: [],
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: [
      { id: 'cs-1', name: 'Facharzt', background_color: '#dbeafe', text_color: '#1e40af' },
      { id: 'cs-2', name: 'Assistenzarzt', background_color: '#dcfce7', text_color: '#166534' },
    ],
    ScheduleNote: [],
    ScheduleBlock: [],
    Qualification: [],
    DoctorQualification: [],
    WorkplaceQualification: [],
    TeamRole: [
      { id: 'tr-1', name: 'Facharzt', priority: 1 },
      { id: 'tr-2', name: 'Assistenzarzt', priority: 2 },
    ],
    Holiday: [],
  };
}

/**
 * Seed with one workplace that has a single Zeitfenster, so the shift carries a
 * `timeslot_id` and the "Zeitfenster" display mode has a name to show.
 */
function createSeedWithTimeslot() {
  const entities = createSeedEntities();

  return {
    ...entities,
    Workplace: [
      { id: 'wp-ct', name: 'CT', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5], timeslots_enabled: true },
    ],
    WorkplaceTimeslot: [
      { id: 'ts-frueh', workplace_id: 'wp-ct', label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 1 },
    ],
    ShiftEntry: [
      { id: 'shift-ts', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-1', timeslot_id: 'ts-frueh' },
    ],
  };
}

/**
 * One Dienst holding two employees, both with a Zeitfenster. The entries are
 * stored in reverse (Spät first), so only the start time can order them.
 */
function createSeedWithMultipleStaffInOneCell() {
  const entities = createSeedEntities();

  return {
    ...entities,
    Workplace: [
      { id: 'wp-ct', name: 'CT', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5], allows_multiple: true, timeslots_enabled: true },
    ],
    WorkplaceTimeslot: [
      { id: 'ts-frueh', workplace_id: 'wp-ct', label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 1 },
      { id: 'ts-spaet', workplace_id: 'wp-ct', label: 'Spät', start_time: '13:00:00', end_time: '21:00:00', order: 2 },
    ],
    ShiftEntry: [
      { id: 'shift-spaet', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-2', timeslot_id: 'ts-spaet', order: 0 },
      { id: 'shift-frueh', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-1', timeslot_id: 'ts-frueh', order: 1 },
    ],
  };
}

/**
 * Render ScheduleBoard with standard seed data and MSW handlers.
 * Returns the renderWithProviders result.
 */
function renderBoard(overrides = {}) {
  const entities = (overrides as any).entities ?? createSeedEntities();
  const route = (overrides as any).route ?? `/schedule?view=week&date=${FOCUS_DATE}`;
  const extraGetHandlers: any[] = (overrides as any).extraGetHandlers ?? [];
  const overrideGetHandlers: any[] = (overrides as any).overrideGetHandlers ?? [];
  const extraPatchHandlers: any[] = (overrides as any).extraPatchHandlers ?? [];
  const user = (overrides as any).user ?? ADMIN_USER;
  const onRequest = (overrides as any).onRequest;

  server.use(
    ...overrideGetHandlers,
    ...createDbHandlers({ entities, onRequest }),
    ...createAuthHandlers({ user }),
    createRouteHandler('get', '*/api/auth/my-groups', () =>
      Response.json({ groups: [] })
    ),
    createRouteHandler('post', '*/api/auth/presence', () =>
      Response.json({ success: true })
    ),
    ...extraGetHandlers,
    catchAllGet,
    ...extraPatchHandlers,
    // PATCH /api/auth/me returns the updated full user in the real app; the
    // generic catch-all would return `{ success: true }` and wipe the role.
    createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
      const body = (await request.json()) as { data?: Record<string, unknown> };
      return Response.json({ ...(user as Record<string, unknown>), ...(body.data ?? {}) });
    }),
    catchAllPatch
  );

  return renderWithProviders(<ScheduleBoard />, {
    route,
    withAuthProvider: true,
    withToaster: true,
  });
}

/**
 * Seed with a qualification mismatch so DraggableShift renders a warning icon.
 *
 * Workplace "CT" requires qualification "Radiologie" (is_mandatory=true).
 * doc-1 (Anna Adler) does NOT hold "Radiologie" → should show unqualified warning.
 */
function createSeedWithQualificationWarning() {
  return {
    Doctor: [
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1.0 },
    ],
    Workplace: [
      { id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5] },
      { id: 'wp-ct', name: 'CT', category: 'Dienste', order: 2, canWrite: true, active_days: [1, 2, 3, 4, 5] },
    ],
    ShiftEntry: [
      { id: 'shift-ct', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-1', start_time: '08:00', end_time: '16:00' },
    ],
    WorkplaceTimeslot: [],
    SystemSetting: [],
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: [
      { id: 'cs-1', name: 'Facharzt', background_color: '#dbeafe', text_color: '#1e40af' },
    ],
    ScheduleNote: [],
    ScheduleBlock: [],
    Qualification: [
      { id: 'qual-rad', name: 'Radiologie', short_label: 'RAD', is_active: true },
    ],
    DoctorQualification: [],
    WorkplaceQualification: [
      { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
    ],
    TeamRole: [
      { id: 'tr-1', name: 'Facharzt', priority: 1 },
    ],
    Holiday: [],
  };
}

/**
 * Seed with a qualified + unqualified colleague on the same day/workplace
 * (Mehrfachbesetzung) so the training-mode suppression of the warning icon
 * can be tested.
 *
 * Workplace "CT" requires "Radiologie" (is_mandatory=true).
 * doc-1 (Anna Adler) holds "Radiologie", doc-2 (Ben Braun) does not.
 */
function createSeedWithTrainingModePair() {
  return {
    Doctor: [
      { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', active: true, role: 'Facharzt', fte: 1.0 },
      { id: 'doc-2', name: 'Dr. Ben Braun', initials: 'BB', active: true, role: 'Assistenzarzt', fte: 1.0 },
    ],
    Workplace: [
      { id: 'wp-na', name: 'Notaufnahme', category: 'Dienste', order: 1, canWrite: true, active_days: [1, 2, 3, 4, 5] },
      { id: 'wp-ct', name: 'CT', category: 'Dienste', order: 2, canWrite: true, active_days: [1, 2, 3, 4, 5], allows_multiple: true },
    ],
    ShiftEntry: [
      { id: 'shift-ct-qual', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-1', start_time: '08:00', end_time: '16:00' },
      { id: 'shift-ct-unqual', date: FOCUS_DATE, position: 'CT', doctor_id: 'doc-2', start_time: '08:00', end_time: '16:00' },
    ],
    WorkplaceTimeslot: [],
    SystemSetting: [] as Array<{ key: string; value?: string | null }>,
    StaffingPlanEntry: [],
    WishRequest: [],
    TrainingRotation: [],
    ColorSetting: [
      { id: 'cs-1', name: 'Facharzt', background_color: '#dbeafe', text_color: '#1e40af' },
      { id: 'cs-2', name: 'Assistenzarzt', background_color: '#dcfce7', text_color: '#166534' },
    ],
    ScheduleNote: [],
    ScheduleBlock: [],
    Qualification: [
      { id: 'qual-rad', name: 'Radiologie', short_label: 'RAD', is_active: true },
    ],
    DoctorQualification: [
      { id: 'dq-1', doctor_id: 'doc-1', qualification_id: 'qual-rad' },
    ],
    WorkplaceQualification: [
      { id: 'wq-1', workplace_id: 'wp-ct', qualification_id: 'qual-rad', is_mandatory: true, is_excluded: false },
    ],
    TeamRole: [
      { id: 'tr-1', name: 'Facharzt', priority: 1 },
      { id: 'tr-2', name: 'Assistenzarzt', priority: 2 },
    ],
    Holiday: [],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('ScheduleBoard rendering (Pre-PR 3.0B)', () => {
  beforeEach(() => {
    seedAdminToken();
    autoFillMocks.generateSuggestions.mockReturnValue([]);
    // The visible period is session-scoped: start every test from a fresh session.
    sessionStorage.clear();
    server.resetHandlers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ---- 1. Seeded data rendering: shift chips visible ----

  // ---- Session-scoped period (new session → today) ----

  it('opens on the current week in a fresh session', async () => {
    renderBoard({ route: '/schedule' });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-current-period')).toHaveTextContent(
      expectedWeekLabel(new Date()),
    );
  });

  it('keeps the chosen period within the session (reload/navigation)', async () => {
    sessionStorage.setItem('curaflow_schedule_anchor', '2026-07-06');

    renderBoard({ route: '/schedule' });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-current-period')).toHaveTextContent(
      expectedWeekLabel(new Date(2026, 6, 6)),
    );
  });

  it('ignores a period stored on the account by an earlier session', async () => {
    // Accounts that used the board before this change still carry an `anchor`.
    // The view mode is still adopted (it is a real preference); the period must
    // fall back to today instead of jumping to the stored week.
    renderBoard({
      route: '/schedule',
      user: {
        ...ADMIN_USER,
        view_preferences: { schedule: { viewMode: 'month', anchor: '2026-07-06', sectionTab: 'main' } },
      },
    });

    await screen.findByTestId('schedule-toolbar');

    // Waiting for the adopted view mode proves hydration has completed, so the
    // period assertion below is not simply reading the pre-hydration default.
    await waitFor(() => {
      expect(screen.getByTestId('schedule-view-month')).toHaveAttribute('data-state', 'active');
    });
    expect(screen.getByTestId('schedule-current-period')).toHaveTextContent(
      format(new Date(), 'MMMM yyyy', { locale: de }),
    );
  });

  it('lets an explicit deep link win over the session period', async () => {
    sessionStorage.setItem('curaflow_schedule_anchor', '2026-07-06');

    renderBoard({ route: `/schedule?view=week&date=${FOCUS_DATE}` });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-current-period')).toHaveTextContent(
      expectedWeekLabel(new Date(2026, 6, 6)),
    );
  });

  it('remembers the period it lands on for the rest of the session', async () => {
    renderBoard({ route: '/schedule' });

    await screen.findByTestId('schedule-toolbar');
    // The anchor is the day the board landed on; each view derives its own window
    // from it, so it is not snapped to the start of the week.
    expect(sessionStorage.getItem('curaflow_schedule_anchor')).toBe(
      format(new Date(), 'yyyy-MM-dd'),
    );
  });

  it('renders shift chips matching seeded shift data', async () => {
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // Verify all 4 seeded shifts appear as chips
    expect(await screen.findByTestId('schedule-shift-shift-fg')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-shift-ct')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-shift-mrt')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-shift-sonne')).toBeInTheDocument();
  });

  it('names the Dienst, its Zeitfenster and the time on hover', async () => {
    renderBoard({ entities: createSeedWithTimeslot() });

    const chip = await screen.findByTestId('schedule-shift-shift-ts');
    // The row header already names the Dienst, so the hover carries the
    // Kürzel, the Zeitfenster and the working time.
    await waitFor(() => {
      expect(chip.getAttribute('title')).toContain('CT · Früh · 7-15');
    });
  });

  it('orders the staff of one Dienst by shift start, not by insertion', async () => {
    const { container } = renderBoard({ entities: createSeedWithMultipleStaffInOneCell() });

    await screen.findByTestId('schedule-shift-shift-frueh');
    await screen.findByTestId('schedule-shift-shift-spaet');

    const order = Array.from(container.querySelectorAll('[data-testid^="schedule-shift-shift-"]'))
      .map((element) => element.getAttribute('data-testid'));

    expect(order).toEqual(['schedule-shift-shift-frueh', 'schedule-shift-shift-spaet']);
  });

  it('shows the chosen time for every employee in a read-only session', async () => {
    // The Zeitkonten-Information is a view preference, not a write permission:
    // a regular account must see the same detail as an admin.
    renderBoard({ user: VIEWER_USER });

    const chip = await screen.findByTestId('schedule-shift-shift-fg');
    // The chip first renders with the pre-load default (name); the chosen
    // time appears once the profile arrives, so wait for the re-render.
    await waitFor(() => { expect(chip).toHaveTextContent('7-15'); });
  });

  it('shows the whole team to a regular user by default', async () => {
    renderBoard({ user: VIEWER_USER });

    expect(await screen.findByTestId('schedule-shift-shift-ct')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-shift-sonne')).toBeInTheDocument();
    expect(screen.getAllByText('Dr. Ben Braun').length).toBeGreaterThan(0);
  });

  it('limits a regular user to their own schedule once the right is revoked', async () => {
    renderBoard({
      user: {
        ...VIEWER_USER,
        permissions: { can_view_other_schedules: false },
      },
    });

    expect(await screen.findByTestId('schedule-shift-shift-fg')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-shift-mrt')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByTestId('schedule-shift-shift-ct')).not.toBeInTheDocument();
      expect(screen.queryByTestId('schedule-shift-shift-sonne')).not.toBeInTheDocument();
    });
    // Colleague rows are not rendered at all.
    expect(screen.queryByText('Dr. Ben Braun')).not.toBeInTheDocument();
    expect(screen.queryByText('Dr. Clara Chen')).not.toBeInTheDocument();
  });

  it('shows the Zeitfenster name when that information is chosen', async () => {
    const profile = { ...ADMIN_USER, schedule_time_display_mode: 'timeslot' };

    renderBoard({
      entities: createSeedWithTimeslot(),
      user: profile,
      // `/api/auth/me` answers with the full updated profile, like the real
      // route. A stray write-back would therefore land in the visible state.
      extraPatchHandlers: [
        createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
          const body = (await request.json()) as { data?: Record<string, unknown> };
          return Response.json({ ...profile, ...body.data });
        }),
      ],
    });

    const chip = await screen.findByTestId('schedule-shift-shift-ts');
    await waitFor(() => { expect(chip).toHaveTextContent('Früh'); });
  });

  it('does not overwrite the stored time display when the board loads', async () => {
    // The board starts on the pre-load default ("Aus") before the profile
    // arrives; a write-back effect used to PATCH that default over the stored
    // value, so the setting appeared to reset itself on every reload.
    const patched: Array<Record<string, unknown>> = [];

    renderBoard({
      user: { ...ADMIN_USER, schedule_time_display_mode: 'timeslot' },
      extraPatchHandlers: [
        createRouteHandler('patch', '*/api/auth/me', async ({ request }: { request: Request }) => {
          const body = (await request.json()) as { data?: Record<string, unknown> };
          if (body.data) patched.push(body.data);
          return Response.json({});

          }),
      ],
    });

    await screen.findByTestId('schedule-toolbar');
    await waitFor(() => {
      expect(patched.some((entry) => 'schedule_time_display_mode' in entry)).toBe(false);
    });
  });

  // ---- 2. Qualification warning icon ----

  it('shows qualification warning icon on unqualified shift', async () => {
    renderBoard({ entities: createSeedWithQualificationWarning() });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The CT shift should have a qualification warning because doc-1 lacks "Radiologie"
    expect(await screen.findByTestId('schedule-shift-qualification-warning-shift-ct')).toBeInTheDocument();
  });

  it('hides qualification warning for unqualified additional staff in training mode when a qualified colleague is assigned', async () => {
    renderBoard({ entities: createSeedWithTrainingModePair() });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // Training mode is active by default. doc-2 lacks "Radiologie", but doc-1
    // (qualified) is assigned on the same day/workplace → no warning icons.
    await waitFor(() => {
      expect(screen.queryByTestId('schedule-shift-qualification-warning-shift-ct-unqual')).not.toBeInTheDocument();
      expect(screen.queryByTestId('schedule-shift-qualification-warning-shift-ct-qual')).not.toBeInTheDocument();
    });
  });

  it('shows qualification warnings when no qualified colleague is assigned in training mode', async () => {
    const entities = createSeedWithTrainingModePair();
    // Neither doctor holds "Radiologie" → no qualified colleague → warn.
    entities.DoctorQualification = [];
    renderBoard({ entities });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    expect(await screen.findByTestId('schedule-shift-qualification-warning-shift-ct-qual')).toBeInTheDocument();
    expect(await screen.findByTestId('schedule-shift-qualification-warning-shift-ct-unqual')).toBeInTheDocument();
  });

  it('shows qualification warning for unqualified additional staff when training mode is disabled', async () => {
    const entities = createSeedWithTrainingModePair();
    entities.SystemSetting = [{ key: 'qualification_training_mode', value: 'false' }];
    renderBoard({ entities });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    expect(await screen.findByTestId('schedule-shift-qualification-warning-shift-ct-unqual')).toBeInTheDocument();
  });

  // ---- 2b. Multi-staff name display in adaptive mode ----

  it('renders compact initial chips (no full names) for multiple staff in adaptive mode', async () => {
    const restoreWidth = mockCellWidth(800);
    try {
      renderBoard({ entities: createSeedWithTrainingModePair() });

      expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
      await screen.findByTestId('schedule-shift-shift-ct-qual');
      await screen.findByTestId('schedule-shift-shift-ct-unqual');

      // Give the cell-width measurement effect (DroppableCell) time to run and
      // re-render, so the final layout state is asserted. Without the fix the
      // cell would re-render into side-by-side name bars (initials handle +
      // full name) once the measured width arrives.
      await new Promise(resolve => setTimeout(resolve, 100));

      // Legacy adaptive behavior: multiple occupants are always rendered as
      // compact initial chips — never as full-name bars (with or without the
      // initial-handle) — even when the cell would be wide enough for bars.
      const qualChip = screen.getByTestId('schedule-shift-shift-ct-qual');
      const unqualChip = screen.getByTestId('schedule-shift-shift-ct-unqual');
      expect(within(qualChip).getByText('AA')).toBeInTheDocument();
      expect(within(unqualChip).getByText('BB')).toBeInTheDocument();
      expect(within(qualChip).queryByText('Dr. Anna Adler')).not.toBeInTheDocument();
      expect(within(unqualChip).queryByText('Dr. Ben Braun')).not.toBeInTheDocument();
    } finally {
      restoreWidth();
    }
  });

  it('renders full names for multiple staff when an explicit name mode is selected', async () => {
    localStorage.setItem('radioplan_nameModeWeek', JSON.stringify('fullName'));
    const restoreWidth = mockCellWidth(800);
    try {
      renderBoard({ entities: createSeedWithTrainingModePair() });

      expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
      await screen.findByTestId('schedule-shift-shift-ct-qual');
      await screen.findByTestId('schedule-shift-shift-ct-unqual');

      await new Promise(resolve => setTimeout(resolve, 100));

      // Explicit name modes keep the full-name bars for multi-staff cells.
      const qualChip = screen.getByTestId('schedule-shift-shift-ct-qual');
      const unqualChip = screen.getByTestId('schedule-shift-shift-ct-unqual');
      expect(within(qualChip).queryByText('Dr. Anna Adler')).toBeInTheDocument();
      expect(within(unqualChip).queryByText('Dr. Ben Braun')).toBeInTheDocument();
    } finally {
      restoreWidth();
      localStorage.removeItem('radioplan_nameModeWeek');
    }
  });

  it('renders full-name bars for multiple staff in the day view in adaptive mode', async () => {
    // Day view keeps the desired behavior: wide cells render multiple
    // occupants side-by-side as big full-name bars even in adaptive mode.
    localStorage.removeItem('radioplan_nameModeDay');
    const restoreWidth = mockCellWidth(800);
    try {
      renderBoard({
        entities: createSeedWithTrainingModePair(),
        route: `/schedule?view=day&date=${FOCUS_DATE}`,
      });

      expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
      await screen.findByTestId('schedule-shift-shift-ct-qual');
      await screen.findByTestId('schedule-shift-shift-ct-unqual');

      await new Promise(resolve => setTimeout(resolve, 100));

      const qualChip = screen.getByTestId('schedule-shift-shift-ct-qual');
      const unqualChip = screen.getByTestId('schedule-shift-shift-ct-unqual');
      expect(within(qualChip).queryByText('Dr. Anna Adler')).toBeInTheDocument();
      expect(within(unqualChip).queryByText('Dr. Ben Braun')).toBeInTheDocument();
    } finally {
      restoreWidth();
      localStorage.removeItem('radioplan_nameModeDay');
    }
  });

  // ---- 3. Section headers visible ----

  it('displays section headers', async () => {
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // Core static sections are always rendered in the grid.
    // "Rotationen" only appears if rotation workplaces exist — not seeded here.
    await waitFor(() => {
      const documentText = document.body.textContent;
      expect(documentText).toContain('Dienste');
      expect(documentText).toContain('Abwesenheiten');
      expect(documentText).toContain('Anwesenheiten');
    });
  });

  // ---- 3b. Pool rotation rows show the concrete rotation name ----

  it('shows the concrete rotation name instead of "Springerpool" for non-write users', async () => {
    renderBoard({
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-geri',
                name: 'geri 1/2 pflege',
                group_id: 5,
                ward_tenant_id: 'tenant-1',
                timeslots_enabled: false,
                timeslots: [],
                canWrite: false,
                canDemand: true,
              },
            ],
            assignments: [],
            demands: [],
            tenantId: 'tenant-1',
            groupIds: [5],
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await waitFor(() => {
      expect(document.body.textContent).toContain('geri 1/2 pflege');
    });
    expect(document.body.textContent).not.toContain('Springerpool');
  });

  // ---- 3b2. Ward rotation rows stay inside a month cell ----

  it('keeps the ward rotation labels inside a month cell', async () => {
    renderBoard({
      route: `/schedule?view=month&date=${FOCUS_DATE}`,
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-gyn1',
                name: 'Gyn 1',
                group_id: 5,
                ward_tenant_id: 'tenant-1',
                timeslots_enabled: true,
                timeslots: [
                  { id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' },
                  { id: 'ts-spaet', label: 'Mittelschicht', start_time: '12:00:00', end_time: '20:00:00' },
                ],
                canWrite: false,
                canDemand: true,
              },
            ],
            assignments: [],
            demands: [],
            tenantId: 'tenant-1',
            groupIds: [5],
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // A month column is ~38 px wide: the slot label is truncated instead of
    // pushing the row beyond the cell border.
    const labels = await screen.findAllByText('Mittelschicht');
    expect(labels[0].className).toContain('truncate');
    // The full label survives in the hover of the row.
    expect(screen.getAllByTitle('Mittelschicht (12–20)').length).toBeGreaterThan(0);

    // The demand affordance is a "+" in month view, not the long "+Bedarf".
    expect(document.body.textContent).not.toContain('+Bedarf');
    expect(screen.getAllByTitle('Bedarf anmelden').length).toBeGreaterThan(0);
  });

  // ---- 3c. Rotation chip flags a window that deviates from its slot ----

  const FOCUS_DATE_PLUS_1 = '2026-07-07';

  function rotationHandlerWith(assignments: any[]) {
    return createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
      Response.json({
        workplaces: [
          {
            id: 'rw-gyn1',
            name: 'Gyn 1',
            group_id: 5,
            ward_tenant_id: 'tenant-1',
            timeslots_enabled: true,
            timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
            canWrite: true,
            canDemand: false,
          },
        ],
        assignments,
        demands: [],
        tenantId: 'tenant-1',
        groupIds: [5],
      })
    );
  }

  it('highlights a rotation time that deviates from its slot', async () => {
    renderBoard({
      extraGetHandlers: [
        rotationHandlerWith([
          {
            id: 'a-dev', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Dr. Anna Adler',
            timeslot_id: 'ts-frueh', start_time: '08:00:00', end_time: '12:00:00',
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // 8–12 instead of 7–14 → flagged, with the standard time in the tooltip.
    // Re-query inside waitFor: while the admin session is still loading, the
    // board renders the read-only ward chip (red time, tooltip on the outer
    // chip). The pool chip with the tooltip on the time itself is the final
    // state the assertion targets.
    await waitFor(() => {
      const deviating = screen.getByText('8–12');
      expect(deviating.className).toContain('text-red-600');
      expect(deviating).toHaveAttribute('title', 'Gewünschtes Zeitfenster: 8–12');
    });
  });

  it('does not highlight a rotation time that matches its slot', async () => {
    renderBoard({
      extraGetHandlers: [
        rotationHandlerWith([
          {
            id: 'a-std', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Dr. Anna Adler',
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const standard = await screen.findByText('7–14');
    expect(standard.className).not.toContain('text-red-600');
    expect(standard).not.toHaveAttribute('title');
  });

  it('highlights the deviation on a shared cell too', async () => {
    renderBoard({
      extraGetHandlers: [
        rotationHandlerWith([
          {
            id: 'a-dev', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE_PLUS_1,
            employee_id: 'doc-1', employee_name: 'Dr. Anna Adler',
            timeslot_id: 'ts-frueh', start_time: '08:00:00', end_time: '15:00:00',
          },
          {
            id: 'a-std', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE_PLUS_1,
            employee_id: 'doc-2', employee_name: 'Dr. Ben Braun',
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // Two assignments on one cell use the compact chip layout.
    // Re-query inside waitFor for the same reason as the single-chip test.
    await waitFor(() => {
      const deviating = screen.getByText('8–15');
      expect(deviating.className).toContain('text-red-600');
      expect(deviating).toHaveAttribute('title', 'Gewünschtes Zeitfenster: 8–15');
    });

    // Only the deviating window is flagged — the sibling keeps its time plain.
    // Walk up from the found node: the board renders into its own container.
    const deviating = screen.getByText('8–15');
    let root: HTMLElement = deviating;
    while (root.parentElement) root = root.parentElement;
    const flaggedTimes = new Set(
      Array.from(root.querySelectorAll('span'))
        .filter((span) => /text-red-(600|700)/.test(span.className))
        .map((span) => span.textContent),
    );
    expect([...flaggedTimes]).toEqual(['8–15']);
  });

  // ---- 3d. Ward side: names and times ----

  function wardRotationHandler(assignments: any[]) {
    return createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
      Response.json({
        workplaces: [
          {
            id: 'rw-gyn1',
            name: 'Gyn 1',
            group_id: 5,
            ward_tenant_id: 'tenant-1',
            timeslots_enabled: true,
            timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
            canWrite: false,
            canDemand: true,
          },
        ],
        assignments,
        demands: [],
        tenantId: 'tenant-1',
        groupIds: [5],
      })
    );
  }

  it('prints the slot window in the row label and no time on standard chips', async () => {
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Springer 4', employee_initials: 'SP4',
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The window is printed once per day in the sub-row label: "Frühdienst (7–14)".
    const rowLabels = await screen.findAllByText('(7–14)');
    expect(rowLabels.length).toBeGreaterThan(0);
    expect(rowLabels[0].parentElement).toHaveTextContent('Frühdienst');

    // The chip stays compact (Kürzel only) — full name in the tooltip.
    const chip = await screen.findByTitle('Springer 4 · 7–14');
    expect(chip).toHaveTextContent('SP4');
    expect(chip).not.toHaveTextContent('7–14');
  });

  it('uses the local initials when the server sends none', async () => {
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Dr. Anna Adler', employee_initials: null,
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const chip = await screen.findByTitle('Dr. Anna Adler · 7–14');
    expect(chip).toHaveTextContent('AA');
  });

  it('falls back to local maps instead of leaking a raw "#id" from the server', async () => {
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            // Server could not resolve the name, but the board knows doc-1.
            employee_id: 'doc-1', employee_name: '#doc-1', employee_initials: null,
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await waitFor(() => {
      expect(document.body.textContent).not.toContain('#doc-1');
    });
    expect(screen.getByTitle('Dr. Anna Adler · 7–14')).toBeInTheDocument();
  });

  it('highlights an adjusted time on the ward side too', async () => {
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Springer 4', employee_initials: 'SP4',
            timeslot_id: 'ts-frueh', start_time: '08:00:00', end_time: '12:00:00',
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const chip = await screen.findByTitle('Springer 4 · Gewünschtes Zeitfenster: 8–12');
    const deviating = within(chip).getByText('8–12');
    expect(deviating.className).toContain('text-red-600');
    expect(deviating.className).toContain('font-bold');
  });

  it('makes the ward pool chip a drag source for its own Dienst rows', async () => {
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Springer 4', employee_initials: 'SP4',
            timeslot_id: 'ts-frueh', start_time: null, end_time: null,
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
    await screen.findByTitle('Springer 4 · 7–14');

    // Dragging him into a Dienst takes him out of the shared pool, so the chip
    // must be a dnd source (the pool planner side always was).
    const chip = document.querySelector('[data-rfd-draggable-id="pool-springer-a-1"]');
    expect(chip).not.toBeNull();
  });

  it('renders a ward chip with its own time window instead of crashing', async () => {
    // Regression: assignments without a timeslot ("Individuell") used to render
    // their Draggable outside any Droppable, throwing an invariant during render.
    renderBoard({
      extraGetHandlers: [
        wardRotationHandler([
          {
            id: 'a-custom', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
            employee_id: 'doc-1', employee_name: 'Springer 4', employee_initials: 'SP4',
            timeslot_id: null, start_time: '08:00:00', end_time: '12:00:00',
          },
        ]),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();
    expect(await screen.findByTitle('Springer 4 · 8–12')).toHaveTextContent('SP4');
    expect(document.querySelector('[data-rfd-draggable-id="pool-springer-a-custom"]')).not.toBeNull();
  });

  it('keeps a chip with an open return request static', async () => {
    renderBoard({
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-gyn1', name: 'Gyn 1', group_id: 5, ward_tenant_id: 'tenant-1',
                timeslots_enabled: true,
                timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
                canWrite: false, canDemand: true,
              },
            ],
            assignments: [
              {
                id: 'a-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
                employee_id: 'doc-1', employee_name: 'Springer 4', employee_initials: 'SP4',
                timeslot_id: 'ts-frueh', start_time: null, end_time: null,
              },
            ],
            demands: [
              {
                id: 'd-1', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
                timeslot_id: 'ts-frueh', status: 'open', return_requested_assignment_id: 'a-1',
              },
            ],
            tenantId: 'tenant-1',
            groupIds: [5],
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // A second return request would 409 — the chip stays static.
    await waitFor(() => {
      expect(document.querySelector('[title="Springer 4 · 7–14 · Rückgabe angefordert"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-rfd-draggable-id="pool-springer-a-1"]')).toBeNull();
  });

  it('keeps the ward Dienst entry visible after the Springer was released', async () => {
    // Regression: the released assignment is gone from `assignments`, so the
    // grid shift could no longer resolve a name and was dropped entirely.
    const entities = createSeedEntities();
    (entities as any).ShiftEntry = [
      ...(entities as any).ShiftEntry,
      {
        id: 'shift-springer', date: FOCUS_DATE, position: 'Notaufnahme',
        doctor_id: 'central-emp-9', start_time: '08:00', end_time: '15:00',
      },
    ];

    renderBoard({
      entities,
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-gyn1', name: 'Gyn 1', group_id: 5, ward_tenant_id: 'tenant-1',
                timeslots_enabled: true,
                timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
                canWrite: false, canDemand: true,
              },
            ],
            assignments: [],
            releasedAssignments: [
              {
                id: 'a-released', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
                employee_id: 'central-emp-9', employee_name: 'Springer 4', employee_initials: 'SP4',
                timeslot_id: 'ts-frueh', start_time: null, end_time: null,
              },
            ],
            demands: [],
            tenantId: 'tenant-1',
            groupIds: [5],
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The Dienst entry survives and shows the Springer's Kürzel.
    expect(await screen.findByText('SP4')).toBeInTheDocument();
  });

  it('shows the caller\'s own released pool stint on the desktop Wochenplan', async () => {
    // Regression: once a ward takes the Springer into its own Dienst, the row
    // disappears from `visible-rotations`. On desktop the personal
    // `/my-assignments` path must bring it back — as a static "übernommen" chip.
    renderBoard({
      user: { ...VIEWER_USER, doctor_id: 'doc-1' },
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-gyn1', name: 'Gyn 1', group_id: 5, ward_tenant_id: 'tenant-1',
                timeslots_enabled: true,
                timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
                canWrite: false, canDemand: false,
              },
            ],
            assignments: [],
            demands: [],
            tenantId: 'tenant-1',
            groupIds: [5],
          })
        ),
        createRouteHandler('get', '*/api/rotations/my-assignments', () =>
          Response.json({
            assignments: [
              {
                id: 'rel-1', date: FOCUS_DATE, group_id: 5, group_name: 'Pool',
                workplace_id: 'rw-gyn1', workplace_name: 'Gyn 1',
                ward_tenant_name: 'Station Gyn',
                timeslot_label: 'Frühdienst', slot_start_time: '07:00:00',
                slot_end_time: '14:00:00', start_time: null, end_time: null,
                released: true,
              },
            ],
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const chip = await screen.findByTitle('Dr. Anna Adler · 7–14 · übernommen: Station Gyn');
    expect(chip).toHaveAttribute('data-released', 'true');
    expect(chip.className).toContain('border-dashed');
    // Static marker: never a drag source for a Dienst cell.
    expect(document.querySelector('[data-rfd-draggable-id="pool-springer-rel-1"]')).toBeNull();
  });

  it('keeps a released Springer in the pool row with a muted colour and destination tooltip', async () => {
    // Desktop pool planner view: dragging the chip into a ward Dienst releases
    // the assignment. Instead of disappearing, the chip stays in the pool row,
    // changes colour and explains on hover where the employee went.
    renderBoard({
      extraGetHandlers: [
        createRouteHandler('get', '*/api/rotations/visible-rotations', () =>
          Response.json({
            workplaces: [
              {
                id: 'rw-gyn1', name: 'Gyn 1', group_id: 5, ward_tenant_id: 'tenant-1',
                timeslots_enabled: true,
                timeslots: [{ id: 'ts-frueh', label: 'Frühdienst', start_time: '07:00:00', end_time: '14:00:00' }],
                canWrite: true, canDemand: false,
              },
            ],
            assignments: [],
            releasedAssignments: [
              {
                id: 'a-rel', rotation_workplace_id: 'rw-gyn1', group_id: 5, date: FOCUS_DATE,
                employee_id: 'doc-1', employee_name: 'Dr. Anna Adler', employee_initials: 'AA',
                timeslot_id: 'ts-frueh', start_time: null, end_time: null,
                released: true, released_tenant_id: 'tenant-1',
                released_tenant_name: 'Station Gyn', released_position: 'Notaufnahme',
              },
            ],
            demands: [],
            tenantId: 'tenant-1',
            groupIds: [5],
            isPoolTenant: true,
          })
        ),
      ],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await waitFor(() => {
      const chip = document.querySelector('[data-released="true"]') as HTMLElement | null;
      expect(chip).not.toBeNull();
      expect(chip?.getAttribute('title')).toContain('übernommen: Notaufnahme · Station Gyn');
      // Pool-Planner-Chip: Farbe inline; Read-only-Phase (Station-Chip): Klasse.
      const inlineColor = chip?.style.backgroundColor ?? '';
      const colored = inlineColor === 'rgb(236, 253, 245)'
        || inlineColor.toLowerCase() === '#ecfdf5'
        || Boolean(chip?.className.includes('bg-emerald-50'));
      expect(colored).toBe(true);
    });
  });

  // ---- 4. Switch to month view ----

  it('switches to month view and shows month label', async () => {
    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await user.click(screen.getByTestId('schedule-view-month'));

    expect(screen.getByTestId('schedule-view-month')).toHaveAttribute('data-state', 'active');

    const periodLabel = screen.getByTestId('schedule-current-period');
    expect(periodLabel.textContent).toMatch(/Juli\s+2026/);
  });

  // ---- 4b. Free-text row ("Sonstiges") is editable in the month view ----

  it('opens the note editor for an empty month cell and creates the note', async () => {
    const user = userEvent.setup();
    const dbRequests: any[] = [];
    renderBoard({
      route: `/schedule?view=month&date=${FOCUS_DATE}`,
      onRequest: (payload: any) => { dbRequests.push(payload); },
      // Keep the admin role: the board writes its (default) hidden rows back to
      // the profile on load, and the fallback handler would answer with `{}`.
      extraPatchHandlers: [adminProfilePatch()],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The empty cell offers a "+" and opens the editor on click.
    await user.click(await screen.findByLabelText('Notiz für den 06.07.2026 hinzufügen'));

    const input = await screen.findByTestId('staff-plan-note-input');
    expect(input).toHaveValue('');

    fireEvent.change(input, { target: { value: 'Kongress' } });
    await user.click(screen.getByTestId('staff-plan-note-save'));

    await waitFor(() => {
      expect(
        dbRequests.some((p) =>
          p.action === 'create' &&
          p.table === 'ScheduleNote' &&
          p.data?.date === '2026-07-06' &&
          p.data?.position === 'Sonstiges' &&
          p.data?.content === 'Kongress'
        )
      ).toBe(true);
    });
  }, 15000);

  it('opens the note editor pre-filled for a month cell that has a note and updates it', async () => {
    const user = userEvent.setup();
    const dbRequests: any[] = [];
    const entities = {
      ...createSeedEntities(),
      ScheduleNote: [
        { id: 'note-1', date: FOCUS_DATE, position: 'Sonstiges', content: 'Alt' },
      ],
    };
    renderBoard({
      route: `/schedule?view=month&date=${FOCUS_DATE}`,
      entities,
      onRequest: (payload: any) => { dbRequests.push(payload); },
      // Keep the admin role: the board writes its (default) hidden rows back to
      // the profile on load, and the fallback handler would answer with `{}`.
      extraPatchHandlers: [adminProfilePatch()],
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const noteCell = await screen.findByLabelText('Notiz vom 06.07.2026 bearbeiten');
    await user.click(noteCell);

    const input = await screen.findByTestId('staff-plan-note-input');
    expect(input).toHaveValue('Alt');

    fireEvent.change(input, { target: { value: 'Neu' } });
    expect(input).toHaveValue('Neu');
    await user.click(screen.getByTestId('staff-plan-note-save'));

    await waitFor(() => {
      expect(
        dbRequests.some((p) =>
          p.action === 'update' &&
          p.table === 'ScheduleNote' &&
          p.id === 'note-1' &&
          p.data?.content === 'Neu'
        )
      ).toBe(true);
    });
  }, 15000);

  it('keeps the month free-text cell static for a read-only session', async () => {
    const entities = {
      ...createSeedEntities(),
      ScheduleNote: [
        { id: 'note-1', date: FOCUS_DATE, position: 'Sonstiges', content: 'Kongress' },
      ],
    };
    renderBoard({
      route: `/schedule?view=month&date=${FOCUS_DATE}`,
      entities,
      user: VIEWER_USER,
    });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The note is still visible (hover title), but there is no editable button.
    expect(await screen.findByTitle('Kongress')).toBeInTheDocument();
    expect(screen.queryByLabelText('Notiz vom 06.07.2026 bearbeiten')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Notiz für den 06.07.2026 hinzufügen')).not.toBeInTheDocument();
  });

  // ---- 5. Switch to day view ----

  it('switches to day view and shows day label', async () => {
    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await user.click(screen.getByTestId('schedule-view-day'));

    expect(screen.getByTestId('schedule-view-day')).toHaveAttribute('data-state', 'active');

    const periodLabel = screen.getByTestId('schedule-current-period');
    expect(periodLabel.textContent).toMatch(/6\.\s*(Juli|07)\s*2026/);
  });

  // ---- 5b. Day view jumps to today when the displayed week is the current week ----

  it('switches to day view and jumps to today when the displayed week is the current week', async () => {
    // Today is Wednesday 2026-07-08, same week as the displayed Monday 2026-07-06.
    mockToday(new Date(2026, 6, 8));
    const user = userEvent.setup();
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await user.click(screen.getByTestId('schedule-view-day'));

    expect(screen.getByTestId('schedule-view-day')).toHaveAttribute('data-state', 'active');

    // Should land on today (Wednesday 8. Juli 2026), not the Monday.
    const periodLabel = screen.getByTestId('schedule-current-period');
    expect(periodLabel.textContent).toMatch(/Mi\.,?\s*8\.\s*(Juli|07)\s*2026/);
  });

  it('switches to day view and jumps to the Monday when the displayed week is not the current week', async () => {
    // Today is Wednesday 2026-07-08, but the displayed week starts Monday 2026-07-20.
    mockToday(new Date(2026, 6, 8));
    const user = userEvent.setup();
    renderBoard({ route: `/schedule?view=week&date=2026-07-20` });

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    await user.click(screen.getByTestId('schedule-view-day'));

    expect(screen.getByTestId('schedule-view-day')).toHaveAttribute('data-state', 'active');

    // Should land on the Monday of the displayed week (20. Juli 2026), not today.
    const periodLabel = screen.getByTestId('schedule-current-period');
    expect(periodLabel.textContent).toMatch(/Mo\.,?\s*20\.\s*(Juli|07)\s*2026/);
  });

  // ---- 6. Auto-fill trigger renders and is enabled ----

  it('renders the auto-fill trigger button in the toolbar', async () => {
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // waitFor: auth resolves async; isReadOnly = !user (admin) gates this button.
    // Toolbar renders before auth completes, so getByTestId is racy in CI.
    const trigger = await screen.findByTestId('schedule-auto-fill-trigger');
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger).not.toBeDisabled();
  });

  // ---- 7. Export dropdown trigger renders and is enabled ----

  it('renders the export dropdown trigger in the toolbar', async () => {
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    // The Excel export action lives in a dropdown (mirroring AutoFill), so the
    // trigger must stay a directly reachable button in the toolbar.
    // Dropdown content itself is not queryable here (see Portal note above).
    const trigger = await screen.findByTestId('schedule-export');
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger).not.toBeDisabled();
  });

  // ---- 8. Undo button ----

  it('renders undo button as disabled when undo stack is empty', async () => {
    renderBoard();

    expect(await screen.findByTestId('schedule-toolbar')).toBeInTheDocument();

    const undoButton = screen.getByTestId('schedule-undo');
    expect(undoButton).toBeInTheDocument();
    expect(undoButton).toBeDisabled();
  });

  it('shows release changes in the desktop day view', async () => {
    renderBoard({
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async () => Response.json({
          data: {
            releases: [],
            minimumStatus: 'released',
            changes: [{
              id: 'change-day',
              plan_type: 'schedule',
              shift_id: 'shift-fg',
              doctor_id: 'doc-1',
              doctor_name: 'Dr. Anna Adler',
              position: 'Notaufnahme',
              date: FOCUS_DATE,
              action: 'updated',
              actor_id: 'admin-1',
              created_date: '2026-07-06T10:00:00.000Z',
            }],
          },
        })),
      ],
    });

    expect(await screen.findAllByTestId(`plan-release-change-${FOCUS_DATE}`)).not.toHaveLength(0);
  });

  it('shows release changes in the mobile day view', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
    renderBoard({
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async () => Response.json({
          data: {
            releases: [],
            minimumStatus: 'released',
            changes: [{
              id: 'change-mobile-day',
              plan_type: 'schedule',
              shift_id: 'shift-fg',
              doctor_id: 'doc-1',
              doctor_name: 'Dr. Anna Adler',
              position: 'Notaufnahme',
              date: FOCUS_DATE,
              action: 'updated',
              actor_id: 'admin-1',
              created_date: '2026-07-06T10:00:00.000Z',
            }],
          },
        })),
      ],
    });

    expect(await screen.findAllByRole('button', { name: /Planänderungen 2026-07-06/ })).not.toHaveLength(0);
  });

  it('shows deleted release changes in a non-empty mobile day view', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
    const entities = createSeedEntities();
    entities.ShiftEntry = [{
      id: 'shift-ct-day',
      date: FOCUS_DATE,
      position: 'CT',
      doctor_id: 'doc-2',
      start_time: '08:00',
      end_time: '16:00',
    }];
    renderBoard({
      entities,
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async () => Response.json({
          data: {
            releases: [],
            minimumStatus: 'released',
            changes: [{
              id: 'change-deleted-mobile-day',
              plan_type: 'schedule',
              shift_id: 'shift-deleted',
              doctor_id: 'doc-1',
              doctor_name: 'Dr. Anna Adler',
              position: 'Notaufnahme',
              date: FOCUS_DATE,
              action: 'deleted',
              actor_id: 'admin-1',
              created_date: '2026-07-06T10:00:00.000Z',
            }],
          },
        })),
      ],
    });

    expect(await screen.findByRole('button', {
      name: /Planänderungen 2026-07-06 Notaufnahme/,
    })).toBeInTheDocument();
  });

  it('uses the visible mobile view for release status requests', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
    const releaseUrls: string[] = [];
    const writes: Array<Record<string, unknown>> = [];
    const user = userEvent.setup();
    renderBoard({
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      user: { ...ADMIN_USER, permissions: { can_release_plans: true } },
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
          releaseUrls.push(request.url);
          return Response.json({ data: { releases: [], minimumStatus: 'released', changes: [] } });
        }),
        createRouteHandler('put', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
          writes.push(await request.json() as Record<string, unknown>);
          return Response.json({ data: null });
        }),
      ],
    });

    await user.click(await screen.findByRole('tab', { name: 'Woche' }));

    await waitFor(() => {
      expect(releaseUrls).toEqual(expect.arrayContaining([
        expect.stringContaining('/api/plan-release/schedule/2026-07-06/2026-07-12'),
      ]));
    });

    await user.click(await screen.findByRole('button', { name: 'Planfreigabe: Freigegeben' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Entwurf' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      period: 'week',
      startDate: '2026-07-06',
      endDate: '2026-07-12',
      status: 'draft',
    });
  });

  it('uses the selected mobile day for release status requests', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
    const releaseUrls: string[] = [];
    const user = userEvent.setup();
    renderBoard({
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
          releaseUrls.push(request.url);
          return Response.json({ data: { releases: [], minimumStatus: 'released', changes: [] } });
        }),
      ],
    });

    await user.click(await screen.findByTestId('mobile-schedule-day-2026-07-07'));

    await waitFor(() => {
      expect(releaseUrls).toEqual(expect.arrayContaining([
        expect.stringContaining('/api/plan-release/schedule/2026-07-07/2026-07-07'),
      ]));
    });
  });

  it.each([
    ['day', '2026-07-06', '2026-07-06'],
    ['week', '2026-07-06', '2026-07-12'],
    ['month', '2026-07-01', '2026-07-31'],
  ])('uses the visible desktop %s range for release status requests', async (view, startDate, endDate) => {
    const releaseUrls: string[] = [];
    renderBoard({
      route: `/schedule?view=${view}&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
          releaseUrls.push(request.url);
          return Response.json({ data: { releases: [], minimumStatus: 'released', changes: [] } });
        }),
      ],
    });

    await waitFor(() => {
      expect(releaseUrls).toEqual(expect.arrayContaining([
        expect.stringContaining(`/api/plan-release/schedule/${startDate}/${endDate}`),
      ]));
    });
  });

  it('loads mobile release changes for the whole loaded range', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(500);
    const releaseUrls: string[] = [];
    renderBoard({
      route: `/schedule?view=day&date=${FOCUS_DATE}`,
      overrideGetHandlers: [
        createRouteHandler('get', '*/api/plan-release/*', async ({ request }: { request: Request }) => {
          releaseUrls.push(request.url);
          return Response.json({ data: { releases: [], minimumStatus: 'released', changes: [] } });
        }),
      ],
    });

    await waitFor(() => {
      expect(releaseUrls).toEqual(expect.arrayContaining([
        expect.stringContaining('/api/plan-release/schedule/2026-06-01/2026-08-31'),
      ]));
    });
  });
});

/**
 * Open service wishes ("Merken"/"Alle merken" on the dashboard) show up as a
 * dashed suggestion chip in the Dienstzelle — but only in a cell that can take
 * another entry, and only when the planner switched the hints on.
 */
describe('ScheduleBoard — Dienstwünsche als Vorschläge', () => {
  /** Same board, plus one noted wish for a Dienst with a free cell. */
  function createSeedWithWish() {
    const entities = createSeedEntities();
    return {
      ...entities,
      // Notaufnahme is occupied by doc-1 on FOCUS_DATE; the wish targets doc-3
      // in a Dienst that has no entry that day.
      WishRequest: [
        {
          id: 'wish-1',
          doctor_id: 'doc-3',
          date: '2026-07-07',
          type: 'service',
          position: 'MRT',
          status: 'noted',
          priority: 'medium',
        },
      ],
    };
  }

  // This block sits beside the main describe, so it needs the same session
  // setup: without the token the board renders read-only and the suggestion is
  // a plain span with no click handler.
  beforeEach(() => {
    seedAdminToken();
    sessionStorage.clear();
    server.resetHandlers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Same board, plus one pending absence request for doc-3 on the 7th. */
  function createSeedWithAbsenceRequest() {
    const entities = createSeedWithWish();
    return {
      ...entities,
      // Absence requests live in the master DB and are read through the API,
      // not through an entity list — the handler below serves them.
      WishRequest: [],
    };
  }

  const ABSENCE_REQUEST = {
    id: 'ar-1',
    source_tenant_doctor_id: 'doc-3',
    date: '2026-07-07',
    position: 'Urlaub',
    status: 'pending',
    reason: 'Hochzeit',
  };

  function absenceHandler(enabled: boolean) {
    return createRouteHandler('get', '*/api/absence-requests*', () =>
      Response.json({ requests: enabled ? [ABSENCE_REQUEST] : [] }),
    );
  }

  it('shows no suggestion while the switch is off', async () => {
    renderBoard({ entities: createSeedWithWish() });
    await screen.findByTestId('schedule-toolbar');

    // The switch lives in "Ansicht anpassen", which needs a portal-rendered
    // dropdown; the default is off, so the chip must not exist at all.
    expect(screen.queryByTestId('schedule-wish-suggestion-wish-1')).not.toBeInTheDocument();
  });

  it('shows the wish as a suggestion in a free cell when the account switched it on', async () => {
    // Route without view/date params, so the stored view state is adopted; the
    // period comes from the session anchor like in the other tests.
    sessionStorage.setItem('curaflow_schedule_anchor', FOCUS_DATE);

    renderBoard({ entities: createSeedWithWish(), route: '/schedule' });
    await screen.findByTestId('schedule-toolbar');
    await userEvent.click(screen.getByTitle('Ansicht anpassen'));
    await userEvent.click(await screen.findByTestId('schedule-show-wish-suggestions'));

    const chip = await screen.findByTestId('schedule-wish-suggestion-wish-1');
    // Read as a proposal, never as an assignment: the hover names the status.
    expect(chip.getAttribute('title')).toContain('vermerkt');
  });

  it('hides the suggestion when the employee already works that day', async () => {
    sessionStorage.setItem('curaflow_schedule_anchor', FOCUS_DATE);
    const entities = createSeedWithWish();
    renderBoard({
      entities: {
        ...entities,
        // doc-2 already works CT on 2026-07-07, so the same person must not be
        // suggested for a second Dienst that day.
        WishRequest: [{ ...entities.WishRequest[0], doctor_id: 'doc-2' }],
      },
      route: '/schedule',
    });
    await screen.findByTestId('schedule-toolbar');
    await userEvent.click(screen.getByTitle('Ansicht anpassen'));
    await userEvent.click(await screen.findByTestId('schedule-show-wish-suggestions'));

    // The switch is on and the cell is free, but the person is taken all day.
    expect(screen.queryByTestId('schedule-wish-suggestion-wish-1')).not.toBeInTheDocument();
  });

  /** Turn the switch on and return the visible suggestion chip. */
  async function showSuggestion() {
    sessionStorage.setItem('curaflow_schedule_anchor', FOCUS_DATE);
    renderBoard({ entities: createSeedWithWish(), route: '/schedule' });
    await screen.findByTestId('schedule-toolbar');
    await userEvent.click(screen.getByTitle('Ansicht anpassen'));
    await userEvent.click(await screen.findByTestId('schedule-show-wish-suggestions'));
    return screen.findByTestId('schedule-wish-suggestion-wish-1');
  }

  /**
   * A read-only board must not offer the write path. The chip stays a plain
   * span (no click handler), so a click can neither open the confirmation nor
   * write a Dienst — the interactive flow is covered in the Mitarbeiterplan and
   * Dienstbesetzung component tests, which run with an editable session.
   */
  it('shows a pending absence request in the row of that absence', async () => {
    sessionStorage.setItem('curaflow_schedule_anchor', FOCUS_DATE);

    renderBoard({
      entities: createSeedWithAbsenceRequest(),
      route: '/schedule',
      extraGetHandlers: [absenceHandler(true)],
    });
    await screen.findByTestId('schedule-toolbar');
    await userEvent.click(screen.getByTitle('Ansicht anpassen'));
    await userEvent.click(await screen.findByTestId('schedule-show-wish-suggestions'));

    // The request lands in the "Urlaub" row, not in a Dienst cell.
    const chip = await screen.findByTestId('schedule-absence-suggestion-ar-1');
    expect(chip.getAttribute('title')).toContain('Urlaub beantragt');
    expect(chip.getAttribute('title')).toContain('Hochzeit');
  });

  it('shows no absence suggestion while the switch is off', async () => {
    sessionStorage.setItem('curaflow_schedule_anchor', FOCUS_DATE);

    renderBoard({
      entities: createSeedWithAbsenceRequest(),
      route: '/schedule',
      extraGetHandlers: [absenceHandler(true)],
    });
    await screen.findByTestId('schedule-toolbar');

    expect(screen.queryByTestId('schedule-absence-suggestion-ar-1')).not.toBeInTheDocument();
  });

  it('offers no click on a read-only board', async () => {
    // No token: the board renders read-only.
    localStorage.removeItem('radioplan_jwt_token');

    const chip = await showSuggestion();

    expect(chip.tagName).toBe('SPAN');
    await userEvent.click(chip);
    expect(screen.queryByTestId('wish-suggestion-dialog')).not.toBeInTheDocument();
  });
});
