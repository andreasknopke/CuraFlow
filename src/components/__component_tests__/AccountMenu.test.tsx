import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import AccountMenu from '@/components/auth/AccountMenu';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({
    user: {
      full_name: 'Demo Admin',
      email: 'demo-admin@curaflow.local',
    },
    logout: vi.fn(),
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
  },
}));

describe('AccountMenu', () => {
  afterEach(() => {
    delete (globalThis as any).__CURAFLOW_BUILD_INFO__;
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
});
