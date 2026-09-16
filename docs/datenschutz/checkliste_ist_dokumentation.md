# Checkliste — DSGVO IST-Dokumentation CuraFlow

> Stand: 2026-08-06 · Zweck: Abarbeitungs-Checkliste für die Erstellung der IST-Dokumentation
> (`ist_dokumentation.md`). ☑ = bereits erledigt · ☐ = noch offen · 🔶 = teilweise / benötigt externe Angabe
>
> **Wichtig:** Die umfangreiche Recherche zu allen 9 Abschnitten ist abgeschlossen (Ergebnisse liegen in der Session vor). Was noch fehlt, ist die **Zusammenführung in die Datei `ist_dokumentation.md`** sowie einige **organisatorische Angaben** (Verantwortlicher, Ansprechpartner, Hosting-Region, AV-Verträge).

---

## 1. Systemübersicht

- ☑ Name, Version, Zweck, Programmiersprachen, Frameworks ermittelt
  - Name: **CuraFlow**, Version **1.0.0** (`package.json`)
  - Zweck: Krankenhaus-Dienstplanung & Personalverwaltung (Web-App)
  - Frontend: React/Vite/TypeScript, TanStack Query, Radix UI, Tailwind
  - Backend: Node.js/Express (ES Modules), MySQL (Master-DB + Tenant-DBs), JWT
- ☑ Deployment dokumentiert
  - Betrieb: **lokaler Coolify-Server im Krankenhaus** (Docker), Reverse-Proxy mit SSL
  - **Keine** Cloud-Übertragung von Benutzerdaten — `ist_dokumentation.md` Abschnitt 1.3 (aus README entfernt)
  - Umgebungen: production / test (`docker-compose.test.yml`) / demo (`docker-compose.demo.yml`)
  - Container: ja (Dockerfile, Dockerfile.coolify)
- ☑ **Verantwortlicher i.S.d. Art. 4 Nr. 7 DSGVO** — eingetragen: Klinikum Südstadt Rostock, Südring 81, 18059 Rostock, Tel. +49 (0)381 4401 -0 (`ist_dokumentation.md` Abschnitt 1.2; README „Kontakt" ohne DSGVO-Bezug)
- ☑ **Ansprechpartner Technik** — eingetragen: Christian Knopke, christian.knopke@opnwork.de, OWC Open Work Consulting GmbH, Göthestraße 28, 18209 Bad Doberan (README, Abschnitt „Kontakt")
- ☑ **Datenschutz-Kontakt** — eingetragen: datenschutz@kliniksued-rostock.de (`ist_dokumentation.md` Abschnitt 1.2 — aus README entfernt)
- ☑ **Hosting-Region / Standort** — eingetragen: lokaler Server im Krankenhaus, Standort Klinikum Südstadt Rostock, Südring 81, 18059 Rostock (`ist_dokumentation.md` Abschnitt 1.3; README „Installationshinweise")

---

## 2. Datenkatalog — das Herzstück

- ☑ Recherche abgeschlossen: **alle Tabellen + personenbezogenen Felder** erfasst (Master-DB + Tenant-DBs)
- ☑ Kernfragen explizit beantwortet:
  - **Krankheitsgrund/Diagnose:** Nein, kein freier Diagnosetext — ABER Abwesenheitscodes (`Krank`), Tisoware-Subtypen als `[TISO:CODE]`-Vermerk im Notizfeld, Statuscode `KO` → **Art. 9 relevant**
  - **Schwangerschaft:** indirekt ja — Positionen `Mutterschutz`/`Elternzeit`, TISO-Codes, Statuscodes `MS`/`BV` → **Art. 9 relevant**
  - **Impfstatus:** Nein (kein Feld gefunden)
  - **Private Handynummern:** kein dediziertes Handy-Feld; `Doctor.phone`/`Employee.phone` (dienstlich/privat nicht differenziert); `google_email` = privater Kalender-Account
  - **Bankdaten / Religion / Gewerkschaft:** Nein
- ☑ Code-Änderung umgesetzt: **Tisoware-Krankheits-Subtypen werden wieder importiert**, aber **nicht im UI angezeigt** (Datenminimierung auf Anzeigeebene; Zugriff nur Admins mit `can_manage_system`) — dokumentiert in `ist_dokumentation.md` Abschnitt 2.1/2.2 (Hinweis aus README entfernt)
- ☑ **Tabelle je personenbezogenem Feld** in `ist_dokumentation.md` angelegt
  (Master-DB + Tenant-DB, alle Tabellen mit Spalten; Kernfragen zu Krankheitsgrund/Schwangerschaft/Impfstatus/Handynummern explizit beantwortet)
- ☑ Kategorien im Dokument abgedeckt — verifiziert: Stammdaten (`Employee`, `Doctor`), Qualifikationen (`DoctorQualification`, `QualificationCertificate`), Arbeitszeiten (`target_hours_per_week`, Shift-Zeiten), Schichten (`ShiftEntry`), Abwesenheiten (`CentralAbsenceEntry`, `AbsenceRequest`), Wünsche (`WishRequest`, `CentralWishRequest`), Kontaktdaten (`email`/`phone`/`google_email`), Kontostände (`TimeAccount`, `EmployeeVacationYear`), Logs (`SystemLog`); alle auch in der Art.-30-Tabelle

---

## 3. Betroffene und Datenquellen

- ☑ Recherche abgeschlossen:
  - Betroffene: **Mitarbeiter** (angestellt), Lesende (readonly), Admins/Planer (Leitung), externe Springer (Rotationen)
  - **Keine** Bewerber- oder Patientendaten
  - Quellen: manuelle Eingabe (UI), Selbstbedienung (Wünsche/Anträge), **Tisoware-Import** (Abwesenheiten, Ein-/Austritt), **Stammdaten-Import** (externe `mitarbeiter`-DB), Seed-Skripte, System automatisch
  - Ex-Mitarbeiter: Soft-Delete (`is_active=0`), kein automatisches Löschen
- ☑ Abschnitt in `ist_dokumentation.md` formuliert (Abschnitt 3: Betroffenengruppen-Tabelle, Datenquellen-Tabelle mit Richtung, Ex-Mitarbeiter-IST, Datenschutz-Bezug)

---

## 4. Datenfluss und Schnittstellen

- ☑ Interner Datenfluss dokumentiert: Frontend (React SPA) → REST `/api` + SSE (`/api/auth/events/stream`) → Express → `tenantDbMiddleware` (X-DB-Token, AES-GCM) → MySQL Master-DB + Tenant-DBs
- ☑ Externe Empfänger recherchiert (Daten raus / Rechtsgrundlage / AVV / Drittland):
  - E-Mail (Brevo API ODER SMTP): Empfänger-Adresse, Name, Temp-Passwort im Klartext (reset), ICS-Anhang → AVV offen
  - **Tisoware** (INBOUND, READ ONLY): Abwesenheiten, Stammdaten → AVV offen
  - PPUGV/PPBV/Stammdaten (INBOUND): Statistiken aggregiert (kA), Stammdaten personal → AVV offen
  - OpenHolidays API (INBOUND): nur Ländercode/Bundesland/Datumsbereich
  - ~~**Jitsi/CoWork** (OUTBOUND): Name, E-Mail, JWT, Audio/Video — **Default `meet.jit.si` (öffentliches SaaS, Drittland USA)** → AVV offen~~ → **entfernt** (CoWork abgeschaltet, siehe nächster Punkt)
  - Certificate-LLM (OpenAI-kompatibel, lokal): OCR-Text von Zertifikaten (bis 6000 Zeichen)
  - Ticket-System: Reporter-E-Mail, Konsole-Logs, db_token-Präfix
- ☑ **CoWork/Jitsi aus Code deaktiviert** (Widget nicht mehr gemountet, `/api/auth/cowork*` + `/api/auth/jitsi-token` → HTTP 410 Gone; keine Audio-/Video-/JWT-Übertragung an Dritte mehr möglich). Der AVV-Bedarf für Jitsi entfällt damit; **DSB-Verifikation ausstehend**
- ☑ **Legacy-LLM-AutoFill aus Code entfernt** (kein KI-Datentransfer mehr möglich)
- ☑ **Google-Calendar-Platzhalter aus Code + Doku entfernt** (keine Google-Schnittstelle mehr; ICS-Email-Funktion bleibt)
- ☑ Pro Schnittstelle Rechtsgrundlage + AV-Vertrag-Status in `ist_dokumentation.md` eingetragen (Abschnitt 4.2: Rechtsgrundlagen-Entwurf je Schnittstelle, AVV-Status vorhanden/fehlt/entfällt, Drittland-Bewertung; Zusammenfassung: Brevo AVV erforderlich/fehlend, Jitsi entfällt (abgeschaltet), Tisoware/Stammdat intern zu klären — **DSB-Verifikation ausstehend**)

---

## 5. Berechtigungs- und Rollenkonzept IST

- ☑ Rollen verifiziert: exakt 3 (`admin`, `user`, `readonly`) + Super-Admin (E-Mail-Bypass via `SUPER_ADMINS_EMAILS`)
- ☑ 13 Permission-Keys erfasst (`server/utils/permissions.ts`): can_manage_users, can_approve_absence, can_manage_master_data, can_link_employees, can_manage_groups, can_manage_workplace_links, can_manage_shift_vacation, can_manage_system, can_manage_cowork, can_approve_wishes, can_send_schedule_emails, can_assign_pool_shifts, can_edit_schedule
- ☑ Sichtbarkeits-Matrix recherchiert („Was sieht Rolle `user` von anderen Mitarbeitern?"):
  - Namen/Initialen: ja · Telefonnummern: API ja, UI nicht gerendert · E-Mails: API ja
  - Zeitkonten/Salden: nein · Abwesenheiten als Positionen (Krank/Urlaub ohne Detail): ja im Teamplan
  - Wünsche anderer: API ja, UI filtert auf eigene · Zertifikate: nur eigene · Qualifikationen: auch **ohne Login** lesbar (`PUBLIC_READ_TABLES`) ⚠️
- ☑ Auth-Mechanismen dokumentiert: bcrypt (Cost 12, Seeds 10), JWT in `localStorage` (kein httpOnly Cookie), 24h Ablauf, **keine 2FA**, **kein Account-Lockout** (nur IP-Rate-Limit), kein Self-Service-Passwort-Reset
- ☑ Tisoware-Verknüpfung + Berechtigungen in README dokumentiert (Team-Seite nur admin; `can_link_employees`; `can_manage_system` für Import)
- ☑ Bekanntes Gap dokumentieren: `GET /api/staff/central-employees` ist nur JWT-geschützt (keine feingranulare Permission) → **Risiko hoch** (dokumentiert in `ist_dokumentation.md` Abschnitt 5.4; Hinweis aus README entfernt)
- ☐ **Optionale Code-Fix-Aufgabe:** Permission am Endpoint `central-employees` ergänzen (noch offen)

---

## 6. Speicherung, Aufbewahrung, Löschung

- ☑ Speicherorte dokumentiert: MySQL Master-DB + Tenant-DBs (lokale Server im Krankenhaus)
- ☑ **Backups im Betrieb umgesetzt** (`ist_dokumentation.md` Abschnitt 6.1): MySQL-Datenbank **täglich** gesichert, Coolify-Server **täglich** gespiegelt (aus README entfernt)
  - Hinweis: In der App selbst kein automatisiertes Backup (Tabelle `BackupLog` wird nie beschrieben, Endpoint ist Placeholder) — Backup läuft extern (Krankenhaus)
- ☑ Bestehende Löschmechanismen recherchiert: Hard-Delete `app_users` (`DELETE /users/:userId`), Hard-Delete Doctor, Master-Employee-Delete nur wenn inaktiv, Soft-Delete (`is_active`) mit Reaktivierung
- ☐ **Kein formelles Löschkonzept / keine Lösch-Cronjobs** — als offenes Risiko dokumentieren (Art. 17)
- ☐ Aufbewahrungsfristen im Code erfassen (IST): Reminder-Token 14 Tage, Wish-Reminder stündlich, Tisoware-Import täglich 01:30, PPUGV-Cache täglich 01:00 (CoWork-Invite/Jitsi-JWT entfallen — abgeschaltet)

---

## 7. TOMs nach Art. 32 DSGVO (IST)

- ☑ TLS: Terminierung am Reverse-Proxy (Coolify/Caddy); kein HTTP→HTTPS-Redirect im App-Code; HSTS nur via Helmet-Default; CSP deaktiviert (Proxy-Aufgabe)
- ☑ Verschlüsselung at Rest: **keine** für Applikationsdaten; nur AES-256-GCM für `db_tokens` (Key aus `JWT_SECRET`)
- ☑ Passwort-Policies: min. 8 Zeichen, bcrypt Cost 12; kein Komplexitätszwang
- ☑ Logging: `console.*`, keine strukturierte Logging-Lösung; **PII in Logs** (req.body bei 404/dbProxy-Fehlern, Empfänger-E-Mails in `email.ts`, Admin-E-Mails) ⚠️
- ☑ Audit-Log: `SystemLog` nur für Löschungen/Admin-Tools; **kein** Login-/Zugriffsprotokoll
- ☑ Pseudonymisierung: keine
- ☑ Trennung Prod/Test: ja (separate Compose-Stacks, Test-Secrets via Pflicht-Env)
- ☑ Outbound-TLS: SMTP/Tenant-DB-Verify per Default aus (`SMTP_ALLOW_INSECURE_TLS`, `DB_ALLOW_INSECURE_TLS`) ⚠️
- ☐ TOM-Übersicht in `ist_dokumentation.md` zusammenstellen

---

## 8. Protokollierung und Betroffenenrechte

- ☑ Recherche abgeschlossen:
  - Plan-Änderungen: nur teilweise protokolliert (Löschungen via `SystemLog`); kein vollständiges Änderungs-/Zugriffsprotokoll
  - **Auskunft Art. 15:** kein Export-Endpunkt (nur `export_mysql_as_json`, `master/database/dump` ≤300 Zeilen/Tabelle, Excel-Export) → **Risiko hoch**
  - **Löschung Art. 17:** nur admin-initiiert, kein Self-Service, kein vollständiges Cascading (z. B. CoWorkInvite/EmailVerification bleiben)
  - **Berichtigung Art. 16:** `PATCH /api/auth/me` + Admin-Endpoints vorhanden
  - **Export-Button:** nein
  - **Einwilligung (Consent):** kein Consent-Tracking; keine Datenschutzerklärung/Impressum-Seite im Frontend
- ☐ Abschnitt in `ist_dokumentation.md` formulieren

---

## 9. Besonderheiten Krankenhaus

- ☑ Recherche abgeschlossen:
  - Abwesenheitsanzeige: Teamplan zeigt **Positionstyp** (Krank/Urlaub/Frei/…) — **ohne** Grund-Detail im Plan; TISO-Subtypen/Statuscodes existieren in DB (nicht im UI)
  - Dienstliche/private Kontaktdaten: **nicht getrennt** (`Doctor.phone`, `google_email` als privater Kalender)
  - Teamplan: für **alle authentifizierten Nutzer** einsehbar (nicht stationsgebunden); Mandantentrennung (Tenant-DB) trennt Abteilungen, innerhalb eines Tenants sehen alle alles
- ☐ Abschnitt in `ist_dokumentation.md` formulieren

---

## Abschließende Aufgaben (Todo)

- ☐ **Impressum- und Datenschutzerklärungs-Seiten im Frontend anlegen** — Art. 13 DSGVO (Verantwortlicher, DSB-Kontakt, Zwecke, Rechte) + Impressum nach § 5 DDG; Links auf der Login-Seite („leicht zugänglich"). Daten dafür liegen bereits vor (README „Kontakt"; DSB-Kontakt in `ist_dokumentation.md` Abschnitt 1.2). **Priorität hoch**
- ☑ **`ist_dokumentation.md` erstellt** — alle 9 Abschnitte + Risikoliste (hoch/mittel/niedrig) + Art.-30-Entwurf; Datenkatalog (Abschnitt 2) vollständig ausgearbeitet
- ☐ **Offene Risiken** priorisiert auflisten (hoch/mittel/niedrig) — in `ist_dokumentation.md` bereits enthalten (prüfen/abstimmen)
- ☐ **Verzeichnis von Verarbeitungstätigkeiten (Art. 30)** — Entwurf in `ist_dokumentation.md` enthalten; durch DSB prüfen/ergänzen:
  | Zweck | Rechtsgrundlage (§26 BDSG / Art.9 Abs.2 b) | Datenkategorien | Empfänger | Löschfrist |
- ☑ Organisatorische Angaben Verantwortlicher / Ansprechpartner / Datenschutz-Kontakt / Hosting-Region — **eingetragen** (README „Kontakt" + `ist_dokumentation.md` Abschnitt 1.2/1.3)
- ☐ **AV-Verträge klären** (Brevo, Tisoware, Stammdaten) — externe Prüfung erforderlich (Jitsi entfällt)
- ☐ Optionaler Code-Fix: Permission am Endpoint `GET /api/staff/central-employees` ergänzen

---

### Erledigte Code-/Doku-Änderungen (Kontext für den/die Datenschutzbeauftragte)

- ☑ Legacy-LLM-AutoFill entfernt (Route, Engine, Dialog, `openai`-Dependency, toter UI-Eintrag, `scorePlan`) — deterministische Planentscheidung ohne KI-Datentransfer
- ☑ Google-Calendar-Platzhalter entfernt (Route, Client-Methoden, Doku) — keine Google-Schnittstelle aktiv
- ☑ Tisoware-Krankheits-Subtypen: Import wiederhergestellt, UI-Anzeige entfernt
- ☑ Hartcodiertes Default-Passwort ersetzt (2026-08-06) — Pflicht-Env `CURAFLOW_MIGRATE_DEFAULT_PASSWORD`; dokumentiert in `ist_dokumentation.md` (Offene Risiken #9); Sicherheits-Hinweis aus README-Konfiguration entfernt
- ☑ README überarbeitet: Projektbeschreibung, Hauptfeatures, Architekturüberblick, technische Komponenten, Installations-/Konfigurationshinweise, Rollen & Berechtigungen, API-Endpunkte, Beispiel-Workflows — DSGVO-/Sicherheits-/Risiko-Inhalte in `ist_dokumentation.md` bzw. diese Checkliste überführt
- ☑ Branch `chore/legacy-cleanup-and-tisoware-datenschutz` mit 2 Commits gepusht
