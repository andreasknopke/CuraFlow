import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AbsenceEntryChoiceDialog from '@/components/vacation/AbsenceEntryChoiceDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

/**
 * Admins used to be able to book a vacation only directly, so a team with
 * several admins could not submit their own wishes and let a colleague decide.
 * The same click now offers both paths.
 */

function renderDialog(overrides: Record<string, unknown> = {}) {
    const onChoose = vi.fn();
    const onOpenChange = vi.fn();
    renderWithProviders(
        <AbsenceEntryChoiceDialog
            open
            position="Urlaub"
            start={new Date('2026-09-15T00:00:00')}
            end={new Date('2026-09-15T00:00:00')}
            onOpenChange={onOpenChange}
            onChoose={onChoose}
            {...overrides}
        />,
        { withAuthProvider: false, withToaster: false },
    );
    return { onChoose, onOpenChange };
}

describe('AbsenceEntryChoiceDialog', () => {
    it('offers the wish and the direct path', async () => {
        renderDialog();

        expect(await screen.findByRole('button', { name: /Als Wunsch eintragen/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Direkt eintragen/ })).toBeInTheDocument();
    });

    it('reports the wish choice', async () => {
        const user = userEvent.setup();
        const { onChoose } = renderDialog();

        await user.click(await screen.findByTestId('absence-entry-choice-wish'));

        expect(onChoose).toHaveBeenCalledWith('wish');
    });

    it('reports the direct choice', async () => {
        const user = userEvent.setup();
        const { onChoose } = renderDialog();

        await user.click(await screen.findByTestId('absence-entry-choice-direct'));

        expect(onChoose).toHaveBeenCalledWith('direct');
    });

    it('shows a single day for a single click', async () => {
        renderDialog();

        expect(await screen.findByText('15.09.2026')).toBeInTheDocument();
    });

    it('shows the range for a dragged selection', async () => {
        renderDialog({ start: new Date('2026-09-15T00:00:00'), end: new Date('2026-09-19T00:00:00') });

        expect(await screen.findByText('15.09.2026 – 19.09.2026')).toBeInTheDocument();
    });

    it('closes without choosing', async () => {
        const user = userEvent.setup();
        const { onChoose, onOpenChange } = renderDialog();

        await user.click(await screen.findByRole('button', { name: /Abbrechen/ }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(onChoose).not.toHaveBeenCalled();
    });
});
