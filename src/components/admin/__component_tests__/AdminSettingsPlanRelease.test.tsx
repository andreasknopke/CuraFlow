import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  systemSettingList: vi.fn(),
  systemSettingUpdate: vi.fn(),
  systemSettingCreate: vi.fn(),
  workplaceList: vi.fn(),
  getMinimumReleaseStatus: vi.fn(),
  setMinimumReleaseStatus: vi.fn(),
  can: vi.fn(),
}));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ can: mocks.can }),
}));

vi.mock('@/api/client', () => ({
  api: {
    getMinimumReleaseStatus: mocks.getMinimumReleaseStatus,
    setMinimumReleaseStatus: mocks.setMinimumReleaseStatus,
  },
  db: {
    SystemSetting: {
      list: mocks.systemSettingList,
      update: mocks.systemSettingUpdate,
      create: mocks.systemSettingCreate,
    },
    Workplace: { list: mocks.workplaceList },
  },
}));

import AdminSettings from '@/components/admin/AdminSettings';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

describe('AdminSettings — plan release visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.systemSettingList.mockResolvedValue([]);
    mocks.workplaceList.mockResolvedValue([]);
    mocks.getMinimumReleaseStatus.mockResolvedValue('review');
    mocks.setMinimumReleaseStatus.mockResolvedValue(undefined);
    mocks.can.mockReturnValue(true);
  });

  it('shows the tenant-wide minimum status in admin settings', async () => {
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    const select = await screen.findByLabelText('Mindeststatus für Nicht-Admins');
    await waitFor(() => expect(select).toHaveValue('review'));
  });

  it('disables the minimum status without the release permission', async () => {
    mocks.can.mockReturnValue(false);
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    expect(await screen.findByLabelText('Mindeststatus für Nicht-Admins')).toBeDisabled();
  });

  it('saves the minimum status for every plan release', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AdminSettings />, { withAuthProvider: false, withToaster: false });

    const select = await screen.findByLabelText('Mindeststatus für Nicht-Admins');
    await user.selectOptions(select, 'draft');

    await waitFor(() => { expect(mocks.setMinimumReleaseStatus).toHaveBeenCalledWith('draft'); });
  });
});
