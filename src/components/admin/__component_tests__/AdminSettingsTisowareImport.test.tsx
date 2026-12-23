/**
 * Admin → Einstellungen → Abwesenheiten-Import (Tisoware).
 *
 * The switch stores the tenant's import policy in `SystemSetting`
 * (`tisoware_import_mode`: `daily` | `never`); the nightly cron and the
 * on-demand refresh read it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  systemSettingList: vi.fn(),
  systemSettingUpdate: vi.fn(),
  systemSettingCreate: vi.fn(),
  workplaceList: vi.fn(),
  getVisiblePoolShifts: vi.fn(),
  getVisibleRotations: vi.fn(),
  getMinimumReleaseStatus: vi.fn(),
  setMinimumReleaseStatus: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    getVisiblePoolShifts: mocks.getVisiblePoolShifts,
    getVisibleRotations: mocks.getVisibleRotations,
    getMinimumReleaseStatus: mocks.getMinimumReleaseStatus,
    setMinimumReleaseStatus: mocks.setMinimumReleaseStatus,
  },
  db: {
    SystemSetting: {
      list: mocks.systemSettingList,
      update: mocks.systemSettingUpdate,
      create: mocks.systemSettingCreate,
    },
    Workplace: {
      list: mocks.workplaceList,
    },
  },
}));

import AdminSettings from '@/components/admin/AdminSettings';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

describe('AdminSettings — Tisoware import policy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.systemSettingList.mockResolvedValue([
      { id: 'ss-import', key: 'tisoware_import_mode', value: 'daily' },
    ]);
    mocks.workplaceList.mockResolvedValue([]);
    mocks.getVisiblePoolShifts.mockResolvedValue({ workplaces: [] });
    mocks.getVisibleRotations.mockResolvedValue({ workplaces: [] });
    mocks.systemSettingUpdate.mockResolvedValue({});
    mocks.systemSettingCreate.mockResolvedValue({});
    mocks.getMinimumReleaseStatus.mockResolvedValue('released');
    mocks.setMinimumReleaseStatus.mockResolvedValue(undefined);
  });

  it('shows the import section with the stored policy', async () => {
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    const toggle = await screen.findByTestId('admin-settings-tisoware-import-mode');
    await waitFor(() => expect(toggle).toHaveAttribute('data-state', 'checked'));
    expect(screen.getByText('Abwesenheiten-Import (Tisoware)')).toBeInTheDocument();
    expect(mocks.systemSettingList).toHaveBeenCalled();
  });

  it('stores "never" when the department switches the import off', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    const toggle = await screen.findByTestId('admin-settings-tisoware-import-mode');
    await waitFor(() => expect(toggle).toHaveAttribute('data-state', 'checked'));
    await user.click(toggle);

    await waitFor(() => {
      expect(mocks.systemSettingUpdate).toHaveBeenCalledWith('ss-import', { value: 'never' });
    });
  });

  it('stores "daily" when the import is switched back on', async () => {
    mocks.systemSettingList.mockResolvedValue([
      { id: 'ss-import', key: 'tisoware_import_mode', value: 'never' },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    const toggle = await screen.findByTestId('admin-settings-tisoware-import-mode');
    await waitFor(() => expect(toggle).toHaveAttribute('data-state', 'unchecked'));

    await user.click(toggle);

    await waitFor(() => {
      expect(mocks.systemSettingUpdate).toHaveBeenCalledWith('ss-import', { value: 'daily' });
    });
  });
});
