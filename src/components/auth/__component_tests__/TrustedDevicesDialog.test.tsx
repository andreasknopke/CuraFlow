import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import TrustedDevicesDialog from '@/components/auth/TrustedDevicesDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    listTrustedDevices: mocks.list,
    revokeTrustedDevice: mocks.revoke,
  },
  db: {},
}));

vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

function render() {
  return renderWithProviders(<TrustedDevicesDialog open onOpenChange={() => {}} />, {
    withAuthProvider: false,
    withToaster: false,
  });
}

describe('TrustedDevicesDialog', () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.revoke.mockReset();
    mocks.toast.mockReset();
  });

  it('explains that no code is asked while no device is trusted', async () => {
    mocks.list.mockResolvedValue({ devices: [], validDays: 30 });

    render();

    expect(await screen.findByTestId('trusted-devices-empty')).toBeInTheDocument();
    expect(screen.getByText(/30 Tage lang nicht/)).toBeInTheDocument();
  });

  it('lists a trusted device with its validity', async () => {
    mocks.list.mockResolvedValue({
      devices: [
        {
          id: 'dev-1',
          label: 'Mozilla/5.0 Klinik-PC',
          created_date: '2026-09-01T08:00:00.000Z',
          last_used_date: '2026-09-18T09:00:00.000Z',
          expires_date: '2026-10-18T08:00:00.000Z',
        },
      ],
      validDays: 30,
    });

    render();

    expect(await screen.findByText('Mozilla/5.0 Klinik-PC')).toBeInTheDocument();
    expect(screen.getByTestId('trusted-device-row')).toBeInTheDocument();
  });

  it('falls back to a generic label when the user agent is unknown', async () => {
    mocks.list.mockResolvedValue({
      devices: [{ id: 'dev-1', label: null, created_date: null, last_used_date: null, expires_date: null }],
      validDays: 30,
    });

    render();

    expect(await screen.findByText('Unbekanntes Gerät')).toBeInTheDocument();
  });

  it('revokes a device on click', async () => {
    const user = userEvent.setup();
    mocks.list.mockResolvedValue({
      devices: [
        { id: 'dev-1', label: 'Laptop', created_date: null, last_used_date: null, expires_date: null },
      ],
      validDays: 30,
    });
    mocks.revoke.mockResolvedValue({ success: true });

    render();

    await user.click(await screen.findByTestId('trusted-device-revoke'));

    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith('dev-1'));
  });
});
