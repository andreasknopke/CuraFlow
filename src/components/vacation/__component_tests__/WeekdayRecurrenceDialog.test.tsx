import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import WeekdayRecurrenceDialog from '@/components/vacation/WeekdayRecurrenceDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import { createDbHandlers, server } from '@/test-utils/server';

const ABSENCE_TYPES = [
    { id: 'Urlaub', label: 'Urlaub', bgColor: '#16a34a', textColor: '#ffffff' },
    { id: 'Frei', label: 'Frei', bgColor: '#64748b', textColor: '#ffffff' },
    { id: 'Krank', label: 'Krank', bgColor: '#dc2626', textColor: '#ffffff' },
    { id: 'DELETE', label: 'Löschen', bgColor: '#f1f5f9', textColor: '#0f172a' },
];

function renderDialog(activeType = 'Urlaub') {
    const onApply = vi.fn();
    const onOpenChange = vi.fn();
    server.use(
        ...createDbHandlers({
            entities: {
                ShiftEntry: [],
            },
        }),
    );
    renderWithProviders(
        <WeekdayRecurrenceDialog
            open
            onOpenChange={onOpenChange}
            absenceTypes={ABSENCE_TYPES}
            activeType={activeType}
            selectedYear={2026}
            selectedDoctorId="doctor-1"
            onApply={onApply}
        />,
        { withAuthProvider: false, withToaster: false },
    );
    return { onApply, onOpenChange };
}

describe('WeekdayRecurrenceDialog', () => {
    it('starts with the status selected on the page', async () => {
        renderDialog('Frei');

        expect(
            await screen.findByTestId('vacation-recurrence-type-frei'),
        ).toHaveAttribute('aria-pressed', 'true');
    });

    it('applies the status chosen inside the dialog', async () => {
        const user = userEvent.setup();
        const { onApply } = renderDialog('Urlaub');

        await user.click(await screen.findByRole('checkbox', { name: 'Mo' }));
        await user.click(screen.getByTestId('vacation-recurrence-type-krank'));
        await user.click(screen.getByRole('button', { name: /Einträge erstellen/ }));

        expect(onApply).toHaveBeenCalledTimes(1);
        const [, , typeId] = onApply.mock.calls[0];
        expect(typeId).toBe('Krank');
    });

    it('does not offer the delete mode', async () => {
        renderDialog();

        expect(await screen.findByTestId('vacation-recurrence-type-urlaub')).toBeInTheDocument();
        expect(screen.queryByTestId('vacation-recurrence-type-delete')).not.toBeInTheDocument();
    });
});
