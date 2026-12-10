# Entwicklungsumgebung einrichten

## Voraussetzungen

| Tool | Mindestversion | Prüfen mit |
|---|---|---|
| Node.js | 18.x | `node --version` |
| npm | 9.x | `npm --version` |
| MySQL | 8.0 | `mysql --version` |
| Git | 2.x | `git --version` |

---

## 1. Repository klonen

```bash
git clone https://github.com/andreasknopke/CuraFlow.git
cd CuraFlow
```

---

## 2. MySQL-Datenbank einrichten

### Datenbank und Benutzer anlegen

```sql
CREATE DATABASE curaflow_dev CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'curaflow'@'localhost' IDENTIFIED BY 'your_password';
GRANT ALL PRIVILEGES ON curaflow_dev.* TO 'curaflow'@'localhost';
FLUSH PRIVILEGES;
```

### Schema initialisieren

CuraFlow erstellt Tabellen automatisch beim ersten Start (Auto-Migration in `server/index.js`). Alternativ können die SQL-Dateien aus `server/migrations/` manuell eingespielt werden:

```bash
# Basis-Schema (falls kein Auto-Migrate)
mysql -u curaflow -p curaflow_dev < server/migrations/004_create_workplace_timeslot_table.sql
mysql -u curaflow -p curaflow_dev < server/migrations/005_create_timeslot_template_table.sql
# ... weitere Migrations-Dateien in aufsteigender Reihenfolge
```

### Admin-Benutzer anlegen

```bash
cd server
node scripts/set-default-password.js
```

Oder direkt in MySQL:

```sql
INSERT INTO app_users (email, password_hash, role, full_name, is_active)
VALUES (
  'admin@example.com',
  '$2a$10$...bcrypt-hash...',  -- bcryptjs mit 10 rounds
  'admin',
  'System Administrator',
  1
);
```

---

## 3. Backend konfigurieren

```bash
cd server
cp .env.example .env   # Falls vorhanden, sonst manuell anlegen
```

`.env` für die lokale Entwicklung:

```env
# Datenbank
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=curaflow
MYSQL_PASSWORD=your_password
MYSQL_DATABASE=curaflow_dev

# Auth
JWT_SECRET=ein-sehr-langer-zufaelliger-string-min-32-zeichen

# Server
PORT=3000
NODE_ENV=development

# Optional: E-Mail (für Benachrichtigungen)
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=noreply@example.com
SMTP_PASS=smtp_password
SMTP_FROM=CuraFlow <noreply@example.com>

# Optional: ElevenLabs (für Sprachsteuerung)
ELEVENLABS_API_KEY=your_elevenlabs_key

# Optional: Vision-LLM zur Prüfung von Qualifikations-Zertifikaten
# (vLLM, OpenAI-kompatible API, ohne Auth – z.B. lokal gehostet)
LLM_VISION_BASE_URL=http://localhost:8000/v1
LLM_VISION_MODEL=Qwen2.5-VL-7B-Instruct

# Optional: Modell für den Navigations-Assistenten (/api/assistant/ask).
# Fällt auf LLM_VISION_* zurück, wenn nicht gesetzt. Ein API-Key wird nur
# gesendet, wenn er konfiguriert ist – ein lokales vLLM braucht keinen.
# Achtung: manche Anbieter erwarten /v1 am Ende der Basis-URL, andere nicht.
# DeepSeek: https://api.deepseek.com (ohne /v1), Modell deepseek-flash.
LLM_CHAT_BASE_URL=https://api.deepseek.com
LLM_CHAT_MODEL=deepseek-flash
LLM_CHAT_API_KEY=your_llm_key
```

### Backend starten

```bash
cd server
npm install
npm run dev   # Startet mit --watch (auto-reload)
```

Der Server läuft auf `http://localhost:3000`.

---

## 4. Frontend konfigurieren

```bash
# Im Root-Verzeichnis
cp .env.example .env.local  # Falls vorhanden
```

`.env.local` für die lokale Entwicklung:

```env
VITE_API_URL=http://localhost:3000
# VITE_JITSI_BASE_URL ist DEPRECATED (CoWork abgeschaltet) und wird nicht mehr ausgewertet.
```

### Frontend starten

```bash
# Im Root-Verzeichnis
npm install
npm run dev   # Vite Dev-Server auf http://localhost:5173
```

---

## 5. Beide Services parallel starten

Empfohlen: Zwei Terminal-Fenster öffnen.

```bash
# Terminal 1: Backend
cd server && npm run dev

# Terminal 2: Frontend
cd /workspaces/CuraFlow && npm run dev
```

Zur Vereinfachung kann auch ein Tool wie `concurrently` genutzt werden:

```bash
npm install -g concurrently
concurrently "cd server && npm run dev" "npm run dev"
```

---

## 6. Erster Login

Nach dem Start:

1. Browser öffnen: `http://localhost:5173`
2. Login mit dem angelegten Admin-Account
3. Im Admin-Bereich (`/Admin`) weitere Benutzer und Mitarbeitende anlegen

---

## Projekt-Skripte

### Frontend (`package.json` im Root)

| Skript | Beschreibung |
|---|---|
| `npm run dev` | Vite Dev-Server starten |
| `npm run build` | Produktions-Build erstellen (`dist/`) |
| `npm run preview` | Produktions-Build lokal vorschauen |
| `npm run lint` | ESLint ausführen |
| `npm run lint:fix` | ESLint mit Auto-Fix |

### Backend (`server/package.json`)

| Skript | Beschreibung |
|---|---|
| `npm start` | Produktionsstart |
| `npm run dev` | Entwicklung mit Auto-Reload |
| `npm run migrate` | Datenmigration von Base44 ausführen |

---

## Umgebungsvariablen Referenz

| Variable | Pflicht | Beschreibung |
|---|---|---|
| `MYSQL_HOST` | ✅ | MySQL-Host (z.B. `localhost`) |
| `MYSQL_PORT` | ☐ | MySQL-Port (Standard: `3306`) |
| `MYSQL_USER` | ✅ | Datenbankbenutzer |
| `MYSQL_PASSWORD` | ✅ | Datenbankpasswort |
| `MYSQL_DATABASE` | ✅ | Datenbankname |
| `JWT_SECRET` | ✅ | Geheimer Schlüssel für JWT (min. 32 Zeichen) |
| `CATALOG_SERVICE_TOKEN` | ☐ | Opakes Token für den Maschinen-Zugriff auf `/api/catalog`, `/api/catalog/flow` und `/api/catalog/index` (min. 32 Zeichen). Läuft nicht ab; Rotation durch Ändern des Werts auf beiden Seiten. Ohne diesen Wert ist dort nur eine JWT-Session zugelassen. Siehe [ADR-0004](adr/0004-catalog-service-token.md). |
| `PORT` | ☐ | Server-Port (Standard: `3000`) |
| `NODE_ENV` | ☐ | `development` oder `production` |
| `VITE_API_URL` | ✅ (FE) | URL des Backends (für Frontend-Build) |
| `VITE_JITSI_BASE_URL` | ☐ (FE) | **DEPRECATED** – CoWork wurde abgeschaltet; wird nicht mehr ausgewertet |
| `COWORK_INVITE_EXPIRY_MINUTES` | ☐ | **DEPRECATED** – CoWork wurde abgeschaltet |
| `COWORK_ONLINE_WINDOW_SECONDS` | ☐ | **DEPRECATED** – CoWork wurde abgeschaltet |
| `SMTP_HOST` | ☐ | SMTP-Server für E-Mails |
| `SMTP_PORT` | ☐ | SMTP-Port |
| `SMTP_USER` | ☐ | SMTP-Benutzername |
| `SMTP_PASS` | ☐ | SMTP-Passwort |
| `SMTP_FROM` | ☐ | Absenderadresse für E-Mails |
| `ELEVENLABS_API_KEY` | ☐ | API-Key für ElevenLabs (Sprachsteuerung) |
| `ALLOWED_ORIGINS` | ☐ | Kommaseparierte CORS-Origins |
| `TRUSTED_NETWORKS` | ☐ | Kommagetrennte CIDR-Liste des Krankenhaus-LANs (z.B. `10.10.240.0/24`). Innerhalb dieser Netze entfällt der zweite Faktor beim Login – **außer für Super-Admins**, für die er immer gilt. Siehe Abschnitt [TRUSTED_NETWORKS ermitteln](#trusted_networks-ermitteln). |
| `TRUSTED_DEVICE_DAYS` | ☐ | Gültigkeit eines „vertrauten Geräts“ in Tagen (Standard: `30`). Nach Ablauf – oder beim Löschen der Browserdaten – wird der zweite Faktor erneut abgefragt. |
| `CERTIFICATE_TOKEN_SECRET` | ☐ | Eigenes HMAC-Secret für Zertifikats-Bestätigungs- und Erinnerungslinks. Fällt auf `JWT_SECRET` zurück. Es gibt **kein** eingebautes Default-Secret: ist weder dieses noch `JWT_SECRET` gesetzt, schlägt das Signieren fehl (statt fälschbare Tokens zu erzeugen). |
| `CURAFLOW_MIGRATE_USERS_JSON` | ☐ | Nur für `POST /api/admin/migrate-users`: JSON-Array der zu importierenden Bestandskonten (`[{"name":"…","email":"…","role":"user"}]`). Ohne die Variable antwortet der Endpunkt mit 400 – es gibt keine eingebaute Namensliste mehr. |
| `CURAFLOW_MIGRATE_DEFAULT_PASSWORD` | ☐ | Nur für `POST /api/admin/migrate-users`: Startpasswort für die importierten Konten. Pflicht, sobald die Migration genutzt wird; muss die Passwortrichtlinie erfüllen. |
| `LLM_VISION_BASE_URL` | ☐ | OpenAI-kompatible Basis-URL eines lokalen Vision-LLM (z.B. vLLM `http://localhost:8000/v1`). Aktiviert die automatische Prüfung hochgeladener Qualifikations-Zertifikate. |
| `LLM_CHAT_BASE_URL` | ☐ | Basis-URL für den Navigations-Assistenten (`/api/assistant/ask`). Fällt auf `LLM_VISION_BASE_URL` zurück, wenn nicht gesetzt. Siehe [ADR-0006](adr/0006-assistant-names-capabilities.md). |
| `LLM_CHAT_MODEL` | ☐ | Modellname für den Assistenten. Fällt auf `LLM_VISION_MODEL` zurück. Ohne Modell antwortet der Assistent rein über Alias-Abgleich. |
| `LLM_CHAT_API_KEY` | ☐ | API-Key für den Assistenten, wird als `Authorization: Bearer …` gesendet. Nur nötig für gehostete Anbieter; ein lokales vLLM braucht keinen und bekommt dann auch keinen Header. Fällt auf `LLM_VISION_API_KEY` zurück. |
| `LLM_VISION_MODEL` | ☐ | Modellname, der dem Endpoint übergeben wird (z.B. `Qwen2.5-VL-7B-Instruct`). |
| `VAPID_PUBLIC_KEY` | ☐ | Public Key für Web-Push (aus `npx web-push generate-vapid-keys`). Ohne ihn ist Push komplett aus: alle Konten melden „Push ist auf dem Server nicht eingerichtet“. |
| `VAPID_PRIVATE_KEY` | ☐ | Private Key für Web-Push (aus demselben Befehl). |
| `VAPID_SUBJECT` | ☐ | Kontakt für den Push-Dienst, `mailto:…` oder `https:…`. |

---

## TRUSTED_NETWORKS ermitteln

Die Erkennung „Kliniknetz vs. extern" vergleicht die **Client-IP**, die der Server
sieht, mit der CIDR-Liste in `TRUSTED_NETWORKS`. Sie ist bewusst serverseitig:
ein vom Browser mitgeschicktes Flag wäre fälschbar. Ist die Variable nicht gesetzt,
ist die Erkennung aus und jeder Aufruf gilt als extern (fail-closed).

**Den richtigen Wert findet man nicht durch Raten, sondern durch Nachsehen.**
Der Adminbereich hat dafür den Reiter **Diagnose** ([`ConnectionDiagnostics`](../src/components/admin/ConnectionDiagnostics.tsx),
Endpoint `GET /api/auth/connection-info`). Er zeigt für den aktuellen Aufruf:

| Anzeige | Bedeutung |
|---|---|
| Ausgewertete Client-IP | **Die** Adresse, gegen die `TRUSTED_NETWORKS` geprüft wird |
| TCP-Peer | Rohe Gegenstelle der Verbindung – bei einem Proxy dessen Adresse |
| X-Forwarded-For | Weiterleitungskette, wie sie ankommt |
| Von Express vertraute Kette | Welche Einträge daraus verwendet werden |
| trust proxy | Der wirksame Wert aus `server/index.ts` (`app.set('trust proxy', 1)`) |

**Vorgehen:** von einem Rechner im Kliniknetz anmelden und den Reiter öffnen.
Steht unter „Ausgewertete Client-IP" die Adresse dieses Rechners (z.B. `10.10.240.26`),
passt die Konfiguration – dann diesen Bereich als CIDR eintragen:

| Ziel | Eintrag |
|---|---|
| Nur dieses eine Gerät (zum Testen) | `10.10.240.26/32` |
| Das Subnetz des Standorts | `10.10.240.0/24` |

Steht dort stattdessen eine Proxy- oder Container-Adresse (z.B. `172.18.0.1`),
liegt das an der Anzahl der Proxies vor der App: `app.set('trust proxy', 1)`
vertraut genau **einem** Hop. Bei zwei Proxies (z.B. CaddyTower → Coolify → App)
wird der erste Proxy ausgewertet statt des Clients. Das Panel meldet das
ausdrücklich; in dem Fall muss `trust proxy` an die reale Kette angepasst werden,
bevor `TRUSTED_NETWORKS` wirkt.

### Sonderfall: private Gegenstelle, öffentliche Client-IP (NAT)

Zeigt das Panel als TCP-Peer eine **private** Adresse und als ausgewertete
Client-IP eine **öffentliche**, liegt zwischen Endgerät und Proxy eine
NAT-Stufe:

```
TCP-Peer                10.0.1.17        ← privater Proxy
Ausgewertete Client-IP  195.50.166.45    ← öffentliche Ausgangsadresse
```

Die Adresse des Endgeräts (z.B. `10.10.240.26` im Kliniknetz) wird auf dem Weg
nach außen ersetzt und erreicht den Server **nie**. Ein Eintrag des internen
Netzes in `TRUSTED_NETWORKS` kann daher niemals treffen — die Erkennung bliebe
dauerhaft wirkungslos, ohne dass ein Fehler sichtbar würde.

In diesem Fall ist die **öffentliche Ausgangsadresse** einzutragen
(`TRUSTED_NETWORKS=195.50.166.45/32`) — vorausgesetzt, sie ist statisch und
exklusiv diesem Standort zugeordnet. Bei mehreren Internetanschlüssen
(Redundanz) müssen alle Ausgangsadressen aufgeführt werden.

> ⚠️ Vor dem Eintragen einer öffentlichen Adresse unbedingt mit der IT klären,
> ob sie **statisch** und **nicht geteilt** ist. Eine geteilte Adresse (z.B.
> Provider-NAT, an dem weitere Einrichtungen hängen) würde den zweiten Faktor
> für fremde Nutzer desselben Anschlusses öffnen. Bei dynamischen Adressen
> bricht der Login-Vorteil nach jeder Änderung.
>
> Auf einen Test aus einem **anderen** Netz (z.B. Mobilfunk ohne WLAN) achten:
> Eine abweichende IP dort zeigt, dass die Weiterleitung funktioniert und die
> beobachtete Adresse tatsächlich der Standort ist. Eine **identische** IP
> bedeutet, dass eine Stufe einen festen Wert setzt — dann ist eine
> Unterscheidung über `TRUSTED_NETWORKS` auf diesem Weg nicht möglich.

> ⚠️ Niemals die Adresse des Proxys selbst in `TRUSTED_NETWORKS` aufnehmen. Sie
> wäre in der gesamten Fehlkonfiguration für **jeden** Request ein Treffer und
> würde den zweiten Faktor faktisch für alle abschalten.

Beim Login protokolliert der Server einmal pro Anmeldung die Herkunft
(`[Auth] Login origin` mit `clientIp`, `verdict`, `matchedNetwork` und ob der
Bypass griff) – so lässt sich die Konfiguration auch nachträglich im Server-Log
nachvollziehen. Der Log enthält bewusst nur die User-ID, keine E-Mail-Adresse.

---

## Zweiter Faktor: wann er entfällt

Der zweite Faktor wird beim Login übersprungen, wenn **eine** der beiden
Bedingungen zutrifft – beide werden serverseitig geprüft, ein Flag aus dem
Browser wäre fälschbar:

| Weg | Bedingung | Reichweite |
|---|---|---|
| **Kliniknetz** | Client-IP liegt in `TRUSTED_NETWORKS` | alle Rollen außer Super-Admins |
| **Vertrautes Gerät** | Browser sendet ein gültiges, nicht abgelaufenes Geräte-Token | nur dieses Gerät, keine Super-Admins |

### Super-Admins: zweiter Faktor ist verpflichtend

Für Super-Admins (`SUPER_ADMINS_EMAILS`) greift **keiner** der beiden Wege. Das
sind die Konten, die beliebige Fremdpersonaldaten lesen
(`/api/master/tisoware/query`) oder die Master-Datenbank vollständig dumpen
können – dort ist der zweite Faktor unbedingt erforderlich.

Daraus folgt:

- Super-Admins können die Zwei-Faktor-Authentifizierung **nicht deaktivieren**
  (`POST /api/auth/2fa/disable` antwortet mit 403). Andernfalls würden sie die
  Anforderung, der sie unterliegen, selbst abschalten.
- Wer die Ausnahme aufheben will, entfernt die Adresse aus
  `SUPER_ADMINS_EMAILS` – es gibt bewusst keinen Schalter dafür.
- Hat ein Super-Admin noch **nicht** eingerichtet, kann die Anforderung nicht
  erfüllt werden. Ein Login-Verbot wäre eine Sackgasse (die Einrichtung braucht
  eine Sitzung), daher wird der Login erlaubt, aber das Kontomenü zeigt einen
  Hinweis **„erforderlich“** am Eintrag „Zwei-Faktor einrichten“ und der Server
  protokolliert eine Warnung (`[Auth] Super-admin without two-factor enrolled`).
  Bitte zeitnah einrichten – der Hinweis ist bewusst kein harter Riegel.

**Geräte-Token.** Nach einem erfolgreich eingegebenen Code kann der Benutzer den
Browser als vertraut markieren (Checkbox im 2FA-Schritt, vorausgewählt). Der
Server legt daraufhin eine Zeile in `TrustedDevice` an und gibt das Token
**einmalig** an den Browser zurück; die Datenbank speichert nur dessen
SHA-256-Hash. Das Token liegt im `localStorage` und übersteht damit auch einen
Logout – das ist beabsichtigt, sonst wäre die Funktion nutzlos. Es erlischt
durch:

- Ablauf nach `TRUSTED_DEVICE_DAYS` (Standard 30 Tage)
- Löschen der Browserdaten (der Benutzer kann dies also jederzeit selbst erzwingen)
- Passwortänderung jeder Art – inkl. `force-change-password`
- Deaktivieren der Zwei-Faktor-Authentifizierung
- Entfernen des Geräts im Kontomenü unter **Vertraute Geräte**

> Weder Netzwerk- noch Geräte-Bypass gelten für Super-Admins – siehe oben
> „Super-Admins: zweiter Faktor ist verpflichtend“.

> ⚠️ Es wird **keine IP-Adresse** gespeichert. Als Anzeigename dient nur ein
> gekürzter User-Agent-String, damit der Benutzer seine Geräte unterscheiden
> kann.

---

## CoWork (Jitsi) – ABGESCHALTET

> **⚠️ DEPRECATED:** CoWork ist deaktiviert und wird nicht weitergeführt. Es
> gibt keinen Jitsi-Server mehr. Dieser Abschnitt bleibt nur als historische
> Referenz erhalten.
>
> - Frontend: Das Widget wird nicht mehr gemountet; `src/lib/coworkStatus.ts`
>   schaltet es zusätzlich hart ab (`COWORK_ENABLED = false`).
> - Backend: `/api/auth/cowork/*` und `/api/auth/jitsi-token` antworten mit
>   **HTTP 410 Gone** (`server/utils/coworkDeprecated.ts`).
> - Die Umgebungsvariablen `VITE_JITSI_BASE_URL`, `COWORK_*` sowie
>   `JITSI_JWT_*` werden nicht mehr benötigt und können entfernt werden.
> - Die Tabelle `CoWorkInvite` bleibt aus Kompatibilitätsgründen bestehen und
>   wird von keiner Route mehr gelesen.

Historischer Stand: CuraFlow nutzte standardmäßig `https://meet.jit.si` (kostenlos, ohne SLA). Für eine eigene Instanz existierte das Runbook `docs/COWORK_JITSI_RUNBOOK.md` (ebenfalls deprecated).

---

## Code-Konventionen

- **Sprache:** JavaScript (ES Modules), JSX für React-Komponenten, kein TypeScript im Frontend
- **Einrückung:** 2 Spaces
- **Imports:** Pfad-Alias `@/` zeigt auf `src/` (konfiguriert in `vite.config.ts` und `tsconfig.json`)
- **UI-Komponenten:** shadcn/ui aus `src/components/ui/` – nie direkt Radix-UI importieren
- **API-Calls:** Immer über `db.*` oder `api.*` aus `@/api/client` – nie direkte `fetch()`-Calls in Komponenten
- **Datenbankabfragen:** Ausschließlich über `req.db.execute()` im Backend (nie direkter Import von `db`)

---

## Typische Erweiterungspunkte

### Neue Seite hinzufügen

1. Komponente in `src/pages/MyNewPage.jsx` erstellen
2. In `src/pages.config.js` registrieren
3. Route wird automatisch als `/<ComponentName>` verfügbar

### Neue Entität/Tabelle hinzufügen

1. SQL-Migration in `server/migrations/XXX_describe.sql` anlegen
2. Tabelle im CRUD-Proxy `server/routes/dbProxy.js` registrieren
3. Im Frontend `db.MyEntity.list()` / `.create()` etc. nutzen

### Neue API-Route hinzufügen

1. Router-Datei in `server/routes/myFeature.js` erstellen
2. In `server/index.js` importieren und mounten: `app.use('/api/myfeature', myRouter)`
