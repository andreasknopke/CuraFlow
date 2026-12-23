# API-Referenz

Alle API-Endpunkte des Express-Backends. Basis-URL: `http://localhost:3000` (Entwicklung) bzw. konfigurierte `VITE_API_URL`.

**Authentifizierung:** Alle Endpunkte außer Login/Register erfordern einen gültigen JWT im Header:
```
Authorization: Bearer <token>
```

**Multi-Tenant:** Mandantenspezifische Anfragen benötigen zusätzlich:
```
X-DB-Token: <encrypted-db-token>
```

---

## Authentifizierung (`/api/auth`)

| Methode | Endpunkt | Auth? | Beschreibung |
|---|---|---|---|
| POST | `/api/auth/login` | ❌ | Login mit E-Mail + Passwort |
| POST | `/api/auth/register` | ❌ | Neuen Benutzer registrieren |
| GET | `/api/auth/me` | ✅ | Aktuellen Benutzer abrufen |
| PATCH | `/api/auth/me` | ✅ | Eigene Benutzerdaten aktualisieren |
| POST | `/api/auth/change-password` | ✅ | Passwort ändern |
| POST | `/api/auth/force-change-password` | ✅ | Passwort ändern (erzwungen) |
| POST | `/api/auth/change-email` | ✅ | E-Mail-Adresse ändern |
| GET | `/api/auth/my-tenants` | ✅ | Eigene Mandanten abrufen |
| POST | `/api/auth/activate-tenant/:id` | ✅ | Mandanten-Token aktivieren |
| GET | `/api/auth/events/stream` | ✅ | SSE-Stream für Realtime-Planupdates |
| POST | `/api/auth/2fa/verify-login` | ❌ | Zweiten Faktor beim Login bestaetigen |
| POST | `/api/auth/2fa/send-email-code` | ❌ | E-Mail-Login-Code anfordern (Fallback) |
| POST | `/api/auth/2fa/setup` | ✅ | TOTP-Einrichtung starten (Secret + otpauth-URI) |
| POST | `/api/auth/2fa/verify-setup` | ✅ | TOTP-Einrichtung mit Code bestaetigen |
| POST | `/api/auth/2fa/disable` | ✅ | Zwei-Faktor deaktivieren (mit gueltigem Code) |

### Zwei-Faktor-Authentifizierung (2FA)

Nach einem korrekten Passwort haengt die Antwort von `POST /api/auth/login` davon ab,
ob fuer den Account 2FA aktiv ist:

- **2FA aktiv:** Es wird **kein** Session-JWT ausgegeben, sondern ein kurzlebiges
  `twoFactorToken` (5 Min., keine Session). Der zweite Faktor wird mit
  `POST /api/auth/2fa/verify-login` (`{ twoFactorToken, code, method }`,
  `method` = `totp` oder `email`) getauscht; erst dann kommt das echte JWT.
- **2FA nicht eingerichtet:** Login mit Passwort allein. 2FA ist **freiwillig**
  (Opt-in ueber das Account-Menue) — es gibt **keine** Aktivierungspflicht und
  **keine** Grace-Period/Deadline, und die Login-Antwort enthaelt keine
  `twoFactorSetupRequired`/`twoFactorSetupDueBy`-Felder mehr.
- **Vertrauenswuerdiges Netz (Krankenhaus-LAN):** Normale User duerfen sich mit
  dem Passwort allein anmelden (kein zweiter Faktor). **Admins sind davon
  ausgenommen** und brauchen immer 2FA.

Das vertrauenswuerdige Netz wird serverseitig ueber die Client-IP gegen die
Umgebungsvariable `TRUSTED_NETWORKS` (kommagetrennte CIDR-Liste, z.B.
`10.0.0.0/8,192.168.1.0/24`) geprueft. Erfordert korrekt konfiguriertes
`trust proxy` hinter dem Reverse Proxy (Coolify/Traefik/Railway).

Der TOTP-Schluessel wird verschluesselt (AES-256-GCM) in `app_users.totp_secret`
gespeichert; E-Mail-Login-Codes werden nur als SHA-256-Hash in `TwoFactorCode`
abgelegt und sind kurzlebig und einmalig.

### Admin-Endpunkte (Rolle: `admin`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/auth/users` | Alle Benutzer auflisten |
| PATCH | `/api/auth/users/:id` | Benutzer aktualisieren |
| DELETE | `/api/auth/users/:id` | Benutzer deaktivieren |
| POST | `/api/auth/users/:id/reset-password` | Passwort zurücksetzen |

### Login – Request/Response

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "max@example.com",
  "password": "geheim123"
}
```

### Realtime-Planupdates per SSE

```http
GET /api/auth/events/stream?access_token=<jwt>&db_token=<optional-db-token>
Accept: text/event-stream
```

Hinweise:

- `access_token` ist verpflichtend und enthält das normale JWT aus dem Login.
- `db_token` ist für Department-Frontends mit aktivem Mandantenkontext erforderlich.
- Die Verbindung bleibt offen und liefert Events vom Typ `connected` und `plan-update`.

Beispiel:

```text
event: plan-update
data: {"entity":"ShiftEntry","action":"bulkCreate","recordId":null,"recordCount":1,"changedAt":"2026-03-17T12:00:00.000Z","actor":{"id":"...","email":"admin@example.com"}}
```

```json
// Response 200
{
  "token": "eyJhbGciOiJIUzI1NiJ9...",
  "user": {
    "id": 1,
    "email": "max@example.com",
    "full_name": "Dr. Max Mustermann",
    "role": "admin",
    "doctor_id": 5
  }
}
```

---

## Generischer CRUD-Proxy (`/api/db`)

Alle Standardoperationen (CRUD) laufen über einen generischen Proxy. Unterstützte Entitäten:

`Doctor`, `Workplace`, `ShiftEntry`, `WishRequest`, `StaffingPlanEntry`, `SystemSetting`, `ColorSetting`, `TeamRole`, `WorkplaceTimeslot`, `TimeslotTemplate`, `SectionConfig`

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/db/:entity` | Alle Datensätze abrufen |
| GET | `/api/db/:entity/:id` | Einzelnen Datensatz abrufen |
| POST | `/api/db/:entity` | Datensatz erstellen |
| PATCH | `/api/db/:entity/:id` | Datensatz aktualisieren |
| DELETE | `/api/db/:entity/:id` | Datensatz löschen |
| POST | `/api/db/:entity/filter` | Mit Filter abrufen |

### Filter-Syntax

```http
POST /api/db/ShiftEntry/filter
Content-Type: application/json

{
  "filter": {
    "date": { "$gte": "2024-01-01", "$lte": "2024-01-31" },
    "workplace": "CT"
  },
  "orderBy": "date",
  "limit": 500
}
```

Unterstützte Operatoren: `$gte`, `$lte`, `$gt`, `$lt`, `$eq`, `$ne`, `$in`

---

## Planfreigabe (`/api/plan-release`, `/api/plan-entries`)

`planType` ist entweder `schedule` (Gesamteinsatzplan) oder `service_staffing`
(Dienstbesetzung). Ein Plan ohne zugehörigen Freigabedatensatz gilt als
`released` (Kompatibilität mit Bestandsdaten). Der mandantenweite Mindeststatus
bestimmt, ab welchem Status Nicht-Admins Einträge sehen: `draft` zeigt alle,
`review` zeigt `review` und `released`, `released` zeigt nur freigegebene Pläne.
Tag hat Vorrang vor Woche vor Monat. Admins sehen unabhängig davon alle Einträge.

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/plan-release/:planType/:startDate/:endDate` | Freigaben, Mindeststatus und Änderungen für Zellmarker abrufen |
| GET | `/api/plan-release/minimum-status` | Mandantenweiten Mindeststatus abrufen |
| PUT | `/api/plan-release/:planType/:startDate/:endDate` | Freigabestatus setzen (`can_release_plans`) |
| PUT | `/api/plan-release/minimum-status` | Mindeststatus setzen (`can_release_plans`) |
| GET | `/api/plan-entries/:planType?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` | Sichtbare Planeinträge abrufen |
| POST | `/api/plan-entries/:planType` | Planeintrag erstellen (`can_edit_schedule`) |
| PUT | `/api/plan-entries/:planType/:id` | Planeintrag aktualisieren |
| DELETE | `/api/plan-entries/:planType/:id` | Planeintrag löschen |
| POST | `/api/plan-entries/:planType/bulk` | Planeinträge bulk erstellen |
| DELETE | `/api/plan-entries/:planType/bulk` | Planeinträge bulk löschen |

```http
PUT /api/plan-release/schedule/2026-04-13/2026-04-19
Content-Type: application/json

{"planType":"schedule","period":"week","startDate":"2026-04-13","endDate":"2026-04-19","status":"released"}
```

Nach einer ausdrücklichen Freigabe werden Admin-Änderungen in
`PlanReleaseChange` protokolliert und in der Antwort des Status-Endpunkts als
`changes` zurückgegeben. Berechtigte Planleser erhalten diese Liste für die
Zellmarker; sie enthält Datum, Arzt (sofern auflösbar), Position, Aktion,
Akteur und Zeitstempel. Der Mindeststatus wird im Adminbereich unter
„Einstellungen“ gepflegt und gilt mandantenweit für beide Plandomänen. Auch
generische `ShiftEntry`-Lesezugriffe und die Excel-Exporte
`/api/schedule/export` sowie `/api/schedule/export-staff-plan` wenden dieselbe
Sichtbarkeitsprüfung an.

---

## Dienstplan (`/api/schedule`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| POST | `/api/schedule/generate` | KI-gestützte Dienstplan-Generierung |
| POST | `/api/schedule/export-excel` | Dienstplan als Excel exportieren |
| POST | `/api/schedule/send-emails` | Dienstplan per E-Mail versenden |
| POST | `/api/schedule/export-pdf` | Dienstplan als PDF exportieren |
| GET | `/api/schedule/:year/:month` | Dienstplan für Monat abrufen |

### Dienstplan generieren

```http
POST /api/schedule/generate
Authorization: Bearer <token>
Content-Type: application/json

{
  "year": 2024,
  "month": 3,
  "rules": {
    "maxShiftsPerDoctor": 8,
    "respectWishes": true,
    "respectVacations": true
  }
}
```

---

## Mitarbeiter (`/api/staff`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/staff/doctors` | Alle Mitarbeitenden abrufen |
| GET | `/api/staff/staffing-plan` | Stellenplan abrufen |
| POST | `/api/staff/staffing-plan` | Stellenplan-Eintrag speichern |
| GET | `/api/staff/availability/:doctorId/:year/:month` | Verfügbarkeit berechnen |

---

## Abwesenheiten (`/api/vacation`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/vacation/central-absences?year=&doctorId=` | Zentrale Abwesenheiten eines Mitarbeiters (Jahresansicht) |
| GET | `/api/vacation/entitlements` | Zentrale Jahresurlaubsansprüche aller verknüpften Ärzte des Mandanten (`{ entitlements: { [doctorId]: number|null } }`) |
| POST | `/api/vacation/tisoware-refresh` | Tisoware-Abwesenheiten on demand synchronisieren |

### POST `/api/vacation/tisoware-refresh`

Synchronisiert die Tisoware-Abwesenheiten (ABWKAL) on demand in die zentrale
Tabelle `CentralAbsenceEntry`. Der Refresh ist strikt auf den aufrufenden
Mandanten begrenzt (Auflösung über `EmployeeTenantAssignment` + `X-DB-Token`).

```http
POST /api/vacation/tisoware-refresh
X-DB-Token: <tenant-token>
Content-Type: application/json

// Nur einen Mitarbeiter aktualisieren (Modul öffnen / Dropdown-Wechsel):
{ "doctorId": "doc-42" }

// Alle Mandanten-Mitarbeiter aktualisieren (Jahresübersicht öffnen):
{}

// Manueller Import (Dialog „Tisoware-Import“): Auswahl + Zeitraum
{ "doctorIds": ["doc-42", "doc-43"],
  "dateFrom": "2026-01-01", "dateTo": "2026-03-31" }
```

`doctorIds` ist optional und hat Vorrang vor `doctorId`; die IDs werden
weiterhin über `EmployeeTenantAssignment` des aufrufenden Mandanten aufgelöst,
fremde IDs liefern also einfach keine Personalnummer. `dateFrom`/`dateTo`
sind optional (ISO `YYYY-MM-DD`, beide Grenzen inklusive) und begrenzen den
Zeitraum; der Import übernimmt Abwesenheiten, die den Zeitraum **berühren**
(nicht nur vollständig darin liegen). Maximal 500 `doctorIds` pro Aufruf.

Antworten:

```json
// Erfolg
{ "skipped": false, "scope": "single", "doctorId": "doc-42", "employees": 1,
  "imported": 4, "skipped_existing": 2, "resolved_conflicts": 1,
  "unresolved_conflicts": 0, "errors_count": 0 }

// Übersprungen (kein Payroll-Link, Cooldown, Tisoware nicht erreichbar)
{ "skipped": true, "reason": "cooldown", "scope": "tenant:t-1:doctor:doc-42" }
```

`scope` ist `single`, `selection` (manueller Import mit `doctorIds`) oder
`all`.

`reason` kann `cooldown` (erneuter Refresh < 60 s, steuerbar über
`TISOWARE_REFRESH_COOLDOWN_SECONDS`), `no_payroll_id`,
`no_linked_employees`, `tisoware_unavailable` oder `import_disabled` sein.
Übersprungene Refreshes sind für den Client unkritisch — der nächtliche Cron
(`TISOWARE_AUTO_IMPORT`) bleibt das Sicherheitsnetz.

`import_disabled` bedeutet: Der Mandant hat den Tisoware-Import unter
Admin → Einstellungen abgeschaltet (`SystemSetting` `tisoware_import_mode` =
`never`). Der nächtliche Cron überspringt die Mitarbeiter dieses Mandanten
ebenfalls.

---

## Feiertage (`/api/holidays`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/holidays/:state/:year` | Feiertage für Bundesland |

```http
GET /api/holidays/MV/2024
```

Gibt öffentliche Feiertage u. Schulferien für Mecklenburg-Vorpommern zurück.

---

## Sprachsteuerung (`/api/voice`)

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| POST | `/api/voice/transcribe` | Audio → Text (ElevenLabs STT) |
| POST | `/api/voice/command` | Sprachbefehl verarbeiten |

---

## Funktionskatalog (`/api/catalog`)

Liefert die generierten Katalog-Artefakte unverändert aus (siehe ADR-0002 und ADR-0003). Authentifizierung per JWT oder per Dienst-Token `CATALOG_SERVICE_TOKEN` (ADR-0004).

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/catalog` | Vollständiger Katalog inklusive Vorbedingungen und Endpunkten |
| GET | `/api/catalog/flow` | Projektion für den Soll-Flow (Ticketsystem) |
| GET | `/api/catalog/index` | Projektion für die Ticket-Analyse (Existenz und Integrationspunkte) |
| GET | `/api/catalog/navigator` | Projektion für den Assistenten (Seite und Schritte) |

---

## Assistent (`/api/assistant`)

Navigations-Assistent: beantwortet „Wo finde ich diese Funktion?“ mit Seite und Schritten aus dem Funktionskatalog (siehe ADR-0006). Führt keine Aktionen aus.

### GET `/api/assistant/status` (Rolle: `admin`)

Prüft live, ob das Modell erreichbar ist und warum der Assistent gegebenenfalls nur über Alias-Abgleich antwortet. Der API-Key wird nie zurückgegeben; Basis-URL und Modellname schon.

```json
{
  "data": {
    "configured": true,
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-flash",
    "hasKey": true,
    "ok": true,
    "reason": null,
    "raw": null,
    "latencyMs": 412,
    "answeredId": "certificate.upload"
  }
}
```

`reason` benennt bei `ok: false` die konkrete Ursache — nicht gesetzt, kein Key im Prozess (im Unterschied zu „Key abgelehnt“), Guthaben aufgebraucht, HTTP 404 (Basis-URL mit oder ohne `/v1`, oder unbekannter Modellname), nicht erreichbar, Zeitüberschreitung, leerer `content`, fehlendes JSON, JSON ohne `id`, oder eine `id` außerhalb des Katalogs.

`raw` enthält bei unlesbarer Antwort den `finish_reason` und die ersten 120 Zeichen des Inhalts. Frage und Key stehen nie darin.

### POST `/api/assistant/ask`

**Request**

```json
{ "question": "Wo trage ich einen Dienst ein?" }
```

`question`: 2–300 Zeichen. Rate-Limit: 20 Anfragen pro Minute.

**Response**

```json
{
  "data": {
    "matched": true,
    "capability": {
      "id": "shift.assign",
      "label": "Dienst eintragen",
      "aliases": ["Dienst eintragen", "Mitarbeiter einteilen"],
      "module": "schedule",
      "ui": "Schedule",
      "status": "draft",
      "steps": ["Öffne **Wochenplan**.", "Ziehe einen Mitarbeiter in die Zelle."],
      "note": null
    },
    "suggestions": [],
    "source": "llm",
    "catalogVersion": 1
  }
}
```

`catalogVersion` nennt den Katalog, aus dem die Antwort stammt. Ein Bug-Report zitiert ihn, weil der Katalog sich mit jedem Deploy ändert — ohne diese Angabe ist eine falsche Antwort später nicht mehr nachvollziehbar.

`matched: false` bedeutet, dass keine Funktion gefunden wurde; `suggestions` enthält dann bis zu drei ähnliche Kandidaten. `source` nennt den Weg (`llm`, `alias`, `none`) und dient der Diagnose.

**Falsche Antwort melden**

Die Assistenten-Oberfläche bietet unter jeder Antwort einen Link, der den bestehenden Bug-Report-Dialog vorbefüllt: Frage, gewählte Funktion, Seite, Schritte wie angezeigt, `source` und `catalogVersion`. Der Text landet in einem editierbaren Formular — die meldende Person entscheidet, was gesendet wird, und kann Namen entfernen. Das ist der Unterschied zur Protokollierung: Fragen werden nie geloggt, aber eine Meldung darf die Frage enthalten, weil sie sichtbar und änderbar ist.

**Fehler**

| Status | Bedeutung |
|---|---|
| 401 | Kein gültiges Token |
| 422 | `question` fehlt oder verletzt die Längenbegrenzung |
| 429 | Rate-Limit erreicht |
| 500 | Unerwarteter Fehler im Assistenten |

---

## Admin (`/api/admin`)

| Methode | Endpunkt | Auth (admin) | Beschreibung |
|---|---|---|---|
| GET | `/api/admin/logs` | ✅ | System-Logs abrufen |
| POST | `/api/admin/db/backup` | ✅ | Datenbank-Backup erstellen |
| POST | `/api/admin/db/migrate` | ✅ | Migrationen ausführen |
| GET | `/api/admin/tokens` | ✅ | Server-Tokens auflisten |
| POST | `/api/admin/tokens` | ✅ | Neues DB-Token erstellen |
| DELETE | `/api/admin/tokens/:id` | ✅ | DB-Token löschen |

---

## Atomare Operationen (`/api/atomic`)

Batch-Operationen für komplexe Transaktionen (z.B. mehrere Diensteinträge auf einmal).

```http
POST /api/atomic/batch
Authorization: Bearer <token>
Content-Type: application/json

{
  "operations": [
    { "type": "create", "entity": "ShiftEntry", "data": { ... } },
    { "type": "delete", "entity": "ShiftEntry", "id": 42 },
    { "type": "update", "entity": "ShiftEntry", "id": 43, "data": { ... } }
  ]
}
```

---

## Push-Benachrichtigungen (`/api/push`)

Web-Push bei Änderungen im Dashboard (Dienste, Wunsch-Entscheidungen). Erfordert
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` (mailto:- oder
https:-URL) als Umgebungsvariablen; ohne sie antwortet `POST /subscriptions` mit
HTTP 503. Die Schlüssel müssen über Neustarts und Replikate hinweg stabil
bleiben, sonst werden bestehende Abonnements ungültig.

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| GET | `/api/push/config` | Public Key, Server-Konfiguration, Mitarbeiter-Verknüpfung |
| GET | `/api/push/status` | Diagnose: Konfiguration, Verknüpfung, Anzahl gespeicherter Abonnements |
| POST | `/api/push/subscriptions` | Gerät registrieren |
| DELETE | `/api/push/subscriptions` | Gerät abmelden |
| POST | `/api/push/test` | Test-Benachrichtigung an alle Geräte des eigenen Kontos |

Alle Endpunkte benötigen JWT und `X-DB-Token`; Abonnements werden pro Mandant
gespeichert. Ein Abonnement ist an ein Gerät bzw. Browserprofil gebunden und
wird nicht über Browser-Konten synchronisiert — jedes Gerät registriert sich
einzeln.

```json
POST /api/push/subscriptions
{ "endpoint": "https://fcm.googleapis.com/...", "keys": { "p256dh": "...", "auth": "..." } }
```

Antwort `201 Created`: `{ "enabled": true }`

```json
GET /api/push/status
{ "enabled": true, "linkedToStaff": true, "availableForAccount": true, "subscriptions": 1 }
```

`enabled: false` = fehlende VAPID-Konfiguration auf dem Server,
`linkedToStaff: false` = Konto ohne Mitarbeiterprofil, `subscriptions: 0` = kein
registriertes Gerät. `availableForAccount` sagt, ob das Konto überhaupt
Mitteilungen empfangen kann: mit Mitarbeiterprofil (persönliche Kategorien) oder
mit `can_approve_wishes`/`can_approve_absence` (Freigabe-Warteschlangen). Ein
reines Planungskonto ohne Mitarbeiterprofil ist damit pushtauglich. Ist
`availableForAccount: false`, antworten `POST /subscriptions` und
`POST /push/test` mit HTTP 422. `POST /api/push/test` liefert die Zustellzähler
(`subscriptions`, `delivered`, `removed`, `failed`) und antwortet mit HTTP 404,
wenn kein Abonnement gespeichert ist.

Der Push-Payload enthält bewusst keine Plandaten, nur die Art der Meldung (z. B.
`{ "type": "dashboard-update", "category": "shift_changes" }`), damit die Meldung
auf dem Sperrbildschirm unkritisch ist.

Der Service Worker (`public/sw.js`) wählt anhand der Kategorie den **Titel und
Text** der Benachrichtigung und den **Deep Link**, der beim Antippen geöffnet
wird. Es werden nie Namen, Daten oder Positionen angezeigt — nur die Kategorie:

| Kategorie | Benachrichtigung | Öffnet |
|---|---|---|
| `shift_changes` | „Dienstplan aktualisiert" | `/schedule` |
| `wish_decisions` | „Dienstwunsch bearbeitet" | `/wishlist` |
| `absence_decisions` | „Abwesenheit bearbeitet" | `/vacation` |
| `wish_reminder` | „Erinnerung: Dienstwünsche" | `/wishlist` |
| `wish_approvals` | „Neue Dienstwünsche" | `/mydashboard` |
| `absence_approvals` | „Neue Abwesenheitsanträge" | `/mydashboard` |

Ohne (oder mit unbekannter) Kategorie erscheint die neutrale Meldung
„Es gibt Neuigkeiten in Ihrem Dashboard." mit Ziel `/`. Pro Kategorie wird ein
eigener Notification-`tag` gesetzt: eine neuere Meldung derselben Art ersetzt die
ältere ungelesene, verschiedene Arten bleiben nebeneinander sichtbar.

### Zustellbare Meldungskategorien

Jede Push-Meldung gehört genau einer Kategorie an:

| Kategorie | Auslöser | Empfänger |
|---|---|---|
| `shift_changes` | Ein Dienst im eigenen Plan wird erstellt, geändert oder gelöscht | betroffene Person |
| `wish_decisions` | Ein Dienstwunsch wird angenommen oder abgelehnt | Wunsch-Inhaber |
| `absence_decisions` | Ein Urlaubs-/Frei-Antrag wird genehmigt oder abgelehnt | antragstellende Person |
| `wish_reminder` | Erinnerung vor dem Sperrtermin für Dienstwünsche | alle Mitarbeitenden mit hinterlegter Erinnerung |
| `wish_approvals` | Ein neuer Dienstwunsch geht zur Freigabe ein | Admins mit `can_approve_wishes` |
| `absence_approvals` | Ein neuer Abwesenheitsantrag geht zur Freigabe ein | Admins mit `can_approve_absence` |

Die Approval-Kategorien gehen nur an aktive Admins, die die jeweilige
Berechtigung besitzen **und** für den Mandanten zugelassen sind
(`allowed_tenants`).

### Unterdrückung korrelierter Meldungen

Eine Nutzeraktion kann zwei Datensätze ändern: das Genehmigen eines Dienstwunsches
schreibt sowohl den `WishRequest` (`wish_decisions`) als auch den `ShiftEntry`
(`shift_changes`) — und das Zuweisen eines Dienstes umgekehrt. Beide Meldungen
erreichen dieselbe Person innerhalb von Millisekunden.

Deshalb werden die korrelierten Kategorien `shift_changes` und `wish_decisions`
pro Empfänger zusammengeführt: Erhält eine Person eine der beiden, wird die
andere innerhalb von 15 Sekunden unterdrückt. Nicht korrelierte Kategorien,
andere Empfänger und zeitlich getrennte Änderungen sind nicht betroffen. Die
Unterdrückung ist ein In-Memory-Best-Effort pro Server-Prozess (nicht über
Replikate hinweg).

### Neuigkeiten im Dashboard und App-Badge

Der rote Punkt und das Badge am App-Icon spiegeln nicht mehr nur „irgendetwas",
sondern speisen sich aus derselben Aggregation wie die Neuigkeiten-Karte im
Dashboard:

- `ShiftNotification` mit `acknowledged = 0` → Kategorie `shift_changes`
- `WishRequest` mit Status `approved`/`rejected` und `user_viewed = 0` → `wish_decisions`
- `AbsenceRequest` mit Status `approved`/`rejected` und `user_viewed = 0` → `absence_decisions`

Entscheidungen werden **nicht mehr beim Öffnen des Dashboards** still als
gelesen markiert; der Nutzer quittiert sie explizit über die Neuigkeiten-Karte.
Wünsche und Dienste nutzen dafür die bestehenden Flags (`user_viewed`,
`acknowledged`), Abwesenheiten den Endpunkt:

| Methode | Endpunkt | Beschreibung |
|---|---|---|
| PATCH | `/api/absence-requests/:id/viewed` | Antragsteller quittiert die Entscheidung (`user_viewed = 1`) |

Der Endpunkt ist auf den eigenen Antrag begrenzt (`source_tenant_doctor_id` des
Aufrufers); Admins dürfen jeden Antrag quittieren. Die Anzahl ungelesener
Neuigkeiten wird über die Badging API (`navigator.setAppBadge`) auf das
installierte App-Icon gespiegelt, sofern der Browser sie unterstützt.

Welche Kategorien ein Konto erhalten möchte, steuert der Nutzer über
`app_users.push_preferences` (JSON-Objekt, z. B.
`{ "shift_changes": true, "wish_decisions": false }`). Fehlende Kategorien gelten
als aktiviert. Gespeichert wird die Einstellung über `PATCH /api/auth/me`:

```json
PATCH /api/auth/me
{ "data": { "push_preferences": { "shift_changes": true, "wish_decisions": false } } }
```

Der Server filtert die Empfänger je Kategorie vor dem Versand; die
Test-Benachrichtigung (`POST /api/push/test`) ignoriert die Auswahl bewusst.

---

## Fehler-Antworten

Alle Fehler folgen dem Schema:

```json
{
  "error": "Fehlermeldung für den Client",
  "details": "Optionale technische Details"
}
```

| HTTP-Status | Bedeutung |
|---|---|
| 400 | Ungültige Eingabe / fehlende Parameter |
| 401 | Nicht authentifiziert (Token fehlt/abgelaufen) |
| 403 | Keine Berechtigung (falsche Rolle) |
| 404 | Ressource nicht gefunden |
| 409 | Konflikt (z.B. doppelter Eintrag) |
| 500 | Interner Serverfehler |

---

## Rate Limiting

- **Standard:** 100 Requests / 15 Minuten pro IP
- **Login-Endpunkt:** 10 Versuche / 15 Minuten pro IP
- **Test-Push (`POST /api/push/test`):** 10 Zustellungen / 15 Minuten pro IP
- Bei Überschreitung: HTTP 429 mit `Retry-After` Header
