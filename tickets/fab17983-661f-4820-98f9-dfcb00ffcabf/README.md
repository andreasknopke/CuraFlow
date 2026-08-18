# Ticket #fab17983-661f-4820-98f9-dfcb00ffcabf — Coding-Dossier

> Dieses Verzeichnis enthaelt die vollstaendige Analyse des Ticketsystem-Workflows
> fuer Ticket #fab17983-661f-4820-98f9-dfcb00ffcabf. Es ist als Briefing fuer einen externen Coding-Agenten
> (z. B. OpenCode, VS Code Copilot) gedacht. Der Agent arbeitet direkt im Repo —
> die Analyse hier dient als Eingabe, nicht als Code-Vorlage.

## Eckdaten

- Titel: **Fehlende Qualifikationscheck des zweiten Mitarbeiters bei Mehrfachbesetzung.**
- Typ: `bug`
- Dringlichkeit: `normal`
- System: CuraFlow (`andreasknopke/CuraFlow`)
- Workflow-Run: 293 (gestartet 2026-08-18 09:52:36)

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
Dienste, Rotationen und Ähnliche Arbeitsplätze haben ja einen Qualifikationscheck. Wenn der Mitarbeiter, der auf den Arbeitsplatz gezoigen werden soll, nicht die Qualifikation erfüllt, gibt es eine Warnung.

Wenn der Arbeitsplatz aber Mehrfachbesetzung erlaubt, funktioniert dieser check nicht für die zweite Person. Das ist schlecht, da es auch autofill betrifft.
```