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
 * 4. `**…**` marks the page or control the user has to find. It is the only
 *    markup a step may carry, and it is rendered, never interpreted as HTML.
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
    'shift.delete': {
        steps: [
            'Öffne **Wochenplan**.',
            'Fahre über den Eintrag und entferne ihn über das Papierkorb-Symbol.',
        ],
    },
    'staff.qualify': {
        steps: [
            'Öffne **Team**.',
            'Gehe zur **Qualifikations-Matrix**.',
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
            'Klicke auf „Hinzufügen“.',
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
            'Öffne den Zertifikate-Bereich des Mitarbeiters.',
            'Lade die Datei hoch und bestätige die erkannten Angaben.',
        ],
    },
    'certificate.expiring': {
        steps: [
            'Öffne **Team**.',
            'Wechsle in die Zertifikatsübersicht.',
            'Filtere nach ablaufenden Nachweisen.',
        ],
    },
    'schedule.export': {
        steps: [
            'Öffne **Wochenplan**.',
            'Öffne das Export-Menü in der Werkzeugleiste.',
            'Wähle Zeitraum und Format und starte den Export.',
        ],
    },
    'schedule.email_roster': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Wähle Monat und Jahr.',
            'Klicke auf „E-Mails senden“.',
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
            'Klicke das Zahnrad-Symbol in der Werkzeugleiste — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“.',
            'Lege im passenden Tab einen neuen Eintrag an.',
        ],
        note: 'Derselbe Dialog steckt auch hinter dem Zahnrad in Dienstbesetzung und Mitarbeiterplan.',
    },
};
