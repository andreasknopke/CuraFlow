import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import RotationAssignmentDialog from '@/components/schedule/RotationAssignmentDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
  doctorList: vi.fn(),
  shiftFilter: vi.fn(),
  centralAbsences: vi.fn(),
  createAssignment: vi.fn(),
  updateAssignment: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  db: {
    Doctor: { list: mocks.doctorList },
    ShiftEntry: { filter: mocks.shiftFilter },
  },
  api: {
    getGroupCentralAbsences: mocks.centralAbsences,
    createRotationAssignment: mocks.createAssignment,
    updateRotationAssignment: mocks.updateAssignment,
    deleteRotationAssignment: vi.fn(),
  },
}));

const DATE = '2026-08-05';

const DOCTORS = [
  { id: 'doc-1', name: 'Anna Meyer', role: 'Assistenzarzt', fte: 1, central_employee_id: 'employee-1' },
  { id: 'doc-2', name: 'Beate Zimmer', role: 'Oberarzt', fte: 1, central_employee_id: null },
];

function renderDialog() {
  return renderWithProviders(
    <RotationAssignmentDialog
      open
      onOpenChange={() => {}}
      workplace={{ id: 'wp-1', name: 'Gyn1', group_id: 7, canWrite: true }}
      date={DATE}
      assignment={null}
      timeslotId={null}
      defaultEmployeeId={null}
    />
  );
}

const TIMESLOT_WORKPLACE = {
  id: 'wp-1',
  name: 'Gyn1',
  group_id: 7,
  canWrite: true,
  timeslots_enabled: true,
  timeslots: [
    { id: 'ts-frueh', label: 'Früh', start_time: '07:00:00', end_time: '14:00:00' },
    { id: 'ts-spaet', label: 'Spät', start_time: '15:00:00', end_time: '23:00:00' },
  ],
};

interface TimeslotAssignment {
  id: string;
  employee_id: string;
  employee_name?: string;
  note?: string;
  timeslot_id?: string | null;
  start_time?: string | null;
  end_time?: string | null;
}

function renderTimeslotDialog(assignment: TimeslotAssignment | null = null) {
  return renderWithProviders(
    <RotationAssignmentDialog
      open
      onOpenChange={() => {}}
      workplace={TIMESLOT_WORKPLACE}
      date={DATE}
      assignment={assignment}
      timeslotId={assignment?.timeslot_id ?? null}
      defaultEmployeeId={null}
    />
  );
}

describe('RotationAssignmentDialog', () => {
  beforeEach(() => {
    mocks.doctorList.mockResolvedValue(DOCTORS);
    mocks.shiftFilter.mockResolvedValue([]);
    mocks.centralAbsences.mockResolvedValue({ absences: [] });
    mocks.createAssignment.mockReset();
    mocks.updateAssignment.mockReset();
  });

  it('marks a doctor with a local "Nicht verfügbar" shift as not available', async () => {
    mocks.shiftFilter.mockResolvedValue([
      { doctor_id: 'doc-1', date: DATE, position: 'Nicht verfügbar' },
    ]);
    const user = userEvent.setup();

    renderDialog();

    await user.click(await screen.findByRole('combobox'));
    await screen.findByText('Anna Meyer · nicht verfügbar');
    // Der nicht betroffene Mitarbeiter bleibt ohne Suffix
    expect(screen.getByText('Beate Zimmer')).toBeInTheDocument();

    // Der Filter fragt per Gleichheit (kein $eq-Operator) am Zieldatum ab
    expect(mocks.shiftFilter).toHaveBeenCalledWith({ date: DATE });

    // Auswahl zeigt den Warnhinweis
    await user.click(screen.getByText('Anna Meyer · nicht verfügbar'));
    expect(await screen.findByText(/ist am .* als „Nicht verfügbar" eingetragen/)).toBeInTheDocument();
  });

  it('marks a doctor with a central absence as not available (via central_employee_id)', async () => {
    mocks.centralAbsences.mockResolvedValue({
      absences: [{ employee_id: 'employee-1', date: DATE, position: 'nicht verfuegbar' }],
    });
    const user = userEvent.setup();

    renderDialog();

    await user.click(await screen.findByRole('combobox'));
    await screen.findByText('Anna Meyer · nicht verfügbar');
  });

  it('does not mark doctors when no absence exists', async () => {
    const user = userEvent.setup();

    renderDialog();

    await user.click(await screen.findByRole('combobox'));
    await screen.findByText('Anna Meyer');
    expect(screen.queryByText(/· nicht verfügbar/)).toBeNull();
  });

  describe('Zeitfenster (anpassbare Slot-Zeiten)', () => {
    it('offers the rotation timeslots with their times and no "Individuell"', async () => {
      const user = userEvent.setup();

      renderTimeslotDialog();

      await user.click(screen.getByLabelText('Zeitfenster'));
      expect(await screen.findByText('Früh (07:00–14:00)')).toBeInTheDocument();
      expect(screen.getByText('Spät (15:00–23:00)')).toBeInTheDocument();
      expect(screen.queryByText('Individuell')).toBeNull();
    });

    it('keeps the slot reference but stores adjusted times', async () => {
      const user = userEvent.setup();

      renderTimeslotDialog();

      // Wait for the employee list — the select only renders once it loaded.
      await user.click(await screen.findByLabelText('Mitarbeiter'));
      await user.click(await screen.findByText('Anna Meyer'));

      await user.click(screen.getByLabelText('Zeitfenster'));
      await user.click(await screen.findByText('Früh (07:00–14:00)'));

      // Prefilled from the slot …
      expect(screen.getByTestId('rotation-assignment-custom-start')).toHaveValue('07:00');
      expect(screen.getByTestId('rotation-assignment-custom-end')).toHaveValue('14:00');

      // … then adjusted to a later start (e.g. the Springer comes an hour later).
      fireEvent.change(screen.getByTestId('rotation-assignment-custom-start'), { target: { value: '08:00' } });
      fireEvent.change(screen.getByTestId('rotation-assignment-custom-end'), { target: { value: '15:00' } });

      await user.click(screen.getByRole('button', { name: 'Speichern' }));

      await waitFor(() => { expect(mocks.createAssignment).toHaveBeenCalledTimes(1); });
      expect(mocks.createAssignment).toHaveBeenCalledWith(7, expect.objectContaining({
        employee_id: 'doc-1',
        timeslot_id: 'ts-frueh',
        start_time: '08:00',
        end_time: '15:00',
      }));
    });

    it('sends no override when the slot times are left unchanged', async () => {
      const user = userEvent.setup();

      renderTimeslotDialog();

      await user.click(await screen.findByLabelText('Mitarbeiter'));
      await user.click(await screen.findByText('Anna Meyer'));

      await user.click(screen.getByLabelText('Zeitfenster'));
      await user.click(await screen.findByText('Früh (07:00–14:00)'));

      await user.click(screen.getByRole('button', { name: 'Speichern' }));

      await waitFor(() => { expect(mocks.createAssignment).toHaveBeenCalledTimes(1); });
      expect(mocks.createAssignment).toHaveBeenCalledWith(7, expect.objectContaining({
        timeslot_id: 'ts-frueh',
        start_time: null,
        end_time: null,
      }));
    });

    it('drops the override when the planner resets to the slot times', async () => {
      const user = userEvent.setup();

      renderTimeslotDialog({
        id: 'a-1',
        employee_id: 'doc-1',
        timeslot_id: 'ts-frueh',
        start_time: '08:00:00',
        end_time: '15:00:00',
      });

      // Stored override is shown as an editable, prefilled deviation.
      expect(screen.getByTestId('rotation-assignment-custom-start')).toHaveValue('08:00');
      expect(screen.getByTestId('rotation-assignment-custom-end')).toHaveValue('15:00');

      await user.click(screen.getByTestId('rotation-assignment-reset-times'));
      await user.click(screen.getByRole('button', { name: 'Speichern' }));

      await waitFor(() => { expect(mocks.updateAssignment).toHaveBeenCalledTimes(1); });
      expect(mocks.updateAssignment).toHaveBeenCalledWith(7, 'a-1', expect.objectContaining({
        timeslot_id: 'ts-frueh',
        start_time: null,
        end_time: null,
      }));
    });

    it('falls back to the slot times when the assignment has no stored override', () => {
      renderTimeslotDialog({
        id: 'a-1',
        employee_id: 'doc-1',
        timeslot_id: 'ts-spaet',
        start_time: null,
        end_time: null,
      });

      expect(screen.getByTestId('rotation-assignment-custom-start')).toHaveValue('15:00');
      expect(screen.getByTestId('rotation-assignment-custom-end')).toHaveValue('23:00');
    });
  });
});
