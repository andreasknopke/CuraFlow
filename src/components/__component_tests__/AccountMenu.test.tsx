import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import AccountMenu from '@/components/auth/AccountMenu';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

/** Mutable so tests can vary the account without re-mocking the module. */
const authMock = vi.hoisted(() => ({
  user: {
    full_name: 'Demo Admin',
    email: 'demo-admin@curaflow.local',
  } as Record<string, unknown>,
}));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    user: authMock.user,
    logout: vi.fn(),
    refreshUser: vi.fn(),
    updateMe: vi.fn(),
  }),
}));

vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuItem: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
  DropdownMenuLabel: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSeparator: () => <hr />,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: any) => <button type="button" {...props}>{children}</button>,
}));

vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children }: any) => <>{children}</>,
  DialogContent: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
}));

vi.mock('@/components/ui/input', () => ({
  Input: (props: any) => <input {...props} />,
}));

vi.mock('@/components/ui/label', () => ({
  Label: ({ children, ...props }: any) => <label {...props}>{children}</label>,
}));

vi.mock('@/components/ui/use-toast', () => ({
  useToast: () => ({
    toast: vi.fn(),
  }),
}));

vi.mock('@/api/client', () => ({
  api: {
    changePassword: vi.fn(),
    changeEmail: vi.fn(),
    getMyPersonalData: vi.fn(async () => ({ account: null, doctor: null, employee: null })),
    reportDataIssue: vi.fn(),
  },
}));

describe('AccountMenu', () => {
  // Note: the super-admin 2FA prompt has its own block at the end of this file.
  afterEach(() => {
    delete (globalThis as any).__CURAFLOW_BUILD_INFO__;
  });

  beforeEach(() => {
    authMock.user = {
      full_name: 'Demo Admin',
      email: 'demo-admin@curaflow.local',
    };
  });

  // AccountMenu mounts the trusted-devices dialog, which reads server state, so
  // the tree needs a QueryClient — renderWithProviders supplies it.
  function renderMenu() {
    return renderWithProviders(<AccountMenu />, {
      withAuthProvider: false,
      withToaster: false,
    });
  }

  it('shows the live build short hash in the account menu when build info is available', () => {
    (globalThis as any).__CURAFLOW_BUILD_INFO__ = {
      commitSha: 'abc1234def5678',
      commitShortSha: 'abc1234',
    };

    renderMenu();

    expect(screen.getByText('Build abc1234')).toBeInTheDocument();
  });

  it('omits the build row when no build info is available', () => {
    renderMenu();

    expect(screen.queryByText(/Build /)).not.toBeInTheDocument();
  });

  it('shows the grouped hub entries', () => {
    renderMenu();

    expect(screen.getByTestId('account-menu-settings')).toBeInTheDocument();
    expect(screen.getByTestId('account-menu-personal-data')).toBeInTheDocument();
    expect(screen.getByTestId('account-menu-info')).toBeInTheDocument();
  });
});

// Isolated from the block above so the added cases stay readable.
describe('AccountMenu — super-admin two-factor prompt', () => {
  beforeEach(() => {
    authMock.user = {
      full_name: 'Boss',
      email: 'boss@curaflow.local',
      is_super_admin: true,
      two_factor_enabled: false,
    };
  });

  function renderMenu() {
    return renderWithProviders(<AccountMenu />, {
      withAuthProvider: false,
      withToaster: false,
    });
  }

  it('prompts a super-admin who has not enrolled', () => {
    // Super-admins cannot skip the second factor and cannot switch it off, so
    // one who never enrolled cannot satisfy the requirement at all — the menu
    // has to say so instead of failing silently.
    renderMenu();

    expect(screen.getByTestId('account-menu-two-factor-required')).toBeInTheDocument();
  });

  it('does not prompt a super-admin who already enrolled', () => {
    authMock.user = { ...authMock.user, two_factor_enabled: true };

    renderMenu();

    expect(screen.queryByTestId('account-menu-two-factor-required')).not.toBeInTheDocument();
  });

  it('does not prompt a regular user without two-factor (it stays optional)', () => {
    authMock.user = { ...authMock.user, is_super_admin: false };

    renderMenu();

    expect(screen.queryByTestId('account-menu-two-factor-required')).not.toBeInTheDocument();
  });
});
