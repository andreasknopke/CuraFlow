import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import PendingWishDialog from '@/components/schedule/PendingWishDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const QUESTION = {
  doctorId: 'doc-1',
  doctorName: 'Anna Meyer',
  date: '2026-09-07',
  position: 'Frühdienst',
  wishes: [
    { id: 'w1', type: 'service', position: 'Frühdienst' },
  ],
};

function renderDialog(question = QUESTION) {
  const onAnswer = vi.fn();
  renderWithProviders(
    <PendingWishDialog question={question} onAnswer={onAnswer} />,
    { withAuthProvider: false, withToaster: false },
  );
  return { onAnswer };
}

describe('PendingWishDialog', () => {
  it('shows the open wish and the three decisions', async () => {
    renderDialog();

    expect(await screen.findByTestId('pending-wish-dialog')).toBeInTheDocument();
    expect(screen.getByText(/Anna Meyer/)).toBeInTheDocument();
    expect(screen.getByText(/Dienstwunsch: Frühdienst/)).toBeInTheDocument();
    expect(screen.getByTestId('pending-wish-remember')).toHaveTextContent('Mitarbeiter eintragen und Dienstwunsch merken');
    expect(screen.getByTestId('pending-wish-reject')).toHaveTextContent('Dienstwunsch ablehnen');
    expect(screen.getByTestId('pending-wish-cancel')).toHaveTextContent('Abbrechen');
  });

  it('reports remember', async () => {
    const user = userEvent.setup();
    const { onAnswer } = renderDialog();

    await user.click(await screen.findByTestId('pending-wish-remember'));
    expect(onAnswer).toHaveBeenCalledWith('remember');
  });

  it('reports reject', async () => {
    const user = userEvent.setup();
    const { onAnswer } = renderDialog();

    await user.click(await screen.findByTestId('pending-wish-reject'));
    expect(onAnswer).toHaveBeenCalledWith('reject');
  });

  it('reports cancel', async () => {
    const user = userEvent.setup();
    const { onAnswer } = renderDialog();

    await user.click(await screen.findByTestId('pending-wish-cancel'));
    expect(onAnswer).toHaveBeenCalledWith('cancel');
  });
});
