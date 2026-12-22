# Datenbankschema

CuraFlow verwendet **MySQL 8** als Datenspeicher. Die Datenhaltung ist **multi-tenant**:

- **Master-Datenbank** (zentral): Benutzerkonten (`app_users`), Mandanten-Zugangsdaten (`db_tokens`), zentrale Personalverwaltung (`Employee`, zentrale Abwesenheiten/Wünsche, Zeitkonten, Tarife, Zertifikate), Mandantenverbünde (Rotationen, geteilte Dienste), Statistik-Caches.
- **Tenant-Datenbank** (eine pro Mandant/Abteilung): Dienstplan-Entitäten (`Doctor`, `Workplace`, `ShiftEntry`, `WishRequest`, …).

> **Quellen (verbindlich):** `server/scripts/seed-runtime-shared.js`, `server/scripts/seed-test-data.js`, `server/utils/masterMigrations.ts`, `server/utils/tenantMigrations.ts`, `server/migrations/*.sql`.
> **Hinweis:** Das reale Schema verwendet **CamelCase**-Tabellen- und Spaltennamen sowie **UUIDs** (`VARCHAR(36)`) als Primärschlüssel. Frühere Dokumentationsstände mit snake_case-Namen (`doctors`, `shift_entries`, `wish_requests`, …) und `INT AUTO_INCREMENT`-IDs sind **veraltet**.

---

## Übersicht

| Ebene | Tabelle | Beschreibung |
|---|---|---|
| Master | `app_users` | Systembenutzer (Login, Rollen, Einstellungen) |
| Master | `db_tokens` | Mandanten-Zugangsdaten (verschlüsselt) |
| Master | `Employee` | Zentrale Mitarbeiter-Stammdaten |
| Master | `EmployeeTenantAssignment` | Zuordnung Mitarbeiter ↔ Mandant (VK-Anteile) |
| Master | `CentralAbsenceEntry` | Zentrale Abwesenheiten |
| Master | `CentralWishRequest` | Zentrale Dienstwünsche (Verbund) |
| Master | `AbsenceRequest` | Abwesenheitsanträge (Approval-Workflow) |
| Master | `EmployeeRelationship` | Mitarbeiterbeziehungen (Dienstplan-Konflikte) |
| Master | `EmployeeVacationYear` | Urlaubsanspruch je Jahr |
| Master | `TimeAccount` | Monatszeitkonto (Salden) |
| Master | `QualificationCertificate` | Zertifikatsdateien (eingescannt) |
| Master | `WorkTimeModel` | Arbeitszeitmodelle |
| Master | `PayScaleTariff` / `PayScaleGroup` | Tarifkataloge |
| Master | `EmailVerification` | E-Mail-/Passwort-Tokens |
| Master | `CoWorkInvite` | **DEPRECATED** – Videokonferenz-Einladungen (Jitsi); von keiner Route mehr genutzt |
| Master | `ScheduleBlock` | Gesperrte Plan-Zellen |
| Master | `SystemLog` | Audit-/Systemprotokoll |
| Master | `BackupLog` | Backup-Protokoll (derzeit ungenutzt) |
| Master | `holiday_settings` / `custom_holidays` | Feiertage/Ferien |
| Master | `tenant_group`, `shared_workplace`, `shared_shift_entry`, … | Mandantenverbünde (geteilte Dienste) |
| Master | `rotation_group`, `rotation_assignment`, `rotation_demand`, … | Springerpool-Rotationen |
| Master | `workplace_link_group` / `workplace_link_member` | Read-only Plan-Spiegelung |
| Master | `ppugv_daily_cache` / `ppbv_daily_cache` | Statistik-Caches (aggregiert) |
| Master | `CostCenter` / `TenantCostCenter` / `EmployeeCostCenter` | Kostenstellen |
| Tenant | `Doctor` | Mitarbeitende im Dienstplan |
| Tenant | `Workplace` | Arbeitsbereiche (CT, MRT, Dienste, …) |
| Tenant | `ShiftEntry` | Dienstplan-Einträge (`marker`, `order_manual` = manuelle Chip-Reihenfolge der Zelle, `rotation_mirror` = aus dem Rotationsplaner gespiegelt) |
| Tenant | `WishRequest` | Dienstwünsche |
| Tenant | `TrainingRotation` | Weiterbildungs-Rotationen |
| Tenant | `TrainingRotationMirrorOverride` | Spiegelmodus: bewusst entfernte Chips (werden nicht neu erzeugt) |
| Tenant | `ScheduleRule` | Planungsregeln (derzeit ohne aktives Feature) |
| Tenant | `ColorSetting` | Farbschemata |
| Tenant | `ScheduleNote` | Tagesnotizen im Plan |
| Tenant | `StaffPlanCellNote` | Vermerke je Mitarbeiter/Tag (alle Planansichten) |
| Tenant | `SystemSetting` | Systemkonfiguration (Key-Value) |
| Tenant | `CustomHoliday` | Kundenspezifische Feiertage |
| Tenant | `StaffingPlanEntry` | Stellenplan (VK-Anteile/Statuscodes) |
| Tenant | `StaffingPlanNote` | Jahresnotizen im Stellenplan |
| Tenant | `ShiftNotification` | Schicht-Benachrichtigungen |
| Tenant | `TeamRole` | Teamrollen mit Berechtigungen |
| Tenant | `Qualification` / `DoctorQualification` / `WorkplaceQualification` | Qualifikationssystem |
| Tenant | `WorkplaceTimeslot` / `TimeslotTemplate` / `ShiftTimeRule` | Zeitfenster |
| Tenant | `VoiceAlias` | Sprachsteuerungs-Aliasse |
| Tenant | `WishReminderAck` | Wunsch-Erinnerungs-Tokens |
| Tenant | `SystemLog`, `DemoSetting`, `BackupLog` | Log/Demo (wie Master) |

---

## 1. Master-Datenbank (zentral)

### `app_users` — Systembenutzer

```sql
CREATE TABLE IF NOT EXISTS app_users (
  id VARCHAR(36) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(255) DEFAULT '',
  role ENUM('admin', 'user', 'readonly') NOT NULL DEFAULT 'user',
  doctor_id VARCHAR(36) DEFAULT NULL,
  is_active TINYINT(1) DEFAULT 1,
  allowed_tenants JSON DEFAULT NULL,
  allowed_groups JSON DEFAULT NULL,
  group_admin_groups JSON DEFAULT NULL,
  allowed_rotation_groups JSON DEFAULT NULL,
  rotation_admin_groups JSON DEFAULT NULL,
  must_change_password TINYINT(1) DEFAULT 0,
  permissions JSON DEFAULT NULL,
  theme VARCHAR(50) DEFAULT 'default',
  section_config JSON DEFAULT NULL,
  collapsed_sections JSON DEFAULT NULL,
  schedule_hidden_rows JSON DEFAULT NULL,
  schedule_show_sidebar TINYINT(1) DEFAULT 1,
  schedule_show_time_account TINYINT(1) DEFAULT 0,
  schedule_initials_only TINYINT(1) DEFAULT 0,
  schedule_sort_doctors_alphabetically TINYINT(1) DEFAULT 0,
  highlight_my_name TINYINT(1) DEFAULT 0,
  grid_font_size VARCHAR(20) DEFAULT 'normal',
  wish_show_occupied TINYINT(1) DEFAULT 1,
  wish_show_absences TINYINT(1) DEFAULT 1,
  wish_hidden_doctors JSON DEFAULT NULL,
  wish_default_position VARCHAR(255) DEFAULT NULL,
  wish_hours_display TEXT DEFAULT NULL,
  push_preferences TEXT DEFAULT NULL,
  email_verified TINYINT(1) DEFAULT 0,
  email_verified_date DATETIME DEFAULT NULL,
  last_login DATETIME DEFAULT NULL,
  last_seen_at DATETIME DEFAULT NULL,
  created_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_date DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

**Rollen:**
- `admin` – Vollzugriff inkl. Admin-Bereich (feingranulare Permissions in `permissions` JSON)
- `user` – Normaler Benutzer: Dienstplan lesen, eigene Wünsche/Anträge
- `readonly` – Lesender Benutzer; kann Abwesenheitsanträge (Urlaub/Frei/Dienstreise) einreichen

---

### `db_tokens` — Mandanten-Zugangsdaten

```sql
CREATE TABLE IF NOT EXISTS db_tokens (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  token TEXT NOT NULL,               -- AES-256-GCM-verschlüsselte DB-Credentials
  host VARCHAR(255),
  db_name VARCHAR(100),
  description TEXT,
  is_active TINYINT(1) DEFAULT 0,
  created_by VARCHAR(255),
  created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

> Der `token` enthält die MySQL-Zugangsdaten des Mandanten und wird serverseitig mit AES-256-GCM (Schlüssel abgeleitet aus `JWT_SECRET`) verschlüsselt gespeichert.

---

### `Employee` — zentrale Mitarbeiter-Stammdaten

```sql
CREATE TABLE IF NOT EXISTS Employee (
  id VARCHAR(36) PRIMARY KEY,
  payroll_id VARCHAR(50),
  last_name VARCHAR(200) NOT NULL,
  first_name VARCHAR(100),
  former_name VARCHAR(200),
  date_of_birth DATE,
  email VARCHAR(255),
  phone VARCHAR(50),
  address TEXT,
  contract_type ENUM('vollzeit','teilzeit','minijob','werkstudent','praktikant','honorar') DEFAULT NULL,
  contract_start DATE,
  contract_end DATE,
  probation_end DATE,
  target_hours_per_week DECIMAL(4,1) DEFAULT 38.5,
  vacation_days_annual INT DEFAULT 30,
  is_active BOOLEAN DEFAULT TRUE,
  exit_date DATE,
  exit_reason VARCHAR(255),
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by VARCHAR(255),
  INDEX idx_payroll (payroll_id),
  INDEX idx_active (is_active),
  INDEX idx_name (last_name, first_name)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

**Ergänzte Spalten (Migrationen):** `work_time_model_id`, `payscale_tariff_id`, `payscale_group_id`, `payscale_level`, `salutation`, `title`, `position`, `cost_center`, `cost_center_name`, `stammdat_id`, `entry_email_sent`, `exit_email_sent`, `source_system`.

---

### `EmployeeTenantAssignment` — Zuordnung Mitarbeiter ↔ Mandant

```sql
CREATE TABLE IF NOT EXISTS EmployeeTenantAssignment (
  id VARCHAR(36) PRIMARY KEY,
  employee_id VARCHAR(36) NOT NULL,
  tenant_id VARCHAR(36) NOT NULL,
  tenant_doctor_id VARCHAR(255),
  assigned_since DATE,
  is_primary BOOLEAN DEFAULT FALSE,
  fte_share DECIMAL(3,2) DEFAULT 1.00,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_employee_tenant (employee_id, tenant_id),
  INDEX idx_employee (employee_id),
  INDEX idx_tenant (tenant_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

---

### `CentralAbsenceEntry` — zentrale Abwesenheiten

```sql
CREATE TABLE IF NOT EXISTS CentralAbsenceEntry (
  id VARCHAR(36) PRIMARY KEY,
  employee_id VARCHAR(36) NOT NULL,
  date DATE NOT NULL,
  position VARCHAR(255) NOT NULL,   -- z. B. 'Urlaub', 'Krank', 'Frei', 'Dienstreise', 'Nicht verfügbar', 'Mutterschutz', 'Elternzeit'
  note TEXT,                        -- Freitext + [TISO:CODE]-Vermerk (Tisoware-Subtyp)
  start_time TIME DEFAULT NULL,
  end_time TIME DEFAULT NULL,
  break_minutes INT DEFAULT NULL,
  timeslot_id VARCHAR(36) DEFAULT NULL,
  `order` INT DEFAULT NULL,
  created_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_date DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by VARCHAR(255) DEFAULT NULL,
  source_tenant_id VARCHAR(36) DEFAULT NULL,
  source_tenant_doctor_id VARCHAR(255) DEFAULT NULL,
  UNIQUE KEY uk_central_absence_employee_date (employee_id, date),
  INDEX idx_central_absence_employee (employee_id),
  INDEX idx_central_absence_date (date)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

---

### `CentralWishRequest` — zentrale Dienstwünsche (Verbund)

`id`, `employee_id`, `shared_workplace_id`, `group_id`, `date`, `target_month`, `start_date`, `end_date`, `range_start`, `range_end`, `position`, `type` ('service'/'no_service'), `status`, `priority`, `reason`, `admin_comment`, `comment`, `user_viewed`, `approved_by`, `approved_date`, `created_date`, `updated_date`, `created_by`, `source_tenant_id`, `source_tenant_doctor_id`.

---

### `AbsenceRequest` — Abwesenheitsanträge (Approval-Workflow)

`id`, `employee_id` (NOT NULL), `source_tenant_id`, `source_tenant_doctor_id`, `date` (NOT NULL), `position` (NOT NULL, nur Urlaub/Frei/Dienstreise), `status` DEFAULT 'pending', `reason`, `admin_comment`, `user_viewed`, `approved_by`, `approved_date`, `created_by`, `created_date`, `updated_date` — UNIQUE `(employee_id, date)`.

---

### `EmployeeRelationship` — Mitarbeiterbeziehungen

`id`, `employee_id` (NOT NULL), `related_employee_id` (NOT NULL), `relationship_type` (NOT NULL, DEFAULT 'lebensgemeinschaft'), `shift_conflict` (NOT NULL), `created_at`, `updated_at`, `created_by`.

---

### `EmployeeVacationYear` — Urlaubsanspruch je Jahr

`employee_id` (NOT NULL), `year` (NOT NULL), `shift_vacation_days` (NOT NULL DEFAULT 0), `carried_over` (DEFAULT FALSE), `carried_over_from_year`, `expires_at`, `note`, `updated_date`, `updated_by` — UNIQUE `(employee_id, year)`.

---

### `TimeAccount` — Monatszeitkonto

`id`, `employee_id` (NOT NULL), `year` (NOT NULL), `month` (NOT NULL), `target_minutes`, `actual_minutes`, `balance_minutes`, `carry_over_minutes`, `status`, `closed_by`, `closed_at`, `notes`, `created_at`, `updated_at`.

---

### `QualificationCertificate` — Zertifikatsdateien

`id` (PK), `tenant_key` (NOT NULL, sha256), `doctor_id` (NOT NULL), `qualification_id` (NOT NULL), `doctor_qualification_id`, `evidence_role`, `file_name` (NOT NULL), `mime_type` (NOT NULL), `file_size` (NOT NULL), **`file_data` MEDIUMBLOB NOT NULL** (eingescanntes Dokument), `granted_date`, `expiry_date`, `notes`, `uploaded_by`, `uploaded_at`, `updated_at`, `analysis_status` ENUM('pending','passed','warning','failed','skipped','error'), `analysis_is_certificate`, `analysis_scope_match`, `analysis_scope_detected`, `analysis_confidence`, `analysis_reasoning`, `analysis_detected_granted`, `analysis_detected_expiry`, `analyzed_at`.

---

### `WorkTimeModel` — Arbeitszeitmodelle

`id`, `name` (NOT NULL), `hours_per_week` (NOT NULL), `hours_per_day` (NOT NULL), `is_default`, `description`, `created_at`, `updated_at`. *(Keine personenbezogenen Daten.)*

### `PayScaleTariff` / `PayScaleGroup` — Tarifkataloge

`PayScaleTariff`: `id`, `name` (NOT NULL), `short_name` (NOT NULL), `default_weekly_hours`, `default_vacation_days`, `description`, `is_active`, `sort_order`, `created_at`, `updated_at`.
`PayScaleGroup`: `id`, `tariff_id` (NOT NULL), `name` (NOT NULL), `description`, `sort_order`. *(Nur Bezeichnungen, keine Entgeltwerte.)*

---

### `EmailVerification` — E-Mail-/Passwort-Tokens

`id` (PK), `user_id` (NOT NULL), `token` (NOT NULL UNIQUE), `type` ENUM('email_verify','password_sent') NOT NULL DEFAULT 'email_verify', `status` ENUM('pending','verified','expired') NOT NULL DEFAULT 'pending', `created_date`, `verified_date`, `expires_date`.

### `CoWorkInvite` — Videokonferenz-Einladungen (Jitsi) — **DEPRECATED**

> **⚠️ DEPRECATED:** CoWork wurde abgeschaltet. Die Tabelle bleibt aus
> Kompatibilitätsgründen (und für den Audit-Trail) bestehen, wird aber von
> keiner Route mehr gelesen oder geschrieben. Ein Entfernen erfordert eine
> eigene, geprüfte Migration.

`id` (PK), `room_name` (NOT NULL), `tenant_slug` (NOT NULL), `inviter_user_id` (NOT NULL), `invitee_user_id` (NOT NULL), `status` ENUM('pending','accepted','declined','cancelled','expired') NOT NULL DEFAULT 'pending', `responded_date`, `expires_date`, `created_date`, `updated_date`.

### `ScheduleBlock` — gesperrte Plan-Zellen

`id` (PK), `date` (NOT NULL), `position` (NOT NULL), `timeslot_id`, `reason`, `type` ('block'/'info'), `created_by`, `created_date`, `updated_date` — UNIQUE `(date, position, timeslot_id)`.

### `SystemLog` — Audit-/Systemprotokoll

`id` (PK), `level`, `source`, `message`, `details` (Audit-JSON), `created_date`, `updated_date`, `created_by`. **Hinweis:** Wird derzeit nie bereinigt.

### `BackupLog` — Backup-Protokoll

`id`, `status`, `message`, `created_date`. **Hinweis:** Tabelle existiert, wird aber derzeit von keiner Logik beschrieben (Backups laufen extern im Krankenhaus).

### `holiday_settings` / `custom_holidays`

`holiday_settings`: `key` (PK), `value` (NOT NULL), `updated_at`. — `custom_holidays`: `id` (PK), `name` (NOT NULL), `start_date` (NOT NULL), `end_date`, `type`, `action`, `created_by`, `created_at`.

---

### Mandantenverbünde & Rotationen (Master)

- **`tenant_group` / `tenant_group_member`** — Verbundgruppen von Mandanten (`id`, `name`, `description`, `is_active`; Mitglied: `group_id`, `tenant_id`, `role`).
- **`shared_workplace`** — geteilte Arbeitsplätze im Verbund (`id`, `group_id`, `name`, `category`, Zeiten, `min_staff`, `optimal_staff`, …).
- **`shared_workplace_timeslot`** — Zeitfenster geteilter Arbeitsplätze.
- **`shared_shift_entry`** — geteilte Dienstplan-Einträge (`id`, `shared_workplace_id`, `date`, `employee_id`, `billing_tenant_id`, Zeiten, `note`, …).
- **`shared_workplace_qualification`** / **`shared_workplace_quota`** — Qualifikations-/Quotenregeln im Verbund.
- **`rotation_group` / `rotation_group_member`** — Springerpool-Gruppen.
- **`rotation_workplace` / `rotation_timeslot`** — Rotationsarbeitsplätze mit Zeitfenstern.
- **`rotation_assignment`** — Rotationszuordnungen (`id`, `rotation_workplace_id`, `date`, `employee_id`, `timeslot_id`, `start_time`, `end_time`, `note`, …). `start_time`/`end_time` sind ein optionaler Zeit-Override dieser einen Zuweisung; `timeslot_id` bleibt dabei gesetzt, damit der Stationsbedarf als erfüllt gilt.
- **`rotation_demand`** — Bedarfs-/Rückkehranfragen im Pool.
- **`workplace_link_group` / `workplace_link_member`** — Read-only Plan-Spiegelung zwischen Mandanten.

### Statistik-Caches (Master)

- **`ppugv_daily_cache` / `ppugv_cache_meta`** — aggregierte Pflegekräfte-Statistik (Station, FAB, Monat, Schicht, Anzahl, Betten, Belegung, …) — **keine Personenbezüge**.
- **`ppbv_daily_cache` / `ppbv_cache_meta`** — erweiterte Statistik (Kategorie, Soll/Ist, Ausfälle, …) — **keine Personenbezüge**.

### Kostenstellen (Master)

- **`CostCenter`** — `code` (PK), `name` (NOT NULL), `source_system`, `created_at`.
- **`TenantCostCenter`** — `tenant_id`, `cost_center_code`, `created_at`.
- **`EmployeeCostCenter`** — Kostenstellen-Splits je Mitarbeiter (`employee_id`, `cost_center_number`, `cost_center_share`, `valid_from`, `valid_until`, …).

---

## 2. Tenant-Datenbank (pro Mandant/Abteilung)

### `Doctor` — Mitarbeitende im Dienstplan

```sql
CREATE TABLE IF NOT EXISTS Doctor (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  initials VARCHAR(20) DEFAULT NULL,
  role VARCHAR(100) DEFAULT NULL,
  email VARCHAR(255) DEFAULT NULL,
  google_email VARCHAR(255) DEFAULT NULL,
  phone VARCHAR(50) DEFAULT NULL,
  notes TEXT DEFAULT NULL,
  `order` INT DEFAULT 0,
  is_active TINYINT(1) DEFAULT 1,
  exclude_from_staffing_plan TINYINT(1) DEFAULT 0,
  receive_email_notifications TINYINT(1) DEFAULT 1,
  central_employee_id VARCHAR(36) DEFAULT NULL,
  work_time_model_id VARCHAR(36) DEFAULT NULL,
  target_weekly_hours DECIMAL(4,1) DEFAULT NULL,
  contract_start_date DATE DEFAULT NULL,
  contract_end_date DATE DEFAULT NULL,
  created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  created_by VARCHAR(255) DEFAULT 'seed',
  INDEX idx_doctor_central_employee (central_employee_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

---

### `Workplace` — Arbeitsbereiche

```sql
CREATE TABLE IF NOT EXISTS Workplace (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL UNIQUE,
  category VARCHAR(100) NOT NULL,
  `order` INT DEFAULT 0,
  is_active TINYINT(1) DEFAULT 1,
  allows_multiple TINYINT(1) DEFAULT NULL,
  timeslots_enabled TINYINT(1) DEFAULT 0,
  default_overlap_tolerance_minutes INT DEFAULT 15,
  work_time_percentage DECIMAL(5,2) DEFAULT 100.00,
  flat_rate TINYINT(1) NOT NULL DEFAULT 0,
  individual_billing TINYINT(1) NOT NULL DEFAULT 0,
  service_type INT DEFAULT NULL,
  affects_availability TINYINT(1) DEFAULT 1,
  allows_absence_overlap TINYINT(1) DEFAULT 0,
  min_staff INT DEFAULT 1,
  optimal_staff INT DEFAULT 1,
  consecutive_days_mode VARCHAR(20) DEFAULT 'allowed',
  created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  created_by VARCHAR(255) DEFAULT 'seed'
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

**Ergänzte Spalten (Migrationen):** `auto_off`, `allows_rotation_concurrently`, `show_in_service_plan`, `active_days`, `time`, `allows_consecutive_days`, `flat_rate`, `individual_billing`.

`flat_rate` (Pauschale) und `individual_billing` (individuelle Abrechnung)
überschreiben den `work_time_percentage` mit **0 %**, ohne den gespeicherten
Wert zu verändern — beim Abwählen gilt wieder der eingetragene Prozentsatz.

---

### `ShiftEntry` — Dienstplan-Einträge

```sql
CREATE TABLE IF NOT EXISTS ShiftEntry (
  id VARCHAR(36) PRIMARY KEY,
  date DATE NOT NULL,
  doctor_id VARCHAR(36) DEFAULT NULL,
  position VARCHAR(255) NOT NULL,   -- Arbeitsplatz ODER Abwesenheitstyp ('Frei', 'Urlaub', 'Krank', 'Dienstreise', 'Mutterschutz', 'Elternzeit', …)
  `order` INT DEFAULT 0,
  timeslot_id VARCHAR(255) DEFAULT NULL,
  start_time TIME DEFAULT NULL,
  end_time TIME DEFAULT NULL,
  break_minutes INT DEFAULT NULL,
  marker VARCHAR(16) DEFAULT NULL,  -- optionaler Emoji-Marker am Chip
  rotation_mirror TINYINT(1) NOT NULL DEFAULT 0,  -- aus dem Rotationsplaner gespiegelt (Spiegelmodus, ADR-0007)
  created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  created_by VARCHAR(255) DEFAULT 'seed',
  INDEX idx_shiftentry_date (date),
  INDEX idx_shiftentry_doctor (doctor_id),
  INDEX idx_shiftentry_position (position)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
```

---

### `WishRequest` — Dienstwünsche

`id` (PK), `doctor_id` (NOT NULL), `target_month`, `date`, `start_date`, `end_date`, `position`, `type` DEFAULT 'service', `status` DEFAULT 'pending', `priority` DEFAULT 'medium', `reason`, `admin_comment`, `comment`, `user_viewed`, `range_start`, `range_end`, `approved_by`, `approved_date`, `created_date`, `updated_date`, `created_by`.

---

### `TrainingRotation` — Weiterbildungs-Rotationen

`id` (PK), `doctor_id` (NOT NULL), `title`, `workplace_id`, `modality`, `start_date` (NOT NULL), `end_date` (NOT NULL), `status` DEFAULT 'planned', `notes`, `created_date`, `updated_date`, `created_by`.

### `TrainingRotationMirrorOverride` — Spiegelmodus-Overrides

`id` (PK), `doctor_id` (NOT NULL), `date` (NOT NULL), `position` (NOT NULL), `created_date`, `created_by` — UNIQUE `(doctor_id, date, position)`. Merkt bewusst entfernte gespiegelte Chips (`rotation_mirror = 1`), damit der Sync sie nicht neu erzeugt. Wird bei einer Rotations-Änderung für den betroffenen Mitarbeiter/Zeitraum geleert (die Rotation ist dann die neue Quelle der Wahrheit). Siehe ADR-0007.

### `ScheduleRule` — Planungsregeln

`id` (PK), `name` (NOT NULL), `rule_type`, `rule_config` JSON, `is_active` DEFAULT 1, `created_date`, `updated_date`, `created_by`. *(Tabelle vorhanden; derzeit kein aktives Feature nutzt sie.)*

### `ColorSetting` — Farbschemata

`id` (PK), `name` (NOT NULL), `category` (NOT NULL), `bg_color`, `text_color`, `created_date`, `updated_date`, `created_by`.

### `ScheduleNote` — Tagesnotizen im Plan

`id` (PK), `date` (NOT NULL), `note`, `created_date`, `updated_date`, `created_by`.

### `StaffPlanCellNote` — Vermerke je Mitarbeiter und Tag

`id` (PK), `doctor_id` (NOT NULL), `date` (NOT NULL), `content`, `created_date`, `updated_date`, `created_by` — UNIQUE `(doctor_id, date)`. Freitext je Mitarbeiter und Tag; kein `ShiftEntry`, nimmt an keiner Validierung teil. Der Schlüssel ist Mitarbeiter + Tag, nicht die Ansicht: Wochenplan, Dienstbesetzung und Mitarbeiterplan lesen und schreiben dieselbe Zeile. Sichtbar ist der Text nur im Hover eines Chips (und im Export des Mitarbeiterplans).

### `SystemSetting` — Systemkonfiguration

`id` (PK), `key` (NOT NULL UNIQUE), `value`, `created_date`, `updated_date`, `created_by`.

### `CustomHoliday` — kundenspezifische Feiertage

`id` (PK), `name` (NOT NULL), `date` (NOT NULL), `state_code`, `created_date`, `updated_date`, `created_by`.

---

### `StaffingPlanEntry` — Stellenplan

`id` (PK), `doctor_id`, `year` (NOT NULL), `month` (NOT NULL), `value` (FTE-Wert ODER Statuscode `'KO'` (Krank ohne Entgelt), `'EZ'` (Elternzeit), `'MS'` (Mutterschutz), `'BV'` (Beschäftigungsverbot), `'OU'`), `status_start_day`, `status_end_day`, `created_date`, `updated_date`, `created_by`.

### `StaffingPlanNote` — Jahresnotizen im Stellenplan

`id` (PK), `doctor_id`, `year` (NOT NULL), `note`, `created_date`, `updated_date`, `created_by`.

### `ShiftNotification` — Schicht-Benachrichtigungen

`id` (PK), `shift_entry_id`, `doctor_id`, `type`, `status`, `acknowledged`, `sent_at`, `created_date`, `updated_date`.

### `TeamRole` — Teamrollen

`id` (PK), `name` (NOT NULL UNIQUE), `priority` (NOT NULL), `is_specialist` (NOT NULL), `can_do_foreground_duty` (NOT NULL), `can_do_background_duty` (NOT NULL), `excluded_from_statistics` (NOT NULL), `description`, `created_date`, `updated_date`. *(Rollenvorlagen: Chefarzt, Oberarzt, Facharzt, Assistenzarzt, Nicht-Radiologe.)*

---

### Qualifikationssystem (Tenant)

**`Qualification`** — Katalog: `id` (PK), `name` (NOT NULL UNIQUE), `short_label`, `description`, `color_bg`, `color_text`, `category`, `is_active` (NOT NULL), `requires_certificate` (NOT NULL), `certificate_requirement_mode`, `certificate_validity_months`, `certificate_refresh_validity_months`, `certificate_base_label`, `certificate_refresh_label`, `order` (NOT NULL), `created_date`, `updated_date`, `created_by`.

**`DoctorQualification`** — Zuordnung: `id` (PK), `doctor_id` (NOT NULL), `qualification_id` (NOT NULL), `granted_date`, `expiry_date`, `notes`, `certificate_status`, `certificate_valid_from`, `certificate_valid_until`, `certificate_status_reason`, `created_date`, `updated_date`, `created_by` — UNIQUE `(doctor_id, qualification_id)`.

**`WorkplaceQualification`** — Pflicht-/Ausschluss-Qualifikationen je Arbeitsplatz: `id` (PK), `workplace_id` (NOT NULL), `qualification_id` (NOT NULL), `is_mandatory` (NOT NULL), `is_excluded` (NOT NULL), `created_date`, `updated_date`, `created_by` — UNIQUE `(workplace_id, qualification_id)`.

---

### Zeitfenster (Tenant)

**`WorkplaceTimeslot`**: `id` (PK), `workplace_id` (NOT NULL), `label` (NOT NULL), `start_time` (NOT NULL), `end_time` (NOT NULL), `order`, `overlap_tolerance_minutes`, `spans_midnight`, `created_date`, `updated_date`, `created_by`.

**`TimeslotTemplate`**: `id` (PK), `name` (NOT NULL), `slots_json` (NOT NULL), `created_date`, `updated_date`, `created_by`.

**`ShiftTimeRule`**: `id` (PK), `workplace_id` (NOT NULL), `work_time_model_id` (NOT NULL), `start_time` (NOT NULL), `end_time` (NOT NULL), `break_minutes`, `label`, `short_code`, `spans_midnight`, `created_at`, `updated_at`.

### Weitere Tenant-Tabellen

**`VoiceAlias`**: `id` (PK), `alias` (NOT NULL), `target_name` (NOT NULL), `created_date`, `updated_date`, `created_by`.
**`WishReminderAck`**: `id` (PK), `doctor_id` (NOT NULL), `target_month` (NOT NULL), `token` (NOT NULL UNIQUE), `status` ENUM('sent','acknowledged'), `acknowledged_date`, `created_date`.
**`DemoSetting`**: `id` (PK), `key` (NOT NULL UNIQUE), `value`, `created_date`, `updated_date`, `created_by`.
**`SystemLog`** / **`BackupLog`**: wie in der Master-DB.

---

## Migrationsstrategie

Neue Datenbankänderungen werden als nummerierte SQL-Dateien in `server/migrations/` abgelegt (z. B. `028_create_absence_request.sql`). Das Versionierungsschema ist:

```
NNN_beschreibung.sql
```

Zusätzlich existieren programmatische Migrationen:
- `server/utils/masterMigrations.ts` → Master-DB (läuft beim Serverstart automatisch)
- `server/utils/tenantMigrations.ts` → Tenant-DBs (läuft beim ersten Zugriff je Mandant automatisch)

> **Wichtig:** Alle Migrationen sind **idempotent** (`IF NOT EXISTS`, `IF EXISTS`, Fehlerbehandlung für bereits vorhandene Spalten/Indizes), damit sie mehrfach sicher ausgeführt werden können.

