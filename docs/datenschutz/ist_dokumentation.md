# DSGVO IST-Dokumentation — CuraFlow

> **Zweck:** Faktenbasierte IST-Dokumentation für den/die externe Datenschutzbeauftragte.
> **Grundsatz:** Es wird ausschließlich der aktuelle Stand im Code, in der Datenbank und im Deployment beschrieben — kein Soll-Konzept. Nicht Verifizierbares ist als „TODO: auszufüllen" bzw. „nicht implementiert" markiert.
> **Stand:** 2026-08-06

---

## 1. Systemübersicht

### 1.1 Software

| Merkmal | Wert |
| --- | --- |
| Name | **CuraFlow** |
| Version | 1.0.0 (`package.json`, `server/package.json`) |
| Zweck | Webbasiertes Dienstplanungs- und Personalverwaltungssystem für Krankenhäuser/Kliniken (Schichtdienste, Bereitschaft, Rotationen, Abwesenheiten, Dienstwünsche, Qualifikationen, Stellenplan) |
| Frontend | React (SPA) mit Vite, TypeScript, TanStack Query, Radix UI, Tailwind CSS |
| Backend | Node.js/Express (ES Modules), REST-API, JWT-Auth |
| Datenbank | MySQL (multi-tenant: zentrale Master-DB + eine Tenant-DB pro Mandant/Abteilung) |

### 1.2 Verantwortliche Stellen

| Rolle | Angabe | Status |
| --- | --- | --- |
| **Verantwortlicher i.S.d. Art. 4 Nr. 7 DSGVO** | Klinikum Südstadt Rostock (Eigenbetrieb der Hanse- und Universitätsstadt Rostock), Südring 81, 18059 Rostock, Tel. +49 (0)381 4401 -0 | ✅ eingetragen |
| **Ansprechpartner Technik** | Christian Knopke, christian.knopke@opnwork.de, OWC Open Work Consulting GmbH, Göthestraße 28, 18209 Bad Doberan; Handelsregister HRB 283707 B, Amtsgericht Charlottenburg; USt-IdNr. DE 463 870 054 | ✅ eingetragen |
| **Datenschutz-Kontakt** | datenschutz@kliniksued-rostock.de | ✅ eingetragen |

### 1.3 Deployment

| Merkmal | IST |
| --- | --- |
| Hosting-Provider | **Kein Cloud-Provider.** Lokaler Server im Krankenhaus, betrieben mit **Docker / Coolify** |
| Standort / Region | Klinikum Südstadt Rostock, Südring 81, 18059 Rostock (lokale Infrastruktur) |
| Cloud-Übertragung | **Keine** — Frontend, Backend und alle MySQL-Datenbanken laufen lokal; es werden keine Benutzerdaten in eine Cloud hochgeladen |
| Umgebungen | production (Krankenhaus), test (`docker-compose.test.yml`, `NODE_ENV=test`), demo (`docker-compose.demo.yml`, `CURAFLOW_INSTANCE_KIND=demo`) |
| Container | Ja (Dockerfile, Dockerfile.coolify); Reverse-Proxy (Caddy/Coolify) terminiert TLS |
| TLS | Terminierung am Reverse-Proxy; die App lauscht auf HTTP :3000 |

**Hinweis (IST):** Das Repo enthält weiterhin Dokumentation und Konfiguration für ein früheres Railway-Deployment (`RAILWAY_*.md`, `server/railway.json`, `server/nixpacks.toml`). Diese ist für den aktuellen Betrieb **nicht** maßgeblich; der Betrieb erfolgt lokal.

---

## 2. Datenkatalog

> **Quellen (verbindlich):** `server/scripts/seed-runtime-shared.js`, `server/scripts/seed-test-data.js`, `server/migrations/*.sql`, `server/utils/masterMigrations.ts`, `server/utils/tenantMigrations.ts`. Das reale Schema verwendet CamelCase-Spaltennamen; `docs/DATABASE.md` wurde am 2026-08-06 auf den aktuellen Schema-Stand aktualisiert.
>
> **Legende:**
> - **Personenbezug:** PB = direkt personenbezogen · PB* = über Personen-ID/Fremdschlüssel · Secret = Zugangsdaten/Token · kA = keine personenbezogenen Daten
> - **Art. 9:** JA = besondere Kategorien (Gesundheitsdaten) · potenziell = Freitext, kann gesundheitsbezogen sein · – = nein
> - **Pflichtfeld:** Spalte `NOT NULL` ohne Default
> - **Quelle:** UI(Admin/HR/User) · Tisoware (Import) · Stammdat (Import) · System (automatisch) · Seed (Demo/Test)

### 2.1 Kernfragen — vorab beantwortet

| Frage | Antwort (IST) |
| --- | --- |
| **Krankheitsgrund / Diagnose gespeichert?** | **Kein freier Diagnosetext.** Es werden Abwesenheitscodes gespeichert: `position = 'Krank'` sowie Tisoware-Subtypen als `[TISO:CODE]`-Vermerk im `note`-Feld (z. B. „Krank mit AU-Bescheinigung", „Krank Quarantäne", „Krank Infektion"). Zusätzlich Statuscode `'KO'` („Krank ohne Entgelt") im Stellenplan. Das sind **Arbeitsunfähigkeits-/Fehlzeitendaten → Art. 9**, aber keine Diagnose. |
| **Schwangerschaft gespeichert?** | **Kein explizites Feld**, aber indirekt: Positionen `'Mutterschutz'`/`'Elternzeit'`, TISO-Codes `[TISO:551]`/`[TISO:5511]`, Statuscodes `'MS'`/`'BV'` im Stellenplan → **Art. 9**. |
| **Impfstatus gespeichert?** | **Nein.** Kein Impf-Feld in einer Tabelle gefunden. |
| **Private Handynummern?** | **Kein dediziertes Handy-Feld.** `Doctor.phone` / `Employee.phone` (Label „Telefon", dienstlich/privat nicht differenziert). `Doctor.google_email` dient als Kalender-/Benachrichtigungs-E-Mail. |
| **Bankdaten?** | **Nein.** Keine IBAN/Kontonummer/Gehalt. Tarifkataloge enthalten nur Bezeichnungen (z. B. „E9"), keine Entgeltwerte. |
| **Religion / Gewerkschaft?** | **Nein.** |

### 2.2 Master-Datenbank (zentral)

#### `app_users` — Systembenutzer (Login)

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK | User-ID | PB* | – | ja | System |
| email | VARCHAR(255) UNIQUE NOT NULL | E-Mail-Adresse (Login) | PB | – | ja | UI(Admin)/Seed |
| password_hash | VARCHAR(255) NOT NULL | Passwort-Hash (bcrypt) | PB | – | ja | UI(Admin) |
| full_name | VARCHAR(255) DEFAULT '' | Name | PB | – | nein | UI(Admin) |
| role | ENUM('admin','user','readonly') NOT NULL | Rolle | PB | – | nein | UI(Admin) |
| doctor_id | VARCHAR(36) | Verknüpfung Mitarbeiter | PB* | – | nein | UI(Admin) |
| is_active | TINYINT(1) | Konto aktiv | PB | – | nein | UI(Admin) |
| allowed_tenants | JSON | Mandanten-Zugriff | PB | – | nein | UI(Admin) |
| allowed_groups | JSON | Verbund-Zugriff | PB | – | nein | UI(Admin) |
| group_admin_groups | JSON | Verbund-Admin | PB | – | nein | UI(Admin) |
| allowed_rotation_groups | JSON | Rotationspool-Zugriff | PB | – | nein | UI(Admin) |
| rotation_admin_groups | JSON | Rotationspool-Admin | PB | – | nein | UI(Admin) |
| must_change_password | TINYINT(1) | Passwort-Wechsel erzwungen | PB | – | nein | System |
| permissions | JSON | Feingranulare Rechte | PB | – | nein | UI(Admin)/System |
| email_verified | TINYINT(1) | E-Mail-Verifizierung (derzeit ohne Verifikations-Flow) | PB | – | nein | System |
| email_verified_date | DATETIME | Zeitstempel | PB | – | nein | System |
| last_login / last_seen_at | DATETIME | Login-/Online-Zeitpunkte | PB | – | nein | System |
| theme, section_config, collapsed_sections, schedule_* , wish_*, grid_font_size | JSON/VARCHAR/TINYINT | UI-Präferenzen | kA | – | nein | UI(User) |
| wish_hidden_doctors | JSON | Ausgeblendete Kollegen-IDs | PB* | – | nein | UI(User) |
| created_date / updated_date | DATETIME | Audit | kA | – | nein | System |

#### `TrustedDevice` — vertraute Browser (2FA-Ausnahme)

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK | Geräte-ID | kA | – | ja | System |
| user_id | VARCHAR(36) NOT NULL | Zuordnung zum Benutzer | PB* | – | ja | System |
| token_hash | CHAR(64) UNIQUE NOT NULL | **SHA-256-Hash** des Geräte-Tokens (das Token selbst wird nie gespeichert) | Secret | – | ja | System |
| label | VARCHAR(255) | Gekürzter User-Agent als Anzeigename (Browser/Betriebssystem) | PB | – | nein | System |
| created_date / last_used_date | TIMESTAMP | Ausstellung und letzte Nutzung | PB | – | nein | System |
| expires_date | TIMESTAMP | Ablauf (`TRUSTED_DEVICE_DAYS`, Standard 30 Tage) | PB | – | nein | System |

> Zweck: Nach einem erfolgreich eingegebenen zweiten Faktor darf der Browser
> befristet darauf verzichten. Die Entscheidung fällt serverseitig gegen diese
> Zeile – ein Flag im Browser wäre fälschbar.
>
> **Löschung:** automatisch wirkungslos durch `expires_date`; gelöscht wird die
> Zeile bei Passwortänderung (auch `force-change-password`), beim Deaktivieren
> der Zwei-Faktor-Authentifizierung sowie durch den Benutzer selbst im Kontomenü
> („Vertraute Geräte"). Mit der Tabelle entfällt auch der Nutzungszweck der
> zugehörigen `SystemLog`-Einträge.
>
> **Datenminimierung:** Es wird **keine IP-Adresse** gespeichert. Der User-Agent
> dient ausschließlich der Wiedererkennbarkeit für den Benutzer.

#### `db_tokens` — Mandanten-Zugangsdaten

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK | Mandanten-ID | kA | – | ja | UI(Admin) |
| name | VARCHAR(100) NOT NULL | Name | kA | – | ja | UI(Admin) |
| token | TEXT NOT NULL | **AES-256-GCM-verschlüsselte** DB-Zugangsdaten (host/user/password) | Secret | – | ja | UI(Admin) |
| host / db_name | VARCHAR | Infrastruktur | kA | – | nein | UI(Admin) |
| created_by | VARCHAR(255) | E-Mail des Admins | PB | – | nein | System |

#### `Employee` — zentrale Mitarbeiter-Stammdaten

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK |  | PB* | – | ja | System |
| payroll_id | VARCHAR(50) | Personalnummer | PB | – | nein | Tisoware/Stammdat/UI(HR) |
| last_name | VARCHAR(200) NOT NULL | Nachname | PB | – | ja | UI(HR)/Stammdat |
| first_name | VARCHAR(100) | Vorname | PB | – | nein | UI(HR)/Stammdat |
| former_name | VARCHAR(200) | früherer Name | PB | – | nein | UI(HR)/Stammdat |
| date_of_birth | DATE | Geburtsdatum | PB | – | nein | UI(HR)/Stammdat |
| email | VARCHAR(255) | E-Mail | PB | – | nein | UI(HR)/Stammdat |
| phone | VARCHAR(50) | Telefon | PB | – | nein | UI(HR)/Stammdat |
| address | TEXT | Anschrift | PB | – | nein | UI(HR)/Stammdat |
| contract_type | ENUM | Vollzeit/Teilzeit/Minijob/… | PB | – | nein | UI(HR)/Stammdat |
| contract_start / contract_end | DATE | Beschäftigungszeitraum | PB | – | nein | UI(HR)/Stammdat |
| probation_end | DATE | Probezeit-Ende | PB | – | nein | UI(HR) |
| target_hours_per_week | DECIMAL(4,1) | Soll-Stunden/Woche | PB | – | nein | UI(HR) |
| vacation_days_annual | INT | Urlaubsanspruch | PB | – | nein | UI(HR) |
| work_time_model_id | VARCHAR(36) | Arbeitszeitmodell | PB* | – | nein | UI(HR) |
| payscale_tariff_id / payscale_group_id / payscale_level | VARCHAR/INT | Tarifvertrag/-gruppe/-stufe | PB | – | nein | UI(HR) |
| is_active | BOOLEAN | Status | PB | – | nein | UI(HR) |
| exit_date | DATE | Austrittsdatum | PB | – | nein | UI(HR) |
| exit_reason | VARCHAR(255) | Austrittsgrund (Freitext) | PB | **potenziell** | nein | UI(HR) |
| notes | TEXT | Freitext | PB | **potenziell** | nein | UI(HR) |
| salutation / title / position | VARCHAR | Anrede/Titel/Position | PB | – | nein | Stammdat |
| cost_center | VARCHAR(8) | Kostenstelle | PB | – | nein | Stammdat |
| source_system | VARCHAR(50) | Herkunft | kA | – | nein | System |
| created_by | VARCHAR(255) | Admin-E-Mail | PB | – | nein | System |

#### `EmployeeTenantAssignment` — Zuordnung Mitarbeiter ↔ Mandant

`employee_id` (PB*), `tenant_id` (kA), `tenant_doctor_id` (PB*), `assigned_since` (PB), `fte_share` DECIMAL(3,2) (PB, VK-Anteil), `notes` (PB Freitext, **potenziell Art.9**). Quelle: UI(HR)/System.

#### `CentralAbsenceEntry` — zentrale Abwesenheiten ⚠️

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK |  | PB* | – | ja | System |
| employee_id | VARCHAR(36) NOT NULL | Mitarbeiter | PB* | – | ja | System |
| date | DATE NOT NULL | Datum | PB | – | ja | UI/Tisoware |
| position | VARCHAR(255) NOT NULL | Abwesenheitstyp: Urlaub, **Krank**, Frei, Dienstreise, Nicht verfügbar, Schichturlaub, Fortbildung, Kongress, **Elternzeit**, **Mutterschutz** | PB | **JA** für Krank/Mutterschutz/Elternzeit | ja | UI/Tisoware |
| note | TEXT | Freitext + `[TISO:CODE]`-Vermerk mit Krankheits-Subtyp (z. B. „Krank mit AU", „Krank Quarantäne", „Mutterschutz nach Geburt") | PB | **JA** (gesundheitsbezogene Details) | nein | Tisoware/UI |
| start_time / end_time / break_minutes | TIME/INT | Zeiten | PB | – | nein | UI |
| created_by | VARCHAR(255) | Ersteller | PB | – | nein | System |
| source_tenant_id / source_tenant_doctor_id | VARCHAR | Herkunft | PB* | – | nein | System |

> **Hinweis (IST):** Die Krankheits-Subtypen werden importiert und in `note` gespeichert, aber **nicht in der Benutzeroberfläche angezeigt** (Datenminimierung auf Anzeigeebene). Zugriff auf die Import-Seite nur mit `can_manage_system`.

#### `CentralWishRequest` — zentrale Dienstwünsche (Verbund)

`employee_id` (PB*), `date`/`target_month`/`start_date`/`end_date`/`range_start`/`range_end` (PB), `position` (PB*), `type` (PB), `status`/`priority` (PB), **`reason` (PB Freitext, potenziell Art.9)**, **`admin_comment`/`comment` (PB Freitext)**, `approved_by` (PB), `created_by` (PB). Quelle: UI(User)/UI(Admin).

#### `AbsenceRequest` — Urlaubsanträge (Approval-Workflow)

`employee_id` (PB*), `date` (PB), `position` (PB — **nur** Urlaub/Frei/Dienstreise; **Krank bewusst nicht** beantragbar), `status` (PB), **`reason` (PB Freitext)**, **`admin_comment` (PB)**, `approved_by` (PB). Quelle: UI(User)/UI(Admin).

#### `EmployeeRelationship` — Mitarbeiterbeziehungen

`employee_id`/`related_employee_id` (PB*), **`relationship_type` DEFAULT 'lebensgemeinschaft'** (PB — private Lebenspartnerschaft), `shift_conflict` (kA), `created_by` (PB). **Anmerkung:** offenbart private Beziehungen zwischen Mitarbeitern. Quelle: UI(HR).

#### `EmployeeVacationYear` — Urlaubsanspruch je Jahr

`employee_id` (PB*), `year` (PB), `shift_vacation_days` (PB), `carried_over` (PB), `carried_over_from_year` (PB), `expires_at` (PB), `note` (PB Freitext), `updated_by` (PB). Quelle: UI(HR)/System.

#### `TimeAccount` — Monatszeitkonto

`employee_id` (PB*), `year`/`month` (PB), `target_minutes`/`actual_minutes`/`balance_minutes`/`carry_over_minutes` (PB — Salden), `status` (PB), `closed_by` (PB), `notes` (PB Freitext), `created_at`/`updated_at`. Quelle: System (Berechnung)/UI(HR).

#### `QualificationCertificate` — Zertifikatsdateien ⚠️

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK |  | PB* | – | ja | System |
| doctor_id | VARCHAR(255) NOT NULL | Mitarbeiter | PB* | – | ja | UI(Admin) |
| qualification_id | VARCHAR(255) NOT NULL | Qualifikation | PB | – | ja | UI(Admin) |
| file_name | VARCHAR(255) NOT NULL | Dateiname (kann Person enthalten) | PB | – | ja | UI(Admin) |
| **file_data** | **MEDIUMBLOB NOT NULL** | **Eingescannte Dokumente (PDF/JPEG/PNG), z. B. Strahlenschutz-Nachweise** | PB | **potenziell ja** (wenn Zertifikat Gesundheitsinhalte enthält) | ja | UI(Admin)/UI(User) |
| notes | VARCHAR(500) | Freitext | PB | **potenziell** | nein | UI(Admin) |
| analysis_reasoning | TEXT | LLM-Analysetext zum Dokument | PB | **potenziell** | nein | System (LLM) |
| analysis_status | ENUM | Prüfergebnis | PB | – | nein | System |
| granted_date / expiry_date | DATE | Gültigkeit | PB | – | nein | System |
| uploaded_by / uploaded_at |  | Wer/Wann | PB* | – | nein | System |

#### Weitere Master-Tabellen

- `EmailVerification`: `user_id` (PB*), `token` (**Secret**), `type`, `status`, Zeiten. Quelle: System.
- `CoWorkInvite` (Jitsi, **DEPRECATED** — CoWork abgeschaltet, Tabelle wird von keiner Route mehr gelesen): `room_name` (kA), `inviter_user_id`/`invitee_user_id` (PB*), `status`, `expires_date`. Quelle: System/UI(Admin).
- `SystemLog` ⚠️: `message` (PB, kann Namen/Operationen enthalten), **`details` (PB — Audit-JSON mit geänderten/gelöschten Datensätzen inkl. aufgelöster Namen und E-Mail-Logs)**, `created_by` (PB, E-Mail). Quelle: System. **Wird nie bereinigt.**
- `WishReminderAck`: `doctor_id` (PB*), `target_month` (PB), `token` (**Secret**).
- `shared_shift_entry`: `employee_id` (PB*), `date` (PB), `note` (PB Freitext). `rotation_assignment`: `employee_id` (PB*), `date`, `note` (PB Freitext).
- `custom_holidays`: `created_by` (PB*). `holiday_settings`: kA.
- `ppugv_daily_cache` / `ppbv_daily_cache`: **aggregierte Stationskennzahlen, keine Personenbezüge** (kA).
- `PayScaleTariff`/`PayScaleGroup`, `WorkTimeModel`, `tenant_group`, `CostCenter`, `EmployeeCostCenter` (Kostenstellen-Splits): kA bzw. PB* über `employee_id`.

### 2.3 Tenant-Datenbank (pro Mandant/Abteilung)

#### `Doctor` — Mitarbeitende im Dienstplan

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK |  | PB* | – | ja | System |
| **name** | VARCHAR(255) NOT NULL | Name | PB | – | ja | UI(Admin)/System |
| initials | VARCHAR(20) | Initialen | PB | – | nein | UI(Admin) |
| role | VARCHAR(100) | Position/Funktion | PB | – | nein | UI(Admin) |
| email | VARCHAR(255) | E-Mail | PB | – | nein | UI(Admin) |
| google_email | VARCHAR(255) | Kalender-/Benachrichtigungs-E-Mail | PB | – | nein | UI(Admin) |
| phone | VARCHAR(50) | Telefonnummer (dienstlich/privat nicht getrennt) | PB | – | nein | UI(Admin) |
| notes | TEXT | Freitext | PB | **potenziell** | nein | UI(Admin) |
| is_active | TINYINT(1) | Status | PB | – | nein | UI(Admin) |
| receive_email_notifications | TINYINT(1) | Kommunikation | PB | – | nein | UI(Admin) |
| central_employee_id | VARCHAR(36) | Master-Verknüpfung | PB* | – | nein | System |
| work_time_model_id / target_weekly_hours |  | Arbeitszeit | PB | – | nein | UI/System |
| created_by | VARCHAR(255) | E-Mail | PB | – | nein | System |

#### `ShiftEntry` — Dienstplan-Einträge ⚠️

| Feld | Typ | Beschreibung | Personenbezug | Art.9 | Pflicht | Quelle |
| --- | --- | --- | --- | --- | --- | --- |
| id | VARCHAR(36) PK |  | PB* | – | ja | System |
| date | DATE NOT NULL | Datum | PB | – | ja | UI/System |
| doctor_id | VARCHAR(36) | Mitarbeiter | PB* | – | nein | UI |
| **position** | VARCHAR(255) NOT NULL | Arbeitsplatz **ODER** Abwesenheitstyp (`'Frei'`, `'Urlaub'`, **`'Krank'`**, `'Dienstreise'`, **`'Mutterschutz'`**, **`'Elternzeit'`**, …) | PB | **JA** bei Krank/Mutterschutz/Elternzeit | ja | UI/System |
| start_time / end_time / break_minutes | TIME/INT | Arbeitszeiten | PB | – | nein | UI/System |
| created_by | VARCHAR(255) | E-Mail des Planers | PB | – | nein | System |

#### `WishRequest` — Dienstwünsche

`doctor_id` (PB*, Pflicht), `date`/`target_month`/`start_date`/`end_date`/`range_start`/`range_end` (PB), `position` (PB), `type`/`status`/`priority` (PB), **`reason` (PB Freitext, potenziell Art.9)**, **`comment`/`admin_comment` (PB Freitext)**, `approved_by` (PB). Quelle: UI(User)/UI(Admin).

#### `TrainingRotation` — Weiterbildungs-Rotationen

`doctor_id` (PB*), `title` (PB), `modality` (PB, med. Modul z. B. „CT"), `start_date`/`end_date` (PB), `status` (PB), **`notes` (PB Freitext)**. Quelle: UI(Admin).

#### `DoctorQualification` — Qualifikationen je Mitarbeiter

`doctor_id` (PB*), `qualification_id` (kA), `granted_date`/`expiry_date` (PB), `certificate_status` (PB), `certificate_valid_from/until` (PB), **`certificate_status_reason` (PB Freitext, potenziell Art.9)**, **`notes` (PB Freitext)**. Quelle: UI(Admin). *(Qualification-/WorkplaceQualification-Tabellen sind reine Kataloge, kA.)*

#### `StaffingPlanEntry` — Stellenplan ⚠️

`doctor_id` (PB*), `year`/`month` (PB), **`value` (PB — FTE-Wert ODER Statuscode `'KO'` (Krank ohne Entgelt), `'EZ'` (Elternzeit), `'MS'` (Mutterschutz), `'BV'` (Beschäftigungsverbot), `'OU'`) → Art.9 JA für KO/MS/BV**, `status_start_day`/`status_end_day` (PB). Quelle: UI(Admin).

#### `StaffingPlanNote` — Jahresnotizen

`doctor_id` (PB*), `year` (PB), **`note` (PB Freitext — Kommentar z. B. „Plant in Elternzeit zu gehen")**. Quelle: UI(Admin).

#### `ScheduleNote` / `ScheduleBlock` — Plan-Notizen / Sperrungen

`ScheduleNote`: `date` (PB), **`note` (PB Freitext — kann Namen/private Infos enthalten)**, `created_by`. — `ScheduleBlock`: `reason` (PB Freitext). Quelle: UI(Planer).

#### `ShiftNotification` — Benachrichtigungen

`shift_entry_id` (PB*), `doctor_id` (PB*), `type`, `status`, `sent_at`. Quelle: System.

#### `SystemLog` (Tenant) — siehe Master `SystemLog` ⚠️

#### `VoiceAlias` — Sprachsteuerungs-Aliasse

`alias` (kA), **`target_name` (PB — Name des angesteuerten Mitarbeiters)**, `created_by` (PB*). Quelle: UI(User).

#### Ohne Personenbezug (Tenant)

`Workplace`, `WorkplaceTimeslot`, `TimeslotTemplate`, `ScheduleRule`, `ColorSetting`, `SystemSetting`, `CustomHoliday`, `TeamRole`, `DemoSetting`, `BackupLog` (nie beschrieben), `WishReminderAck` (nur Token/Secret).

---

## 3. Betroffene und Datenquellen

### 3.1 Betroffene Personengruppen

| Gruppe | Betroffen? | Beschreibung / IST |
|---|---|---|
| **Mitarbeiter (angestellt)** | ✅ ja | Hauptgruppe: Dienstplanung, Abwesenheiten, Dienstwünsche, Qualifikationen, Zeitkonto, Urlaubsanspruch. Über die zentrale Mitarbeiterverwaltung (`Employee`) erfasst; im Teamplan als `Doctor` abgebildet. |
| **Leitung / Planer (Administratoren)** | ✅ ja | Pflegen Stammdaten, Dienstpläne, Genehmigungen; ihre E-Mail wird als `created_by`/`approved_by` gespeichert. |
| **Read-Only-Nutzer** | ✅ ja | Lesen den Dienstplan; reichen Abwesenheitsanträge (Urlaub/Frei/Dienstreise) ein. |
| **Externe Springer / Rotationsteilnehmer** | ✅ ja | Bei Mandantenverbünden (Rotationen, geteilte Dienste) über `EmployeeTenantAssignment`/`rotation_assignment` verknüpft. |
| **Bewerber** | ❌ nein | Keine Bewerberdaten im System. |
| **Patienten** | ❌ nein | Keine Patientendaten (reine Personal-/Dienstplanung). |
| **Ex-Mitarbeiter** | ✅ (eingeschränkt) | Soft-Delete (`is_active = 0`); Stammdaten bleiben erhalten (kein automatisches Löschen, kein Löschkonzept — siehe Abschnitt 6). |

### 3.2 Datenquellen (Woher kommen die Daten?)

| Quelle | Art | Welche Daten | Richtung |
|---|---|---|---|
| **Manuelle Eingabe (UI Admin/HR)** | Eingabe | Mitarbeiter-Stammdaten (Name, Geburtsdatum, Adresse, E-Mail, Telefon, Vertrag, Soll-Stunden, Tarif), Arbeitsplätze, Dienstpläne, Genehmigungen | In das System |
| **Mitarbeiter-Selbstbedienung (UI User)** | Eingabe | Dienstwünsche (`WishRequest`), Abwesenheitsanträge (`AbsenceRequest`), eigene Profildaten | In das System |
| **Tisoware-Import** (Zeiterfassung, MSSQL) | Import | Abwesenheiten (Krank/Urlaub/…) inkl. `[TISO:CODE]`-Subtypen (nächtlich 01:30 + manuell), Ein-/Austrittsdaten (PERSTAMM), Personalnummer | **Ein** (Tisoware → CuraFlow) |
| **Stammdaten-Import** (externe `mitarbeiter`-DB) | Import | Name, E-Mail, Kostenstelle, Position, Vertragsdaten | **Ein** (Stammdat → CuraFlow) |
| **Zentrale Mitarbeiterverknüpfung** (Team → „Teammitglied hinzufügen") | Übernahme | Name, E-Mail, Soll-Stunden, Funktion aus der zentralen `Employee`-Tabelle in den Tenant-Dienstplan (`Doctor`) | Intern (Master → Tenant) |
| **Seed-/Demo-Skripte** | Import | Demo-/Testdaten (nur Demo-/Test-Umgebung) | In das System |
| **System automatisch** | Automatisch | Zeitstempel (`created_by`, `updated_date`), Login-Zeiten, Audit-Logs, Berechnungen (Zeitkonto) | Intern |

### 3.3 Ex-Mitarbeiter (IST)

- Ex-Mitarbeiter werden per **Soft-Delete** (`is_active = 0`) markiert — sowohl in der zentralen `Employee`-Tabelle als auch im Tenant-`Doctor`.
- **Kein automatisches Löschen:** Es gibt keinen Lösch-Cronjob; die Stammdaten bleiben in der Datenbank erhalten (siehe Abschnitt 6.2 — Löschkonzept fehlt).
- Eine erneute Registrierung mit derselben E-Mail reaktiviert einen soft-gelöschten Benutzer-Account.

> **Datenschutz-Bezug:** Die Daten stammen überwiegend aus dem **Beschäftigungsverhältnis** (Rechtsgrundlage § 26 BDSG) sowie aus **HR-Systemen des Krankenhauses** (Tisoware, Stammdaten-DB). Ein Teil (z. B. Krankheits-Subtypen aus Tisoware) fällt unter **Art. 9 DSGVO** (siehe Abschnitt 2.1).

---

## 4. Datenfluss und Schnittstellen

### 4.1 Interner Datenfluss (Textdiagramm)

```
Browser (React SPA, PWA)
   │  JWT (localStorage) + X-DB-Token (verschlüsselte DB-Credentials)
   ▼
Express Backend (Node.js, Port 3000)
   │  tenantDbMiddleware → Token-Entschlüsselung (AES-256-GCM) → Tenant-Pool
   │  authMiddleware / requirePermission / dbProxy-Guards
   ▼
MySQL
   ├── Master-DB (app_users, db_tokens, Employee, CentralAbsenceEntry, …)
   └── Tenant-DB je Mandant (Doctor, ShiftEntry, WishRequest, …)
```

- Echtzeit: SSE `GET /api/auth/events/stream?access_token=…&db_token=…` (Plan-Updates)
- Auth: JWT (HS256, 24 h) im `localStorage`; DB-Token in `localStorage` + IndexedDB

### 4.2 Externe Empfänger / Schnittstellen

> **Legende:** Rechtsgrundlage = rechtliche Einordnung (Entwurf; **durch den/die Datenschutzbeauftragte zu prüfen**). AVV = Auftragsverarbeitungsvertrag nach Art. 28 DSGVO (Status: vorhanden / fehlt / nicht erforderlich — jeweils zu prüfen).

| Schnittstelle | Daten, die das System verlassen | Rechtsgrundlage (Entwurf) | AV-Vertrag | Drittland USA |
| --- | --- | --- | --- | --- |
| **E-Mail-Versand** (Brevo API ODER SMTP/nodemailer) | Empfänger-Adresse, Name, temporäres Passwort im Klartext (Reset), ICS-Anhang (Dienstplan), Reminder-Links | § 26 BDSG (Beschäftigungskontext: Kommunikation mit Mitarbeitern); bei Brevo als Auftragsverarbeiter Art. 28 | ⚠️ **fehlt** (Brevo) / TODO: prüfen (SMTP-Anbieter) | möglich (Brevo = Frankreich/Cloud); TODO: prüfen |
| **Tisoware** (INBOUND, READ ONLY) | keine (liest Abwesenheiten/Stammdaten aus Tisoware) | § 26 BDSG; ggf. Art. 9 Abs. 2 lit. b / § 22 BDSG (Krankheitsdaten) — Tisoware ist **Quelle**, kein Empfänger | TODO: prüfen (Krankenhaus-interne Systemintegration) | nein (lokal im Krankenhaus) |
| **PPUGV/PPBV/Stammdaten** (INBOUND) | keine (liest Statistiken/Stammdaten) | § 26 BDSG; Stammdaten-Import personenbezogen, Statistiken aggregiert (kA) | TODO: prüfen (Krankenhaus-interne Systeme) | nein (lokal) |
| **OpenHolidays API** (INBOUND) | nur Ländercode/Bundesland/Datumsbereich (keine PB) | Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse an Feiertags-/Ferienberechnung) | entfällt (keine personenbezogenen Daten übertragen) | nein |
| ~~**Jitsi/CoWork** (OUTBOUND, Video)~~ | **entfernt** — CoWork wurde abgeschaltet (Widget nicht mehr gemountet, `/api/auth/cowork*` + `/api/auth/jitsi-token` → HTTP 410 Gone). Es werden keine Name/E-Mail/JWT/Audio/Video-Daten mehr an Dritte übertragen. Historisch: Name, E-Mail, JWT, Audio/Video/Screen an öffentliches `meet.jit.si` | entfällt (keine Übertragung mehr) | entfällt | nein |
| **Certificate-LLM** (OpenAI-kompatibel, lokal) | OCR-Text von Zertifikaten (bis 6000 Zeichen, kann Name/DOB enthalten) | § 26 BDSG; bei gesundheitsbezogenen Zertifikaten Art. 9 Abs. 2 lit. b / § 22 BDSG; AVV nur wenn extern | TODO: prüfen (lokal = kein AVV nötig; extern = AVV + Art. 28) | nein (lokal, wenn `LLM_VISION_BASE_URL` lokal) |
| **Ticket-System** (Bug/Feature) | Reporter-E-Mail, Name, User-ID, URL, Konsole-Logs, db_token-Präfix | TODO: prüfen (Support-Kommunikation, Art. 6 Abs. 1 lit. b/f) | TODO: prüfen | TODO: prüfen |
| ~~LLM-AutoFill (OpenAI/Mistral)~~ | **entfernt** (Legacy-Cleanup) | – | – | – |
| ~~Google Calendar~~ | **entfernt** (Platzhalter war ohne Funktion) | – | – | – |
| Analytics/Tracking | **keine** gefunden (keine Sentry/Telemetry/gtag-Pakete) | – | – | – |

> **Zusammenfassung (AVV-Status IST):** Ein AVV nach Art. 28 DSGVO liegt als **Vorlage** zwischen Klinikum Südstadt Rostock (Verantwortlicher) und dem Auftragsverarbeiter vor (`AVV_KSR ab 29.08.2025_.docx` in `docs/datenschutz/`). Die Pflichtfelder (Vertragsgegenstand, Datenkategorien, betroffene Personen) und die Subunternehmer-Liste (z. B. **Brevo** für den E-Mail-Versand) sind darin noch auszufüllen. Tisoware/PPUGV/Stammdaten sind **Krankenhaus-interne Systeme** — hier ist zu klären, ob eine interne Vereinbarung/AVV vorliegt. Alle Angaben sind durch den/die Datenschutzbeauftragte zu verifizieren.

---

## 5. Berechtigungs- und Rollenkonzept IST

### 5.1 Rollen (im Code verifiziert)

| Rolle | Bedeutung |
| --- | --- |
| **admin** | Vollzugriff; alle feingranularen Berechtigungen; sieht alle Mitarbeiter, Wünsche, Abwesenheiten; verwaltet Benutzer, Mandanten, Master-Daten |
| **user** | Mitarbeiter: Dienstplan lesen (inkl. aller Kollegen), eigene Wünsche/Anträge; keine Staff-/Statistik-/Admin-Seiten |
| **readonly** | Wie `user` (Lesezugriff); kann Abwesenheitsanträge (Urlaub/Frei/Dienstreise) einreichen |
| Super-Admin | Kein DB-Roll-Wert; E-Mail-Bypass via `SUPER_ADMINS_EMAILS`, überspringt alle Permission-Checks |

**13 Permission-Keys:** `can_manage_users`, `can_approve_absence`, `can_manage_master_data`, `can_link_employees`, `can_manage_groups`, `can_manage_workplace_links`, `can_manage_shift_vacation`, `can_manage_system`, `can_manage_cowork`, `can_approve_wishes`, `can_send_schedule_emails`, `can_assign_pool_shifts`, `can_edit_schedule`.

### 5.2 Sichtbarkeits-Matrix („Was sieht Rolle `user` von anderen Mitarbeitern?")

| Datenfeld | Sichtbar für `user`? | Anmerkung |
| --- | --- | --- |
| Namen/Initialen/Rolle | ✅ ja | Teamplan/API |
| Telefonnummern | ⚠️ API ja, UI nicht gerendert | `SELECT * FROM Doctor` |
| E-Mails (email, google_email) | ⚠️ API ja | nicht prominent in UI für Nicht-Admins |
| Zeitkonten/Salden | ❌ nein | nur Master-Frontend (`can_manage_master_data`) |
| Abwesenheiten (Positionstyp) | ✅ ja | im Teamplan ohne Detail-Grund |
| Abwesenheitsanträge anderer | ❌ nein | auf eigene beschränkt |
| Wünsche anderer | ⚠️ API ja, UI filtert auf eigene | ohne `doctor_id` sähe Nutzer alle |
| Zertifikate | ❌ nur eigene | server-seitig erzwungen |
| **Qualifikationen** | ✅ **auch ohne Login** | `PUBLIC_READ_TABLES` ⚠️ |
| Staff-/Master-/Admin-Seiten | ❌ nein | UI versteckt |

### 5.3 Authentifizierung (IST)

- Passwort-Hashing: **bcrypt, Cost 12** (register/change/reset), Cost 10 in Seeds
- Session: **JWT im `localStorage`** (kein httpOnly Cookie), HS256, **24 h** Ablauf; kein server-seitiges Token-Revocation
- **2FA/MFA: nicht vorhanden** · **Account-Lockout: nicht vorhanden** (nur IP-Rate-Limit: Login 30/15 min)
- Passwort-Reset: nur admin-initiiert (Temp-Passwort per E-Mail); kein Self-Service „Passwort vergessen"; `must_change_password` wird serverseitig nicht erzwungen
- `email_verified`-Spalte vorhanden, aber **kein Verifikations-Flow**

### 5.4 Bekannte Berechtigungs-Gaps

- ⚠️ **`GET /api/staff/central-employees`** ist nur JWT-geschützt (keine feingranulare Permission) → jeder angemeldete Nutzer kann Name, E-Mail, Funktion, Kostenstelle, Soll-Stunden der zentralen Mitarbeiter abrufen (UI schränkt auf Admins ein, API nicht)
- ⚠️ **Generischer dbProxy-CRUD** auf übrigen Tabellen nicht rollen-gegatet (Schutz primär über UI)
- ⚠️ **`PUBLIC_READ_TABLES`**: Qualifikations-/Zertifikatsdaten ohne Login lesbar

---

## 6. Speicherung, Aufbewahrung, Löschung

### 6.1 Speicherung & Backups (IST)

- Speicherorte: MySQL Master-DB + Tenant-DBs auf **lokalen Servern im Krankenhaus**
- **Backups im Betrieb (umgesetzt):** MySQL-Datenbank **täglich** gesichert; Coolify-Server **täglich** gespiegelt (extern, Krankenhaus)
- **In der App selbst:** kein automatisiertes Backup — `BackupLog`-Tabelle wird nie beschrieben, `POST /api/admin/db/backup` ist ein Platzhalter

### 6.2 Löschung (IST)

| Bereich | Verhalten |
| --- | --- |
| App-User | **Hard-Delete** (`DELETE /api/auth/users/:userId`, admin); kein Cascading auf CoWorkInvite/EmailVerification |
| Soft-Delete User | `is_active=0`; erneute Registrierung reaktiviert |
| Doctor | **Hard-Delete** (dbProxy, Audit-Log) |
| Master-Employee | Nur wenn inaktiv; löscht abhängige Datensätze + entkoppelt Tenant-Doctors |
| Self-Service-Löschung | ❌ **kein** „Konto löschen" für Betroffene |
| Lösch-Cronjobs | ❌ **keine** — `WishReminderAck`, `EmailVerification`, `SystemLog`, `CoWorkInvite` werden **nie bereinigt** |

### 6.3 Aufbewahrungsfristen im Code (IST)

| Datum | Frist |
| --- | --- |
| ~~CoWork-Invite~~ | **entfällt** — CoWork abgeschaltet (`COWORK_INVITE_EXPIRY_MINUTES` wird nicht mehr ausgewertet) |
| ~~Jitsi-JWT~~ | **entfällt** — CoWork abgeschaltet, es werden keine Jitsi-Tokens mehr ausgestellt |
| Zertifikat-Reminder-Token | 14 Tage |
| Wish-Reminder | stündlich (Dedupe) |
| Tisoware-Import | täglich 01:30 |
| PPUGV-Cache | täglich 01:00 |
| **Allgemeine Löschfristen** | **nicht definiert** (kein Löschkonzept) |

---

## 7. TOMs nach Art. 32 DSGVO (IST)

| Maßnahme | IST |
| --- | --- |
| **TLS (Transport)** | Terminierung am Reverse-Proxy (Coolify/Caddy). **Kein** HTTP→HTTPS-Redirect im App-Code; HSTS nur via Helmet-Default (aktiv); CSP deaktiviert (Proxy-Aufgabe) |
| **Verschlüsselung at Rest** | **Keine** für Applikationsdaten. Nur `db_tokens` AES-256-GCM (Key = SHA-256(`JWT_SECRET`)) |
| **Passwort-Policies** | min. 8 Zeichen, bcrypt Cost 12; kein Komplexitätszwang |
| **Zugriffs-Logging** | **Kein** Login-/Zugriffsprotokoll. `SystemLog` nur für Löschungen/Admin-Tools |
| **Audit-Log Planänderungen** | Teilweise: Löschungen von ShiftEntry/WishRequest/Doctor/Qualification; keine vollständige Änderungs-Historie |
| **Pseudonymisierung** | Nein |
| **Backup-Verschlüsselung** | Nicht dokumentiert (extern im Krankenhaus) |
| **Trennung Prod/Test** | Ja (separate Compose-Stacks; Test-Secrets via Pflicht-Env) |
| **Outbound-TLS** | SMTP/Tenant-DB-Zertifikatsprüfung per Default **aus** (`SMTP_ALLOW_INSECURE_TLS`, `DB_ALLOW_INSECURE_TLS`) ⚠️ |
| **Logging-Hygiene** | ⚠️ PII in Logs: req.body (404-/dbProxy-Fehler), Empfänger-E-Mails (`email.ts`), Admin-E-Mails (admin/master-Routen) |

---

## 8. Protokollierung und Betroffenenrechte

- **Wer sieht/ändert wann den Plan?** Nur teilweise protokolliert (Löschungen via `SystemLog`); kein vollständiges Zugriffs-/Änderungsprotokoll; Login-Ereignisse werden nicht geloggt.
- **Auskunft (Art. 15):** **kein** Export-Endpunkt für personenbezogene Daten. Nächstliegende Werkzeuge (Admin): `export_mysql_as_json`, `master/database/dump` (≤300 Zeilen/Tabelle), Excel-Export des Plans. → **nur manuell umsetzbar** ⚠️
- **Löschung (Art. 17):** nur admin-initiiert (User/Doctor/Employee); kein Self-Service; kein vollständiges Cascading.
- **Berichtigung (Art. 16):** `PATCH /api/auth/me`, Admin-`PATCH`, dbProxy-Updates.
- **Export-Button:** nein.
- **Einwilligung (Consent):** kein Consent-Tracking vorhanden.
- **Datenschutzerklärung / Impressum im Frontend:** **nicht vorhanden** (nur README) ⚠️ — siehe offene Risiken.

---

## 9. Besonderheiten Krankenhaus

- **Abwesenheitsanzeige:** Der Teamplan zeigt den **Positionstyp** (Krank/Urlaub/Frei/…) — **ohne** Grund-Detail. Krankheits-Subtypen (`[TISO:CODE]`) und Stellenplan-Statuscodes (KO/MS/BV) existieren in der DB, werden aber **nicht in der UI angezeigt**.
- **Dienstliche/private Kontaktdaten:** **nicht getrennt** (`Doctor.phone`, `Doctor.google_email` als privater Kalender-Account).
- **Teamplan-Sichtbarkeit:** für **alle authentifizierten Nutzer** einsehbar (nicht stationsgebunden). Die Mandantentrennung (Tenant-DB) trennt Abteilungen/Standorte; **innerhalb eines Tenants sehen alle alles**.

---

## Offene Risiken (priorisiert)

### Hoch
1. **Kein Auskunfts-/Export-Endpunkt (Art. 15)** — Betroffenenrechte nur manuell umsetzbar
2. **Kein Löschkonzept / keine Bereinigungs-Jobs (Art. 17)** — `SystemLog`, `EmailVerification`, `WishReminderAck`, `CoWorkInvite` werden nie gelöscht; kein Self-Service
3. **Keine Datenschutzerklärung / kein Impressum im Frontend (Art. 13, § 5 DDG)** — Pflichtinformationen fehlen auf der Login-Seite
4. **PII in Logs** — req.body bei 404/dbProxy-Fehlern, Empfänger-E-Mails, Admin-E-Mails (Datenminimierung verletzt)
5. **`PUBLIC_READ_TABLES`** — Qualifikations-/Zertifikatsdaten ohne Login lesbar (Art. 9-relevante Daten)
6. ~~Jitsi-Default `meet.jit.si` — Name/E-Mail/Audio/Video gehen an öffentliches SaaS (Drittland USA) ohne AVV~~ — **erledigt** (2026-09): CoWork/Jitsi abgeschaltet, keine Übertragung an Dritte mehr. Rest-Risiko: Altbestand in `CoWorkInvite`
7. **`central-employees` ohne feingranulare Permission** — jeder angemeldete Nutzer kann zentrale Mitarbeiterdaten abrufen
8. **Kein Consent-Tracking** — keine Einwilligungs-Verwaltung
9. ~~Hartcodiertes Default-Passwort `CuraFlow2026!` in Migrations-/Admin-Code~~ — **behoben** (2026-08-06): durch Pflicht-Env-Variable `CURAFLOW_MIGRATE_DEFAULT_PASSWORD` ersetzt (admin.ts Route, migrateUsers.js, runMigration.js + dist) — kein hartcodiertes Passwort mehr im Quellcode; Rest-Risiko: Konten in Produktion, die noch das alte Passwort nutzen, müssen individuell rotiert werden
10. **Kein 2FA / kein Account-Lockout** — nur IP-Rate-Limit

### Mittel
11. JWT + DB-Credentials im `localStorage` (XSS-exponiert); Token via URL (`db_token`)
12. Outbound-TLS-Zertifikatsprüfung per Default aus (SMTP, Tenant-DB)
13. Kein HTTP→HTTPS-Redirect im App-Code; HSTS/CSP nicht explizit
14. Generischer dbProxy-CRUD nicht rollen-gegatet (readonly kann schreiben)
15. `SystemLog` für alle authentifizierten Nutzer lesbar (via dbProxy)
16. Keine Verschlüsselung at Rest für Applikationsdaten
17. Temp-Passwörter im Klartext per E-Mail
18. AV-Verträge für Brevo/Tisoware/Stammdaten offen (Jitsi entfällt — CoWork abgeschaltet)
19. `email_verified`-Spalte ohne Verifikations-Flow; `must_change_password` nicht erzwungen
20. Login-/Zugriffsereignisse werden nicht auditiert

### Niedrig
21. DB-Token-Verschlüsselungs-Key aus `JWT_SECRET` abgeleitet (Rotationsrisiko)
22. Ticket-System übermittelt Konsole-Logs/db_token-Präfix
23. Legacy-Klartext-DB-Token werden weiter akzeptiert
24. `VoiceAlias.target_name` speichert Namen
25. ElevenLabs-Code vorhanden, aber verlassen/inaktiv
26. Seed-Skripte enthalten reale E-Mail-Adressen/Daten (Migration)
27. `docs/DATABASE.md` beschrieb veraltetes Schema — **behoben** (Doku am 2026-08-06 auf aktuellen Schema-Stand aktualisiert)

---

## Verzeichnis von Verarbeitungstätigkeiten (Art. 30 DSGVO) — Entwurf

> Rechtsgrundlagen gemäß § 26 BDSG (Beschäftigungskontext) bzw. Art. 9 Abs. 2 lit. b DSGVO / § 22 BDSG (Gesundheitsdaten im Arbeitsrecht). **TODO: durch den/die Datenschutzbeauftragte zu prüfen/ergänzen.**

| Zweck | Rechtsgrundlage | Datenkategorien | Empfänger | Löschfrist (IST) |
| --- | --- | --- | --- | --- |
| Dienstplanung (Schichten, Dienste, Rotationen) | § 26 BDSG | Name, Dienstzeiten, Arbeitsplatz, Qualifikationen, Rotationen | Lokale Server; E-Mail (ICS) | keine definiert ⚠️ |
| Abwesenheitsverwaltung (Krank/Urlaub/Frei) | § 26 BDSG; Art. 9 Abs. 2 lit. b / § 22 BDSG (Krankheit) | Abwesenheitstyp, `[TISO:CODE]`-Subtyp (Krankheit), Zeitraum | Tisoware (Import), lokale Server | keine definiert ⚠️ |
| Dienstwünsche | § 26 BDSG | Wunschzeitraum, Position, Begründung (Freitext) | Lokale Server | keine definiert ⚠️ |
| Qualifikations-/Zertifikatsverwaltung | § 26 BDSG; potenziell Art. 9 | Qualifikationen, Zertifikatsscans (file_data), Analyse-Texte | Lokale Server; Certificate-LLM (lokal) | keine definiert ⚠️ |
| Zeitkonto / Urlaubsanspruch | § 26 BDSG | Salden, Urlaubstage, Soll-Stunden | Lokale Server | keine definiert ⚠️ |
| Benutzerverwaltung (Login) | § 26 BDSG / Vertrag | E-Mail, Passwort-Hash, Rolle, Login-Zeiten | Lokale Server | keine definiert ⚠️ |
| Statistik (PPUGV/PPBV) | § 26 BDSG | aggregierte Stationskennzahlen (keine PB) | Lokale Server | keine definiert |
| ~~Videokonferenz (CoWork/Jitsi)~~ | **entfällt** — Verarbeitung abgeschaltet (2026-09) | – | – | – |
| E-Mail-Benachrichtigungen | § 26 BDSG | E-Mail-Adresse, Name, Dienstplan-ICS | Brevo/SMTP | keine definiert ⚠️ |
| Audit/Systemlog | § 26 BDSG | Änderungs-/Löschhistorie, Namen, E-Mails | Lokale Server | **keine (nie bereinigt)** ⚠️ |
