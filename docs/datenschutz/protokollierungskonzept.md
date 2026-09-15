# Protokollierungskonzept — CuraFlow

> **Status:** Entwurf zur fachlichen Abstimmung · **Stand:** 2026-09-15
> **Zweck:** Beantwortung der abgestimmten Fragen zum Protokollierungskonzept für den Betrieb von CuraFlow im Klinikum Südstadt Rostock:
> 1. Welche Logfiles sind erforderlich?
> 2. Wer hat Zugriff?
> 3. Wie werden sie ausgewertet?
> 4. Wie lange werden sie gespeichert?
> **Rechtsgrundlagen:** Art. 5 Abs. 1 lit. c/e DSGVO (Datenminimierung, Speicherbegrenzung), Art. 32 Abs. 1 lit. b DSGVO (Vertraulichkeit/Integrität/Verfügbarkeit), Art. 30 DSGVO, § 26 BDSG (Beschäftigtendaten), § 22 BDSG / Art. 9 DSGVO (Gesundheitsdaten).
> **Methodik:** Alle **IST**-Angaben wurden am 2026-09-15 direkt im Quellcode verifiziert; Fundstellen sind mit Datei/Zeile angegeben. Nicht Verifizierbares ist als **„TODO"** markiert.
> **Abgrenzung:** Ergänzt `ist_dokumentation.md` (Abschnitte 7/8) und `vorlaeufiges_loeschkonzept.md` (Aufbewahrungsfristen), ersetzt beide nicht. Abschnitt 4 ff. enthält das **SOLL-Konzept**; die abschließende Festlegung von Zwecken, Fristen und Berechtigungen obliegt dem/der Datenschutzbeauftragten und der Personalabteilung.

---

## 1. Management Summary

CuraFlow protokolliert heute an **zwei Stellen**: eine Datenbanktabelle `SystemLog` (fachliche Ereignisse) und Container-Logs auf stdout/stderr (technische Ereignisse). Beide Wege sind **rechtlich nicht ausreichend** für ein Klinik-Setting:

| # | Feststellung | Bewertung |
|---|---|---|
| A | **Kein Anmelde-/Zugriffsprotokoll.** Login, Logout und fehlgeschlagene Anmeldungen werden nicht protokolliert; es gibt kein Zugriffsprotokoll auf personenbezogene Daten. | 🔴 Kernlücke — Art. 32 Abs. 1 lit. b, § 26 BDSG nicht belegt |
| B | **Keine Aufbewahrungsbegrenzung.** `SystemLog` und Container-Logs werden nie bereinigt bzw. rotiert; es gibt keine Löschfunktion. | 🔴 Art. 5 Abs. 1 lit. e |
| C | **PII in technischen Logs.** Request-Bodies (404-Fehler), Empfänger- und Admin-E-Mail-Adressen, Token-Präfixe. | 🔴 Art. 5 Abs. 1 lit. c |
| D | **`SystemLog` ist für jeden angemeldeten Nutzer über die API lesbar** — am Admin-Berechtigungskonzept vorbei. | 🟠 Art. 32, § 22 BDSG |
| E | **Keine automatisierte Auswertung.** Nur manuelle Sicht in der App (max. 500 Einträge); kein Alerting. | 🟠 Art. 32 |
| F | **Externe Übermittlung von Konsolen-Logs** an ein Ticket-System (letzte 50 Log-Zeilen + Nutzerkontext). | 🟠 Art. 28/44 — Auftragsverarbeitung zu prüfen |

Die vier Ausgangsfragen lassen sich damit heute **nur als Lückenliste** beantworten. Kapitel 3–6 stellen jeweils IST und SOLL gegenüber; Kapitel 7 enthält den priorisierten Umsetzungsplan.

---

## 2. Logfile-Inventar (IST)

### 2.1 Übersicht

| ID | Logfile | Ort | Format | Persistenz | Personenbezug |
|---|---|---|---|---|---|
| **L1** | `SystemLog` (Tenant) | Tenant-MySQL-DB | Tabelle, strukturiert | **Unbegrenzt** | ⚠️ ja (Namen, E-Mails) |
| **L2** | `SystemLog` (Master) | Master-MySQL-DB | Tabelle, strukturiert | **Unbegrenzt** | ⚠️ ja (Admin-E-Mails) |
| **L3** | Container-Logs (Backend) | stdout/stderr → Docker/Plattform | unstrukturiert (Text) | **Unbegrenzt** (Plattform-Default) | ⚠️ ja (siehe 2.3) |
| **L4** | Reverse-Proxy-Zugriffslog (Caddy/Coolify) | Host-Dateisystem | Standard-Access-Log | TODO: beim Betrieb prüfen | ⚠️ möglich (IP, URL) |
| **L5** | MySQL-Server-Log | DB-Server | – | **nicht konfiguriert** (kein `general_log`/`slow_query_log` im Repo) | – |

**Kein Logging-Framework:** Im gesamten Repository findet sich keine der üblichen Bibliotheken (winston, pino, morgan, bunyan, log4js). Protokollierung erfolgt ausschließlich über `console.*` (Backend) und die Tabelle `SystemLog`.

### 2.2 L1/L2 — `SystemLog`

Schema (`server/scripts/seed-runtime-shared.js:263`):
`id, level, source, message, details (TEXT), created_date, updated_date, created_by`

Schreibender Code (`server/routes/dbProxy.ts:603` `writeAuditLog()` sowie `server/routes/admin.ts:1311`):

| Ereignis | `level` | `source` | Inhalt | Fundstelle |
|---|---|---|---|---|
| Hard-Delete von Datensätzen | `audit` | div. | Gelöschter Datensatz als JSON — **inkl. aufgelöster Namen** | `dbProxy.ts:935, 1017, 1114, 1210, 1385`; `atomic.ts:223`; `repos/{doctor,qualification,wishRequest}Repo.ts` |
| Löschen eines Mandanten-Tokens | `audit` | `Mandantenverwaltung` | Token-Name, Token-ID, **E-Mail des Admins** | `admin.ts:1311` |
| Dienstwunsch-Aktion | `wish_request` | `Wunschkiste` | Aktion, **Arztname**, Datum, **E-Mail des Nutzers** | `src/pages/WishList.tsx:657` |
| Konflikt-Override | `override` | `Konflikt-Override` | **Arztname**, Position, Blocker/Warnungen, Begründung, „overridden_by" | `src/components/validation/useOverrideValidation.tsx:101` |
| E-Mail-Versand | `warning`/`success` | `EmailNotification` | Fehlerliste + Debug-Log | `server/routes/staff.ts:494` |

> ⚠️ **Art.-9-Relevanz:** Audit-Einträge zu Abwesenheiten können Abwesenheitsarten (z. B. „Krank") oder `[TISO:CODE]`-Vermerke im `details`-JSON enthalten. Damit können Gesundheitsdaten (§ 22 BDSG) in einem breit lesbaren Log landen.

### 2.3 L3 — Container-Logs (stdout/stderr)

Enthält u. a.:

| Inhalt | Fundstelle |
|---|---|
| Startup: Port, Umgebung, **DB-Host/DB-Name**, CORS-Origins, `dist`-Inhalt | `server/index.ts:531-532, 762-764, 268` |
| DB-Fehler `[DB][HTTP] Request failed` — method, **bereinigter** Pfad (Query-String entfernt), Code, Pool, Message | `server/index.ts:719` (`sanitizeRequestPath`) |
| 404: **`req.body`-Ausschnitt (200 Zeichen)** | `server/index.ts:756` |
| DB-Proxy-Fehler: **`req.body`-Ausschnitt (500 Zeichen)** | `server/routes/dbProxy.ts:1571` |
| **Empfänger-E-Mail-Adressen** beim Versand | `server/utils/email.ts:117` (Brevo), `:213` (SMTP) |
| **Admin-E-Mail-Adressen**, Token-Präfixe (50 Zeichen), Audit-Zeilen mit vollständigen Datensätzen | `server/routes/admin.ts:79, 113, 148, 284, 289, 304, 718, 814, 1178, 1280, 1309, 1344, 1365` |
| Gelöschte Mitarbeiter mit **Name und E-Mail** | `server/routes/master.ts:2419, 2509` |
| Cron-Ausgaben (Wunsch-Erinnerungen, Tisoware-Import) | `server/index.ts:794-804`, `server/utils/tisowareCron.ts` |

### 2.4 Nicht vorhandene Protokolle

| Fehlt vollständig | Beleg |
|---|---|
| Anmeldung/Abmeldung, fehlgeschlagene Anmeldungen | `server/routes/auth.ts` schreibt nur `UPDATE app_users SET last_login = NOW(), last_seen_at = NOW()` (Zeile 348) — Feldaktualisierung, kein Ereignisprotokoll. Kein `INSERT INTO SystemLog` im Login-Pfad. Nur IP-Rate-Limit (30 Versuche/15 min, `index.ts:612-613, 682`) |
| Lesezugriffe auf personenbezogene Daten („wer hat wann welchen Betroffenen eingesehen") | Kein Code vorhanden |
| Plan-*Änderungen* (wer hat welche Schicht geändert) | Nur Löschungen werden auditiert, keine Updates |
| Berechtigungs-/Rollenänderungen | Nur indirekt über generisches Delete-Audit |
| Datenexporte, Auskunfts- und Löschvorgänge | Kein Code vorhanden |
| Protokollierung des Log-Zugriffs selbst | Kein Code vorhanden |

---

## 3. Frage 1 — Welche Logfiles sind erforderlich?

### 3.1 IST

Es existieren **zwei** Protokollierungswege (L1/L2 und L3). Ein Konzept, das Zwecke, Erforderlichkeit und Rechtsgrundlage je Logfile festlegt, existiert **nicht**. Es fehlen die für ein Klinikum erforderlichen sicherheitsrelevanten Protokolle (Abschnitt 2.4) vollständig.

### 3.2 SOLL — erforderliche Protokolle

**Grundsatz:** Protokolliert wird nur, was einem festgelegten Zweck dient (Art. 5 Abs. 1 lit. c). Keine Klarnamen, E-Mail-Adressen oder Freitext-Begründungen in technischen Logs; Identifikation über interne IDs.

| # | Protokoll | Zweck | Rechtsgrundlage | Priorität |
|---|---|---|---|---|
| P1 | **Authentifizierung**: erfolgreicher Login, Logout, **fehlgeschlagener Login** (Zeit, Nutzer-ID, IP, User-Agent, Ergebnis) | Angriffserkennung, Missbrauchsnachweis | Art. 32 Abs. 1 lit. b; § 26 BDSG | **hoch** |
| P2 | **Berechtigungsänderungen**: Rollen-/Permission-Vergabe und -Entzug (wer, an wen, was, wann) | Nachweis wirksamer Zugriffskontrolle | Art. 32 Abs. 1 lit. b; § 26 BDSG | **hoch** |
| P3 | **Personenbezogene Datenlöschung** (Art. 17): Empfänger-Betroffener, Umfang, ausführende Person | Nachweispflicht Löschung | Art. 5 Abs. 2, Art. 17 | **hoch** |
| P4 | **Datenexport / Auskunft** (Art. 15): wer hat welchen Export erzeugt | Nachweispflicht | Art. 5 Abs. 2, Art. 15 | mittel |
| P5 | **Planrelevante Änderungen**: Anlegen/Ändern/Löschen von Schichten, Abwesenheiten, Diensten — mit Nutzer-ID und Zeitstempel | Nachvollziehbarkeit von Planentscheidungen, Konfliktklärung | § 26 BDSG; ArbZG § 16 | mittel |
| P6 | **Admin-/Systemaktionen**: Migrationen, Stammdatenänderungen, Mandantenverwaltung, manuell ausgelöste Jobs | Betriebsnachweis | Art. 32 | mittel |
| P7 | **Technische Störungen**: Fehler, DB-Ausfälle, fehlgeschlagene Cron-Läufe — **ohne** PII | Verfügbarkeit/Integrität | Art. 32 Abs. 1 lit. b | mittel |
| P8 | **Aufbewahrungsnachweis**: Beleg, wann welche Logs anonymisiert/gelöscht wurden | Rechenschaftspflicht | Art. 5 Abs. 2 | niedrig |

### 3.3 SOLL — Anforderungen an Form und Qualität

1. **Strukturiertes Logging** (JSON mit festen Feldern: `ts`, `event`, `actor_id`, `tenant_id`, `object_type`, `object_id`, `result`) statt Freitext — Voraussetzung für automatisierte Auswertung.
2. **Zentrale, einheitliche Log-Pipeline**: `console.*` wird abgelöst bzw. durch einen Logger mit Leveln und Filtern ersetzt.
3. **PII-Verbot**: `req.body`-Logging entfernen; E-Mail-Adressen durch interne Benutzer-IDs ersetzen. Empfängeradressen beim Mailversand nur als Hash/ID.
4. **Integritätsschutz**: Append-only bzw. Schreibzugriff ausschließlich für die Anwendung; kein `UPDATE`/`DELETE` auf Logdaten durch Anwendungsnutzer.
5. **Zeitsynchronisation** der Server (NTP) als Voraussetzung verwertbarer Zeitstempel.
6. **Klarstellung zum Zweck**: Beschäftigtenbezogene Protokollierung ist mit dem Betriebsrat abzustimmen (§ 87 Abs. 1 Nr. 6 BetrVG) und in die Betriebsvereinbarung zur IT-Nutzung aufzunehmen.

---

## 4. Frage 2 — Wer hat Zugriff?

### 4.1 IST

**a) In der Anwendung** — Admin-Bereich → Tab „System-Logs" (`src/components/admin/SystemLogs.tsx`, eingebettet in `src/pages/Admin.tsx`):

| Ebene | Beschränkung | Fundstelle |
|---|---|---|
| Frontend-Seite | `user.role === 'admin'` | `src/pages/Admin.tsx:17` |
| Backend `/api/admin/*` | `authMiddleware` **+** `requirePermission('can_manage_system')` → Rolle `admin` **und** Permission; Super-Admins (`SUPER_ADMINS_EMAILS`) immer | `server/routes/admin.ts:415-416`; `server/utils/permissions.ts:218` |

> 🔴 **Umgehung:** Das Frontend lädt die Logs **nicht** über `/api/admin`, sondern über den generischen Datenbank-Proxy (`db.SystemLog.list()` → `src/api/client.ts:1535`). Dort ist die einzige Hürde ein gültiges JWT. Für **Lese**operationen existiert kein Permission-Gate — `PROTECTED_WRITE_TABLES` (`server/routes/dbProxy.ts:805`) deckt nur Schreibzugriffe auf `ShiftEntry`, `WishRequest` und `AbsenceRequest` ab. **Jeder angemeldete Nutzer** (auch Read-only) kann `SystemLog` per API vollständig auslesen.

**b) Direkter Datenbankzugriff:** Wer MySQL-Zugangsdaten besitzt (bereitgestellt über `db_tokens`, AES-256-GCM-verschlüsselt mit Schlüssel `SHA256(JWT_SECRET)`), kann `SystemLog` lesen **und verändern oder löschen**. Es gibt keine Append-only-Sicherung und keine Protokollierung dieser Zugriffe.

**c) Container-Logs (L3) und Reverse-Proxy-Logs (L4):** Zugriff haben die Administratoren der Hosting-Infrastruktur (lokaler Server, Docker/Coolify) — also die IT des Klinikums. Es gibt **keine rollenbasierte Trennung und keine Protokollierung des Log-Zugriffs**. Da L3 PII enthält (Abschnitt 2.3), ist dies der sensibelste Zugriffsweg.

**Nebenbefund:** `GET /api/admin/logs` (`server/routes/admin.ts:457`) ist trotz korrekter Berechtigung **funktionslos** — die Abfrage `SELECT * FROM system_logs` (Kleinschreibung) trifft die Tabelle `SystemLog` nicht (MySQL-Tabellennamen sind unter Linux case-sensitive) und liefert nach `ER_NO_SUCH_TABLE` ein leeres Array. Der Endpunkt suggeriert eine Zugriffsmöglichkeit, die tatsächlich nicht existiert.

### 4.2 SOLL — Zugriffskonzept (Rollenmatrix)

| Rolle | L1/L2 SystemLog | L3 Container-Logs | L4 Proxy-Logs |
|---|---|---|---|
| Administratoren (`admin` + `can_manage_system`) | **Lesen** (App-UI); **kein** Löschen | über Host-Zugriff, zweckgebunden | über Host-Zugriff |
| Datenschutzbeauftragte/r | **Lesen** (eigener, read-only Zugang mit Auswertungsfunktion) | nach Bedarf, fallweise | auf Anfrage |
| Betriebsrat (soweit betriebsvereinbart) | **Lesen** (nur Leistungs-/Verhaltensdaten) | nein | nein |
| Übrige angemeldete Nutzer | **kein** Zugriff | nein | nein |
| Anwendung selbst | **Schreiben**, kein Lesen im Normalbetrieb | – | – |
| IT-Betrieb / DevOps | nein (nur über DSB-Freigabe) | Rotation + Zugriffsschutz | Rotation + Zugriffsschutz |

**Umzusetzende Maßnahmen:**

1. **Lesezugriff auf `SystemLog` über den DB-Proxy sperren** und ausschließlich über einen berechtigungsgeprüften Endpunkt (`can_manage_system` **oder** `can_view_logs`) bereitstellen.
2. **Volltextsuche/Filter serverseitig** statt Client-seitig über 500 Datensätze, damit Auswertungen vollständig sind.
3. **Zugriff auf Logs selbst protokollieren** (wer hat wann welchen Zeitraum gelesen) — Trennung „wer sieht Logs" von „wer sieht personenbezogene Daten".
4. **Schreibzugriff härten**: Anwendung schreibt nur `INSERT`; `UPDATE`/`DELETE` auf `SystemLog` ausschließlich über einen dedizierten, protokollierten Bereinigungsjob.
5. **Host-Zugriff auf Container-/Proxy-Logs** auf den IT-Administratorkreis begrenzen und vertraglich/über Dienstanweisung an Zwecke binden.

---

## 5. Frage 3 — Wie werden sie ausgewertet?

### 5.1 IST

**Ausschließlich manuell, in der Anwendung.**

`src/components/admin/SystemLogs.tsx` bietet:
- Laden von **max. 500** Einträgen, sortiert nach `created_date DESC` (Zeile 71)
- Client-seitige Volltextsuche über `message` und `source` (Zeile 109)
- Level-Filter (error, warning, info, override, audit, wish_request)
- Zeitraumfilter (von/bis)
- Manueller Refresh-Button

Button „Logs löschen" (Zeile 77) ruft `POST /api/functions/adminTools` mit `action: 'delete_old_logs'`.

**Nicht vorhanden:**

| Fehlt | Beleg |
|---|---|
| Automatisierte Auswertung, Alerting, Schwellwerte | Kein Code im Repo |
| Auswertungsskripte, Reports, Exporte | Kein Code im Repo |
| Syslog-/SIEM-Weiterleitung | Kein Code im Repo |
| Auswertung der Container-Logs in der Anwendung | Nur `docker logs` / Plattform-UI |
| Regelmäßige, dokumentierte Sichtung | Kein Prozess |

> 🔴 **Der Lösch-Button ist funktionslos.** Der Endpunkt `/api/functions/adminTools` existiert serverseitig **nicht** (kein Treffer im gesamten `server/`-Verzeichnis). Der tatsächliche Endpunkt heißt `POST /api/admin/tools` (`server/routes/admin.ts:59`) und kennt die Aktion `delete_old_logs` **nicht** (sein `switch`-Block behandelt u. a. `generate_db_token`, `encrypt_db_token`). Die Anfrage läuft daher ins Leere. Es gibt faktisch **keine** Lösch- oder Anonymisierungsmöglichkeit für `SystemLog`.

**Folge für den Datenschutz:** Die Fragen „Wer sieht/ändert wann den Plan?" und „Wer hat wann auf welche Daten zugegriffen?" sind mit dem heutigen Stand **nicht beantwortbar**. Ein Auskunftsersuchen nach Art. 15 DSGVO kann für Zugriffsvorgänge nicht beantwortet werden.

### 5.2 SOLL — Auswertungskonzept

**a) Automatisierte Auswertung (Alerting) — sofortige Meldung an den IT-Betrieb:**

| Ereignis | Trigger |
|---|---|
| Fehlgeschlagene Anmeldungen | > 5 in 15 Minuten pro Nutzerkonto oder IP |
| Anmeldung außerhalb definierter Zeitfenster / von unerwarteten IP-Bereichen | konfigurierbar |
| Vergabe/Entzug von Berechtigungen | jedes Ereignis |
| Massenlöschung personenbezogener Daten | > Schwellwert pro Stunde |
| Datenexport | jedes Ereignis |
| DB-Verbindungsfehler, fehlgeschlagene Cron-Läufe | Häufung in definiertem Fenster |

**b) Regelmäßige Sichtung (Prozess):**

| Rhythmus | Umfang | Verantwortlich | Dokumentation |
|---|---|---|---|
| Wöchentlich | Fehler-/Warnlevel, Authentifizierungsauffälligkeiten | IT-Betrieb | Kurzvermerk |
| Monatlich | Vollständige Sichtung + Lösch-/Anonymisierungsnachweis (P8) | IT-Betrieb | Prüfvermerk |
| Quartalsweise | Bericht an DSB (Fallzahlen, Auffälligkeiten, Maßnahmen) | IT-Betrieb | Bericht |
| Anlassbezogen | Bei Sicherheitsvorfall: Forensik-Auswertung | DSB + IT | Vorfallbericht |

**c) Technische Auswertungsfunktionen (SOLL):**
- Serverseitige Filterung und Paginierung (kein 500er-Limit)
- Exportfunktion für Zeiträume (CSV) — selbst protokolliert (P4)
- Auswertung nach Akteur, Objekttyp, Objekt-ID, Ergebnis
- Trennung von Aufbewahrungs- und Auswertungszugriff: nach Anonymisierung (Abschnitt 6) bleiben Logzeilen für Sicherheitsauswertungen erhalten, verlieren aber den Personenbezug

---

## 6. Frage 4 — Wie lange werden sie gespeichert?

### 6.1 IST

| Logfile | Speicherdauer IST | Beleg |
|---|---|---|
| `SystemLog` (L1/L2) | **Unbegrenzt** — keine TTL, keine Cronjobs, keine Löschfunktion | Nur `purgeEmptyDateAbsences()` (`server/utils/centralAbsences.ts:818`) existiert und betrifft Abwesenheiten, nicht Logs. Der UI-Löschbutton ist funktionslos (Abschnitt 5.1) |
| Container-Logs (L3) | **Unbestimmt** — keine Konfiguration im Repo | Kein `log-driver`, `max-size` oder `max-file` in `Dockerfile`, `Dockerfile.coolify`, `docker-compose.*.yml` oder `server/nixpacks.toml`. Damit gilt der Docker-Default `json-file` mit **unbegrenzter** Aufbewahrung bis zur Speichererschöpfung des Hosts |
| Reverse-Proxy-Logs (L4) | TODO: beim Betrieb erfassen | Nicht im Repo konfiguriert |

**Bewertung:** Für `SystemLog` liegt ein Verstoß gegen Art. 5 Abs. 1 lit. e DSGVO vor, weil der Speicherzweck nach Ablauf des Planungs-/Sicherheitsinteresses entfällt, die Daten aber dauerhaft gespeichert bleiben — inklusive Namen, E-Mail-Adressen und teilweise Art.-9-relevanter Abwesenheitsinformationen. `details` ist zudem faktisch unbegrenzt (TEXT).

### 6.2 SOLL — Aufbewahrungs- und Löschkonzept

Anschlussfähig an `vorlaeufiges_loeschkonzept.md`:

| Logfile / Datenkategorie | Aufbewahrung | Anonymisierung | Begründung |
|---|---|---|---|
| **Authentifizierungs- und Zugriffsprotokoll (P1)** | **12 Monate**; danach Löschung | – | Angriffserkennung, Missbrauchsnachweis; Verhältnismäßigkeit |
| **Berechtigungsänderungen (P2)** | **2 Jahre** | nach 12 Monaten Akteur auf ID reduzieren | Nachweis wirksamer Zugriffskontrolle |
| **Lösch-/Exportnachweise (P3, P4)** | **3 Jahre** | – | Nachweispflicht Art. 5 Abs. 2 |
| **Planrelevante Änderungen (P5)** | **2 Jahre** (korreliert mit ArbZG § 16) | – | Nachvollziehbarkeit Planung |
| **`SystemLog` `audit`/`override`/`wish_request` — `details`-JSON mit Namen/E-Mails** | **6 Monate** volle Details, danach Anonymisierung | **nach 6 Monaten**: Namen und E-Mail-Adressen entfernen, interne IDs belassen | Verhältnismäßigkeit; personenbezogene Langzeitspeicherung unverhältnismäßig |
| **`SystemLog` (L1/L2) insgesamt** | **2 Jahre**, dann Löschung | (siehe oben) | Sicherheits-/DSGVO-Nachweis |
| **Container-Logs (L3)** | **30 Tage**, danach Rotation | PII-Quellen vorab beseitigen (Abschnitt 3.3) | Fehleranalyse; Begrenzung der Speicherwirkung |
| **Reverse-Proxy-Logs (L4)** | **30 Tage**, danach Rotation | IP-Kürzung nach 7 Tagen | Angriffserkennung |
| **Ticket-System-Konsolen-Logs (L6, Abschnitt 8)** | **Nach Abschluss des Tickets**, spätestens **6 Monate** | – | Supportzweck |

**Umzusetzende Maßnahmen:**

1. **Bereinigungs-Cronjob** (monatlich, in der App oder auf dem Host) mit den Schritten: `details`-Anonymisierung nach 6 Monaten → Löschung nach 2 Jahren → Protokollierung der Bereinigung als P8.
2. **Funktionsfähigen Lösch-Endpunkt** bereitstellen bzw. den funktionslosen UI-Button entfernen — ein Bedienelement, das eine Löschung nur vortäuscht, ist im Datenschutzkontext irreführend.
3. **Log-Rotation auf Host** für L3/L4 (`max-size`, `max-file` bzw. `logrotate`).
4. **Backups einbeziehen:** In DB-Backups enthaltene Logdaten folgen den Fristen der Quelldaten (vgl. `vorlaeufiges_loeschkonzept.md`).
5. **Nachweis** führen, wann welche Logs anonymisiert/gelöscht wurden (P8).

---

## 7. Umsetzungsplan

| Prio | Maßnahme | Aufwand | Adressiert |
|---|---|---|---|
| **P1** | PII aus technischen Logs entfernen (`req.body` in 404-/DB-Proxy-Handler, E-Mail-Adressen in `email.ts`/`admin.ts`/`master.ts` → interne IDs) | klein | C |
| **P1** | Authentifizierungsprotokoll (Login/Logout/Fehlversuch) implementieren | mittel | A, P1 |
| **P1** | Aufbewahrungs-Cronjob für `SystemLog` (6 Monate anonymisieren, 2 Jahre löschen) + Host-Log-Rotation für L3/L4 | mittel | B, Frage 4 |
| **P2** | Lesezugriff auf `SystemLog` über den DB-Proxy sperren; berechtigungsgeprüften Leseendpunkt bereitstellen | klein | D |
| **P2** | Funktionslosen Löschbutton entfernen oder echten Endpunkt implementieren | klein | Frage 4 |
| **P2** | Berechtigungsänderungen (P2), Löschungen (P3) und Exporte (P4) protokollieren | mittel | Frage 1 |
| **P2** | Strukturiertes Logging (JSON, zentrale Pipeline, Level) einführen | mittel | Frage 3 |
| **P3** | Automatisiertes Alerting für die Trigger aus Abschnitt 5.2a | mittel | E |
| **P3** | Auswertungsoberfläche: serverseitige Filter/Pagination statt 500er-Limit, Zeitraumexport | mittel | E |
| **P3** | Planrelevante *Änderungen* (P5) auditieren — bisher nur Löschungen | mittel | Frage 1 |
| **P3** | Zugriff auf Logs selbst protokollieren | klein | Frage 2 |
| **P3** | Regelmäßige Sichtungsprozesse etablieren (wöchentlich/monatlich/quartalsweise) | organisatorisch | Frage 3 |
| **P3** | Lösch-/Aufbewahrungsnachweis (P8) implementieren | klein | Frage 4 |
| **P3** | Betriebsvereinbarung/BetrVG-Abstimmung zur beschäftigtenbezogenen Protokollierung | organisatorisch | Rechtsgrundlage |

---

## 8. Offene Punkte und Annahmen

| # | Punkt | Status |
|---|---|---|
| 1 | **Reverse-Proxy-Logging (L4)** — Umfang, Aufbewahrung und Zugriff sind nicht im Repo konfiguriert und konnten nicht verifiziert werden. Beim Betrieb (Caddy/Coolify) zu erfassen. | **TODO** |
| 2 | **MySQL-Server-Logs** (`general_log`, `slow_query_log`, `log_error`) — nicht im Repo konfiguriert; Serverkonfiguration prüfen. | **TODO** |
| 3 | **Ticket-System (L6)** — `src/lib/ticketService.ts` übermittelt bis zu 50 Konsolen-Logs plus Nutzerkontext (`src/main.tsx:16` aktiviert die Erfassung; der Dialog ist über `src/Layout.tsx:448` erreichbar). Zieladresse kommt aus `VITE_TICKET_SYSTEM_URL` (Default `http://localhost:8010`). **Empfänger, Auftragsverarbeitungsvertrag und Aufbewahrung sind zu klären** (`docs/datenschutz/ist_dokumentation.md` führt dies bereits als „TODO: prüfen"). Der Kommentar `@unused` im Modulkopf ist **veraltet** — der Dienst wird verwendet. | **TODO** |
| 4 | **Aufbewahrungsfristen** in Abschnitt 6.2 sind Vorschläge. Finale Festlegung durch DSB und Personalabteilung. | **offen** |
| 5 | **Region/Standort** der Container-Logs ist der lokale Klinikserver (vgl. `ist_dokumentation.md` Abschnitt 1.3); eine Cloud-Übertragung findet nicht statt. Die Retention ist dennoch nicht konfiguriert. | bestätigt / Maßnahme offen |
| 6 | **Zeitsynchronisation (NTP)** des Servers ist Voraussetzung für verwertbare Log-Zeitstempel; Betriebszustand prüfen. | **TODO** |
| 7 | Die frühere KI-gestützte AutoFill-Funktion (LLM-Datenübertragung) wurde entfernt — für die Protokollierung ist kein KI-Datenabfluss mehr relevant (vgl. `checkliste_ist_dokumentation.md`). | ✅ erledigt |

---

## 9. Verwandte Dokumente

- `docs/datenschutz/ist_dokumentation.md` — IST-Aufnahme (Abschnitte 7 „Protokollierung", 8 „Betroffenenrechte", Risikoliste)
- `docs/datenschutz/vorlaeufiges_loeschkonzept.md` — Aufbewahrungs- und Löschfristen
- `docs/datenschutz/checkliste_ist_dokumentation.md` — Abgleichpunkte und offene Maßnahmen
- `docs/SECURITY_REVIEW_SYSTEM.md` — technische Sicherheitsbewertung
