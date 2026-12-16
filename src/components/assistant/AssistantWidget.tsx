/**
 * In-app help assistant (ADR-0006).
 *
 * A navigation aid, not an operator: every answer names the function and the
 * page it lives on, plus the steps the guide source provides. Nothing here can
 * execute a command, and the panel never invents a page — it renders exactly
 * what the gated catalog returned.
 */

import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bot, Loader2, ArrowRight, SearchX, Send, Award, Eye, Palette, Pencil, Plus, Settings, Settings2, Undo2, Sun, MapPin, Lock, Users, UserPlus } from 'lucide-react';

import { api } from '@/api/client';
import { createPageUrl } from '@/utils';
import { usePageLabel } from '@/hooks/usePageLabel';
import { splitStep, type UiRef } from '@/components/assistant/uiRefs';
import { buildAnswerReport, type ReportPrefill } from '@/components/assistant/buildReport';
import type { AssistantAnswer, AssistantCapability, AssistantClarifyRequest } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface AssistantWidgetProps {
    /** Hide the launcher, e.g. inside the embedded schedule view. */
    hidden?: boolean;
    /**
     * Opens the existing bug-report dialog with the answer already filled in.
     * Optional so the widget still works where no ticket dialog exists.
     */
    onReportAnswer?: (prefill: ReportPrefill) => void;
}

/**
 * Icons a step may reference. Deliberately a closed map rather than a dynamic
 * lookup: the component library is tree-shaken, and `catalog:check` verifies
 * every referenced name exists here *and* is a real lucide export.
 */
const ICON_MAP: Record<string, typeof Plus> = {
    // Every symbol-only button the guide may send a reader to. A name that is
    // missing here renders a red "?" instead of the glyph, which is why
    // `catalog:check` refuses a citation that this map cannot draw.
    Award,
    Eye,
    Palette,
    Pencil,
    Plus,
    Settings,
    Settings2,
    Sun,
    Undo2,
    UserPlus,
};

/** `**…**` marks a page or section name. */
function withEmphasis(text: string) {
    return text.split(/(\*\*[^*]+\*\*)/).map((part, index) => (
        part.startsWith('**') && part.endsWith('**')
            ? <strong key={index}>{part.slice(2, -2)}</strong>
            : <span key={index}>{part}</span>
    ));
}

/**
 * Renders a control the way it looks on screen.
 *
 * This is why the markers exist: "Klicke {{button:Teammitglied hinzufügen}}"
 * shows a button-shaped chip, and a symbol-only control renders its actual icon,
 * so the reader knows it is a small icon to look for rather than a labelled
 * button. The label itself is gated against the frontend source, so the chip can
 * only show text that really exists.
 */
function UiChip({ uiRef }: { uiRef: UiRef }) {
    if (uiRef.kind === 'icon') {
        const Icon = ICON_MAP[uiRef.value];
        // An unmapped icon must be visibly wrong rather than an empty box: a
        // silently blank chip reads as a rendering bug, not a data error.
        return (
            <span
                className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded border border-slate-300 bg-white px-1 align-text-bottom"
                title={uiRef.value}
            >
                {Icon
                    ? <Icon className="h-3 w-3 text-slate-600" />
                    : <span className="text-[10px] text-red-600">?</span>}
            </span>
        );
    }

    const tone = uiRef.kind === 'tab'
        ? 'border-slate-300 bg-slate-50 text-slate-700'
        : 'border-indigo-200 bg-indigo-50 text-indigo-800';

    return (
        <span className={`mx-0.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium ${tone}`}>
            {uiRef.kind === 'button' && <Plus className="h-3 w-3" aria-hidden />}
            {uiRef.value}
        </span>
    );
}

function StepText({ step }: { step: string }) {
    return (
        <>
            {splitStep(step).map((part, index) => (
                'uiRef' in part
                    ? <UiChip key={index} uiRef={part.uiRef} />
                    : <span key={index}>{withEmphasis(part.text)}</span>
            ))}
        </>
    );
}

function CapabilityAnswer({
    capability,
    pageLabel,
    onNavigate,
    onReport,
    onAskPrerequisite,
}: {
    capability: AssistantCapability;
    pageLabel: string | null;
    onNavigate: () => void;
    /** Absent when the widget is embedded without a ticket dialog. */
    onReport?: () => void;
    /** Asks the assistant how to create a missing prerequisite. */
    onAskPrerequisite?: (question: string) => void;
}) {
    return (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{capability.label}</span>
                {capability.status === 'gap' && (
                    <Badge variant="outline" className="text-xs">nicht umgesetzt</Badge>
                )}
            </div>

            {/* Before the steps, not after: the reader has to know whether this
                is even theirs before spending attention on the path. Red for the
                restricted case, neutral for the open one — "alle Benutzer" is not
                a warning, it is the absence of one. */}
            {capability.audience && (
                <div
                    role="note"
                    aria-label="Wer darf das"
                    data-testid="assistant-audience"
                    className={`flex items-start gap-2 rounded-md border p-2 text-sm ${
                        capability.audience.kind === 'everyone'
                            ? 'border-slate-200 bg-slate-50 text-slate-700'
                            : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                >
                    {capability.audience.kind === 'everyone'
                        ? <Users className="mt-0.5 h-4 w-4 shrink-0" />
                        : <Lock className="mt-0.5 h-4 w-4 shrink-0" />}
                    <span>
                        <span className="font-medium">Wer darf das: </span>
                        {capability.audience.label}
                    </span>
                </div>
            )}

            {capability.steps.length > 0 ? (
                <ol aria-label="Schritte" className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                    {capability.steps.map((step) => (
                        <li key={step}><StepText step={step} /></li>
                    ))}
                </ol>
            ) : (
                <p className="text-sm text-slate-600">
                    Für diese Funktion sind noch keine Schritte hinterlegt.
                </p>
            )}

            {/* Prerequisites come after the steps, not before: someone who
                already has employees and duties reads the answer and stops, and
                the block only earns its place when a step did not work. */}
            {capability.prerequisites.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/60 p-3">
                    <p className="text-sm font-medium text-amber-900">
                        Das muss vorher existieren
                    </p>
                    <ul aria-label="Voraussetzungen" className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-amber-900">
                        {capability.prerequisites.map((prerequisite) => (
                            <li key={prerequisite.text}>
                                {prerequisite.capabilityId && onAskPrerequisite ? (
                                    <button
                                        type="button"
                                        className="underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
                                        onClick={() => { onAskPrerequisite(`Wie geht „${prerequisite.text}“?`); }}
                                    >
                                        {prerequisite.text}
                                    </button>
                                ) : prerequisite.text}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {capability.note && (
                <p className="text-sm text-slate-600">{capability.note}</p>
            )}

            {capability.ui && pageLabel ? (
                <Button size="sm" onClick={onNavigate} className="mt-1">
                    Zu {pageLabel}
                    <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
            ) : (
                <p className="text-sm text-slate-500">
                    Diese Funktion hat noch keine Seite im Menü.
                </p>
            )}

            {/* The whole point of the button is that a wrong answer is cheap to
                report: one click, with the question and the answer already in
                the form. */}
            {onReport && (
                <button
                    type="button"
                    onClick={onReport}
                    data-testid="assistant-report-answer"
                    className="block text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                >
                    Antwort ist falsch oder unvollständig?
                </button>
            )}
        </div>
    );
}

/**
 * Asks back instead of guessing.
 *
 * When one phrasing fits several places — "Rotation ändern" means the calendar
 * entry, the Springer-Einsatz or the Verbund depending on where you stand — any
 * single answer is wrong two times out of three. The options come from the
 * catalog, so the panel can only offer places that really have steps.
 *
 * The page the reader is standing on is marked and moved to the top. It is not
 * preselected or auto-answered: standing in the Wochenplan does not mean the
 * Springer-Einsatz is what they mean — they may be planning and asking about the
 * calendar. The mark only saves the reader from scanning a list for their own
 * page, which is the one they can rule out immediately.
 */
function ClarifyAnswer({
    clarify,
    currentPath,
    onPick,
}: {
    clarify: AssistantClarifyRequest;
    /** `location.pathname`, lowercased. */
    currentPath: string;
    onPick: (capability: AssistantCapability) => void;
}) {
    const hereFirst = [...clarify.options].sort(
        (a, b) => Number(isCurrentPage(b, currentPath)) - Number(isCurrentPage(a, currentPath)),
    );

    return (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                <MapPin className="h-4 w-4 text-indigo-600" />
                {clarify.question}
            </p>
            <div className="space-y-2">
                {hereFirst.map((option) => (
                    <button
                        key={option.capability.id}
                        type="button"
                        onClick={() => { onPick(option.capability); }}
                        data-testid={`assistant-clarify-${option.capability.id}`}
                        className="block w-full rounded-md border border-slate-200 px-3 py-2 text-left hover:bg-slate-50"
                    >
                        <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                            {option.pageLabel}
                            {isCurrentPage(option, currentPath) && (
                                <Badge variant="outline" className="text-[10px] font-normal">hier</Badge>
                            )}
                        </span>
                        <span className="block text-xs text-slate-500">{option.hint}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

/**
 * Is the reader standing on this option's page?
 *
 * Route and page key are related by `createPageUrl`, so neither a page registry
 * nor a server field is needed. Importing `pages.config` here would pull every
 * page into the widget and close a cycle (Layout → widget → pages → Layout).
 */
function isCurrentPage(option: { ui: string }, currentPath: string): boolean {
    return withMainPage(currentPath) === createPageUrl(option.ui).toLowerCase();
}

/**
 * The root route renders the main page, and the main page is the Wochenplan
 * (`pages.config.ts`). Without this, a reader who never navigated away — the most
 * common case — would see no mark at all. `Layout.tsx` resolves the embedded
 * schedule view the same way.
 */
const MAIN_PAGE_PATH = createPageUrl('Schedule').toLowerCase();

function withMainPage(currentPath: string): string {
    return currentPath === '/' ? MAIN_PAGE_PATH : currentPath;
}

export default function AssistantWidget({ hidden = false, onReportAnswer }: AssistantWidgetProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const pageLabel = usePageLabel();
    const [open, setOpen] = useState(false);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
    // The place the reader picked from a counter-question. Kept apart from
    // `answer` because the counter-question is still the answer to the question
    // that was asked — going back must not require asking again.
    const [picked, setPicked] = useState<AssistantCapability | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (hidden) return null;

    const goTo = (pageKey: string) => {
        navigate(createPageUrl(pageKey));
        setOpen(false);
    };

    const report = () => {
        if (!answer || !onReportAnswer) return;
        onReportAnswer(buildAnswerReport(question, answer, answer.catalogVersion));
        setOpen(false);
    };

    const runQuestion = async (text: string) => {
        const trimmed = text.trim();
        if (trimmed.length < 2 || isLoading) return;

        setIsLoading(true);
        setError(null);
        setPicked(null);
        try {
            setAnswer(await api.askAssistant(trimmed));
            setQuestion(trimmed);
        } catch {
            setAnswer(null);
            setError('Der Assistent ist gerade nicht erreichbar.');
        } finally {
            setIsLoading(false);
        }
    };

    const ask = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        await runQuestion(question);
    };

    return (
        <>
            <Button
                type="button"
                onClick={() => { setOpen(true); }}
                aria-label="Assistent öffnen"
                data-testid="assistant-launcher"
                className="fixed bottom-6 right-6 z-40 h-12 w-12 rounded-full shadow-lg"
                size="icon"
            >
                <Bot className="h-5 w-5" />
            </Button>

            <Sheet open={open} onOpenChange={setOpen}>
                <SheetContent side="right" className="flex w-full flex-col gap-4 sm:max-w-md">
                <SheetHeader>
                    <SheetTitle className="flex items-center gap-2">
                        <Bot className="h-5 w-5 text-indigo-600" />
                        Assistent
                    </SheetTitle>
                    <SheetDescription>
                        Frage nach einer Funktion — du bekommst die Seite und die Schritte.
                    </SheetDescription>
                </SheetHeader>

                <form
                    onSubmit={(event) => { void ask(event); }}
                    className="flex gap-2"
                >
                    <label htmlFor="assistant-question" className="sr-only">Frage</label>
                    <Input
                        id="assistant-question"
                        value={question}
                        onChange={(event) => { setQuestion(event.target.value); }}
                        placeholder="Wo trage ich einen Dienst ein?"
                        maxLength={300}
                        autoFocus
                    />
                    <Button
                        type="submit"
                        size="icon"
                        disabled={isLoading || question.trim().length < 2}
                        aria-label="Frage senden"
                    >
                        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </Button>
                </form>

                <div className="flex-1 overflow-y-auto" aria-live="polite">
                    {error && <p className="text-sm text-red-600">{error}</p>}

                    {/* A picked place wins over the counter-question: it is the
                        answer to the follow-up the reader just answered. */}
                    {!error && picked && (
                        <div className="space-y-2">
                            <CapabilityAnswer
                                capability={picked}
                                pageLabel={pageLabel(picked.ui)}
                                onNavigate={() => { goTo(picked.ui ?? ''); }}
                                onReport={onReportAnswer ? report : undefined}
                                onAskPrerequisite={(text) => { void runQuestion(text); }}
                            />
                            {/* The choice can be the wrong one — that is the
                                price of asking. Getting back must not mean
                                typing the question again. */}
                            {answer?.clarify && (
                                <button
                                    type="button"
                                    onClick={() => { setPicked(null); }}
                                    data-testid="assistant-clarify-back"
                                    className="text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                                >
                                    Andere Stelle wählen
                                </button>
                            )}
                        </div>
                    )}

                    {!error && !picked && answer?.matched && answer.capability && (
                        <CapabilityAnswer
                            capability={answer.capability}
                            pageLabel={pageLabel(answer.capability.ui)}
                            onNavigate={() => { goTo(answer.capability?.ui ?? ''); }}
                            onReport={onReportAnswer ? report : undefined}
                            onAskPrerequisite={(text) => { void runQuestion(text); }}
                        />
                    )}

                    {!error && !picked && answer?.clarify && (
                        <ClarifyAnswer
                            clarify={answer.clarify}
                            currentPath={location.pathname.toLowerCase()}
                            onPick={setPicked}
                        />
                    )}

                    {!error && !picked && answer && !answer.matched && !answer.clarify && (
                        <div className="space-y-3">
                            <p className="flex items-center gap-2 text-sm text-slate-600">
                                <SearchX className="h-4 w-4" />
                                Dazu habe ich keine Funktion gefunden.
                            </p>
                            {answer.suggestions.length > 0 && (
                                <div className="space-y-2">
                                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                                        Vielleicht meinst du
                                    </p>
                                {answer.suggestions.map((suggestion) => (
                                    <button
                                        key={suggestion.id}
                                        type="button"
                                        onClick={() => { if (suggestion.ui) goTo(suggestion.ui); }}
                                        className="block w-full rounded-md border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                                    >
                                        {suggestion.label}
                                        {pageLabel(suggestion.ui) && (
                                            <span className="ml-2 text-xs text-slate-500">
                                                {pageLabel(suggestion.ui)}
                                            </span>
                                        )}
                                    </button>
                                ))}
                                </div>
                            )}

                            {/* "Nothing found" is also a wrong answer when the
                                function exists, so it needs the same escape. */}
                            {onReportAnswer && (
                                <button
                                    type="button"
                                    onClick={report}
                                    data-testid="assistant-report-answer"
                                    className="block text-xs text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline"
                                >
                                    Die Funktion gibt es aber — melden
                                </button>
                            )}
                        </div>
                    )}
                </div>
                </SheetContent>
            </Sheet>
        </>
    );
}
