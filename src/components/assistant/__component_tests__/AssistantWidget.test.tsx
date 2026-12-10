/**
 * The navigation assistant panel (ADR-0006).
 *
 * These tests pin the contract the widget has with the server: render what came
 * back, never invent a page, and say plainly when nothing matched.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AssistantWidget from '@/components/assistant/AssistantWidget';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { AssistantAnswer } from '@/types';

const mocks = vi.hoisted(() => ({
    askAssistant: vi.fn(),
    navigate: vi.fn(),
}));

vi.mock('@/api/client', () => ({
    api: { askAssistant: mocks.askAssistant },
    db: {},
}));

vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
    return { ...actual, useNavigate: () => mocks.navigate };
});

const MATCHED: AssistantAnswer = {
    matched: true,
    capability: {
        id: 'shift.assign',
        label: 'Dienst eintragen',
        aliases: ['Dienst eintragen', 'Mitarbeiter einteilen'],
        summary: 'Place a doctor into a position on a date.',
        module: 'schedule',
        ui: 'Schedule',
        status: 'draft',
        audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
        steps: ['Öffne **Wochenplan**.', 'Ziehe einen Mitarbeiter in die Zelle.'],
        note: 'Dienstwünsche werden automatisch genehmigt.',
        prerequisites: [],
    },
    suggestions: [],
    clarify: null,
    source: 'llm',
    catalogVersion: 1,
};

const NOT_MATCHED: AssistantAnswer = {
    matched: false,
    capability: null,
    suggestions: [
        {
            id: 'wish.create',
            label: 'Wunsch eintragen',
            aliases: ['Wunsch eintragen'],
            summary: 'Record a duty wish for a date.',
            module: 'wish',
            ui: 'WishList',
            status: 'draft',
            audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
            steps: [],
            note: null,
            prerequisites: [],
        },
    ],
    clarify: null,
    source: 'none',
    catalogVersion: 1,
};

/** A capability whose steps cite controls, to prove the chips render. */
const WITH_CONTROLS: AssistantAnswer = {
    matched: true,
    capability: {
        id: 'staff.create',
        label: 'Mitarbeiter anlegen',
        aliases: ['Mitarbeiter anlegen'],
        summary: 'Add an employee to the team.',
        module: 'staff',
        ui: 'Staff',
        status: 'draft',
        audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
        steps: [
            'Öffne **Team**.',
            'Klicke {{button:Teammitglied hinzufügen}}.',
            'Klicke das Zahnrad {{icon:Settings}}.',
        ],
        note: null,
        prerequisites: [],
    },
    suggestions: [],
    clarify: null,
    source: 'llm',
    catalogVersion: 1,
};

/** The reported case: the steps work only once an employee and a duty exist. */
const ASSIGNABLE: AssistantAnswer = {
    matched: true,
    capability: {
        id: 'shift.assign',
        label: 'Dienst eintragen',
        aliases: ['Dienst eintragen'],
        summary: 'Place a doctor into a position on a date.',
        module: 'schedule',
        ui: 'Schedule',
        status: 'draft',
        audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
        prerequisites: [
            { text: 'Mitarbeiter anlegen', capabilityId: 'staff.create' },
            { text: 'Arbeitsplatz anlegen', capabilityId: 'workplace.create' },
        ],
        steps: ['Öffne **Wochenplan**.', 'Ziehe einen Mitarbeiter in die Zelle.'],
        note: null,
    },
    suggestions: [],
    clarify: null,
    source: 'llm',
    catalogVersion: 1,
};

/** Symbol-only buttons from four different toolbars, all cited as chips. */
const SYMBOL_ONLY: AssistantAnswer = {
    matched: true,
    capability: {
        id: 'schedule.undo',
        label: 'Rückgängig',
        aliases: ['Rückgängig'],
        summary: 'Undo the last change of the session.',
        module: 'schedule',
        ui: 'Schedule',
        status: 'draft',
        audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
        steps: [
            'Klicke {{icon:Undo2}}.',
            'Klicke {{icon:Eye}}.',
            'Klicke {{icon:Award}}.',
            'Klicke {{icon:Settings2}}.',
        ],
        note: null,
        prerequisites: [],
    },
    suggestions: [],
    clarify: null,
    source: 'llm',
    catalogVersion: 1,
};

/**
 * The reported case: colours are a tenant-wide setting behind `!isReadOnly`, and
 * the answer used to describe the path to a control a normal user never sees.
 */
const ADMIN_ONLY: AssistantAnswer = {
    matched: true,
    capability: {
        id: 'schedule.colors',
        label: 'Farben anpassen',
        aliases: ['Farben anpassen'],
        summary: 'Recolour roles, workplaces and sections for the whole tenant.',
        module: 'schedule',
        ui: 'Schedule',
        status: 'draft',
        audience: {
            kind: 'admin',
            label: 'Nur Admins mit der Berechtigung „Dienstplan bearbeiten“',
        },
        steps: ['Öffne **Wochenplan**.', 'Klicke {{icon:Palette}}.'],
        note: null,
        prerequisites: [],
    },
    suggestions: [],
    clarify: null,
    source: 'alias',
    catalogVersion: 1,
};

/**
 * The reported case: "Rotation ändern" fits three places, and the Adminbereich
 * won — the one a planner means least often.
 */
const CLARIFY: AssistantAnswer = {
    matched: false,
    capability: null,
    suggestions: [],
    clarify: {
        question: 'Wo willst du die Rotation ändern?',
        options: [
            {
                ui: 'Training',
                pageLabel: 'Rotationsplaner',
                hint: 'Termine im Kalender eintragen oder verschieben',
                capability: {
                    id: 'rotation.apply',
                    label: 'Rotation anwenden',
                    aliases: ['Rotation anwenden'],
                    summary: 'Paint a rotation into the calendar.',
                    module: 'rotation',
                    ui: 'Training',
                    status: 'draft',
                    audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
                    steps: ['Öffne **Rotationsplaner**.', 'Klicke Start- und Endtag an.'],
                    note: null,
                    prerequisites: [],
                },
            },
            {
                ui: 'Schedule',
                pageLabel: 'Wochenplan',
                hint: 'Springer-Einsatz umplanen',
                capability: {
                    id: 'rotation.assignment_edit',
                    label: 'Springer umplanen',
                    aliases: ['Springer umplanen'],
                    summary: 'Move a pool assignment to another slot.',
                    module: 'rotation',
                    ui: 'Schedule',
                    status: 'draft',
                    audience: { kind: 'everyone', label: 'Alle angemeldeten Benutzer' },
                    steps: ['Öffne **Wochenplan**.', 'Klicke die bestehende Einteilung an.'],
                    note: null,
                    prerequisites: [],
                },
            },
        ],
    },
    source: 'none',
    catalogVersion: 1,
};

async function openPanel(
    onReportAnswer?: (prefill: { title: string; description: string }) => void,
    { route = '/' }: { route?: string } = {},
) {
    renderWithProviders(<AssistantWidget onReportAnswer={onReportAnswer} />, { route });
    await userEvent.click(screen.getByTestId('assistant-launcher'));
}

/** Typed so the assertions read the real payload instead of casting it. */
function reportSpy() {
    return vi.fn<(prefill: { title: string; description: string }) => void>();
}

async function ask(question: string) {
    await userEvent.type(screen.getByLabelText('Frage'), question);
    await userEvent.click(screen.getByRole('button', { name: 'Frage senden' }));
}

beforeEach(() => {
    mocks.askAssistant.mockReset();
    mocks.navigate.mockReset();
});

describe('AssistantWidget', () => {
    it('renders a launcher and stays closed until it is used', () => {
        renderWithProviders(<AssistantWidget />);

        expect(screen.getByTestId('assistant-launcher')).toBeInTheDocument();
        expect(screen.queryByLabelText('Frage')).not.toBeInTheDocument();
    });

    it('shows the label, the steps and the page for a match', async () => {
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        expect(await screen.findByText('Dienst eintragen')).toBeInTheDocument();
        // Emphasis splits the step across elements, so assert on the text.
        const steps = screen.getAllByRole('listitem').map((item) => item.textContent);
        expect(steps).toContain('Öffne Wochenplan.');
        expect(screen.getByText('Dienstwünsche werden automatisch genehmigt.')).toBeInTheDocument();
        // The button names the page the way the sidebar does, not the page key.
        expect(screen.getByRole('button', { name: /Zu Wochenplan/ })).toBeInTheDocument();
        expect(mocks.askAssistant).toHaveBeenCalledWith('Wie trage ich einen Dienst ein?');
    });

    it('never shows an internal identifier such as the page key or the module', async () => {
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        await screen.findByText('Dienst eintragen');
        const text = document.body.textContent ?? '';

        // "Schedule" and "schedule" are internal; the user reads "Wochenplan".
        expect(text).not.toMatch(/\bschedule\b/i);
    });

    it('navigates to the page and closes the panel', async () => {
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        await userEvent.click(await screen.findByRole('button', { name: /Zu Wochenplan/ }));

        expect(mocks.navigate).toHaveBeenCalledWith('/schedule');
        await waitFor(() => {
            expect(screen.queryByLabelText('Frage')).not.toBeInTheDocument();
        });
    });

    it('says so plainly and offers suggestions when nothing matched', async () => {
        mocks.askAssistant.mockResolvedValue(NOT_MATCHED);
        await openPanel();
        await ask('Wie kündige ich?');

        expect(await screen.findByText(/keine Funktion gefunden/)).toBeInTheDocument();
        expect(screen.getByText('Wunsch eintragen')).toBeInTheDocument();
    });

    it('reports an unreachable assistant instead of pretending to answer', async () => {
        mocks.askAssistant.mockRejectedValue(new Error('offline'));
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        expect(await screen.findByText('Der Assistent ist gerade nicht erreichbar.')).toBeInTheDocument();
    });

    it('does not call the API for a question that is too short', async () => {
        await openPanel();
        await userEvent.type(screen.getByLabelText('Frage'), 'a');

        expect(screen.getByRole('button', { name: 'Frage senden' })).toBeDisabled();
        expect(mocks.askAssistant).not.toHaveBeenCalled();
    });

    it('renders nothing when hidden', () => {
        renderWithProviders(<AssistantWidget hidden />);

        expect(screen.queryByTestId('assistant-launcher')).not.toBeInTheDocument();
    });

    it('renders a cited control as a chip with its real label', async () => {
        mocks.askAssistant.mockResolvedValue(WITH_CONTROLS);
        await openPanel();
        await ask('Wie lege ich einen Mitarbeiter an?');

        // The chip carries the label the button really has, so the reader can
        // match it against the screen.
        expect(await screen.findByText('Teammitglied hinzufügen')).toBeInTheDocument();
        // Markers never leak into the rendered text.
        expect(document.body.textContent).not.toContain('{{');
    });

    it('renders a symbol-only control as an icon, without inventing a label', async () => {
        mocks.askAssistant.mockResolvedValue(WITH_CONTROLS);
        await openPanel();
        await ask('Wie lege ich einen Mitarbeiter an?');

        await screen.findByText('Teammitglied hinzufügen');
        const steps = screen.getAllByRole('listitem').map((item) => item.textContent);

        // The icon step has no text of its own beyond the sentence.
        expect(steps).toContain('Klicke das Zahnrad .');
        expect(steps.join(' ')).not.toContain('Settings');
        // A mapped icon draws a glyph; an unmapped one renders a visible "?".
        expect(steps.join(' ')).not.toContain('?');
    });

    it('draws every symbol the guide may cite, not a placeholder', async () => {
        mocks.askAssistant.mockResolvedValue(SYMBOL_ONLY);
        await openPanel();
        await ask('Wie mache ich etwas rückgängig?');

        await screen.findByText('Rückgängig');

        // The chip carries the lucide name as its title, so a reader can match
        // the glyph. A name missing from ICON_MAP shows "?" instead.
        for (const name of ['Undo2', 'Eye', 'Award', 'Settings2']) {
            const chip = screen.getByTitle(name);
            expect(chip.textContent).not.toBe('?');
            expect(chip.querySelector('svg')).not.toBeNull();
        }
    });

    it('names what must exist first, and asks about it when clicked', async () => {
        mocks.askAssistant.mockResolvedValue(ASSIGNABLE);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        // The prerequisite is a separate block, not step 0: a reader who is
        // already set up must not be told to create an employee every time.
        expect(await screen.findByText('Das muss vorher existieren')).toBeInTheDocument();
        const steps = within(screen.getByRole('list', { name: 'Schritte' }))
            .getAllByRole('listitem').map((item) => item.textContent);
        expect(steps).toEqual(['Öffne Wochenplan.', 'Ziehe einen Mitarbeiter in die Zelle.']);

        // Linked prerequisites are a question the user can hand back, so the
        // next answer does not depend on them phrasing it themselves.
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await userEvent.click(screen.getByRole('button', { name: 'Mitarbeiter anlegen' }));

        expect(mocks.askAssistant).toHaveBeenLastCalledWith('Wie geht „Mitarbeiter anlegen“?');
    });

    it('reports a wrong answer with the question and the answer already filled in', async () => {
        const onReport = reportSpy();
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel(onReport);
        await ask('Wie trage ich einen Dienst ein?');

        await userEvent.click(await screen.findByTestId('assistant-report-answer'));

        expect(onReport).toHaveBeenCalledTimes(1);
        const [prefill] = onReport.mock.calls[0];
        expect(prefill.title).toContain('Wie trage ich einen Dienst ein?');
        expect(prefill.description).toContain('shift.assign');
        // The panel closes so the report dialog is not behind it.
        expect(screen.queryByLabelText('Frage')).not.toBeInTheDocument();
    });

    it('offers the same report path when nothing was found', async () => {
        const onReport = reportSpy();
        mocks.askAssistant.mockResolvedValue(NOT_MATCHED);
        await openPanel(onReport);
        await ask('Wie beantrage ich Urlaub?');

        await userEvent.click(await screen.findByTestId('assistant-report-answer'));

        const [prefill] = onReport.mock.calls[0];
        expect(prefill.description).toContain('keine Funktion gefunden');
    });

    it('asks which place instead of claiming it found nothing', async () => {
        mocks.askAssistant.mockResolvedValue(CLARIFY);
        await openPanel();
        await ask('Rotation ändern');

        expect(await screen.findByText('Wo willst du die Rotation ändern?')).toBeInTheDocument();
        // The places are buttons, each labelled with the page as the sidebar
        // shows it plus what happens there — choosing must be possible without
        // reading an answer first.
        expect(screen.getByTestId('assistant-clarify-rotation.apply')).toHaveTextContent('Rotationsplaner');
        expect(screen.getByTestId('assistant-clarify-rotation.apply'))
            .toHaveTextContent('Termine im Kalender eintragen oder verschieben');
        expect(screen.getByTestId('assistant-clarify-rotation.assignment_edit')).toHaveTextContent('Wochenplan');
        expect(screen.queryByText('Dazu habe ich keine Funktion gefunden.')).not.toBeInTheDocument();
    });

    it('answers from the place that was picked', async () => {
        mocks.askAssistant.mockResolvedValue(CLARIFY);
        await openPanel();
        await ask('Rotation ändern');

        await userEvent.click(await screen.findByTestId('assistant-clarify-rotation.assignment_edit'));

        const steps = within(await screen.findByRole('list', { name: 'Schritte' }))
            .getAllByRole('listitem').map((item) => item.textContent);
        expect(steps).toEqual(['Öffne Wochenplan.', 'Klicke die bestehende Einteilung an.']);
        expect(screen.getByRole('button', { name: /Zu Wochenplan/ })).toBeInTheDocument();
        // Picking is not a new question: the server is asked once.
        expect(mocks.askAssistant).toHaveBeenCalledTimes(1);

        // The choice can be wrong, so the counter-question has to be reachable
        // again without typing the question a second time.
        await userEvent.click(screen.getByTestId('assistant-clarify-back'));
        expect(screen.getByText('Wo willst du die Rotation ändern?')).toBeInTheDocument();
    });

    it('says who may use the function before the steps', async () => {
        // The reported case: "Farben anpassen" is an admin setting, and a normal
        // user was told how to reach a button they cannot see.
        mocks.askAssistant.mockResolvedValue(ADMIN_ONLY);
        await openPanel();
        await ask('Farben anpassen');

        const box = await screen.findByTestId('assistant-audience');
        expect(box).toHaveTextContent('Wer darf das: Nur Admins mit der Berechtigung „Dienstplan bearbeiten“');
        // Above the steps: reading the path first is wasted attention when the
        // reader may not follow it.
        const steps = screen.getByRole('list', { name: 'Schritte' });
        expect(box.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('marks an open function as open instead of warning', async () => {
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        expect(await screen.findByTestId('assistant-audience'))
            .toHaveTextContent('Wer darf das: Alle angemeldeten Benutzer');
    });

    it('marks the page the reader is standing on, without choosing for them', async () => {
        mocks.askAssistant.mockResolvedValue(CLARIFY);
        await openPanel(undefined, { route: '/training' });
        await ask('Rotation ändern');

        // Standing in the Rotationsplaner says nothing about intent — the reader
        // may be asking about the Wochenplan. So the page is marked, not picked:
        // no answer is shown until they choose.
        expect(await screen.findByText('Wo willst du die Rotation ändern?')).toBeInTheDocument();
        expect(screen.queryByRole('list', { name: 'Schritte' })).not.toBeInTheDocument();

        const here = screen.getByText('hier');
        expect(here.closest('button')).toBe(screen.getByTestId('assistant-clarify-rotation.apply'));

        // ... and it is first, so the reader does not scan the list for it.
        const options = screen.getAllByTestId(/^assistant-clarify-rotation\./);
        expect(options[0]).toBe(screen.getByTestId('assistant-clarify-rotation.apply'));
    });

    it('marks the Wochenplan on the root route, which renders it', async () => {
        mocks.askAssistant.mockResolvedValue(CLARIFY);
        // The default route is the main page, and the main page is the
        // Wochenplan — the case of a reader who never navigated away.
        await openPanel(undefined, { route: '/' });
        await ask('Rotation ändern');

        const here = await screen.findByText('hier');
        expect(here.closest('button')).toBe(screen.getByTestId('assistant-clarify-rotation.assignment_edit'));
    });

    it('marks nothing when the reader stands on a page that is not offered', async () => {
        mocks.askAssistant.mockResolvedValue(CLARIFY);
        await openPanel(undefined, { route: '/staff' });
        await ask('Rotation ändern');

        expect(await screen.findByText('Wo willst du die Rotation ändern?')).toBeInTheDocument();
        expect(screen.queryByText('hier')).not.toBeInTheDocument();
    });

    it('does not offer a report button without a report destination', async () => {
        // The widget is embedded elsewhere too; a dead button is worse than none.
        mocks.askAssistant.mockResolvedValue(MATCHED);
        await openPanel();
        await ask('Wie trage ich einen Dienst ein?');

        expect(await screen.findByText('Dienst eintragen')).toBeInTheDocument();
        expect(screen.queryByTestId('assistant-report-answer')).not.toBeInTheDocument();
    });
});
