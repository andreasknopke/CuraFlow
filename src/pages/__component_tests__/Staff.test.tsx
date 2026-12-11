/**
 * CuraFlow — Team page ordering tests.
 *
 * The inline drag handle must be available for both orderable modes — the
 * shared team order ('order') and the personal order ('custom') — and hidden
 * for the alphabetical modes, where a drag has no meaningful target.
 *
 * @module pages/__component_tests__/Staff
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { renderWithProviders } from '@/test-utils/renderWithProviders';

const { updateMe, doctorUpdate, state } = vi.hoisted(() => ({
  updateMe: vi.fn(() => Promise.resolve(null)),
  doctorUpdate: vi.fn(() => Promise.resolve({})),
  state: {
    doctors: [] as Array<Record<string, unknown>>,
    sortMode: 'order',
    customOrder: [] as string[],
  },
}));

vi.mock('@/api/client', () => ({
  db: {
    Doctor: {
      list: () => Promise.resolve(state.doctors),
      update: doctorUpdate,
      create: vi.fn(() => Promise.resolve({ id: 'new' })),
      delete: vi.fn(() => Promise.resolve({})),
    },
    DoctorQualification: {
      list: () => Promise.resolve([]),
      create: vi.fn(() => Promise.resolve({})),
    },
    ColorSetting: { list: () => Promise.resolve([]) },
    Qualification: { list: () => Promise.resolve([]) },
    SystemSetting: { list: () => Promise.resolve([]) },
  },
  api: { request: vi.fn(() => Promise.resolve({})) },
}));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    isReadOnly: false,
    user: {
      id: 'u1',
      role: 'admin',
      schedule_doctor_sort_mode: state.sortMode,
      schedule_custom_doctor_order: state.customOrder,
    },
    can: () => true,
    updateMe,
  }),
}));

vi.mock('@/components/settings/TeamRoleSettings', () => ({
  default: () => null,
  useTeamRoles: () => ({ rolePriority: {} }),
}));
vi.mock('@/components/settings/QualificationManagement', () => ({ default: () => null }));
vi.mock('@/components/staff/StaffingPlanTable', () => ({ default: () => null }));
vi.mock('@/components/staff/DoctorForm', () => ({ default: () => null }));
vi.mock('@/components/staff/QualificationOverview', () => ({ default: () => null }));
vi.mock('@/components/staff/BulkLoginDialog', () => ({ default: () => null }));
vi.mock('@/components/staff/DoctorQualificationEditor', () => ({
  DoctorQualificationBadges: () => null,
}));
vi.mock('@/components/staff/centralLinkSync', () => ({
  syncTenantDoctorCentralLink: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/components/dbTokenStorage', () => ({ getActiveTokenId: () => 'token' }));
vi.mock('@/components/utils/dbTracker', () => ({ trackDbChange: vi.fn() }));
vi.mock('@/hooks/useQualifications', () => ({
  useQualifications: () => ({ qualifications: [], qualificationMap: {}, isLoading: false }),
  useAllDoctorQualifications: () => ({ byDoctor: {}, isLoading: false }),
}));

import StaffPage from '@/pages/Staff';

const baseDoctors = [
  { id: 'd1', name: 'Anna Meyer', initials: 'AM', role: 'MFA', order: 0, is_active: true },
  { id: 'd2', name: 'Bruno Kern', initials: 'BK', role: 'MFA', order: 1, is_active: true },
  { id: 'd3', name: 'Clara Weiß', initials: 'CW', role: 'MFA', order: 2, is_active: true },
];

async function renderPage() {
  renderWithProviders(<StaffPage />, { withAuthProvider: false });
  await waitFor(() => {
    expect(screen.getByTestId('staff-doctor-list')).toBeInTheDocument();
  });
}

describe('Staff page inline drag handle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.doctors = [...baseDoctors];
    state.sortMode = 'order';
    state.customOrder = [];
  });

  it('shows the drag handle in team-order mode', async () => {
    state.sortMode = 'order';
    await renderPage();
    expect(screen.getByTestId('staff-doctor-drag-d1')).toBeInTheDocument();
    expect(screen.getByTestId('staff-doctor-drag-d3')).toBeInTheDocument();
  });

  it('shows the drag handle in personal ("Individuell") mode', async () => {
    state.sortMode = 'custom';
    state.customOrder = ['d3', 'd1', 'd2'];
    await renderPage();
    // Regression: the handle used to be disabled here, forcing the dialog.
    expect(screen.getByTestId('staff-doctor-drag-d1')).toBeInTheDocument();
    expect(screen.getByTestId('staff-doctor-drag-d3')).toBeInTheDocument();
  });

  it('hides the drag handle in alphabetical modes', async () => {
    state.sortMode = 'lastName';
    await renderPage();
    expect(screen.queryByTestId('staff-doctor-drag-d1')).not.toBeInTheDocument();
  });
});

describe('Staff page list controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.sortMode = 'order';
    state.customOrder = [];
  });

  it('filters the roster by the search term', async () => {
    state.doctors = [...baseDoctors];
    await renderPage();

    fireEvent.change(screen.getByTestId('staff-search'), { target: { value: 'bruno' } });

    expect(screen.getByText('Bruno Kern')).toBeInTheDocument();
    expect(screen.queryByText('Anna Meyer')).not.toBeInTheDocument();
    expect(screen.getByText('1 von 3 Mitarbeitern')).toBeInTheDocument();
  });

  it('paginates the roster and keeps the footer count in sync', async () => {
    state.doctors = Array.from({ length: 12 }, (_, index) => ({
      id: `p${index}`,
      name: `Person ${index + 1}`,
      initials: `P${index + 1}`,
      role: 'MFA',
      order: index,
      is_active: true,
    }));
    await renderPage();

    expect(screen.getByText('Zeige 1–10 von 12 Mitarbeitern')).toBeInTheDocument();
    expect(screen.queryByText('Person 11')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Nächste Seite'));

    expect(await screen.findByText('Person 11')).toBeInTheDocument();
    expect(screen.getByText('Zeige 11–12 von 12 Mitarbeitern')).toBeInTheDocument();
    expect(screen.queryByText('Person 1')).not.toBeInTheDocument();
  });

  it('switches between the table and the grid view', async () => {
    state.doctors = [...baseDoctors];
    await renderPage();

    fireEvent.click(screen.getByTestId('staff-view-grid'));
    expect(screen.getByTestId('staff-doctor-list').tagName).toBe('DIV');

    fireEvent.click(screen.getByTestId('staff-view-list'));
    expect(screen.getByTestId('staff-doctor-list').tagName).toBe('TBODY');
  });
});
