import { describe, expect, it, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import TimeslotSelectionDialog from '@/components/schedule/TimeslotSelectionDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const OPTIONS = [
  { id: 'ts-frueh', label: 'Frühdienst', timeRange: '07:00-15:00', slotStartMinutes: 7 * 60, slotEndMinutes: 15 * 60, effectiveStartMinutes: 7 * 60, effectiveEndMinutes: 15 * 60, canCustomize: true },
  { id: 'ts-mittel', label: 'Mittelschicht', timeRange: '12:00-20:00', slotStartMinutes: 12 * 60, slotEndMinutes: 20 * 60, effectiveStartMinutes: 12 * 60, effectiveEndMinutes: 20 * 60, canCustomize: true },
  { id: 'ts-spaet', label: 'Spätdienst', timeRange: '15:00-23:00', slotStartMinutes: 15 * 60, slotEndMinutes: 23 * 60, effectiveStartMinutes: 15 * 60, effectiveEndMinutes: 23 * 60, canCustomize: true },
];

interface RenderOptions {
  options?: typeof OPTIONS;
  allowCustomEditing?: boolean;
  activeTimeslotId?: string | null;
  initialStartMinutesByOption?: Record<string, number>;
  initialEndMinutesByOption?: Record<string, number>;
}

function renderDialog({
  options = OPTIONS,
  allowCustomEditing = true,
  activeTimeslotId = null,
  initialStartMinutesByOption,
  initialEndMinutesByOption,
}: RenderOptions = {}) {
  const onApply = vi.fn();
  renderWithProviders(
    <TimeslotSelectionDialog
      open
      onOpenChange={() => {}}
      description="Gyn 1.0 · 06.10.2026"
      options={options}
      allowCustomEditing={allowCustomEditing}
      activeTimeslotId={activeTimeslotId}
      initialStartMinutesByOption={initialStartMinutesByOption}
      initialEndMinutesByOption={initialEndMinutesByOption}
      onApply={onApply}
    />
  );
  return { onApply };
}

describe('TimeslotSelectionDialog', () => {
  it('lists every slot once, with a single range per row', () => {
    renderDialog();

    expect(screen.getByTestId('schedule-timeslot-option-ts-frueh')).toHaveTextContent('Frühdienst');
    expect(screen.getByTestId('schedule-timeslot-option-ts-mittel')).toHaveTextContent('Mittelschicht');
    expect(screen.getByTestId('schedule-timeslot-option-ts-spaet')).toHaveTextContent('Spätdienst');

    // Regression guard for the duplicated "Slot:" / "Manueller Einsatz:" output:
    // each range is rendered exactly once.
    expect(screen.getAllByText('07:00-15:00')).toHaveLength(1);
    expect(screen.getAllByText('12:00-20:00')).toHaveLength(1);
    expect(screen.getAllByText('15:00-23:00')).toHaveLength(1);
  });

  it('prefills the editor from the slot that is currently assigned', () => {
    renderDialog({ activeTimeslotId: 'ts-mittel' });

    expect(screen.getByTestId('schedule-timeslot-custom-start-ts-mittel')).toHaveValue('12:00');
    expect(screen.getByTestId('schedule-timeslot-custom-end-ts-mittel')).toHaveValue('20:00');
    expect(screen.getByText('Aktuell')).toBeInTheDocument();
  });

  it('shows the editor for one slot only', () => {
    renderDialog();

    // Only the selected (first) slot has an editor row.
    expect(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-timeslot-custom-start-ts-mittel')).toBeNull();
    expect(screen.queryByTestId('schedule-timeslot-custom-start-ts-spaet')).toBeNull();
  });

  it('switches the editor to the clicked slot', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(screen.getByTestId('schedule-timeslot-option-ts-spaet'));

    expect(screen.getByTestId('schedule-timeslot-custom-start-ts-spaet')).toHaveValue('15:00');
    expect(screen.queryByTestId('schedule-timeslot-custom-start-ts-frueh')).toBeNull();
  });

  it('applies a slot as-is when its times were not touched', async () => {
    const user = userEvent.setup();
    const { onApply } = renderDialog();

    await user.click(screen.getByTestId('schedule-timeslot-apply'));

    // Bare id → the caller stores no override.
    expect(onApply).toHaveBeenCalledWith('ts-frueh');
  });

  it('applies an adjusted window while keeping the slot reference', async () => {
    const user = userEvent.setup();
    const { onApply } = renderDialog();

    fireEvent.change(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByTestId('schedule-timeslot-custom-end-ts-frueh'), { target: { value: '15:00' } });

    await user.click(screen.getByTestId('schedule-timeslot-apply'));

    expect(onApply).toHaveBeenLastCalledWith({
      timeslotId: 'ts-frueh',
      startTime: '08:00',
      endTime: '15:00',
      breakMinutes: 0,
      isCustom: true,
    });
  });

  it('allows an end later than the slot end (late start, e.g. 08:00–16:30)', async () => {
    const user = userEvent.setup();
    const { onApply } = renderDialog();

    fireEvent.change(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh'), { target: { value: '08:00' } });
    fireEvent.change(screen.getByTestId('schedule-timeslot-custom-end-ts-frueh'), { target: { value: '16:30' } });

    await user.click(screen.getByTestId('schedule-timeslot-apply'));

    expect(onApply).toHaveBeenLastCalledWith(expect.objectContaining({
      timeslotId: 'ts-frueh',
      startTime: '08:00',
      endTime: '16:30',
    }));
  });

  it('explains the deviation and offers a reset', async () => {
    const user = userEvent.setup();
    renderDialog();

    fireEvent.change(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh'), { target: { value: '08:00' } });

    expect(screen.getByText(/Abweichend von 07:00-15:00/)).toBeInTheDocument();

    await user.click(screen.getByTestId('schedule-timeslot-custom-reset-ts-frueh'));

    expect(screen.getByText(/Zeiten von Frühdienst/)).toBeInTheDocument();
    expect(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh')).toHaveValue('07:00');
  });

  it('restores a previously stored override into the editor', () => {
    renderDialog({
      activeTimeslotId: 'ts-frueh',
      initialStartMinutesByOption: { 'ts-frueh': 8 * 60 },
      initialEndMinutesByOption: { 'ts-frueh': 16 * 60 },
    });

    expect(screen.getByTestId('schedule-timeslot-custom-start-ts-frueh')).toHaveValue('08:00');
    expect(screen.getByTestId('schedule-timeslot-custom-end-ts-frueh')).toHaveValue('16:00');
    expect(screen.getByText(/Abweichend von 07:00-15:00/)).toBeInTheDocument();
  });

  it('hides the editor and applies on click when custom editing is off', async () => {
    const user = userEvent.setup();
    const { onApply } = renderDialog({ allowCustomEditing: false });

    expect(screen.queryByTestId('schedule-timeslot-custom-start-ts-frueh')).toBeNull();
    expect(screen.queryByTestId('schedule-timeslot-apply')).toBeNull();

    await user.click(screen.getByTestId('schedule-timeslot-option-ts-mittel'));

    expect(onApply).toHaveBeenCalledWith('ts-mittel');
  });

  it('shows no editor for a slot that cannot be customized', async () => {
    const user = userEvent.setup();
    const locked = [{ ...OPTIONS[0], canCustomize: false }];
    const { onApply } = renderDialog({ options: locked });

    expect(screen.queryByTestId('schedule-timeslot-custom-start-ts-frueh')).toBeNull();

    await user.click(screen.getByTestId('schedule-timeslot-apply'));

    expect(onApply).toHaveBeenCalledWith('ts-frueh');
  });
});
