/**
 * Manual Tisoware import dialog.
 *
 * The planner picks one, several or all employees and a period (year, current
 * month, custom range). Selecting everyone is sent without `doctorIds` so the
 * server refreshes all linked employees of the tenant.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: { request: mocks.request },
  db: {},
}));

import TisowareImportDialog from '@/components/vacation/TisowareImportDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const DOCTORS = [
  { id: 'doc-1', name: 'Dr. Anna Adler', role: 'Facharzt' },
  { id: 'doc-2', name: 'Dr. Ben Berg', role: 'Assistenzarzt' },
];

const openDialog = async (defaultDoctorId: string | null = null): Promise<void> => {
  const user = userEvent.setup();
  renderWithProviders(
    <TisowareImportDialog doctors={DOCTORS} defaultDoctorId={defaultDoctorId} displayedYear={2027} />,
    { withAuthProvider: false, withToaster: false },
  );
  await user.click(screen.getByTestId('vacation-tisoware-import-button'));
  await screen.findByTestId('tisoware-import-dialog');
};

describe('TisowareImportDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.request.mockResolvedValue({
      skipped: false,
      scope: 'all',
      employees: 2,
      imported: 3,
      skipped_existing: 0,
      resolved_conflicts: 0,
      unresolved_conflicts: 0,
      errors_count: 0,
    });
  });

  it('imports all employees for the displayed year by default', async () => {
    const user = userEvent.setup();
    await openDialog();

    await user.click(screen.getByTestId('tisoware-import-submit'));

    await waitFor(() => {
      expect(mocks.request).toHaveBeenCalledWith('/api/vacation/tisoware-refresh', {
        method: 'POST',
        body: { dateFrom: '2027-01-01', dateTo: '2027-12-31' },
      });
    });
  });

  it('sends only the selected employees when the selection is narrowed', async () => {
    const user = userEvent.setup();
    await openDialog();

    // Untick the master checkbox, then select a single employee.
    await user.click(screen.getByTestId('tisoware-import-select-all'));
    await user.click(screen.getByTestId('tisoware-import-doctor-doc-2'));
    await user.click(screen.getByTestId('tisoware-import-submit'));

    await waitFor(() => {
      expect(mocks.request).toHaveBeenCalledWith('/api/vacation/tisoware-refresh', {
        method: 'POST',
        body: {
          dateFrom: '2027-01-01',
          dateTo: '2027-12-31',
          doctorIds: ['doc-2'],
        },
      });
    });
  });

  it('preselects the employee currently open in the single view', async () => {
    const user = userEvent.setup();
    await openDialog('doc-1');

    await user.click(screen.getByTestId('tisoware-import-submit'));

    await waitFor(() => {
      expect(mocks.request).toHaveBeenCalledWith('/api/vacation/tisoware-refresh', {
        method: 'POST',
        body: { dateFrom: '2027-01-01', dateTo: '2027-12-31', doctorIds: ['doc-1'] },
      });
    });
  });

  it('sends a custom range', async () => {
    const user = userEvent.setup();
    await openDialog();

    await user.click(screen.getByTestId('tisoware-import-period-range'));
    const from = screen.getByTestId('tisoware-import-from');
    const to = screen.getByTestId('tisoware-import-to');
    await user.clear(from);
    await user.type(from, '2027-03-01');
    await user.clear(to);
    await user.type(to, '2027-03-31');

    await user.click(screen.getByTestId('tisoware-import-submit'));

    await waitFor(() => {
      expect(mocks.request).toHaveBeenCalledWith('/api/vacation/tisoware-refresh', {
        method: 'POST',
        body: { dateFrom: '2027-03-01', dateTo: '2027-03-31' },
      });
    });
  });

  it('blocks the submit when no employee is selected', async () => {
    const user = userEvent.setup();
    await openDialog();

    await user.click(screen.getByTestId('tisoware-import-select-all'));

    expect(screen.getByTestId('tisoware-import-submit')).toBeDisabled();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('blocks the submit for an inverted custom range', async () => {
    const user = userEvent.setup();
    await openDialog();

    await user.click(screen.getByTestId('tisoware-import-period-range'));
    const from = screen.getByTestId('tisoware-import-from');
    const to = screen.getByTestId('tisoware-import-to');
    await user.clear(from);
    await user.type(from, '2027-05-31');
    await user.clear(to);
    await user.type(to, '2027-05-01');

    expect(screen.getByTestId('tisoware-import-submit')).toBeDisabled();
  });
});
