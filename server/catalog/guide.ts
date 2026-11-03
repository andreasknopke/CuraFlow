/**
 * How a user reaches a capability in the UI (ADR-0006).
 *
 * This is deliberately a separate source from `capabilities.ts`. A capability
 * states what exists and what it demands; a guide entry states which clicks get
 * there. The two change for different reasons — a rule gains a severity when
 * the domain changes, a step gains a button label when the UI is reworded — and
 * keeping them apart means a wording fix does not touch the artifact the
 * Ticketsystem consumes.
 *
 * Only the `navigator` projection joins them. `flow` and `index` never see this
 * file, because a consumer in another repository does not click buttons here.
 *
 * Rules:
 *
 * 1. Keys must be capability ids. `catalog:check` fails on an orphan entry, so a
 *    renamed capability cannot leave instructions behind.
 * 2. Steps describe what the code does, not what it ought to do. Where a flow
 *    could not be verified against the implementation, the capability is left
 *    out rather than described plausibly — the same principle as `status: gap`.
 * 3. German, second person, one action per step.
 * 4. `**…**` marks a page or section name. It is emphasis, not a control.
 * 5. `{{button:…}}`, `{{tab:…}}` and `{{menu:…}}` mark a control the user must
 *    find; `{{icon:…}}` names a lucide-react export for a symbol-only button.
 *    The widget renders each as a chip. The label must be the literal text on
 *    screen — `catalog:check` fails when it does not occur in the frontend
 *    source. That gate exists because the first version of this file told users
 *    to click "Hinzufügen" when the button says "Teammitglied hinzufügen":
 *    prose nobody can check drifts from the UI.
 */

export interface GuideEntry {
    /** Ordered actions. Three to five is the useful range in a chat answer. */
    steps: string[];
    /** Non-obvious consequence worth stating after the steps. */
    note?: string;
}

export const guide: Record<string, GuideEntry> = {
    'shift.assign': {
        steps: [
            'Öffne **Wochenplan**.',
            'Ziehe einen Mitarbeiter aus der Seitenleiste in die gewünschte Zelle.',
            'Alternativ in **Dienstbesetzung**: auf die Zelle klicken und die Person im Dropdown wählen.',
        ],
        note: 'Besteht für den Tag ein Dienstwunsch, wird er bei der Zuweisung automatisch genehmigt.',
    },
    'shift.move': {
        steps: [
            'Öffne **Wochenplan**.',
            'Ziehe den bestehenden Eintrag auf den neuen Tag oder Arbeitsplatz.',
        ],
    },
    // No entry for shift.delete: the board offers "Tag leeren" and "Zeile leeren"
    // (both multi-entry) but no verified way to remove a single entry. Describing
    // one of those would delete more than the user asked for.
    'staff.qualify': {
        steps: [
            'Öffne **Team**.',
            'Gehe zur {{tab:Qualifikationen}}.',
            'Klicke in die Zelle aus Mitarbeiter und Qualifikation — ein Klick setzt sie, ein weiterer entfernt sie.',
        ],
        note: 'Neue Qualifikationen selbst legst du über den Qualifikations-Manager oben rechts an.',
    },
    'absence.create': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben den Status, zum Beispiel „Urlaub“.',
            'Klicke den ersten Tag des Zeitraums, dann den letzten.',
        ],
        note: 'Ein einzelner Klick setzt nur diesen Tag; erneutes Klicken entfernt den Eintrag wieder.',
    },
    'absence.cancel': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben den Status „Löschen“.',
            'Klicke die Tage, die ausgetragen werden sollen.',
        ],
    },
    'wish.create': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Dienst-Tab, zum Beispiel Vordergrund oder Hintergrund.',
            'Wähle den Wunschtyp „Dienstwunsch“ oder „Kein Dienst“.',
            'Klicke den gewünschten Tag im Kalender.',
        ],
        note: 'Wünsche stehen zunächst auf „Ausstehend“ und müssen von einem Admin genehmigt werden.',
    },
    'wish.approve': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Mitarbeiter und klicke den betroffenen Tag an.',
            'Setze im Dialog den Status auf „Genehmigt“ und speichere.',
        ],
        note: 'Bei einem Dienstwunsch kann der Dienst automatisch eingetragen werden, wenn die Einstellung aktiv ist.',
    },
    'wish.deny': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Mitarbeiter und klicke den betroffenen Tag an.',
            'Setze im Dialog den Status auf „Abgelehnt“ und speichere.',
        ],
    },
    'staff.create': {
        steps: [
            'Öffne **Team**.',
            'Klicke {{button:Teammitglied hinzufügen}}.',
            'Fülle Name, Kürzel, Rolle und E-Mail aus und speichere.',
        ],
    },
    'staff.update': {
        steps: [
            'Öffne **Team**.',
            'Klicke den Mitarbeiter an, um den Bearbeiten-Dialog zu öffnen.',
            'Ändere die Felder und speichere.',
        ],
    },
    'certificate.upload': {
        steps: [
            'Öffne **Team**.',
            'Öffne den Mitarbeiter und scrolle zu **Zertifikate**.',
            'Lade die Datei hoch und bestätige die erkannten Angaben.',
        ],
    },
    'schedule.export': {
        steps: [
            'Öffne **Wochenplan**.',
            'Öffne {{menu:Exportieren/Drucken}} in der Werkzeugleiste.',
            'Wähle Zeitraum und Format und starte den Export.',
        ],
    },
    'schedule.email_roster': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Wähle Monat und Jahr.',
            // The button reads "{Abschnitt} senden" and follows the renameable
            // section name, so there is no literal to cite. Naming one would be
            // wrong for any tenant that renamed the section.
            'Klicke oben rechts auf den Senden-Button — er heißt „<Abschnitt> senden“, zum Beispiel „Dienste senden“.',
        ],
        note: 'Jede Person erhält eine eigene Mail mit ihren Diensten; ohne konfigurierten Mailversand antwortet der Server mit 503.',
    },
    'rotation.apply': {
        steps: [
            'Öffne **Rotationsplaner**.',
            'Trage die Rotation im Kalender ein: Starttag, dann Endtag.',
            'Übertrage sie über den Transfer-Button in den Wochenplan.',
        ],
        note: 'Beim Transfer wird geprüft, ob die Person abwesend ist oder Konflikte entstehen.',
    },
    'rotation.define': {
        steps: [
            'Öffne **Rotationsplaner**.',
            'Lege eine neue Rotation mit Name, Arbeitsplätzen und Mitgliedern an.',
        ],
    },
    'vacation.entitlement.set': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle den Mitarbeiter und das Jahr.',
            'Trage den Urlaubsanspruch ein und speichere.',
        ],
    },
    'workplace.create': {
        steps: [
            'Öffne **Wochenplan**.',
            // Settings, not Settings2: the trigger in WorkplaceConfigDialog
            // renders `<Settings />`. A nearby-looking lucide name is still the
            // wrong symbol to look for.
            'Klicke das Zahnrad {{icon:Settings}} in der Werkzeugleiste — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“.',
            'Lege im passenden Tab einen neuen Eintrag an.',
        ],
        note: 'Derselbe Dialog steckt auch hinter dem Zahnrad in Dienstbesetzung und Mitarbeiterplan.',
    },
};
