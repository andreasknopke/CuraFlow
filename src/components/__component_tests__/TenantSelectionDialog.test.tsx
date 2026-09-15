import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import TenantSelectionDialog from '@/components/auth/TenantSelectionDialog';
import type { TenantWithStatus } from '@/types/master';

vi.mock('@/components/dbTokenStorage', () => ({
  getActiveTokenId: () => localStorage.getItem('active_token_id'),
  saveDbToken: vi.fn(),
  enableDbToken: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: { activateTenant: vi.fn() },
}));

// Capture onOpenChange so tests can simulate the user closing the dialog.
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    children,
    onOpenChange,
  }: {
    children?: ReactNode;
    onOpenChange?: (open: boolean) => void;
  }) => (
    <div>
      <button type="button" data-testid="dialog-close" onClick={() => onOpenChange?.(false)}>
        close
      </button>
      {children}
    </div>
  ),
  DialogContent: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  DialogHeader: ({ children }: any) => <div>{children}</div>,
  DialogTitle: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <div>{children}</div>,
}));

function tenant(overrides: Partial<TenantWithStatus> = {}): TenantWithStatus {
  return {
    id: overrides.id ?? 'tenant-1',
    name: overrides.name ?? 'Mandant 1',
    ...overrides,
  };
}

function renderDialog(tenants: TenantWithStatus[], onClose = vi.fn()) {
  render(
    <TenantSelectionDialog
      open
      onComplete={vi.fn()}
      onClose={onClose}
      tenants={tenants}
      hasFullAccess
    />,
  );
  return { onClose };
}

/** Test ids of the rendered tenant cards, in DOM (= display) order. */
function cardOrder() {
  return screen
    .queryAllByTestId(/^tenant-card-/)
    .map((el) => el.getAttribute('data-testid'));
}

describe('TenantSelectionDialog', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('sorting', () => {
    it('orders tenants alphabetically by name', () => {
      renderDialog([
        tenant({ id: 't-c', name: 'Zentralklinik' }),
        tenant({ id: 't-a', name: 'Alpha Klinik' }),
        tenant({ id: 't-b', name: 'Müller Klinik' }),
      ]);

      expect(cardOrder()).toEqual(['tenant-card-t-a', 'tenant-card-t-b', 'tenant-card-t-c']);
    });

    it('sorts umlauts by their base letter (German collation)', () => {
      renderDialog([
        tenant({ id: 't-z', name: 'Zentralklinik' }),
        tenant({ id: 't-m', name: 'Müller Klinik' }),
        tenant({ id: 't-a', name: 'Ärztehaus' }),
      ]);

      expect(cardOrder()).toEqual(['tenant-card-t-a', 'tenant-card-t-m', 'tenant-card-t-z']);
    });

    it('marks the last active tenant with a badge but does not hoist it to the top', () => {
      localStorage.setItem('active_token_id', 't-c');

      renderDialog([
        tenant({ id: 't-c', name: 'Zentralklinik' }),
        tenant({ id: 't-a', name: 'Alpha Klinik' }),
      ]);

      expect(cardOrder()).toEqual(['tenant-card-t-a', 'tenant-card-t-c']);
      expect(within(screen.getByTestId('tenant-card-t-c')).getByText('Zuletzt aktiv')).toBeInTheDocument();
    });
  });

  describe('search', () => {
    const tenants = [
      tenant({ id: 't-a', name: 'Alpha Klinik', description: 'Standort Nord', host: 'db1.local', db_name: 'alpha' }),
      tenant({ id: 't-b', name: 'Beta Klinik', description: 'Standort Süd', host: 'db2.local', db_name: 'beta' }),
      tenant({ id: 't-z', name: 'Zentralklinik', host: 'db3.local', db_name: 'zentral' }),
    ];

    it('filters by name, case-insensitively', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      await user.type(screen.getByTestId('tenant-selection-search'), 'zentral');

      expect(cardOrder()).toEqual(['tenant-card-t-z']);
    });

    it('filters by description', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      await user.type(screen.getByTestId('tenant-selection-search'), 'Nord');

      expect(cardOrder()).toEqual(['tenant-card-t-a']);
    });

    it('filters by host and database name', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      await user.type(screen.getByTestId('tenant-selection-search'), 'db2.local');
      expect(cardOrder()).toEqual(['tenant-card-t-b']);

      await user.clear(screen.getByTestId('tenant-selection-search'));
      await user.type(screen.getByTestId('tenant-selection-search'), 'beta');
      expect(cardOrder()).toEqual(['tenant-card-t-b']);
    });

    it('ignores surrounding whitespace in the query', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      await user.type(screen.getByTestId('tenant-selection-search'), '  alpha  ');

      expect(cardOrder()).toEqual(['tenant-card-t-a']);
    });

    it('shows a no-results hint including the search term', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      await user.type(screen.getByTestId('tenant-selection-search'), 'nichtvorhanden');

      expect(cardOrder()).toEqual([]);
      expect(screen.getByText('Keine Mandanten gefunden')).toBeInTheDocument();
      expect(screen.getByText('Kein Treffer für „nichtvorhanden“')).toBeInTheDocument();
    });

    it('renders all tenants again when the query is cleared', async () => {
      const user = userEvent.setup();
      renderDialog(tenants);

      const input = screen.getByTestId('tenant-selection-search');
      await user.type(input, 'zentral');
      expect(cardOrder()).toHaveLength(1);

      await user.clear(input);
      expect(cardOrder()).toHaveLength(3);
    });

    it('resets the query when the dialog is closed', async () => {
      const user = userEvent.setup();
      const { onClose } = renderDialog(tenants);

      const input = screen.getByTestId('tenant-selection-search');
      await user.type(input, 'zentral');

      await user.click(screen.getByTestId('dialog-close'));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(input).toHaveValue('');
    });

    it('hides the search field when no tenants are available', () => {
      renderDialog([]);

      expect(screen.queryByTestId('tenant-selection-search')).not.toBeInTheDocument();
    });
  });
});
