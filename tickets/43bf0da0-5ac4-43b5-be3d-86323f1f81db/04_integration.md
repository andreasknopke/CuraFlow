# Integration Reviewer

- Ticket: #43bf0da0-5ac4-43b5-be3d-86323f1f81db — Andere Zeiten am Wochenende
- Stage: `integration`
- Status: `done`
- Bearbeiter: Integration-Bot (ai)
- Provider/Modell: `mistral` / `mistral-large-latest`
- Gestartet: 2026-08-13 10:42:24
- Beendet: 2026-08-13 10:43:16
- Dauer: 23752 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Verdict:** `approve_with_changes`
**Empfohlener Coding-Level:** `medium`
_Die Änderungen sind auf das Datenmodell und eine einzelne UI-Komponente beschränkt, erfordern keine neuen API-Endpunkte oder komplexe Logik._

Der Plan erweitert das Datenmodell und die UI konsistent mit den Projektkonventionen, weist jedoch formale und technische Risiken auf, die vor der Umsetzung behoben werden müssen. Die Komplexität ist als 'medium' einzustufen, da die Änderungen klar abgegrenzt sind und keine tiefgreifenden Architekturentscheidungen erfordern.

**MUST FOLLOW:**
- Migration muss eine eindeutige, aufsteigende Nummer erhalten (z.B. 029, falls nicht bereits vergeben).
- Spalte `weekday` muss als `TINYINT UNSIGNED NULL` mit Kommentar '0=Montag, ..., 6=Sonntag, NULL=alle Tage' definiert werden.
- Schema-Registry in `server/utils/schema.ts` muss um das neue Feld erweitert werden, ohne bestehende Spalten zu ändern.
- TimeslotEditor.tsx darf nur die Interfaces `Timeslot` und `EditForm` um `weekday?: number | null` erweitern und muss die `DEFAULT_TEMPLATES` unverändert lassen.
- Keine Änderungen an der Scheduling-Logik oder neuen API-Endpunkten; weiterhin den generischen EntityClient verwenden.
- Bestehende Zeilen (NULL-Werte) müssen weiterhin als 'alle Tage' interpretiert werden.

**MUST AVOID:**
- Änderungen an bestehenden Migrationsdateien oder SharedTimeslotEditor.tsx.
- Unique-Constraints auf `(workplace_id, weekday)`, da dies bestehende NULL-Werte und Alt-Einträge brechen würde.
- Anpassungen der Scheduling-Logik – dies ist explizit nicht Teil des Tickets.
- Hinzufügen von nicht im Plan genannten Dateien (z.B. halluzinierte Migrationsdateien).

**Regelverletzungen:**
- Die im Plan genannte Migrationsdatei `server/migrations/029_add_workplace_timeslot_weekday.sql` existiert nicht und muss neu erstellt werden (Verstoß gegen 'keine Änderungen an bestehenden Migrationsdateien').
- Der Plan erwähnt eine 'weekday-Spalte' trotz vorheriger Verifizierung, dass diese nicht existiert – dies ist inkonsistent und muss korrigiert werden.

**Integrations-Risiken:**
- Die Scheduling-Logik filtert aktuell nicht nach `weekday`, wodurch mehrere Einträge für denselben Workplace fälschlich als gleichzeitig gültig interpretiert werden könnten. Dies ist ein bekanntes Risiko, das separat adressiert werden muss.
- Fehlende Unique-Constraints könnten zu Duplikaten führen, falls die UI nicht korrekt validiert.
- Bestehende Abfragen oder Clients, die das neue Feld nicht berücksichtigen, könnten inkonsistente Daten liefern.

**Empfohlene Aenderungen:**
- Migration korrekt benennen und erstellen (z.B. `server/migrations/029_add_weekday_to_workplace_timeslots.sql`).
- In der Migration sicherstellen, dass die Spalte `AFTER label` eingefügt wird, um die bestehende Tabellenstruktur nicht zu brechen.
- Im TimeslotEditor.tsx die Wochentag-Auswahl als Select-Feld implementieren, das `null` für 'Alle Tage' und `0-6` für die Wochentage unterstützt.
- In der Listenansicht des TimeslotEditors den Wochentag als Kürzel (z.B. 'Mo', 'Di') oder 'Alle Tage' anzeigen.
- Unit-Tests für die neue Funktionalität ergänzen (z.B. Testen des Payloads mit `weekday: null` und `weekday: 0-6`).

## Vollstaendiges Output-Payload

```json
{
  "verdict": "approve_with_changes",
  "rationale": "Der Plan erweitert das Datenmodell und die UI konsistent mit den Projektkonventionen, weist jedoch formale und technische Risiken auf, die vor der Umsetzung behoben werden müssen. Die Komplexität ist als 'medium' einzustufen, da die Änderungen klar abgegrenzt sind und keine tiefgreifenden Architekturentscheidungen erfordern.",
  "must_follow": [
    "Migration muss eine eindeutige, aufsteigende Nummer erhalten (z.B. 029, falls nicht bereits vergeben).",
    "Spalte `weekday` muss als `TINYINT UNSIGNED NULL` mit Kommentar '0=Montag, ..., 6=Sonntag, NULL=alle Tage' definiert werden.",
    "Schema-Registry in `server/utils/schema.ts` muss um das neue Feld erweitert werden, ohne bestehende Spalten zu ändern.",
    "TimeslotEditor.tsx darf nur die Interfaces `Timeslot` und `EditForm` um `weekday?: number | null` erweitern und muss die `DEFAULT_TEMPLATES` unverändert lassen.",
    "Keine Änderungen an der Scheduling-Logik oder neuen API-Endpunkten; weiterhin den generischen EntityClient verwenden.",
    "Bestehende Zeilen (NULL-Werte) müssen weiterhin als 'alle Tage' interpretiert werden."
  ],
  "must_avoid": [
    "Änderungen an bestehenden Migrationsdateien oder SharedTimeslotEditor.tsx.",
    "Unique-Constraints auf `(workplace_id, weekday)`, da dies bestehende NULL-Werte und Alt-Einträge brechen würde.",
    "Anpassungen der Scheduling-Logik – dies ist explizit nicht Teil des Tickets.",
    "Hinzufügen von nicht im Plan genannten Dateien (z.B. halluzinierte Migrationsdateien)."
  ],
  "doc_references": [
    "docs/database.md (für Migration-Konventionen)",
    "docs/architecture.md (für Schema-Registry-Regeln)",
    "docs/frontend.md (für UI-Erweiterungen und Komponenten-Design)"
  ],
  "rule_violations": [
    "Die im Plan genannte Migrationsdatei `server/migrations/029_add_workplace_timeslot_weekday.sql` existiert nicht und muss neu erstellt werden (Verstoß gegen 'keine Änderungen an bestehenden Migrationsdateien').",
    "Der Plan erwähnt eine 'weekday-Spalte' trotz vorheriger Verifizierung, dass diese nicht existiert – dies ist inkonsistent und muss korrigiert werden."
  ],
  "integration_risks": [
    "Die Scheduling-Logik filtert aktuell nicht nach `weekday`, wodurch mehrere Einträge für denselben Workplace fälschlich als gleichzeitig gültig interpretiert werden könnten. Dies ist ein bekanntes Risiko, das separat adressiert werden muss.",
    "Fehlende Unique-Constraints könnten zu Duplikaten führen, falls die UI nicht korrekt validiert.",
    "Bestehende Abfragen oder Clients, die das neue Feld nicht berücksichtigen, könnten inkonsistente Daten liefern."
  ],
  "recommended_changes": [
    "Migration korrekt benennen und erstellen (z.B. `server/migrations/029_add_weekday_to_workplace_timeslots.sql`).",
    "In der Migration sicherstellen, dass die Spalte `AFTER label` eingefügt wird, um die bestehende Tabellenstruktur nicht zu brechen.",
    "Im TimeslotEditor.tsx die Wochentag-Auswahl als Select-Feld implementieren, das `null` für 'Alle Tage' und `0-6` für die Wochentage unterstützt.",
    "In der Listenansicht des TimeslotEditors den Wochentag als Kürzel (z.B. 'Mo', 'Di') oder 'Alle Tage' anzeigen.",
    "Unit-Tests für die neue Funktionalität ergänzen (z.B. Testen des Payloads mit `weekday: null` und `weekday: 0-6`)."
  ],
  "recommended_complexity": "medium",
  "complexity_rationale": "Die Änderungen sind auf das Datenmodell und eine einzelne UI-Komponente beschränkt, erfordern keine neuen API-Endpunkte oder komplexe Logik.",
  "open_questions": [],
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `medium`\n_Die Änderungen sind auf das Datenmodell und eine einzelne UI-Komponente beschränkt, erfordern keine neuen API-Endpunkte oder komplexe Logik._\n\nDer Plan erweitert das Datenmodell und die UI konsistent mit den Projektkonventionen, weist jedoch formale und technische Risiken auf, die vor der Umsetzung behoben werden müssen. Die Komplexität ist als 'medium' einzustufen, da die Änderungen klar abgegrenzt sind und keine tiefgreifenden Architekturentscheidungen erfordern.\n\n**MUST FOLLOW:**\n- Migration muss eine eindeutige, aufsteigende Nummer erhalten (z.B. 029, falls nicht bereits vergeben).\n- Spalte `weekday` muss als `TINYINT UNSIGNED NULL` mit Kommentar '0=Montag, ..., 6=Sonntag, NULL=alle Tage' definiert werden.\n- Schema-Registry in `server/utils/schema.ts` muss um das neue Feld erweitert werden, ohne bestehende Spalten zu ändern.\n- TimeslotEditor.tsx darf nur die Interfaces `Timeslot` und `EditForm` um `weekday?: number | null` erweitern und muss die `DEFAULT_TEMPLATES` unverändert lassen.\n- Keine Änderungen an der Scheduling-Logik oder neuen API-Endpunkten; weiterhin den generischen EntityClient verwenden.\n- Bestehende Zeilen (NULL-Werte) müssen weiterhin als 'alle Tage' interpretiert werden.\n\n**MUST AVOID:**\n- Änderungen an bestehenden Migrationsdateien oder SharedTimeslotEditor.tsx.\n- Unique-Constraints auf `(workplace_id, weekday)`, da dies bestehende NULL-Werte und Alt-Einträge brechen würde.\n- Anpassungen der Scheduling-Logik – dies ist explizit nicht Teil des Tickets.\n- Hinzufügen von nicht im Plan genannten Dateien (z.B. halluzinierte Migrationsdateien).\n\n**Regelverletzungen:**\n- Die im Plan genannte Migrationsdatei `server/migrations/029_add_workplace_timeslot_weekday.sql` existiert nicht und muss neu erstellt werden (Verstoß gegen 'keine Änderungen an bestehenden Migrationsdateien').\n- Der Plan erwähnt eine 'weekday-Spalte' trotz vorheriger Verifizierung, dass diese nicht existiert – dies ist inkonsistent und muss korrigiert werden.\n\n**Integrations-Risiken:**\n- Die Scheduling-Logik filtert aktuell nicht nach `weekday`, wodurch mehrere Einträge für denselben Workplace fälschlich als gleichzeitig gültig interpretiert werden könnten. Dies ist ein bekanntes Risiko, das separat adressiert werden muss.\n- Fehlende Unique-Constraints könnten zu Duplikaten führen, falls die UI nicht korrekt validiert.\n- Bestehende Abfragen oder Clients, die das neue Feld nicht berücksichtigen, könnten inkonsistente Daten liefern.\n\n**Empfohlene Aenderungen:**\n- Migration korrekt benennen und erstellen (z.B. `server/migrations/029_add_weekday_to_workplace_timeslots.sql`).\n- In der Migration sicherstellen, dass die Spalte `AFTER label` eingefügt wird, um die bestehende Tabellenstruktur nicht zu brechen.\n- Im TimeslotEditor.tsx die Wochentag-Auswahl als Select-Feld implementieren, das `null` für 'Alle Tage' und `0-6` für die Wochentage unterstützt.\n- In der Listenansicht des TimeslotEditors den Wochentag als Kürzel (z.B. 'Mo', 'Di') oder 'Alle Tage' anzeigen.\n- Unit-Tests für die neue Funktionalität ergänzen (z.B. Testen des Payloads mit `weekday: null` und `weekday: 0-6`).",
  "_artifacts": [
    {
      "kind": "integration_assessment",
      "filename": "integration_assessment.md",
      "content": "**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `medium`\n_Die Änderungen sind auf das Datenmodell und eine einzelne UI-Komponente beschränkt, erfordern keine neuen API-Endpunkte oder komplexe Logik._\n\nDer Plan erweitert das Datenmodell und die UI konsistent mit den Projektkonventionen, weist jedoch formale und technische Risiken auf, die vor der Umsetzung behoben werden müssen. Die Komplexität ist als 'medium' einzustufen, da die Änderungen klar abgegrenzt sind und keine tiefgreifenden Architekturentscheidungen erfordern.\n\n**MUST FOLLOW:**\n- Migration muss eine eindeutige, aufsteigende Nummer erhalten (z.B. 029, falls nicht bereits vergeben).\n- Spalte `weekday` muss als `TINYINT UNSIGNED NULL` mit Kommentar '0=Montag, ..., 6=Sonntag, NULL=alle Tage' definiert werden.\n- Schema-Registry in `server/utils/schema.ts` muss um das neue Feld erweitert werden, ohne bestehende Spalten zu ändern.\n- TimeslotEditor.tsx darf nur die Interfaces `Timeslot` und `EditForm` um `weekday?: number | null` erweitern und muss die `DEFAULT_TEMPLATES` unverändert lassen.\n- Keine Änderungen an der Scheduling-Logik oder neuen API-Endpunkten; weiterhin den generischen EntityClient verwenden.\n- Bestehende Zeilen (NULL-Werte) müssen weiterhin als 'alle Tage' interpretiert werden.\n\n**MUST AVOID:**\n- Änderungen an bestehenden Migrationsdateien oder SharedTimeslotEditor.tsx.\n- Unique-Constraints auf `(workplace_id, weekday)`, da dies bestehende NULL-Werte und Alt-Einträge brechen würde.\n- Anpassungen der Scheduling-Logik – dies ist explizit nicht Teil des Tickets.\n- Hinzufügen von nicht im Plan genannten Dateien (z.B. halluzinierte Migrationsdateien).\n\n**Regelverletzungen:**\n- Die im Plan genannte Migrationsdatei `server/migrations/029_add_workplace_timeslot_weekday.sql` existiert nicht und muss neu erstellt werden (Verstoß gegen 'keine Änderungen an bestehenden Migrationsdateien').\n- Der Plan erwähnt eine 'weekday-Spalte' trotz vorheriger Verifizierung, dass diese nicht existiert – dies ist inkonsistent und muss korrigiert werden.\n\n**Integrations-Risiken:**\n- Die Scheduling-Logik filtert aktuell nicht nach `weekday`, wodurch mehrere Einträge für denselben Workplace fälschlich als gleichzeitig gültig interpretiert werden könnten. Dies ist ein bekanntes Risiko, das separat adressiert werden muss.\n- Fehlende Unique-Constraints könnten zu Duplikaten führen, falls die UI nicht korrekt validiert.\n- Bestehende Abfragen oder Clients, die das neue Feld nicht berücksichtigen, könnten inkonsistente Daten liefern.\n\n**Empfohlene Aenderungen:**\n- Migration korrekt benennen und erstellen (z.B. `server/migrations/029_add_weekday_to_workplace_timeslots.sql`).\n- In der Migration sicherstellen, dass die Spalte `AFTER label` eingefügt wird, um die bestehende Tabellenstruktur nicht zu brechen.\n- Im TimeslotEditor.tsx die Wochentag-Auswahl als Select-Feld implementieren, das `null` für 'Alle Tage' und `0-6` für die Wochentage unterstützt.\n- In der Listenansicht des TimeslotEditors den Wochentag als Kürzel (z.B. 'Mo', 'Di') oder 'Alle Tage' anzeigen.\n- Unit-Tests für die neue Funktionalität ergänzen (z.B. Testen des Payloads mit `weekday: null` und `weekday: 0-6`)."
    }
  ]
}
```
