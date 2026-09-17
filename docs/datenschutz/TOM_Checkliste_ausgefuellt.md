# TOM-Checkliste — ausgefüllt (CuraFlow)

> **Stand:** 2026-09-17 · **Kontext:** CuraFlow verarbeitet ausschließlich **Beschäftigtendaten** (keine Patientendaten).
>
> **Legende:**
> - ✅ = im Code / in der Dokumentation verifiziert
> - ⚠️ = teilweise / mit Einschränkung
> - ❌ = nicht umgesetzt / offen
> - 🔶 = organisatorische/physische Angabe des Krankenhauses erforderlich
> - ➖ = nicht anwendbar (N/A) für CuraFlow
>
> Einzelheiten und Quellen: `docs/datenschutz/TOM.md`, `ist_dokumentation.md`, `protokollierungskonzept.md`, `SECURITY_REVIEW_SYSTEM.md`.

---

## 1. Pseudonymisierung

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Trennung von Patienten-Kontaktdaten und Behandlungsdaten/Befunden | ➖ | CuraFlow verarbeitet **keine Patientendaten** |
| Verwendung von Personal-/Kunden-/Patienten-Kennziffern statt Namen | ⚠️ | **In der Protokollierung ja** (SystemLog nutzt `app_users.id`, `doctor_id`). In den Fachdaten selbst (`Doctor.name`, `Employee`) werden Klarnamen gespeichert. |
| Festlegung der durch Pseudonymisierung zu ersetzenden identifizierenden Daten | ⚠️ | Implizit im Protokollierungskonzept (Abschnitt 3.3) umgesetzt, aber nicht als separates Pseudonymisierungskonzept dokumentiert |
| Schutz der Zuordnungstabellen bzw. geheimen Parameter gegen unbefugten Zugriff/Nutzung | ✅ | Es gibt **keine** Zuordnungstabelle (Auflösung erfolgt on-the-fly, nur Super-Admins). Geheime Parameter: `db_tokens` AES-256-GCM (Key = SHA-256(`JWT_SECRET`)). |
| sonstiges | — | — |

---

## 2. Vertraulichkeit

### a) Zutritts-, Zugangs-, Speicher- und Datenträgerkontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Schriftliche Zutrittsregelungen zu DV-Räumen | 🔶 | Angabe Krankenhaus-IT |
| Personalsicherheit (Verpflichtung, Sensibilisierung, Training, Aufgabentrennung) | 🔶 | Onboarding-Schulung bestätigt; Aufgabentrennung Krankenhaus |
| Alarmanlage | 🔶 | — |
| Automatisches Zutrittskontrollsystem, Ausweisleser | 🔶 | — |
| Türsicherung (elektrischer Türöffner, Zahlenschloss) | 🔶 | — |
| Schlüsselregelung | 🔶 | — |
| Sicherheitsschlösser | 🔶 | — |
| Aufbewahrung in verschlossenen Schränken | ➖ | Keine physischen Datenträger (Server-Betrieb) |
| Besucher ohne Begleitung | 🔶 | — |
| Chipkarten-/Transponder-Schließsystem | 🔶 | — |
| Manuelles Schließsystem | 🔶 | — |
| Schranken/Vereinzelungsanlagen | 🔶 | — |
| Pförtner (Infotheke) | 🔶 | — |
| Empfang mit Anmeldung | 🔶 | — |
| Sorgfältige Auswahl Wachpersonal | 🔶 | — |
| Sorgfältige Auswahl Reinigungspersonal | 🔶 | — |
| Lichtschranke/Bewegungsmelder | 🔶 | — |
| Feuerfeste Türen | 🔶 | — |
| Absicherung von Gebäudeschächten | 🔶 | — |
| Fenstervergitterung | 🔶 | — |
| Videoüberwachung der Zugänge | 🔶 | — |
| Durchführung interner Audits | 🔶 | — |
| sonstiges | — | — |

### b) Zugangs- und Benutzerkontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Zugang über Zugangsberechtigung, Berechtigungskonzept liegt vor | ✅ | Rollen (`admin`/`user`/`readonly`) + 13 Permission-Keys + Super-Admin-Allowlist (`permissions.ts`) |
| Mitarbeiter angewiesen, IT-Systeme bei Verlassen zu sperren | 🔶 | organisatorisch |
| Chipkarte mit PIN/Passwort | ➖ | Kein Chipkarten-/Windows-Login; Zugang via Web-App |
| Authentifikation mit Benutzername/Passwort | ✅ | E-Mail + Passwort, bcrypt Cost 12 |
| Einsatz von VPN-Technologie | 🔶 | Krankenhaus-Netz |
| Verschlüsselung von Smartphone-Inhalten | ❌ | CuraFlow ist PWA; kein Gerätemanagement im Scope |
| Verschlüsselung von mobilen Datenträgern | ➖ | Keine mobilen Datenträger |
| sonstiges | ⚠️ | **2FA optional** (TOTP + E-Mail), nicht verpflichtend |

### c) Zugriffskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Schriftliches Berechtigungskonzept | ⚠️ | Im Code verifiziert (`permissions.ts`), aber kein separates formelles Dokument (jetzt in `TOM.md` Abschnitt 3 festgehalten) |
| Zuordnung von Benutzerrechten/Benutzerprofilen | ✅ | Benutzerverwaltung + Permission-Dialog |
| Verwaltung der Rechte durch System-Administrator | ✅ | Admin-Bereich, `requirePermission` |
| Anzahl der Administratoren auf das Notwendigste reduziert | ⚠️ | Super-Admin-Kreis via `SUPER_ADMINS_EMAILS` begrenzt; normale Admins über Rollenzuweisung |
| Gesicherte Nutzung von USB-Schnittstellen | ➖ | Web-App, kein USB-Zugriff |
| Automatische Sperrung des Arbeitsplatzes | ✅ | Auto-Logoff nach Inaktivität (`useIdleTimeout`, Default 15 min, konfigurierbar via `VITE_IDLE_TIMEOUT_MINUTES`) |
| Protokollierung von Zugriffen (Eingabe, Änderung, Löschung) | ✅ | SystemLog P1–P6 (Login, Berechtigungen, Löschung, Export, Plan, Admin). ⚠️ Schicht-Änderungen (Drag&Drop) werden nicht protokolliert |
| Protokolle werden ausgewertet, zeitlicher Abstand | ⚠️ | Auswertung manuell über Log-Fenster; **kein** definierter Prüf-Rhythmus |
| Akten-/Datenträgervernichter (DIN 66399) | ➖ | Keine physischen Datenträger |
| Verschlüsselung von Datenträgern | ❌ | **Keine** Verschlüsselung at Rest |
| Sichere Aufbewahrung von Datenträgern | ➖ | — |
| Ordnungsgemäße Vernichtung von Datenträgern | ➖ | — |
| Löschungskonzept für Daten | ⚠️ | Vorhanden, aber **noch vorläufig** (`vorlaeufiges_loeschkonzept.md`); kein Lösch-Cronjob |
| Protokollierung der Vernichtung | ✅ | P3 (Löschung personenbezogener Daten) |
| sonstiges | ⚠️ | ⚠️ `SystemLog` über DB-Proxy für alle angemeldeten Nutzer lesbar (offene Lücke) |

### d) Transport- und Übertragungskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Standleitungen bzw. VPN-Tunnel | 🔶 | Krankenhaus-Netz |
| Firewall | 🔶 | Krankenhaus-Netz |
| Weitergabe anonymisiert/pseudonymisiert bzw. verschlüsselt | ✅ | TLS (Proxy) + `db_tokens` AES-256-GCM |
| E-Mail-Verschlüsselung | ⚠️ | Transport via Brevo-API (HTTPS) bzw. SMTP; **keine** End-to-End-/Inhaltsverschlüsselung |
| Dokumentation der Empfänger/Löschfristen | ⚠️ | Empfänger in `ist_dokumentation.md` 4.2 dokumentiert; AVV fehlen |
| Protokollierung von Übermittlungen | ⚠️ | Exporte (P4) protokolliert; E-Mail-Übermittlung nicht |
| Übersicht Datenträger, Aus- und Eingang | ➖ | — |
| Sorgfältige Auswahl Transportpersonal/Fahrzeuge | ➖ | — |
| Sicherung von Datenträgertransporten | ➖ | — |
| sonstiges | — | — |

### e) Auftragskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Vorhandene Vereinbarungen zur Auftragsverarbeitung | ⚠️ | AVV nach Art. 28 liegt als **Vorlage** vor (`AVV_KSR ab 29.08.2025_.docx`); Pflichtfelder (Gegenstand, Datenkategorien, Subunternehmer wie Brevo) noch auszufüllen |
| Kontrolle der Vertragsausführung | ⚠️ | AVV regelt Kontrollrechte (Art. 28 Abs. 3 lit. h), Ausführung noch offen |
| Sicherstellung der Vernichtung nach Auftragsende | ⚠️ | im AVV geregelt (Art. 28 Abs. 3 lit. g), noch nicht nachgewiesen |
| Regelung zu Wartungen (speziell Fernwartung) | 🔶 | Zu klären (OWC als Dienstleister) |
| sonstiges | — | — |

---

## 3. Integrität

### a) Eingabekontrolle / Verarbeitungskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Nachvollziehbarkeit von Eingabe/Änderung/Löschung durch individuelle Benutzernamen | ✅ | Akteure über `app_users.id` (nicht Gruppen) |
| Aufbewahrung von Formularen | ➖ | Digitale Erfassung |
| Protokollauswertungsroutinen/-systeme | ✅ | Log-Fenster + ID-Auflösung (Super-Admin) |
| Aufbewahrungs-/Löschfrist für Protokolle | ❌ | Fristen im vorläufigen Löschkonzept, aber **kein** Bereinigungs-Cronjob |
| sonstiges | — | — |

### b) Dokumentationskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Führung eines Verarbeitungsverzeichnisses | ⚠️ | **Entwurf** in `ist_dokumentation.md` (Art. 30) |
| Dokumentation der eingesetzten IT-Systeme und Systemkonfiguration | ✅ | `ist_dokumentation.md`, `TOM.md`, `SECURITY_REVIEW_*` |
| Zulässigkeit eines Datentransfers in Drittländer | ✅ | Keine Drittland-Übermittlung (Jitsi entfernt; Brevo = EU/Frankreich) |
| sonstiges | — | — |

---

## 4. Verfügbarkeitskontrolle

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Unterbrechungsfreie Stromversorgung (USV) | 🔶 | Krankenhaus |
| Überspannungsschutz | 🔶 | — |
| Schutz gegen Umwelteinflüsse | 🔶 | — |
| Überwachung Temperatur/Feuchtigkeit | 🔶 | — |
| Feuer- und Rauchmeldeanlagen | 🔶 | — |
| Alarmmeldung bei unberechtigtem Zutritt | 🔶 | — |
| Testen von Datenwiederherstellung | ❌ | Restore-Test unklar / nicht dokumentiert |
| Klimaanlage in Serverräumen | 🔶 | — |
| Schutzsteckdosenleisten | 🔶 | — |
| Feuerlöschgeräte | 🔶 | — |
| Backups (Rhythmus, Medium, Aufbewahrungszeit, -ort) | ⚠️ | Täglich (MySQL + Coolify-Spiegelung); **Aufbewahrungszeit/-ort nicht dokumentiert** |
| Aufbewahrung an ausgelagertem Ort | 🔶 | unklar |
| Virenschutzsystem | 🔶 | nicht verifiziert |
| Spiegelung von Festplatten (RAID) | 🔶 | — |
| Konzept für Katastrophenfall | ❌ | nicht vorhanden |
| sonstiges | — | — |

---

## 5. Trennungsgebot

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Physikalisch getrennte Speicherung | ⚠️ | Master- und Tenant-DBs getrennt, aber auf gemeinsamer Infrastruktur |
| Versehen der Datensätze mit Zweckattributen | ⚠️ | Teilweise (z. B. `source_tenant_id`) |
| Logische Mandantentrennung (softwareseitig) | ✅ | Eine Tenant-DB pro Mandant + server-seitige Mandantenprüfung (`allowed_tenants`) |
| Trennung von Produktiv- und Testsystem | ✅ | Separate Compose-Stacks |
| Festlegung Technologie von Datenbankrechten | ✅ | Parameterisierte Queries, `db_tokens`, Permission-Gates |
| Trennung von Daten verschiedener Auftraggeber | ✅ | Tenant-DBs |
| sonstiges | — | — |

---

## 6. Verfahren zur regelmäßigen Überprüfung, Bewertung und Evaluierung

| Maßnahme | Status | Anmerkung |
| --- | --- | --- |
| Anfertigung von Sicherheitskopien | ✅ | Täglich |
| Schutz vor äußeren Einflüssen (Schadsoftware, Sabotage) | ⚠️ | TLS/Rate-Limit/Helmet vorhanden; kein AV-/IDS nachgewiesen |
| Umsetzung von Reparaturstrategien und Ausweichprozessen | ❌ | nicht definiert |
| Vertretungsregelungen für abwesende Mitarbeiter | 🔶 | Krankenhaus |
| sonstiges | ❌ | **Keine** periodische Rechte-/TOM-Überprüfung, **kein** NTP-Nachweis |

---

## Zusammenfassung: was das Krankenhaus noch klären/beantworten muss

**🔶 Infrastruktur & Organisation (Krankenhaus-IT):** alle Zutrittskontroll-Punkte (Schlüssel, Alarmanlage, Pförtner, Video, Audits), USV/Feuer/Klima, RAID, ausgelagerte Backups, Virenschutz, VPN/Firewall, Vertretungsregelungen, Fernwartung.

**❌ Rechtlich dringend (CuraFlow-seitig offen):**
1. **Kein Lösch-Cronjob** / keine Bereinigung (`SystemLog`, `EmailVerification`, `WishReminderAck`) — Art. 17
2. **Kein Auskunfts-/Export-Endpunkt** — Art. 15
3. **`SystemLog` für alle angemeldeten Nutzer lesbar** (DB-Proxy-Lesesperre fehlt)

**⚠️ Teilweise / Empfehlung:** AVV-Vorlage ausfüllen + Subunternehmer benennen, 2FA verpflichtend, Verschlüsselung at Rest, Backup-Retention + Restore-Test, Betriebsvereinbarung (§ 87 Abs. 1 Nr. 6 BetrVG), Datenschutz-Folgenabschätzung (Art. 35) prüfen, NTP, periodische Rechte-Prüfung.
