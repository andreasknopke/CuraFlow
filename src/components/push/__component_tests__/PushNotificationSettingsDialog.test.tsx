import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PushStatus, PushUnavailableReason } from '@/hooks/usePushNotifications';

const pushMock = vi.hoisted(() => {
  const state: {
    status: PushStatus;
    unavailableReason: PushUnavailableReason | null;
    isBusy: boolean;
    enable: ReturnType<typeof vi.fn>;
    disable: ReturnType<typeof vi.fn>;
    sendTest: ReturnType<typeof vi.fn>;
  } = { status: 'on', unavailableReason: null, isBusy: false, enable: vi.fn(), disable: vi.fn(), sendTest: vi.fn() };
  return state;
});
vi.mock('@/hooks/usePushNotifications', () => ({
  usePushNotifications: () => pushMock,
}));

const authMock = vi.hoisted(() => {
  const state: { user: Record<string, unknown>; updateMe: ReturnType<typeof vi.fn> } = {
    user: { push_preferences: { shift_changes: true, wish_decisions: false } },
    updateMe: vi.fn().mockResolvedValue({}),
  };
  return state;
});
vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ user: authMock.user, updateMe: authMock.updateMe }),
}));

vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import PushNotificationSettingsDialog from '@/components/push/PushNotificationSettingsDialog';

/** The full preference set the dialog merges stored values onto. */
const DEFAULT_PREFS = {
  shift_changes: true,
  wish_decisions: true,
  absence_decisions: true,
  wish_reminder: true,
  wish_approvals: true,
  absence_approvals: true,
};

function renderDialog() {
  return render(
    <PushNotificationSettingsDialog open onOpenChange={vi.fn()} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  pushMock.status = 'on';
  pushMock.unavailableReason = null;
  authMock.user = { push_preferences: { shift_changes: true, wish_decisions: false } };
});

describe('PushNotificationSettingsDialog', () => {
  it('reflects the stored preferences in the category switches', () => {
    renderDialog();

    expect(screen.getByRole('switch', { name: 'Dienstplan-Änderungen' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Wunsch-Entscheidungen' })).toHaveAttribute('aria-checked', 'false');
  });

  it('defaults missing categories to on', () => {
    authMock.user = {};
    renderDialog();

    expect(screen.getByRole('switch', { name: 'Dienstplan-Änderungen' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Wunsch-Entscheidungen' })).toHaveAttribute('aria-checked', 'true');
  });

  it('offers the personal categories to every user', () => {
    renderDialog();

    for (const name of ['Dienstplan-Änderungen', 'Wunsch-Entscheidungen', 'Abwesenheits-Entscheidungen', 'Wunsch-Erinnerung']) {
      expect(screen.getByRole('switch', { name })).toBeInTheDocument();
    }
  });

  it('hides the planning categories for non-admins', () => {
    renderDialog();

    expect(screen.queryByRole('switch', { name: 'Neue Dienstwünsche' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Neue Abwesenheitsanträge' })).not.toBeInTheDocument();
  });

  it('shows the planning categories for admins', () => {
    authMock.user = { role: 'admin' };
    renderDialog();

    expect(screen.getByRole('switch', { name: 'Neue Dienstwünsche' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Neue Abwesenheitsanträge' })).toBeInTheDocument();
  });

  it('saves the merged preferences when a category is toggled', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('switch', { name: 'Wunsch-Entscheidungen' }));

    await waitFor(() => {
      expect(authMock.updateMe).toHaveBeenCalledWith({
        push_preferences: { ...DEFAULT_PREFS, wish_decisions: true },
      });
    });
  });

  it('disables the device subscription when the master switch is turned off', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('switch', { name: 'Push-Benachrichtigungen auf diesem Gerät' }));

    await waitFor(() => { expect(pushMock.disable).toHaveBeenCalledTimes(1); });
    expect(pushMock.enable).not.toHaveBeenCalled();
  });

  it('names the server configuration as the reason when push is disabled there', () => {
    pushMock.status = 'unavailable';
    pushMock.unavailableReason = 'server';
    renderDialog();

    expect(screen.getByText(/auf dem Server nicht eingerichtet/)).toBeInTheDocument();
  });

  it('names the missing staff link and permission as the reason for a plain account', () => {
    pushMock.status = 'unavailable';
    pushMock.unavailableReason = 'account';
    renderDialog();

    expect(screen.getByText(/kein Mitarbeiterprofil zugeordnet/)).toBeInTheDocument();
  });

  it('distinguishes a failed status request from an account restriction', () => {
    pushMock.status = 'unavailable';
    pushMock.unavailableReason = 'device';
    renderDialog();

    expect(screen.getByText(/Seite neu laden/)).toBeInTheDocument();
  });
});
