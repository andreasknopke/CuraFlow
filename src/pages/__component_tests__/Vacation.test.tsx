import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addDays, format } from 'date-fns';

import { renderWithProviders } from '@/test-utils/renderWithProviders';

// ─── Fixtures (flipped per test) ─────────────────────────────────────────────

const doctors = [
  {
    id: 'd1',
    name: 'Anna Meyer',
    initials: 'AM',
    role: 'Pflegefachkraft',
    order: 1,
    is_active: true,
    central_employee_id: 'e1',
    vacation_days: 30,
  },
];

/** Tenant ShiftEntry rows for the displayed year. */
let shiftsFixture: Array<{ id: string; doctor_id: string; date: string; position: string }> = [];

/** Pool shifts from the central DB (visible-shifts endpoint). */
let poolShiftsFixture: Array<Record<string, unknown>> = [];

/** Rotation assignments/workplaces from the central DB (visible-rotations). */
let rotationsFixture: { workplaces: Array<Record<string, unknown>>; assignments: Array<Record<string, unknown>> } = {
  workplaces: [],
  assignments: [],
};

const bulkDelete = vi.fn((_ids: string[]) => Promise.resolve({}));
const bulkCreate = vi.fn((data: unknown) => Promise.resolve(data));
const deleteShift = vi.fn((_id: string) => Promise.resolve({}));
const checkAndCreate = vi.fn((_model: string, _data: unknown, _opts?: unknown) => Promise.resolve({}));
const checkAndUpdate = vi.fn((_model: string, _id: string, _data: unknown, _opts?: unknown) => Promise.resolve({}));
const deleteGroupShift = vi.fn((_groupId: string, _shiftId: string) => Promise.resolve({}));
const deleteRotationAssignment = vi.fn((_groupId: string, _assignmentId: string) => Promise.resolve({}));
const getVisiblePoolShifts = vi.fn((_params: unknown) => Promise.resolve({ shifts: poolShiftsFixture }));
const getVisibleRotations = vi.fn((_params: unknown) => Promise.resolve({ ...rotationsFixture, releasedAssignments: [], demands: [] }));
const exportVacationToExcel = vi.fn((_year: number, _doctorIds?: string[]) => Promise.resolve({ file: 'QuJD' }));
const logPlanExport = vi.fn((_type: string, _scope?: Record<string, unknown>) => Promise.resolve({ success: true }));
const savePlanPdf = vi.fn((_model: Record<string, unknown>, _options: Record<string, unknown>) => {});
const downloadExcelFile = vi.fn();

const apiRequest = vi.fn((url: string) => {
  if (url.startsWith('/api/master/employees')) return Promise.resolve({ employees: [] });
  if (url.startsWith('/api/vacation/entitlements')) return Promise.resolve({ entitlements: {} });
  if (url.startsWith('/api/vacation/shift-entitlement')) return Promise.resolve(null);
  if (url.startsWith('/api/vacation/central-absences')) {
    return Promise.resolve({ absences: [], shift_vacation_dates: [] });
  }
  if (url.startsWith('/api/vacation/tisoware-refresh')) return Promise.resolve({ skipped: true });
  if (url.startsWith('/api/absence-requests')) return Promise.resolve({ requests: [] });
  return Promise.resolve({});
});

vi.mock('@/api/client', () => ({
  db: {
    Doctor: { list: () => Promise.resolve(doctors) },
    ShiftEntry: {
      filter: () => Promise.resolve(shiftsFixture),
      bulkCreate: (data: unknown) => bulkCreate(data),
      bulkDelete: (ids: string[]) => bulkDelete(ids),
      delete: (id: string) => deleteShift(id),
    },
    SystemSetting: { list: () => Promise.resolve([]) },
    ColorSetting: { list: () => Promise.resolve([]) },
    StaffingPlanEntry: { filter: () => Promise.resolve([]) },
  },
  planDb: {
    schedule: {
      ShiftEntry: {
        filter: () => Promise.resolve(shiftsFixture),
        bulkCreate: (data: unknown) => bulkCreate(data),
        bulkDelete: (ids: string[]) => bulkDelete(ids),
        delete: (id: string) => deleteShift(id),
      },
    },
  },
  api: {
    request: (url: string) => apiRequest(url),
    checkAndCreate: (model: string, data: unknown, opts?: unknown) => checkAndCreate(model, data, opts),
    checkAndUpdate: (model: string, id: string, data: unknown, opts?: unknown) =>
      checkAndUpdate(model, id, data, opts),
    getVisiblePoolShifts: (params: unknown) => getVisiblePoolShifts(params),
    getVisibleRotations: (params: unknown) => getVisibleRotations(params),
    deleteGroupShift: (groupId: string, shiftId: string) => deleteGroupShift(groupId, shiftId),
    deleteRotationAssignment: (groupId: string, assignmentId: string) =>
      deleteRotationAssignment(groupId, assignmentId),
    exportVacationToExcel: (year: number, doctorIds?: string[]) => exportVacationToExcel(year, doctorIds),
    logPlanExport: (type: string, scope?: Record<string, unknown>) => logPlanExport(type, scope),
  },
}));

vi.mock('@/components/schedule/planPdf', () => ({ savePlanPdf }));
vi.mock('@/utils/excelDownload', () => ({ downloadExcelFile }));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isReadOnly: false,
    user: { id: 'u1', role: 'admin' },
    can: () => true,
    updateMe: vi.fn(() => Promise.resolve(null)),
  }),
}));

vi.mock('@/components/useHolidays', () => ({
  useHolidays: () => ({ isPublicHoliday: () => false, isSchoolHoliday: () => false }),
}));

vi.mock('@/hooks/useQualifications', () => ({
  useQualifications: () => ({ qualificationMap: {}, qualifications: [], isLoading: false }),
  useAllDoctorQualifications: () => ({ byDoctor: {}, isLoading: false }),
}));

vi.mock('@/components/settings/TeamRoleSettings', () => ({
  useTeamRoles: () => ({ rolePriority: {} }),
}));

vi.mock('@/components/settings/SectionConfigDialog', () => ({
  useSectionConfig: () => ({
    config: null,
    getSectionName: (name: string) => name,
    getSectionOrder: () => [],
  }),
}));

/** Future date in the displayed (current) year so the day cell is rendered. */
const futureDate = (() => {
  const now = new Date();
  const candidate = addDays(now, 10);
  const clamped = candidate.getFullYear() === now.getFullYear() ? candidate : new Date(now.getFullYear(), 11, 31);
  return format(clamped < now ? now : clamped, 'yyyy-MM-dd');
})();
const dayTestId = `vacation-day-${futureDate}`;
/** 'Nicht verfügbar' → testid slug (same transform as the type buttons). */
const nichtVerfugbarTestId = 'vacation-type-nicht-verf-gbar';

async function renderPage() {
  const { default: VacationPage } = await import('@/pages/Vacation');
  // AuthProvider is mocked, so the wrapper must not mount the real one.
  return renderWithProviders(<VacationPage />, { withAuthProvider: false });
}

async function openPlannerInNichtVerfuegbarMode() {
  await renderPage();
  // Wait for the year grid of the auto-selected doctor to appear.
  await screen.findByTestId(dayTestId);
  await userEvent.click(screen.getByTestId(nichtVerfugbarTestId));
}

describe('Vacation planner conflict detection', () => {
  beforeEach(() => {
    shiftsFixture = [];
    poolShiftsFixture = [];
    rotationsFixture = { workplaces: [], assignments: [] };
    bulkDelete.mockClear();
    bulkCreate.mockClear();
    deleteShift.mockClear();
    checkAndCreate.mockClear();
    checkAndUpdate.mockClear();
    deleteGroupShift.mockClear();
    deleteRotationAssignment.mockClear();
    getVisiblePoolShifts.mockClear();
    getVisibleRotations.mockClear();
    apiRequest.mockClear();
    exportVacationToExcel.mockClear();
    logPlanExport.mockClear();
    savePlanPdf.mockClear();
    downloadExcelFile.mockClear();
    localStorage.clear();
  });

  it('opens the conflict dialog when a work shift hides behind an absence row', async () => {
    // Regression: the day carried an auto-generated 'Nicht verfügbar' row in
    // front of a real work shift. Only existingShifts[0] was evaluated, so the
    // planner silently overwrote the day without ever showing the conflict.
    shiftsFixture = [
      { id: 's-absence', doctor_id: 'd1', date: futureDate, position: 'Nicht verfügbar' },
      { id: 's-work', doctor_id: 'd1', date: futureDate, position: 'Frühdienst' },
    ];

    await openPlannerInNichtVerfuegbarMode();
    await userEvent.click(screen.getByTestId(dayTestId));

    const dialog = await screen.findByTestId('vacation-conflict-dialog');
    expect(dialog).toBeInTheDocument();
    // The hidden work shift is listed as a delete conflict.
    expect(within(dialog).getByText('Frühdienst')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('vacation-conflict-confirm'));

    await waitFor(() => expect(bulkDelete).toHaveBeenCalled());
    expect(bulkDelete).toHaveBeenCalledWith(expect.arrayContaining(['s-absence', 's-work']));
    await waitFor(() =>
      expect(checkAndCreate).toHaveBeenCalledWith(
        'ShiftEntry',
        { date: futureDate, position: 'Nicht verfügbar', doctor_id: 'd1' },
        { uniqueKeys: ['date', 'doctor_id'] },
      ),
    );
  });

  it('detects a pool shift as conflict and deletes it via the group endpoint', async () => {
    // Pool shifts live only in the central DB; the planner must see them.
    shiftsFixture = [
      { id: 's-absence', doctor_id: 'd1', date: futureDate, position: 'Nicht verfügbar' },
    ];
    poolShiftsFixture = [
      {
        id: 'p1',
        shared_workplace_id: 'sw1',
        group_id: 'g1',
        date: `${futureDate} 07:00:00`,
        employee_id: 'e1',
        employee_name: 'Anna Meyer',
        workplace_name: 'Station Ost',
        affects_availability: true,
        canWrite: true,
      },
    ];

    await openPlannerInNichtVerfuegbarMode();
    await userEvent.click(screen.getByTestId(dayTestId));

    const dialog = await screen.findByTestId('vacation-conflict-dialog');
    expect(within(dialog).getByText('Station Ost (Pool)')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('vacation-conflict-confirm'));

    await waitFor(() => expect(deleteGroupShift).toHaveBeenCalledWith('g1', 'p1'));
    await waitFor(() => expect(bulkDelete).toHaveBeenCalledWith(['s-absence']));
    await waitFor(() =>
      expect(checkAndCreate).toHaveBeenCalledWith(
        'ShiftEntry',
        { date: futureDate, position: 'Nicht verfügbar', doctor_id: 'd1' },
        { uniqueKeys: ['date', 'doctor_id'] },
      ),
    );
  });

  it('detects a rotation assignment as conflict and deletes it via the rotation endpoint', async () => {
    shiftsFixture = [];
    rotationsFixture = {
      workplaces: [{ id: 'rw1', group_id: 'g2', name: 'CT Rotation', canManage: true }],
      assignments: [
        {
          id: 'ra1',
          rotation_workplace_id: 'rw1',
          group_id: 'g2',
          date: `${futureDate}T00:00:00.000Z`,
          employee_id: 'd1', // tenant doctor id is also accepted
          workplace_name: 'CT Rotation',
          canManage: true,
        },
      ],
    };

    await openPlannerInNichtVerfuegbarMode();
    await userEvent.click(screen.getByTestId(dayTestId));

    const dialog = await screen.findByTestId('vacation-conflict-dialog');
    expect(within(dialog).getByText('CT Rotation (Pool)')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('vacation-conflict-confirm'));

    await waitFor(() => expect(deleteRotationAssignment).toHaveBeenCalledWith('g2', 'ra1'));
    await waitFor(() =>
      expect(checkAndCreate).toHaveBeenCalledWith(
        'ShiftEntry',
        { date: futureDate, position: 'Nicht verfügbar', doctor_id: 'd1' },
        { uniqueKeys: ['date', 'doctor_id'] },
      ),
    );
  });

  it('ignores pool shifts that do not affect availability', async () => {
    // affects_availability === false → the assignment does not block the day;
    // the planner must overwrite the absence silently (no dialog).
    shiftsFixture = [
      { id: 's-absence', doctor_id: 'd1', date: futureDate, position: 'Krank' },
    ];
    poolShiftsFixture = [
      {
        id: 'p1',
        group_id: 'g1',
        date: futureDate,
        employee_id: 'e1',
        workplace_name: 'Fortbildung',
        affects_availability: false,
        canWrite: true,
      },
    ];

    await openPlannerInNichtVerfuegbarMode();
    await userEvent.click(screen.getByTestId(dayTestId));

    // Absence-only day → silent overwrite (checkAndUpdate), no dialog.
    await waitFor(() =>
      expect(checkAndUpdate).toHaveBeenCalledWith(
        'ShiftEntry',
        's-absence',
        { position: 'Nicht verfügbar' },
        expect.anything(),
      ),
    );
    expect(screen.queryByTestId('vacation-conflict-dialog')).not.toBeInTheDocument();
    expect(deleteGroupShift).not.toHaveBeenCalled();
  });

  it('toggles off a plain absence when no work or pool entry exists', async () => {
    shiftsFixture = [
      { id: 's-absence', doctor_id: 'd1', date: futureDate, position: 'Nicht verfügbar' },
    ];

    await openPlannerInNichtVerfuegbarMode();
    await userEvent.click(screen.getByTestId(dayTestId));

    await waitFor(() => expect(bulkDelete).toHaveBeenCalledWith(['s-absence']));
    expect(screen.queryByTestId('vacation-conflict-dialog')).not.toBeInTheDocument();
    expect(checkAndCreate).not.toHaveBeenCalled();
  });
});

interface PdfModel {
  title: string;
  subtitle: string;
  labelHeader: string;
  columns: string[];
  sections: Array<{ title: string; rows: Array<{ label: string; cells: string[] }> }>;
  legend: string[];
}

describe('Vacation planner export', () => {
  /** April 15 of the displayed year — always inside the exported range. */
  const exportDate = format(new Date(new Date().getFullYear(), 3, 15), 'yyyy-MM-dd');

  beforeEach(() => {
    shiftsFixture = [];
    poolShiftsFixture = [];
    rotationsFixture = { workplaces: [], assignments: [] };
    localStorage.clear();
  });

  it('offers Excel, PDF and print in the header without the schedule export settings', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await screen.findByTestId('vacation-export'));

    expect(screen.getByTestId('vacation-export-excel')).toBeInTheDocument();
    expect(screen.getByTestId('vacation-export-pdf')).toBeInTheDocument();
    expect(screen.getByTestId('vacation-print')).toBeInTheDocument();
    expect(screen.queryByTestId('vacation-export-settings')).not.toBeInTheDocument();
  });

  it('exports the selected employee of the single view to Excel', async () => {
    const user = userEvent.setup();
    await renderPage();
    await screen.findByTestId(dayTestId);

    await user.click(screen.getByTestId('vacation-export'));
    await user.click(screen.getByTestId('vacation-export-excel'));

    const year = new Date().getFullYear();
    await waitFor(() => {
      expect(exportVacationToExcel).toHaveBeenCalledWith(year, ['d1']);
    });
    expect(downloadExcelFile).toHaveBeenCalledWith('QuJD', `Abwesenheiten_${year}.xlsx`);
  });

  it('draws the PDF from the data and reports it to the audit trail', async () => {
    const user = userEvent.setup();
    shiftsFixture = [
      { id: 's-u', doctor_id: 'd1', date: exportDate, position: 'Urlaub' },
      { id: 's-k', doctor_id: 'd1', date: format(new Date(new Date().getFullYear(), 3, 16), 'yyyy-MM-dd'), position: 'Krank' },
    ];
    await renderPage();
    await screen.findByTestId(dayTestId);

    await user.click(screen.getByTestId('vacation-export'));
    await user.click(screen.getByTestId('vacation-export-pdf'));

    expect(savePlanPdf).toHaveBeenCalledTimes(1);
    const [model, options] = savePlanPdf.mock.calls[0] as unknown as [PdfModel, { fileName: string; format: string }];
    expect(model.title).toBe('Abwesenheiten');
    expect(model.sections).toHaveLength(12);
    expect(model.columns).toHaveLength(31);
    expect(model.sections[3].rows[0].label).toBe('Anna Meyer');
    expect(model.sections[3].rows[0].cells[14]).toBe('U');
    expect(model.sections[3].rows[0].cells[15]).toBe('K');
    expect(model.legend).toEqual(expect.arrayContaining(['U = Urlaub', 'K = Krank']));
    expect(options.fileName).toBe(`Abwesenheiten_${new Date().getFullYear()}.pdf`);
    expect(options.format).toBe('a3');
    expect(logPlanExport).toHaveBeenCalledWith(
      'vacation_pdf',
      expect.objectContaining({ year: new Date().getFullYear(), doctorIds: ['d1'] }),
    );
  });

  it('prints the page', async () => {
    const user = userEvent.setup();
    const printMock = vi.fn();
    vi.stubGlobal('print', printMock);
    try {
      await renderPage();
      await screen.findByTestId(dayTestId);

      await user.click(screen.getByTestId('vacation-export'));
      await user.click(screen.getByTestId('vacation-print'));

      expect(printMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
