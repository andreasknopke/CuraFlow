/**
 * Phrasings that name a thing but not the place it is changed in (ADR-0006).
 *
 * The catalog can answer "which function is that?" only when the words point at
 * one function. Some phrasings do not, and not by accident: "Rotation" is four
 * objects in this app — a calendar entry in the Rotationsplaner, a
 * Springer-Einsatz in the Wochenplan, the Rotationsverbund and its rows in the
 * Adminbereich. "Rotation ändern" fits all four, and no amount of alias scoring
 * can tell them apart, because the difference is not in the words.
 *
 * Leaving such a phrase to the matcher means one of the places silently wins:
 * "Rotation ändern" claimed the Adminbereich, the one a planner means least
 * often. Leaving it to the model is worse — it has no information the catalog
 * does not have, so it picks one and sounds certain. So the honest answer is a
 * counter-question, and the places have to be named in the catalog because the
 * widget may not invent them.
 *
 * Keep this list short. An entry here means "the app really has several places
 * for this, and the user knows which one they are standing in" — not "the
 * aliases are vague" (that is fixed in `capabilities.ts`) and not "I could not
 * decide" (that is what the suggestions are for).
 */

export interface AmbiguityOption {
    /** The entry that answers on that page. Must have guide steps. */
    capability: string;
    /**
     * What happens there, in one line. The reader has to be able to choose
     * without first reading an answer, so this says the *action*, not the page.
     */
    hint: string;
}

export interface Ambiguity {
    /**
     * Questions this applies to. Every word of a phrase must occur in the
     * question (compared by stem, never by containment), so "Rotation ändern"
     * matches "Wo kann ich die Rotation ändern?" but not "Rotationsverbund".
     */
    phrases: string[];
    /** The counter-question, in the reader's voice. */
    question: string;
    /** At least two, on at least two different pages. Gated by `catalog:check`. */
    options: AmbiguityOption[];
}

export const ambiguities: Ambiguity[] = [
    {
        // The user's report: "Rotation ändern" sent every reader to the
        // Adminbereich, where a rotation is a Verbund — not the calendar entry
        // they were looking at.
        phrases: ['Rotation ändern', 'Rotation bearbeiten', 'Rotation anpassen', 'Rotation umplanen'],
        question: 'Wo willst du die Rotation ändern?',
        options: [
            {
                capability: 'rotation.apply',
                hint: 'Termine im Kalender eintragen oder verschieben',
            },
            {
                capability: 'rotation.assignment_edit',
                hint: 'Springer-Einsatz umplanen',
            },
            {
                capability: 'rotation.edit',
                hint: 'Im Verbund: Name und Beschreibung ändern',
            },
        ],
    },
];
