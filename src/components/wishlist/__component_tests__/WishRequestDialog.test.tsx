import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import WishRequestDialog from '@/components/wishlist/WishRequestDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
  systemSettings: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  db: {
    SystemSetting: { list: mocks.systemSettings },
  },
  api: {},
}));

const DATE = new Date('2026-08-05T00:00:00.000Z');

const POSITIONS = [
  { value: 'CT', label: 'CT', windows: [{ label: 'Früh', start: '07:00:00', end: '15:00:00' }] },
  { value: 'MRT', label: 'MRT', windows: [] },
];

function timeValue(testId: string): string {
  return (screen.getByTestId(testId) as HTMLInputElement).value;
}

function renderDialog(overrides: Record<string, unknown> = {}) {
  const onSave = vi.fn();
  renderWithProviders(
    <WishRequestDialog
      isOpen
      onClose={() => {}}
      date={DATE}
      doctorName="Dr. Test"
      activePosition="CT"
      positions={POSITIONS}
      onSave={onSave}
      onDelete={() => {}}
      {...overrides}
    />,
    { withAuthProvider: false, withToaster: false },
  );
  return { onSave };
}

describe('WishRequestDialog requested time window', () => {
  beforeEach(() => {
    mocks.systemSettings.mockResolvedValue([]);
  });

  it('starts with both optional sections collapsed', async () => {
    renderDialog();

    expect(await screen.findByTestId('wish-range-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('wish-time-window-toggle')).toBeInTheDocument();
    // Both sections are closed → their inputs are not rendered.
    expect(screen.queryByTestId('wish-time-window-start')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wish-range-start')).not.toBeInTheDocument();
  });

  it('shows the standard window in the collapsed header and expands on click', async () => {
    const user = userEvent.setup();
    renderDialog();

    const toggle = await screen.findByTestId('wish-time-window-toggle');
    expect(toggle).toHaveTextContent('Arbeitszeit ändern');
    expect(toggle).toHaveTextContent('Standard: 07:00–15:00');

    await user.click(toggle);

    expect(timeValue('wish-time-window-start')).toBe('07:00');
    expect(timeValue('wish-time-window-end')).toBe('15:00');
  });

  it('shows the standard window next to each service option that has one', async () => {
    renderDialog();

    // The service option list is rendered above the collapsible sections.
    // CT carries a window, MRT does not. Times are printed compactly.
    expect(await screen.findByText('7-15')).toBeInTheDocument();
  });

  it('starts expanded with a stored custom window when editing an existing wish', async () => {
    renderDialog({
      wish: {
        id: 'w1',
        date: '2026-08-05',
        type: 'service',
        position: 'CT',
        status: 'pending',
        requested_time_window_start: '08:00:00',
        requested_time_window_end: '16:00:00',
      },
    });

    expect(await screen.findByTestId('wish-time-window-start')).toBeInTheDocument();
    expect(timeValue('wish-time-window-start')).toBe('08:00');
    expect(timeValue('wish-time-window-end')).toBe('16:00');
    expect(screen.getByTestId('wish-time-window-toggle')).toHaveTextContent('08:00–16:00 statt 07:00–15:00');
  });

  it('passes the edited window through on save', async () => {
    const user = userEvent.setup();
    const { onSave } = renderDialog();

    await user.click(await screen.findByTestId('wish-time-window-toggle'));
    fireEvent.change(screen.getByTestId('wish-time-window-start'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByTestId('wish-time-window-end'), { target: { value: '16:00' } });

    await user.click(screen.getByTestId('wish-save-button'));

    expect(onSave).toHaveBeenCalledTimes(1);
    const payload = onSave.mock.calls[0][0];
    expect(payload.requested_time_window_start).toBe('08:00');
    expect(payload.requested_time_window_end).toBe('16:00');
  });

  it('clears the window fields for a "Kein Dienst" wish', async () => {
    const user = userEvent.setup();
    const { onSave } = renderDialog();

    await user.click(screen.getByLabelText('Dienst vermeiden'));
    await user.click(screen.getByLabelText('Kein Dienst'));
    await user.click(screen.getByTestId('wish-save-button'));

    const payload = onSave.mock.calls[0][0];
    expect(payload.type).toBe('no_service');
    expect(payload.positions).toEqual([]);
    expect(payload.requested_time_window_start).toBe('');
    expect(payload.requested_time_window_end).toBe('');
  });

  it('saves a selected service as a negative wish', async () => {
    const user = userEvent.setup();
    const { onSave } = renderDialog();

    await user.click(await screen.findByLabelText('Dienst vermeiden'));
    expect(screen.getByText('Zu vermeidende Dienste')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /CT/ })).toBeChecked();
    await user.click(screen.getByTestId('wish-save-button'));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      type: 'avoid_service',
      positions: ['CT'],
      requested_time_window_start: '',
      requested_time_window_end: '',
    }));
  });
});
