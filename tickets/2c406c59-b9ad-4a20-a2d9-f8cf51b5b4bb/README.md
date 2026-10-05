# Ticket #2c406c59-b9ad-4a20-a2d9-f8cf51b5b4bb — Coding-Dossier

> Dieses Verzeichnis enthaelt die vollstaendige Analyse des Ticketsystem-Workflows
> fuer Ticket #2c406c59-b9ad-4a20-a2d9-f8cf51b5b4bb. Es ist als Briefing fuer einen externen Coding-Agenten
> (z. B. OpenCode, VS Code Copilot) gedacht. Der Agent arbeitet direkt im Repo —
> die Analyse hier dient als Eingabe, nicht als Code-Vorlage.

## Eckdaten

- Titel: **Arbeitszeiten bei Pool-Diensten übertragen**
- Typ: `feature`
- Dringlichkeit: `normal`
- System: CuraFlow (`andreasknopke/CuraFlow`)
- Workflow-Run: 318 (gestartet 2026-09-24 10:19:25)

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
der aktuelle workflow ist so, dass mitarbeiter im Springerpool ihre wünsche über die Wunschkiste eintragen (zB: Frühdienst 7-14 Uhr, oder Frühdienst-2: 8-15Uhr). Diese Wünsche werden dann übernommen und die Mitarbeiter stehen in Ihren entsprechenden Diensten im Pringenpool. dort können sie dann in den pool-dienst übergeben werden.
Das problem ist, dass die Pool-dienste ihre eigenen Zeitfenster haben (früh, mittags, spät), die dienste im springerpool tenant ihre eigenen Zeitfenster haben (zB: Frühdienst 7-14 Uhr, oder Frühdienst-2: 8-15Uhr), und die verknüpfte Abteilung (zb Geri Pflege) ihre eigenen Dienste mit eigenen Zeitfenstern haben. Der Ursprüngliche Wunsch des mitarbeiters, zB von 8 bis 15 uhr zu arbeiten, geht dabei verloren. 

Es wäre also gut, dass beim platzieren des mitarbeiters in die pool-rotation die option bestände die individuellen zeitwünsche einzutragen, bzw, die zeitfenster aus dem springerpool-diensten übernommen werden. Zusätzlich sollten nicht nur personen namen, sondern auch zeiten im springer pool feld angezeigt werden. und beim ziehen der springer aus dem springerpool in die verknüpfte abteilung, sollten die zeiten kontrolliert werden. zB: springer Pia Schmidt (8-15uhr) wird in Frühdienst (7-14 Uhr) gezogen. Warnung : springer hat andere arbeitszeiten angegeben, Springer-arbeitszeiten übernehmen (Ja/Nein)-> Ja: Pia Schmidt im Frühdienst (8-15Uhr), Nein: Pia Schmidt im Frühdienst (7-14 Uhr)
```