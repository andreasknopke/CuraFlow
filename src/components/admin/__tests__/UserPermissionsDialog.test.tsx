// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import UserPermissionsDialog from '../UserPermissionsDialog';
import { api } from '@/api/client';

// Mock the API client — only updateUser is exercised by the dialog.
vi.mock('@/api/client', () => ({
  api: {
    updateUser: vi.fn().mockResolvedValue({}),
  },
}));

// Mock sonner toast (not used directly by the dialog, but imported via api).
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
});

/**
 * A granter restricted to can_manage_users only. They LACK can_manage_system,
 * so that checkbox must be disabled and unchecked (F3) — and the backend
 * clamp (permissionClamp.test.js) guarantees it can never be stored true.
 */
const restrictedGranter = {
  id: 'granter-1',
  email: 'granter@x.de',
  role: 'admin',
  permissions: { can_manage_users: true, can_manage_system: false },
  is_super_admin: false,
};

const targetUser = {
  id: 'target-1',
  email: 'target@x.de',
  role: 'admin',
  permissions: {},
  is_super_admin: false,
};

describe('UserPermissionsDialog — granter cannot grant what they lack (F3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('disables the checkbox for a permission the granter lacks', () => {
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={targetUser}
        currentUser={restrictedGranter}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /System-Einstellungen/i }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
  });

  it('leaves the checkbox enabled for a permission the granter holds', () => {
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={targetUser}
        currentUser={restrictedGranter}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /Benutzer verwalten/i }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(false);
  });

  it('renders the granter-lacking checkbox unchecked by default', () => {
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={targetUser}
        currentUser={restrictedGranter}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /System-Einstellungen/i });
    // targetUser.permissions is {} → would default to checked, but the granter
    // lacks it → must be force-unchecked (matches the backend clamp). Radix
    // Checkbox reflects state via data-state, not the native checked property.
    expect(checkbox.getAttribute('data-state')).toBe('unchecked');
  });
});

describe('UserPermissionsDialog — regular user rights', () => {
  const fullAdmin = {
    id: 'granter-2',
    email: 'admin@x.de',
    role: 'admin',
    permissions: {},
    is_super_admin: false,
  };
  const regularUser = {
    id: 'user-2',
    email: 'user@x.de',
    full_name: 'Max Mustermann',
    role: 'user',
    permissions: null,
    is_super_admin: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows only the visibility right, unchecked by default', () => {
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={regularUser}
        currentUser={fullAdmin}
      />,
    );

    expect(screen.getByText('Rechte bearbeiten')).not.toBeNull();
    expect(screen.queryByText('Admin-Rechte bearbeiten')).toBeNull();
    const checkbox = screen.getByRole('checkbox', { name: /Dienste anderer Mitarbeiter sichtbar/i });
    expect(checkbox.getAttribute('data-state')).toBe('unchecked');
    expect(screen.queryByRole('checkbox', { name: /Benutzer verwalten/i })).toBeNull();
  });

  it('pre-checks the right when the account already has it', () => {
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={{ ...regularUser, permissions: { can_view_other_schedules: true } }}
        currentUser={fullAdmin}
      />,
    );

    const checkbox = screen.getByRole('checkbox', { name: /Dienste anderer Mitarbeiter sichtbar/i });
    expect(checkbox.getAttribute('data-state')).toBe('checked');
  });

  it('saves the toggled right and keeps unrelated stored keys', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserPermissionsDialog
        open
        onOpenChange={() => {}}
        user={{ ...regularUser, permissions: { can_manage_users: false } }}
        currentUser={fullAdmin}
      />,
    );

    await user.click(screen.getByRole('checkbox', { name: /Dienste anderer Mitarbeiter sichtbar/i }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(api.updateUser).toHaveBeenCalledWith('user-2', {
        permissions: {
          can_manage_users: false,
          can_view_other_schedules: true,
        },
      });
    });
  });
});
