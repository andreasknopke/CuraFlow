# Integration Reviewer

- Ticket: #de307b2c-c8cb-4f01-a2dd-76400d05ebc0 — Löschen von Urlaubswünschen nicht intuitiv
- Stage: `integration`
- Status: `done`
- Bearbeiter: Integration-Bot (ai)
- Provider/Modell: `openai_local` / `local`
- Gestartet: 2026-09-23 10:34:17
- Beendet: 2026-09-23 10:38:44
- Dauer: 78769 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Verdict:** `reject`
**Empfohlener Coding-Level:** `medium`
_Sobald der korrekte Zielpfad identifiziert ist, ist die Implementierung mechanisch: Button in bestehende Wish-Ansicht einfügen, bestehenden dbProxy-Endpoint aufrufen, Permission wird serverseitig bereits geprüft. Kein Architekturbeschluss nötig._

Der Plan ist nicht umsetzbar innerhalb seiner eigenen Constraints. Die drei erlaubten Zielpfade (autoFrei.ts = Auto-Frei-Kalkulator, AbsenceReport.tsx = Statistik-Report, ConflictDialog.tsx = Konflikt-Dialog) enthalten keine Button-Render-Logik für die Urlaubswunsch-Ansicht. Der Plan selbst bestätigt dies ('Die belegten Zielpfade enthalten vermutlich NICHT die konkrete Button-Render-Logik'). Das Ergebnis wäre ein No-Op. Zudem ist die Permission-Architektur falsch verstanden: Das System nutzt serverseitige zentrale Permission-Keys via server/utils/permissions.ts, keine clientseitigen isAdmin-Checks in Utilities.

**MUST FOLLOW:**
- Permission-Checks laufen serverseitig über server/utils/permissions.ts (requirePermission-Middleware) – KEINE isAdmin-Prüfungen clientseitig einbauen
- Löschen erfolgt über POST /api/db mit Body { action: 'delete', entity: 'WishRequest', id: '...' } – keine eigene DELETE-Route anlegen
- Pending-Wünsche dürfen vom Besitzer selbst gelöscht werden – approvalWriteRequiresPermission() greift nur bei bereits entschiedenen Records (approved/rejected)
- Bestehende Admin-Funktionalität (can_approve_wishes etc.) muss unverändert bleiben
- Die tatsächliche Insertionsstelle liegt im src/components/wishlist/-Verzeichnis, NICHT in utils/ oder statistics/

**MUST AVOID:**
- Inline isAdmin- oder rollenbasierte Prüfungen in Client-Komponenten – das Projekt nutzt ausschließlich serverseitige Permission-Keys
- Erzwungene Änderungen an Dateien, die keine UI-Button-Logik für die Wunsch-Ansicht enthalten (autoFrei.ts, AbsenceReport.tsx, ConflictDialog.tsx)
- Neue API-Endpoints für das Löschen anlegen – der generische dbProxy-Endpoint deckt dies ab
- Die Datei autoFrei.ts für UI-Button-Logik zweckentfremden – sie ist ein reiner Dat-Kalkulator
- AbsenceReport.tsx modifizieren – es handelt sich um einen Statistik-Report, nicht um die Wunsch-Ansicht
- ConflictDialog.tsx als Insertionsstelle für einen 'Löschen'-Button der Wunsch-Ansicht missbrauchen – er zeigt Konflikte an, nicht die Wunschliste

**Regelverletzungen:**
- Evidence Contract verweist auf Dateien ohne Bezug zur Aufgabe (UI-Button in Wunsch-Ansicht) – die belegten Pfade sind thematisch falsch
- Plan basiert auf falscher Annahme, dass clientseitige isAdmin-Checks existieren würden (widerlegt durch Resolver: vollständige Server-seitige Zentralisierung)
- Plan enthält drei Schritte, die alle auf 'nicht finden → nichts tun' hinauslaufen – kein verwertbarer Implementierungsweg

**Integrations-Risiken:**
- Wenn der Coder den Plan ausführt, entsteht kein funktionaler Code – die Aufgabe bleibt unerfüllt
- Scope-Erweiterung auf src/components/wishlist/ ist zwingend notwendig, wird aber vom Evidence Contract blockiert – Blocker für die Implementierung
- Der tatsächliche Component, der eine Liste von Urlaubswünschen rendert (wo der Button hin muss), wurde nicht identifiziert – WishMonthOverview zeigt nur Kürzel-Overlay, WishRequestDialog ist der Erstellungsdialog
- Mögliche Datei: ein WishList-WishOverview-Component, der noch nicht gefunden wurde, oder WishMonthOverview.tsx muss selbst um Delete-Buttons erweitert werden

**Empfohlene Aenderungen:**
- Evidence Contract muss auf src/components/wishlist/ umgestellt werden – dort liegt die Wunsch-Ansicht
- Plan muss einen konkreten Insertionsort identifizieren (vermutlich WishMonthOverview.tsx renderCell oder ein separater WishList-Component) und dort einen 'Löschen'-Button für pending-Wünsche des aktuellen Users einfügen
- Client-seitig nur die API-Calls nutzen (POST /api/db mit action:'delete') – keine Permission-Logik im Client
- Die drei 'erlaubten Dateien' sollten durch src/components/wishlist/ ersetzt werden
- Plan-Schritte müssen konkret sein: UI-Button einfügen + API-Call implementieren + Bestätigungsdialog (optional)

## Vollstaendiges Output-Payload

```json
{
  "verdict": "reject",
  "rationale": "Der Plan ist nicht umsetzbar innerhalb seiner eigenen Constraints. Die drei erlaubten Zielpfade (autoFrei.ts = Auto-Frei-Kalkulator, AbsenceReport.tsx = Statistik-Report, ConflictDialog.tsx = Konflikt-Dialog) enthalten keine Button-Render-Logik für die Urlaubswunsch-Ansicht. Der Plan selbst bestätigt dies ('Die belegten Zielpfade enthalten vermutlich NICHT die konkrete Button-Render-Logik'). Das Ergebnis wäre ein No-Op. Zudem ist die Permission-Architektur falsch verstanden: Das System nutzt serverseitige zentrale Permission-Keys via server/utils/permissions.ts, keine clientseitigen isAdmin-Checks in Utilities.",
  "must_follow": [
    "Permission-Checks laufen serverseitig über server/utils/permissions.ts (requirePermission-Middleware) – KEINE isAdmin-Prüfungen clientseitig einbauen",
    "Löschen erfolgt über POST /api/db mit Body { action: 'delete', entity: 'WishRequest', id: '...' } – keine eigene DELETE-Route anlegen",
    "Pending-Wünsche dürfen vom Besitzer selbst gelöscht werden – approvalWriteRequiresPermission() greift nur bei bereits entschiedenen Records (approved/rejected)",
    "Bestehende Admin-Funktionalität (can_approve_wishes etc.) muss unverändert bleiben",
    "Die tatsächliche Insertionsstelle liegt im src/components/wishlist/-Verzeichnis, NICHT in utils/ oder statistics/"
  ],
  "must_avoid": [
    "Inline isAdmin- oder rollenbasierte Prüfungen in Client-Komponenten – das Projekt nutzt ausschließlich serverseitige Permission-Keys",
    "Erzwungene Änderungen an Dateien, die keine UI-Button-Logik für die Wunsch-Ansicht enthalten (autoFrei.ts, AbsenceReport.tsx, ConflictDialog.tsx)",
    "Neue API-Endpoints für das Löschen anlegen – der generische dbProxy-Endpoint deckt dies ab",
    "Die Datei autoFrei.ts für UI-Button-Logik zweckentfremden – sie ist ein reiner Dat-Kalkulator",
    "AbsenceReport.tsx modifizieren – es handelt sich um einen Statistik-Report, nicht um die Wunsch-Ansicht",
    "ConflictDialog.tsx als Insertionsstelle für einen 'Löschen'-Button der Wunsch-Ansicht missbrauchen – er zeigt Konflikte an, nicht die Wunschliste"
  ],
  "doc_references": [
    "server/utils/permissions.ts",
    "server/routes/dbProxy.ts",
    "server/utils/approvalPermission.ts",
    "src/components/wishlist/WishMonthOverview.tsx",
    "src/components/wishlist/WishRequestDialog.tsx"
  ],
  "rule_violations": [
    "Evidence Contract verweist auf Dateien ohne Bezug zur Aufgabe (UI-Button in Wunsch-Ansicht) – die belegten Pfade sind thematisch falsch",
    "Plan basiert auf falscher Annahme, dass clientseitige isAdmin-Checks existieren würden (widerlegt durch Resolver: vollständige Server-seitige Zentralisierung)",
    "Plan enthält drei Schritte, die alle auf 'nicht finden → nichts tun' hinauslaufen – kein verwertbarer Implementierungsweg"
  ],
  "integration_risks": [
    "Wenn der Coder den Plan ausführt, entsteht kein funktionaler Code – die Aufgabe bleibt unerfüllt",
    "Scope-Erweiterung auf src/components/wishlist/ ist zwingend notwendig, wird aber vom Evidence Contract blockiert – Blocker für die Implementierung",
    "Der tatsächliche Component, der eine Liste von Urlaubswünschen rendert (wo der Button hin muss), wurde nicht identifiziert – WishMonthOverview zeigt nur Kürzel-Overlay, WishRequestDialog ist der Erstellungsdialog",
    "Mögliche Datei: ein WishList-WishOverview-Component, der noch nicht gefunden wurde, oder WishMonthOverview.tsx muss selbst um Delete-Buttons erweitert werden"
  ],
  "recommended_changes": [
    "Evidence Contract muss auf src/components/wishlist/ umgestellt werden – dort liegt die Wunsch-Ansicht",
    "Plan muss einen konkreten Insertionsort identifizieren (vermutlich WishMonthOverview.tsx renderCell oder ein separater WishList-Component) und dort einen 'Löschen'-Button für pending-Wünsche des aktuellen Users einfügen",
    "Client-seitig nur die API-Calls nutzen (POST /api/db mit action:'delete') – keine Permission-Logik im Client",
    "Die drei 'erlaubten Dateien' sollten durch src/components/wishlist/ ersetzt werden",
    "Plan-Schritte müssen konkret sein: UI-Button einfügen + API-Call implementieren + Bestätigungsdialog (optional)"
  ],
  "recommended_complexity": "medium",
  "complexity_rationale": "Sobald der korrekte Zielpfad identifiziert ist, ist die Implementierung mechanisch: Button in bestehende Wish-Ansicht einfügen, bestehenden dbProxy-Endpoint aufrufen, Permission wird serverseitig bereits geprüft. Kein Architekturbeschluss nötig.",
  "open_questions": [],
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Verdict:** `reject`\n**Empfohlener Coding-Level:** `medium`\n_Sobald der korrekte Zielpfad identifiziert ist, ist die Implementierung mechanisch: Button in bestehende Wish-Ansicht einfügen, bestehenden dbProxy-Endpoint aufrufen, Permission wird serverseitig bereits geprüft. Kein Architekturbeschluss nötig._\n\nDer Plan ist nicht umsetzbar innerhalb seiner eigenen Constraints. Die drei erlaubten Zielpfade (autoFrei.ts = Auto-Frei-Kalkulator, AbsenceReport.tsx = Statistik-Report, ConflictDialog.tsx = Konflikt-Dialog) enthalten keine Button-Render-Logik für die Urlaubswunsch-Ansicht. Der Plan selbst bestätigt dies ('Die belegten Zielpfade enthalten vermutlich NICHT die konkrete Button-Render-Logik'). Das Ergebnis wäre ein No-Op. Zudem ist die Permission-Architektur falsch verstanden: Das System nutzt serverseitige zentrale Permission-Keys via server/utils/permissions.ts, keine clientseitigen isAdmin-Checks in Utilities.\n\n**MUST FOLLOW:**\n- Permission-Checks laufen serverseitig über server/utils/permissions.ts (requirePermission-Middleware) – KEINE isAdmin-Prüfungen clientseitig einbauen\n- Löschen erfolgt über POST /api/db mit Body { action: 'delete', entity: 'WishRequest', id: '...' } – keine eigene DELETE-Route anlegen\n- Pending-Wünsche dürfen vom Besitzer selbst gelöscht werden – approvalWriteRequiresPermission() greift nur bei bereits entschiedenen Records (approved/rejected)\n- Bestehende Admin-Funktionalität (can_approve_wishes etc.) muss unverändert bleiben\n- Die tatsächliche Insertionsstelle liegt im src/components/wishlist/-Verzeichnis, NICHT in utils/ oder statistics/\n\n**MUST AVOID:**\n- Inline isAdmin- oder rollenbasierte Prüfungen in Client-Komponenten – das Projekt nutzt ausschließlich serverseitige Permission-Keys\n- Erzwungene Änderungen an Dateien, die keine UI-Button-Logik für die Wunsch-Ansicht enthalten (autoFrei.ts, AbsenceReport.tsx, ConflictDialog.tsx)\n- Neue API-Endpoints für das Löschen anlegen – der generische dbProxy-Endpoint deckt dies ab\n- Die Datei autoFrei.ts für UI-Button-Logik zweckentfremden – sie ist ein reiner Dat-Kalkulator\n- AbsenceReport.tsx modifizieren – es handelt sich um einen Statistik-Report, nicht um die Wunsch-Ansicht\n- ConflictDialog.tsx als Insertionsstelle für einen 'Löschen'-Button der Wunsch-Ansicht missbrauchen – er zeigt Konflikte an, nicht die Wunschliste\n\n**Regelverletzungen:**\n- Evidence Contract verweist auf Dateien ohne Bezug zur Aufgabe (UI-Button in Wunsch-Ansicht) – die belegten Pfade sind thematisch falsch\n- Plan basiert auf falscher Annahme, dass clientseitige isAdmin-Checks existieren würden (widerlegt durch Resolver: vollständige Server-seitige Zentralisierung)\n- Plan enthält drei Schritte, die alle auf 'nicht finden → nichts tun' hinauslaufen – kein verwertbarer Implementierungsweg\n\n**Integrations-Risiken:**\n- Wenn der Coder den Plan ausführt, entsteht kein funktionaler Code – die Aufgabe bleibt unerfüllt\n- Scope-Erweiterung auf src/components/wishlist/ ist zwingend notwendig, wird aber vom Evidence Contract blockiert – Blocker für die Implementierung\n- Der tatsächliche Component, der eine Liste von Urlaubswünschen rendert (wo der Button hin muss), wurde nicht identifiziert – WishMonthOverview zeigt nur Kürzel-Overlay, WishRequestDialog ist der Erstellungsdialog\n- Mögliche Datei: ein WishList-WishOverview-Component, der noch nicht gefunden wurde, oder WishMonthOverview.tsx muss selbst um Delete-Buttons erweitert werden\n\n**Empfohlene Aenderungen:**\n- Evidence Contract muss auf src/components/wishlist/ umgestellt werden – dort liegt die Wunsch-Ansicht\n- Plan muss einen konkreten Insertionsort identifizieren (vermutlich WishMonthOverview.tsx renderCell oder ein separater WishList-Component) und dort einen 'Löschen'-Button für pending-Wünsche des aktuellen Users einfügen\n- Client-seitig nur die API-Calls nutzen (POST /api/db mit action:'delete') – keine Permission-Logik im Client\n- Die drei 'erlaubten Dateien' sollten durch src/components/wishlist/ ersetzt werden\n- Plan-Schritte müssen konkret sein: UI-Button einfügen + API-Call implementieren + Bestätigungsdialog (optional)",
  "_artifacts": [
    {
      "kind": "integration_assessment",
      "filename": "integration_assessment.md",
      "content": "**Verdict:** `reject`\n**Empfohlener Coding-Level:** `medium`\n_Sobald der korrekte Zielpfad identifiziert ist, ist die Implementierung mechanisch: Button in bestehende Wish-Ansicht einfügen, bestehenden dbProxy-Endpoint aufrufen, Permission wird serverseitig bereits geprüft. Kein Architekturbeschluss nötig._\n\nDer Plan ist nicht umsetzbar innerhalb seiner eigenen Constraints. Die drei erlaubten Zielpfade (autoFrei.ts = Auto-Frei-Kalkulator, AbsenceReport.tsx = Statistik-Report, ConflictDialog.tsx = Konflikt-Dialog) enthalten keine Button-Render-Logik für die Urlaubswunsch-Ansicht. Der Plan selbst bestätigt dies ('Die belegten Zielpfade enthalten vermutlich NICHT die konkrete Button-Render-Logik'). Das Ergebnis wäre ein No-Op. Zudem ist die Permission-Architektur falsch verstanden: Das System nutzt serverseitige zentrale Permission-Keys via server/utils/permissions.ts, keine clientseitigen isAdmin-Checks in Utilities.\n\n**MUST FOLLOW:**\n- Permission-Checks laufen serverseitig über server/utils/permissions.ts (requirePermission-Middleware) – KEINE isAdmin-Prüfungen clientseitig einbauen\n- Löschen erfolgt über POST /api/db mit Body { action: 'delete', entity: 'WishRequest', id: '...' } – keine eigene DELETE-Route anlegen\n- Pending-Wünsche dürfen vom Besitzer selbst gelöscht werden – approvalWriteRequiresPermission() greift nur bei bereits entschiedenen Records (approved/rejected)\n- Bestehende Admin-Funktionalität (can_approve_wishes etc.) muss unverändert bleiben\n- Die tatsächliche Insertionsstelle liegt im src/components/wishlist/-Verzeichnis, NICHT in utils/ oder statistics/\n\n**MUST AVOID:**\n- Inline isAdmin- oder rollenbasierte Prüfungen in Client-Komponenten – das Projekt nutzt ausschließlich serverseitige Permission-Keys\n- Erzwungene Änderungen an Dateien, die keine UI-Button-Logik für die Wunsch-Ansicht enthalten (autoFrei.ts, AbsenceReport.tsx, ConflictDialog.tsx)\n- Neue API-Endpoints für das Löschen anlegen – der generische dbProxy-Endpoint deckt dies ab\n- Die Datei autoFrei.ts für UI-Button-Logik zweckentfremden – sie ist ein reiner Dat-Kalkulator\n- AbsenceReport.tsx modifizieren – es handelt sich um einen Statistik-Report, nicht um die Wunsch-Ansicht\n- ConflictDialog.tsx als Insertionsstelle für einen 'Löschen'-Button der Wunsch-Ansicht missbrauchen – er zeigt Konflikte an, nicht die Wunschliste\n\n**Regelverletzungen:**\n- Evidence Contract verweist auf Dateien ohne Bezug zur Aufgabe (UI-Button in Wunsch-Ansicht) – die belegten Pfade sind thematisch falsch\n- Plan basiert auf falscher Annahme, dass clientseitige isAdmin-Checks existieren würden (widerlegt durch Resolver: vollständige Server-seitige Zentralisierung)\n- Plan enthält drei Schritte, die alle auf 'nicht finden → nichts tun' hinauslaufen – kein verwertbarer Implementierungsweg\n\n**Integrations-Risiken:**\n- Wenn der Coder den Plan ausführt, entsteht kein funktionaler Code – die Aufgabe bleibt unerfüllt\n- Scope-Erweiterung auf src/components/wishlist/ ist zwingend notwendig, wird aber vom Evidence Contract blockiert – Blocker für die Implementierung\n- Der tatsächliche Component, der eine Liste von Urlaubswünschen rendert (wo der Button hin muss), wurde nicht identifiziert – WishMonthOverview zeigt nur Kürzel-Overlay, WishRequestDialog ist der Erstellungsdialog\n- Mögliche Datei: ein WishList-WishOverview-Component, der noch nicht gefunden wurde, oder WishMonthOverview.tsx muss selbst um Delete-Buttons erweitert werden\n\n**Empfohlene Aenderungen:**\n- Evidence Contract muss auf src/components/wishlist/ umgestellt werden – dort liegt die Wunsch-Ansicht\n- Plan muss einen konkreten Insertionsort identifizieren (vermutlich WishMonthOverview.tsx renderCell oder ein separater WishList-Component) und dort einen 'Löschen'-Button für pending-Wünsche des aktuellen Users einfügen\n- Client-seitig nur die API-Calls nutzen (POST /api/db mit action:'delete') – keine Permission-Logik im Client\n- Die drei 'erlaubten Dateien' sollten durch src/components/wishlist/ ersetzt werden\n- Plan-Schritte müssen konkret sein: UI-Button einfügen + API-Call implementieren + Bestätigungsdialog (optional)"
    }
  ]
}
```
