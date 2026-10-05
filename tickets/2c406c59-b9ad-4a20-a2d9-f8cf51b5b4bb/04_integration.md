# Integration Reviewer

- Ticket: #2c406c59-b9ad-4a20-a2d9-f8cf51b5b4bb — Arbeitszeiten bei Pool-Diensten übertragen
- Stage: `integration`
- Status: `done`
- Bearbeiter: Integration-Bot (ai)
- Provider/Modell: `openai_local` / `local`
- Gestartet: 2026-09-24 10:28:20
- Beendet: 2026-09-24 10:32:50
- Dauer: 83148 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Verdict:** `approve_with_changes`
**Empfohlener Coding-Level:** `high`
_Drei Dateien betroffen mit ineinandergreifendem State-Flow (useDragHandlers → ScheduleBoard → Dialog → Rueckruf zu useDragHandlers), unklarer Dependency (getTimeslotDerivedTimeRange), und ein 2800-Zeilen-File das minimal modifiziert werden muss – klassische Multi-Module-Integrationsaufgabe mit Unterbrechung eines bestehenden Flows._

Der Plan folgt einem klaren, architektonisch sinnvollen Muster (Interrupt-Dialog bei Konflikt, dann Fortsetzung des bestehenden Flows). Die Änderungen bleiben lokal im schedule-Modul und respektieren die bestehende Komponentenhierarchie. HOWEVER: Das Dokument enthält einen widersprüchlichen Constraint (useDragHandlers.ts wird als 'halluziniert' markiert, aber gleichzeitig in Symbols-to-preserve aufgeführt und per Import in ScheduleBoard.tsx als existierend verifiziert). Zudem ist der kritische Dependency `getTimeslotDerivedTimeRange` nicht verifiziert (Confidence: low), was ein erhebliches Implementierungsrisiko darstellt.

**MUST FOLLOW:**
- useDragHandlers.ts EXISTIERT im Repo (importiert in ScheduleBoard.tsx Zeile mit `import { useDragHandlers } from './useDragHandlers'`) – NICHT als neue Datei anlegen, sondern bestehende Datei modifizieren
- Bestehenden handleDropFromPool-Flow NICHT modifizieren – nur davor/danach einen Interrupt einfügen
- FTE-Skalierung muss auf tatsächlicher vorhandener Funktion/Logik basieren – vor Implementierung den echten Funktionsnamen in scheduleBoardHelpers.ts oder timeslotSelectionUtils.ts verifizieren
- timeConflict-State via das vom bestehenden Code bevorzugte Muster kommunizieren (Props/Callback wenn useDragHandlers ein Hook mit Rückgabewerten ist, NICHT Context erfinden wenn nicht nötig)
- Dialog-Titel exakt: 'Springer hat andere Arbeitszeiten angegeben. Springer-Arbeitszeiten übernehmen?'
- rotationAssignmentDialog ohne Checkbox muss weiterhin exakt wie bisher funktionieren (default false)

**MUST AVOID:**
- Eigene FTE-Skalierungslogik duplicieren – vorhandene Timeslot-Hilfsfunktionen wiederverwenden
- In ScheduleBoard.tsx mehr als die minimal nötigen Zeilen ändern (2800+ Zeilen Datei) – State + Dialog-Render nur am richtigen Ort einfügen
- handleDropFromPool MEHRFACH aufrufen – bei 'Ja' ODER 'Nein' genau EINMAL
- Neue DB-Felder erfinden – target_hours_per_week ist das einzige massgebliche Feld
- useDragHandlers.ts als 'halluziniert' ignorieren (Constraint-Widerspruch im Plan beachten)
- In useDragHandlers.ts den gesamten Drop-Flow umschreiben – nur eine IF-Verzweigung vor dem bestehenden handleDropFromPool-Aufruf ergänzen

**Regelverletzungen:**
- PLAN-WIDERSPRUCH: Constraint 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' widerspricht der Resolver-Verifikation (high confidence: Datei existiert) und dem 'Symbols to preserve'-Eintrag – muss korrigiert werden
- PLAN-WIDERSPRUCH: getTimeslotDerivedTimeRange wird im Plan als bestehende Funktion vorausgesetzt, ist aber nicht verifiziert (Resolver-Confidence: low) – Coder muss Fallback vorbereiten

**Integrations-Risiken:**
- KRITISCH: getTimeslotDerivedTimeRange existiert moeglicherweise NICHT unter diesem Namen – coder muss den echten Export in scheduleBoardHelpers.ts/timeslotSelectionUtils.ts finden oder ggf. selbst implementieren
- Mittel: ScheduleBoard.tsx (2800+ Zeilen) – State-Hinzufuegung kann an falscher Stelle side effects ausloesen
- Mittel: workplaceLinks-Erkennung mehrstufig – wenn Verknuepfungen transitiv sind, reicht ein simpler IsLinked-Check nicht
- Gering: useDragHandlers-Rueckgabewerte erweitern (neue State-Keys) koennte Destrukturierung in ScheduleBoard.tsx betreffen
- Gering: TimeConflictDialog als neuer Modal-Dialog – muss sich in bestehendes z-Index/Layout-System einpassen

**Empfohlene Aenderungen:**
- CONSTRAINT-KORREKTUR: 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' aus den Constraints entfernen – die Datei existiert (confirmed by resolver, high confidence)
- VOR Implementierung Schritt 1: Coder muss den echten Funktionsnamen fuer FTE-Skalierung in scheduleBoardHelpers.ts verifizieren – wenn getTimeslotDerivedTimeRange nicht existiert, eine minimal eigene Hilfsfunktion `computeIndividualTimeRange(defaultStart, defaultEnd, fte)` in derselben Datei anlegen
- VOR Implementierung Schritt 3: Coder muss die Rueckgabe-Signatur von useDragHandlers pruefen und den timeConflict-State dem bestehenden Muster folgend durchreichen (vermutlich zustandsbasiert im Hook selbst, mit setState-Funktion die ScheduleBoard nutzt)
- In Schritt 4: TimeConflictDialog als separate kleine Komponente in eigenem File anlegen (z.B. src/components/schedule/TimeConflictDialog.tsx) statt inline in ScheduleBoard.tsx – haelt die 2800-Datei schlank
- In Schritt 3: Die 'Abweichung > 30 Minuten'-Schwelle als benannte Konstante (TIME_CONFLICT_THRESHOLD_MINUTES) im schedule-Modul definieren fuerspaeteres Tuning

## Vollstaendiges Output-Payload

```json
{
  "verdict": "approve_with_changes",
  "rationale": "Der Plan folgt einem klaren, architektonisch sinnvollen Muster (Interrupt-Dialog bei Konflikt, dann Fortsetzung des bestehenden Flows). Die Änderungen bleiben lokal im schedule-Modul und respektieren die bestehende Komponentenhierarchie. HOWEVER: Das Dokument enthält einen widersprüchlichen Constraint (useDragHandlers.ts wird als 'halluziniert' markiert, aber gleichzeitig in Symbols-to-preserve aufgeführt und per Import in ScheduleBoard.tsx als existierend verifiziert). Zudem ist der kritische Dependency `getTimeslotDerivedTimeRange` nicht verifiziert (Confidence: low), was ein erhebliches Implementierungsrisiko darstellt.",
  "must_follow": [
    "useDragHandlers.ts EXISTIERT im Repo (importiert in ScheduleBoard.tsx Zeile mit `import { useDragHandlers } from './useDragHandlers'`) – NICHT als neue Datei anlegen, sondern bestehende Datei modifizieren",
    "Bestehenden handleDropFromPool-Flow NICHT modifizieren – nur davor/danach einen Interrupt einfügen",
    "FTE-Skalierung muss auf tatsächlicher vorhandener Funktion/Logik basieren – vor Implementierung den echten Funktionsnamen in scheduleBoardHelpers.ts oder timeslotSelectionUtils.ts verifizieren",
    "timeConflict-State via das vom bestehenden Code bevorzugte Muster kommunizieren (Props/Callback wenn useDragHandlers ein Hook mit Rückgabewerten ist, NICHT Context erfinden wenn nicht nötig)",
    "Dialog-Titel exakt: 'Springer hat andere Arbeitszeiten angegeben. Springer-Arbeitszeiten übernehmen?'",
    "rotationAssignmentDialog ohne Checkbox muss weiterhin exakt wie bisher funktionieren (default false)"
  ],
  "must_avoid": [
    "Eigene FTE-Skalierungslogik duplicieren – vorhandene Timeslot-Hilfsfunktionen wiederverwenden",
    "In ScheduleBoard.tsx mehr als die minimal nötigen Zeilen ändern (2800+ Zeilen Datei) – State + Dialog-Render nur am richtigen Ort einfügen",
    "handleDropFromPool MEHRFACH aufrufen – bei 'Ja' ODER 'Nein' genau EINMAL",
    "Neue DB-Felder erfinden – target_hours_per_week ist das einzige massgebliche Feld",
    "useDragHandlers.ts als 'halluziniert' ignorieren (Constraint-Widerspruch im Plan beachten)",
    "In useDragHandlers.ts den gesamten Drop-Flow umschreiben – nur eine IF-Verzweigung vor dem bestehenden handleDropFromPool-Aufruf ergänzen"
  ],
  "doc_references": [],
  "rule_violations": [
    "PLAN-WIDERSPRUCH: Constraint 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' widerspricht der Resolver-Verifikation (high confidence: Datei existiert) und dem 'Symbols to preserve'-Eintrag – muss korrigiert werden",
    "PLAN-WIDERSPRUCH: getTimeslotDerivedTimeRange wird im Plan als bestehende Funktion vorausgesetzt, ist aber nicht verifiziert (Resolver-Confidence: low) – Coder muss Fallback vorbereiten"
  ],
  "integration_risks": [
    "KRITISCH: getTimeslotDerivedTimeRange existiert moeglicherweise NICHT unter diesem Namen – coder muss den echten Export in scheduleBoardHelpers.ts/timeslotSelectionUtils.ts finden oder ggf. selbst implementieren",
    "Mittel: ScheduleBoard.tsx (2800+ Zeilen) – State-Hinzufuegung kann an falscher Stelle side effects ausloesen",
    "Mittel: workplaceLinks-Erkennung mehrstufig – wenn Verknuepfungen transitiv sind, reicht ein simpler IsLinked-Check nicht",
    "Gering: useDragHandlers-Rueckgabewerte erweitern (neue State-Keys) koennte Destrukturierung in ScheduleBoard.tsx betreffen",
    "Gering: TimeConflictDialog als neuer Modal-Dialog – muss sich in bestehendes z-Index/Layout-System einpassen"
  ],
  "recommended_changes": [
    "CONSTRAINT-KORREKTUR: 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' aus den Constraints entfernen – die Datei existiert (confirmed by resolver, high confidence)",
    "VOR Implementierung Schritt 1: Coder muss den echten Funktionsnamen fuer FTE-Skalierung in scheduleBoardHelpers.ts verifizieren – wenn getTimeslotDerivedTimeRange nicht existiert, eine minimal eigene Hilfsfunktion `computeIndividualTimeRange(defaultStart, defaultEnd, fte)` in derselben Datei anlegen",
    "VOR Implementierung Schritt 3: Coder muss die Rueckgabe-Signatur von useDragHandlers pruefen und den timeConflict-State dem bestehenden Muster folgend durchreichen (vermutlich zustandsbasiert im Hook selbst, mit setState-Funktion die ScheduleBoard nutzt)",
    "In Schritt 4: TimeConflictDialog als separate kleine Komponente in eigenem File anlegen (z.B. src/components/schedule/TimeConflictDialog.tsx) statt inline in ScheduleBoard.tsx – haelt die 2800-Datei schlank",
    "In Schritt 3: Die 'Abweichung > 30 Minuten'-Schwelle als benannte Konstante (TIME_CONFLICT_THRESHOLD_MINUTES) im schedule-Modul definieren fuerspaeteres Tuning"
  ],
  "recommended_complexity": "high",
  "complexity_rationale": "Drei Dateien betroffen mit ineinandergreifendem State-Flow (useDragHandlers → ScheduleBoard → Dialog → Rueckruf zu useDragHandlers), unklarer Dependency (getTimeslotDerivedTimeRange), und ein 2800-Zeilen-File das minimal modifiziert werden muss – klassische Multi-Module-Integrationsaufgabe mit Unterbrechung eines bestehenden Flows.",
  "open_questions": [],
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `high`\n_Drei Dateien betroffen mit ineinandergreifendem State-Flow (useDragHandlers → ScheduleBoard → Dialog → Rueckruf zu useDragHandlers), unklarer Dependency (getTimeslotDerivedTimeRange), und ein 2800-Zeilen-File das minimal modifiziert werden muss – klassische Multi-Module-Integrationsaufgabe mit Unterbrechung eines bestehenden Flows._\n\nDer Plan folgt einem klaren, architektonisch sinnvollen Muster (Interrupt-Dialog bei Konflikt, dann Fortsetzung des bestehenden Flows). Die Änderungen bleiben lokal im schedule-Modul und respektieren die bestehende Komponentenhierarchie. HOWEVER: Das Dokument enthält einen widersprüchlichen Constraint (useDragHandlers.ts wird als 'halluziniert' markiert, aber gleichzeitig in Symbols-to-preserve aufgeführt und per Import in ScheduleBoard.tsx als existierend verifiziert). Zudem ist der kritische Dependency `getTimeslotDerivedTimeRange` nicht verifiziert (Confidence: low), was ein erhebliches Implementierungsrisiko darstellt.\n\n**MUST FOLLOW:**\n- useDragHandlers.ts EXISTIERT im Repo (importiert in ScheduleBoard.tsx Zeile mit `import { useDragHandlers } from './useDragHandlers'`) – NICHT als neue Datei anlegen, sondern bestehende Datei modifizieren\n- Bestehenden handleDropFromPool-Flow NICHT modifizieren – nur davor/danach einen Interrupt einfügen\n- FTE-Skalierung muss auf tatsächlicher vorhandener Funktion/Logik basieren – vor Implementierung den echten Funktionsnamen in scheduleBoardHelpers.ts oder timeslotSelectionUtils.ts verifizieren\n- timeConflict-State via das vom bestehenden Code bevorzugte Muster kommunizieren (Props/Callback wenn useDragHandlers ein Hook mit Rückgabewerten ist, NICHT Context erfinden wenn nicht nötig)\n- Dialog-Titel exakt: 'Springer hat andere Arbeitszeiten angegeben. Springer-Arbeitszeiten übernehmen?'\n- rotationAssignmentDialog ohne Checkbox muss weiterhin exakt wie bisher funktionieren (default false)\n\n**MUST AVOID:**\n- Eigene FTE-Skalierungslogik duplicieren – vorhandene Timeslot-Hilfsfunktionen wiederverwenden\n- In ScheduleBoard.tsx mehr als die minimal nötigen Zeilen ändern (2800+ Zeilen Datei) – State + Dialog-Render nur am richtigen Ort einfügen\n- handleDropFromPool MEHRFACH aufrufen – bei 'Ja' ODER 'Nein' genau EINMAL\n- Neue DB-Felder erfinden – target_hours_per_week ist das einzige massgebliche Feld\n- useDragHandlers.ts als 'halluziniert' ignorieren (Constraint-Widerspruch im Plan beachten)\n- In useDragHandlers.ts den gesamten Drop-Flow umschreiben – nur eine IF-Verzweigung vor dem bestehenden handleDropFromPool-Aufruf ergänzen\n\n**Regelverletzungen:**\n- PLAN-WIDERSPRUCH: Constraint 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' widerspricht der Resolver-Verifikation (high confidence: Datei existiert) und dem 'Symbols to preserve'-Eintrag – muss korrigiert werden\n- PLAN-WIDERSPRUCH: getTimeslotDerivedTimeRange wird im Plan als bestehende Funktion vorausgesetzt, ist aber nicht verifiziert (Resolver-Confidence: low) – Coder muss Fallback vorbereiten\n\n**Integrations-Risiken:**\n- KRITISCH: getTimeslotDerivedTimeRange existiert moeglicherweise NICHT unter diesem Namen – coder muss den echten Export in scheduleBoardHelpers.ts/timeslotSelectionUtils.ts finden oder ggf. selbst implementieren\n- Mittel: ScheduleBoard.tsx (2800+ Zeilen) – State-Hinzufuegung kann an falscher Stelle side effects ausloesen\n- Mittel: workplaceLinks-Erkennung mehrstufig – wenn Verknuepfungen transitiv sind, reicht ein simpler IsLinked-Check nicht\n- Gering: useDragHandlers-Rueckgabewerte erweitern (neue State-Keys) koennte Destrukturierung in ScheduleBoard.tsx betreffen\n- Gering: TimeConflictDialog als neuer Modal-Dialog – muss sich in bestehendes z-Index/Layout-System einpassen\n\n**Empfohlene Aenderungen:**\n- CONSTRAINT-KORREKTUR: 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' aus den Constraints entfernen – die Datei existiert (confirmed by resolver, high confidence)\n- VOR Implementierung Schritt 1: Coder muss den echten Funktionsnamen fuer FTE-Skalierung in scheduleBoardHelpers.ts verifizieren – wenn getTimeslotDerivedTimeRange nicht existiert, eine minimal eigene Hilfsfunktion `computeIndividualTimeRange(defaultStart, defaultEnd, fte)` in derselben Datei anlegen\n- VOR Implementierung Schritt 3: Coder muss die Rueckgabe-Signatur von useDragHandlers pruefen und den timeConflict-State dem bestehenden Muster folgend durchreichen (vermutlich zustandsbasiert im Hook selbst, mit setState-Funktion die ScheduleBoard nutzt)\n- In Schritt 4: TimeConflictDialog als separate kleine Komponente in eigenem File anlegen (z.B. src/components/schedule/TimeConflictDialog.tsx) statt inline in ScheduleBoard.tsx – haelt die 2800-Datei schlank\n- In Schritt 3: Die 'Abweichung > 30 Minuten'-Schwelle als benannte Konstante (TIME_CONFLICT_THRESHOLD_MINUTES) im schedule-Modul definieren fuerspaeteres Tuning",
  "_artifacts": [
    {
      "kind": "integration_assessment",
      "filename": "integration_assessment.md",
      "content": "**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `high`\n_Drei Dateien betroffen mit ineinandergreifendem State-Flow (useDragHandlers → ScheduleBoard → Dialog → Rueckruf zu useDragHandlers), unklarer Dependency (getTimeslotDerivedTimeRange), und ein 2800-Zeilen-File das minimal modifiziert werden muss – klassische Multi-Module-Integrationsaufgabe mit Unterbrechung eines bestehenden Flows._\n\nDer Plan folgt einem klaren, architektonisch sinnvollen Muster (Interrupt-Dialog bei Konflikt, dann Fortsetzung des bestehenden Flows). Die Änderungen bleiben lokal im schedule-Modul und respektieren die bestehende Komponentenhierarchie. HOWEVER: Das Dokument enthält einen widersprüchlichen Constraint (useDragHandlers.ts wird als 'halluziniert' markiert, aber gleichzeitig in Symbols-to-preserve aufgeführt und per Import in ScheduleBoard.tsx als existierend verifiziert). Zudem ist der kritische Dependency `getTimeslotDerivedTimeRange` nicht verifiziert (Confidence: low), was ein erhebliches Implementierungsrisiko darstellt.\n\n**MUST FOLLOW:**\n- useDragHandlers.ts EXISTIERT im Repo (importiert in ScheduleBoard.tsx Zeile mit `import { useDragHandlers } from './useDragHandlers'`) – NICHT als neue Datei anlegen, sondern bestehende Datei modifizieren\n- Bestehenden handleDropFromPool-Flow NICHT modifizieren – nur davor/danach einen Interrupt einfügen\n- FTE-Skalierung muss auf tatsächlicher vorhandener Funktion/Logik basieren – vor Implementierung den echten Funktionsnamen in scheduleBoardHelpers.ts oder timeslotSelectionUtils.ts verifizieren\n- timeConflict-State via das vom bestehenden Code bevorzugte Muster kommunizieren (Props/Callback wenn useDragHandlers ein Hook mit Rückgabewerten ist, NICHT Context erfinden wenn nicht nötig)\n- Dialog-Titel exakt: 'Springer hat andere Arbeitszeiten angegeben. Springer-Arbeitszeiten übernehmen?'\n- rotationAssignmentDialog ohne Checkbox muss weiterhin exakt wie bisher funktionieren (default false)\n\n**MUST AVOID:**\n- Eigene FTE-Skalierungslogik duplicieren – vorhandene Timeslot-Hilfsfunktionen wiederverwenden\n- In ScheduleBoard.tsx mehr als die minimal nötigen Zeilen ändern (2800+ Zeilen Datei) – State + Dialog-Render nur am richtigen Ort einfügen\n- handleDropFromPool MEHRFACH aufrufen – bei 'Ja' ODER 'Nein' genau EINMAL\n- Neue DB-Felder erfinden – target_hours_per_week ist das einzige massgebliche Feld\n- useDragHandlers.ts als 'halluziniert' ignorieren (Constraint-Widerspruch im Plan beachten)\n- In useDragHandlers.ts den gesamten Drop-Flow umschreiben – nur eine IF-Verzweigung vor dem bestehenden handleDropFromPool-Aufruf ergänzen\n\n**Regelverletzungen:**\n- PLAN-WIDERSPRUCH: Constraint 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' widerspricht der Resolver-Verifikation (high confidence: Datei existiert) und dem 'Symbols to preserve'-Eintrag – muss korrigiert werden\n- PLAN-WIDERSPRUCH: getTimeslotDerivedTimeRange wird im Plan als bestehende Funktion vorausgesetzt, ist aber nicht verifiziert (Resolver-Confidence: low) – Coder muss Fallback vorbereiten\n\n**Integrations-Risiken:**\n- KRITISCH: getTimeslotDerivedTimeRange existiert moeglicherweise NICHT unter diesem Namen – coder muss den echten Export in scheduleBoardHelpers.ts/timeslotSelectionUtils.ts finden oder ggf. selbst implementieren\n- Mittel: ScheduleBoard.tsx (2800+ Zeilen) – State-Hinzufuegung kann an falscher Stelle side effects ausloesen\n- Mittel: workplaceLinks-Erkennung mehrstufig – wenn Verknuepfungen transitiv sind, reicht ein simpler IsLinked-Check nicht\n- Gering: useDragHandlers-Rueckgabewerte erweitern (neue State-Keys) koennte Destrukturierung in ScheduleBoard.tsx betreffen\n- Gering: TimeConflictDialog als neuer Modal-Dialog – muss sich in bestehendes z-Index/Layout-System einpassen\n\n**Empfohlene Aenderungen:**\n- CONSTRAINT-KORREKTUR: 'HALLUZINIERTE DATEI ENTFERNT: useDragHandlers.ts' aus den Constraints entfernen – die Datei existiert (confirmed by resolver, high confidence)\n- VOR Implementierung Schritt 1: Coder muss den echten Funktionsnamen fuer FTE-Skalierung in scheduleBoardHelpers.ts verifizieren – wenn getTimeslotDerivedTimeRange nicht existiert, eine minimal eigene Hilfsfunktion `computeIndividualTimeRange(defaultStart, defaultEnd, fte)` in derselben Datei anlegen\n- VOR Implementierung Schritt 3: Coder muss die Rueckgabe-Signatur von useDragHandlers pruefen und den timeConflict-State dem bestehenden Muster folgend durchreichen (vermutlich zustandsbasiert im Hook selbst, mit setState-Funktion die ScheduleBoard nutzt)\n- In Schritt 4: TimeConflictDialog als separate kleine Komponente in eigenem File anlegen (z.B. src/components/schedule/TimeConflictDialog.tsx) statt inline in ScheduleBoard.tsx – haelt die 2800-Datei schlank\n- In Schritt 3: Die 'Abweichung > 30 Minuten'-Schwelle als benannte Konstante (TIME_CONFLICT_THRESHOLD_MINUTES) im schedule-Modul definieren fuerspaeteres Tuning"
    }
  ]
}
```
