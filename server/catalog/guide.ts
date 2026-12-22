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

/**
 * Something that must exist before the steps can be followed.
 *
 * Different from `capabilities.ts`' `preconditions` on purpose, and the
 * difference is not cosmetic:
 *
 * - a **structural precondition** is state *for this action* — "a shift exists
 *   on the origin date" decides whether moving a shift applies at all;
 * - a **validation precondition** is a rule checked when the action runs;
 * - a **prerequisite**, here, is *setup*: the tenant must contain employees, or
 *   a duty in the workplace configuration, before the feature is usable at all.
 *
 * The distinction matters for the reader. Preconditions belong to a verifier
 * deciding "may this happen?" and are deliberately absent from the chatbot
 * projection (ADR-0003). A prerequisite is what a first-time user is missing,
 * and it is the one thing an answer like "Ziehe einen Mitarbeiter in die Zelle"
 * assumes without saying: there has to be a Mitarbeiter to drag.
 *
 * Two shapes, because not everything is a function:
 *
 * - `capability` — another entry in this file creates the missing thing, so the
 *   reader can ask about *that* next. The label is resolved from the target, so
 *   the two cannot drift apart.
 * - `text` — data that must exist but has no capability of its own ("at least
 *   one assigned duty in the period").
 *
 * Neither is a step: a step is something to do now, a prerequisite is a check
 * before starting. Rendering them as step 1 pushed the real first step down and
 * read as "do this every time" even when the tenant was already set up.
 */
export type Prerequisite =
    | { capability: string; text?: string }
    | { text: string };

export interface GuideEntry {
    /** Ordered actions. Three to five is the useful range in a chat answer. */
    steps: string[];
    /** Non-obvious consequence worth stating after the steps. */
    note?: string;
    /**
     * What a first-time user needs to have created first. Only where its
     * absence actually blocks the steps — a block on every entry becomes noise
     * and gets skipped, like a dialog that warns about everything.
     */
    prerequisites?: Prerequisite[];
}

/**
 * The way from the sidebar into one employee's edit dialog.
 *
 * Written once because it appears in every entry that starts there, and because
 * the earlier version said "Öffne den Mitarbeiter" — which no control does. The
 * card is not clickable; the pencil on it is. A user who reads three steps and
 * lands nowhere is worse served than one who reads four that name the symbol.
 *
 * Rule for every guide entry: a step that says "öffne" something names the
 * control that opens it — a page is the one exception, because the sidebar link
 * is the page's name.
 */
const OPEN_EMPLOYEE = [
    'Öffne **Team**.',
    'Bleib im Tab {{tab:Mitarbeiterliste}} — die Mitarbeiter stehen dort als Karten untereinander.',
    'Klicke rechts in der Karte des Mitarbeiters auf das Menü mit den drei Punkten, dann auf den Eintrag „Bearbeiten“ mit dem Stift {{icon:Pencil}} — es öffnet sich der Dialog „Teammitglied bearbeiten“.',
];

/** Continues `OPEN_EMPLOYEE` into the certificate section of the same dialog. */
const IN_EMPLOYEE_CERTIFICATES = [
    ...OPEN_EMPLOYEE,
    'Scrolle im Dialog zum Abschnitt **Zertifikate**.',
];

export const guide: Record<string, GuideEntry> = {
    'shift.assign': {
        steps: [
            'Öffne **Wochenplan**.',
            'Ziehe einen Mitarbeiter aus der Seitenleiste in die gewünschte Zelle.',
            'Alternativ in **Dienstbesetzung**: auf die Zelle klicken und die Person im Dropdown wählen.',
        ],
        note: 'Hat der Dienst mehrere Zeitfenster, fragt ein Dialog direkt nach dem Ziehen, welches gilt. Meldet die Prüfung ein Problem, kommt vor dem Speichern eine Rückfrage zum Überschreiben. Besteht für den Tag ein offener Dienstwunsch, fragt ein Dialog, ob der Mitarbeiter eingetragen und der Dienstwunsch vermerkt oder ob der Dienstwunsch abgelehnt werden soll. Ist der Folgetag bereits belegt, fragt vorher ein Dialog „Folgetag bereits belegt“, ob der Auto-Frei-Eintrag den vorhandenen Dienst ersetzen soll.',
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'workplace.create' },
        ],
    },
    'shift.move': {
        steps: [
            'Öffne **Wochenplan**.',
            'Ziehe den bestehenden Eintrag auf den neuen Tag oder Arbeitsplatz.',
        ],
        note: 'Ziehst du einen Chip innerhalb derselben Zelle, legst du damit die Reihenfolge der Chips von Hand fest. Ein ✋ unten rechts an der Zelle mit dem Tooltip „Reihenfolge manuell festgelegt“ zeigt das an.',
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'workplace.create' },
        ],
    },
    'shift.delete': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Klicke den Eintrag in der Zelle, um die Dienstauswahl zu öffnen.',
            'Klicke in der Auswahl auf „Entfernen“ — nur dieser eine Eintrag wird entfernt.',
        ],
        note: 'Im **Wochenplan** gibt es keinen Einzeleintrag: „Tag leeren“ und „Zeile leeren“ entfernen mehrere Einträge. In der **Dienstbesetzung** entfernt auch das × neben einem Eintrag nur diesen.',
        prerequisites: [
            { text: 'In der Zeile steht bereits ein Eintrag, den du entfernen kannst.' },
        ],
    },
    'staff.qualify': {
        steps: [
            'Öffne **Team**.',
            'Gehe zur {{tab:Qualifikationen}}.',
            'Klicke in die Zelle aus Mitarbeiter und Qualifikation — ein Klick setzt sie, ein weiterer entfernt sie.',
        ],
        note: 'Neue Qualifikationen selbst legst du über den Qualifikations-Manager oben rechts an.',
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'qualification.create', text: 'Die Qualifikation, die zugewiesen werden soll, ist angelegt.' },
        ],
    },
    // The manager is an icon-only button, so its label lives in the tooltip and
    // the step describes it: a {{button:…}} chip would assert text the button
    // does not render.
    'qualification.list': {
        steps: [
            'Öffne **Team**.',
            // Symbol-only control: the wording alone leaves the reader scanning
            // five icons. The chip draws the actual Award glyph.
            'Klicke oben rechts in der Kopfzeile auf das Symbol {{icon:Award}} mit dem Tooltip „Qualifikationen verwalten“ — es steht links neben „Teammitglied hinzufügen“.',
            'Der Dialog **Qualifikationen verwalten** listet alle Qualifikationen des Mandanten, nach Kategorien gruppiert.',
        ],
        note: 'Nicht zu verwechseln mit dem Tab „Qualifikationen“ darunter — der zeigt die Matrix, wer welche Qualifikation hat.',
    },
    'qualification.create': {
        steps: [
            'Öffne **Team**.',
            'Klicke oben rechts auf das Symbol {{icon:Award}} mit dem Tooltip „Qualifikationen verwalten“.',
            'Klicke im Dialog auf „Neue Qualifikation hinzufügen“.',
            'Trage Name, Kürzel, optional Beschreibung, Kategorie und Badge-Farbe ein und speichere.',
        ],
        note: 'Bleibt das Kürzel leer, werden die ersten drei Buchstaben des Namens in Großbuchstaben verwendet.',
    },
    'qualification.update': {
        steps: [
            'Öffne **Team**.',
            'Klicke oben rechts auf das Symbol {{icon:Award}} mit dem Tooltip „Qualifikationen verwalten“.',
            'Klicke beim Eintrag auf das Stift-Symbol, um „Qualifikation bearbeiten“ zu öffnen.',
            'Schalte „Zertifikat erforderlich“ ein und wähle das Nachweis-Modell: „Einzelnachweis“ oder „Grundnachweis + Verlängerung“.',
            'Trage die Gültigkeit in Monaten ein und speichere.',
        ],
        note: 'Bei „Grundnachweis + Verlängerung“ kommen ein zweites Gültigkeitsfeld und die beiden Bezeichnungen für Grundnachweis und Verlängerung dazu. Danach muss jeder Mitarbeiter mit dieser Qualifikation einen Nachweis hochladen.',
        prerequisites: [
            { capability: 'qualification.create', text: 'Die Qualifikation, um die es geht, ist angelegt.' },
        ],
    },
    'qualification.delete': {
        steps: [
            'Öffne **Team**.',
            'Klicke oben rechts auf das Symbol {{icon:Award}} mit dem Tooltip „Qualifikationen verwalten“.',
            'Klicke beim Eintrag auf das Papierkorb-Symbol und bestätige „Qualifikation löschen?“ mit „Löschen“.',
        ],
        note: 'Die Zuordnungen zu Mitarbeitern und Arbeitsplätzen werden mitgelöscht.',
        prerequisites: [{ capability: 'qualification.create' }],
    },
    'vacation.export': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Klicke in der Kopfzeile auf {{menu:Exportieren/Drucken}}.',
            'Wähle „Nach Excel exportieren“, „Als PDF exportieren“ oder „Drucken“.',
        ],
        note: 'Exportiert wird das oben gewählte Jahr — in der Einzelansicht nur die ausgewählte Person, in der Jahresübersicht alle sichtbaren Mitarbeiter. Die Zellen tragen die festen Kürzel aus dem Mitarbeiterplan (U, SU, K, F, D, NV); die Legende unter der Matrix erklärt sie.',
    },
    'absence.create': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben den Status, zum Beispiel „Urlaub“.',
            'Klicke den ersten Tag des Zeitraums, dann den letzten.',
            'Bei einem Status, der auch als Wunsch möglich ist, entscheidest du als Admin im Dialog: „Als Wunsch eintragen“ (wartet auf Genehmigung) oder „Direkt eintragen“ (steht sofort im Plan).',
        ],
        note: 'Ein einzelner Klick setzt nur diesen Tag; erneutes Klicken entfernt den Eintrag wieder. Wer schreibgeschützt arbeitet, bekommt den Auswahldialog nicht und trägt immer einen Wunsch ein.',
        prerequisites: [
            { capability: 'staff.create' },
        ],
    },
    'absence.cancel': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben den Status „Löschen“.',
            'Klicke die Tage, die ausgetragen werden sollen.',
        ],
        prerequisites: [
            { capability: 'absence.create', text: 'Für den Mitarbeiter ist an diesen Tagen eine Abwesenheit eingetragen.' },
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
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'workplace.create', text: 'Mindestens ein Dienst ist in der Konfiguration angelegt — sonst gibt es keinen Dienst-Tab.' },
        ],
    },
    'wish.approve': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Mitarbeiter und klicke den betroffenen Tag an.',
            'Setze im Dialog den Status auf „Genehmigt“ und speichere.',
        ],
        note: 'Bei einem Dienstwunsch kann der Dienst automatisch eingetragen werden, wenn die Einstellung aktiv ist.',
        prerequisites: [
            { capability: 'wish.create', text: 'Für den Tag ist ein Wunsch eingetragen, der noch auf „Ausstehend“ steht.' },
        ],
    },
    'wish.deny': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Mitarbeiter und klicke den betroffenen Tag an.',
            'Setze im Dialog den Status auf „Abgelehnt“ und speichere.',
        ],
        prerequisites: [
            { capability: 'wish.create', text: 'Für den Tag ist ein Wunsch eingetragen, der noch auf „Ausstehend“ steht.' },
        ],
    },
    'staff.create': {
        steps: [
            'Öffne **Team**.',
            'Klicke {{button:Teammitglied hinzufügen}}.',
            'Fülle Name, Kürzel, Rolle und E-Mail aus und speichere.',
        ],
    },
    'staff.bulk_login': {
        steps: [
            'Öffne **Team**.',
            'Klicke oben auf das Symbol {{icon:UserPlus}} — es öffnet den Dialog „Logins anlegen“.',
            'Wähle im Dialog die Personen mit hinterlegter E-Mail-Adresse, vergib ein Passwort und starte das Anlegen.',
        ],
        note: 'Angeboten werden nur Personen, die eine E-Mail-Adresse haben und noch keinen Zugang besitzen. Das Passwort gilt für alle in diesem Durchlauf angelegten Konten.',
        prerequisites: [
            { capability: 'staff.update' },
        ],
    },
    'staff.update': {
        steps: [
            'Öffne **Team**.',
            'Bleib im Tab {{tab:Mitarbeiterliste}} — die Mitarbeiter stehen dort als Karten untereinander.',
            'Klicke rechts in der Karte des Mitarbeiters auf das Menü mit den drei Punkten, dann auf den Eintrag „Bearbeiten“ mit dem Stift {{icon:Pencil}} — es öffnet sich der Dialog „Teammitglied bearbeiten“.',
            'Ändere die Felder im Dialog und klicke auf {{button:Speichern}}.',
        ],
        note: 'Qualifikationen ändern sich nicht in diesem Dialog, sondern im Tab „Qualifikationen“ oder über den Stift im Abschnitt **Zertifikate**. Stellenanteil und Wochen-h (Soll) sind bei bestehenden Mitarbeitern nur lesbar; Teilzeitstellen werden über den Tab „Stellenplan“ definiert.',
        prerequisites: [{ capability: 'staff.create' }],
    },
    'staff.staffing_plan': {
        steps: [
            'Öffne **Team**.',
            'Wechsle zum Tab {{tab:Stellenplan}} — dort steht jeder Mitarbeiter in einer Zeile mit den Monaten 1 bis 12.',
            'Klicke in der Zeile des Mitarbeiters auf die Zelle des gewünschten Monats — es öffnet sich der Dialog „Stellenplan bearbeiten“.',
            'Wähle unter „Eingabeart“ den „Zahlenwert (FTE)“ und trage 1,00 für Vollzeit, 0,50 für eine halbe Stelle oder einen anderen Anteil ein — alternativ den „Statuscode“ wie EZ oder MS.',
            'Wähle unter „Anwenden auf“ „Nur diesen Monat“, „Alle folgenden Monate“ oder „Von – Bis“ und klicke auf {{button:Speichern}}.',
        ],
        note: '1,00 entspricht einer Vollzeitstelle, 0,50 einer halben Stelle; 0,00 gilt als "nicht verfügbar". Statuscodes (EZ, MS, KO, BV, OU) tragen einen Ausfall oder eine Abwesenheit ein. Leere Monatszellen werden automatisch aus dem Stellenanteil des Mitarbeiters gefüllt; die Zeile „Stellenplan (Soll)“ ganz unten legt den Soll-Stellenplan für das Jahr fest.',
        prerequisites: [{ capability: 'staff.create' }],
    },
    'staff.role_settings': {
        steps: [
            'Öffne **Team**.',
            // Icon-only next to the qualification button: two gears, one Award.
            // Without the glyph the reader has to hover two candidates.
            'Klicke oben rechts in der Kopfzeile auf das Zahnrad-Symbol {{icon:Settings2}} mit dem Tooltip „Funktionen verwalten“.',
            'Lege im Dialog „Team-Funktionen verwalten“ eine Rolle an oder bearbeite eine bestehende — Name, Beschreibung und die Berechtigungen der Rolle.',
        ],
        note: 'Die Rollen bestimmen, was ein Teammitglied im Plan darf; die Berechtigungen der Benutzerkonten stehen im **Adminbereich** unter „Benutzer & Rollen“.',
    },
    'vacation.settings': {
        steps: [
            'Öffne **Abwesenheiten**.',
            // The gear sits left of the Stellenplan-Sync button, not in a menu.
            'Klicke in der Kopfzeile auf das Zahnrad-Symbol {{icon:Settings}} mit dem Tooltip „Einstellungen“.',
            'Im Dialog „Allgemeine Einstellungen“ findest du die Tabs „Allgemein“ und „Konfliktregeln“ — Schulferien, anzuzeigende Abwesenheitstypen, Darstellung der Jahresübersicht und die Grenzwerte für Verfügbarkeit.',
        ],
        note: 'Die Änderungen gelten für den ganzen Mandanten, nicht nur für deinen Browser.',
    },
    'certificate.upload': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Klicke auf {{button:Datei wählen}} oder ziehe die Datei in das Feld.',
            'Bestätige die erkannten Angaben und klicke auf {{button:Hochladen}}.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'qualification.update', text: 'Die Qualifikation verlangt einen Nachweis — sonst erscheint das Upload-Feld gar nicht.' },
        ],
    },
    'certificate.check': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Klicke auf {{button:Datei wählen}} — die KI-Prüfung startet automatisch und gibt den Upload erst frei, wenn ein passendes Zertifikat erkannt wurde.',
            'Klicke auf {{button:Hochladen}}, nachdem die Prüfung den Upload freigegeben hat.',
        ],
        note: 'Erkennt die Prüfung kein passendes Zertifikat, bleibt „Hochladen“ gesperrt; über das Funken-Symbol startest du die Prüfung erneut.',
        prerequisites: [{ capability: 'staff.create' }],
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
        prerequisites: [
            { capability: 'group.create' },
            { capability: 'staff.create' },
        ],
    },
    'vacation.entitlement.set': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle den Mitarbeiter und das Jahr.',
            'Trage den Urlaubsanspruch ein und speichere.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
        ],
    },
    'workplace.create': {
        steps: [
            'Öffne **Wochenplan**.',
            // Settings, not Settings2: the trigger in WorkplaceConfigDialog
            // renders `<Settings />`. A nearby-looking lucide name is still the
            // wrong symbol to look for.
            'Klicke das Zahnrad {{icon:Settings}} in der Werkzeugleiste — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“.',
            // The tab labels are per-tenant renamable, so they are quoted rather
            // than cited as chips: `{getSectionName('Rotationen')}` is a runtime
            // expression and the label gate cannot see it.
            'Wähle oben den Tab für den Bereich, zum Beispiel „Rotationen“, „Demonstrationen & Konsile“ oder „Dienste“.',
            'Klicke unten in der Liste auf {{button:Neu anlegen}} und trage Name, Kürzel und die Tage ein.',
        ],
        note: 'Derselbe Dialog steckt auch hinter dem Zahnrad in Dienstbesetzung und Mitarbeiterplan.',
    },
    'workplace.update': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke das Zahnrad {{icon:Settings}} in der Werkzeugleiste — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“.',
            'Wähle oben den Tab des Dienstes, zum Beispiel „Dienste“.',
            'Fahre mit der Maus über den Eintrag und klicke das Zahnrad in der Zeile — sein Titel lautet „<Name> bearbeiten“.',
            'Ändere das Feld „Kürzel“ und klicke auf „Speichern“.',
        ],
        note: 'Das Kürzel hat 1–4 Zeichen und wirkt nur im Mitarbeiterplan; bleibt das Feld leer, wird es automatisch aus der Bezeichnung abgeleitet. Derselbe Dialog setzt auch den „Arbeitszeit-Anteil“ in Prozent und die Abrechnungsart: „Pauschale“ oder „Individuelle Abrechnung“ setzen den Anteil für die Statistik auf 0 %, der eingetragene Prozentwert bleibt aber gespeichert.',
        prerequisites: [
            { capability: 'workplace.create' },
        ],
    },

    /* ── Wochenplan: Werkzeuge ────────────────────────────────────────────── *
     * Wording follows the toolbar, not what the feature is called internally.
     * Where the control is a plain `<button>` rather than the shared `<Button>`
     * component — the view switcher, the cell context menu — the step describes
     * it instead of citing a marker, because the label gate only accepts text it
     * can find inside a `<Button>` or `<TabsTrigger>`.
     */

    'schedule.autofill': {
        steps: [
            'Öffne **Wochenplan**.',
            // The label is a `{isGenerating ? 'Berechne…' : 'Auto-Fill'}`
            // expression, so it cannot be a {{button:…}} chip; the AST label
            // collector ignores runtime text on purpose.
            'Klicke in der Werkzeugleiste auf den Knopf mit dem Namen „Auto-Fill“ — während der Berechnung heißt er „Berechne…“.',
            'Wähle im Menü „Vorschläge generieren“, ob alle Kategorien oder nur eine gefüllt werden sollen.',
        ],
        note: 'Es wird nichts gespeichert, bevor du die Vorschläge übernimmst.',
        prerequisites: [
            { capability: 'workplace.create' },
            { capability: 'staff.create' },
        ],
    },
    'schedule.preview_confirm': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke in der Werkzeugleiste auf den Knopf „Auto-Fill“ und wähle „Vorschläge generieren“.',
            'In der Leiste erscheint die Anzahl der Vorschläge.',
            // The preview bar only exists while suggestions are pending, so the
            // buttons are not on the empty schedule and are not cited as markers.
            'Klicke in der Vorschlagsleiste auf „Alle übernehmen“ oder „Verwerfen“.',
        ],
        note: 'Solange die Vorschau läuft, sind Ansichtswechsel und weitere Planung gesperrt.',
    },
    'schedule.undo': {
        steps: [
            'Öffne **Wochenplan**, **Mitarbeiterplan** oder **Dienstbesetzung**.',
            'Klicke in der Werkzeugleiste auf den Pfeil-nach-links-Knopf {{icon:Undo2}} mit dem Tooltip „Rückgängig (Ctrl+Z)“ — oder drücke Strg+Z.',
        ],
        note: 'Rückgängig gilt nur für die laufende Sitzung und merkt sich die letzten drei Aktionen; nach dem Neuladen ist der Verlauf leer.',
    },
    'schedule.block_cell': {
        steps: [
            'Öffne **Wochenplan**.',
            'Rechtsklick auf die Zelle, die gesperrt werden soll.',
            'Trage eine Begründung ein, zum Beispiel „Wartung“.',
            'Klicke auf „Zelle sperren“.',
        ],
        note: 'Eine gesperrte Zelle zeigt ein Schloss und nimmt keine Einteilung an.',
    },
    'schedule.unblock_cell': {
        steps: [
            'Öffne **Wochenplan**.',
            'Rechtsklick auf die gesperrte Zelle.',
            'Klicke auf „Sperrung aufheben“.',
        ],
    },
    'schedule.info_add': {
        steps: [
            'Öffne **Wochenplan**.',
            'Rechtsklick auf die Zelle.',
            'Trage unter „Info“ den Text ein, zum Beispiel „Wartung ab 8:00“.',
            'Klicke auf „Info hinterlegen“.',
        ],
        note: 'Eine Info erscheint als blaues „i“ und blockiert nichts. Rechtsklick auf eine Zelle mit vorhandener Info ändert den Text — sie wird überschrieben, nicht doppelt angelegt.',
    },
    'schedule.clear_day': {
        steps: [
            'Öffne **Wochenplan**.',
            // The trash sits in the day HEADER, not in a data cell, and it is
            // only rendered once that day already holds an entry. Hovering a row
            // shows a different trash — the one that clears the whole week.
            'Fahre über die Tagesüberschrift der Spalte, bis rechts ein kleines Papierkorb-Symbol mit dem Tooltip „Tag leeren“ erscheint.',
            'Klicke es an und bestätige die Rückfrage.',
        ],
        note: 'Das räumt den ganzen Tag über alle Zeilen hinweg — also die gesamte Spalte, nicht einen einzelnen Eintrag und nicht eine Zeile. Abwesenheiten (Frei, Krank, Urlaub, Schichturlaub, Dienstreise) bleiben erhalten. Für einen einzelnen Eintrag nimm den **Mitarbeiterplan** oder die **Dienstbesetzung**.',
    },
    'schedule.clear_row': {
        steps: [
            'Öffne **Wochenplan**.',
            'Fahre über den Zeilenkopf links, bis neben Filter und Auge das Papierkorb-Symbol mit dem Tooltip „Zeile leeren“ erscheint.',
            'Klicke es an und bestätige die Rückfrage.',
        ],
        // Wording matters here: in the weekly view the row spans seven days, so
        // "clear this day" and "clear this row" are different amounts of work.
        note: 'Das leert diese Position für die **ganze angezeigte Woche** — in der Wochenansicht also sieben Tage, nicht nur den anvisierten Tag.',
    },
    'schedule.clear_week': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke in der Werkzeugleiste auf {{button:Leeren}}.',
            'Bestätige die Rückfrage.',
        ],
        note: 'Das entfernt alle Einträge der angezeigten Woche — nicht nur einer Zeile.',
    },
    'schedule.note': {
        steps: [
            'Öffne **Wochenplan**.',
            'Gehe zur Zeile „Sonstiges“ — nur dort sind Zellen frei beschreibbar.',
            'Klicke in die Zelle und tippe den Text.',
        ],
        note: 'Der Text wird beim Verlassen der Zelle gespeichert.',
    },
    'schedule.conflict_check': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke in der Werkzeugleiste auf {{button:Regelprüfung}}.',
        ],
        note: 'Gefundene Konflikte erscheinen als Liste; die Zahl neben dem Knopf zeigt, wie viele es sind.',
    },
    'schedule.view_switch': {
        steps: [
            'Öffne **Wochenplan**.',
            'Nutze oben rechts die Umschaltung mit den Symbolen für Monat, Woche und Tag.',
        ],
        note: 'Der Wechsel springt auf den Anfang des gewählten Zeitraums.',
    },
    'schedule.time_display': {
        steps: [
            'Öffne **Wochenplan**.',
            // The trigger is an eye, not a gear: three icons sit next to each
            // other in that toolbar and the tooltip is only visible on hover.
            'Klicke in der Werkzeugleiste auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Wähle unter „Zeitkonten-Information“ zwischen „Aus“, „Genaue Zeit“ und „Zeitfenster“.',
        ],
        note: 'Die Einstellung gilt nur für deinen Browser, nicht für das ganze Team.',
    },
    'schedule.doctor_sort': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke in der Werkzeugleiste auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Öffne das Untermenü „Mitarbeiter sortieren“ und wähle „Teamsortierung“, „Name (A-Z)“, „Nachname (A-Z)“ oder „Individuell (eigene Reihenfolge)“.',
        ],
        // Worth stating: the mode is stored on the user, not on the tenant.
        note: 'Bei „Nachname (A-Z)“ zeigt die Liste den Namen als „Nachname, Vorname“. Die Sortierung gilt für dein Konto, nicht für das ganze Team.',
    },
    'staff.doctor_sort': {
        steps: [
            'Öffne **Team**.',
            'Klicke oben rechts auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Wähle unter „Mitarbeiter sortieren“ zwischen „Teamsortierung“, „Name (A-Z)“, „Nachname (A-Z)“ und „Individuell (eigene Reihenfolge)“.',
        ],
        note: 'Bei „Nachname (A-Z)“ zeigt die Liste den Namen als „Nachname, Vorname“. Die Sortierung gilt für dein Konto, nicht für das ganze Team.',
    },
    'staff_plan.doctor_sort': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Klicke oben rechts auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Wähle unter „Mitarbeiter sortieren“ zwischen „Teamsortierung“, „Name (A-Z)“, „Nachname (A-Z)“ und „Individuell (eigene Reihenfolge)“.',
        ],
        note: 'Bei „Nachname (A-Z)“ zeigt der Zeilenkopf den Namen als „Nachname, Vorname“ — auch im PDF-Export. Die Sortierung gilt für dein Konto, nicht für das ganze Team.',
    },
    'service_staffing.doctor_sort': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke oben rechts auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Wähle unter „Mitarbeiter sortieren“ zwischen „Teamsortierung“, „Name (A-Z)“, „Nachname (A-Z)“ und „Individuell (eigene Reihenfolge)“.',
        ],
        note: 'Die Sortierung gilt für dein Konto, nicht für das ganze Team.',
    },
    'staff_plan.view_options': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Klicke oben rechts auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Unter „Auswahl in den Zellen“ schaltest du die Rotationen zu den Diensten dazu.',
        ],
        note: 'Darüber steht „Mitarbeiter sortieren“ — das ist eine eigene Einstellung, nicht Teil der Zellauswahl.',
    },
    'service_staffing.view_options': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke oben rechts auf das Augen-Symbol {{icon:Eye}} mit dem Tooltip „Ansicht anpassen“.',
            'Wähle „Arbeitszeiten anzeigen“ oder „Namensdarstellung“ und dann die gewünschte Variante.',
        ],
        note: 'Beide Einstellungen gelten nur für deinen Browser, nicht für das ganze Team.',
    },
    'service_staffing.workplace_config': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke in der Werkzeugleiste auf das Zahnrad {{icon:Settings}} — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“ und steht auf dem Tab „Dienste“.',
            'Klicke unten in der Liste auf {{button:Neu anlegen}} und trage Name, Kürzel und die Tage ein.',
        ],
        note: 'Derselbe Dialog steckt auch hinter dem Zahnrad in Wochenplan und Mitarbeiterplan — die Dienste sind mandantenweit dieselben.',
    },
    'service_staffing.colors': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke in der Werkzeugleiste auf das Paletten-Symbol {{icon:Palette}} mit dem Tooltip „Farben anpassen“.',
            'Wähle für jeden Eintrag eine Farbe — die Änderung wird sofort gespeichert.',
        ],
        note: 'Die Farben gelten für den ganzen Mandanten und sind dieselben wie im Wochenplan.',
    },
    'staff_plan.workplace_config': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Klicke in der Werkzeugleiste auf das Zahnrad {{icon:Settings}} — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“ und steht direkt auf dem Tab „Dienste“.',
            'Klicke unten in der Liste auf {{button:Neu anlegen}} und trage Name, Kürzel und die Tage ein.',
        ],
        note: 'Es ist derselbe Dialog wie im Wochenplan — die Dienste sind mandantenweit dieselben, hier fehlt nur der Umweg über einen anderen Tab.',
    },
    'service_staffing.export': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke in der Werkzeugleiste auf {{menu:Exportieren/Drucken}}.',
            'Wähle Zeitraum und Format und starte den Export.',
        ],
        note: 'Exportiert wird der Monat, den du oben ausgewählt hast.',
    },
    'staff_plan.colors': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Klicke in der Werkzeugleiste auf das Paletten-Symbol {{icon:Palette}} mit dem Tooltip „Farben anpassen“.',
            'Wähle für jeden Eintrag eine Farbe — die Änderung wird sofort gespeichert.',
        ],
        note: 'Die Farben gelten für den ganzen Mandanten und sind dieselben wie im Wochenplan.',
    },
    'schedule.colors': {
        steps: [
            'Öffne **Wochenplan**.',
            // A symbol-only button: no visible text, the name lives in its
            // title. The icon is what the user actually has to spot.
            'Klicke in der Werkzeugleiste auf das Paletten-Symbol {{icon:Palette}} („Farben anpassen“).',
            // The tabs live inside the dialog, so they are not on the page
            // before the palette button is clicked; named in prose instead.
            'Im Dialog „Farbeinstellungen“ wähle oben den Bereich — Funktionen, Arbeitsplätze, Rotationen, Abwesenheiten oder Bereiche.',
            'Wähle für jeden Eintrag eine Farbe. Die Änderung wird sofort gespeichert.',
        ],
        note: 'Die Farben gelten für den ganzen Mandanten — alle sehen den Plan so. Zurücksetzen stellt die Standardfarbe je Eintrag wieder her.',
        prerequisites: [
            { capability: 'workplace.create' },
        ],
    },
    'schedule.sections': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke in der Werkzeugleiste auf das Zahnrad {{icon:Settings2}} — der Dialog heißt „Panel-Konfiguration“.',
            'Ziehe die Bereiche in die gewünschte Reihenfolge.',
            'Blende Bereiche aus, die du nicht brauchst.',
        ],
        note: 'Ein umbenannter Bereich heißt danach überall so — auch in der Seitenleiste und in den Antworten des Assistenten.',
    },

    /* ── Auth & account ───────────────────────────────────────────────────── */

    'auth.login': {
        steps: [
            'Öffne die **Anmeldung**.',
            'Gib E-Mail-Adresse und Passwort ein.',
            'Klicke auf „Anmelden“.',
        ],
        note: 'Bei aktiver Zwei-Faktor-Authentifizierung folgt ein zweiter Schritt mit E-Mail-Code.',
    },
    'auth.my_tenants': {
        steps: [
            'Melde dich an.',
            'Im Dialog **Mandanten-Auswahl** siehst du alle Mandanten, auf die dein Konto Zugriff hat.',
            'Mit dem Suchfeld „Mandant suchen…“ filterst du die Liste nach Name, Beschreibung oder Host.',
        ],
    },
    'auth.activate_tenant': {
        steps: [
            'Melde dich an.',
            'Wähle im Dialog **Mandanten-Auswahl** den gewünschten Mandanten aus.',
        ],
        note: 'Bei genau einem zugeordneten Mandanten wird er automatisch aktiviert; die Auswahl lädt den passenden Datenbank-Token und lädt die Seite neu.',
    },
    'auth.verify_2fa_login': {
        steps: [
            'Melde dich mit E-Mail-Adresse und Passwort an.',
            'Gib den 6-stelligen Code aus deiner Authenticator-App ein.',
            'Klicke auf „Anmelden“.',
        ],
        note: 'Ist der E-Mail-Code als zweiter Faktor erlaubt, kannst du stattdessen „E-Mail-Code“ wählen.',
    },
    'auth.send_2fa_email_code': {
        steps: [
            'Melde dich mit E-Mail-Adresse und Passwort an.',
            'Wähle im Schritt **Zwei-Faktor-Authentifizierung** die Option „E-Mail-Code“.',
            'Klicke auf „E-Mail-Code senden“ und gib den Code aus der E-Mail ein.',
        ],
        note: 'Der Code ist nur kurz gültig; „Code erneut senden“ schickt einen neuen.',
    },
    'auth.logout': {
        steps: [
            'Klicke unten in der Seitenleiste auf „Abmelden“.',
        ],
    },
    'auth.change_password': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Passwort ändern}}.',
            'Trage im Dialog „Passwort ändern“ das aktuelle und das neue Passwort ein und bestätige.',
        ],
        note: 'Das neue Passwort braucht mindestens 12 Zeichen mit Groß-/Kleinbuchstaben, einer Zahl und einem Sonderzeichen.',
    },
    'auth.force_change_password': {
        steps: [
            'Melde dich mit dem vorläufigen Passwort an.',
            'Im Dialog **Passwort ändern erforderlich** vergib ein neues Passwort und bestätige es.',
            'Klicke auf „Passwort ändern“.',
        ],
        note: 'Mindestens 12 Zeichen mit Groß- und Kleinbuchstaben, einer Zahl und einem Sonderzeichen.',
    },
    'auth.setup_2fa': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Zwei-Faktor einrichten}}.',
            'Klicke auf „Einrichtung starten“, hinterlege den Schlüssel in deiner Authenticator-App und gib den 6-stelligen Code ein.',
            'Klicke auf „Aktivieren“.',
        ],
        note: 'Nach der Einrichtung verlangt jede Anmeldung einen zusätzlichen Code.',
    },
    'auth.confirm_2fa_setup': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Zwei-Faktor einrichten}}.',
            'Klicke auf „Einrichtung starten“, hinterlege den Schlüssel in deiner Authenticator-App und gib den 6-stelligen Code ein.',
            'Klicke auf „Aktivieren“.',
        ],
        note: 'Erst nach dieser Bestätigung ist die Zwei-Faktor-Authentifizierung aktiv.',
    },
    // No entry for auth.verify_session and auth.my_groups: both are called by the
    // auth provider while bootstrapping, not by a control the user operates.
    'data.issue_report': {
        steps: [
            'Klicke oben rechts auf deinen Namen.',
            'Öffne „Persönliche Daten“.',
            'Beschreibe, welche Daten fehlerhaft sind, und sende die Meldung ab.',
        ],
        note: 'Die Meldung geht an die Administratoren des Mandanten, nicht an den zentralen Support.',
    },

    /* ── Admin ────────────────────────────────────────────────────────────── */

    'admin.list_users': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Benutzer & Rollen“.',
        ],
    },
    'admin.reset_password': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Benutzer & Rollen“.',
            'Wähle den Benutzer und setze das Passwort zurück.',
        ],
    },
    'admin.db_backup': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Datenbank“.',
            'Starte das Backup.',
        ],
    },
    'admin.run_migrations': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Datenbank“.',
            'Führe die ausstehenden Migrationen aus.',
        ],
        note: 'Migrationen ändern das Datenbankschema; ein Backup vorher ist empfehlenswert.',
    },
    'admin.db_token': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Datenbank“.',
            'Lege ein neues DB-Token für den Mandanten an.',
        ],
    },
    'admin.settings': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Einstellungen“.',
            'Ändere die gewünschten Werte und speichere.',
        ],
    },
    'admin.tisoware_import_policy': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Einstellungen“ und scrolle zum Block „Abwesenheiten-Import (Tisoware)“.',
            'Schalte den Regler „Täglich automatisch importieren“ aus — „Nie“ stoppt den nächtlichen Lauf und den manuellen Import für diesen Mandanten, bereits importierte Abwesenheiten bleiben stehen.',
        ],
        note: 'Der Schalter gilt pro Mandant. Ein erneutes Einschalten holt nichts nach; das passiert erst beim nächsten Lauf oder über „Tisoware-Import“ in den Abwesenheiten.',
    },

    /* ── Certificates ─────────────────────────────────────────────────────── */

    'certificate.analyze': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Lade das Zertifikat hoch; die Laufzeit wird automatisch erkannt.',
        ],
        prerequisites: [{ capability: 'staff.create' }],
    },
    'certificate.remind': {
        steps: [
            'Öffne **Team**.',
            'Wähle den Tab {{tab:Qualifikationen}}.',
            'Klicke oben rechts in der Karte **Qualifikations-Matrix** auf {{button:Zertifikats-Erinnerung}}.',
            'Im Dialog wähle die Mitarbeiter aus und klicke auf {{button:Erinnerung senden}}.',
        ],
        note: 'Ohne konfigurierten Mailversand antwortet der Server mit einem Fehler.',
        prerequisites: [
            { capability: 'qualification.update', text: 'Mindestens eine Qualifikation verlangt einen Nachweis — sonst gibt es nichts zu erinnern.' },
        ],
    },

    /* ── Vacation ─────────────────────────────────────────────────────────── */

    'vacation.carry_over': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Öffne unter dem Kalender den Kasten für Schichturlaub und klicke auf „Rest ins Folgejahr (<Jahr>) übertragen“.',
            'Bestätige im Dialog „Schichturlaub ins Folgejahr übertragen?“ mit „N Tag(e) übertragen“.',
        ],
        note: 'Übertragen wird nur Schichturlaub; regulärer Urlaub bleibt unberührt. Übertragener Schichturlaub verfällt am 31.03. des Folgejahres.',
    },
    'vacation.record_shift_days': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Wähle in der Status-Reihe über dem Kalender „Schichturlaub“.',
            'Klicke die Tage an, die als Schichturlaub zählen sollen.',
        ],
        note: 'Gespeichert wird die Abwesenheit „Urlaub“ mit einer zusätzlichen Schichturlaub-Markierung. Ist das reguläre Urlaubskontingent erschöpft, springt der Plan automatisch auf Schichturlaub und sagt es dir.',
    },

    /* ── Verbünde & Arbeitsplatz-Links ────────────────────────────────────── */

    'group.create': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}}.',
            'Klicke oben rechts auf {{button:Verbund anlegen}}.',
            'Wähle im Dialog „Verbund anlegen“ unter „Verbund-Typ“ die Karte „Dienst-Verbund“ oder „Rotationsverbund“ — darunter steht jeweils, wofür der Verbund gedacht ist.',
            'Trage unter „Name“ den Namen ein, „Beschreibung“ ist freiwillig, und lass den Schalter „Aktiv“ eingeschaltet — sonst erscheint der Verbund in keiner Auswahl.',
            'Klicke {{button:Speichern}}.',
        ],
        note: 'Der Verbund ist danach leer. Beim Rotationsverbund steht die Reihenfolge auch im Infokasten „Aufbau eines Rotationsverbunds“: erst den Springerpool-Mandanten mit Rolle „Springerpool“ hinzufügen (genau einer), dann die Stations-Mandanten mit Rolle „Station“, dann pro Station die Rotationen anlegen, zuletzt je Rotation die Zeitfenster.',
    },
    'group.assign_pool_shift': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke eine Zelle in einer Gruppen-Spalte an.',
            'Wähle den Mitarbeiter im Dialog und speichere.',
        ],
        note: 'Der Dienst gilt verbundweit; es wird geprüft, ob die Person abwesend ist oder Konflikte entstehen.',
        prerequisites: [
            { capability: 'group.create' },
            { capability: 'group.shared_workplace_create' },
        ],
    },
    'workplace.link': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Arbeitsplatz-Links“.',
            'Verknüpfe Arbeitsplätze zweier Mandanten miteinander.',
        ],
    },
    'schedule.export_staff_plan': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Öffne das Menü „Exportieren/Drucken“.',
            'Wähle Zeitraum und Format und starte den Export.',
        ],
    },
    'schedule.staff_plan_period': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            // The drei Knöpfe sind Text-Buttons, keine Symbole — anders als die
            // Umschaltung im Wochenplan, mit der die Frage früher verwechselt
            // wurde. Nach dem Klick steht der Monat in der Kopfzeile.
            'Klicke oben rechts in der Gruppe „Zeitraum“ auf den Knopf „Monat“ — links daneben stehen „Tag“ und „Woche“.',
            'Blättere mit den Pfeilen neben dem Zeitraum oder springe über „Dieser Monat“ zurück zum aktuellen Monat.',
        ],
        note: 'Die Spalten werden dadurch schmaler und die Einträge auf Kürzel zusammengefasst; gespeichert wird nichts. Für den Monat als Datei nimm „Exportieren/Drucken“.',
        prerequisites: [{ capability: 'staff.create' }],
    },

    /* ── Benutzer & Rollen ────────────────────────────────────────────────── */

    'auth.register_user': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Benutzer & Rollen}}.',
            'Klicke {{button:Neuer Benutzer}}.',
            'Fülle im Dialog „Neuen Benutzer anlegen“ Name, E-Mail, Passwort und Rolle aus.',
            'Klicke {{button:Erstellen}}.',
        ],
        note: 'Ein neues Passwort wird generiert und zusammen mit einem Verifizierungslink per E-Mail versendet.',
    },
    'auth.update_user': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Benutzer & Rollen}}.',
            'Klicke den Benutzer an, um den Dialog „Benutzer bearbeiten“ zu öffnen.',
            'Ändere die Felder und klicke {{button:Speichern}}.',
        ],
    },
    'auth.delete_user': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Benutzer & Rollen}}.',
            'Klicke in der Zeile des Benutzers auf das Papierkorb-Symbol und bestätige das Löschen.',
        ],
    },

    /* ── Verbünde ─────────────────────────────────────────────────────────── */

    'group.list': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} — links siehst du alle Dienst- und Rotationsverbünde.',
        ],
    },
    'group.edit': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}}.',
            'Wähle den Verbund und klicke {{button:Bearbeiten}}.',
            'Ändere die Angaben und speichere.',
        ],
    },
    'group.delete': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}}.',
            'Wähle den Verbund und klicke {{button:Löschen}}.',
        ],
    },
    'group.members_list': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Unter „Mandanten im Verbund“ siehst du die Mitglieder.',
        ],
    },
    'group.member_add': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Wähle unter „Mandanten im Verbund“ den Mandanten und klicke {{button:Mandant hinzufügen}}.',
        ],
    },
    'group.member_remove': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke in der Mitgliederzeile auf {{button:Entfernen}}.',
        ],
    },
    'group.shared_workplace_create': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke unter „Gemeinsame Dienste“ auf {{button:Dienst anlegen}}.',
        ],
        note: 'Der Dienst erscheint später im Cross-Department-Pool des Dienstplans.',
    },
    'group.shared_workplace_edit': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke in der Zeile des Dienstes auf {{button:Bearbeiten}}.',
        ],
    },
    'group.shared_workplace_delete': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke in der Zeile des Dienstes auf {{button:Löschen}}.',
        ],
    },
    'group.shared_workplace_qualifications': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke in der Zeile des Dienstes auf {{button:Qualifikationen}}, um die Pflicht-Qualifikationen festzulegen.',
        ],
    },
    'group.shared_workplace_timeslots': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Klicke in der Zeile des Dienstes auf {{button:Bearbeiten}} — es öffnet sich der Dialog „Gemeinsamen Dienst bearbeiten“.',
            'Aktiviere unter „Zeitfenster aktivieren“ die Zeitfenster und lege sie über {{button:Neu}} an.',
        ],
        note: 'Zeitfenster eines gemeinsamen Dienstes werden im Bearbeiten-Dialog gepflegt, nicht in einer eigenen Zeile.',
    },
    // No entry for group.shared_workplace_quotas: the quota endpoints have no
    // caller under src/, so there is no screen to walk the user to.
    'group.qualification_names': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Dienst-Verbund.',
            'Die Qualifikationsnamen des Verbunds stehen im Dialog „Pflicht-Qualifikationen“ ({{button:Qualifikationen}}).',
        ],
    },

    /* ── Rotation (Arbeitsplatzzeilen im Verbund) ─────────────────────────── */
    // The Verbund shell itself — anlegen, bearbeiten, löschen, auflisten,
    // Mandanten — is `group.*`: one button, one dialog, one list, whichever type
    // the card selects. Only the „Rotationen“ card inside a rotation group is
    // rotation-specific, and that is where the rotation entries below live.

    'rotation.workplace_list': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Rotationsverbund.',
            'Unter „Rotationen“ siehst du die Rotationsplätze.',
        ],
    },
    'rotation.workplace_create': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle links den Rotationsverbund.',
            'Klicke im Abschnitt „Rotationen“ auf {{button:Rotation anlegen}} — es öffnet sich der Dialog „Rotation anlegen“.',
            'Trage im Dialog „Rotation anlegen“ unter „Name“ den Namen der Arbeitsplatzzeile ein, zum Beispiel „Gyn 1“.',
            'Wähle unter „Station (Mandant)“, zu welcher Station die Rotation gehört, und entscheide über „Zeitfenster aktivieren“ und „Aktiv“.',
            'Klicke {{button:Speichern}}.',
        ],
        note: 'Das Stations-Feld bietet nur Mandanten mit Rolle „Station“ an und bleibt sonst auf „Keine Stations-Mandanten — zuerst hinzufügen“ stehen. Zeitfenster legst du erst nach dem Speichern an, über {{button:Zeitfenster}} in der Zeile.',
        prerequisites: [
            { capability: 'group.create' },
            { capability: 'group.member_add' },
        ],
    },
    'rotation.workplace_edit': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Rotationsverbund.',
            'Klicke in der Zeile der Rotation auf {{button:Bearbeiten}}.',
        ],
    },
    'rotation.workplace_delete': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Rotationsverbund.',
            'Klicke in der Zeile der Rotation auf {{button:Löschen}}.',
        ],
    },
    'rotation.workplace_timeslots': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Verbünde}} und wähle einen Rotationsverbund.',
            'Klicke in der Zeile der Rotation auf {{button:Zeitfenster}} — es öffnet sich der Dialog „Zeitfenster für …“.',
            'Klicke im Dialog auf {{button:Zeitfenster hinzufügen}}.',
        ],
    },

    /* ── Arbeitsplatz-Links ───────────────────────────────────────────────── */

    'workplace.links_list': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
        ],
    },
    'workplace.link_edit': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
            'Wähle die Verknüpfung und bearbeite sie.',
        ],
    },
    'workplace.link_delete': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
            'Wähle die Verknüpfung und lösche sie.',
        ],
    },
    'workplace.link_member_add': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
            'Klicke in der Verknüpfung auf {{button:Arbeitsplatz hinzufügen}}.',
            // The form and its submit button appear only after the add button
            // switched the row into input mode, so it is not on the page yet.
            'Wähle Mandant und Arbeitsplatz und klicke auf „Hinzufügen“.',
        ],
    },
    'workplace.link_member_remove': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
            'Wähle die Verknüpfung und entferne den Arbeitsplatz aus der Verknüpfung.',
        ],
    },
    'workplace.tenant_workplaces': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Arbeitsplatz-Links}}.',
            'Im Dialog der Verknüpfung wählst du den Mandanten und seinen Arbeitsplatz aus dem Dropdown.',
        ],
    },

    /* ── Datenbank, Logs, Einstellungen ───────────────────────────────────── */

    'admin.read_settings': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Einstellungen}}.',
        ],
    },
    'admin.rename_position': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke das Zahnrad {{icon:Settings}} in der Werkzeugleiste — der Dialog heißt „Konfiguration: Arbeitsplätze & Dienste“.',
            'Wähle oben den Tab des Dienstes, zum Beispiel „Dienste“, und klicke beim Eintrag auf das Zahnrad in der Zeile.',
            'Ändere das Feld „Bezeichnung“ und klicke auf „Speichern“.',
        ],
        note: 'Die neue Bezeichnung wird auf bestehende Dienste und Rotationen übertragen. Das Kürzel im Mitarbeiterplan änderst du im selben Dialog über das Feld „Kürzel“.',
    },
    'admin.database_stats': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}} — die Größen- und Nutzungsstatistik ist dort sichtbar.',
        ],
    },
    'admin.migration_status': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}} — der Migrationsstatus ist dort sichtbar.',
        ],
    },
    'admin.db_token_list': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}} — die gespeicherten DB-Tokens sind dort gelistet.',
        ],
    },
    'admin.db_token_update': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}}.',
            'Wähle das Token und bearbeite die Verbindungsdaten.',
        ],
    },
    'admin.db_token_delete': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}}.',
            'Wähle das Token und lösche es.',
        ],
    },
    'admin.db_token_activate': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}}.',
            'Wähle das Token und aktiviere es.',
        ],
    },
    'admin.db_token_test': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}}.',
            'Wähle das Token und teste die Verbindung.',
        ],
    },
    'admin.database_create': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Datenbank}}.',
            'Wähle das Token und lege die Datenbank dahinter an.',
        ],
    },
    'admin.view_logs': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Logs}}.',
        ],
    },
    'admin.resolve_log_names': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab {{tab:Logs}}.',
            'Öffne bei einem Eintrag „Details“ — der Block „Aufgelöst“ zeigt E-Mail und Namen statt der internen IDs.',
        ],
        note: 'Nur Super-Admins erhalten Namen; alle anderen sehen in den Details weiterhin die IDs.',
    },

    /* ── Team & Zertifikate ───────────────────────────────────────────────── */

    'staff.list': {
        steps: [
            'Öffne **Team**.',
            'Wähle den Tab {{tab:Mitarbeiterliste}}.',
        ],
    },
    'staff.link_central': {
        steps: [
            ...OPEN_EMPLOYEE,
            'Scrolle im Dialog zum Abschnitt **Zentrale Verknüpfung** und wähle im Dropdown den zentralen Mitarbeiter.',
            'Klicke unten im Dialog auf {{button:Speichern}}.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
            { text: 'In der Zentrale ist ein Mitarbeiter angelegt, dem du zuordnen kannst.' },
        ],
    },
    'staff.unlink_central': {
        steps: [
            ...OPEN_EMPLOYEE,
            'Scrolle im Dialog zum Abschnitt **Zentrale Verknüpfung** und klicke rechts daneben auf {{button:Trennen}}.',
            'Klicke unten im Dialog auf {{button:Speichern}} — erst damit ist die Verknüpfung wirklich gelöst.',
        ],
        note: '„Trennen“ leert nur das Feld; ohne Speichern bleibt die Verknüpfung bestehen.',
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'staff.link_central', text: 'Der Mitarbeiter ist bereits mit der Zentrale verknüpft — sonst gibt es nichts zu trennen.' },
        ],
    },
    'staff.central_employees': {
        steps: [
            ...OPEN_EMPLOYEE,
            'Scrolle im Dialog zum Abschnitt **Zentrale Verknüpfung** — das Dropdown durchsucht das zentrale Mitarbeiterverzeichnis.',
        ],
        prerequisites: [{ capability: 'staff.create' }],
    },
    // No entry for staff.notify and staff.send_email: the routes exist, but no
    // screen calls them — the only caller is the API client. A plausible click
    // path would be invented, which rule 2 forbids.
    'certificate.list': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Dort sind alle Nachweise des Mitarbeiters gelistet.',
        ],
        prerequisites: [{ capability: 'staff.create' }],
    },
    'certificate.download': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Klicke beim Zertifikat auf das Augen-Symbol mit dem Titel „Anzeigen“ und lade die Datei im Dialog herunter.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'certificate.upload', text: 'Für den Mitarbeiter ist bereits ein Zertifikat hochgeladen.' },
        ],
    },
    'certificate.delete': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Klicke beim Zertifikat auf das Papierkorb-Symbol und bestätige im Dialog „Zertifikat löschen?“ mit „Löschen“.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'certificate.upload', text: 'Für den Mitarbeiter ist bereits ein Zertifikat hochgeladen.' },
        ],
    },
    'certificate.update': {
        steps: [
            ...IN_EMPLOYEE_CERTIFICATES,
            'Klicke beim Zertifikat das Kalender-Symbol mit dem Titel „Daten bearbeiten“.',
            'Passe Ausstellungsdatum, Ablaufdatum oder Notiz an und klicke auf {{button:Speichern}}.',
        ],
        prerequisites: [
            { capability: 'staff.create' },
            { capability: 'certificate.upload', text: 'Für den Mitarbeiter ist bereits ein Zertifikat hochgeladen.' },
        ],
    },
    'certificate.expiring': {
        steps: [
            'Öffne **Team**.',
            'Wähle den Tab {{tab:Qualifikationen}} — eine Zelle mit gelbem Warndreieck heißt: Nachweis fehlt oder ist abgelaufen.',
            // The icon and its menu label belong to the same step: the gate checks
            // that the quoted phrase occurs where <Pencil> is rendered, and the
            // expiry badge lives in another component.
            'Für das genaue Datum: zurück zum Tab {{tab:Mitarbeiterliste}} und in der Karte des Mitarbeiters auf das Menü mit den drei Punkten, dann auf den Eintrag „Bearbeiten“ mit dem Stift {{icon:Pencil}} — es öffnet sich der Dialog „Teammitglied bearbeiten“, in dem im Abschnitt **Zertifikate** je Nachweis ein Badge wie „Läuft in 30 Tagen ab“ steht.',
        ],
    },

    /* ── Abwesenheiten ────────────────────────────────────────────────────── */

    'absence.approve': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Klicke den Tag mit dem offenen Antrag an — es öffnet sich der Dialog „Antrag bearbeiten“.',
            'Klicke dort auf „Genehmigen“ (trägt die Abwesenheit ein) oder „Ablehnen“.',
        ],
        note: 'Der Tag bleibt ohne offenen Antrag normal klickbar — dort wird eine Abwesenheit eingetragen, statt einen Antrag zu entscheiden.',
        prerequisites: [
            { text: 'Für den Tag liegt ein offener Abwesenheitsantrag vor.' },
        ],
    },
    'vacation.read_central_entitlement': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Der Jahresurlaubsanspruch steht unter dem Kalender im Urlaubskonto.',
        ],
    },
    'vacation.read_entitlement': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Der Schichturlaubsanspruch steht unter dem Kalender im Schichturlaub-Kasten.',
        ],
    },
    'vacation.remove_shift_day': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle oben rechts in der Umschaltung „Einzelansicht“ und wähle die Person im Dropdown „Person auswählen“.',
            'Wähle in der Status-Reihe „Schichturlaub“ und klicke den markierten Tag erneut an.',
            'Bei vergangenen Tagen fragt ein Bestätigungsdialog „Schichturlaub-Markierung entfernen?“ nach — bestätige ihn.',
        ],
        note: 'Der Tag bleibt als Urlaub stehen; nur die Schichturlaub-Markierung fällt weg.',
    },
    'vacation.central_absences': {
        steps: [
            'Öffne **Abwesenheiten** — zentrale (Tisoware-)Abwesenheiten erscheinen im Plan mit Kennzeichnung.',
        ],
    },
    'vacation.tisoware_refresh': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Klicke in der Kopfzeile auf {{button:Tisoware-Import}}.',
            'Im Dialog wähle die Mitarbeiter und den Zeitraum: „Ganzes Jahr“, „Aktueller Monat“ oder „Eigener Zeitraum“.',
            'Klicke auf „Import starten“.',
        ],
        note: 'Das holt die zentralen Abwesenheiten sofort, statt auf den nächtlichen Lauf zu warten. Ist der Import für den Mandanten abgeschaltet (Adminbereich, Tab „Einstellungen“, Schalter „Abwesenheiten-Import (Tisoware)“), wird nichts geladen. Der Wechsel auf „Einzelansicht“ lädt weiterhin automatisch die gewählte Person.',
    },
    'absence.conflict_scan': {
        steps: [
            'Nach der Anmeldung erscheint bei Konflikten das Fenster **Konfliktauflösung**, das alle Fälle zentraler Abwesenheit trotz Einteilung auflistet.',
        ],
    },
    'absence.conflict_acknowledge': {
        steps: [
            'Im Fenster **Konfliktauflösung** klicke „Beibehalten“, um die Einteilung trotz zentraler Abwesenheit zu behalten.',
        ],
        note: 'Das Beibehalten wird serverseitig bestätigt und taucht nicht erneut auf.',
    },

    /* ── Wunschkiste (Verbund) ────────────────────────────────────────────── */

    'group.central_wishes_create': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle einen Verbunddienst-Tab.',
            'Wähle den Wunschtyp und klicke den gewünschten Tag.',
        ],
        note: 'Verbund-Wünsche werden zentral gespeichert und stehen allen Mandanten des Verbunds zur Verfügung.',
    },
    'group.central_wishes_approve': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Mitarbeiter und klicke den Verbund-Wunsch an.',
            'Setze im Dialog den Status auf „Genehmigt“ oder „Abgelehnt“ und speichere.',
        ],
    },
    'group.central_wishes_list': {
        steps: [
            'Öffne **Wunschkiste** — Verbund-Wünsche erscheinen in den Verbunddienst-Tabs.',
        ],
    },
    'group.central_wish_delete': {
        steps: [
            'Öffne **Wunschkiste**.',
            'Wähle den Verbund-Wunsch und lösche ihn.',
        ],
    },

    /* ── Dienstbesetzung (Verbund) ────────────────────────────────────────── */

    'group.visible_shifts': {
        steps: [
            'Öffne **Dienstbesetzung** — Verbund-Dienste erscheinen als eigene Spalten.',
        ],
    },
    'group.schedule': {
        steps: [
            'Öffne **Dienstbesetzung** — die geteilten Dienste des Verbunds sind dort sichtbar.',
        ],
        prerequisites: [
            { capability: 'group.create' },
        ],
    },
    'group.central_absences': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke einen Verbund-Dienst an.',
            'Im Dialog „Pool-Dienst bearbeiten“ fehlen Mitarbeiter, die in einem anderen Mandanten des Verbunds an diesem Tag abwesend sind.',
        ],
        note: 'So bleibt eine Abwesenheit aus Mandant A sichtbar, wenn du in Mandant B einen Pool-Dienst besetzt.',
    },
    'group.eligible_staff': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke einen Verbund-Dienst an.',
            'Die Mitarbeiterauswahl im Dialog „Pool-Dienst bearbeiten“ zeigt nur Personen, deren Qualifikationen den gemeinsamen Arbeitsplatz erfüllen.',
        ],
        note: 'Wer an dem Tag abwesend oder bereits eingeteilt ist, fehlt zusätzlich in der Liste.',
    },
    'group.pool_shift_create': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Fahre in der gewünschten Zelle über die Dienstliste — rechts erscheint ein gestricheltes Plus.',
            'Klicke dieses Plus, wähle im Dialog „Pool-Dienst bearbeiten“ Person und Zeitfenster und speichere.',
        ],
        prerequisites: [
            { capability: 'group.shared_workplace_create' },
        ],
    },
    'group.pool_shift_edit': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke eine Verbund-Zelle an.',
            'Ändere im Dialog „Pool-Dienst bearbeiten“ den Dienst und speichere.',
        ],
    },
    'group.pool_shift_delete': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke die Verbund-Zelle an.',
            'Lösche den Pool-Dienst im Dialog.',
        ],
    },

    /* ── Wochenplan (Springer-Bedarf) ─────────────────────────────────────── */

    'rotation.demand_create': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke auf die Zelle des Rotationsplatzes.',
            'Klicke im Dialog auf {{button:Bedarf anmelden}} und bestätige.',
        ],
        prerequisites: [
            { capability: 'group.create' },
        ],
    },
    'rotation.demand_cancel': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke auf die Zelle mit bestehendem Bedarf.',
            'Klicke im Dialog auf {{button:Bedarf zurückziehen}}.',
        ],
    },
    'rotation.demand_list': {
        steps: [
            'Öffne **Wochenplan** — bestehende Bedarfsanmeldungen erscheinen an den Rotationszellen.',
        ],
    },
    'rotation.visible': {
        steps: [
            'Öffne **Wochenplan** — Rotationsplätze und Springer-Einsätze des Verbunds erscheinen in den Rotationsspalten.',
        ],
    },
    // No entry for rotation.assignment_release: the release route exists, but
    // nothing under src/ calls it — RotationAssignmentDialog offers edit and
    // delete only. "Öffne den Springer-Einsatz und melde ihn frei" described a
    // control that is not there.
    'holiday.list': {
        steps: [
            'Öffne **Wochenplan** — Feiertage und Schulferien erscheinen automatisch als markierte Tage.',
        ],
    },
    'workplace.visible_links': {
        steps: [
            'Öffne **Wochenplan** — die Besetzung verknüpfter Partner-Arbeitsplätze erscheint in den Partner-Spalten.',
        ],
    },

    /* ── Dashboard & Konto ────────────────────────────────────────────────── */

    'absence_request.list': {
        steps: [
            'Öffne **Mein Dashboard**.',
            'Unter den Abwesenheitsanträgen siehst du die Anträge des Mandanten.',
        ],
    },
    'absence_request.mark_viewed': {
        steps: [
            'Öffne **Mein Dashboard**.',
            'Klicke den Antrag an, um ihn als gesehen zu markieren.',
        ],
    },
    'dashboard.wish_decision': {
        steps: [
            'Öffne **Mein Dashboard** und scrolle zu **Meine Aufgaben**.',
            'Klicke beim Wunsch auf {{button:Eintragen}}, {{button:Merken}} oder {{button:Ablehnen}}.',
            'Für alle Wünsche einer Person nutzt du am Kartenkopf {{button:Alle eintragen}} bzw. {{button:Alle ablehnen}} — daneben steht „Alle merken“.',
        ],
        note: '„Eintragen“ gibt es nur bei positiven Wünschen — ein Vermeidungswunsch landet nicht im Plan, dafür gibt es „Merken“ und „Ablehnen“. „Alle merken“ nimmt die Wünsche aus den Aufgaben, ohne sie zu genehmigen. Bei einer Storno-Anfrage heißen die Knöpfe „OK“ und „Behalten“; die drei Sammel-Aktionen lassen Storno-Anfragen außen vor.',
    },
    'dashboard.wish_delete': {
        steps: [
            'Öffne **Mein Dashboard** und scrolle zu **Meine Aufgaben**.',
            'Klicke beim Wunsch auf den Knopf mit dem Tooltip „Ohne Benachrichtigung löschen“ und bestätige die Rückfrage.',
        ],
        note: 'Der Wunsch verschwindet, ohne dass die Person eine Nachricht bekommt. „OK“ bei einer Storno-Anfrage macht dasselbe.',
    },
    'dashboard.notifications_ack': {
        steps: [
            'Öffne **Mein Dashboard** und scrolle zu **Planänderungen**.',
            'Klicke bei einer Änderung auf den Haken — oder oben auf {{button:Alles abhaken}}.',
        ],
    },
    'dashboard.email_alerts': {
        steps: [
            'Öffne **Mein Dashboard**.',
            'Schalte oben rechts den Schalter „E-Mail Alerts“ um.',
        ],
        note: 'Der Schalter ist ausgegraut, solange in den Stammdaten keine E-Mail-Adresse hinterlegt ist.',
        prerequisites: [
            { capability: 'staff.update' },
        ],
    },
    'auth.view_profile': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Persönliche Daten“.',
        ],
    },
    'auth.update_profile': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Persönliche Daten“ und ändere die Angaben.',
        ],
    },
    'auth.read_personal_data': {
        steps: [
            'Klicke oben rechts auf deinen Namen.',
            'Wähle „Persönliche Daten“ — dort kannst du deine gespeicherten Daten einsehen.',
        ],
    },
    'auth.trusted_devices': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Vertraute Geräte}}.',
        ],
    },
    'auth.remove_trusted_device': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Vertraute Geräte}}.',
            'Klicke beim Gerät auf {{button:Gerät entfernen}}.',
        ],
    },
    // No entry for auth.disable_2fa: `api.disableTwoFactor` has no caller under
    // src/ — the account menu offers enrolment, not removal. The server also
    // refuses it for super-admins, so there is no screen to describe.
    'push.config': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Benachrichtigungen}} — dort steht der Push-Status.',
        ],
    },
    'push.subscribe': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Benachrichtigungen}}.',
            'Aktiviere im Dialog „Push auf diesem Gerät“.',
        ],
    },
    'push.unsubscribe': {
        steps: [
            'Klicke oben rechts auf deinen Namen — das Menü klappt auf.',
            'Wähle darin „Einstellungen“ — der Dialog **Einstellungen** öffnet sich.',
            'Klicke im Dialog auf {{button:Benachrichtigungen}}.',
            'Deaktiviere im Dialog „Push auf diesem Gerät“.',
        ],
    },

    /* ── Springer-Einteilung (Rotation) ───────────────────────────────────── */

    'rotation.assignment_create': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke die Zelle des Rotationsplatzes an und öffne den Dialog „Springer einteilen“.',
            'Wähle den Mitarbeiter und klicke {{button:Speichern}}.',
        ],
        note: 'Besteht ein offener Bedarf, wird er bei der Einteilung automatisch erfüllt.',
        prerequisites: [
            { capability: 'group.create' },
            { capability: 'staff.create' },
        ],
    },
    'rotation.assignment_edit': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke die bestehende Springer-Einteilung an.',
            'Ändere im Dialog „Springer-Einteilung bearbeiten“ Zeitfenster oder Notiz und klicke {{button:Speichern}}.',
        ],
    },
    'rotation.assignment_delete': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke die bestehende Springer-Einteilung an.',
            'Klicke im Dialog auf {{button:Löschen}}.',
        ],
    },

    /* ── Appearance ─────────────────────────────────────────────────────── */

    'theme.select': {
        steps: [
            'Für hell/dunkel: klicke oben rechts in der Kopfzeile auf den Sonne/Mond-Knopf {{icon:Sun}} links neben dem Konto-Menü — er öffnet das Menü „Design“.',
            'Wähle im Menü „Design“ zwischen „Hell“, „Dunkel“ und „System“; im hellen Modus stellst du unter „Helligkeit (Tag)“ zusätzlich „Normal“, „Gedämpft“ oder „Sehr gedämpft“ ein.',
            'Für eine andere Farbwelt: klicke in der Seitenleiste unten auf „Design wählen“ und wähle im Dialog „Design auswählen“ ein Design aus der Liste.',
            'Klicke {{button:Speichern}}.',
        ],
        note: 'Der Sonne/Mond-Knopf merkt sich die Wahl in diesem Browser; das Design im Dialog hängt am Konto und gilt nach der Anmeldung auf jedem Gerät. Im dunklen Modus bleibt die Helligkeitsliste sichtbar, ist aber inaktiv.',
    },

    /* ── Statistics ─────────────────────────────────────────────────────── */

    'statistics.absence_history': {
        steps: [
            'Öffne **Statistik** und wähle den Tab {{tab:Fehlzeiten}}.',
            'Klicke in der Tabelle auf den Namen eines Mitarbeiters — sein Tooltip heißt „5-Jahres-Verlauf anzeigen“.',
            'Im Dialog siehst du den Monatsverlauf der letzten fünf Jahre mit den Serien „Krank“ und „Dienstreise“ sowie je einer Trendlinie.',
        ],
        note: 'Krank zählt nur Arbeitstage, Dienstreise alle Kalendertage. Die Linien zeigen den Verlauf, die gestrichelte Linie den Durchschnitt der letzten fünf Jahre.',
    },

    /* ── Plan annotations ───────────────────────────────────────────────── */

    'shift.marker': {
        steps: [
            'Öffne **Wochenplan**.',
            'Rechtsklick auf den Dienst-Chip, den du markieren willst.',
            'Wähle im Menü ein Emoji, zum Beispiel „Krank“ oder „Fortbildung“.',
        ],
        note: 'Der Marker hängt am Eintrag selbst und verschwindet mit ihm. „Kein Marker“ im selben Menü entfernt ihn wieder. Die Emoji-Reihe hat bewusst keine feste Bedeutung — die Palette ist die eigene Sprache der Planung. In **Mitarbeiterplan** und **Dienstbesetzung** funktioniert derselbe Rechtsklick.',
        prerequisites: [
            { capability: 'shift.assign', text: 'Im Plan steht ein Dienst-Chip, den du markieren kannst.' },
        ],
    },
    'schedule.planner_note': {
        steps: [
            'Öffne **Wochenplan** (oder **Mitarbeiterplan** bzw. **Dienstbesetzung**).',
            'Rechtsklick auf den Dienst-Chip und wähle im Menü „Vermerk hinzufügen…“.',
            'Im Dialog „Vermerk“ trage den Text ein und klicke {{button:Speichern}}.',
        ],
        note: 'Ein Vermerk gehört zu Mitarbeiter und Tag, nicht zu einem Eintrag: er steht deshalb in allen drei Planansichten. Im **Mitarbeiterplan** führt auch das Plus einer leeren Zelle über „Vermerk hinzufügen…“ zum selben Dialog. Der Text erscheint nur beim Überfahren, nicht als Chip.',
    },
    'schedule.highlight_employee': {
        steps: [
            'Öffne **Wochenplan**.',
            'Doppelklicke auf den Namen eines Mitarbeiters in der Seitenleiste oder in der Zeilenüberschrift.',
            'Seine Chips bekommen einen roten Rand; ein zweiter Doppelklick hebt die Markierung wieder auf.',
        ],
        note: 'Die Markierung gilt nur für dich und verschwindet beim Neuladen der Seite.',
    },
};
