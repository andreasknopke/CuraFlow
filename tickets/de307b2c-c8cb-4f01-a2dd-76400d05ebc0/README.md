# Ticket #de307b2c-c8cb-4f01-a2dd-76400d05ebc0 — Coding-Dossier

> Dieses Verzeichnis enthaelt die vollstaendige Analyse des Ticketsystem-Workflows
> fuer Ticket #de307b2c-c8cb-4f01-a2dd-76400d05ebc0. Es ist als Briefing fuer einen externen Coding-Agenten
> (z. B. OpenCode, VS Code Copilot) gedacht. Der Agent arbeitet direkt im Repo —
> die Analyse hier dient als Eingabe, nicht als Code-Vorlage.

## Eckdaten

- Titel: **Löschen von Urlaubswünschen nicht intuitiv**
- Typ: `feature`
- Dringlichkeit: `normal`
- System: CuraFlow (`andreasknopke/CuraFlow`)
- Workflow-Run: 317 (gestartet 2026-09-23 10:24:07)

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
Aktuell können Benutzer (nicht Admins) Urlaubswünsche nur löschen durch nochmaliges anclicken des eingetragenen Wunsches. Intuitiver wäre es, wenn die Benutzer evenfalls den Button "Löschen"  hätten, neben den buttons "urlaub", Frei, Dienstreise. Dieser Button existiert bereits für die Admins.
```