// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AbsenceAssignmentConflictDialog from '../AbsenceAssignmentConflictDialog';
import type { AbsenceAssignmentConflict } from '@/hooks/useAbsenceAssignmentConflicts';

const conflict: AbsenceAssignmentConflict = {
  doctorId: 'd1',
  doctorName: 'Müller',
  employeeId: 'e1',
  date: '2026-03-02',
  absencePosition: 'Krank',
  workplace: 'CT',
  shiftId: 's1',
};

function renderDialog(overrides: Partial<React.ComponentProps<typeof AbsenceAssignmentConflictDialog>> = {}) {
  const props = {
    open: true,
    current: conflict,
    total: 3,
    handled: 0,
    isRemoving: false,
    isKeeping: false,
    onRemove: vi.fn(),
    onKeep: vi.fn(),
    onSkip: vi.fn(),
    onSkipAll: vi.fn(),
    ...overrides,
  };
  return { ...props, ...{ render: render(<AbsenceAssignmentConflictDialog {...props} />) } };
}

describe('AbsenceAssignmentConflictDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders nothing when there is no current conflict', () => {
    const { container } = render(<AbsenceAssignmentConflictDialog open current={null} total={0} handled={0} isRemoving={false} isKeeping={false} onRemove={vi.fn()} onKeep={vi.fn()} onSkip={vi.fn()} onSkipAll={vi.fn()} />);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows the colleague, date, absence and workplace', () => {
    renderDialog();
    expect(screen.getAllByText(/Müller/).length).toBeGreaterThan(0);
    expect(screen.getByText(/02\.03\.2026/)).toBeTruthy();
    expect(screen.getByText(/Krank/)).toBeTruthy();
    expect(screen.getByText(/CT/)).toBeTruthy();
  });

  it('shows the progress counter', () => {
    renderDialog({ handled: 1 });
    expect(screen.getByText('2 von 3')).toBeTruthy();
  });

  it('calls onRemove when the destructive button is clicked', async () => {
    const user = userEvent.setup();
    const { onRemove } = renderDialog();
    await user.click(screen.getByRole('button', { name: /Aus Arbeitsplatz entfernen/i }));
    expect(onRemove).toHaveBeenCalledWith(conflict);
  });

  it('calls onKeep when "Beibehalten" is clicked', async () => {
    const user = userEvent.setup();
    const { onKeep } = renderDialog();
    await user.click(screen.getByRole('button', { name: /Beibehalten/i }));
    expect(onKeep).toHaveBeenCalledWith(conflict);
  });

  it('calls onSkip when "Jetzt nicht" is clicked', async () => {
    const user = userEvent.setup();
    const { onSkip } = renderDialog();
    await user.click(screen.getByRole('button', { name: /Jetzt nicht/i }));
    expect(onSkip).toHaveBeenCalledWith(conflict);
  });

  it('calls onSkipAll when "Alle überspringen" is clicked', async () => {
    const user = userEvent.setup();
    const { onSkipAll } = renderDialog();
    await user.click(screen.getByRole('button', { name: /Alle überspringen/i }));
    expect(onSkipAll).toHaveBeenCalled();
  });
});
