# Mitarbeiterplan

Der Mitarbeiterplan ist die dritte Sichtweise auf dieselben Daten wie
[Wochenplan](./SCHEDULE.md) und Dienstbesetzung:

| Ansicht | X-Achse | Y-Achse | Zelle |
|---------|---------|---------|-------|
| Wochenplan | Datum | Dienst | Person per Drag & Drop |
| Dienstbesetzung | Dienst | Datum | Person per Dropdown |
| **Mitarbeiterplan** | **Datum** (Tag/Woche/Monat) | **Mitarbeiter** | **Dienst per Dropdown** |

Route: `/staffplan`, Sidebar-Eintrag „Mitarbeiterplan“ direkt unter „Wochenplan“.

## Aufbau

- **Zeilen** sind Mitarbeiter. Die Reihenfolge ist dieselbe Nutzerpräferenz
  wie im Wochenplan (`DoctorSortMode`):

  | Option | Sortierung |
  |--------|-----------|
  | Teamsortierung | `Doctor.order` des Teams |
  | Name (A-Z) | gespeicherter Name |
  | Nachname (A-Z) | abgeleiteter Nachname (siehe `splitDoctorName`) |
  | Individuell | eigene Reihenfolge, per Drag & Drop festgelegt |

  Umgestellt wird über das Symbol „Ansicht anpassen“ (Auge) rechts in der
  Kopfzeile. Der Wert wird über `useDoctorSortMode` auf dem Profil
  (`app_users.schedule_doctor_sort_mode`) gespeichert und lokal gespiegelt;
  Wochenplan, Dienstbesetzung, Team und Mitarbeiterplan teilen sich also eine
  Einstellung.

  Das Menü erscheint in zwei Formen (`DoctorSortSubmenu` / `DoctorSortSection`),
  passend zur jeweiligen Kopfzeile: im Wochenplan als Untermenü mit Pfeil, weil
  dort alle Optionen („Namensdarstellung“, „Zeitkonten-Information“) so
  aussehen; in den übrigen Ansichten direkt im Menü, weil es dort die einzige
  bzw. eine von wenigen Sektionen ist.

  Bei **Individuell** öffnet die Auswahl den Dialog „Reihenfolge der
  Mitarbeiter“ (`useDoctorOrderDialog`) — aber nur, wenn noch keine eigene
  Reihenfolge existiert. Wer die Reihenfolge nur kurz verlässt und den Modus
  zurückwählt, bekommt keinen Dialog; dafür gibt es den eigenen Eintrag
  „Reihenfolge festlegen…“, der immer verfügbar ist. Die gezogene Reihenfolge
  liegt als Liste von Mitarbeiter-IDs unter `schedule_custom_doctor_order` am
  Benutzer — sie überschreibt bewusst **nicht** `Doctor.order`, damit ein
  Planer die gemeinsame Teamreihenfolge nicht verändert. Nicht in der Liste
  enthaltene Mitarbeiter (neu angelegt) bleiben sichtbar und rutschen hinter
  die einsortierten.

  Deaktivierte Mitarbeiter bleiben sichtbar, solange sie im angezeigten
  Zeitraum noch Einträge haben — sonst würden Planzeilen stillschweigend
  verschwinden.
- **Spalten** sind Tage. Über „Tag / Woche / Monat“ wird bestimmt, wie viele
  Tagesspalten sichtbar sind:
  - Tag: eine Spalte (der gewählte Tag)
  - Woche: Montag–Sonntag
  - Monat: der ganze Monat (28–31 Spalten)

  Der Sprung-Button neben der Navigation setzt den Anker auf heute und zeigt
  damit je nach Ansicht einen Tag, eine Woche oder einen Monat. Er ist
  deshalb passend beschriftet: **Heute**, **Diese Woche**, **Dieser Monat** —
  in Woche und Monat ist der Schnellsprung zurück am wertvollsten, wenn man
  weit weg navigiert hat.
- Wochenenden sind orange, Feiertage blau hinterlegt; der heutige Tag ist
  hervorgehoben.

## Zellen

Jede Zelle enthält die Einträge des Mitarbeiters an diesem Tag als Chips.
Was ein Chip zeigt, legt **Ansicht anpassen → Zeitdarstellung** fest:

| Option | Chip-Inhalt | Beispiel |
|--------|-------------|----------|
| **Dienstkürzel** (Standard) | Kürzel des Dienstes | `RFr` |
| **Zeitfenster** | Name des gewählten Zeitfensters | `Früh` |
| **Genaue Zeit** | Von-bis des Eintrags | `07:00-14:00` |

Anders als die Namensdarstellung im Wochenplan ergänzt diese Einstellung
keine Zusatzzeile, sondern ersetzt die Beschriftung: eine Tagesspalte ist zu
schmal für zwei Informationen. Aufgelöst wird über
`resolveStaffPlanChipLabel` (`src/utils/staffPlanChipLabel.ts`), das für die
Rückfallregel dieselbe Funktion nutzt wie Wochenplan und Dienstbesetzung
(`resolveScheduleTimeLabel`).

Fehlt die gewünschte Angabe, greift das Kürzel — ein Dienst ohne Zeitfenster
bleibt so erkennbar, statt als leerer Chip zu erscheinen. **Abwesenheiten**
zeigen in jedem Modus ihren Code (`U`, `K`, …), weil sie weder Zeitfenster
noch Zeit haben. Die Einstellung gehört dem Benutzer und liegt am Profil
(`app_users.staff_plan_chip_label_mode`, wie die Zeitangabe des Wochenplans);
zusätzlich wird sie lokal gespiegelt (`radioplan_staffPlanChipLabelMode`).
Sie gilt damit auf jedem Gerät und für alle Rollen — auch im
schreibgeschützten Modus, weil sie die Ansicht betrifft und nicht das
Planen.

- **Dienste** zeigen ihr Kürzel (z. B. `RF` für „Röntgen Früh“) im Standard;
  im Tooltip steht immer der vollständige Name und – falls gesetzt – das
  Zeitfenster.
- **Abwesenheiten** zeigen ihren festen Code:

  | Position | Code |
  |----------|------|
  | Urlaub | U |
  | Schichturlaub | SU |
  | Krank | K |
  | Frei | F |
  | Dienstreise | D |
  | Nicht verfügbar | NV |

- Ein Mitarbeiter darf mehrere Einträge pro Tag haben (z. B. Rotation und
  Dienst); die Ansicht zeigt sie alle.
- Solange eine Zelle leer ist, steht dort ein `+`, das die Auswahlliste
  öffnet. Sobald ein Eintrag existiert, entfällt das `+`; stattdessen öffnet
  ein Klick auf den Chip dieselbe Liste im Bearbeiten-Modus:
  - **Ändern** (Standard) ersetzt diesen Eintrag durch die gewählte Position,
  - **Ergänzen** fügt die gewählte Position als weiteren Eintrag hinzu,
  - **Entfernen** löscht den Eintrag.

Die Auswahlliste bietet alle Dienste (Kategorie „Dienste“ sowie
„Demonstrationen & Konsile“ mit `show_in_service_plan`) und die
Abwesenheitsarten an. Sie sucht sowohl nach Kürzel als auch nach
vollständigem Namen.

Der **Hover-Text** eines Chips nennt, was die schmale Spalte nicht zeigen
kann — und weil hier der Chip der Dienst *ist*, zusätzlich den
ausgeschriebenen Namen (`buildShiftHoverTitle`, `src/utils/shiftHoverTitle.ts`):

```
Röntgen Früh (RFr) · Früh · 7-14
```

Reihenfolge: Name (Kürzel) · Zeitfenster · Arbeitszeit. Abwesenheiten nennen
nur ihren Namen, Rotationen ohne eigenes Zeitfenster nur Name und Kürzel.
Weicht die eingetragene Zeit vom Standardfenster ab, hängt der Chip wie gehabt
„Abweichend von …“ an.

Ein **Rechtsklick** auf einen Chip öffnet dieselbe Marker-Auswahl wie im
Wochenplan und in der Dienstbesetzung (siehe
[SCHEDULE → Marker](./SCHEDULE.md#marker-emoji)). Der Marker liegt am
`ShiftEntry`, ist hier also derselbe Marker wie in den anderen Ansichten, und
verschwindet mit dem Eintrag. Ein Mitarbeiter mit zwei Einträgen am Tag kann
somit zwei verschiedene Marker tragen.

### Vermerke

Ein Mitarbeiter kann pro Tag einen **Vermerk** tragen — freier Text, der nur
für die Planung gedacht ist:

- **Erreichbar** in allen drei Planansichten über den Rechtsklick auf einen
  Chip: das Marker-Menü bietet unter dem Emoji-Raster **„Vermerk
  hinzufügen…“** an (`ShiftMarkerMenu.onEditNote`), bei vorhandenem Vermerk
  **„Vermerk bearbeiten…“**. Im Mitarbeiterplan führt zusätzlich das `+` einer
  leeren Zelle über **„Vermerk hinzufügen…“** am Fuß der Auswahlliste
  (`ShiftPicker.onEditNote`) dorthin.
- **Gespeichert** wird er in `StaffPlanCellNote` (eindeutig je `doctor_id` +
  `date`), **nicht** als `ShiftEntry`: ein Vermerk ist kein Dienst, nimmt an
  keiner Validierung teil und hat keine Farbe.
- **Gemeinsam genutzt:** Der Schlüssel ist Mitarbeiter + Tag, nicht die
  Ansicht. Ein Vermerk aus dem Wochenplan steht deshalb auch hier und in der
  Dienstbesetzung zur Verfügung (`useCellNotes`,
  `src/components/schedule/useCellNotes.ts`).
- **Sichtbarkeit:** Eine leere Zelle zeigt den Vermerk als *eine gekürzte
  Zeile* („Kind krank“ → „Kin…“); der volle Text steht im Tooltip. Der Text
  ersetzt dort das `+` und öffnet beim Klick dieselbe Auswahlliste (Dienst
  eintragen oder Vermerk bearbeiten). Trägt die Zelle Chips, verrät ein
  kleiner **„!“**-Badge am Chip, dass ein Vermerk existiert — der volle Text
  steht im Hover-Titel des Chips. So bleibt das Monatsraster mit 44 px
  Tagesspalten flach, ohne dass ein Vermerk unsichtbar wird.
- In Excel- und PDF-Export steht der Vermerk als eigene Zeile in der Zelle
  (vor den Diensten des Tages) und hält die Zeile eines deaktivierten
  Mitarbeiters sichtbar.
- Schreibrecht: dieselbe Bedingung wie für das Einteilen (`canEdit`).

### Rotationen in der Auswahlliste

Rotationen (Kategorie „Rotationen“) sind ein eigener Dienstplan und werden im
Mitarbeiterplan **standardmäßig nicht** angeboten. Wer auch Rotationen von hier
aus einteilen möchte, schaltet sie im Kopfbereich frei:

**Ansicht/Zeitraum-Menü → „Auswahl in den Zellen" → Rotationen anbieten**

- Die Auswahl wird pro Benutzer gemerkt (`view_preferences.staffPlan.showRotations`)
  wie der Zeitraum — „ich plane hier auch Rotationen" ändert sich nicht stündlich.
- Bei aktivem Schalter erscheint in jeder Zelle eine zusätzliche Gruppe
  **Rotationen**, mit demselben Qualifikations-Split wie die Dienste (nicht
  zulässige Rotationen rutschen nach „Konflikt möglich").
- Die Legende unter dem Kopf nennt die Kürzel der Rotationen **nur dann** — sonst
  würde sie etwas erklären, was in den Zellen nie auftaucht.
- Bereits im Wochenplan gesetzte Rotationen erscheinen unabhängig vom Schalter als
  Chip mit ihrem Kürzel (`short_name` des Arbeitsplatzes, z. B. „CT Rotation" →
  `CT`); der volle Name steht im Tooltip.

Der Schalter steuert nur die *Auswahl*, nicht die *Anzeige*: bestehende Einträge
bleiben immer sichtbar.

### Zeitfenster als Chip-Beschriftung

Im Modus **Zeitfenster** zeigt der Chip den Namen des gewählten Zeitfensters
statt des Kürzels. Jeder Arbeitsplatz bekommt beim Anlegen automatisch eines —
`ensureDefaultWorkplaceTimeslots` legt es als **`F1`** (07:00–15:30) an. Der Name
ist kurz genug für eine Tagesspalte; ausgeschrieben (früher: „Standard") war er
dort unbrauchbar lang.

Weil der Name allein nichts erklärt, nennt die Legende unter dem Kopf in diesem
Modus **jedes erreichbare Zeitfenster mit seinen Zeiten**:

```
F1 = Zeitfenster 7-15:30      Früh = Zeitfenster 7-14
```

Berücksichtigt werden die Zeitfenster der wählbaren Arbeitsplätze **und** die der
bereits eingetragenen Einträge — eine im Wochenplan gesetzte Rotation steht auch
dann im Plan, wenn „Rotationen anbieten" aus ist.

Eigene Zeitfenster-Namen („Früh", „Spät", „Saal 1") bleiben unberührt.

## Qualifikation in der Auswahlliste

Die Dienste werden pro Mitarbeiter sortiert, damit nicht durchführbare
Dienste nicht an erster Stelle stehen:

| Gruppe | Inhalt |
|--------|--------|
| **Dienste** | Dienste ohne Qualifikations-Blocker |
| **Abwesenheiten** | Urlaub, Krank, Frei, … |
| **Konflikt möglich** | Dienste, die die Validierung blockieren würde — rot hinterlegt, mit Grund (z. B. „Fehlende Pflicht-Qualifikation: Strahlenschutz“ oder „Ausgeschlossen: Nicht-Arzt“) |

Die Einordnung kommt aus `splitServiceOptionsForEmployee`
(`src/components/schedule/staffPlanServiceOptions.ts`) und nutzt dieselben
Prädikate wie die Validierung (`classifyWorkplaceQuals`,
`hasExcludedQual`, `missingMandatoryQuals`). Geprüft werden nur Blocker:
Ausschlusskriterien und fehlende Pflicht-Qualifikationen. Optionale
(„wünschenswerte“) Qualifikationen und „sollte nicht“-Qualifikationen halten
einen Dienst nicht aus der Hauptliste — sie erscheinen weiterhin als Warnung
beim Speichern.

Die Gruppe ist ein Hinweis, keine Sperre: Ein Klick auf einen Konflikt-Eintrag
läuft durch die normale Pipeline. Das ist nötig, weil die Anlern-Regel
(`qualification_training_mode`) eine Einteilung ohne Pflicht-Qualifikation
erlaubt, wenn eine qualifizierte Kollegin am selben Tag eingeteilt ist —
diese Tagesbedingung prüft die Liste bewusst nicht. Solange die
Qualifikationsdaten laden, landet alles in „Dienste“.

## Kürzel

Die Kürzel kommen aus `Workplace.short_name` (Zahnrad → jeweilige Kategorie →
Bearbeiten → Kürzel, 1–4 Zeichen). Das Feld steht für **alle** Kategorien zur
Verfügung — Dienste, Rotationen, Demonstrationen & Konsile, Sonstiges und
eigene Kategorien —, weil jeder Arbeitsplatz in der Matrix auftauchen kann.
Ist das Feld leer, wird das Kürzel aus dem Namen abgeleitet
(`src/utils/shiftAbbreviation.ts`). Diese automatische Ableitung steht bereits
grau als Platzhalter im Feld — aufgelöst über dieselbe Funktion wie die Matrix
(`resolveShiftAbbreviation`), damit die Vorschau nicht von der tatsächlichen
Anzeige abweichen kann; sie folgt live der Bezeichnung:

| Name | Kürzel |
|------|--------|
| Röntgen Früh | RF |
| Dienst Hintergrund | HI |
| Spätdienst | SP |
| Onko-Konsil | OK |

Ableitung: bei mehreren Wörtern die Initialen, bei einem Wort die ersten
beiden Buchstaben; das bedeutungslose Präfix „Dienst“/„Rotation“/„Schicht“
wird entfernt. Eine Legende über der Tabelle zeigt die Zuordnung der
angezeigten Dienste.

## Dienste konfigurieren

Das Zahnrad in der Kopfzeile öffnet denselben `WorkplaceConfigDialog` wie im
Wochenplan — dort werden Arbeitsplätze angelegt, benannt (inkl. `short_name`),
sortiert und Arbeitszeitfenstern bzw. Qualifikationen zugeordnet. Weil der
Mitarbeiterplan ausschließlich Dienste anbietet, startet der Dialog auf dem
Tab **Dienste** statt auf dem Wochenplan-Standard.

Änderungen erscheinen sofort im Plan: beide Ansichten lesen die
`['workplaces']`-Query, die der Dialog invalidiert. In einer schreibgeschützten
Sitzung ist das Zahnrad ausgeblendet; Exportieren und Drucken bleiben möglich.

## Farben

Die Palette in der Kopfzeile öffnet denselben `ColorSettingsDialog` wie im
Wochenplan. Die Einstellungen liegen in der Tabelle `ColorSetting` und gelten
damit **in allen drei Ansichten** — eine Änderung wirkt überall sofort, weil
alle dieselbe `['colorSettings']`-Query lesen (der Dialog invalidiert sie, der
Realtime-Listener hält sie aktuell).

Welche Farbe greift, hängt davon ab, wofür der Chip steht
(`src/utils/scheduleColors.ts`):

| Chip | Farbe |
|------|-------|
| Mitarbeiter (Wochenplan, Dienstbesetzung) | Rollenfarbe (`category: role`) |
| Arbeitsplatz (Mitarbeiterplan) | Arbeitsplatzfarbe, sonst Rotation, sonst Kategorie |
| Abwesenheit (Mitarbeiterplan) | Abwesenheitsfarbe (`category: absence`) |

Die Auflösung liefert `null`, wenn nichts konfiguriert ist — dann behält die
Zelle ihr bisheriges Aussehen. So bleibt die Ansicht unverändert, solange
niemand Farben anpasst.

Die Default-Paletten sind nach `src/utils/colorDefaults.ts` ausgelagert,
damit die Auflösung keine React-Komponente importieren muss; der Dialog nutzt
sie weiterhin als Vorbelegung und für „Zurücksetzen“.

## Schreibvorgänge

Zuweisungen laufen durch `useShiftAssignment`
(`src/components/schedule/useShiftAssignment.ts`) — dieselbe Pipeline wie in
der Dienstbesetzung:

1. Validierung (`useShiftValidation`)
2. Override-Dialog bei Blockern (`OverrideConfirmDialog`)
3. Zeitfenster-Abfrage bei Diensten mit mehreren Arbeitszeitfenstern
4. Mandantenübergreifende Dienstkonflikt-Prüfung
5. Auto-Frei am nächsten Werktag für `auto_off`-Dienste
6. Automatische Genehmigung passender offener Dienstwünsche

Damit eine Regeländerung nicht zwischen den Ansichten auseinanderläuft, ist
die Pipeline an genau einer Stelle implementiert.

„Ändern“ aktualisiert den bestehenden Eintrag (`replaceShiftId`) statt ihn zu
löschen und neu anzulegen. Der Eintrag selbst ist dabei von der Validierung
ausgenommen (`excludeShiftId`) — sonst würde er mit sich selbst kollidieren.

## Berechtigungen

Schreiben erfordert eine bearbeitbare Sitzung (`isReadOnly === false`) und –
bei Admin-Konten – die Berechtigung `can_edit_schedule`. Ohne Schreibrecht
werden Einträge nur gelesen; `+`, die Bearbeiten-Aktionen sowie Zahnrad und
Palette entfallen.

## Export

Die Kopfzeile bietet dasselbe „Exportieren/Drucken“-Menü wie Wochenplan und
Dienstbesetzung:

| Aktion | Umsetzung |
|--------|-----------|
| Excel | `POST /api/schedule/export-staff-plan` — Zeilen sind Mitarbeiter, Spalten die sichtbaren Tage |
| PDF | Client-seitig aus den Daten (`savePlanPdf`), kein Screenshot |
| Drucken | `window.print()`; die Bedienleiste trägt `print:hidden` |

Vermerke (`StaffPlanCellNote`) werden von beiden Dateien mitgeschrieben: die
Route lädt sie für den Zeitraum und `buildStaffPlanMatrix` stellt sie den
Diensten des Tages voran; das PDF ergänzt sie client-seitig, weil es die Zellen
ohnehin aus denselben Daten baut.

Der Excel-Export kann den bestehenden Wochenplan-Endpunkt nicht nutzen: der
liefert Dienste als Zeilen. Die Matrix wird deshalb in
`server/utils/staffPlanExport.ts` gebaut (pur und getestet), die Route zeichnet
sie nur noch. Exportiert wird immer der aktuell sichtbare Zeitraum — Tag,
Woche oder Monat.
Das PDF erscheint für eine Woche im A4-Querformat, für einen Monat in A3:
31 Tagesspalten sind auf A4 nicht lesbar.

### Einträge im Export

Über **Exportieren/Drucken → Einstellungen** (Abschnitt „Einträge im
Mitarbeiterplan“) wird mandantenweit festgelegt, wie die Zellen beschriftet
werden:

| Option | Zellinhalt |
|--------|------------|
| **Ausgeschrieben** (Standard) | vollständiger Dienstname, z. B. „Röntgen Früh“ |
| **Kürzel (RFr)** | das Kürzel aus der Matrix, z. B. „RFr“ |

Die Kürzel-Variante spart deutlich Spaltenbreite — relevant vor allem im
Monatsexport. Die Einstellung gilt für Excel und PDF und liegt als
`SystemSetting` (`staff_plan_export_label_mode`) neben den übrigen
Export-Einstellungen. Der Abschnitt erscheint nur in Ansichten, die Positionen
exportieren (also im Mitarbeiterplan), weil die übrigen Optionen dieses
Dialogs sich auf Mitarbeiternamen beziehen.

Die Abkürzungsregeln liegen ausschließlich im Frontend
(`src/utils/shiftAbbreviation.ts`, inkl. `short_name`-Vorrang und
`Urlaub` → `U`). Damit es keine zweite Implementierung im Server gibt,
schickt der Excel-Export die aufgelöste `positionLabels`-Map mit; der Server
wendet sie nur an (`parsePositionLabels` prüft Typ, Länge und Anzahl) und
fällt bei fehlenden Einträgen auf den vollen Namen zurück.

### Legende im Dokument

Bei Kürzel-Export enthält die Datei eine Legende (`parseLegend`,
`formatLegendText`), damit die Abkürzungen ohne Blick auf den Bildschirm
lesbar bleiben:

- **Excel**: unter der Matrix, Abschnitt „Legende" mit einer Zeile pro
  Eintrag — eine zusammengefasste Zeile würde die 20 Zeichen breiten
  Tagesspalten sprengen.
- **PDF**: eine umbrochene Zeile unter dem Untertitel, auf jeder Seite
  wiederholt. Ihre Höhe verschiebt den Tabellenkopf entsprechend nach unten.

Die Legende wird nur bei Kürzel-Export erzeugt und mitgesendet; im Modus
„Ausgeschrieben" enthält sie keine Einträge, weil die Zellen bereits die
Dienstnamen tragen. Inhalt und Reihenfolge:

1. alle Dienste in Anzeigereihenfolge,
2. sonstige Positionen, die im exportierten Zeitraum tatsächlich vorkommen
   (Rotationen, „Sonstiges", eigene Kategorien),
3. die Abwesenheitscodes.

Punkt 2 ist nötig, seit Arbeitsplätze aller Kategorien ein Kürzel tragen
können: rotiert ein Mitarbeiter im Zeitraum, steht das Kürzel in der Zelle —
ohne Legendenzeile wäre es im Dokument nicht auflösbar. Dienste werden
dagegen immer gelistet, auch ohne Eintrag, weil der Planer sie im Zeitraum
noch vergeben kann.

Beide Exporte werden im Audit-Trail erfasst (`staff_plan_excel` bzw.
`staff_plan_pdf`) — ein Export personenbezogener Planungsdaten gehört zum
Auskunfts-Nachweis (Art. 15).

## Migration

`Workplace.short_name` wird von
`server/migrations/032_add_workplace_short_name.sql` (Referenz) und der
Laufzeitmigration `add_workplace_short_name` in
`server/utils/tenantMigrations.ts` angelegt.
