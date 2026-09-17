# Verzeichnis von Verarbeitungstätigkeiten (VVT) — CuraFlow

> **Rechtsgrundlage:** Art. 30 DSGVO (Verzeichnis von Verarbeitungstätigkeiten)
> **Stand:** 2026-09-17 · **Status:** Entwurf zur Prüfung/Freigabe durch die Datenschutzbeauftragte (Runa Schmidt) und die Personalabteilung.
> **Grundlage:** `ist_dokumentation.md` (Datenkatalog), `CL Curaflow.docx` (offizielle Rechtsgrundlagen), `vorlaeufiges_loeschkonzept.md` (Fristen), `TOM.md` (Maßnahmen), `AVV_KSR ab 29.08.2025_.docx`.
>
> **Legende Löschfrist:** Die Fristen sind dem **vorläufigen** Löschkonzept entnommen (Orientierungswerte). Endgültige Festlegung durch DSB/Personalabteilung.

---

## 1. Verantwortlicher und Datenschutzbeauftragte

| Rolle | Angabe |
| --- | --- |
| **Verantwortlicher (Art. 4 Nr. 7 DSGVO)** | Klinikum Südstadt Rostock, Eigenbetrieb der Hanse- und Universitätsstadt Rostock, Südring 81, 18059 Rostock, Tel. +49 (0)381 4401 -0 |
| **Datenschutzbeauftragte/r** | Runa Schmidt (datenschutz@kliniksued-rostock.de) |
| **Technischer Ansprechpartner** | Christian Knopke, OWC Open Work Consulting GmbH, Göthestraße 28, 18209 Bad Doberan (HRB 283707 B, Amtsgericht Charlottenburg; USt-IdNr. DE 463 870 054) |

---

## 2. Systemübersicht

| Merkmal | Wert |
| --- | --- |
| System | CuraFlow (Web-App, PWA) |
| Zweck | Webbasiertes Dienstplanungs- und Personalverwaltungssystem für Krankenhäuser |
| Frontend | React/Vite/TypeScript, TanStack Query, Radix UI, Tailwind CSS |
| Backend | Node.js/Express, REST-API, JWT-Auth |
| Datenbank | MySQL (Multi-Tenant: Master-DB + eine Tenant-DB pro Mandant) |
| Hosting | Lokaler Server im Krankenhaus (Docker/Coolify); **keine** Cloud-Übermittlung |
| Umgebungen | production, test, demo |

---

## 3. Kategorien betroffener Personen

- **Beschäftigte** (Mitarbeitende: Ärzte, Pflege, sonstiges Personal) — Hauptgruppe
- **Planer/Administratoren** (Klinikleitung, Dienstplanverantwortliche)
- **Leseberechtigte** (`readonly`-Rolle)
- **Super-Admins** (keine eigene DB-Rolle; E-Mail-Allowlist `SUPER_ADMINS_EMAILS` — umfasst die Betreiber-/IT-Administratoren, z. B. OWC, mit vollem, nicht einschränkbarem Zugriff)

> **Nicht betroffen:** Patienten, Bewerber, Lieferanten. CuraFlow verarbeitet **keine Patientendaten**.

---

## 4. Kategorien personenbezogener Daten

| Kategorie | Felder (verifiziert) | Art. 9 |
| --- | --- | --- |
| Stammdaten | `Employee`/`Doctor`: Name, Titel, Geburtsdatum, Adresse, E-Mail, Telefon, Vertragsart | – |
| Kontaktdaten | E-Mail, Telefon, private Kalender-E-Mail (`google_email`) | – |
| Beschäftigungsdaten | Position, Qualifikation, Eintritt/Austritt, Wochenstunden, Urlaubsanspruch | – |
| Dienstplandaten | `ShiftEntry`: Schicht, Datum, Zeitraum, Arbeitsplatz, Position | – |
| Abwesenheitsdaten | `CentralAbsenceEntry`/`AbsenceRequest`/`StaffingPlanEntry`: Abwesenheitstyp (Krank/Urlaub/Frei/…), `[TISO:CODE]`-Subtypen, Statuscodes (KO/MS/BV) | ⚠️ **ja** (Krankheit, Mutterschutz, Beschäftigungsverbot) |
| Dienstwünsche | `WishRequest`/`CentralWishRequest`: Wunschzeitraum, Position, Priorität, Begründung (Freitext) | potenziell (Freitext) |
| Qualifikationen/Zertifikate | `DoctorQualification`/`QualificationCertificate`: Nachweise, Zertifikatsscans (`file_data`), Analysetexte | potenziell (Gesundheitszeugnisse) |
| Zeitkonto/Salden | `TimeAccount`: Soll-/Ist-Stunden, Salden | – |
| Benutzerkonten | `app_users`: E-Mail, Passwort-Hash (bcrypt), Rolle, Berechtigungen, Login-Zeiten | – |
| Protokolldaten | `SystemLog`: Akteur (`app_users.id`), Objekt-IDs, Zeitstempel — **pseudonymisiert**, keine Klarnamen | – |

---

## 5. Verarbeitungstätigkeiten

| # | Zweck | Rechtsgrundlage | Datenkategorien | Betroffene | Empfänger (extern) | Drittland | Löschfrist (Entwurf) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| V1 | **Dienstplanung** (Schichten, Dienste, Rotationen, Pool) | Art. 6 Abs. 1 lit. b DSGVO; Art. 88 DSGVO i. V. m. § 26 BDSG; § 3 Abs. 2 Nr. 1 ArbSchG i. V. m. Tarifvertrag (TV-Ärzte/VKA, TVöD-K) | Stammdaten, Beschäftigungsdaten, Dienstplandaten | Beschäftigte, Planer | – (intern) | nein | Schichtdaten 2–3 Jahre, danach Anonymisierung |
| V2 | **Abwesenheitsverwaltung** (Urlaub, Krank, Mutterschutz) | Art. 6 Abs. 1 lit. b/c DSGVO; Art. 88 DSGVO i. V. m. § 26 BDSG; **Art. 9 Abs. 2 lit. b DSGVO i. V. m. § 22 Abs. 1 Nr. 1 lit. b BDSG** (Gesundheitsdaten) | Abwesenheitsdaten ⚠️ Art. 9 | Beschäftigte | Tisoware (Import, inbound) | nein | 3 Jahre; Art.-9-Detailfelder (`note`/`[TISO:CODE]`) nach 3 Jahren löschen |
| V3 | **Dienstwünsche** (Wunschkiste, Verbund) | Art. 6 Abs. 1 lit. b DSGVO; Art. 88 DSGVO i. V. m. § 26 BDSG | Dienstwünsche (inkl. Freitext-Begründung) | Beschäftigte | – (intern) | nein | 1 Jahr nach Planungsjahr; Freitext früher |
| V4 | **Qualifikations-/Zertifikatsverwaltung** | Art. 6 Abs. 1 lit. b DSGVO; § 26 BDSG; potenziell Art. 9/§ 22 BDSG | Qualifikationen, Zertifikatsscans, Analysetexte | Beschäftigte | Certificate-LLM (lokal, OpenAI-kompatibel) | nein (lokal) | Solange Beschäftigung + bis 10 Jahre nach Austritt |
| V5 | **Zeitkonto-/Urlaubssalden** | Art. 6 Abs. 1 lit. c DSGVO; § 26 BDSG; § 147 AO (steuerlich) | Zeitkonto/Salden | Beschäftigte | – (intern) | nein | 10 Jahre nach Austritt |
| V6 | **Benutzer-/Berechtigungsverwaltung** (Login) | Art. 6 Abs. 1 lit. b DSGVO; § 26 BDSG | Benutzerkonten (E-Mail, Passwort-Hash, Rolle, Login-Zeiten) | Beschäftigte, Planer, Leseberechtigte | – (intern) | nein | Konto 6 Monate nach Ausscheiden (Deaktivierung sofort) |
| V7 | **E-Mail-Benachrichtigungen** (Dienstplan, Passwort-Reset, Reminder) | Art. 6 Abs. 1 lit. b DSGVO; § 26 BDSG | E-Mail-Adresse, Name, Dienstplan (ICS), temporäres Passwort | Beschäftigte | **Brevo** (API) bzw. SMTP-Provider | nein (Brevo = EU/Frankreich) | Zweckgebunden; ICS/Reminder zeitnah |
| V8 | **Statistik/Reporting** (PPUGV/PPBV, Stammdaten-Auswertung) | Art. 6 Abs. 1 lit. c/f DSGVO | Aggregierte Kennzahlen (kein Personenbezug); bei Stammdaten-Auswertung: Beschäftigungsdaten | Beschäftigte (aggregiert) | PPUGV/PPBV/Stammdat (inbound) | nein | Statistik-Caches 2 Jahre |
| V9 | **Protokollierung/Audit** (Art. 32) | Art. 6 Abs. 1 lit. c/f DSGVO; Art. 32 DSGVO; § 26 BDSG | Protokolldaten (pseudonymisiert: IDs statt Klarnamen) | Beschäftigte, Planer, Admins | – (intern) | nein | SystemLog 2 Jahre; Details nach 6 Monaten anonymisieren |
| V10 | **Stammdaten-Import** (aus Tisoware/externer DB) | Art. 6 Abs. 1 lit. b/c DSGVO; § 26 BDSG | Beschäftigungsdaten (Name, Eintritt/Austritt, Fehlzeiten) | Beschäftigte | Tisoware, Stammdat (inbound) | nein | folgt den Quelldaten-Fristen |
| ~~V11~~ | ~~Videokonferenz (CoWork/Jitsi)~~ | **entfällt** — Verarbeitung abgeschaltet (2026-09) | – | – | – | – | – |

---

## 6. Empfänger und Übermittlungen

### 6.1 Interne Empfänger

- Klinikleitung / Dienstplanverantwortliche (Master-Frontend)
- Personalabteilung / HR
- System-Administratoren

### 6.2 Externe Empfänger / Auftragsverarbeiter

| Empfänger | Rolle | AVV-Status |
| --- | --- | --- |
| Dienstleister (OWC — Betrieb/Wartung) | Auftragsverarbeiter | ⚠️ AVV als **Vorlage** vorhanden (`AVV_KSR ab 29.08.2025_.docx`), Pflichtfelder offen |
| Brevo (E-Mail-Versand) | (Unter-)Auftragsverarbeiter | ⚠️ in AVV-Subunternehmer-Anlage zu listen |
| Tisoware (inbound, read-only) | Krankenhaus-internes System | ⚠️ Vereinbarung zu klären |
| Stammdat (inbound) | Krankenhaus-internes System | ⚠️ Vereinbarung zu klären |
| Certificate-LLM | Lokal (OpenAI-kompatibel) | ⚠️ bei lokalem Betrieb kein AVV; extern = AVV nötig |
| Ticket-System | Support | ⚠️ zu klären |

### 6.3 Drittlandübermittlungen

- **Keine.** Alle Datenverarbeitungen finden lokal im Krankenhaus bzw. innerhalb der EU/EWR statt. Brevo hat Sitz in Frankreich (EU).

---

## 7. Aufbewahrungsfristen (Übersicht)

Die vollständige Fristentabelle mit Rechtsgrundlagen steht in `vorlaeufiges_loeschkonzept.md` (Abschnitt 2). Kernpunkte:

| Datenkategorie | Frist (Entwurf) |
| --- | --- |
| Personalakte (Stammdaten, Vertrag, Zeitkonto) | 10 Jahre nach Austritt |
| Dienstplan-/Schichtdaten | 2–3 Jahre, danach Anonymisierung |
| Abwesenheiten (inkl. Art. 9) | 3 Jahre, Art.-9-Details früher löschen |
| Dienstwünsche | 1 Jahr nach Planungsjahr |
| Qualifikationen/Zertifikate | Beschäftigung + bis 10 Jahre nach Austritt |
| Benutzerkonto | 6 Monate nach Ausscheiden |
| SystemLog | 2 Jahre, Details nach 6 Monaten anonymisieren |
| Tokens (E-Mail-Verif., Reminder) | sofort nach Zweck, max. 30 Tage |

> ⚠️ **Hinweis:** Die Fristen sind **noch nicht final freigegeben** und derzeit **nicht technisch durchgesetzt** (keine Lösch-Cronjobs). Siehe „offene Punkte".

---

## 8. Technische und organisatorische Maßnahmen (Art. 32 DSGVO)

Siehe `TOM.md` und `TOM_Checkliste_ausgefuellt.md`. Kernmaßnahmen:

- **Pseudonymisierung** der Protokollierung (interne IDs statt Klarnamen)
- **Zugangskontrolle:** JWT, bcrypt (Cost 12), optional 2FA, Rate-Limiting, Auto-Logoff (15 min)
- **Zugriffskontrolle:** Rollen (`admin`/`user`/`readonly`) + 13 Permission-Keys + Super-Admin-Allowlist
- **Weitergabekontrolle:** TLS (Proxy), `db_tokens` AES-256-GCM
- **Eingabekontrolle:** strukturierte Protokolle (P1–P6), Akteur über `app_users.id`
- **Trennbarkeit:** Multi-Tenant (Master + Tenant-DBs), Prod/Test/Demo getrennt
- **Verfügbarkeit:** tägliche Backups (MySQL + Server-Spiegelung)

---

## 9. Offene Punkte (für die Freigabe)

| # | Punkt | Verantwortlich |
| --- | --- | --- |
| 1 | AVV-Vorlage ausfüllen + unterzeichnen, Subunternehmer (Brevo) benennen | Klinikum / OWC |
| 2 | Löschfristen final freigeben (derzeit „vorläufig") | DSB + Personalabteilung |
| 3 | Lösch-Cronjobs implementieren (Art. 17) | IT/Entwicklung |
| 4 | Datenschutz-Folgenabschätzung (Art. 35) prüfen — bei Art.-9-Daten wahrscheinlich erforderlich | DSB |
| 5 | Betriebsvereinbarung / BetrVG-Abstimmung (§ 87 Abs. 1 Nr. 6) | Klinikleitung + Personalrat |
| 6 | Auskunfts-/Export-Endpunkt (Art. 15) | Entwicklung |
| 7 | `SystemLog`-Lesezugriff über DB-Proxy sperren | Entwicklung |

---

## Verwandte Dokumente

- `docs/datenschutz/ist_dokumentation.md` — IST-Aufnahme (Datenkatalog)
- `docs/datenschutz/protokollierungskonzept.md` — Logging-Konzept (P1–P8)
- `docs/datenschutz/vorlaeufiges_loeschkonzept.md` — Lösch-/Aufbewahrungsfristen
- `docs/datenschutz/TOM.md` + `TOM_Checkliste_ausgefuellt.md` — technische/organisatorische Maßnahmen
- `docs/datenschutz/Berechtigungskonzept.md` — Rollen-/Berechtigungsmodell
- `docs/datenschutz/AVV_KSR ab 29.08.2025_.docx` — AVV-Vorlage
- `docs/datenschutz/CL Curaflow.docx` — Datenschutz-Checkliste des Krankenhauses
