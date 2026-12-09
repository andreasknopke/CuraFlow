# CuraFlow

Webbasiertes Dienstplanungs- und Personalverwaltungssystem für Krankenhäuser und Kliniken


## Projektbeschreibung

CuraFlow ist eine moderne Webanwendung zur digitalen Verwaltung von Dienstplänen, Urlaubsplanung und Personalressourcen in Krankenhäusern und Kliniken. Entwickelt für radiologische Abteilungen, lässt sich das System flexibel an andere Fachabteilungen anpassen und bietet eine intuitive Oberfläche für Schichtdienste, Bereitschaftsdienste und Rotationen mit rollenbasierter Zugriffssteuerung.


## Architekturüberblick

CuraFlow besteht aus zwei Hauptkomponenten:

**Frontend:** React-basierte Single-Page-Application (Vite, Radix UI, Tailwind CSS) — responsiv für Desktop und Mobilgeräte.

**Backend:** Node.js/Express-Server mit REST-API, JWT-Authentifizierung und MySQL; Multi-Tenant-Betrieb über eine zentrale Master-Datenbank plus einer Datenbank pro Mandant.

```
Frontend (React SPA, läuft im Browser)
   |  JWT-Authentifizierung
   v
Backend (Node.js/Express-Server, läuft im Krankenhaus)
   v
Datenbank (MySQL, Server im Krankenhaus)
```


## Technische Komponenten

### Technologie-Stack

**Frontend:**
- React 18 mit Vite
- TanStack Query für Datenverwaltung
- Tailwind CSS für Styling
- Radix UI für Basiskomponenten
- date-fns für Datumsberechnungen
- Recharts für Diagramme

**Backend:**
- Node.js mit Express
- MySQL mit mysql2-Treiber
- JWT für Authentifizierung
- bcrypt für Passwort-Hashing
- Helmet für HTTP-Security-Header
- express-rate-limit für Anfragebegrenzung

### Technische Voraussetzungen

**Server:**
- Node.js Version 18 oder höher
- MySQL Version 8.0 oder höher
- Mindestens 1 GB RAM für den Anwendungsserver
- Netzwerkzugriff für HTTPS-Verbindungen

**Client:**
- Moderner Webbrowser (Chrome, Firefox, Edge, Safari in aktueller Version)
- JavaScript muss aktiviert sein
- Bildschirmauflösung von mindestens 1024×768 Pixeln empfohlen


## Hauptfeatures

Dienstplanverwaltung (Schedule):
Visuelle Planung von Diensten, Abwesenheiten und Arbeitsbereichen per Drag-and-Drop in Wochen- oder Tagesansicht.

Automatische Dienstplanfüllung (AutoFill):
Erzeugt deterministisch und rein regelbasiert (ohne KI) Vorschläge für offene Positionen, die erst nach Freigabe durch den Planer übernommen werden.


Kostenfunktion:
Bewertet alle Planungsdimensionen (Qualifikation, Fairness, Dienstwünsche, Limits u. a.) über eine einheitliche, konfigurierbare Kostenfunktion.

Preview-Modus:
Zeigt AutoFill-Vorschläge als Vorschau mit Fairness-Badge; sie können vor der Übernahme verschoben oder verworfen werden.

Qualifikationssystem:
Vierstufiges Qualifikationssystem (Pflicht, Sollte, Sollte nicht, Ausschluss) für Arbeitsplätze und Mitarbeiter mit Editor und Prüfung bei manueller sowie automatischer Einteilung.

Mitarbeiterverwaltung (Staff):
Verwaltung aller Ärzte und Mitarbeiter mit Stammdaten, Rollen, Qualifikationen und Einschränkungen.

Tisoware-Import und zentrale Mitarbeiterverknüpfung:
Beim Anlegen eines Teammitglieds können Stammdaten (Name, E-Mail, Soll-Stunden, Funktion) aus der zentralen Mitarbeiterverwaltung (Tisoware-/Stammdaten-Import) übernommen und nach Kostenstelle gefiltert werden.

Tisoware-Abwesenheitsimport:
Importiert Abwesenheiten (Krank, Urlaub, Dienstreise, Frei u. a.) aus Tisoware in die zentrale Abwesenheitsverwaltung — Zuordnung über Personalnummer, automatische Konfliktauflösung, nächtlicher Import (deaktivierbar).

Team-Rollen und Berechtigungen:
Rollen sind mit Priorität und granularen Berechtigungen (Vordergrund-/Hintergrunddienst, Statistik-Ausschluss, Facharzt-Rolle) frei konfigurierbar.

Verfügbarkeitsrelevanz (Affects Availability):
Pro Arbeitsplatz konfigurierbar, ob eine Einteilung die weitere Verfügbarkeit eines Mitarbeiters blockiert (z. B. für Konsile).

Stellenplan (Staffing Plan):
Erfasst den Beschäftigungsumfang (VK-Anteil) je Mitarbeiter und Monat für die automatische Verfügbarkeitsberechnung.

Rotations- und Trainingsplanung:
Jahresübersicht zur Planung von Ausbildungsrotationen (z. B. CT, MRT), die mit Konflikterkennung in den Dienstplan übernommen werden können.

Urlaubsplanung (Vacation):
Jahresübersicht mit Urlaubstagen, Schulferien und Feiertagen sowie automatischer Konfliktprüfung gegen den Dienstplan.

Dienstwunsch-System (WishList):
Mitarbeiter wünschen Dienste oder dienstfreie Tage; genehmigte Kein-Dienst-Wünsche wirken als harte Ausschlüsse, inklusive Erinnerungs- und Genehmigungsworkflow.

Arbeitszeit-Prozentsatz:
Pro Arbeitsplatz konfigurierbarer Arbeitszeit-Prozentsatz (z. B. 70 % für Rufbereitschaft) für die FTE-gewichtete Fairness.

Zeitfenster-System (Timeslots):
Zeitfenster pro Arbeitsplatz ermöglichen Teilbesetzungen (z. B. Schichtwechsel); Einträge ohne Timeslot gelten als ganztägig.

Statistiken (Statistics):
Auswertungen zu Diensten, Rotationen, Abwesenheiten und Wunscherfüllung mit Diagrammen und Export.

Administration (Admin):
Zentrale Verwaltungsoberfläche für Benutzer, Rollen, Datenbank-Wartung, Systemlog und Einstellungen.


## Rollen & Berechtigungen

### Systemrollen

| Rolle | Bedeutung |
| --- | --- |
| `admin` | Vollzugriff: verwaltet Benutzer, Mandanten, Mitarbeiter und den Dienstplan |
| `user` | Dienstplan lesen (inkl. aller Kollegen), eigene Wünsche und Anträge verwalten |
| `readonly` | Wie `user`, jedoch ohne Änderungsrechte |

### Granulare Berechtigungen

Berechtigungen können Administratoren granular zugewiesen werden:

| Berechtigung | Beschreibung |
| --- | --- |
| `can_manage_users` | Benutzer verwalten |
| `can_approve_absence` | Urlaubsanträge genehmigen |
| `can_manage_master_data` | Zentrale Stammdaten verwalten |
| `can_link_employees` | Mitarbeiter zentral/Mandant verknüpfen |
| `can_manage_groups` | Verbünde verwalten |
| `can_manage_workplace_links` | Arbeitsplatz-Verknüpfungen verwalten |
| `can_manage_shift_vacation` | Schichturlaub verwalten |
| `can_manage_system` | Systemverwaltung (z. B. Tisoware-Import) |
| `can_manage_cowork` | **DEPRECATED** – CoWork wurde abgeschaltet; Key bleibt nur für Altbestände erhalten |
| `can_approve_wishes` | Dienstwünsche genehmigen |
| `can_send_schedule_emails` | Dienstplan per E-Mail versenden |
| `can_assign_pool_shifts` | Springerpool-Dienste zuweisen |
| `can_edit_schedule` | Dienstplan bearbeiten |

### Sichtbarkeit von Funktionen

- Die Mitarbeiter-Seite („Team") einschließlich des Dialogs „Teammitglied hinzufügen" ist nur für Administratoren (Rolle `admin`) sichtbar.
- Das Verknüpfen eines Mitarbeiters (zentral/Mandant) erfordert die Berechtigung `can_link_employees`.
- Die zentrale Mitarbeiterverwaltung (Master-Daten) ist über `can_manage_master_data` geschützt.
- Alle Tisoware-Import-Funktionen erfordern die Berechtigung `can_manage_system`.


## Installationshinweise

### Lokale Installation

1. Repository klonen
2. Dependencies installieren: `npm install` im Hauptverzeichnis und im `server`-Verzeichnis
3. Umgebungsvariablen konfigurieren (siehe Abschnitt „Konfigurationshinweise")
4. MySQL-Datenbank einrichten und Migrationen ausführen
5. Frontend bauen: `npm run build`
6. Server starten: `npm start` im `server`-Verzeichnis

### Deployment mit Docker / Coolify

Die Anwendung wird mit Docker/Coolify auf einem lokalen Server im Krankenhaus betrieben; ein Dockerfile ist im Repository enthalten.

### Nutzung als Progressive Web App (PWA)

CuraFlow ist als Progressive Web App unter https://cf.coolify.kliniksued-rostock.de/ erreichbar und kann auf Desktop-PCs (Chrome) sowie Smartphones (Android/iOS) über das Browser-Menü als App installiert werden. Zugangsdaten vergibt der Administrator.


## Konfigurationshinweise

Die Anwendung wird über Umgebungsvariablen konfiguriert.

### Pflichtvariablen

| Variable | Beschreibung |
| --- | --- |
| `MYSQL_HOST` | Hostname des MySQL-Servers |
| `MYSQL_PORT` | Port des MySQL-Servers (Standard: 3306) |
| `MYSQL_USER` | Datenbankbenutzer |
| `MYSQL_PASSWORD` | Datenbankpasswort |
| `MYSQL_DATABASE` | Name der Datenbank |
| `JWT_SECRET` | Geheimer Schlüssel für die JWT-Signierung (mindestens 32 Zeichen) |
| `PORT` | Port für den Express-Server (Standard: 3000) |

### Optionale Variablen für erweiterte Funktionen

| Variable | Beschreibung |
| --- | --- |
| `ENCRYPTION_KEY` | Schlüssel für die Verschlüsselung von Mandanten-Datenbankzugangsdaten |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | Konfiguration für E-Mail-Versand (Verifizierung, Benachrichtigungen) |
| `VITE_JITSI_BASE_URL` | **DEPRECATED** – CoWork wurde abgeschaltet; wird nicht mehr ausgewertet |
| `TISOWARE_AUTO_IMPORT` | Nächtlichen Tisoware-Automatik-Import deaktivieren (`false`; Standard: aktiv). Pro Mandant zusätzlich unter Admin → Einstellungen abschaltbar, ohne den Import für alle Mandanten zu stoppen |
| `STAMMDAT_AUTO_IMPORT` | Nächtlichen Stammdaten-Automatik-Import deaktivieren (`false`; Standard: aktiv) – migriert automatisch nur eindeutige Treffer und neue Mitarbeitende, uneindeutige bleiben manuell |
| `CURAFLOW_MIGRATE_DEFAULT_PASSWORD` | Pflicht-Variable für Benutzer-Migrationen (mindestens 12 Zeichen) |


## API-Endpunkte (Überblick)

Alle Funktionen sind über eine dokumentierte REST-API erreichbar. Die API verwendet JSON als Datenaustauschformat; die Authentifizierung erfolgt über ein Bearer-Token im `Authorization`-Header.

| Bereich | Endpunkte (Auswahl) | Beschreibung |
| --- | --- | --- |
| Authentifizierung | `POST /api/auth/login` · `GET /api/auth/me` · `PATCH /api/auth/me` | Login, Benutzerprofil, Passwort ändern |
| Realtime | `GET /api/auth/events/stream` | SSE-Stream für Live-Planupdates |
| Dienstplan | `/api/schedule/*` | Dienstplaneinträge, Excel-/PDF-Export |
| Mitarbeiter | `GET /api/staff/doctors` · `/api/staff/availability/:doctorId/:year/:month` | Mitarbeitende, Verfügbarkeit, Stellenplan |
| Urlaub & Abwesenheiten | `/api/vacation/*` · `/api/absence-requests/*` | Urlaubsübersicht, Anträge |
| Stammdaten (Master) | `/api/master/employees` · `/api/master/tisoware/*` | Zentrale Mitarbeiterverwaltung, Tisoware-Import |
| Zertifikate | `/api/certificates/*` | Qualifikations-Zertifikate prüfen/hochladen |
| CoWork (abgeschaltet) | `/api/auth/cowork/*` · `/api/auth/jitsi-token` | **DEPRECATED** – antwortet mit `410 Gone` |
| Admin | `/api/admin/*` | Benutzerverwaltung, Systemlog, Datenbank-Wartung |
| Feiertage | `/api/holidays/*` | Feiertags- und Ferienberechnung |
| Generischer CRUD | `/api/db/*` | Tabellenzugriff für weitere Ressourcen |

Die vollständige Referenz mit Request-/Response-Beispielen findet sich in [docs/API.md](docs/API.md).


## Beispiel-Workflows

### Wochenplan automatisch füllen

1. Im Dienstplan eine Woche mit offenen Positionen öffnen.
2. AutoFill starten — die Engine erzeugt regelbasiert Vorschläge für alle offenen Positionen.
3. Vorschläge im Preview-Modus prüfen und bei Bedarf per Drag & Drop verschieben.
4. Vorschläge übernehmen oder verwerfen; übernommene Einträge werden in den Plan übernommen.

### Neues Teammitglied anlegen und mit zentralen Stammdaten verknüpfen

1. Als Admin die Seite „Team" öffnen und „Teammitglied hinzufügen" wählen.
2. „Mit zentralem Mitarbeiter verknüpfen" auswählen und den Mitarbeiter aus der zentralen Mitarbeiterverwaltung suchen (ggf. nach Kostenstelle filtern).
3. Name, E-Mail, Soll-Stunden und Funktion werden automatisch übernommen; fehlende Angaben ergänzen und speichern.

### Urlaub beantragen und genehmigen

1. Ein Mitarbeiter stellt über die Urlaubsplanung einen Urlaubsantrag.
2. Der Antrag erscheint bei den Administratoren zur Genehmigung (mit Konfliktprüfung gegen den Dienstplan).
3. Nach Genehmigung wird der Urlaub in den Dienstplan übernommen.

### Tisoware-Abwesenheiten importieren

1. Als Admin (mit `can_manage_system`) den Import über die Systemverwaltung starten.
2. Vorschau prüfen — Konflikte werden nach Prioritätsregeln automatisch aufgelöst.
3. Import bestätigen; zusätzlich läuft ein nächtlicher Automatik-Import (Standard: aktiv, 01:30 Uhr).

### Rotation für Assistenzärzte planen

1. Auf der Trainingsseite eine Rotation (z. B. CT, MRT, Sonographie) mit Zeitraum anlegen.
2. Die Rotation per Transfer-Dialog in den aktiven Dienstplan übernehmen — Konflikte werden automatisch erkannt.
3. Die AutoFill-Engine priorisiert Mitarbeiter mit aktiver Rotation für den jeweiligen Arbeitsplatz.


## Lizenz

Dieses Projekt steht unter der [MIT-Lizenz](LICENSE). Copyright (c) 2026 andreasknopke.


## Kontakt

**Klinikum Südstadt Rostock**
- Eigenbetrieb der Hanse- und Universitätsstadt Rostock
- Südring 81, 18059 Rostock
- Tel.: +49 (0)381 4401 -0

**Ansprechpartner Technik**
- Christian Knopke, christian.knopke@opnwork.de
- OWC Open Work Consulting GmbH, Göthestraße 28, 18209 Bad Doberan
- Handelsregister: HRB 283707 B, Amtsgericht Charlottenburg
- Umsatzsteuer-Identifikationsnummer: DE 463 870 054

Für Fragen zur Implementierung, Anpassung oder Integration kann der Entwickler kontaktiert werden.

Repository: https://github.com/andreasknopke/CuraFlow
