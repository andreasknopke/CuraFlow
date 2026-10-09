import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { PushStatus } from '@/hooks/usePushNotifications';

const pushMock = vi.hoisted(() => {
  const state: {
    status: PushStatus;
    isBusy: boolean;
    enable: ReturnType<typeof vi.fn>;
    disable: ReturnType<typeof vi.fn>;
    sendTest: ReturnType<typeof vi.fn>;
  } = { status: 'on', isBusy: false, enable: vi.fn(), disable: vi.fn(), sendTest: vi.fn() };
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

function renderDialog() {
  return render(
    <PushNotificationSettingsDialog open onOpenChange={vi.fn()} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  pushMock.status = 'on';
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

  it('saves the merged preferences when a category is toggled', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('switch', { name: 'Wunsch-Entscheidungen' }));

    await waitFor(() => {
      expect(authMock.updateMe).toHaveBeenCalledWith({
        push_preferences: { shift_changes: true, wish_decisions: true },
      });
    });
  });

  it('disables the device subscription when the master switch is turned off', async () => {
    renderDialog();

    fireEvent.click(screen.getByRole('switch', { name: 'Push-Benachrichtigungen auf diesem Gerät' }));

    await waitFor(() => { expect(pushMock.disable).toHaveBeenCalledTimes(1); });
    expect(pushMock.enable).not.toHaveBeenCalled();
  });
});
