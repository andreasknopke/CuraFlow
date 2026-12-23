import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { format, startOfWeek, endOfWeek, startOfMonth, endOfMonth, addDays } from 'date-fns';

import { renderWithProviders } from '@/test-utils/renderWithProviders';

const assignShift = vi.fn();
const removeShift = vi.fn();
const updateMe = vi.fn((_patch?: Record<string, unknown>) => Promise.resolve(null));
const planReleaseBarMock = vi.hoisted(() => vi.fn());
interface StaffPlanExportOptions {
  labelMode?: string;
  positionLabels?: Record<string, string>;
  legend?: string[];
}

interface PdfModel {
  title: string;
  labelHeader: string;
  columns: string[];
  sections: Array<{ title: string; rows: Array<{ label: string; cells: string[] }> }>;
  legend?: string[];
}

interface PdfOptions {
  fileName: string;
  format?: string;
  orientation?: string;
}

const exportStaffPlanToExcel = vi.fn(
  (_start: string, _end: string, _options?: StaffPlanExportOptions) => Promise.resolve({ file: 'QuJD' }),
);
const logPlanExport = vi.fn((_type: string, _scope?: Record<string, unknown>) => Promise.resolve({ success: true }));
/** Offene Abwesenheitswünsche, die `GET /api/absence-requests` liefert. */
let absenceRequestsOverride: unknown[] = [];
const apiRequest = vi.fn((_url: string, _init?: Record<string, unknown>) => Promise.resolve({ requests: absenceRequestsOverride }));
const savePlanPdf = vi.fn((_model: PdfModel, _options: PdfOptions) => {});
const downloadExcelFile = vi.fn();
const updateSystemSetting = vi.fn((_id: string, _data: Record<string, unknown>) => Promise.resolve({}));
const createSystemSetting = vi.fn((_data: Record<string, unknown>) => Promise.resolve({}));

/** Planner notes the page reads for the visible range. */
let cellNotes: Array<{ id: string; doctor_id: string; date: string; content: string }> = [];
const createCellNote = vi.fn((data: Record<string, unknown>) => Promise.resolve({ id: 'n-new', ...data }));
const updateCellNote = vi.fn((_id: string, data: Record<string, unknown>) => Promise.resolve({ id: _id, ...data }));
const deleteCellNote = vi.fn((_id: string) => Promise.resolve({}));
/** Marker writes go through the shared ShiftEntry client. */
const updateShiftEntry = vi.fn((_id: string, data: Record<string, unknown>) => Promise.resolve({ id: _id, ...data }));

/** Wish decisions written by the suggestion prompt ("Nein (Wunsch verwerfen)"). */
const updateWishRequest = vi.fn(
  (_id: string, data: Record<string, unknown>) => Promise.resolve({ id: _id, ...data }),
);

/** SystemSetting rows the page and the export settings dialog read. */
let systemSettings: Array<{ id: string; key: string; value: string }> = [];

/** ColorSetting rows shared by all three plan views. */
let colorSettings: Array<{ id: string; name: string; category: string; bg_color: string; text_color: string }> = [];

/** Whether the mocked session is read-only; set per test. */
let isReadOnly = false;

/** Additional profile fields the mocked session exposes (e.g. the custom order). */
let profileExtras: Record<string, unknown> = {};

const doctors = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', order: 1, is_active: true },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', order: 2, is_active: true },
];

const workplaces = [
  {
    id: 'w1',
    name: 'Röntgen Früh',
    short_name: 'RFr',
    category: 'Dienste',
    order: 1,
    allows_multiple: false,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 15,
    work_time_percentage: 100,
    affects_availability: true,
    min_staff: 1,
    optimal_staff: 1,
    consecutive_days_mode: 'allowed',
    is_active: true,
    auto_off: false,
  },
  {
    id: 'w2',
    name: 'Spätdienst',
    short_name: 'SP',
    category: 'Dienste',
    order: 2,
    allows_multiple: false,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 15,
    work_time_percentage: 100,
    affects_availability: true,
    min_staff: 1,
    optimal_staff: 1,
    consecutive_days_mode: 'allowed',
    is_active: true,
    auto_off: false,
  },
  {
    // A rotation keeps its own abbreviation; it never appears in the service
    // picker, but its entries show up in the matrix.
    id: 'w3',
    name: 'CT Rotation',
    short_name: 'CT',
    category: 'Rotationen',
    order: 3,
    allows_multiple: false,
    timeslots_enabled: false,
    default_overlap_tolerance_minutes: 15,
    work_time_percentage: 100,
    affects_availability: true,
    min_staff: 1,
    optimal_staff: 1,
    consecutive_days_mode: 'allowed',
    is_active: true,
    auto_off: false,
  },
];

vi.mock('@/api/client', () => ({
  db: {
    Doctor: { list: () => Promise.resolve(doctors) },
    Workplace: { list: () => Promise.resolve(workplaces) },
    WorkplaceTimeslot: { list: () => Promise.resolve(workplaceTimeslots) },
    ShiftEntry: { filter: () => Promise.resolve(shiftsOverride ?? shiftsFixture()), update: updateShiftEntry },
    WishRequest: { filter: () => Promise.resolve(wishesOverride), update: updateWishRequest },
    StaffPlanCellNote: {
      filter: () => Promise.resolve(cellNotes),
      create: createCellNote,
      update: updateCellNote,
      delete: deleteCellNote,
    },
    SystemSetting: {
      list: () => Promise.resolve(systemSettings),
      update: updateSystemSetting,
      create: createSystemSetting,
    },
    ColorSetting: {
      list: () => Promise.resolve(colorSettings),
      update: vi.fn(() => Promise.resolve({})),
      create: vi.fn(() => Promise.resolve({})),
      delete: vi.fn(() => Promise.resolve({})),
    },
  },
  api: { exportStaffPlanToExcel, logPlanExport, request: apiRequest },
  planDb: {
    schedule: {
      ShiftEntry: {
        filter: () => Promise.resolve(shiftsOverride ?? shiftsFixture()),
        update: updateShiftEntry,
      },
    },
  },
}));

vi.mock('@/components/schedule/PlanReleaseBar', () => ({
  default: (props: Record<string, unknown>) => {
    planReleaseBarMock(props);
    return null;
  },
}));
vi.mock('@/components/schedule/planPdf', () => ({ savePlanPdf }));
vi.mock('@/utils/excelDownload', () => ({ downloadExcelFile }));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isReadOnly,
    user: { id: 'u1', role: 'admin', ...profileExtras },
    can: () => true,
    updateMe,
  }),
}));

vi.mock('@/components/useHolidays', () => ({
  useHolidays: () => ({ isPublicHoliday: () => false }),
}));

// "Röntgen Früh" and "Spätdienst" both require the "Strahlenschutz"
// qualification; only d1 holds it.
const workplaceQualificationsByWorkplace = {
  w1: [{ id: 'wq1', workplace_id: 'w1', qualification_id: 'q-rad', is_mandatory: true, is_excluded: false }],
  w2: [{ id: 'wq2', workplace_id: 'w2', qualification_id: 'q-rad', is_mandatory: true, is_excluded: false }],
};

vi.mock('@/hooks/useQualifications', () => ({
  useAllDoctorQualifications: () => ({
    getQualificationIds: (doctorId: string) => (doctorId === 'd1' ? ['q-rad'] : []),
    isLoading: false,
  }),
  useAllWorkplaceQualifications: () => ({
    byWorkplace: workplaceQualificationsByWorkplace,
    isLoading: false,
  }),
  useQualifications: () => ({
    qualificationMap: { 'q-rad': { id: 'q-rad', name: 'Strahlenschutz' } },
    isLoading: false,
  }),
}));

vi.mock('@/components/schedule/useShiftAssignment', () => ({
  useShiftAssignment: () => ({
    assignShift,
    removeShift,
    isSaving: false,
    timeslotDialog: { open: false, description: '', options: [], onResolved: null },
    closeTimeslotDialog: vi.fn(),
    applyTimeslotSelection: vi.fn(),
    overrideDialog: { open: false, blockers: [], warnings: [], context: {} },
    confirmOverride: vi.fn(),
    cancelOverride: vi.fn(),
    setOverrideDialogOpen: vi.fn(),
  }),
}));

const today = format(new Date(), 'yyyy-MM-dd');

/** Index of today inside a Monday-first week: Monday = 0 … Sunday = 6. */
const todayIndexInWeek = (new Date().getDay() + 6) % 7;

/**
 * The date the fixture puts the rotation on (s3).
 *
 * It has to be visible in the default week view, whose columns are Monday to
 * Sunday of the week containing today — and it must not be today, because the
 * tests that click today's cells expect exactly one entry there.
 *
 * "today + 3" satisfied neither on every weekday: from Friday onwards it lands
 * in the *next* week, so those assertions only passed Monday to Thursday. The
 * +3 is kept as the rotation into the same week, wrapping around the Sunday
 * end. If the app ever allows the week to start on another day, derive this
 * from `startOfWeek` the way the page does.
 */
const rotationDay = format(
  addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), (todayIndexInWeek + 3) % 7),
  'yyyy-MM-dd',
);

/** One Zeitfenster for "Röntgen Früh", so the chip label modes have data. */
const workplaceTimeslots = [
  {
    id: 'ts1',
    workplace_id: 'w1',
    label: 'Früh',
    start_time: '07:00:00',
    end_time: '14:00:00',
    order: 1,
  },
  {
    // The seeded default window: every workplace gets one and a rotation that
    // was never configured with its own windows runs on it. Named "F1" because
    // the label has to fit a narrow column.
    id: 'ts2',
    workplace_id: 'w3',
    label: 'F1',
    start_time: '07:00:00',
    end_time: '15:30:00',
    order: 1,
  },
];

function shiftsFixture() {
  return [
    {
      id: 's1',
      doctor_id: 'd1',
      date: today,
      position: 'Röntgen Früh',
      timeslot_id: 'ts1',
      marker: null as string | null,
    },
    {
      id: 's2',
      doctor_id: 'd2',
      date: today,
      position: 'Urlaub',
      marker: null as string | null,
    },
    {
      // Kept on another day of the same week so the tests that operate on
      // today's cells are unaffected; it only proves a rotation reaches the
      // export legend.
      // It runs on the auto-created "Standard" window, like every workplace
      // that never had its windows configured.
      id: 's3',
      doctor_id: 'd1',
      date: rotationDay,
      position: 'CT Rotation',
      timeslot_id: 'ts2',
    },
  ];
}

/** Replaces the seeded shift list for one test (e.g. a stored marker). */
let shiftsOverride: ReturnType<typeof shiftsFixture> | null = null;

/** Wishes returned by `WishRequest.filter`; empty unless a test seeds them. */
let wishesOverride: unknown[] = [];

async function renderPage() {
  const { default: StaffPlanPage } = await import('@/pages/StaffPlan');
  // AuthProvider is mocked, so the wrapper must not mount the real one.
  return renderWithProviders(<StaffPlanPage />, { withAuthProvider: false });
}

describe('StaffPlanPage', () => {
  beforeEach(() => {
    assignShift.mockReset();
    removeShift.mockReset();
    updateMe.mockClear();
    planReleaseBarMock.mockClear();
    exportStaffPlanToExcel.mockClear();
    logPlanExport.mockClear();
    savePlanPdf.mockClear();
    downloadExcelFile.mockClear();
    updateSystemSetting.mockClear();
    createSystemSetting.mockClear();
    systemSettings = [];
    colorSettings = [];
    cellNotes = [];
    createCellNote.mockClear();
    updateCellNote.mockClear();
    deleteCellNote.mockClear();
    updateShiftEntry.mockClear();
    updateWishRequest.mockClear();
    shiftsOverride = null;
    wishesOverride = [];
    absenceRequestsOverride = [];
    apiRequest.mockClear();
    isReadOnly = false;
    profileExtras = {};
    localStorage.clear();
  });

  it('derives the release range from the visible granularity', async () => {
    const anchor = new Date();
    await renderPage();
    await screen.findByTestId('staff-plan-page');

    const lastReleaseBarProps = () => planReleaseBarMock.mock.lastCall?.[0] as {
      period: string;
      startDate: string;
      endDate: string;
    };

    fireEvent.click(screen.getByTestId('staff-plan-granularity-day'));
    await waitFor(() => expect(lastReleaseBarProps().period).toBe('day'));
    expect(lastReleaseBarProps()).toMatchObject({
      startDate: format(anchor, 'yyyy-MM-dd'),
      endDate: format(anchor, 'yyyy-MM-dd'),
    });

    fireEvent.click(screen.getByTestId('staff-plan-granularity-week'));
    await waitFor(() => expect(lastReleaseBarProps().period).toBe('week'));
    expect(lastReleaseBarProps()).toMatchObject({
      startDate: format(startOfWeek(anchor, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
      endDate: format(endOfWeek(anchor, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
    });

    fireEvent.click(screen.getByTestId('staff-plan-granularity-month'));
    await waitFor(() => expect(lastReleaseBarProps().period).toBe('month'));
    expect(lastReleaseBarProps()).toMatchObject({
      startDate: format(startOfMonth(anchor), 'yyyy-MM-dd'),
      endDate: format(endOfMonth(anchor), 'yyyy-MM-dd'),
    });
  });

  it('renders one row per employee and seven columns in week view', async () => {
    const { container } = await renderPage();

    expect(await screen.findByText('Anna Meyer')).toBeInTheDocument();
    expect(screen.getByText('Bruno Kern')).toBeInTheDocument();

    const weekStart = startOfWeek(new Date(), { weekStartsOn: 1 });
    const dayHeaders = container.querySelectorAll('thead th[scope="col"]');
    // First header is the employee column.
    expect(dayHeaders).toHaveLength(8);
    expect(format(weekStart, 'dd.MM.')).toBeTruthy();
  });

  it('shows services with their abbreviation and absences with their code', async () => {
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByText('RFr')).toBeInTheDocument();

    const absenceCell = screen.getByTestId(`staff-plan-cell-d2-${today}`);
    expect(within(absenceCell).getByText('U')).toBeInTheDocument();
  });

  it('switches to the month view and shows one column per day of the month', async () => {
    const user = userEvent.setup();
    const { container } = await renderPage();

    await user.click(screen.getByTestId('staff-plan-granularity-month'));

    const expectedDays = new Date(
      new Date().getFullYear(),
      new Date().getMonth() + 1,
      0,
    ).getDate();
    expect(container.querySelectorAll('thead th[scope="col"]')).toHaveLength(expectedDays + 1);
  });

  it('assigns a service to an employee from the add button of an empty cell', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-granularity-day'));
    await user.click(screen.getByTestId('staff-plan-nav-next'));

    const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const cell = await screen.findByTestId(`staff-plan-cell-d2-${tomorrow}`);
    await user.click(within(cell).getByRole('button', { name: /dienst eintragen/i }));
    await user.type(screen.getByPlaceholderText('Dienst oder Abwesenheit suchen...'), 'Röntgen');
    await user.click(screen.getByRole('option', { name: /röntgen früh/i }));

    expect(assignShift).toHaveBeenCalledWith({
      date: tomorrow,
      position: 'Röntgen Früh',
      doctorId: 'd2',
    });
  });

  it('hides the add button once the cell holds an entry', async () => {
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);

    expect(within(cell).queryByRole('button', { name: /dienst eintragen/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId(`staff-plan-add-d1-${today}`)).not.toBeInTheDocument();
  });

  describe('planner notes', () => {
    it('marks a chip whose cell carries a note and reveals the text in the hover', async () => {
      cellNotes = [{ id: 'n1', doctor_id: 'd1', date: today, content: 'Kongress' }];
      await renderPage();

      const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
      // Der Vermerk ist keine Zeile in der Zelle — sie trägt einen Chip.
      expect(within(cell).queryByText('Kongress')).not.toBeInTheDocument();

      const chip = await screen.findByTestId(`staff-plan-entry-d1-${today}-s1`);
      expect(chip.getAttribute('title')).toContain('Kongress');
      // Der "!"-Badge sagt, dass ein Vermerk existiert.
      expect(within(chip).getByTestId('staff-plan-note-badge')).toBeInTheDocument();
    });

    it('shows the note as a truncated line in an empty cell and opens the picker', async () => {
      const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      cellNotes = [{ id: 'n2', doctor_id: 'd2', date: tomorrow, content: 'Kind krank' }];
      const user = userEvent.setup();
      await renderPage();

      await user.click(screen.getByTestId('staff-plan-granularity-day'));
      await user.click(screen.getByTestId('staff-plan-nav-next'));

      const note = await screen.findByTestId(`staff-plan-note-d2-${tomorrow}`);
      expect(note).toHaveTextContent('Kind krank');
      // Gekürzt dargestellt; der volle Text steht im Tooltip.
      expect(note.getAttribute('title')).toBe('Kind krank');
      // Der Vermerk ersetzt das "+" der leeren Zelle.
      expect(screen.queryByTestId(`staff-plan-add-d2-${tomorrow}`)).not.toBeInTheDocument();

      // Er öffnet dieselbe Auswahl und damit auch den Editor.
      await user.click(note);
      expect(await screen.findByTestId(`staff-plan-add-d2-${tomorrow}-note`))
        .toHaveTextContent('Vermerk bearbeiten');
    });

    it('opens the editor for the cell from the chip menu', async () => {
      cellNotes = [{ id: 'n1', doctor_id: 'd1', date: today, content: 'Kongress' }];
      const user = userEvent.setup();
      await renderPage();

      fireEvent.contextMenu(await screen.findByTestId(`staff-plan-entry-d1-${today}-s1`));
      await user.click(await screen.findByTestId('shift-marker-edit-note'));

      expect(await screen.findByTestId('staff-plan-note-dialog')).toHaveTextContent('Anna Meyer');
      expect(screen.getByTestId('staff-plan-note-input')).toHaveValue('Kongress');
    });

    it('creates a note from the picker of an empty cell', async () => {
      const user = userEvent.setup();
      await renderPage();

      await user.click(screen.getByTestId('staff-plan-granularity-day'));
      await user.click(screen.getByTestId('staff-plan-nav-next'));

      const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      await user.click(await screen.findByTestId(`staff-plan-add-d2-${tomorrow}`));
      await user.click(screen.getByTestId(`staff-plan-add-d2-${tomorrow}-note`));

      await user.type(await screen.findByTestId('staff-plan-note-input'), 'Kongress');
      await user.click(screen.getByTestId('staff-plan-note-save'));

      expect(createCellNote).toHaveBeenCalledWith({
        doctor_id: 'd2',
        date: tomorrow,
        content: 'Kongress',
      });
    });

    it('saves an edited note instead of creating a second one', async () => {
      cellNotes = [{ id: 'n1', doctor_id: 'd1', date: today, content: 'Kongress' }];
      const user = userEvent.setup();
      await renderPage();

      fireEvent.contextMenu(await screen.findByTestId(`staff-plan-entry-d1-${today}-s1`));
      await user.click(await screen.findByTestId('shift-marker-edit-note'));

      const input = await screen.findByTestId('staff-plan-note-input');
      await user.clear(input);
      await user.type(input, 'Kongress Berlin');
      await user.click(screen.getByTestId('staff-plan-note-save'));

      expect(updateCellNote).toHaveBeenCalledWith('n1', { content: 'Kongress Berlin' });
      expect(createCellNote).not.toHaveBeenCalled();
    });
  });

  it('changes the position of an existing entry from its chip', async () => {
    const user = userEvent.setup();
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));
    await user.click(screen.getByRole('option', { name: /spätdienst/i }));

    expect(assignShift).toHaveBeenCalledWith({
      date: today,
      position: 'Spätdienst',
      doctorId: 'd1',
      replaceShiftId: 's1',
    });
  });

  it('adds another position to a cell that already has an entry', async () => {
    const user = userEvent.setup();
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));
    await user.click(screen.getByRole('button', { name: 'Ergänzen' }));
    await user.click(screen.getByRole('option', { name: /spätdienst/i }));

    expect(assignShift).toHaveBeenCalledWith({
      date: today,
      position: 'Spätdienst',
      doctorId: 'd1',
    });
  });

  it('removes an entry from its chip', async () => {
    const user = userEvent.setup();
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));
    await user.click(screen.getByRole('button', { name: 'Entfernen' }));

    expect(removeShift).toHaveBeenCalledWith('s1');
  });

  it('lists services the employee may not perform in a separate group at the bottom', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-granularity-day'));
    await user.click(screen.getByTestId('staff-plan-nav-next'));

    const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const cell = await screen.findByTestId(`staff-plan-cell-d2-${tomorrow}`);
    await user.click(within(cell).getByRole('button', { name: /dienst eintragen/i }));

    expect(screen.getByText('Dienste')).toBeInTheDocument();
    expect(screen.getByText('Konflikt möglich')).toBeInTheDocument();
    expect(
      screen.getAllByText('Fehlende Pflicht-Qualifikation: Strahlenschutz'),
    ).toHaveLength(2);

    // Warnings belong below the usable options, not above them.
    const groupOrder = screen
      .getAllByText(/^(Dienste|Abwesenheiten|Konflikt möglich)$/)
      .map((heading) => heading.textContent);
    expect(groupOrder).toEqual(['Dienste', 'Abwesenheiten', 'Konflikt möglich']);
  });

  it('omits the conflict group for a qualified employee', async () => {
    const user = userEvent.setup();
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));

    expect(screen.getByText('Dienste')).toBeInTheDocument();
    expect(screen.queryByText('Konflikt möglich')).not.toBeInTheDocument();
  });

  it('keeps the team order by default', async () => {
    await renderPage();
    await screen.findByText('Anna Meyer');

    expect(rowNames()).toEqual(['Anna Meyer', 'Bruno Kern']);
  });

  it('names the period the jump button actually shows', async () => {
    const user = userEvent.setup();
    await renderPage();

    // Week is the default view.
    expect(screen.getByTestId('staff-plan-today')).toHaveTextContent('Diese Woche');

    await user.click(screen.getByTestId('staff-plan-granularity-day'));
    expect(screen.getByTestId('staff-plan-today')).toHaveTextContent('Heute');

    await user.click(screen.getByTestId('staff-plan-granularity-month'));
    expect(screen.getByTestId('staff-plan-today')).toHaveTextContent('Dieser Monat');
  });

  it('jumps back to the current period after navigating away', async () => {
    const user = userEvent.setup();
    await renderPage();

    const currentPeriod = screen.getByTestId('staff-plan-period').textContent;

    await user.click(screen.getByTestId('staff-plan-nav-next'));
    expect(screen.getByTestId('staff-plan-period').textContent).not.toBe(currentPeriod);

    await user.click(screen.getByTestId('staff-plan-today'));
    expect(screen.getByTestId('staff-plan-period').textContent).toBe(currentPeriod);
  });

  it('re-sorts the employee axis by last name from the view menu', async () => {
    const user = userEvent.setup();
    const { container } = await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Nachname (A-Z)' }));

    // Kern sorts before Meyer, so the row order flips — and the label follows
    // the sort: the word on screen is the word the row was ordered by.
    expect(rowNames()).toEqual(['Kern, Bruno', 'Meyer, Anna']);
    expect(updateMe).toHaveBeenCalledWith({ schedule_doctor_sort_mode: 'lastName' });
    expect(container).toBeTruthy();
  });

  it('applies a stored last-name ordering on first render', async () => {
    localStorage.setItem('radioplan_doctorSortMode', JSON.stringify('lastName'));

    await renderPage();
    await screen.findByText('Kern, Bruno');

    expect(rowNames()).toEqual(['Kern, Bruno', 'Meyer, Anna']);
  });

  it('applies the planner\'s own order on first render', async () => {
    profileExtras = {
      schedule_doctor_sort_mode: 'custom',
      schedule_custom_doctor_order: ['d2', 'd1'],
    };

    await renderPage();
    await screen.findByText('Anna Meyer');

    expect(rowNames()).toEqual(['Bruno Kern', 'Anna Meyer']);
  });

  it('arranges the order from the view menu and stores it per planner', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: /Individuell/ }));

    // Choosing the mode opens the arrangement dialog right away.
    expect(await screen.findByText('Reihenfolge der Mitarbeiter')).toBeInTheDocument();
    expect(screen.getByTestId('staff-plan-doctor-order-list')).toBeInTheDocument();

    await user.click(screen.getByTestId('staff-plan-doctor-order-save'));

    // Saving writes the order and the mode to the profile, not to the team order.
    await vi.waitFor(() => {
      expect(updateMe).toHaveBeenCalledWith({ schedule_custom_doctor_order: ['d1', 'd2'] });
      expect(updateMe).toHaveBeenCalledWith({ schedule_doctor_sort_mode: 'custom' });
    });
  });

  it('only offers the arrangement entry while the mode is custom', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    expect(screen.queryByTestId('staff-plan-doctor-order-edit')).not.toBeInTheDocument();

    await user.click(await screen.findByRole('menuitemradio', { name: /Individuell/ }));
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    expect(await screen.findByTestId('staff-plan-doctor-order-edit')).toBeInTheDocument();
  });

  it('does not re-open the dialog when the planner already has an order', async () => {
    profileExtras = {
      schedule_doctor_sort_mode: 'order',
      schedule_custom_doctor_order: ['d2', 'd1'],
    };

    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: /Individuell/ }));

    // Switching back to the mode must not nag: only the explicit entry opens it.
    expect(screen.queryByText('Reihenfolge der Mitarbeiter')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-doctor-order-edit'));
    expect(await screen.findByText('Reihenfolge der Mitarbeiter')).toBeInTheDocument();
  });

  it('shows the service abbreviation by default', async () => {
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`)).toHaveTextContent('RFr');
  });

  describe('hover text', () => {
    it('names the service, its Kürzel, the Zeitfenster and the time', async () => {
      await renderPage();

      const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
      expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`).getAttribute('title'))
        .toContain('Röntgen Früh (RFr) · Früh · 7-14');
    });

    it('names an absence instead of repeating its code', async () => {
      await renderPage();

      const cell = await screen.findByTestId(`staff-plan-cell-d2-${today}`);
      expect(within(cell).getByTestId(`staff-plan-entry-d2-${today}-s2`).getAttribute('title'))
        .toContain('Urlaub');
    });
  });

  describe('marker', () => {
    it('sets a marker on the entry from the right-click menu', async () => {
      const user = userEvent.setup();
      await renderPage();

      const chip = await screen.findByTestId(`staff-plan-entry-d1-${today}-s1`);
      fireEvent.contextMenu(chip);
      await user.click(await screen.findByTestId('shift-marker-option-Mond'));

      expect(updateShiftEntry).toHaveBeenCalledWith('s1', { marker: '🌙' });
    });

    it('renders the stored marker on the chip', async () => {
      const shifts = shiftsFixture();
      shifts[0].marker = '☀️';
      shiftsOverride = shifts;
      await renderPage();

      const chip = await screen.findByTestId(`staff-plan-entry-d1-${today}-s1`);
      expect(within(chip).getByTestId('shift-marker-badge')).toHaveTextContent('☀️');
    });

    it('offers no marker menu in a read-only session', async () => {
      isReadOnly = true;
      profileExtras = { role: 'user', doctor_id: 'd2' };
      await renderPage();

      const cell = await screen.findByTestId(`staff-plan-cell-d2-${today}`);
      fireEvent.contextMenu(within(cell).getByTitle('Urlaub'));

      expect(screen.queryByTestId('shift-marker-menu')).not.toBeInTheDocument();
    });
  });

  it('shows the Zeitfenster name after choosing "Zeitfenster"', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Zeitfenster' }));

    const cell = screen.getByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`)).toHaveTextContent('Früh');
  });

  it('shows the exact time after choosing "Genaue Zeit"', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Genaue Zeit' }));

    const cell = screen.getByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`))
      .toHaveTextContent('7-14');
  });

  it('shows the chosen time in a read-only session', async () => {
    // The chip label is a view preference, not a write permission: a regular
    // account must get the same information as an admin.
    isReadOnly = true;
    profileExtras = { role: 'user', doctor_id: 'd1' };
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Genaue Zeit' }));

    const cell = screen.getByTestId(`staff-plan-cell-d1-${today}`);
    // Read-only chips are plain labels without an entry test id.
    expect(within(cell).getByText('7-14')).toBeInTheDocument();
  });

  it('keeps absence codes whatever the time display is', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Bruno Kern');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Genaue Zeit' }));

    // "Urlaub" has neither a Zeitfenster nor a time, so only its code remains.
    const cell = screen.getByTestId(`staff-plan-cell-d2-${today}`);
    expect(within(cell).getByText('U')).toBeInTheDocument();
  });

  it('remembers the time display across a reload', async () => {
    localStorage.setItem('radioplan_staffPlanChipLabelMode', JSON.stringify('timeslot'));

    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`)).toHaveTextContent('Früh');
  });

  it('takes the time display from the profile, so it follows the user to another device', async () => {
    // No localStorage value: only the profile carries the choice.
    profileExtras = { staff_plan_chip_label_mode: 'time' };

    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    expect(within(cell).getByTestId(`staff-plan-entry-d1-${today}-s1`))
      .toHaveTextContent('7-14');
  });

  it('saves the time display to the profile when it changes', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    updateMe.mockClear();
    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Zeitfenster' }));

    expect(updateMe).toHaveBeenCalledWith({ staff_plan_chip_label_mode: 'timeslot' });
    // The local mirror keeps the choice available before /me answers.
    expect(JSON.parse(localStorage.getItem('radioplan_staffPlanChipLabelMode') ?? 'null'))
      .toBe('timeslot');
  });

  it('stops explaining service codes when the chips show times', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    // The legend maps codes to names; it only applies while codes are shown.
    expect(screen.getByText(/= Röntgen Früh/)).toBeInTheDocument();

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Zeitfenster' }));

    expect(screen.queryByText(/= Röntgen Früh/)).not.toBeInTheDocument();
    // Absence codes keep their explanation — they are shown in every mode.
    expect(screen.getByText(/= Urlaub/)).toBeInTheDocument();
  });

  it('offers the export menu with Excel, PDF and print', async () => {    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));

    expect(screen.getByTestId('staff-plan-export-excel')).toBeInTheDocument();
    expect(screen.getByTestId('staff-plan-export-pdf')).toBeInTheDocument();
    expect(screen.getByTestId('staff-plan-print')).toBeInTheDocument();
  });

  it('offers the service configuration gear and opens it on the Dienste tab', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-workplace-config'));

    expect(await screen.findByText('Konfiguration: Arbeitsplätze & Dienste')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Dienste' })).toHaveAttribute('data-state', 'active');
  });

  it('hides the service configuration gear in a read-only session', async () => {
    isReadOnly = true;

    await renderPage();
    await screen.findByText('Anna Meyer');

    expect(screen.queryByTestId('staff-plan-workplace-config')).not.toBeInTheDocument();
  });

  it('offers the colour settings the Wochenplan uses', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-color-settings'));

    expect(await screen.findByText('Farbeinstellungen')).toBeInTheDocument();
  });

  it('applies a configured workplace colour to the entry chip', async () => {
    colorSettings = [
      { id: 'c1', name: 'Röntgen Früh', category: 'position', bg_color: '#123456', text_color: '#ffffff' },
    ];

    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    const chip = within(cell).getByTestId('staff-plan-entry-d1-' + today + '-s1');

    expect(chip).toHaveStyle({ backgroundColor: '#123456', color: '#ffffff' });
  });

  it('keeps the default chip look without a configured colour', async () => {
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    const chip = within(cell).getByTestId('staff-plan-entry-d1-' + today + '-s1');

    expect(chip.className).toContain('bg-indigo-50');
  });

  it('exports the visible range to Excel', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-excel'));

    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const weekEnd = format(addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), 6), 'yyyy-MM-dd');

    await vi.waitFor(() => {
      expect(exportStaffPlanToExcel).toHaveBeenCalledWith(weekStart, weekEnd, expect.objectContaining({ labelMode: 'full' }));
    });
    expect(downloadExcelFile).toHaveBeenCalledWith(
      'QuJD',
      expect.stringContaining('Mitarbeiterplan_'),
    );
  });

  it('draws the PDF from the data and reports it to the audit trail', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    const [model, options] = savePlanPdf.mock.calls[0];
    expect(model.title).toBe('Mitarbeiterplan');
    expect(model.columns).toHaveLength(7);
    // Rows are employees, not services — the PDF mirrors the page.
    expect(model.sections[0].rows.map((row) => row.label)).toEqual(['Anna Meyer', 'Bruno Kern']);
    expect(options.format).toBe('a4');
    expect(logPlanExport).toHaveBeenCalledWith('staff_plan_pdf', expect.objectContaining({ granularity: 'week' }));
  });

  it('uses A3 for a month export so the day columns stay legible', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-granularity-month'));
    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    const [, options] = savePlanPdf.mock.calls[0];
    expect(options.format).toBe('a3');
  });

  it('writes the full service name into the PDF by default', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    expect(pdfCellOf('Anna Meyer')).toBe('Röntgen Früh');
  });

  it('reads the label mode from the tenant export settings', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'abbreviation' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });
    expect(pdfCellOf('Anna Meyer')).toBe('RFr');
  });

  it('offers the label mode in the export settings, not in the view menu', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    expect(screen.queryByText('Einträge im Export')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-settings'));

    expect(await screen.findByTestId('export-staff-plan-label-mode-select')).toBeInTheDocument();
  });

  it('saves a changed label mode as a tenant setting', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'full' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-settings'));
    await user.click(await screen.findByTestId('export-staff-plan-label-mode-select'));
    await user.click(await screen.findByRole('option', { name: 'Kürzel (RFr)' }));

    await vi.waitFor(() => {
      expect(updateSystemSetting).toHaveBeenCalledWith(
        'set-1',
        { value: 'abbreviation' },
      );
    });
  });

  it('adds a legend to the PDF in abbreviation mode', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'abbreviation' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    const [model] = savePlanPdf.mock.calls[0];
    expect(model.legend).toContain('RFr = Röntgen Früh');
    expect(model.legend).toContain('U = Urlaub');
  });

  it('explains a rotation abbreviation in the legend too', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'abbreviation' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    const [model] = savePlanPdf.mock.calls[0];
    // Rotations never appear in the service picker, but their entries do reach
    // the matrix — so their abbreviation has to be explained as well.
    expect(model.legend).toContain('CT = CT Rotation');
    // The absence codes stay last.
    expect(model.legend?.at(-1)).toBe('NV = Nicht verfügbar');
  });

  it('adds no legend when the cells are written out', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-pdf'));

    await vi.waitFor(() => { expect(savePlanPdf).toHaveBeenCalled(); });

    const [model] = savePlanPdf.mock.calls[0];
    expect(model.legend).toEqual([]);
  });

  it('sends the legend to the Excel export in abbreviation mode', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'abbreviation' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-excel'));

    await vi.waitFor(() => { expect(exportStaffPlanToExcel).toHaveBeenCalled(); });

    const call = exportStaffPlanToExcel.mock.calls[0];
    expect(call[2]?.legend).toContain('RFr = Röntgen Früh');
    expect(call[2]?.legend).toContain('U = Urlaub');
  });

  it('sends no legend to the Excel export when writing names out', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-excel'));

    await vi.waitFor(() => { expect(exportStaffPlanToExcel).toHaveBeenCalled(); });

    expect(exportStaffPlanToExcel.mock.calls[0][2]?.legend).toBeUndefined();
  });

  it('sends the label map to the Excel export in abbreviation mode', async () => {
    systemSettings = [{ id: 'set-1', key: 'staff_plan_export_label_mode', value: 'abbreviation' }];

    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByTestId('staff-plan-export'));
    await user.click(screen.getByTestId('staff-plan-export-excel'));

    await vi.waitFor(() => { expect(exportStaffPlanToExcel).toHaveBeenCalled(); });

    const call = exportStaffPlanToExcel.mock.calls[0];
    expect(call[2]?.labelMode).toBe('abbreviation');
    expect(call[2]?.positionLabels?.['Röntgen Früh']).toBe('RFr');
    // Absences keep their fixed code, not a derived label of the name.
    expect(call[2]?.positionLabels?.Urlaub).toBe('U');
  });
});

describe('StaffPlanPage — Dienstwünsche als Vorschläge', () => {
  /** A noted wish of d2 for tomorrow, which has no entry in the fixture. */
  const tomorrow = () => format(addDays(new Date(), 1), 'yyyy-MM-dd');

  beforeEach(() => {
    assignShift.mockReset();
    removeShift.mockReset();
    updateMe.mockClear();
    systemSettings = [];
    colorSettings = [];
    cellNotes = [];
    isReadOnly = false;
    profileExtras = {};
    shiftsOverride = null;
    wishesOverride = [];
    absenceRequestsOverride = [];
    apiRequest.mockClear();
    localStorage.clear();
  });

  async function showSuggestions() {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');
    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-show-wish-suggestions'));
    return user;
  }

  it('offers the switch in the view menu', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));

    expect(await screen.findByTestId('staff-plan-show-wish-suggestions'))
      .toHaveTextContent('Wünsche als Vorschläge anzeigen');
  });

  it('shows a wanted service as a suggestion in a free cell', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w1', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    expect(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`))
      .toBeInTheDocument();
  });

  it('treats an open (pending) wish the same way', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w2', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'pending', priority: 'medium',
    }];
    await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    expect(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`))
      .toBeInTheDocument();
  });

  it('ignores wishes in a cell that already holds an entry', async () => {
    wishesOverride = [{
      id: 'w3', doctor_id: 'd2', date: today, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    await showSuggestions();

    // d2 has "Urlaub" today, so the day is taken.
    const cell = await screen.findByTestId(`staff-plan-cell-d2-${today}`);
    expect(within(cell).queryByTestId(`staff-plan-wish-suggestion-d2-${today}-Röntgen Früh`))
      .not.toBeInTheDocument();
  });

  it('ignores avoidance and no-service wishes', async () => {
    const date = tomorrow();
    wishesOverride = [
      { id: 'w4', doctor_id: 'd2', date, type: 'avoid_service', position: 'Röntgen Früh', status: 'noted' },
      { id: 'w5', doctor_id: 'd2', date, type: 'no_service', position: null, status: 'noted' },
    ];
    await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    expect(within(cell).queryByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`))
      .not.toBeInTheDocument();
  });

  it('asks before it writes anything', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w6', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`));

    const dialog = await screen.findByTestId('wish-suggestion-dialog');
    expect(dialog).toHaveTextContent('Mitarbeiter hier eintragen?');
    expect(dialog).toHaveTextContent('Bruno Kern');
    // Der Klick allein schreibt nichts.
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('assigns the service after "Ja"', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w6', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`));
    await user.click(await screen.findByTestId('wish-suggestion-insert'));

    await vi.waitFor(() => {
      expect(assignShift).toHaveBeenCalledWith({
        date,
        position: 'Röntgen Früh',
        doctorId: 'd2',
      });
    });
  });

  it('discards the wish after "Nein" without writing a shift', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w6', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`));
    await user.click(await screen.findByTestId('wish-suggestion-discard'));

    await vi.waitFor(() => {
      expect(updateWishRequest).toHaveBeenCalledWith('w6', { status: 'rejected', user_viewed: false });
    });
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('leaves everything untouched after "Abbrechen"', async () => {
    const date = tomorrow();
    wishesOverride = [{
      id: 'w6', doctor_id: 'd2', date, type: 'service', position: 'Röntgen Früh',
      status: 'noted', priority: 'medium',
    }];
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(within(cell).getByTestId(`staff-plan-wish-suggestion-d2-${date}-Röntgen Früh`));
    await user.click(await screen.findByTestId('wish-suggestion-cancel'));

    await vi.waitFor(() => {
      expect(screen.queryByTestId('wish-suggestion-dialog')).not.toBeInTheDocument();
    });
    expect(assignShift).not.toHaveBeenCalled();
    expect(updateWishRequest).not.toHaveBeenCalled();
  });

  /** Eine beantragte Abwesenheit der Person d2 an einem Tag ohne Eintrag. */
  function seedAbsenceRequest(position = 'Urlaub') {
    const date = tomorrow();
    absenceRequestsOverride = [{
      id: 'ar-1',
      source_tenant_doctor_id: 'd2',
      date,
      position,
      status: 'pending',
      reason: 'Hochzeit',
    }];
    return date;
  }

  it('shows a requested absence as a suggestion in a free cell', async () => {
    const date = seedAbsenceRequest();
    await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    const chip = await within(cell).findByTestId(`staff-plan-absence-suggestion-d2-${date}-ar-1`);
    expect(chip).toHaveAttribute('title', expect.stringContaining('Urlaub beantragt'));
  });

  it('asks before deciding an absence request', async () => {
    const date = seedAbsenceRequest();
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(await within(cell).findByTestId(`staff-plan-absence-suggestion-d2-${date}-ar-1`));

    const dialog = await screen.findByTestId('wish-suggestion-dialog');
    expect(dialog).toHaveTextContent('Abwesenheit eintragen?');
    expect(dialog).toHaveTextContent('Bruno Kern');
    expect(screen.getByTestId('wish-suggestion-discard')).toHaveTextContent('Nein (Antrag ablehnen)');
    // Der Klick allein schreibt nichts.
    expect(apiRequest).not.toHaveBeenCalledWith(expect.stringContaining('/api/absence-requests/ar-1'), expect.anything());
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('approves the absence request after "Ja"', async () => {
    const date = seedAbsenceRequest();
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(await within(cell).findByTestId(`staff-plan-absence-suggestion-d2-${date}-ar-1`));
    await user.click(await screen.findByTestId('wish-suggestion-insert'));

    await vi.waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith(
        '/api/absence-requests/ar-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
    // „Ja“ genehmigt den Antrag — es wird kein Dienst geschrieben.
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('rejects the absence request after "Nein"', async () => {
    const date = seedAbsenceRequest();
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(await within(cell).findByTestId(`staff-plan-absence-suggestion-d2-${date}-ar-1`));
    await user.click(await screen.findByTestId('wish-suggestion-discard'));

    await vi.waitFor(() => {
      expect(apiRequest).toHaveBeenCalledWith(
        '/api/absence-requests/ar-1',
        expect.objectContaining({ method: 'PATCH' }),
      );
    });
    expect(assignShift).not.toHaveBeenCalled();
  });

  it('leaves an absence request untouched after "Abbrechen"', async () => {
    const date = seedAbsenceRequest();
    const user = await showSuggestions();

    const cell = await screen.findByTestId(`staff-plan-cell-d2-${date}`);
    await user.click(await within(cell).findByTestId(`staff-plan-absence-suggestion-d2-${date}-ar-1`));
    await user.click(await screen.findByTestId('wish-suggestion-cancel'));

    await vi.waitFor(() => {
      expect(screen.queryByTestId('wish-suggestion-dialog')).not.toBeInTheDocument();
    });
    expect(apiRequest).not.toHaveBeenCalledWith(expect.stringContaining('/api/absence-requests/ar-1'), expect.anything());
  });

  it('remembers the switch as view state', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    updateMe.mockClear();
    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-show-wish-suggestions'));

    await vi.waitFor(() => {
      const stored = updateMe.mock.calls
        .map(([patch]) => patch?.view_preferences as { staffPlan?: { showWishSuggestions?: boolean } } | undefined)
        .find((preferences) => preferences?.staffPlan);
      expect(stored?.staffPlan?.showWishSuggestions).toBe(true);
    });
  });
});

describe('fixture dates', () => {
  it('keeps the rotation inside the visible week, on another day than today', () => {
    // The suite renders the week view by default, so an entry outside the
    // current week is invisible and its assertions fail for the wrong reason.
    // "today + 3" only held Monday–Thursday; this pins the invariant instead of
    // the offset, which is what made the failure look like a broken feature.
    const weekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
    const weekEnd = format(endOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');

    expect(rotationDay >= weekStart).toBe(true);
    expect(rotationDay <= weekEnd).toBe(true);
    expect(rotationDay).not.toBe(today);
  });
});

/**
 * Rotations are a separate roster: they are not offered in the cell picker
 * unless the planner asks for them in the header. The switch is remembered like
 * the period, because "I schedule rotations from here" does not change hourly.
 */
describe('StaffPlanPage — rotations in the cell picker', () => {
  beforeEach(() => {
    assignShift.mockReset();
    removeShift.mockReset();
    updateMe.mockClear();
    systemSettings = [];
    colorSettings = [];
    isReadOnly = false;
    profileExtras = {};
    localStorage.clear();
  });

  it('does not offer rotations by default', async () => {
    const user = userEvent.setup();
    await renderPage();

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));

    expect(screen.getByText('Dienste')).toBeInTheDocument();
    expect(screen.queryByText('Rotationen')).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /CT Rotation/ })).not.toBeInTheDocument();
  });

  it('offers the rotation group once the header switch is on', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-allow-rotations'));

    const cell = await screen.findByTestId(`staff-plan-cell-d1-${today}`);
    await user.click(within(cell).getByRole('button', { name: 'RFr' }));

    expect(screen.getByText('Rotationen')).toBeInTheDocument();
    // The option label is the rotation's own abbreviation; the full name sits
    // underneath it as the description.
    expect(screen.getAllByText('CT').length).toBeGreaterThan(0);
    expect(screen.getAllByText('CT Rotation').length).toBeGreaterThan(0);
  });

  it('assigns the rotation it offers', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-allow-rotations'));

    await user.click(screen.getByTestId('staff-plan-granularity-day'));
    await user.click(screen.getByTestId('staff-plan-nav-next'));
    const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
    const cell = await screen.findByTestId(`staff-plan-cell-d2-${tomorrow}`);
    await user.click(within(cell).getByRole('button', { name: /dienst eintragen/i }));

    await user.click(screen.getByRole('option', { name: /ct rotation/i }));

    expect(assignShift).toHaveBeenCalledWith({
      date: tomorrow,
      position: 'CT Rotation',
      doctorId: 'd2',
    });
  });

  it('remembers the switch as view state', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    updateMe.mockClear();
    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-allow-rotations'));

    // The bridge writes the whole page state; showRotations travels with it.
    await vi.waitFor(() => {
      const stored = updateMe.mock.calls
        .map(([patch]) => patch?.view_preferences as { staffPlan?: { showRotations?: boolean } } | undefined)
        .find((preferences) => preferences?.staffPlan);
      expect(stored?.staffPlan?.showRotations).toBe(true);
    });
  });

  it('renders a rotation that the Wochenplan set with its own abbreviation', async () => {
    await renderPage();
    await screen.findByText('Anna Meyer');

    // s3 (CT Rotation, another day of this week) comes from the Wochenplan. Its
    // chip carries the workplace's short_name, not the full name — that is what
    // the planner reads in a narrow column.
    const cell = screen.getByTestId(`staff-plan-cell-d1-${rotationDay}`);
    expect(within(cell).getByRole('button', { name: 'CT' })).toBeInTheDocument();
    // Not the generic label mode fallback: the full name only appears in the
    // tooltip.
    expect(within(cell).queryByText('CT Rotation')).not.toBeInTheDocument();
  });

  it('labels a rotation with its default window and explains it in the legend', async () => {
    localStorage.setItem('radioplan_staffPlanChipLabelMode', JSON.stringify('timeslot'));
    await renderPage();
    await screen.findByText('Anna Meyer');

    const chip = screen.getByTestId(`staff-plan-entry-d1-${rotationDay}-s3`);

    // In "Zeitfenster" mode the chip shows the window, and the default window
    // is short enough to fit: F1, not "Standard".
    expect(chip).toHaveTextContent('F1');
    // The name alone would say nothing, so the legend pairs it with its hours.
    const legend = screen.getByTestId('staff-plan-legend');
    expect(legend).toHaveTextContent('F1');
    expect(legend).toHaveTextContent('7-15:30');
  });

  it('explains the service window in the legend as well', async () => {
    localStorage.setItem('radioplan_staffPlanChipLabelMode', JSON.stringify('timeslot'));
    await renderPage();
    await screen.findByText('Anna Meyer');

    // "Früh" comes from the visible workplaces too, so both are explained.
    const legend = screen.getByTestId('staff-plan-legend');
    expect(legend).toHaveTextContent('F1');
    expect(legend).toHaveTextContent('Früh');
  });

  it('explains the rotation abbreviation in the legend only while enabled', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByText('Anna Meyer');

    // Off by default: the cells cannot show it, so the legend stays silent.
    expect(screen.queryByText(/= CT Rotation/)).not.toBeInTheDocument();

    await user.click(screen.getByTestId('staff-plan-view-settings'));
    await user.click(await screen.findByTestId('staff-plan-allow-rotations'));

    expect(await screen.findByText(/= CT Rotation/)).toBeInTheDocument();
  });

  it('shows the team to a regular user by default', async () => {
    isReadOnly = true;
    profileExtras = { role: 'user', doctor_id: 'd1' };
    await renderPage();

    expect(await screen.findByText('Anna Meyer')).toBeInTheDocument();
    expect(screen.getByText('Bruno Kern')).toBeInTheDocument();
  });

  it('shows a regular user only their own row once the visibility right is revoked', async () => {
    isReadOnly = true;
    profileExtras = {
      role: 'user',
      doctor_id: 'd1',
      permissions: { can_view_other_schedules: false },
    };
    await renderPage();

    expect(await screen.findByText('Anna Meyer')).toBeInTheDocument();
    expect(screen.queryByText('Bruno Kern')).not.toBeInTheDocument();
  });
});

/** Employee names in the order the rows are rendered. */
function rowNames(): string[] {
  return screen.getAllByRole('rowheader').map((cell) => (
    cell.querySelector('.truncate')?.textContent ?? ''
  ));
}

/**
 * The exported cell of one employee on the column that holds `dayIndex`
 * (Monday-first, matching `todayIndexInWeek`).
 *
 * Deliberately not "the first non-empty cell": the fixture carries a second
 * entry on another day of the same week, so a positional lookup would assert
 * against whichever entry happens to come first in the week.
 */
function pdfCellOf(label: string, dayIndex: number = todayIndexInWeek): string {
  const [model] = savePlanPdf.mock.calls[0];
  const row = model.sections[0].rows.find((entry) => entry.label === label);
  return row?.cells?.[dayIndex] ?? '';
}
