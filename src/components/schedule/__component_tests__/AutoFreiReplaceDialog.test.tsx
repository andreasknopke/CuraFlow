// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AutoFreiReplaceDialog from '../AutoFreiReplaceDialog';

function renderDialog(onAnswer = vi.fn()) {
  render(
    <AutoFreiReplaceDialog
      open
      dateLabel="12.12."
      existingPosition="Bereitschaftsdienst"
      onAnswer={onAnswer}
    />,
  );
  return onAnswer;
}

describe('AutoFreiReplaceDialog', () => {
  it('names the conflicting day and position', () => {
    renderDialog();
    expect(screen.getByTestId('auto-frei-replace-dialog').textContent).toContain('12.12.');
    expect(screen.getByTestId('auto-frei-replace-dialog').textContent).toContain('Bereitschaftsdienst');
  });

  it('answers yes without the session opt-in by default', async () => {
    const onAnswer = renderDialog();
    await userEvent.click(screen.getByTestId('auto-frei-replace-yes'));
    expect(onAnswer).toHaveBeenCalledWith('yes', false);
  });

  it('answers no without the session opt-in by default', async () => {
    const onAnswer = renderDialog();
    await userEvent.click(screen.getByTestId('auto-frei-replace-no'));
    expect(onAnswer).toHaveBeenCalledWith('no', false);
  });

  it('reports cancel when the user aborts', async () => {
    const onAnswer = renderDialog();
    await userEvent.click(screen.getByTestId('auto-frei-replace-cancel'));
    expect(onAnswer).toHaveBeenCalledWith('cancel', false);
  });

  it('passes the session opt-in through when checked', async () => {
    const onAnswer = renderDialog();
    await userEvent.click(screen.getByLabelText(/In dieser Sitzung immer automatisch/));
    await userEvent.click(screen.getByTestId('auto-frei-replace-yes'));
    expect(onAnswer).toHaveBeenCalledWith('yes', true);
  });
});
