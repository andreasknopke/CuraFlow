# Vorläufiges Löschkonzept — CuraFlow

> **Status:** Entwurf (vorläufig) · **Stand:** 2026-08-07
> **Zweck:** DSGVO-konformes Lösch- und Aufbewahrungskonzept für die Dienstplanungs- und Personalverwaltungssoftware CuraFlow im Klinikum Südstadt Rostock.
> **Grundlage:** Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung), Art. 17 DSGVO (Recht auf Löschung), § 26 BDSG (Beschäftigtendaten), Art. 9 DSGVO / § 22 BDSG (Gesundheitsdaten), §§ 195 ff. BGB (Verjährung), GoBD/steuerliche Aufbewahrungspflichten.
> **Hinweis:** Dies ist ein **vorläufiger Entwurf** zur fachlichen Abstimmung. Die abschließende rechtliche Freigabe (insb. konkrete Fristen, Verjährungssachverhalte, Betriebsvereinbarungen) erfolgt durch **den/die Datenschutzbeauftragte und die Personalabteilung**.

---

## 1. Grundsätze

1. **Datenminimierung (Art. 5 Abs. 1 lit. c DSGVO):** Es werden nur die Daten gespeichert, die für die Dienstplanung und Personalverwaltung erforderlich sind.
2. **Speicherbegrenzung (Art. 5 Abs. 1 lit. e DSGVO):** Personenbezogene Daten werden gelöscht oder anonymisiert, sobald der Zweck entfällt und keine gesetzliche Aufbewahrungspflicht besteht.
3. **Vorrang gesetzlicher Fristen:** Die DSGVO-Löschung tritt **hinter** gesetzlichen Aufbewahrungspflichten zurück (z. B. Lohn-/Steuerunterlagen, Arbeitsverträge, Arbeitszeitnachweise). Kein „sofortiges Löschen auf Wunsch", wenn eine gesetzliche Frist besteht.
4. **Gesundheitsdaten (Art. 9 DSGVO):** Abwesenheits-/Krankheitsdaten werden strenger behandelt; Zugriff nur für Berechtigte (siehe IST-Doku Abschnitt 5).
5. **Nachvollziehbarkeit:** Löschungen werden im Audit-Log (`SystemLog`) protokolliert (wer, wann, was, Umfang).
6. **Ausnahme „Archiv":** Daten, die für die Nachweisführung (z. B. Tarif-, Schicht- und Abwesenheitsnachweise) erforderlich sind, werden nach Ablauf der gesetzlichen Fristen **anonymisiert** statt gelöscht, wenn ein verbleibender Zweck (Statistik, Schichtverteilung) besteht.

---

## 2. Aufbewahrungsfristen (Best Practices Krankenhaus/Deutschland)

> Die Fristen sind **Orientierungswerte** und an die gesetzlichen Vorgaben (BGB, StGB, AO, ArbZG, TV-L/Manteltarif, GoBD) angelehnt. **Finale Festlegung durch DSB/Personalabteilung.**

| Datenkategorie | Tabellen (IST) | Aufbewahrungsfrist (Entwurf) | Rechtsgrundlage/Begründung |
|---|---|---|---|
| **Arbeitsvertrag & Personalakte (Stammdaten)** | `Employee`, `EmployeeTenantAssignment`, `EmployeeVacationYear`, `TimeAccount`, `PayScaleTariff/Group`-Zuordnung | **10 Jahre nach Austritt** (Vertragsunterlagen; § 195 BGB Verjährung + § 147 AO) | Arbeitsrechtliche Ansprüche (Lohn, Urlaub, Zeugnis) verjähren nach bis zu 3 Jahren; steuerliche Aufbewahrung bis 10 Jahre. Bei laufendem Beschäftigungsverhältnis: solange erforderlich. |
| **Dienstplan-/Schichtdaten** | `ShiftEntry` | **2–3 Jahre** (nach Ablauf des Planungszeitraums); danach **Anonymisierung** (Bezug zur Person entfernen) | Arbeitszeitgesetz (ArbZG § 16: Nachweispflicht mind. 2 Jahre); TV-L/Manteltarife oft 3 Jahre. Anonymisierte Daten (Besetzung/Position ohne Person) können länger für Statistik bleiben. |
| **Abwesenheiten (Krankheit, Urlaub, Mutterschutz, Elternzeit)** ⚠️ Art. 9 | `CentralAbsenceEntry`, `AbsenceRequest`, `StaffingPlanEntry` (Statuscodes), `note`-`[TISO:CODE]`-Felder | **3 Jahre** (nach Ablauf); danach **Löschung der Detailfelder** (`note`/`[TISO:CODE]`-Vermerke, Statuscodes KO/MS/BV) — nur aggregierter Abwesenheitstyp („Urlaub", „Krank") darf ggf. verbleiben | § 22 BDSG / Art. 9 Abs. 2 lit. b DSGVO: Gesundheitsdaten nur so lange wie nötig. Entgeltfortzahlung (EFZG § 7) und Lohnfortzahlungsansprüche: 3 Jahre Verjährung. **Krankheitsdetails sind nach Zweckwegfall zu löschen.** |
| **Dienstwünsche** | `WishRequest`, `CentralWishRequest` | **1 Jahr nach dem Planungsjahr** (Verteilung/Erfüllungsquote); `reason`/`comment`-Freitextfelder **früher, sobald nicht mehr nötig** | Zweck ist die Wunschberücksichtigung im jeweiligen Planungszyklus; danach kein Aufbewahrungsbedarf (ggf. anonymisierte Statistik). |
| **Qualifikationen & Zertifikate** ⚠️ | `DoctorQualification`, `QualificationCertificate` (inkl. `file_data`-Scans) | **Solange Beschäftigung + bis zu 10 Jahre nach Austritt** (Nachweispflicht beruflicher Qualifikationen); **Zertifikatsscans (Gesundheitszeugnisse) nur so lange wie rechtlich nötig, sonst löschen** | Berufsrechtliche Nachweispflichten (z. B. Strahlenschutz, Fachkunde) über das Beschäftigungsende hinaus; Art. 9 bei Gesundheitszeugnissen. |
| **Zeitkonto / Salden** | `TimeAccount` | **10 Jahre nach Austritt** (Lohn-/Zeitnachweise, § 147 AO) | Vergütungsansprüche und deren Durchsetzung. |
| **Kontaktdaten (E-Mail, Telefon)** | `Employee.email/phone`, `Doctor.email/phone/google_email` | **Mit der Personalakte (10 Jahre)** bzw. Löschung bei Zweckwegfall (z. B. Kalender-E-Mail bei Austritt) | Teil der Personalakte; nach Austritt kein Kommunikationsbedarf mehr → frühzeitige Löschung empfohlen. |
| **Benutzerkonten (Login)** | `app_users`, `db_tokens` | **Benutzerkonto: 6 Monate nach Ausscheiden** (Deaktivierung sofort, Löschung nach Ablauf der Einspruchsfrist); **db_tokens**: solange Mandant aktiv | Konto-Existenz nur so lange wie Zugriff nötig; Berechtigungen bei Austritt sofort entziehen. |
| **Audit-/Systemlog** | `SystemLog` | **2 Jahre** (laufende Sicherheits-/DSGVO-Nachweise); **Details (`details`-JSON mit Namen/E-Mails) nach 6 Monaten anonymisieren** | Protokollierungszweck; Verhältnismäßigkeit: Langfristige Speicherung personenbezogener Log-Details ist unverhältnismäßig. |
| **Tokens (E-Mail-Verifikation, Erinnerungen)** | `EmailVerification`, `WishReminderAck`, `CoWorkInvite` | **Sofort nach Zweck** (verifiziert/abgelaufen/erledigt); spätestens **30 Tage** | Reine Token-Tabellen ohne Aufbewahrungsbedarf nach Zweckerfüllung. |
| **Statistik-Caches (PPUGV/PPBV)** | `ppugv_daily_cache`, `ppbv_daily_cache` | **2 Jahre** (aggregiert, keine PB → geringes Risiko) | Aggregierte Stationskennzahlen; kein Personenbezug. |
| **Demo-/Testdaten** | `DemoSetting`, Seed-Daten | **Sofort bei Ende der Demo** | Kein Zweck nach der Demo. |
| **Backup (DB + Server)** | (extern, Krankenhaus) | **Wiederherstellbarkeit ≥ 30 Tage**; Backups nach Ablauf der Quelle automatisch mitlöschen | Backup dient der Wiederherstellung; personenbezogene Daten in Backups folgen den Fristen der Quelldaten (max. 30 Tage über die Quelldatenfrist hinaus). |

---

## 3. Löschverfahren (IST → Soll)

### 3.1 IST-Zustand (aus der IST-Dokumentation)

- Hard-Delete: `app_users` (User), `Doctor` — **kein** Cascading auf abhängige Tabellen (`CoWorkInvite`, `EmailVerification` bleiben)
- Soft-Delete: `is_active = 0` (Employee, Doctor, User) — **kein** automatisches Löschen
- **Keine Lösch-Cronjobs**; `SystemLog`, `EmailVerification`, `WishReminderAck`, `CoWorkInvite` werden **nie bereinigt**
- Kein Self-Service-Löschen für Betroffene

### 3.2 Soll-Verfahren (Empfehlung)

**1. Automatisierte Bereinigungs-Jobs (Cron, z. B. monatlich):**
- `EmailVerification` / `WishReminderAck` / `CoWorkInvite`: Löschung abgelaufener/erledigter Einträge nach 30 Tagen
- `SystemLog`: Anonymisierung der `details` nach 6 Monaten, Löschung nach 2 Jahren
- Abwesenheiten: Löschung der Art.-9-Detailfelder (`note`/`[TISO:CODE]`) nach 3 Jahren, Eintrag ggf. auf aggregierten Typ reduziert

**2. Prozess „Mitarbeiteraustritt":**
- Sofort: Deaktivierung des Benutzerkontos (`is_active = 0`), Entzug von Berechtigungen
- Nach 6 Monaten: Löschung des Benutzerkontos (`app_users`), Entfernung des Konto-Bezugs
- Nach 10 Jahren: Löschung/Anonymisierung der Personalakte (oder gemäß finaler Frist)

**3. Betroffenenanfragen (Art. 17):**
- Löschung wird **protokolliert** (wer, wann, welche Daten)
- Bei gesetzlicher Aufbewahrungspflicht: **Sperrung** statt Löschung (Daten werden markiert und nur noch für die Aufbewahrung verwendet)
- Hinweis an den Betroffenen über den Umfang

**4. Anonymisierung als Alternative:**
- Wenn Daten (z. B. Schichtbesetzung) für Statistik/Planung weiter benötigt werden, wird der **Personenbezug entfernt** (doctor_id/employee_id durch Pseudonym ersetzen oder verwerfen), statt zu löschen.

---

## 4. Verantwortlichkeiten

| Rolle | Aufgabe |
|---|---|
| **Datenschutzbeauftragte/-r** | Freigabe der Fristen, Prüfung der Löschroutinen, Bearbeitung von Betroffenenanfragen |
| **Personalabteilung** | Festlegung der Austrittsprozesse, Freigabe der Personalakten-Fristen, Betriebsvereinbarungen |
| **IT/Administration** | Betrieb der Lösch-Cronjobs, Backup-Handling, Umsetzung der technischen Löschroutinen |
| **Klinikleitung** | Entscheidung über Fristen im Rahmen der tariflichen/gesetzlichen Vorgaben |

---

## 5. Umsetzungsstatus (offene Aufgaben)

| # | Aufgabe | Status |
|---|---|---|
| 1 | Fristen durch DSB/Personalabteilung final freigeben | ☐ offen |
| 2 | Lösch-Cronjobs implementieren (EmailVerification, WishReminderAck, CoWorkInvite, SystemLog) | ☐ offen |
| 3 | Austrittsprozess automatisieren (Deaktivierung → Löschung) | ☐ offen |
| 4 | Anonymisierungsroutinen für Schicht-/Abwesenheitsdaten implementieren | ☐ offen |
| 5 | Self-Service-Löschung (Art. 17) für Betroffene prüfen/umsetzen | ☐ offen |
| 6 | Backup-Löschung/-Rotation mit den externen Fristen abgleichen | ☐ offen |
| 7 | Löschroutinen testen + dokumentieren | ☐ offen |

---

## 6. Quellen / Referenzen

- IST-Dokumentation: `docs/datenschutz/ist_dokumentation.md` (Datenkatalog, Abschnitte 6.2/6.3, Risiken 1–2)
- Checkliste: `docs/datenschutz/checkliste_ist_dokumentation.md`
- Rechtlicher Rahmen: DSGVO (Art. 5, 9, 17), BDSG (§ 22, § 26), BGB (§ 195), AO (§ 147), ArbZG (§ 16)
