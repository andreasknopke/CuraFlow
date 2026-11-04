/**
 * Pre-filling the bug report (ADR-0006).
 *
 * The report is sent to an external ticket system, so what matters here is that
 * the prefill actually reaches the editable fields — a prefill the reporter
 * cannot see or change is a silent data transfer, which is the opposite of what
 * this feature is for.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import TicketDialog from '@/components/TicketDialog';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

const mocks = vi.hoisted(() => ({
    reportBug: vi.fn<(title: string, description: string) => Promise<unknown>>(),
    requestFeature: vi.fn<(title: string, description: string) => Promise<unknown>>(),
}));

vi.mock('@/lib/ticketService', () => ({
    reportBug: mocks.reportBug,
    requestFeature: mocks.requestFeature,
}));

const PREFILL = {
    title: 'Falsche Assistenten-Antwort zu „Wo trage ich einen Dienst ein?“',
    description: 'Der Hilfe-Assistent hat eine falsche Antwort gegeben.\n\nFrage:\n  Wo trage ich einen Dienst ein?',
};

function renderDialog(initialContext: { title?: string; description?: string } | null) {
    const onOpenChange = vi.fn();
    renderWithProviders(
        <TicketDialog open onOpenChange={onOpenChange} initialContext={initialContext} />,
    );
    return { onOpenChange };
}

beforeEach(() => {
    mocks.reportBug.mockReset();
    mocks.requestFeature.mockReset();
});

describe('TicketDialog prefill', () => {
    it('puts the supplied title and description into the form', async () => {
        renderDialog(PREFILL);

        await waitFor(() => {
            expect(screen.getByLabelText('Titel *')).toHaveValue(PREFILL.title);
        });
        expect(screen.getByLabelText('Beschreibung')).toHaveValue(PREFILL.description);
    });

    it('leaves the fields editable so the reporter can redact', async () => {
        renderDialog(PREFILL);

        const description = screen.getByLabelText('Beschreibung');
        await waitFor(() => { expect(description).toHaveValue(PREFILL.description); });

        await userEvent.clear(description);
        await userEvent.type(description, 'Ohne Namen: die Seite stimmt nicht.');

        expect(description).toHaveValue('Ohne Namen: die Seite stimmt nicht.');
    });

    it('starts empty without a context', () => {
        renderDialog(null);

        expect(screen.getByLabelText('Titel *')).toHaveValue('');
        expect(screen.getByLabelText('Beschreibung')).toHaveValue('');
    });

    it('replaces the fields when a new report arrives after a close', async () => {
        // Closing resets the form; reopening with a different answer must show
        // the new text, not the old one and not an empty form.
        const { rerender } = renderWithProviders(
            <TicketDialog open onOpenChange={() => {}} initialContext={PREFILL} />,
        );

        await waitFor(() => { expect(screen.getByLabelText('Titel *')).toHaveValue(PREFILL.title); });

        rerender(
            <TicketDialog open onOpenChange={() => {}} initialContext={{ title: 'Zweiter Report', description: 'neu' }} />,
        );

        await waitFor(() => { expect(screen.getByLabelText('Titel *')).toHaveValue('Zweiter Report'); });
        expect(screen.getByLabelText('Beschreibung')).toHaveValue('neu');
    });

    it('submits the prefill as a bug report', async () => {
        mocks.reportBug.mockResolvedValue(undefined);
        renderDialog(PREFILL);

        await waitFor(() => { expect(screen.getByLabelText('Titel *')).toHaveValue(PREFILL.title); });
        await userEvent.click(screen.getByRole('button', { name: /Bug melden/i }));

        await waitFor(() => { expect(mocks.reportBug).toHaveBeenCalled(); });
        const [title, description] = mocks.reportBug.mock.calls[0];
        expect(title).toBe(PREFILL.title);
        expect(description).toBe(PREFILL.description);
    });

    /**
     * The dialog claims to list what is transmitted. `createTicket` also attaches
     * the last 50 console entries, so that claim was incomplete until it named
     * them — and client-side logs can contain names. Pinned here because the
     * payload grows in a different file from the list.
     */
    it('discloses the console logs that go with every report', () => {
        renderDialog(PREFILL);

        const disclosure = screen.getByText('Automatisch übermittelte Daten:').closest('div');
        expect(disclosure?.textContent).toContain('letzten 50 Einträge der Browser-Konsole');
    });

    it('discloses every field the service actually sends', () => {
        renderDialog(PREFILL);

        const text = screen.getByText('Automatisch übermittelte Daten:').closest('div')?.textContent ?? '';
        // Mirrors createTicket's body: system info, user, tenant, browser, IP,
        // console logs.
        for (const field of ['CuraFlow', 'Benutzername', 'Mandant', 'Browser', 'IP-Adresse', 'Browser-Konsole']) {
            expect(text).toContain(field);
        }
    });
});
