# Schriftliches Berechtigungskonzept — CuraFlow

> **Zweck:** Verbindliche Beschreibung des Rollen- und Berechtigungsmodells von CuraFlow (wer darf was, nach welcher Regel, wie wird es durchgesetzt).
> **Stand:** 2026-09-17 · **Grundlage:** im Quellcode verifiziert (`server/utils/permissions.ts`, `server/routes/*`, `src/lib/permissions.ts`).
> **Rechtsgrundlage:** Art. 32 Abs. 1 DSGVO (Zugangskontrolle), Art. 5 Abs. 1 lit. f (Integrität/Vertraulichkeit), § 26 BDSG (Beschäftigtendaten).
> **Abgrenzung:** Technische Umsetzung und Lücken sind hier beschrieben; die organisatorische Zuweisung „wer erhält welche Rolle" obliegt der Personalabteilung / dem Betreiber (Klinikum Südstadt Rostock).

---

## 1. Rollenmodell

CuraFlow kennt **drei** in der Datenbank gespeicherte Rollen sowie einen **außerhalb der Datenbank** definierten Super-Admin.

| Rolle | Speicherung | Bedeutung |
| --- | --- | --- |
| `admin` | `app_users.role` (ENUM) | Administrator: hat Zugriff auf den Adminbereich und besitzt feingranulare Berechtigungen (`permissions`-JSON). |
| `user` | `app_users.role` (ENUM) | Regulärer Mitarbeiter: plant, trägt Wünsche/Anträge ein, sieht den Dienstplan. |
| `readonly` | `app_users.role` (ENUM) | Leseberechtigter: soll nur lesen dürfen (siehe Einschränkung in Abschnitt 6). |
| **Super-Admin** | **kein DB-Wert** — E-Mail-Allowlist `SUPER_ADMINS_EMAILS` | Überspringt sämtliche Berechtigungsprüfungen; nur für die engste Betreibergruppe. |

> **Hinweis zur UI:** Das Frontend leitet `isReadOnly = role !== 'admin'` ab (`AuthProvider.tsx`). Damit sind `user` und `readonly` in der Oberfläche gleichbehandelt (beide ohne Adminfunktionen); die Unterscheidung `user` ↔ `readonly` ist derzeit **nicht** serverseitig durchgesetzt (siehe Abschnitt 6, Lücke 2).

---

## 2. Feingranulare Berechtigungen (Permission-Keys)

Für die Rolle `admin` existieren **13** feingranulare Schlüssel (gespeichert als JSON in `app_users.permissions`). Jeder Schlüssel kann `true` (erlaubt) oder `false` (verweigert) sein.

| Schlüssel | Deutsche Bezeichnung | Wirkungsbereich (verifiziert) |
| --- | --- | --- |
| `can_manage_users` | Benutzer verwalten | `POST /api/auth/register`, `PATCH/DELETE /api/auth/users/:id` |
| `can_approve_absence` | Abwesenheitsanträge freigeben | `PATCH /api/absence-requests/:id` |
| `can_manage_master_data` | Stammdaten verwalten (Master-Frontend) | alle Routen in `server/routes/master.ts` |
| `can_link_employees` | Mitarbeiter-Verknüpfung (zentral ↔ Mandant) | `POST /api/staff/central-link` / `central-unlink` |
| `can_manage_groups` | Verbünde & Rotationen verwalten | `groups.ts`, `rotations.ts` (CRUD) |
| `can_manage_workplace_links` | Arbeitsplatz-Links verwalten | `workplaceLinks.ts` |
| `can_manage_shift_vacation` | Schichturlaub & Übertrag verwalten | `vacation.ts` (`/shift-entitlement`, `/carry-over`) |
| `can_manage_system` | System-Einstellungen & Datenbank | alle Routen in `server/routes/admin.ts` |
| ~~`can_manage_cowork`~~ | CoWork-Einladungen verwalten | **deprecated** — CoWork abgeschaltet; Schlüssel bleibt nur zur Validierung alter Datensätze |
| `can_approve_wishes` | Dienstwünsche genehmigen | `WishRequest`-Guard (dbProxy), `CentralWishRequest` (groups.ts) |
| `can_send_schedule_emails` | Dienstplan-E-Mails versenden | `staff.ts` (`/notify`, `/send-email`) |
| `can_assign_pool_shifts` | Pool-Dienste besetzen | `groups.ts` (`/shifts`) |
| `can_edit_schedule` | Dienstplan bearbeiten (tenant-eigene Schichten) | `ShiftEntry`-Guard (dbProxy/Registry) |

---

## 3. Semantik der Berechtigungsauflösung

Die effektive Berechtigung wird zentral in `server/utils/permissions.ts` (`loadPermissions`, `hasPermission`) berechnet:

1. **Nicht-Admin** (`role !== 'admin'`) → **keine** Admin-Berechtigung (leeres Objekt).
2. **Super-Admin** (E-Mail in `SUPER_ADMINS_EMAILS`) → **alle** Berechtigungen `true`.
3. **Admin ohne/leer/malformed** `permissions` → **alle** `true` (Lockout-sicher).
4. **Admin mit gültigem Objekt** → Merge über Defaults: **fehlender oder `null`-Schlüssel = `true`**, nur explizit `false` verweigert.

> **Wichtige Konsequenz:** Ein neuer Admin erhält standardmäßig **Vollzugriff**, sofern keine Schlüssel ausdrücklich auf `false` gesetzt werden. Die Eingrenzung erfolgt also durch **explizites Entziehen**, nicht durch explizites Erteilen.

---

## 4. Durchsetzung (Enforcement)

| Mechanismus | Ort | Verhalten |
| --- | --- | --- |
| `requirePermission(key)` | Middleware, `permissions.ts` | Prüft die **maßgebliche** DB-Zeile (`role`, `is_active`, `permissions`), nicht das JWT. **Fail-closed**: DB-Fehler, fehlender/inaktiver/nicht-Admin → Ablehnung (403). |
| `requireSuperAdmin()` | Middleware, `permissions.ts` | Nur Super-Admins (E-Mail-Allowlist); **fail-closed**. Schützt Tisoware-Explorer und Master-Dump. |
| `checkAdminPermission(masterDb, userId, key)` | `permissions.ts` | DB-gestützte Entscheidung für Inline-Guards (dbProxy/atomic). |
| `tenantDbMiddleware` | `server/index.ts` | Server-seitige Mandanten-Prüfung: `X-DB-Token` wird gegen `allowed_tenants` geprüft (403 bei Fremdzugriff). |
| `isAccountLevelTable` | `utils/dbAccessGuard.ts` | Blockiert `app_users` und `db_tokens` hart im generischen DB-Proxy. |
| `PROTECTED_WRITE_TABLES` | `dbProxy.ts` | Schreibzugriff auf `ShiftEntry`, `WishRequest`, `AbsenceRequest` nur über die zugeordneten Permission-Guards (`can_edit_schedule`, `can_approve_wishes`). |

### Vergabe- und Entzugsregeln

- **`clampPermissionsToGranter`** erzwingt, dass ein Admin **niemals** eine Berechtigung vergeben kann, die er selbst nicht besitzt (kein Rechte-Eskalation über die Benutzerverwaltung).
- **`diffPermissionChanges`** erkennt Änderungen an Rollen/Rechten für die Protokollierung (P2 — Berechtigungsänderungen, Level `permission`).
- Rollen-/Rechteänderungen werden über `logPermissionChange` protokolliert (Akteur über `app_users.id`, betroffener Benutzer über `object_id`).

---

## 5. Funktionsbereich → Mindestberechtigung (Matrix)

| Funktionsbereich | Erforderliche Rolle/Berechtigung |
| --- | --- |
| Dienstplan ansehen | jeder authentifizierte Nutzer |
| Dienstplan bearbeiten (eigene Schichten) | `can_edit_schedule` |
| Dienstwünsche genehmigen/ablehnen | `can_approve_wishes` |
| Abwesenheitsanträge freigeben | `can_approve_absence` |
| Pool-Dienste besetzen | `can_assign_pool_shifts` |
| Dienstplan-E-Mails versenden | `can_send_schedule_emails` |
| Schichturlaub / Übertrag | `can_manage_shift_vacation` |
| Verbünde / Rotationen verwalten | `can_manage_groups` |
| Arbeitsplatz-Links verwalten | `can_manage_workplace_links` |
| Benutzer anlegen/ändern/löschen | `can_manage_users` |
| Master-/Stammdaten (HR) | `can_manage_master_data` |
| System-Einstellungen & Datenbank | `can_manage_system` |
| Tisoware-Explorer, Master-Dump | **Super-Admin** (`requireSuperAdmin`) |
| Log-ID → Klarnamen auflösen | **Super-Admin** |

---

## 6. Bekannte Lücken und Abweichungen vom Soll

| # | Lücke | Bewertung |
| --- | --- | --- |
| 1 | **`SystemLog` über den DB-Proxy für jeden angemeldeten Nutzer lesbar** (nur Schreibzugriffe sind via `PROTECTED_WRITE_TABLES` begrenzt) | 🔴 hoch — widerspricht dem Grundsatz der Zugriffskontrolle |
| 2 | **`readonly`-Rolle nicht serverseitig durchgesetzt**: der generische DB-Proxy ist nicht rollen-gegatet; ein `readonly`-Nutzer kann schreiben | 🔴 hoch (Risiko 14 in `ist_dokumentation.md`) |
| 3 | **`GET /api/staff/central-employees` nur JWT-geschützt** (keine feingranulare Permission) | 🔴 hoch |
| 4 | **`PUBLIC_READ_TABLES`** — Qualifikations-/Zertifikatsdaten ohne Login lesbar | 🔴 hoch (Art.-9-relevant) |
| 5 | **Admin-Standard = Vollzugriff** (Lockout-sicher, aber Default-permissiv) | 🟠 mittel — erfordert bewusste Rechte-Eingrenzung bei Anlage |
| 6 | **Kein Account-Lockout**, 2FA nur optional | 🟠 mittel |
| 7 | **Keine periodische Rechte-Überprüfung** | 🟠 mittel |

---

## 7. Protokollierung der Berechtigungen (P2)

Alle Rollen- und Rechteänderungen werden protokolliert (Level `permission`, Akteur über `app_users.id`):

- Rollenwechsel (z. B. `user → admin`)
- Erteilen/Entziehen einzelner Schlüssel (`erteilt: …` / `entzogen: …`)
- Konto-Aktivierung/-Deaktivierung

Die Einträge sind über das Log-Fenster (Filter „Berechtigungen (P2)") einsehbar; die Auflösung von IDs zu Klarnamen ist Super-Admins vorbehalten.

---

## 8. Verantwortlichkeiten

| Aufgabe | Zuständig |
| --- | --- |
| Festlegung „wer erhält welche Rolle" | Personalabteilung / Betreiber |
| Technische Verwaltung (Benutzer, Rechte, Super-Admin-Liste) | System-Administrator |
| Pflege der `SUPER_ADMINS_EMAILS`-Allowlist | System-Administrator (Betreiber) |
| Periodische Rechte-Überprüfung | 🔶 derzeit **nicht** geregelt |

---

## Verwandte Dokumente

- `docs/datenschutz/TOM.md` — Abschnitt 3 (Zugriffskontrolle)
- `docs/datenschutz/TOM_Checkliste_ausgefuellt.md` — Abschnitt 2b/2c
- `docs/SECURITY_REVIEW_ADMIN_PERMISSIONS.md` — technische Detailanalyse des Berechtigungsmodells
- `docs/datenschutz/ist_dokumentation.md` — Abschnitt 5 (Rollen IST)
