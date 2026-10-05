# Ticket #42a1dd2c-3981-4755-b711-0faf88e03caa — Coding-Dossier

> Dieses Verzeichnis enthaelt die vollstaendige Analyse des Ticketsystem-Workflows
> fuer Ticket #42a1dd2c-3981-4755-b711-0faf88e03caa. Es ist als Briefing fuer einen externen Coding-Agenten
> (z. B. OpenCode, VS Code Copilot) gedacht. Der Agent arbeitet direkt im Repo —
> die Analyse hier dient als Eingabe, nicht als Code-Vorlage.

## Eckdaten

- Titel: **Wunsch mit Zeitfenster**
- Typ: `feature`
- Dringlichkeit: `normal`
- System: CuraFlow (`andreasknopke/CuraFlow`)
- Workflow-Run: 320 (gestartet 2026-09-24 13:03:48)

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
Aktuell können mitarbeiter dienstwünsche abgeben. der planer kann denen dann zustimmen und im wochenplan manuel die arbeitszeiten ändern.
Besser wäre es, wenn beim Dienstwunsch-abgeben dialog das Arbeitszeitfenster schon angezeigt würde (zB 7-15 Uhr). und der Mitarbeiter dieses Zeitfenster dann ändern kann (aber nicht muss) (zB auf 8-16 Uhr). Auf dem Planer Dashboard würde die Arbeitszeitänderung gleich mit angezeigt und bei freigabe in den Wochenplan übernommen werden.
```