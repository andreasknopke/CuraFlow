/**
 * The navigation assistant (ADR-0006).
 *
 * Two mechanisms, one contract: the model may only pick from the closed
 * candidate list, and everything the user reads comes from the generated
 * navigator artifact. These tests pin both — especially the case where the model
 * invents an id, which must degrade to "no match" rather than to an answer.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import navigatorJson from '../catalog/generated/catalog.navigator.json' with { type: 'json' };
import catalogJson from '../catalog/generated/catalog.json' with { type: 'json' };
import { ambiguities } from '../catalog/ambiguities.js';
import { askAssistant, aliasScore, bestAliasMatch, clarifyOptions, namedPageKeys, probeModel } from '../assistant/answer.js';

const nav = navigatorJson as {
    capabilities: Array<{ id: string; ui: string | null; pageLabel: string | null; aliases: string[] }>;
};
const CAPABILITIES = nav.capabilities;

/** One entry per page key, with the label the sidebar shows. */
const PAGES: Array<{ ui: string; label: string }> = [
    ...new Map(
        CAPABILITIES
            .filter((c) => c.ui && c.pageLabel)
            .map((c) => [c.ui as string, { ui: c.ui as string, label: c.pageLabel as string }]),
    ).values(),
];

/**
 * "im Wochenplan", but "in der Dienstbesetzung" — the German case matters,
 * because the aliases were written the way a user would say the page.
 */
function pagePreposition(label: string): string {
    if (label === 'Dienstbesetzung' || label === 'Wunschkiste') return `in der ${label}`;
    if (label === 'Abwesenheiten') return `bei den ${label}`;
    return `im ${label}`;
}

function llmReply(id: string | null): Response {
    return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: JSON.stringify({ id }) } }] }),
    } as unknown as Response;
}

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('alias fallback, with no model configured', () => {
    it('resolves an unambiguous German question to its capability', async () => {
        const answer = await askAssistant('Wie verschiebe ich einen Dienst?');

        expect(answer.matched).toBe(true);
        expect(answer.capability?.id).toBe('shift.move');
        expect(answer.source).toBe('alias');
    });

    it('answers with the page and the steps from the catalog', async () => {
        const answer = await askAssistant('Wo lade ich ein Zertifikat hoch?');

        expect(answer.capability?.id).toBe('certificate.upload');
        expect(answer.capability?.ui).toBe('Staff');
        expect(answer.capability?.steps.length).toBeGreaterThan(0);
    });

    it('reports no match for a question the catalog cannot answer', async () => {
        const answer = await askAssistant('Wie kündige ich mein Arbeitsverhältnis?');

        expect(answer.matched).toBe(false);
        expect(answer.capability).toBeNull();
        expect(answer.source).toBe('none');
    });

    it('treats a wordless question as no match', async () => {
        const answer = await askAssistant('???');

        expect(answer.matched).toBe(false);
    });

    it('does not answer from a shared generic verb alone', () => {
        // 50% overlap with "Dienst eintragen", but the shared word is only the
        // verb. A wrong page is worse than no page.
        expect(bestAliasMatch('Rechnung eintragen')).toBeNull();
    });

    it('scores an unrelated capability below the match threshold', () => {
        const capability = {
            id: 'shift.assign',
            label: 'Dienst eintragen',
            aliases: ['Dienst eintragen', 'Mitarbeiter einteilen'],
            module: 'schedule',
            ui: 'Schedule',
            status: 'draft',
            steps: [],
            note: null,
        };

        expect(aliasScore('Urlaubsanspruch eintragen', capability)).toBeLessThan(1);
        expect(aliasScore('Dienst eintragen', capability)).toBe(1);
    });
});

/**
 * The property that matters most, measured rather than argued: the fallback must
 * never name the wrong function. Refusing is acceptable; a confident wrong page
 * is not, because the user follows it and gets stuck.
 *
 * This table is the regression net for the matcher. Some of the refusals below
 * are ties the model resolves trivially — that is the point of having both
 * mechanisms, and the UI shows the tied candidates as suggestions.
 */
describe('alias fallback never names the wrong function', () => {
    const expected: Array<[question: string, id: string | null]> = [
        // Clear matches.
        ['Wie verschiebe ich einen Dienst?', 'shift.move'],
        ['Wie lösche ich einen Eintrag?', 'shift.delete'],
        ['Wie kann ich eine Rotation eintragen?', 'rotation.apply'],
        ['Wie lege ich einen neuen Mitarbeiter an?', 'staff.create'],
        ['Wo lade ich ein Zertifikat hoch?', 'certificate.upload'],
        ['Wo sehe ich ablaufende Qualifikationen?', 'certificate.expiring'],
        ['Wie exportiere ich den Dienstplan?', 'schedule.export'],
        ['Wie exportiere ich die Abwesenheiten?', 'vacation.export'],
        ['Abwesenheiten drucken', 'vacation.export'],
        ['Wie sende ich den Plan per E-Mail?', 'schedule.email_roster'],
        ['Wo setze ich den Urlaubsanspruch?', 'vacation.entitlement.set'],
        ['Wie kann ich jemanden krankschreiben?', 'absence.create'],

        // "Zertifikat" appears in six capabilities, so only the validity
        // vocabulary distinguishes the one that defines the period.
        ['Wie kann ich ein Zertifikat definieren, dass nur eine bestimmte Zeit gilt?', 'qualification.update'],
        ['Wie lange ist ein Zertifikat gültig?', 'qualification.update'],
        ['Ich möchte die Gültigkeit eines Zertifikats festlegen', 'qualification.update'],

        // The Wochenplan tools added in the 34-capability expansion.
        ['Wie sperre ich eine Zelle?', 'schedule.block_cell'],
        ['Wie mache ich etwas rückgängig?', 'schedule.undo'],
        ['Wie lasse ich den Plan automatisch füllen?', 'schedule.autofill'],
        ['Wie prüfe ich den Plan auf Konflikte?', 'schedule.conflict_check'],
        ['Wie blende ich einen Bereich aus?', 'schedule.sections'],
        ['Wie benenne ich einen Bereich um?', 'schedule.sections'],
        ['Wo stelle ich die Farbe für einen Arbeitsplatz ein?', 'schedule.colors'],

        // Not in the catalog at all: answering any of them would be invention.
        ['Wo kündige ich einen Mitarbeiter?', null],
        ['Wie funktioniert die Abrechnung?', null],

        // Genuine ambiguity — several capabilities fit equally well.
        ['Wie beantrage ich Urlaub?', null],

        // Only one label is covered word for word: the plan entry is literally
        // called "Dienst eintragen". The other capabilities merely mention a
        // service in their aliases.
        ['Wo trage ich einen Dienst ein?', 'shift.assign'],

        // Answered because one alias literally names the page; refusing here
        // would hide the page the user is asking for.
        ['Wo finde ich die Wunschkiste?', 'wish.create'],

        // The Verbund variant of the same function shares every word with the
        // tenant one ("Gemeinsamen Arbeitsplatz anlegen"). The unqualified label
        // is the one the question names in full, so it wins — answering "no
        // function" here would hide a function the user asked for by name.
        ['Wie genehmige ich einen Urlaubswunsch?', 'wish.approve'],
        ['Wie lege ich einen Arbeitsplatz an?', 'workplace.create'],

        // "Passwort ändern" moved from the not-in-catalog block into the
        // catalog; the alias path resolved it as soon as it existed.
        ['Wie ändere ich mein Passwort?', 'auth.change_password'],

        // The Wochenplan and the Mitarbeiterplan both offer day/week/month, so
        // the page has to be part of the question — otherwise the answer sends
        // the reader to the wrong screen. Reported from use, where the model
        // picked the Wochenplan entry because "Monatsansicht" matched it.
        ['Wie kann ich den ganzen Monat im Mitarbeiterplan sehen?', 'schedule.staff_plan_period'],
        ['Wo sehe ich im Mitarbeiterplan einen Monat?', 'schedule.staff_plan_period'],
        ['Wie wechsle ich im Mitarbeiterplan die Ansicht?', 'schedule.staff_plan_period'],
        // The eye menu called "Ansicht anpassen" exists on four pages, so the
        // bare name cannot pick one. Refusing and offering all four is the
        // honest answer; naming the page is what makes it answerable.
        ['wie geht Ansicht anpassen', null],
        ['Ansicht anpassen im Team', 'staff.doctor_sort'],
        ['Ansicht anpassen im Mitarbeiterplan', 'staff_plan.view_options'],
        ['Ansicht anpassen in der Dienstbesetzung', 'service_staffing.view_options'],
        ['Ansicht anpassen im Wochenplan', 'schedule.time_display'],
        // The same sort menu exists on four pages; the page word decides which
        // entry answers, and the page must never be ignored.
        ['Wie kann ich die Sortierung im Team ändern?', 'staff.doctor_sort'],
        ['Wie sortiere ich die Mitarbeiter im Wochenplan?', 'schedule.doctor_sort'],
        ['Sortierung im Mitarbeiterplan ändern', 'staff_plan.doctor_sort'],
        ['Mitarbeiter in der Dienstbesetzung sortieren', 'service_staffing.doctor_sort'],
        // Naming the page must not hijack an unrelated intent inside that page:
        // "anlegen" outranks the entry that merely spells the page name.
        ['Wie lege ich einen Mitarbeiter im Team an?', 'staff.create'],
        // The bare word names no page, and both screens have a month view. The
        // widget offers both as suggestions instead of picking one.
        ['Monatsansicht', null],
        // The Team page calls its employees "Teammitglied", its own button says
        // so — the aliases have to carry the same word.
        ['Wie füge ich ein Teammitglied hinzu?', 'staff.create'],
        ['Wie bearbeite ich ein Teammitglied im Team?', 'staff.update'],
        // Teilzeit- und Vollzeitstellen stehen im Stellenplan-Tab, nicht im
        // Dialog „Teammitglied bearbeiten“ (dessen Stellenanteil nur lesbar ist).
        ['Wo bearbeite ich den Stellenplan?', 'staff.staffing_plan'],
        ['Wie trage ich eine Teilzeitstelle im Stellenplan ein?', 'staff.staffing_plan'],
        ['Wie trage ich eine halbe Stelle im Stellenplan ein?', 'staff.staffing_plan'],
        // Creating logins is not logging in. Before the entry existed this was
        // answered with auth.login — the login screen — which is the opposite of
        // what was asked.
        ['Wie lege ich einen Login an?', 'staff.bulk_login'],
        ['Wie lege ich Logins für das Team an?', 'staff.bulk_login'],
        // German splits separable verbs: the particle lands at the end of the
        // clause and the two halves meet no joined spelling unaided.
        ['Wie melde ich mich an?', 'auth.login'],
        ['Wie logge ich mich ein?', 'auth.login'],
        // The dashboard's task list decides wishes, but that control lives on a
        // different page than the Wunschkiste, so it needs its own entry.
        ['Wie trage ich einen Wunsch im Dashboard ein?', 'dashboard.wish_decision'],
        ['Wie lehne ich einen Wunsch im Dashboard ab?', 'dashboard.wish_decision'],
        ['Wie trage ich einen Dienst am gewünschten Tag ein?', 'dashboard.wish_decision'],
        ['Wie hake ich Benachrichtigungen im Dashboard ab?', 'dashboard.notifications_ack'],
        // Pool shifts could be entered, changed and deleted, but not created.
        ['Wie lege ich einen Pool-Dienst an?', 'group.pool_shift_create'],
        ['Wie exportiere ich die Dienstbesetzung?', 'service_staffing.export'],
        // Two different things are called "Rotation": the Verbund and the row
        // inside it. The Verbund is created with the very button that creates a
        // Dienst-Verbund, so both vocabularies answer with that entry; the row
        // keeps the word the screen uses for it.
        //
        // "Wie lege ich eine Rotation an?" still lands here, but `askAssistant`
        // intercepts it earlier: the phrase is declared ambiguous (calendar or
        // row), so the panel asks instead of sending the reader to the Admin.
        ['Wie lege ich eine Rotation an?', 'rotation.workplace_create'],
        ['Rotationsplatz anlegen', 'rotation.workplace_create'],
        ['Wie erstelle ich einen Rotationsverbund?', 'group.create'],
        ['Wie definiere ich einen Turnus?', 'group.create'],
        ['Verbund anlegen', 'group.create'],
        // The Rotationsplaner only paints a rotation into the calendar; the
        // group is created in the Adminbereich. Anchored wrongly, this question
        // found no entry on the page it names.
        ['Wie plane ich eine Rotation im Rotationsplaner?', 'rotation.apply'],
        ['Wie trage ich eine Rotation ein?', 'rotation.apply'],
    ];

    for (const [question, id] of expected) {
        it(`${id ? 'maps' : 'refuses'} "${question}"`, () => {
            expect(bestAliasMatch(question)?.id ?? null).toBe(id);
        });
    }

    it('offers the tied candidates as suggestions instead of guessing', async () => {
        const answer = await askAssistant('Wo finde ich die Wunschliste?');

        expect(answer.matched).toBe(false);
        expect(answer.suggestions.map((s) => s.id)).toEqual([
            'wish.create',
            'wish.approve',
            'wish.deny',
        ]);
    });
});

/**
 * Some phrasings name a thing this app has several places for. Answering any of
 * them sounds certain and is wrong two times out of three, so the assistant asks
 * which place is meant — and the places come from the catalog, never from prose.
 */
/**
 * Every answer has to say who may follow it.
 *
 * The reported case: "Farben anpassen" is an admin setting, and the assistant
 * explained the path to a control a normal user never sees. The catalog now
 * states the circle per entry, and these tests pin the two things that can go
 * wrong in that data.
 */
describe('every answer says who may use it', () => {
    it('states an audience for every catalog entry', () => {
        const missing = CAPABILITIES.filter((c) => !c.audience).map((c) => c.id);

        expect(missing).toEqual([]);
    });

    it('never claims "everyone" for something behind a permission', () => {
        // `hasPermission()` returns false for every role but admin, so a declared
        // permission is an admin-only control by construction — the one claim the
        // data can be checked against.
        const wrong = CAPABILITIES
            .filter((c) => c.audience?.kind === 'everyone')
            .filter((c) => {
                const declared = catalogJson.capabilities.find((entry) => entry.id === c.id);
                return Boolean(declared?.requiredPermission) || declared?.ui === 'Admin';
            })
            .map((c) => c.id);

        expect(wrong).toEqual([]);
    });

    it('marks the reported colour setting as admin-only', async () => {        const answer = await askAssistant('Farben anpassen');

        expect(answer.capability?.id).toBe('schedule.colors');
        expect(answer.capability?.audience?.kind).toBe('admin');
        // Whoever opens the panel must be able to read the permission name.
        expect(answer.capability?.audience?.label).toContain('Dienstplan bearbeiten');
    });

    it('keeps self-service open', async () => {
        // The opposite failure would be telling everyone they need an admin to
        // enter a wish — which is what a "Nur Admins" default would do.
        for (const question of ['Wunsch eintragen', 'Abwesenheit eintragen', 'Push aktivieren']) {
            const answer = await askAssistant(question);
            expect(answer.capability?.audience?.kind, question).toBe('everyone');
        }
    });

    it('names rotation admins as their own circle', () => {
        // Rotations are administered per group, so a non-admin can assign
        // springers in "their" Verbund. Neither "admin" nor "everyone" is true.
        const assignment = CAPABILITIES.find((c) => c.id === 'rotation.assignment_edit');

        expect(assignment?.audience?.kind).toBe('rotation-admin');
    });
});

/**
 * Every entry must be able to answer its own label.
 *
 * The probe sheet asks exactly `aliases[0]`, so an entry that cannot resolve it
 * is an entry whose own question the panel answers with "keine Funktion
 * gefunden". Two real defects hid behind this: `auth.my_groups` carried
 * "Meine Verbünde anzeigen", which loses "meine" to the stop-word list and so
 * spelled exactly the Admin list's phrase — both became unanswerable.
 */
describe('every entry answers the question the probe sheet asks', () => {
    /**
     * Phrasings whose every word is catalog-wide ("Verbund", "Abwesenheit"), so
     * the words cannot discriminate between entries and the panel answers with
     * the suggestion list instead of picking one. Listed rather than filtered by
     * a heuristic: the point of the test is that a new such case has to be seen.
     */
    const CANNOT_DISCRIMINATE = new Set(['group.central_absences']);

    it('resolves each entry from its first alias', () => {
        const failures: string[] = [];

        for (const capability of CAPABILITIES) {
            const question = capability.aliases[0];
            const answered = bestAliasMatch(question)?.id ?? null;
            if (answered === capability.id) continue;
            if (CANNOT_DISCRIMINATE.has(capability.id)) continue;
            failures.push(`"${question}" (${capability.id}) -> ${answered ?? 'nichts'}`);
        }

        expect(failures).toEqual([]);
    });

    it('keeps the allowlist honest', () => {
        // If one of them starts answering, the entry no longer needs the excuse.
        for (const id of CANNOT_DISCRIMINATE) {
            const capability = CAPABILITIES.find((c) => c.id === id);
            expect(capability, id).toBeDefined();
        }
    });
});

describe('a phrasing with several places is asked back', () => {
    const AMBIGUOUS = [
        'Rotation ändern',
        'Wie kann ich eine Rotation ändern?',
        'Wo ändere ich die Rotation?',
        'Rotation bearbeiten',
    ];

    it('offers the calendar first for "Rotation anlegen"', () => {
        // Reported: someone who asks about a rotation usually means the
        // Rotationsplaner in the navigation, or the row a station rotates into —
        // never the Verbund shell. Both, in that order, and no Admin guess.
        for (const question of ['Rotation anlegen', 'Wie lege ich eine Rotation an?', 'Rotation erstellen']) {
            const clarify = clarifyOptions(question);
            expect(clarify?.options.map((option) => option.pageLabel), question)
                .toEqual(['Rotationsplaner', 'Adminbereich']);
            expect(clarify?.options.map((option) => option.capability.id), question)
                .not.toContain('group.create');
        }
    });

    it('separates the three things a "Rotation" can be deleted from', () => {
        for (const question of ['Rotation löschen', 'Wie lösche ich eine Rotation?', 'Rotation entfernen']) {
            const clarify = clarifyOptions(question);
            expect(clarify?.options.map((option) => option.capability.id), question).toEqual([
                'rotation.apply',
                'rotation.assignment_delete',
                'rotation.workplace_delete',
            ]);
        }
    });

    it('asks which place instead of picking one', () => {
        for (const question of AMBIGUOUS) {
            const clarify = clarifyOptions(question);
            expect(clarify, question).not.toBeNull();
            expect(clarify?.options.map((option) => option.pageLabel), question).toEqual([
                'Rotationsplaner',
                'Wochenplan',
                'Adminbereich',
            ]);
        }
    });

    it('offers only places that can answer, with a hint to choose by', () => {
        for (const ambiguity of ambiguities) {
            expect(ambiguity.options.length).toBeGreaterThanOrEqual(2);
            // The gate cannot see this: an option whose entry has no steps leaves
            // the reader on "keine Schritte hinterlegt" after they answered.
            for (const option of ambiguity.options) {
                const capability = CAPABILITIES.find((c) => c.id === option.capability);
                expect(capability, option.capability).toBeDefined();
                expect(capability?.steps.length, option.capability).toBeGreaterThan(0);
                expect(capability?.pageLabel, option.capability).toBeTruthy();
                expect(option.hint.trim().length).toBeGreaterThan(0);
            }
        }
    });

    it('does not spend a model call on a question it answers itself', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('rotation.edit'));
        vi.stubGlobal('fetch', fetchMock);

        const answer = await askAssistant('Rotation ändern');

        expect(answer.matched).toBe(false);
        expect(answer.clarify?.options).toHaveLength(3);
        expect(answer.source).toBe('none');
        // The model has no information about where the reader stands, so asking
        // it first would only add latency to a wrong answer.
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('leaves a page-named question alone', async () => {
        // The reader already said where they are; asking again would ignore that.
        expect(clarifyOptions('Rotation im Rotationsplaner bearbeiten')).toBeNull();
        expect(bestAliasMatch('Rotation im Rotationsplaner bearbeiten')?.id).toBe('rotation.apply');
    });

    it('leaves a phrase with one obvious answer alone', () => {
        // Same shape — a noun the catalog uses everywhere plus a common verb —
        // but only one place means it. That difference is domain knowledge and
        // must not be inferred, which is why the list is authored.
        expect(clarifyOptions('Wie trage ich einen Dienst ein?')).toBeNull();
        expect(clarifyOptions('Rotationsplatz anlegen')).toBeNull();
        expect(clarifyOptions('Wie trage ich eine Rotation ein?')).toBeNull();
        expect(clarifyOptions('Verbünde anzeigen')).toBeNull();
    });
});

describe('the model picks, the catalog answers', () => {
    it('accepts an id from the closed list and reports the llm source', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('absence.create')));

        const answer = await askAssistant('Kann ich jemanden für nächste Woche krankschreiben?');

        expect(answer.matched).toBe(true);
        expect(answer.capability?.id).toBe('absence.create');
        expect(answer.source).toBe('llm');
        // The instructions come from the catalog, not from the model, and they
        // name the page the way the sidebar does.
        expect(answer.capability?.steps[0]).toContain('Abwesenheiten');
        expect(answer.capability?.ui).toBe('Vacation');
    });

    it('reports what must exist first, without spending prompt tokens on it', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        const answer = await askAssistant('Wie trage ich einen Dienst ein?');

        // A first-time user needs employees and a duty before the steps work;
        // the answer says so as a separate field, not as step one.
        expect(answer.capability?.prerequisites).toEqual([
            { text: 'Mitarbeiter anlegen', capabilityId: 'staff.create' },
            { text: 'Arbeitsplatz anlegen', capabilityId: 'workplace.create' },
        ]);
        expect(answer.capability?.steps[0]).not.toContain('Mitarbeiter anlegen');

        // Choosing which function the question is about does not need it: the
        // prompt line per capability keeps its fields, one of which is now the
        // page — that is what lets the model tell the same-named control on two
        // screens apart.
        const system = JSON.parse(
            (fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body,
        ).messages[0].content as string;
        const line = system.split('\n').find((row) => row.startsWith('- shift.assign'));
        expect(line?.split(' | ')).toHaveLength(6);
    });

    it('treats an id outside the list as no model opinion', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('shift.invented')));

        const answer = await askAssistant('Wie kündige ich mein Arbeitsverhältnis?');

        expect(answer.matched).toBe(false);
        expect(answer.capability).toBeNull();
    });

    it('ignores an invented id and still falls back to a real alias match', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('shift.invented')));

        const answer = await askAssistant('Wie verschiebe ich einen Dienst?');

        expect(answer.matched).toBe(true);
        expect(answer.capability?.id).toBe('shift.move');
        expect(answer.source).toBe('alias');
    });

    it('falls back to aliases when the model answers null', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => llmReply(null)));

        const answer = await askAssistant('Wo lade ich ein Zertifikat hoch?');

        expect(answer.capability?.id).toBe('certificate.upload');
        expect(answer.source).toBe('alias');
    });

    it('falls back to aliases when the model is unreachable', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new Error('ECONNREFUSED');
        }));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const answer = await askAssistant('Wie verschiebe ich einen Dienst?');

            expect(answer.capability?.id).toBe('shift.move');
            expect(answer.source).toBe('alias');
            expect(consoleError).toHaveBeenCalled();
        } finally {
            consoleError.mockRestore();
        }
    });

    it('falls back to aliases on a non-200 answer', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 }) as unknown as Response));
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const answer = await askAssistant('Wie verschiebe ich einen Dienst?');

            expect(answer.capability?.id).toBe('shift.move');
            expect(answer.source).toBe('alias');
        } finally {
            consoleError.mockRestore();
        }
    });

    it('sends the model a closed candidate list and a JSON-only instruction', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie trage ich einen Dienst ein?');

        const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
        const system = body.messages[0].content as string;

        expect(system).toContain('shift.assign');
        expect(system).toContain('{"id": null}');
        expect(system).toContain('Never invent an id');
        expect(body.temperature).toBe(0);
    });

    it('tells the model what each function does, not only how it is called', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('qualification.update'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie lange gilt ein Zertifikat?');

        const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
        const system = body.messages[0].content as string;

        // The aliases alone name the function ("Qualifikation bearbeiten");
        // only the summary says that the validity period is decided there.
        expect(system).toContain('how long that certificate is valid');
    });

    it('sends the API key as a Bearer token when one is configured', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubEnv('LLM_CHAT_API_KEY', 'sk-test-key');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie verschiebe ich einen Dienst?');

        const headers = (fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
        expect(headers.Authorization).toBe('Bearer sk-test-key');
    });

    it('omits the Authorization header when no key is configured', async () => {
        // A local vLLM takes no auth; an empty bearer header would be worse.
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie verschiebe ich einen Dienst?');

        const headers = (fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
        expect(headers.Authorization).toBeUndefined();
    });

    it('falls back to LLM_VISION_API_KEY when the chat key is absent', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubEnv('LLM_VISION_API_KEY', 'sk-vision-key');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie verschiebe ich einen Dienst?');

        const headers = (fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
        expect(headers.Authorization).toBe('Bearer sk-vision-key');
    });

    it('prefers LLM_CHAT_* over the certificate analyzer variables', async () => {
        vi.stubEnv('LLM_VISION_BASE_URL', 'http://vision.local/v1');
        vi.stubEnv('LLM_VISION_MODEL', 'vision-model');
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://chat.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'chat-model');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie trage ich einen Dienst ein?');

        const [url] = fetchMock.mock.calls[0] as unknown as [string, unknown];
        expect(url).toBe('http://chat.local/v1/chat/completions');
    });
});

/**
 * The probe exists because every failure of the model call used to look the
 * same from outside: the assistant answered 200 from aliases and nothing said
 * why. Each case below is a distinct operator action, so each gets its own
 * message.
 */
describe('the model probe explains why the assistant fell back', () => {
    const configure = () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        vi.stubEnv('LLM_CHAT_API_KEY', 'sk-secret-value');
    };

    const silence = () => vi.spyOn(console, 'error').mockImplementation(() => {});

    it('reports not-configured and names the variables', async () => {
        const probe = await probeModel();

        expect(probe.configured).toBe(false);
        expect(probe.ok).toBe(false);
        expect(probe.reason).toContain('LLM_CHAT_BASE_URL');
    });

    it('succeeds and reports the answering id and latency', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('certificate.upload')));

        const probe = await probeModel();

        expect(probe.ok).toBe(true);
        expect(probe.answeredId).toBe('certificate.upload');
        expect(probe.reason).toBeNull();
        expect(probe.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it('explains a rejected key', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, text: async () => '' }) as unknown as Response));
        const spy = silence();

        try {
            const probe = await probeModel();

            expect(probe.ok).toBe(false);
            expect(probe.reason).toContain('LLM_CHAT_API_KEY');
        } finally {
            spy.mockRestore();
        }
    });

    it('explains a 404 as a base-URL or model-name problem', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, text: async () => '' }) as unknown as Response));
        const spy = silence();

        try {
            const probe = await probeModel();

            // Names both conventions: providers disagree about the /v1 suffix,
            // so claiming one is right would be a wrong hint half the time.
            expect(probe.reason).toContain('404');
            expect(probe.reason).toContain('Modellname');
            expect(probe.reason).toContain('api.deepseek.com');
        } finally {
            spy.mockRestore();
        }
    });

    it('explains an unreachable host', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new TypeError('fetch failed');
        }));
        const spy = silence();

        try {
            const probe = await probeModel();

            expect(probe.ok).toBe(false);
            expect(probe.reason).toContain('Nicht erreichbar');
        } finally {
            spy.mockRestore();
        }
    });

    it('explains a timeout as such, not as an unreachable host', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            throw error;
        }));
        const spy = silence();

        try {
            const probe = await probeModel();

            expect(probe.reason).toContain('Zeitüberschreitung');
        } finally {
            spy.mockRestore();
        }
    });

    it('explains an answer that is not the promised JSON', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            status: 200,
            json: async () => ({ choices: [{ message: { content: 'certificate.upload' } }] }),
        }) as unknown as Response));

        const probe = await probeModel();

        expect(probe.reason).toContain('kein JSON-Objekt');
    });

    it('never returns the key', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('certificate.upload')));

        const probe = await probeModel();

        expect(JSON.stringify(probe)).not.toContain('sk-secret-value');
        expect(probe.hasKey).toBe(true);
    });
});

/**
 * These four all used to arrive as the same `unparsable` with a guess attached.
 * Each is now a separate sentence, and `raw` carries finish_reason plus a
 * snippet, so a production failure reports itself instead of being inferred.
 */
describe('the probe says which parse failure it was', () => {
    const configure = () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
    };

    const reply = (choices: unknown): Response => ({
        ok: true,
        status: 200,
        json: async () => ({ choices }),
    }) as unknown as Response;

    it('diagnoses truncation via finish_reason and the snippet', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => reply([
            { message: { content: '{"id": "shift.as' }, finish_reason: 'length' },
        ])));

        const probe = await probeModel();

        expect(probe.ok).toBe(false);
        expect(probe.reason).toContain('length');
        expect(probe.raw).toContain('{"id": "shift.as');
    });

    it('diagnoses empty content and notes reasoning_content when present', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => reply([
            { message: { content: '', reasoning_content: 'Ich denke nach …' }, finish_reason: 'stop' },
        ])));

        const probe = await probeModel();

        expect(probe.reason).toContain('content ist leer');
        expect(probe.reason).toContain('reasoning_content');
    });

    it('diagnoses empty content without claiming reasoning when there is none', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => reply([
            { message: { content: null }, finish_reason: 'stop' },
        ])));

        const probe = await probeModel();

        expect(probe.reason).toContain('content ist leer');
        expect(probe.reason).not.toContain('reasoning_content');
    });

    it('diagnoses JSON that lacks a string id', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => reply([
            { message: { content: '{"capability": "shift.assign"}' }, finish_reason: 'stop' },
        ])));

        const probe = await probeModel();

        expect(probe.reason).toContain('ohne string-"id"');
    });

    it('diagnoses a response with no choices at all', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => reply([])));

        const probe = await probeModel();

        expect(probe.reason).toContain('Keine choices');
    });

    it('names a valid id that is not in the catalog', async () => {
        configure();
        vi.stubGlobal('fetch', vi.fn(async () => llmReply('shift.invented')));

        const probe = await probeModel();

        expect(probe.reason).toContain('shift.invented');
        expect(probe.reason).toContain('nicht im Katalog');
    });
});

describe('a 401 without a configured key is a deployment problem', () => {
    beforeEach(() => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
    });

    it('says the key never reached the process, not that it was rejected', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, text: async () => '' }) as unknown as Response));
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const probe = await probeModel();

            expect(probe.hasKey).toBe(false);
            expect(probe.reason).toContain('kein API-Key gesendet');
            expect(probe.reason).toContain('erreicht diesen Prozess nicht');
        } finally {
            spy.mockRestore();
        }
    });

    it('says the key was rejected when one was actually sent', async () => {
        vi.stubEnv('LLM_CHAT_API_KEY', 'sk-wrong');
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401, text: async () => '' }) as unknown as Response));
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const probe = await probeModel();

            expect(probe.hasKey).toBe(true);
            expect(probe.reason).toContain('Der Key wurde gesendet');
        } finally {
            spy.mockRestore();
        }
    });

    it('explains an exhausted balance separately', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 402, text: async () => '' }) as unknown as Response));
        const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

        try {
            const probe = await probeModel();

            expect(probe.reason).toContain('402');
            expect(probe.reason).toContain('Guthaben');
        } finally {
            spy.mockRestore();
        }
    });
});

describe('the token budget is not what breaks parsing', () => {
    it('asks for enough tokens to finish a JSON answer', async () => {
        vi.stubEnv('LLM_CHAT_BASE_URL', 'http://llm.local/v1');
        vi.stubEnv('LLM_CHAT_MODEL', 'test-model');
        const fetchMock = vi.fn(async () => llmReply('shift.assign'));
        vi.stubGlobal('fetch', fetchMock);

        await askAssistant('Wie verschiebe ich einen Dienst?');

        const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
        // 40 truncated answers that begin with a short preamble.
        expect(body.max_tokens).toBeGreaterThanOrEqual(128);
    });
});

/**
 * The same control exists on several pages under the same name.
 *
 * "Ansicht anpassen" is an eye in the toolbar of the Wochenplan, the
 * Mitarbeiterplan, Team and the Dienstbesetzung. A user asking about one of them
 * was answered with another — and the catalog cannot know which screen a reader
 * is on, so the question has to say it. Once it does, the page must never be
 * ignored: a near-miss on a different page is a wrong answer, not a weaker one.
 */
describe('a named page decides the answer', () => {
    it('never answers from a page the question did not name', () => {
        const failures: string[] = [];

        for (const capability of CAPABILITIES) {
            if (!capability.ui || !capability.pageLabel) continue;

            for (const other of PAGES) {
                // The capability's own name, asked on somebody else's page.
                const question = `${capability.aliases[0]} im ${other.label}`;
                const answer = bestAliasMatch(question);
                if (!answer) continue;

                // Some aliases carry a page word themselves ("Sortierung im Team
                // ändern"), so the question can legitimately name two pages. The
                // rule is therefore not "the other page wins" but the weaker,
                // true one: whatever is answered lies on a page that was named.
                const named = namedPageKeys(question);
                if (!answer.ui || !named.has(answer.ui)) {
                    failures.push(`${question} -> ${answer.id} (${answer.ui ?? 'no page'})`);
                }
            }
        }

        expect(failures).toEqual([]);
    });

    it('answers on the named page when that page has an entry for it', () => {
        // Every page that shows the eye menu must have its own entry, otherwise
        // the question is answered with "no function found" on a page that
        // visibly has the control.
        const eyeMenuPages = ['Team', 'Wochenplan', 'Mitarbeiterplan', 'Dienstbesetzung'];

        for (const label of eyeMenuPages) {
            const answer = bestAliasMatch(`Ansicht anpassen im ${label}`);
            expect(answer, `Ansicht anpassen im ${label}`).not.toBeNull();
            expect(answer?.pageLabel, `Ansicht anpassen im ${label}`).toBe(label);
        }

        for (const label of eyeMenuPages) {
            const answer = bestAliasMatch(`Mitarbeiter sortieren im ${label}`);
            expect(answer?.pageLabel, `Mitarbeiter sortieren im ${label}`).toBe(label);
        }
    });

    it('answers for every page a shared dialog sits on', () => {
        // One component, several pages: the export menu, the workplace dialog
        // and the colour dialog are the same code on every plan page. Each of
        // them was missing on at least one page, and a missing entry here means
        // "no function found" on a page where the button is visible.
        const shared = [
            { phrase: 'Exportieren', pages: ['Wochenplan', 'Mitarbeiterplan', 'Dienstbesetzung'] },
            { phrase: 'Dienst anlegen', pages: ['Wochenplan', 'Mitarbeiterplan', 'Dienstbesetzung'] },
            { phrase: 'Arbeitsplatz konfigurieren', pages: ['Wochenplan', 'Mitarbeiterplan', 'Dienstbesetzung'] },
            { phrase: 'Farben anpassen', pages: ['Wochenplan', 'Mitarbeiterplan', 'Dienstbesetzung'] },
        ];

        const failures: string[] = [];
        for (const { phrase, pages } of shared) {
            for (const page of pages) {
                const question = `${phrase} ${pagePreposition(page)}`;
                const answer = bestAliasMatch(question);
                if (answer?.pageLabel !== page) {
                    failures.push(`${question} -> ${answer?.id ?? 'nichts'} (${answer?.pageLabel ?? '-'})`);
                }
            }
        }

        expect(failures).toEqual([]);
    });
});
