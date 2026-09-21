# TOM — Technische und organisatorische Maßnahmen (Art. 32 DSGVO) — CuraFlow

> **Zweck:** Nachweis der technischen und organisatorischen Maßnahmen (TOM) gemäß Art. 32 DSGVO für den Betrieb von CuraFlow.
> **Stand:** 2026-09-17 · **Grundsatz:** Es wird der **aktuelle** Stand beschrieben. Technische Maßnahmen sind im Code verifiziert; organisatorische Maßnahmen beruhen auf den Angaben des Betreibers (Klinikum Südstadt Rostock) und sind entsprechend markiert.
> **Legende:** ✅ umgesetzt · ⚠️ teilweise / mit Einschränkung · ❌ nicht umgesetzt / offen · 🔶 Angabe des Betreibers (nicht im Code verifizierbar)
>
> **Abgrenzung:** Dieses Dokument ersetzt `ist_dokumentation.md` Abschnitt 7 (Stand 2026-08-06, teilweise veraltet — u. a. „kein Login-/Zugriffsprotokoll") und `SECURITY_REVIEW_SYSTEM.md`. Es enthält zusätzlich die organisatorischen Maßnahmen, die dort fehlen.

---

## 1. Zutrittskontrolle (physischer Zugang)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Lokaler Server im Serverraum/-schrank der Krankenhaus-IT | 🔶 | Angabe Betreiber |
| Zutritt nur für autorisiertes IT-Personal | 🔶 | Angabe Betreiber |
| Kein Cloud-Hosting; Daten bleiben im Krankenhaus | ✅ | `ist_dokumentation.md` 1.3 |

---

## 2. Zugangskontrolle (logischer Systemzugang)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| JWT-basierte Authentifizierung, Token-Ablauf 24 h | ✅ | `server/routes/auth.ts` (`TOKEN_EXPIRY = '24h'`) |
| Passwort-Hashing mit bcrypt (Cost-Faktor 12) | ✅ | `auth.ts`, `bcrypt.hash(..., 12)` |
| Mindestlänge Passwort 8 Zeichen | ✅ | `auth.ts` (`/change-password`, `/force-change-password`) |
| Zwei-Faktor-Authentifizierung (TOTP + E-Mail-Fallback) | ⚠️ | `utils/twoFactor.ts` — **freiwillig** (Opt-in), Admins können über das vertrauenswürdige Netz umgangen werden, `isTrustedNetworkRequest` |
| Rate-Limiting gegen Brute-Force | ✅ | `server/index.ts`: Login 30 Versuche/15 min, general 800/min, internal 1200/min |
| Super-Admin-Allowlist über `SUPER_ADMINS_EMAILS` | ✅ | `utils/permissions.ts` (`isSuperAdmin`) |
| Auto-Logoff bei Inaktivität | ✅ | `src/hooks/useIdleTimeout.ts` (Default 15 min, `VITE_IDLE_TIMEOUT_MINUTES`) |
| Kein Account-Lockout (nur IP-Rate-Limit) | ⚠️ | `ist_dokumentation.md` 5.3 |

---

## 3. Zugriffskontrolle (Datenzugriff)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Rollenmodell: `admin`, `user`, `readonly` (+ Super-Admin) | ✅ | `utils/permissions.ts`, `ist_dokumentation.md` 5.1 |
| Feingranulare Rechte: 13 Permission-Keys | ✅ | `utils/permissions.ts` (`PERMISSION_KEYS`) |
| Server-seitige Mandanten-Prüfung (`allowed_tenants`) | ✅ | `server/index.ts` `tenantDbMiddleware` (Finding S2 behoben) |
| Schreibschutz für Plan-Tabellen (`ShiftEntry`, `WishRequest`, `AbsenceRequest`) | ✅ | `server/routes/dbProxy.ts` (`PROTECTED_WRITE_TABLES`) |
| Super-Admin-only für Tisoware-Explorer und Master-Dump | ✅ | `utils/permissions.ts` `requireSuperAdmin` |
| ⚠️ `SystemLog` über den DB-Proxy für jeden angemeldeten Nutzer lesbar | ⚠️ | `dbProxy.ts` (Lesezugriff nicht berechtigungsgeprüft) |
| ⚠️ `GET /api/staff/central-employees` nur JWT-geschützt | ⚠️ | `ist_dokumentation.md` 5.4 (Risiko hoch) |
| ⚠️ `PUBLIC_READ_TABLES` (Qualifikationen ohne Login lesbar) | ⚠️ | `ist_dokumentation.md` (Risiko hoch Nr. 5) |
| Periodische Überprüfung der vergebenen Rechte | ❌ | keine Regelung |

---

## 4. Weitergabekontrolle (Transport/Übertragung)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| TLS-Terminierung am Reverse-Proxy (Caddy/Coolify) | ✅ | `ist_dokumentation.md` 1.3, 7 |
| `db_tokens` AES-256-GCM verschlüsselt (Key = SHA-256(`JWT_SECRET`)) | ✅ | `utils/crypto.ts` |
| ⚠️ Outbound-TLS-Zertifikatsprüfung per Default aus (`SMTP_ALLOW_INSECURE_TLS`, `DB_ALLOW_INSECURE_TLS`) | ⚠️ | `ist_dokumentation.md` 7 (Risiko mittel Nr. 12) |
| ⚠️ Kein HTTP→HTTPS-Redirect im App-Code; HSTS nur Helmet-Default; CSP deaktiviert | ⚠️ | `ist_dokumentation.md` 7 (Risiko mittel Nr. 13) |

---

## 5. Eingabekontrolle (Nachvollziehbarkeit / Protokollierung)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Strukturiertes Protokoll `SystemLog` mit Leveln `auth`, `permission`, `deletion`, `export`, `plan`, `admin`, `audit` | ✅ | `utils/auditEvents.ts`, `utils/auditLog.ts` |
| Authentifizierungsprotokoll (Login/Logout/Fehlversuch, P1) | ✅ | `routes/auth.ts` |
| Berechtigungsänderungen (P2), Löschungen (P3), Exporte (P4), Planänderungen (P5), Admin-Aktionen (P6) | ✅ | `routes/*`, `repos/*` |
| PII-frei: Akteure über `app_users.id`, keine Klarnamen/E-Mails in Logs | ✅ | `utils/auditLog.ts`, Protokollierungskonzept 3.3 |
| `req.body` aus Container-Logs entfernt (404, DB-Proxy) | ✅ | `server/index.ts`, `dbProxy.ts` |
| Empfängeradressen aus E-Mail-Logs entfernt | ✅ | `utils/email.ts` |
| ID→Klarnamen-Auflösung nur für Super-Admins | ✅ | `routes/admin.ts` (`/logs/resolve-names`) |
| ⚠️ Planrelevante Schicht-**Änderungen** (Drag&Drop) nicht protokolliert (nur Löschungen) | ⚠️ | bewusste Scope-Entscheidung (Mengenproblem) |

---

## 6. Auftragskontrolle (AVV, Art. 28 DSGVO)

| Empfänger | Status | Beleg / Quelle |
| --- | --- | --- |
| Dienstleister (Betrieb/Wartung, OWC) | ⚠️ AVV vorhanden als **Vorlage** (`AVV_KSR ab 29.08.2025_.docx`), Gegenstand/Datenkategorien/Unterauftragnehmer noch auszufüllen | Datei in `docs/datenschutz/` |
| Brevo (E-Mail-Versand) | ⚠️ als Unterauftragnehmer in AVV-Anlage zu listen | noch offen |
| Tisoware (Einsicht/Import, inbound) | ⚠️ Krankenhaus-intern; Vereinbarung/AVV zu klären | noch offen |
| Stammdat-Import (externe Mitarbeiter-DB) | ⚠️ Krankenhaus-intern; Vereinbarung/AVV zu klären | noch offen |
| Ticket-System | ⚠️ zu klären | noch offen |

> **Stand:** Ein AVV nach Art. 28 DSGVO liegt als Muster zwischen Klinikum Südstadt Rostock (Verantwortlicher) und dem Auftragsverarbeiter vor (Datei `AVV_KSR ab 29.08.2025_.docx`). Die konkreten Pflichtfelder (Vertragsgegenstand, Datenkategorien, betroffene Personen, Subunternehmer wie z. B. Brevo) sind darin noch auszufüllen. Der vormals als „kein AVV" bewertete Zustand ist damit überholt.

---

## 7. Verfügbarkeit, Belastbarkeit und Wiederherstellbarkeit

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Tägliche MySQL-Backups | ✅ | `ist_dokumentation.md` 6.1 |
| Tägliche Spiegelung des Coolify-Servers | ✅ | `ist_dokumentation.md` 6.1 |
| Backup-Aufbewahrungsdauer / Restore-Test | ❌ | unklar (Angabe Betreiber) |
| ⚠️ Kein App-internes Backup (`BackupLog` nie beschrieben) | ⚠️ | `ist_dokumentation.md` 6.1 |
| Notfall-/Wiederherstellungsplan dokumentiert | ❌ | nicht vorhanden |

---

## 8. Trennbarkeit (Separation)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Multi-Tenant-Architektur (Master-DB + eine Tenant-DB pro Mandant) | ✅ | `ist_dokumentation.md` 1.1 |
| Trennung Produktion / Test / Demo (separate Stacks) | ✅ | `docker-compose.test.yml`, `docker-compose.demo.yml` |

---

## 9. Pseudonymisierung und Verschlüsselung (Art. 32 Abs. 1 lit. a)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Protokollierung pseudonymisiert (interne IDs statt Klarnamen) | ✅ | `utils/auditEvents.ts` |
| `db_tokens` verschlüsselt (AES-256-GCM) | ✅ | `utils/crypto.ts` |
| ⚠️ Keine Verschlüsselung at Rest für Applikationsdaten | ⚠️ | `ist_dokumentation.md` 7 (Risiko mittel Nr. 16) |

---

## 10. Datenschutzfreundliche Voreinstellungen (Privacy by Design/Default, Art. 25)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Datenminimierung in der Protokollierung (nur Zähler statt Namen/Details) | ✅ | `utils/auditEvents.ts`, `routes/staff.ts` |
| Krankheits-Subtypen (`[TISO:CODE]`) nicht in der UI angezeigt | ✅ | `ist_dokumentation.md` 9 |
| Keine Speicherung von Bankdaten/Religion/Gewerkschaft | ✅ | `ist_dokumentation.md` 2.1 |
| ⚠️ Kein Consent-Tracking / keine Einwilligungsverwaltung | ⚠️ | `ist_dokumentation.md` (Risiko hoch Nr. 8) |

---

## 11. Verfahren zur regelmäßigen Überprüfung (Art. 32 Abs. 1 lit. d)

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Regelmäßige Überprüfung der TOM-Wirksamkeit | ❌ | nicht definiert |
| Periodische Rechte-/Berechtigungsprüfung | ❌ | nicht definiert (Angabe Betreiber) |
| Zeitsynchronisation (NTP) der Server | ❌ | unklar (Angabe Betreiber) |

---

## 12. Organisatorische Maßnahmen

| Maßnahme | Status | Beleg / Quelle |
| --- | --- | --- |
| Datenschutzbeauftragte/r benannt: Runa Schmidt | 🔶 | Angabe Betreiber |
| Schulung/Sensibilisierung der Beschäftigten (Onboarding) | 🔶 | Angabe Betreiber |
| Vertraulichkeitsverpflichtung der Beschäftigten | 🔶 | Angabe Betreiber |
| Incident-Response: Meldung an das Krankenhaus (Art. 33/34) | 🔶 | Angabe Betreiber; eigenes Verfahren des Krankenhauses |
| Betriebsvereinbarung / BetrVG-Abstimmung (§ 87 Abs. 1 Nr. 6) | ❌ | nicht begonnen |
| Lösch-/Aufbewahrungskonzept final bestätigt | ❌ | weiterhin „vorläufig" (`vorlaeufiges_loeschkonzept.md`) |

---

## Offene Punkte (priorisiert)

| # | Punkt | Dringlichkeit |
| --- | --- | --- |
| 1 | **AVV-Vorlage ausfüllen & Subunternehmer (Brevo u. a.) benennen** — AVV liegt als Muster vor, Pflichtfelder offen | 🟠 mittel |
| 2 | **SystemLog-Lesezugriff über DB-Proxy** für alle angemeldeten Nutzer | 🔴 hoch |
| 3 | **Kein Auskunfts-/Export-Endpunkt (Art. 15)** | 🔴 hoch |
| 4 | **Kein Lösch-Cronjob** (SystemLog, EmailVerification, WishReminderAck) | 🔴 hoch |
| 5 | **Betriebsvereinbarung / BetrVG** nicht begonnen | 🟠 mittel |
| 6 | **Backup-Retention + Restore-Test** ungeklärt | 🟠 mittel |
| 7 | **Keine Verschlüsselung at Rest** für Applikationsdaten | 🟠 mittel |
| 8 | **Datenschutz-Folgenabschätzung (Art. 35)** offen (CL: ☐ja ☐nein) | 🟠 mittel |
| 9 | **NTP / periodische Rechte-Prüfung** nicht nachweisbar | 🟡 niedrig |

---

## Verwandte Dokumente

- `docs/datenschutz/ist_dokumentation.md` — IST-Aufnahme (Abschnitt 7 ist hierdurch überholt)
- `docs/datenschutz/protokollierungskonzept.md` — Logging-Konzept (P1–P8)
- `docs/datenschutz/vorlaeufiges_loeschkonzept.md` — Lösch-/Aufbewahrungsfristen (vorläufig)
- `docs/datenschutz/Nutzungsrichtlinie.md` — IT- und Datenschutz-Nutzungsrichtlinie (Beschäftigtenregelungen)
- `docs/SECURITY_REVIEW_SYSTEM.md` — technische Sicherheitsbewertung
- `docs/SECURITY_REVIEW_ADMIN_PERMISSIONS.md` — Berechtigungsmodell
