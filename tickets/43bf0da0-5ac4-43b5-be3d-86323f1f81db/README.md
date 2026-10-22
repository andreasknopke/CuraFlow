# Ticket #43bf0da0-5ac4-43b5-be3d-86323f1f81db — Coding-Dossier

> Dieses Verzeichnis enthaelt die vollstaendige Analyse des Ticketsystem-Workflows
> fuer Ticket #43bf0da0-5ac4-43b5-be3d-86323f1f81db. Es ist als Briefing fuer einen externen Coding-Agenten
> (z. B. OpenCode, VS Code Copilot) gedacht. Der Agent arbeitet direkt im Repo —
> die Analyse hier dient als Eingabe, nicht als Code-Vorlage.

## Eckdaten

- Titel: **Andere Zeiten am Wochenende**
- Typ: `feature`
- Dringlichkeit: `normal`
- System: CuraFlow (`andreasknopke/CuraFlow`)
- Workflow-Run: 278 (gestartet 2026-08-13 10:36:54)

## Inhalt

- [Triage Reviewer](./01_triage.md) — Status: `done`
- [Security & Redaction](./02_security.md) — Status: `done`
- [Solution Architect (Planning)](./03_planning.md) — Status: `done`
- [Integration Reviewer](./04_integration.md) — Status: `done`
- [Final Approver (Dispatch-Decision)](./05_approval.md) — Status: `waiting_human`
- [Manifest (JSON)](./manifest.json)

## Original-Beschreibung (unredacted)

> Hinweis: Der `02_security.md`-Bericht enthaelt die redaktierte Variante,
> die fuer KI-Aufrufe verwendet wurde.

```
Manche Dienste haben unterschiedliche Zeiten unter der Woche im Vergleich zum Wochenende. Aktuell können diese Dienste nur sauber dargestellt werden, wenn der Wochenend-Dienst einen eigenen Dienst (eigene Zeile) bekommt. Das ist unpraktisch bei großen abteilungen (wie zB der Anästhesie).
Es wäre besser, wenn man in der Zeitfenster definition die Dienstzeiten pro wochentag definieren könnte.
```