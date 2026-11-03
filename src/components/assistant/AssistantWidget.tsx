/**
 * In-app help assistant (ADR-0006).
 *
 * A navigation aid, not an operator: every answer names the function and the
 * page it lives on, plus the steps the guide source provides. Nothing here can
 * execute a command, and the panel never invents a page — it renders exactly
 * what the gated catalog returned.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Loader2, ArrowRight, SearchX, Send } from 'lucide-react';

import { api } from '@/api/client';
import { createPageUrl } from '@/utils';
import { usePageLabel } from '@/hooks/usePageLabel';
import type { AssistantAnswer, AssistantCapability } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface AssistantWidgetProps {
    /** Hide the launcher, e.g. inside the embedded schedule view. */
    hidden?: boolean;
}

/**
 * Steps may mark the place or control the user must find with **emphasis**.
 * Rendering it is cheaper and safer than letting a model write HTML.
 */
function withEmphasis(text: string) {
    return text.split(/(\*\*[^*]+\*\*)/).map((part, index) => (
        part.startsWith('**') && part.endsWith('**')
            ? <strong key={index}>{part.slice(2, -2)}</strong>
            : <span key={index}>{part}</span>
    ));
}

function CapabilityAnswer({
    capability,
    pageLabel,
    onNavigate,
}: {
    capability: AssistantCapability;
    pageLabel: string | null;
    onNavigate: () => void;
}) {
    return (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{capability.label}</span>
                {capability.status === 'gap' && (
                    <Badge variant="outline" className="text-xs">nicht umgesetzt</Badge>
                )}
            </div>

            {capability.steps.length > 0 ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                    {capability.steps.map((step) => (
                        <li key={step}>{withEmphasis(step)}</li>
                    ))}
                </ol>
            ) : (
                <p className="text-sm text-slate-600">
                    Für diese Funktion sind noch keine Schritte hinterlegt.
                </p>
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
        </div>
    );
}

export default function AssistantWidget({ hidden = false }: AssistantWidgetProps) {
    const navigate = useNavigate();
    const pageLabel = usePageLabel();
    const [open, setOpen] = useState(false);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (hidden) return null;

    const goTo = (pageKey: string) => {
        navigate(createPageUrl(pageKey));
        setOpen(false);
    };

    const ask = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const trimmed = question.trim();
        if (trimmed.length < 2 || isLoading) return;

        setIsLoading(true);
        setError(null);
        try {
            setAnswer(await api.askAssistant(trimmed));
        } catch {
            setAnswer(null);
            setError('Der Assistent ist gerade nicht erreichbar.');
        } finally {
            setIsLoading(false);
        }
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

                    {!error && answer?.matched && answer.capability && (
                        <CapabilityAnswer
                            capability={answer.capability}
                            pageLabel={pageLabel(answer.capability.ui)}
                            onNavigate={() => { goTo(answer.capability?.ui ?? ''); }}
                        />
                    )}

                    {!error && answer && !answer.matched && (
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
                        </div>
                    )}
                </div>
                </SheetContent>
            </Sheet>
        </>
    );
}
