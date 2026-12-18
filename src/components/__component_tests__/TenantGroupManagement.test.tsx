import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import TenantGroupManagement from '@/components/admin/TenantGroupManagement';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
  listGroups: vi.fn(),
  request: vi.fn(),
  listGroupMembers: vi.fn(),
  listSharedWorkplaces: vi.fn(),
  createSharedWorkplace: vi.fn(),
  updateSharedWorkplace: vi.fn(),
  deleteSharedWorkplace: vi.fn(),
  addGroupMember: vi.fn(),
  removeGroupMember: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  deleteGroup: vi.fn(),
  listRotationGroups: vi.fn(),
  listRotationGroupMembers: vi.fn(),
  listRotationWorkplaces: vi.fn(),
  listRotationTimeslots: vi.fn(),
  createRotationTimeslot: vi.fn(),
  deleteRotationTimeslot: vi.fn(),
  listRotationTimeslotTemplates: vi.fn(),
  createRotationTimeslotTemplate: vi.fn(),
  deleteRotationTimeslotTemplate: vi.fn(),
  applyRotationTimeslotTemplate: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    listGroups: mocks.listGroups,
    request: mocks.request,
    listGroupMembers: mocks.listGroupMembers,
    listSharedWorkplaces: mocks.listSharedWorkplaces,
    createSharedWorkplace: mocks.createSharedWorkplace,
    updateSharedWorkplace: mocks.updateSharedWorkplace,
    deleteSharedWorkplace: mocks.deleteSharedWorkplace,
    addGroupMember: mocks.addGroupMember,
    removeGroupMember: mocks.removeGroupMember,
    createGroup: mocks.createGroup,
    updateGroup: mocks.updateGroup,
    deleteGroup: mocks.deleteGroup,
    listRotationGroups: mocks.listRotationGroups,
    listRotationGroupMembers: mocks.listRotationGroupMembers,
    listRotationWorkplaces: mocks.listRotationWorkplaces,
    listRotationTimeslots: mocks.listRotationTimeslots,
    createRotationTimeslot: mocks.createRotationTimeslot,
    deleteRotationTimeslot: mocks.deleteRotationTimeslot,
    listRotationTimeslotTemplates: mocks.listRotationTimeslotTemplates,
    createRotationTimeslotTemplate: mocks.createRotationTimeslotTemplate,
    deleteRotationTimeslotTemplate: mocks.deleteRotationTimeslotTemplate,
    applyRotationTimeslotTemplate: mocks.applyRotationTimeslotTemplate,
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

describe('TenantGroupManagement', () => {
  let originalConfirm: any;

  beforeEach(() => {
    originalConfirm = window.confirm;
    Object.values(mocks).forEach((mock) => mock.mockReset());

    mocks.listGroups.mockResolvedValue({
      groups: [
        {
          id: 1,
          name: 'Innere Klinik Verbund',
          description: 'Nord + Süd',
          is_active: 1,
        },
      ],
    });
    mocks.request.mockResolvedValue([
      { id: 'tenant-a', name: 'Innere Nord', host: 'db-a', db_name: 'inner_nord' },
      { id: 'tenant-b', name: 'Innere Süd', host: 'db-b', db_name: 'inner_sued' },
    ]);
    mocks.listGroupMembers.mockResolvedValue({
      members: [
        { tenant_id: 'tenant-a', name: 'Innere Nord', host: 'db-a', db_name: 'inner_nord' },
      ],
    });
    mocks.listSharedWorkplaces.mockResolvedValue({ workplaces: [] });
    mocks.createSharedWorkplace.mockResolvedValue({ id: 'wp-1' });
    mocks.addGroupMember.mockResolvedValue({ success: true });
    mocks.createGroup.mockResolvedValue({ group: { id: 2 } });
    mocks.updateGroup.mockResolvedValue({});
    mocks.deleteGroup.mockResolvedValue({});
    mocks.updateSharedWorkplace.mockResolvedValue({ success: true });
    mocks.deleteSharedWorkplace.mockResolvedValue({});
    mocks.removeGroupMember.mockResolvedValue({});
    mocks.listRotationGroups.mockResolvedValue({ groups: [] });
    mocks.listRotationGroupMembers.mockResolvedValue({ members: [] });
    mocks.listRotationWorkplaces.mockResolvedValue({ workplaces: [] });
    mocks.listRotationTimeslots.mockResolvedValue({ timeslots: [] });
    mocks.createRotationTimeslot.mockResolvedValue({});
    mocks.deleteRotationTimeslot.mockResolvedValue({});
    mocks.listRotationTimeslotTemplates.mockResolvedValue({ templates: [] });
    mocks.createRotationTimeslotTemplate.mockResolvedValue({});
    mocks.deleteRotationTimeslotTemplate.mockResolvedValue({});
    mocks.applyRotationTimeslotTemplate.mockResolvedValue({ success: true });
    window.confirm = vi.fn(() => true);
  });

  afterEach(() => {
    window.confirm = originalConfirm;
  });

  it('loads the selected group and creates a shared workplace from the UI', async () => {
    const user = userEvent.setup();

    renderWithProviders(<TenantGroupManagement />, { withAuthProvider: false, withToaster: false });

    expect(await screen.findByText('Innere Klinik Verbund')).toBeInTheDocument();
    expect(await screen.findByText('Innere Nord')).toBeInTheDocument();

    await user.click(screen.getByTestId('admin-group-workplace-create-button'));
    await user.type(screen.getByTestId('admin-group-workplace-name-input'), 'Interner Hintergrunddienst');
    expect(screen.queryByLabelText('Kategorie')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Beginn')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Ende')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Mindestbesetzung')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('admin-group-workplace-service-type'));
    await user.click(await screen.findByRole('option', { name: /Rufbereitschaftsdienst/i }));
    await user.click(screen.getByTestId('admin-group-workplace-auto-off'));
    await user.click(screen.getByTestId('admin-group-workplace-day-6'));
    await user.clear(screen.getByLabelText(/Pause \/ Toleranz/));
    await user.type(screen.getByLabelText(/Pause \/ Toleranz/), '20');
    await user.clear(screen.getByLabelText(/Arbeitszeit-Anteil/));
    await user.type(screen.getByLabelText(/Arbeitszeit-Anteil/), '70');
    await user.click(screen.getByTestId('admin-group-workplace-save-button'));

    await waitFor(() => {
      expect(mocks.createSharedWorkplace).toHaveBeenCalledWith('1', {
        name: 'Interner Hintergrunddienst',
        category: 'Dienste',
        start_time: null,
        end_time: null,
        active_days: [1, 2, 3, 4, 5, 6],
        service_type: 2,
        auto_off: true,
        allows_rotation_concurrently: false,
        allows_absence_overlap: false,
        consecutive_days_mode: 'allowed',
        allows_multiple: false,
        default_overlap_tolerance_minutes: 20,
        work_time_percentage: 70,
        // Billing modes: always sent so the patch can also clear them.
        flat_rate: false,
        individual_billing: false,
        affects_availability: true,
        timeslots_enabled: false,
        is_active: true,
      });
    });
  });

  it('removes a tenant member from the table immediately after deletion', async () => {
    const user = userEvent.setup();

    mocks.listGroupMembers
      .mockResolvedValueOnce({
        members: [
          { tenant_id: 'tenant-a', name: 'Innere Nord', host: 'db-a', db_name: 'inner_nord' },
        ],
      })
      .mockResolvedValueOnce({ members: [] });

    renderWithProviders(<TenantGroupManagement />, { withAuthProvider: false, withToaster: false });

    expect(await screen.findByTestId('admin-group-member-tenant-a')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /entfernen/i }));

    await waitFor(() => {
      expect(mocks.removeGroupMember).toHaveBeenCalledWith('1', 'tenant-a');
      expect(screen.queryByTestId('admin-group-member-tenant-a')).not.toBeInTheDocument();
    });
  });

  it('removes a shared workplace from the table immediately after deletion', async () => {
    const user = userEvent.setup();

    mocks.listSharedWorkplaces
      .mockResolvedValueOnce({
        workplaces: [
          {
            id: 1,
            name: 'Interner Hintergrunddienst',
            service_type: 2,
            auto_off: true,
            allows_rotation_concurrently: false,
            affects_availability: true,
            allows_absence_overlap: false,
            timeslots_enabled: false,
            allows_multiple: false,
            min_staff: 1,
            optimal_staff: 1,
            active_days: [1, 2, 3, 4, 5],
            is_active: true,
          },
        ],
      })
      .mockResolvedValueOnce({ workplaces: [] });

    renderWithProviders(<TenantGroupManagement />, { withAuthProvider: false, withToaster: false });

    const workplaceRow = await screen.findByTestId('admin-group-workplace-1');

    await user.click(within(workplaceRow).getByRole('button', { name: /^löschen$/i }));

    await waitFor(() => {
      expect(mocks.deleteSharedWorkplace).toHaveBeenCalledWith('1', '1');
      expect(screen.queryByTestId('admin-group-workplace-1')).not.toBeInTheDocument();
    });
  });

  it('saves a rotation timeslot set and applies a saved set to a rotation', async () => {
    const user = userEvent.setup();
    const slots = [
      { id: 's1', label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 0 },
      { id: 's2', label: 'Spät', start_time: '15:00:00', end_time: '23:00:00', order: 1 },
    ];
    mocks.listGroups.mockResolvedValue({ groups: [] });
    mocks.listRotationGroups.mockResolvedValue({
      groups: [{ id: 7, name: 'Gyn Rotation', description: '', is_active: true }],
    });
    mocks.listRotationWorkplaces.mockResolvedValue({
      workplaces: [
        {
          id: 'wp-1',
          group_id: 7,
          ward_tenant_id: 'tenant-a',
          name: 'Gyn 1',
          timeslots_enabled: true,
          is_active: true,
          allows_multiple: false,
          auto_off: false,
          allows_rotation_concurrently: false,
          affects_availability: true,
          allows_absence_overlap: false,
          active_days: [1, 2, 3, 4, 5],
        },
      ],
    });
    mocks.listRotationTimeslots.mockResolvedValue({ timeslots: slots });
    mocks.listRotationTimeslotTemplates.mockResolvedValue({
      templates: [
        {
          id: 'tpl-1',
          name: '7er-Set',
          slots: [
            { label: 'Früh', start_time: '07:00:00', end_time: '15:00:00', order: 0 },
            { label: 'Spät', start_time: '15:00:00', end_time: '23:00:00', order: 1 },
          ],
        },
      ],
    });

    renderWithProviders(<TenantGroupManagement />, { withAuthProvider: false, withToaster: false });

    const workplaceRow = await screen.findByTestId('admin-rotation-workplace-wp-1');
    await user.click(within(workplaceRow).getByRole('button', { name: /zeitfenster/i }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Früh')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /als set speichern/i }));
    await user.type(within(dialog).getByLabelText('Name des Sets'), '7er-Set');
    await user.click(within(dialog).getByRole('button', { name: /^speichern$/i }));

    await waitFor(() => {
      expect(mocks.createRotationTimeslotTemplate).toHaveBeenCalledWith('7', {
        name: '7er-Set',
        slots: [
          { label: 'Früh', start_time: '07:00', end_time: '15:00', order: 0 },
          { label: 'Spät', start_time: '15:00', end_time: '23:00', order: 1 },
        ],
      });
    });

    await user.click(within(dialog).getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: /7er-Set/i }));
    await user.click(within(dialog).getByRole('button', { name: /^anwenden$/i }));

    await waitFor(() => {
      expect(mocks.applyRotationTimeslotTemplate).toHaveBeenCalledWith('7', 'wp-1', 'tpl-1');
    });
  });
});
