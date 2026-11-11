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
            'Klicke in der Werkzeugleiste auf **Auto-Fill**.',
            'Wähle im Menü „Vorschläge generieren“, ob alle Kategorien oder nur eine gefüllt werden sollen.',
        ],
        note: 'Es wird nichts gespeichert, bevor du die Vorschläge übernimmst.',
    },
    'schedule.preview_confirm': {
        steps: [
            'Lass dir über **Auto-Fill** Vorschläge generieren.',
            'In der Leiste erscheint die Anzahl der Vorschläge.',
            'Klicke {{button:Alle übernehmen}} oder {{button:Verwerfen}}.',
        ],
        note: 'Solange die Vorschau läuft, sind Ansichtswechsel und weitere Planung gesperrt.',
    },
    'schedule.undo': {
        steps: [
            'Öffne **Wochenplan**.',
            'Klicke den Pfeil nach links in der Werkzeugleiste — oder drücke Strg+Z.',
        ],
        note: 'Rückgängig gilt nur für die laufende Sitzung; nach dem Neuladen ist der Verlauf leer.',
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
        note: 'Eine Info erscheint als blaues „i“ und blockiert nichts.',
    },
    'schedule.clear_day': {
        steps: [
            'Öffne **Wochenplan**.',
            'Fahre über die Tageszelle, bis das Papierkorb-Symbol erscheint.',
            'Klicke es an — es leert diesen Tag in dieser Zeile.',
        ],
        note: 'Der Tag wird in der aktuellen Zeile geleert, nicht im ganzen Plan.',
    },
    'schedule.clear_row': {
        steps: [
            'Öffne **Wochenplan**.',
            'Fahre über den Zeilenkopf, bis das Papierkorb-Symbol erscheint.',
            'Klicke es an — es leert die ganze Zeile im sichtbaren Zeitraum.',
        ],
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
            'Öffne das Menü „Ansicht anpassen“ in der Werkzeugleiste.',
            'Wähle unter „Zeitkonten-Information“ zwischen „Aus“, „Genaue Zeit“ und „Zeitfenster“.',
        ],
        note: 'Die Einstellung gilt nur für deinen Browser, nicht für das ganze Team.',
    },
    'schedule.colors': {
        steps: [
            'Öffne **Wochenplan**.',
            // A symbol-only button: no visible text, the name lives in its
            // title. The icon is what the user actually has to spot.
            'Klicke in der Werkzeugleiste auf das Paletten-Symbol {{icon:Palette}} („Farben anpassen“).',
            'Wähle oben den Bereich — {{tab:Funktionen}}, {{tab:Arbeitsplätze}}, {{tab:Rotationen}}, {{tab:Abwesenheiten}} oder {{tab:Bereiche}}.',
            'Wähle für jeden Eintrag eine Farbe. Die Änderung wird sofort gespeichert.',
        ],
        note: 'Die Farben gelten für den ganzen Mandanten — alle sehen den Plan so. Zurücksetzen stellt die Standardfarbe je Eintrag wieder her.',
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
    'auth.logout': {
        steps: [
            'Klicke unten in der Seitenleiste auf „Abmelden“.',
        ],
    },
    'auth.change_password': {
        steps: [
            'Klicke oben rechts auf deinen Namen.',
            'Wähle „Passwort ändern“.',
            'Gib das aktuelle und das neue Passwort ein und speichere.',
        ],
    },
    'auth.setup_2fa': {
        steps: [
            'Klicke oben rechts auf deinen Namen.',
            'Wähle „Zwei-Faktor einrichten“.',
            'Folge der Einrichtung und bestätige den E-Mail-Code.',
        ],
        note: 'Nach der Einrichtung verlangt jede Anmeldung einen zusätzlichen Code.',
    },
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

    /* ── Certificates ─────────────────────────────────────────────────────── */

    'certificate.analyze': {
        steps: [
            'Öffne **Team**.',
            'Öffne den Mitarbeiter und scrolle zu **Zertifikate**.',
            'Lade das Zertifikat hoch; die Laufzeit wird automatisch erkannt.',
        ],
    },
    'certificate.remind': {
        steps: [
            'Öffne **Team**.',
            'Öffne den Bereich **Zertifikate**.',
            'Sende die Erinnerungen für bald ablaufende Zertifikate.',
        ],
        note: 'Ohne konfigurierten Mailversand antwortet der Server mit einem Fehler.',
    },

    /* ── Vacation ─────────────────────────────────────────────────────────── */

    'vacation.carry_over': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle den Mitarbeiter und das Jahr.',
            'Übertrage den Resturlaub in das Folgejahr.',
        ],
        note: 'Übertragener Schichturlaub verfällt am 31.03. des Folgejahres.',
    },
    'vacation.record_shift_days': {
        steps: [
            'Öffne **Abwesenheiten**.',
            'Wähle den Mitarbeiter und klicke den Tag an.',
            'Markiere ihn als „Schichturlaub“.',
        ],
        note: 'Schichturlaub verbraucht den Schichturlaubs-Anspruch statt der normalen Urlaubstage.',
    },

    /* ── Verbünde & Arbeitsplatz-Links ────────────────────────────────────── */

    'group.create': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Verbünde“.',
            'Lege einen neuen Verbund mit Name, Arbeitsplätzen und Mitgliedern an.',
        ],
    },
    'group.assign_pool_shift': {
        steps: [
            'Öffne **Dienstbesetzung**.',
            'Klicke eine Zelle in einer Gruppen-Spalte an.',
            'Wähle den Mitarbeiter im Dialog und speichere.',
        ],
        note: 'Der Dienst gilt verbundweit; es wird geprüft, ob die Person abwesend ist oder Konflikte entstehen.',
    },
    'workplace.link': {
        steps: [
            'Öffne **Adminbereich**.',
            'Wähle den Tab „Arbeitsplatz-Links“.',
            'Verknüpfe Arbeitsplätze zweier Mandanten miteinander.',
        ],
    },
    'staff.unlink_central': {
        steps: [
            'Öffne **Team**.',
            'Öffne den Mitarbeiter.',
            'Hebe die zentrale Verknüpfung auf.',
        ],
    },
    'schedule.export_staff_plan': {
        steps: [
            'Öffne **Mitarbeiterplan**.',
            'Öffne das Menü „Exportieren/Drucken“.',
            'Wähle Zeitraum und Format und starte den Export.',
        ],
    },
};
