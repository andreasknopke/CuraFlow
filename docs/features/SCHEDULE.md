# Feature: Dienstplan (Schedule)

> Das Kernfeature von CuraFlow. Ermöglicht die visuelle Verwaltung des wöchentlichen/täglichen Dienstplans per Drag-and-Drop.

---

## Funktionsumfang

- **Wochen- und Tagesansicht** des Dienstplans
- **Drag-and-Drop**: Mitarbeitende auf Dienste ziehen, Einträge verschieben
- **Abschnitte**: Anwesenheiten, Abwesenheiten, Dienste, Rotationen, Sonstiges
- **Arbeitsbereiche** (Zeilen im Plan): CT, MRT, Angiographie, Vordergrund, Hintergrund etc.
- **Freitext-Zellen**: Benutzerdefinierte Texte statt Mitarbeitername; in der
  Monatsansicht öffnet ein Klick auf die Zelle den Notiz-Dialog
- **Undo/Redo**: Bis zu 10 Schritte zurücknehmbar
- **Feiertags-Anzeige**: Feiertage und Schulferien farblich hervorgehoben
- **Besetzungsvalidierung**: Warnung bei Unter-/Überbesetzung
- **Schichtlimit-Check**: Warnung bei zu vielen Diensten je Mitarbeiter
- **Seitenleiste**: Mitarbeiterliste zum Ziehen auf den Plan. Ein **Doppelklick**
  auf einen Mitarbeiter markiert alle seine Chips im Plan mit einem roten
  Rahmen (erneuter Doppelklick hebt die Markierung auf) — für jede Rolle, nicht
  nur für Admins. Die Auswahl ist reine UI-Information und schreibt nichts.
  Damit der Rahmen nicht als „klebt an einer Person“ missverstanden wird,
  markiert die Seitenleiste den gewählten Mitarbeiter ebenfalls rot, und die
  Einstellung **„Eigenen Namen hervorheben“** pausiert, solange eine Auswahl
  besteht: es ist immer höchstens eine Person rot.
- **KI-Generierung**: Automatische Planvorschläge (Wand-Icon)
- **Excel-Export**: Dienstplan als XLSX herunterladen
- **Realtime-Synchronisierung**: Offene Planansichten aktualisieren sich automatisch bei externen Änderungen
- **Mobile Ansicht**: Vereinfachte Darstellung für Smartphones
- **Abschnitts-Konfiguration**: Sichtbarkeit und Reihenfolge anpassbar
- **Angehefteter Bereich „Anwesenheiten"**: bleibt unabhängig von der Bereichs-Reihenfolge der letzte Bereich und haftet sichtbar am unteren Rand des Plans

### Sichtbarkeit für reguläre Benutzer

Admins sehen immer den ganzen Dienstplan. Reguläre Konten (`user` / `readonly`) sehen
den Plan weiterhin komplett: das Recht **„Dienste anderer Mitarbeiter sichtbar"**
(`app_users.permissions.can_view_other_schedules`) ist **standardmäßig an** — erst ein
ausdrückliches `false` schränkt ein. Ist es auf `false` gesetzt, sehen sie **nur ihre
eigene Zeile** (verknüpft über `app_users.doctor_id`, inkl. `Doctor.central_employee_id`
für Joker-Einträge). Im Adminbereich → Benutzerverwaltung öffnet der Button **Rechte**
bei nicht-admin Konten den Dialog mit dem Recht (danach weiterhin read-only).

Der Startwert liegt nicht nur im Code, sondern auch in der Datenbank: der Server-Start
führt `runMasterMigrations` aus, dessen Schritt `backfill_user_can_view_other_schedules`
den Key bei jedem Nicht-Admin-Konto setzt, das noch keinen Wert hat. Bereits gesetzte
Werte — auch ein gewolltes `false` — bleiben unverändert, der Schritt ist damit
idempotent über beliebig viele Deploys. Referenz-Migration:
`server/migrations/039_backfill_user_can_view_other_schedules.sql`.

Durchgesetzt wird die Regel zentral:

- **Client:** `resolveOwnScheduleScopeIds` + `scopeDoctorsToOwn` / `scopeShiftsToOwn` /
  `scopeAssignmentsToOwn` / `scopePoolShiftsToOwn` in
  `src/components/schedule/scheduleScope.ts`, angewandt im Wochenplan (Desktop und mobil
  über `ScheduleBoard`/`MobileScheduleView`), im Mitarbeiterplan und in der
  Dienstbesetzung. Cross-Tenant-/Partner-Einsichten werden für eingeschränkte Konten
  auf eigene Einträge reduziert bzw. ausgeblendet.
- **Server:** `loadScheduleVisibility` / `canViewOtherSchedules` in
  `server/utils/permissions.ts`. `POST /api/db` filtert `ShiftEntry`-Lesezugriffe
  (`list`/`filter`) für eingeschränkte Konten auf `doctor_id = app_users.doctor_id`;
  `GET /api/rotations/visible-rotations` filtert Zuweisungen und Released-Zeilen auf
  die eigenen Mitarbeiter-IDs. Admins sind ausgenommen.

---

## Implementierung

### Relevante Dateien

| Datei | Funktion |
|---|---|
| `src/pages/Schedule.jsx` | Seiten-Einstiegspunkt, minimal |
| `src/components/schedule/ScheduleBoard.jsx` | **Hauptkomponente** (~3400 Zeilen), enthält gesamte Logik |
| `src/components/schedule/DraggableDoctor.jsx` | Drag-Source: Mitarbeiter in Seitenleiste |
| `src/components/schedule/DraggableShift.jsx` | Drag-Source: Bereits eingeplanter Dienst |
| `src/components/schedule/DroppableCell.jsx` | Drop-Target: Zelle im Plan |
| `src/components/schedule/FreeTextCell.jsx` | Freitext-Zellen Rendering |
| `src/components/schedule/AIRulesDialog.jsx` | KI-Regelkonfigurations-Dialog |
| `src/components/schedule/MobileScheduleView.jsx` | Mobile Ansicht |
| `src/components/PlanUpdateListener.jsx` | Globaler Realtime-Listener für Planupdates |
| `src/components/schedule/stuffingUtils.jsx` | Verfügbarkeitsberechnungen |
| `src/components/schedule/holidayUtils.jsx` | Feiertagslogik (MV) |
| `src/components/validation/useShiftValidation.js` | Schicht-Validierungs-Hook |
| `src/components/validation/useOverrideValidation.js` | Override-Bestätigungs-Hook |
| `src/components/settings/WorkplaceConfigDialog.jsx` | Arbeitsbereich-Konfiguration |
| `src/components/settings/SectionConfigDialog.jsx` | Abschnitts-Konfiguration |
| `server/routes/schedule.js` | Backend: Generierung, Export, E-Mail |
| `server/routes/auth.js` | SSE-Endpoint für Realtime-Planupdates |
| `server/utils/realtime.js` | Tenant-spezifischer Broadcast-Manager |

### Farben

Die Palette (`src/components/settings/ColorSettingsDialog.tsx`) schreibt in die
Tabelle `ColorSetting` und gilt damit für **alle** Planansichten — Wochenplan,
Dienstbesetzung und Mitarbeiterplan lesen dieselbe `['colorSettings']`-Query.
Die Auflösung (welche Kategorie für welchen Chip greift) liegt zentral in
`src/utils/scheduleColors.ts`; die Default-Paletten in
`src/utils/colorDefaults.ts`.

### Reihenfolge im Dienst-Kasten

Ein Dienst (oder eine Rotationszeile) kann mehrere Mitarbeiter enthalten. Die
Reihenfolge folgt dem **Tagesablauf**, nicht der Reihenfolge, in der die
Einträge entstanden sind: Frühschicht → Spätschicht → Nachtschicht.

- Grundlage ist der **Beginn des Eintrags**, aufgelöst wie die angezeigte Zeit:
  eigene `start_time`, sonst das Zeitfenster, sonst das erste Zeitfenster des
  Arbeitsplatzes (`sortShiftsByStartTime`,
  `src/utils/shiftStartOrder.ts`).
- Ganzzahlige Skalierung durch Teilzeit verschiebt nie den Beginn
  (`getTimeslotDerivedTimeRange`), Chip-Beschriftung und Sortierung sind also
  immer dieselbe Zeit.
- Bei **gleichem Beginn** entscheidet die gespeicherte `order` — die
  Reihenfolge, die ein Ziehen innerhalb der Zelle schreibt. Einträge ohne
  Zeit stehen dahinter.
- Dieselbe Regel gilt in der **Dienstbesetzung** (Chips und PDF/Excel), in der
  **mobilen Tagesliste** (innerhalb einer Position) und im
  **Wochenplan-Export** (`getShiftStartTime` / `compareShiftsByStartTime` in
  `server/utils/scheduleNameLabels.js`) — der Export darf dem Bildschirm nicht
  widersprechen.

Folge für das manuelle Umsortieren: Innerhalb desselben Beginns bleibt es
wirksam, über verschiedene Beginnzeiten hinweg kann es den Tagesablauf nicht
überschreiben.

#### Manuelle Reihenfolge (Hand-Symbol)

Der Tagesablauf ist der Standard, aber keine Zwangsjacke: Zieht der Planer
einen Chip **innerhalb seiner Zelle** an eine andere Stelle, übernimmt die
Zelle diese Reihenfolge.

- Gespeichert wird sie in `ShiftEntry.order_manual` (Migration 037) auf allen
  Einträgen der Zelle; `orderCellShifts` (`src/utils/shiftStartOrder.ts`)
  rendert die Zelle danach per `order` statt per Schichtbeginn.
- Erkennbar am kleinen **✋ in der Zelle** (Tooltip „Reihenfolge manuell
  festgelegt“). Der Rechtsklick auf die Zelle bietet dann
  **„Nach Schichtbeginn sortieren“**, was das Flag löscht und die Zelle wieder
  dem Tagesablauf überlässt.
- Das Flag wird **nicht** aus den Werten abgeleitet: Eine Zelle, die von der
  Nachtschicht rückwärts gefüllt wurde, hat ebenfalls eine `order`, die dem
  Tagesablauf widerspricht — sie soll trotzdem chronologisch erscheinen.
- Gilt in allen Ansichten, die dieselbe Regel nutzen (Wochenplan,
  Dienstbesetzung, mobile Tagesliste).

### Hover-Text am Chip

Ein Chip zeigt die Person (und je nach „Zeitkonten-Information“ eine Zeit).
Alles andere steht im Hover-Text, aufgebaut von `buildShiftHoverTitle`
(`src/utils/shiftHoverTitle.ts`):

```
RFr · Früh · 7-14
```

- **Kürzel** des Dienstes (`Workplace.short_name`, sonst abgeleitet),
- **Zeitfenster**-Name des gewählten Fensters,
- **Arbeitszeit** kompakt — dieselbe Angabe, die der Chip im Modus „Genaue
  Zeit“ zeigt, also inklusive FTE-Skalierung und Feiertagsfenster.

Fehlende Teile fallen weg, statt Trennzeichen zu hinterlassen. **Abwesenheiten**
zeigen ihren Namen statt des Codes (`Urlaub`, nicht `U · …`), weil der Code
nichts erklärt. Weitere Zeilen (Tisoware-Beschreibung, Fairness, Wunsch,
Marker-Hinweis) hängt `DraggableShift` unter denselben `title`.

Im **Mitarbeiterplan** ist der Chip der Dienst selbst; dort kommt der
ausgeschriebene Name dazu (`Röntgen Früh (RFr) · Früh · 7-14`, siehe
[STAFF_PLAN](./STAFF_PLAN.md)).

### Zeit am Chip: Klick oder Ziehen

Die Uhrzeit auf einem Chip trägt zwei Gesten, ohne dass eine die andere
blockiert:

- **Klicken** öffnet den Zeitfenster-Dialog (`onTimeLabelClick` →
  `handleShiftTimeslotEdit`).
- **Drücken und ziehen** hebt den Chip wie jede andere Stelle des Chips
  (`disableInteractiveElementBlocking` am `Draggable` in
  `DraggableShift.tsx`). Ohne diese Option ignoriert die Drag-Bibliothek jeden
  Mousedown, der auf einem `<button>` beginnt — die Zeit wäre eine tote Zone
  fürs Ziehen.
- Unterschieden werden die beiden über die zurückgelegte Strecke (mehr als
  5 px = Ziehen). Der `onMouseDown` der Zeit darf deshalb **nicht** propagieren
  unterbinden; er merkt sich nur den Startpunkt.

### Marker (Emoji)

Ein Planer kann einem Mitarbeiter-Chip im Wochenplan, in der Dienstbesetzung
und im Mitarbeiterplan einen Marker anhängen. Die Auswahl bietet 20 Emoji in
einem Raster — ohne Beschriftung und ohne Bedeutung: welcher Marker was heißt,
entscheidet das Team für seinen Plan (☀️ Tag, 🌙 Nacht, 🌴 Frei, 🤒 Krank, 📞
Rufbereitschaft …). Die Namen im Code (`SHIFT_MARKER_OPTIONS`) sind nur
`aria-label` für Screenreader und erscheinen nie als Text.

- **Ablage:** Spalte `ShiftEntry.marker` (`VARCHAR(16)`), also am Eintrag
  selbst — „diese Person in dieser Zelle“.
- **Bedienung:** Rechtsklick auf den Chip öffnet `ShiftMarkerMenu`
  (`src/components/schedule/ShiftMarkerMenu.tsx`). Der Chip zeigt den Marker
  als kleines Eck-Badge; „Kein Marker“ entfernt ihn. Unter dem Raster bietet
  dasselbe Menü den **Vermerk** des Mitarbeiters an diesem Tag an — er wird
  hier gespeichert und gelesen (`StaffPlanCellNote`), aber nur im Hover-Text
  des Chips gezeigt, nie als eigener Chip (siehe
  [STAFF_PLAN → Vermerke](./STAFF_PLAN.md#vermerke)).
- **Wanderung:** `decideMoveRequest` setzt `marker: null`, sobald der Chip in
  eine andere Zelle (anderer Tag oder andere Position) gezogen wird. Ein
  Umsortieren innerhalb derselben Zelle behält ihn. Zeile/Tag leeren und
  Löschen nehmen den Marker mit dem Eintrag mit.
- **Grenzen:** Marker auf zentral gespiegelten Abwesenheiten werden nicht
  gespeichert (die Central-Absence-Tabelle hat keine Marker-Spalte), und die
  mobile Wochenansicht rendert sie nicht.

### Datenbankentitäten

- **Lesen:** `shift_entries` (gefiltert nach Datum-Bereich, max. 5000 Einträge pro Abfrage)
- **Schreiben:** `shift_entries` (create, update, delete)
- **Konfiguration:** `workplaces`, `system_settings`, `color_settings`, `section_configs`

### Datenfluss beim Drag-and-Drop

```
1. Benutzer zieht Mitarbeiter → DroppableCell (onDragEnd-Callback)
2. ScheduleBoard.handleDragEnd() wertet source/destination aus
3. Validierung: useShiftValidation() prüft Konflikte
4. Falls Konflikt: OverrideConfirmDialog anzeigen
5. Falls OK: db.ShiftEntry.create() / .update()
6. queryClient.invalidateQueries(['shifts']) → automatisches Re-render
7. Undo-Stack wird aktualisiert
```

### Datenfluss bei externen Änderungen (Realtime)

```
1. Benutzer A ändert den Plan über dbProxy.js oder atomic.js
2. Das Backend sendet ein tenant-spezifisches `plan-update`-Event
3. PlanUpdateListener im offenen Fenster von Benutzer B empfängt das Event
4. Betroffene Query-Keys werden invalidiert
5. TanStack Query lädt Plan- und Stammdaten neu
6. Benutzer B sieht die Änderung ohne Navigation oder manuelles Blättern
```

### Realtime-Debugging

Bei ausbleibenden Updates zuerst an diesen Stellen prüfen:

- Browser-Konsole: Logs aus `PlanUpdateListener`
- Network-Tab: offener Request auf `/api/auth/events/stream`
- Backend-Log: `[Realtime] Stream-Anfrage`, `[Realtime] Client verbunden`, `[Realtime] Sende Plan-Event`
- Department-Kontext: stimmt das aktive `db_token` mit dem Stream-Scope überein?
- JWT-Kontext: liegt wirklich ein `radioplan_jwt_token` vor?

### Abschnitte und Arbeitsbereiche

Abschnitte sind teils statisch, teils dynamisch aus der `workplaces`-Tabelle geladen:

```javascript
// ScheduleBoard.jsx
const STATIC_SECTIONS = {
  "Anwesenheiten": { rows: ["Verfügbar"] },
  "Abwesenheiten": { rows: ["Frei", "Krank", "Urlaub", "Dienstreise"] },
  "Dienste":       { rows: [] },  // Dynamisch aus workplaces (category='Dienste')
  "Sonstiges":     { rows: ["Sonstiges"] }
};
```

Mitarbeitende der Kategorie "Rotationen" werden ebenfalls dynamisch aus `workplaces` geladen.

---

## Erweiterungen entwickeln

### Neuen Abschnitt hinzufügen

1. In `STATIC_SECTIONS` in `ScheduleBoard.jsx` eintragen **oder**
2. Über `SectionConfigDialog` als dynamischen Abschnitt konfigurieren

```javascript
// Beispiel: Neuer statischer Abschnitt
const STATIC_SECTIONS = {
  // ... bestehende Abschnitte ...
  "Konsile": {
    headerColor: "bg-teal-100 text-teal-900",
    rowColor: "bg-teal-50/30",
    rows: ["Innere Konsil", "Chirurgie Konsil"]
  }
};
```

### Neue Validierungsregel hinzufügen

In `src/components/validation/useShiftValidation.js`:

```javascript
// Neue Regel: Mitarbeiter nicht an Feiertagen einplanen
if (isHoliday(date) && shift.workplace !== 'Frei') {
  return {
    hasConflict: true,
    message: `${doctorName} ist an Feiertagen nicht verfügbar`
  };
}
```

### KI-Generierung erweitern

Das Backend-Endpoint `POST /api/schedule/generate` nimmt Regeln entgegen und generiert Einträge. Die Regeln können im `AIRulesDialog.jsx` konfiguriert und an das Backend übergeben werden.

---

## Test-Szenarien

### T-SCH-01: Mitarbeiter per Drag-and-Drop einplanen

```
Voraussetzung: Min. 1 Mitarbeiter und 1 Arbeitsbereich existieren
Aktion: Mitarbeiter aus Seitenleiste auf CT-Zelle (Montag) ziehen
Erwartet: 
  - Neuer shift_entry in DB (doctor_id, date=Montag, workplace='CT')
  - Mitarbeiter erscheint in CT-Zelle
  - Toast: "Dienst eingetragen"
```

### T-SCH-02: Validierungswarnung bei Doppelbelegung

```
Voraussetzung: Mitarbeiter A bereits am Montag in CT
Aktion: Mitarbeiter A erneut auf andere Zelle (Montag) ziehen
Erwartet:
  - OverrideConfirmDialog erscheint
  - Warnung: "Mitarbeiter A hat bereits einen Eintrag an diesem Tag"
  - "Trotzdem speichern" → speichert
  - "Abbrechen" → kein Eintrag
```

### T-SCH-03: Undo-Funktionalität

```
Aktion: Dienstplan-Eintrag erstellen → Undo-Button (⟲) klicken
Erwartet: Eintrag aus DB gelöscht, verschwindet aus Plan
```

### T-SCH-04: Wochennavigation

```
Aktion: "Nächste Woche" klicken
Erwartet: 
  - Anzeige aktualisiert sich auf nächste KW
  - URL/State ändert sich
  - Shifts für neue Woche werden geladen (TanStack Query)
```

### T-SCH-05: Readonly-Modus

```
Voraussetzung: Login als Benutzer mit Rolle 'readonly'
Erwartet:
  - Drag-and-Drop deaktiviert
  - Keine Buttons zum Löschen/Bearbeiten sichtbar
  - Plan lesbar
```

### T-SCH-06: Mobile Ansicht

```
Voraussetzung: Viewport < 768px (oder DevTools Mobile)
Erwartet:
  - MobileScheduleView wird gerendert statt ScheduleBoard
  - Kompakte Listenansicht
  - Tagesansicht: Blöcke (Dienste, Rotationen, Abwesenheiten, Sonstiges, …)
    stehen in der Reihenfolge der Abschnitts-Konfiguration (`section_config`),
    wie auf dem Desktop
```

### T-SCH-07: Excel-Export

```
Aktion: Export-Button klicken → "Excel herunterladen"
Erwartet:
  - XLSX-Datei wird heruntergeladen
  - Enthält aktuellen Wochenplan mit Mitarbeiter-Dienst-Zuordnungen
```

### T-SCH-08: Feiertags-Hervorhebung

```
Voraussetzung: Woche mit Feiertag in MV (z.B. 3. Oktober)
Erwartet:
  - Feiertags-Spalte ist farblich markiert (rötlich)
  - Tooltip oder Label zeigt Feiertagsname
```
