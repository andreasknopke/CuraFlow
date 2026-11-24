import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import StaffPlanNoteDialog from '@/components/schedule/StaffPlanNoteDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

interface RenderOptions {
  initialValue?: string;
  onDelete?: () => void;
}

function renderDialog({ initialValue = '', onDelete }: RenderOptions = {}) {
  const onSave = vi.fn();
  const onOpenChange = vi.fn();
  renderWithProviders(
    <StaffPlanNoteDialog
      open
      onOpenChange={onOpenChange}
      employeeName="Dr. Meyer"
      dateLabel="26.10.2026"
      initialValue={initialValue}
      onSave={onSave}
      onDelete={onDelete}
    />,
  );
  return { onSave, onOpenChange };
}

describe('StaffPlanNoteDialog', () => {
  it('names the employee and the day in the header', () => {
    renderDialog({ initialValue: 'Kongress' });

    expect(screen.getByTestId('staff-plan-note-dialog')).toHaveTextContent('Dr. Meyer');
    expect(screen.getByTestId('staff-plan-note-dialog')).toHaveTextContent('26.10.2026');
    expect(screen.getByTestId('staff-plan-note-input')).toHaveValue('Kongress');
  });

  it('saves the trimmed text and closes', async () => {
    const user = userEvent.setup();
    const { onSave, onOpenChange } = renderDialog();

    await user.type(screen.getByTestId('staff-plan-note-input'), '  Kongress  ');
    await user.click(screen.getByTestId('staff-plan-note-save'));

    expect(onSave).toHaveBeenCalledWith('Kongress');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('offers no delete action for a new note', () => {
    renderDialog();

    expect(screen.queryByTestId('staff-plan-note-delete')).not.toBeInTheDocument();
  });

  it('deletes an existing note when its text is cleared and saved', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    const { onSave } = renderDialog({ initialValue: 'Kongress', onDelete });

    await user.clear(screen.getByTestId('staff-plan-note-input'));
    await user.click(screen.getByTestId('staff-plan-note-save'));

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});
