# Feature: Wunschliste (WishList)

---

## Funktionsumfang

- Mitarbeiter können **Dienstwünsche** für bestimmte Tage eintragen
- Wünsche können sein: bestimmter Dienst gewünscht, frei gewünscht, Urlaub gewünscht
- **Jahresübersicht** je Mitarbeiter (Kalenderansicht)
- **Monatsübersicht** aller Mitarbeitenden
- **Genehmigung/Ablehnung** durch Administratoren
- **E-Mail-Erinnerungen** vor Deadline automatisch versandt
- **Wunscherfüllungs-Statistik** (in Statistics-Feature auswertbar)
- **Feiertags- und Schulferienanzeige** im Kalender
- **Tabs je Dienst-Kategorie** (Dienste, Sonstiges etc.)
- **Per-Mitarbeiter-Filter**: Nicht-Admins sehen nur eigene Wünsche

---

## Stundenübersicht (optional)

In der Wunschkiste lässt sich eine Stundenübersicht einblenden. Standard: **aus**.
Das Zahnrad/„Stunden"-Popover sitzt in **beiden** Ansichten an derselben Stelle:

- **Jahresansicht (Einzel)** → Jahreswerte kompakt im Kopfbereich, und **an jedem
  Monat** die Monatssumme; bei aktivem Wochen-Zeitraum zusätzlich je Kalenderwoche
  eine schmale Spalte links neben der Woche (`KW 23 (35h)`).
- **Monatsübersicht (Alle)** → Fußzeile unter den Tageszeilen, für den
  gewählten Monat und/oder die Kalenderwochen.

Darstellung als farbige Segmente direkt an Monat bzw. Kalenderwoche:

```
Juni (95h+15h)     ← Monat: 95 h geleistet, 15 h geplant/gewünscht
KW 23  35h         ← Woche: ohne Klammern, ist über Soll mit Trennlinie
       ───
       40h
KW 24   0h         ← noch nichts geplant, Soll trotzdem sichtbar
       ───
       40h
KW 26  +15h        ← ohne Soll: noch nichts geleistet, nur offen
```

Farben (identisch in Jahres- und Monatsansicht):

| Kennzahl | Farbe |
|----------|-------|
| Geleistet | grau (`text-slate-500`) |
| Geplant | dunkelgrün (`text-emerald-700`) |
| Gewünscht | hellgrün (`text-emerald-400`) |
| Wochenenden | grau (`text-slate-400`) |
| Soll (Vertrag) | indigo (`text-indigo-600`) |

Ein Klick auf das Zahnrad zeigt:

| Option | Werte |
|--------|-------|
| Stunden anzeigen | aus / an (Standard: aus) |
| Zeitraum | Pro Woche · Pro Monat · Woche und Monat (nur Monatsübersicht) |
| Kennzahlen | Geleistet · Geplant · Gewünscht · Wochenenden · Soll |

Bedeutung der Kennzahlen (je Mitarbeiter):

| Kennzahl | Definition |
|----------|------------|
| Geleistet | Summe der Schichtdauern **vor heute** |
| Geplant | Summe der Schichtdauern **ab heute** |
| Gewünscht | Summe der Zeitfenster **offener** Dienstwünsche, die noch keine Schicht am Tag haben |
| Wochenenden | Anzahl der Wochenendtage im Zeitraum mit Schicht |
| Soll | Vertragliche Wochenstunden, anteilig auf den Zeitraum umgerechnet (`Wochenstunden × Tage / 7`) |

- Die Dauer einer Schicht ist ihr eigenes Zeitfenster (individuell angepasst),
  sonst das Zeitfenster ihres Timeslots, sonst das Standard-Zeitfenster des
  Arbeitsplatzes; ein Nacht-Dienst wird als Folgetag gerechnet.
- Wochen werden auf die Monatsgrenzen gekürzt, damit Wochensummen den
  Monatswert ergeben.
- Die Kurzform `(95h+15h)` zeigt **geleistet + offen**, wobei „offen" die
  aktivierten Kennzahlen *Geplant* und *Gewünscht* summiert. Ist eine Seite 0,
  wird sie weggelassen (`(35h)` bzw. `(+15h)`); die Kennzahl *Wochenenden*
  hängt als `2 WE` an. Jede Kennzahl ist eigenständig eingefärbt.
- Ist *Soll* aktiv, steht es als Nenner direkt hinter den geplanten/geleisteten
  Stunden (ist/soll, z. B. `(28h/40h)` oder `(20h+8h/40h)`). Ohne
  gearbeitete/geplante Stunden wird die Zahl `0h` ausgeschrieben. Gewünschte
  Stunden folgen dahinter als `+5h`.
- In der schmalen Wochen-Spalte der Jahresansicht wird das Verhältnis
  **gestapelt** dargestellt — Zähler über einer Trennlinie, Nenner darunter
  (`35h` / `40h`) — und ohne Klammern, damit nichts umbricht.
- Ein Wunsch für einen Tag, der schon eine Schicht hat, wird **nicht** zusätzlich
  gezählt (sonst Doppelzählung desselben Tages).
- Die Wochenstunden der Kennzahl *Soll* werden wie in der Dienstplanung aufgelöst (lokales Ziel, zentrale Vertragsstunden, Arbeitszeitmodell, skaliert mit FTE). Gibt es keine belastbare Quelle, bleibt das Feld leer („–") statt einen 38,5-h-Standardwert zu erfinden.
- Der Soll-Wert eines Zeitraums ist `Wochenstunden × Tage / 7`; so ergeben auch die auf Monatsgrenzen gekürzten Wochen in Summe das Monats-Soll.
- Kein Abzug von Pausen; die Zahl entspricht der geplanten Anwesenheit.

Berechnung: `src/components/wishlist/wishlistHours.ts` (rein, ohne UI).
Persistenz: `app_users.wish_hours_display` (JSON) über `PATCH /api/auth/me`.

---

## Implementierung

### Relevante Dateien

| Datei | Funktion |
|---|---|
| `src/pages/WishList.jsx` | Hauptseite: State, Datenabfragen, Layout |
| `src/components/wishlist/WishYearView.jsx` | Jahreskalender-Darstellung |
| `src/components/wishlist/WishMonthOverview.jsx` | Monatsübersicht aller Mitarbeitenden |
| `src/components/wishlist/WishRequestDialog.jsx` | Dialog zum Eintragen/Bearbeiten eines Wunsches |
| `src/components/wishlist/wishlistHours.ts` | Reine Berechnung der Stundenübersicht (geleistet/geplant/gewünscht/Wochenenden/Soll) |
| `src/components/wishlist/HoursSegments.tsx` | Farbige Darstellung einer Zeitraumsumme (grau/hellgrün/dunkelgrün) |
| `src/components/wishlist/useWishlistHoursSettings.ts` | Gemeinsame Einstellung (Laden/Speichern) für beide Ansichten |
| `src/components/wishlist/WishHoursSettingsPopover.tsx` | Zahnrad/„Stunden"-Popover (an/aus, Zeitraum, Kennzahlen) |
| `src/components/wishlist/WishReminderStatus.jsx` | Anzeige Erinnerungs-Status |
| `src/components/useHolidays.jsx` | Feiertags-Hook (shared mit Vacation, Schedule) |
| `src/components/settings/TeamRoleSettings.jsx` | Rollen-Prioritäten (für Sortierung) |
| `server/utils/wishReminder.js` | Automatische Erinnerungs-E-Mails |
| `server/routes/schedule.js` | Wunsch-bezogene API-Endpunkte |

### Datenbankentitäten

| Tabelle | Verwendung |
|---|---|
| `wish_requests` | Alle Wünsche (doctor_id, date, wish_type, status) |
| `doctors` | Mitarbeiterliste für Auswahl und Sortierung |
| `workplaces` | Dienst-Kategorien für Tabs |
| `system_settings` | Konfiguration (z.B. Wish-Deadline) |

### Komponenten-Hierachie

```
WishList.jsx (State-Container)
├── Tabs (je Dienst-Kategorie aus workplaces)
│   ├── WishYearView  ← viewMode='year'  (default)
│   │   └── Kalender-Grid (12 Monate × 31 Tage)
│   │       └── Klick → WishRequestDialog
│   └── WishMonthOverview ← viewMode='month'
│       └── Tabelle (Mitarbeitende × Tage)
└── WishRequestDialog (Popup)
    ├── Wunsch-Typ auswählen
    ├── Dienst wählen (optional)
    ├── Notiz hinzufügen
    └── Speichern → wish_requests.create/update
```

### Wunsch-Status-Flow

```
┌─────────┐    Admin genehmigt    ┌──────────┐
│ pending │ ─────────────────────>│ approved │
└─────────┘                       └──────────┘
     │          Admin ablehnt     ┌──────────┐
     └─────────────────────────> │ rejected │
                                  └──────────┘
```

### Automatische Erinnerungs-E-Mails

`server/utils/wishReminder.js` wird regelmäßig via `setInterval` im Backend aufgerufen:

```javascript
// server/index.js
setInterval(() => checkAndSendWishReminders(), 24 * 60 * 60 * 1000); // täglich
```

Die Funktion prüft, ob Wunsch-Deadlines bald ablaufen, und versendet über Nodemailer E-Mails an Mitarbeitende ohne eingetragene Wünsche.

---

## Erweiterungen entwickeln

### Neuen Wunsch-Typ hinzufügen

In `WishRequestDialog.jsx` die `WISH_TYPES`-Liste erweitern:

```jsx
const WISH_TYPES = [
  { value: 'Dienst', label: 'Dienst gewünscht' },
  { value: 'Frei', label: 'Frei gewünscht' },
  { value: 'Urlaub', label: 'Urlaub' },
  { value: 'HomeOffice', label: 'Home Office' }, // NEU
];
```

### Wunsch-Priorisierung ergänzen

Die `wish_requests`-Tabelle um ein `priority`-Feld erweitern (Migration), dann in der UI und im Statistik-Report nutzen.

---

## Test-Szenarien

### T-WISH-01: Wunsch eintragen (Benutzer)

```
Voraussetzung: Login als normaler Benutzer mit verknüpftem Mitarbeiter
Aktion: Auf ein Datum in der Jahresansicht klicken
Erwartet:
  - WishRequestDialog öffnet sich
  - Nach Ausfüllen + Speichern: wish_request in DB (status='pending')
  - Datum im Kalender visuell markiert
```

### T-WISH-02: Wunsch genehmigen (Admin)

```
Voraussetzung: Mindestens 1 Wunsch im Status 'pending'
Aktion: Admin klickt auf Wunsch → "Genehmigen"
Erwartet:
  - Status ändert sich auf 'approved'
  - Farbe/Icon in Kalender ändert sich
```

### Statuswerte

| Status | Bedeutung | Wirkung |
|---|---|---|
| `pending` | eingereicht, noch nicht entschieden | steht in der Aufgabenliste des Dashboards |
| `noted` | für die Planung vorgemerkt | verschwindet aus dem Dashboard, bleibt im Kalender und im Wochenplan sichtbar; der Mitarbeiter erhält eine entsprechende Meldung |
| `approved` | genehmigt | bei Dienstwünschen wird der Dienst am Tag eingetragen |
| `rejected` | abgelehnt | bleibt im Kalender sichtbar: Tageszahl durchgestrichen, rotes ✕ in der Ecke, Tooltip nennt den Grund. Ein offener oder genehmigter Wunsch desselben Tages hat Vorrang |
| `cancellation_requested` | Storno eines genehmigten Wunsches angefragt | steht erneut in der Aufgabenliste |

Negative Wünsche (`avoid_service`, `no_service`) kennen kein „eintragen“ — sie
können nur vorgemerkt oder abgelehnt werden, weil sich daraus kein Dienst
erzeugen lässt.

### Sammel-Entscheidungen pro Mitarbeiter

Die Aufgabenliste gruppiert die offenen Wünsche je Mitarbeiter. Neben den
Einzel-Buttons bietet jede Karte drei Aktionen für die ganze Gruppe:

| Aktion | Umfang | Wirkung |
|---|---|---|
| **Alle eintragen** | nur positive Wünsche | schreibt je Tag einen Dienst (`approved`) |
| **Alle merken** | alle entscheidbaren Wünsche, auch negative | `noted`: raus aus den Aufgaben, sichtbar im Plan |
| **Alle ablehnen** | alle entscheidbaren Wünsche | `rejected` |

Storno-Anfragen (`cancellation_requested`) bleiben bei allen drei Aktionen
außen vor — sie haben eigene Buttons („Stornieren“/„Behalten“), weil eine
Sammel-Aktion ihre Sonderbedeutung nicht abbilden kann.

### Entschieden wird mit gezielten Refreshes

Jede Entscheidung im Dashboard schreibt **ein** `WishRequest.update` und
invalidiert danach nur die betroffenen Listen (`allPendingWishes`, `wishes`;
`shifts` ausschließlich bei `approved`, weil nur dann ein Dienst entsteht).
Eine Gruppen-Entscheidung („Alle eintragen“, „Alle merken“, „Alle ablehnen“)
schreibt nacheinander und refresht **einmal** für die ganze Gruppe.

Wichtig ist die Filter-Form: TanStack Query **v5** liest `filters.queryKey`. Ein
nacktes Array (`invalidateQueries(['wishes'])`) hat kein `queryKey` und matcht
deshalb **jede** Query im Cache — ein Klick lud das komplette Dashboard (Ärzte,
Dienste, Wünsche, Arbeitsplätze, Zeitfenster, Benachrichtigungen, Abwesenheiten,
News) neu. Nach etwa acht bis zehn Wünschen lief das in das API-Rate-Limit
(„Too many requests“) und das Board wirkte eingefroren.
`src/__tests__/queryInvalidationFilters.test.ts` verhindert einen Rückfall.

### Entscheiden außerhalb der Vertragslaufzeit

Außerhalb des Arbeitsvertrags wird **nichts Neues** eingetragen — der Klick auf
einen solchen Tag öffnet keinen neuen Wunsch. Ein **bestehender** Wunsch bleibt
aber entscheidbar (genehmigen/ablehnen): Verträge werden häufig erst später
verlängert, während die Urlaubsplanung schon gelaufen ist. Umgesetzt über
`isBlockedByContract = isOutsideContract && !(canApprove && wish)` in
`WishRequestDialog.tsx` und dieselbe Bedingung in `WishList.handleDateClick`.

### Offene Wünsche als Vorschlag in den Plänen

„Merken“ und „Alle merken“ setzen einen Wunsch auf `noted`, ohne einen Dienst zu
erzeugen. Bis der Planer entscheidet, erscheint der Wunsch dort, wo er landen
würde — als gestrichelter Chip:

| Ansicht | Ort des Vorschlags | Klick (nach „Ja“) |
|---|---|---|
| Wochenplan | Dienstzelle/Zeile, Person als Chip | legt den Dienst an (`place({ kind: 'create' })`) |
| Dienstbesetzung | Dienstzelle, Person als Chip | dieselbe Zuordnung wie eine Auswahl im Picker |
| Mitarbeiterplan | Zelle der Person, Dienst als Chip | `assignShift` wie eine Auswahl im Picker |
| Wochenplan (Telefon) | eigener Block der Tagesliste | nur Anzeige — zugewiesen wird am Desktop |

Regeln (`src/components/schedule/wishSuggestions.ts`, rein und ohne UI):

- Nur **positive** Dienstwünsche mit konkretem Dienst; `avoid_service` und
  `no_service` sagen, was *nicht* eingetragen werden soll.
- Status `noted` **und** `pending` — beides heißt „noch nicht entschieden“.
- Die Zelle muss Platz haben: leer **oder** der Dienst erlaubt
  Mehrfachbesetzung (`workplaceAllowsMultiple`, also inklusive der eigenen
  Dienst-Kategorien des Mandanten).
- Eine Person bekommt höchstens einen Vorschlag pro Zelle und gar keinen, wenn
  sie an dem Tag schon einen Eintrag hat (ein Wunsch ist eine Schicht, keine
  Zusatzaufgabe). Hohe Priorität steht oben.
- Ein Wunsch mit Zeitraum gilt für jeden Tag des Zeitraums (`isWishOnDate`).

Ein Klick auf einen Vorschlag schreibt **nie sofort**. Er öffnet die Rückfrage
„Mitarbeiter hier eintragen?“ (`WishSuggestionDialog`):

| Antwort | Wirkung |
|---|---|
| **Ja** | der normale Zuordnungspfad der Ansicht läuft (Validierung, Override-Dialog, Zeitfenster, Auto-Frei) |
| **Nein (Wunsch verwerfen)** | setzt den Wunsch auf `rejected`; es entsteht kein Dienst |
| **Abbrechen** | nichts — kein Dienst, kein Statuswechsel |

„Nein“ wird nur angeboten, wenn das Konto `can_approve_wishes` hat — das
Schreiben eines Entscheids verlangt diese Berechtigung, und in einer
schreibgeschützten Ansicht ist der Chip ohnehin kein Button. Die Frage und die
Auslegung der Antwort liegen in `wishSuggestionPrompt.ts`, der Dialog in
`WishSuggestionDialog.tsx`, die gemeinsamen Hooks in `useSuggestionPrompt.ts`.

Sichtbarkeit: Schalter **„Wünsche als Vorschläge anzeigen“** unter
„Ansicht anpassen“ in allen drei Ansichten, gespeichert pro Konto in
`view_preferences` (`schedule`, `serviceStaffing`, `staffPlan` →
`showWishSuggestions`). Vorgabe: **aus** — der Plan zeigt die Besetzung, der
Hinweis ist eine bewusste Zusatzinformation. Der Schalter gilt für Dienst- und
Abwesenheitswünsche gemeinsam.

#### Abwesenheitswünsche

Ein `AbsenceRequest` (Urlaub, Frei, Dienstreise) ist das Gegenstück zum
Dienstwunsch: Er liegt in der **Master-DB** (`/api/absence-requests`) und hat
keinen Zwischenzustand — `pending` ist bereits der Vorschlag.

| Ansicht | Ort des Vorschlags | Klick (nach „Ja“) |
|---|---|---|
| Wochenplan | Zeile der beantragten Abwesenheit, Person als Chip | genehmigt den Antrag (`PATCH status=approved`), daraus entsteht die Abwesenheit |
| Mitarbeiterplan | Zelle der Person, Abwesenheit als Chip | dito |
| Dienstbesetzung | **kein** Zellen-Chip — die Person bleibt im Picker wählbar und trägt dort den Vermerk „Urlaub beantragt“ | Einteilen entscheidet den Antrag **nicht**; der Planer spielt Kombinationen durch |
| Wochenplan (Telefon) | eigener Block der Tagesliste | nur Anzeige |

Regeln (`src/components/schedule/absenceSuggestions.ts`): nur `pending`, nur
beantragbare Abwesenheiten (`Urlaub`, `Frei`, `Dienstreise`), kein Vorschlag für
jemanden, der an dem Tag schon einen Eintrag hat, höchstens einer pro Person.
Eine Abwesenheitszeile nimmt beliebig viele Personen auf — „Platz“ ist hier
kein Kriterium.

Die Rückfrage heißt „Abwesenheit eintragen?“ und bietet „Nein (Antrag ablehnen)“
nur mit `can_approve_absence` an. Diese Entscheidung, die Anzeige und das
Einteilen sind getrennte Vorgänge: Nur der Klick auf den Chip (oder OK/Nein im
Dashboard) entscheidet den Antrag.

Ein Vorschlag belegt **nichts**: er zählt in keiner Besetzung, wird nicht
exportiert und erzeugt beim Anzeigen keinen Datensatz.

### Wunsch und tatsächliche Einteilung

Wird eine Person für einen Tag eingeplant, hat der Planer im Wochenplan bei
offenen Dienstwünschen (`pending`/`noted`) zuerst die Wahl
(`PendingWishDialog`):

| Antwort | Wirkung |
|---|---|
| **Mitarbeiter eintragen und Dienstwunsch merken** | Dienst wird angelegt, Wunsch wird `noted` |
| **Dienstwunsch ablehnen** | Dienst wird angelegt, Wunsch wird `rejected` |
| **Abbrechen** | kein Dienst, keine Wunschänderung |

Der Status wird vor dem Anlegen des `ShiftEntry` geschrieben, damit der
Server-Nachlauf den Wunsch nicht mehr überstimmen kann. Ohne offenen Wunsch
bleibt es beim bisherigen automatischen Ablauf; ein Klick auf einen
Wunsch-Vorschlag (`WishSuggestionDialog`) gilt weiterhin als ausdrückliche
Entscheidung.

Außerhalb dieses Dialogs entscheidet der Server den Wunsch bei der Einteilung:

| Wunsch | Eingeteilt für | Ergebnis |
|---|---|---|
| Dienstwunsch Frühschicht | Frühschicht | erfüllt → `approved` |
| Dienstwunsch Frühschicht | Spätschicht | nicht erfüllt → `rejected` |
| Dienstwunsch ohne Dienstangabe | irgendein Dienst | erfüllt → `approved` |
| Dienst vermeiden: Frühschicht | Frühschicht | nicht erfüllt → `rejected` |
| Dienst vermeiden: Frühschicht | Spätschicht | erfüllt → `approved` |
| Kein Dienst | irgendein Dienst | nicht erfüllt → `rejected` |

Damit verschwindet der Wunsch aus der Aufgabenliste des Dashboards — er ist ja
beantwortet — und die betroffene Person erhält eine Benachrichtigung, z. B.
„Eingeteilt am 12.11.2026: Frühschicht – Dienstwunsch: Frühschicht ist damit
erfüllt.“

Die Regel liegt in `server/utils/wishPlanSync.ts` und läuft nach jedem Anlegen
eines `ShiftEntry` (einzeln und Bulk), damit Wochenplan, Dienstbesetzung und
Mitarbeiterplan identisch reagieren. Abwesenheiten (`Urlaub`, `Frei`, …) sind
keine Einteilung und lösen die Regel nicht aus. Fehler in diesem Nachlauf machen
den Dienst-Eintrag nie ungültig.

### T-WISH-03: Nicht-Admin sieht nur eigene Wünsche

```
Voraussetzung: User A und User B haben Wünsche eingetragen
Aktion: Login als User A
Erwartet:
  - Nur Wünsche von User As verknüpftem Mitarbeiter sichtbar
  - Kein Dropdown zur Mitarbeiter-Auswahl vorhanden (oder deaktiviert)
```

### T-WISH-04: Monatsübersicht

```
Aktion: Ansicht auf "Monat" umschalten
Erwartet:
  - Tabelle zeigt alle Mitarbeitenden × Tage des Monats
  - Wünsche farblich markiert (pending=gelb, approved=grün, rejected=rot)
```

### T-WISH-05: Wunsch löschen

```
Aktion: Benutzer klickt auf bestehenden Wunsch → "Löschen"
Erwartet:
  - Bestätigungsdialog erscheint
  - Nach Bestätigung: wish_request aus DB gelöscht
  - Kalender-Markierung verschwindet
```

### T-WISH-06: Erinnerungs-E-Mail

```
Voraussetzung: SMTP konfiguriert, Mitarbeiter ohne Wünsche für Deadline-Monat
Aktion: checkAndSendWishReminders() manuell aufrufen
Erwartet:
  - E-Mail an SMTP-Server gesendet
  - Keine doppelten E-Mails
```
