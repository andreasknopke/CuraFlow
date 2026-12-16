# Springerpool-Rotationen (V2)

> Separate System für die Verwaltung von Springerpool-Rotationen, analog zu Cross-Tenant-Diensten, aber vollständig isoliert.

## Übersicht

Das Springerpool-Rotationssystem ermöglicht es einem Pool-Mandanten (Springerpool), Rotationen zu verwalten, an denen mehrere Stationen (Ward-Mandanten) teilnehmen. Jede Station sieht **nur ihre eigene Zeile** im Planungsboard und kann dort Bedarf anmelden. Der Pool-Planer erfüllt den Bedarf durch Zuweisungen.

### Konzept

```
┌─────────────────────────────────────────────────────────┐
│  Springerpool (Pool-Mandant)                            │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐                  │
│  │  Gyn 1  │  │  Gyn 2  │  │  Gyn 3  │  ← Rotationen   │
│  │ (Zeile) │  │ (Zeile) │  │ (Zeile) │     (Workplaces)│
│  └────┬────┘  └────┬────┘  └────┬────┘                  │
│       │            │            │                        │
│  Früh/Mittel/Spät  ...          ...   ← Timeslots       │
└───────┼────────────┼────────────┼───────────────────────┘
        │            │            │
   ┌────▼────┐  ┌────▼────┐  ┌────▼────┐
   │ Station │  │ Station │  │ Station │
   │  Gyn 1  │  │  Gyn 2  │  │  Gyn 3  │
   │ (Ward)  │  │ (Ward)  │  │ (Ward)  │
   └─────────┘  └─────────┘  └─────────┘
   Sieht nur    Sieht nur    Sieht nur
   ihre Zeile   ihre Zeile   ihre Zeile
```

- **Pool-Mandant**: Verwaltet Rotationsgruppen, Mitglieder, Rotationen (Workplaces), Timeslots und erfüllt Bedarf durch Zuweisungen.
- **Ward-Mandant**: Sieht nur seine eigene Zeile (seine Rotation) und kann dort Bedarf für Timeslots anmelden oder zurückziehen.

### Abgrenzung zu Cross-Tenant-Diensten

| Aspekt | Cross-Tenant-Dienste (`shared_*`) | Springerpool-Rotationen (`rotation_*`) |
|--------|-----------------------------------|----------------------------------------|
| Tabellen | `shared_workplace`, `shared_shift_entry` | `rotation_group`, `rotation_workplace`, `rotation_timeslot`, `rotation_assignment`, `rotation_demand` |
| Routen | `/api/groups`, `/api/shared-shifts` | `/api/rotations` |
| Frontend-Tab | "Mandanten-Verbünde" | "Rotationsverbünde" |
| Planungsboard-Sektion | "Verbund-Dienste" | "Pool-Rotationen" |
| Bedarfsanmeldung | Nein | Ja (Ward → Pool) |
| Auto-Erfüllung | Nein | Ja (Zuweisung erfüllt Bedarf) |

## Datenbankschema

Alle Tabellen liegen in der Master-DB. Migrationen in `server/utils/masterMigrations.js` (Phase: "Springerpool-Rotationen").

### `rotation_group`
Rotationsgruppe (z. B. "Gynäkologie Springerpool").

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `name` | VARCHAR(100) | Gruppenname |
| `description` | TEXT NULL | Optionale Beschreibung |
| `pool_tenant_id` | VARCHAR(255) | Mandant des Pool-Planers |
| `created_at` | TIMESTAMP | |
| `updated_at` | TIMESTAMP | |

### `rotation_group_member`
Mitgliedschaft in einer Rotationsgruppe.

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `group_id` | INT FK → `rotation_group.id` | |
| `user_id` | INT FK → `app_users.id` | |
| `role` | ENUM('pool','ward') | Rolle des Mitglieds |
| `created_at` | TIMESTAMP | |

### `rotation_workplace`
Eine Rotation (Zeile im Board), z. B. "Gyn 1".

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `group_id` | INT FK → `rotation_group.id` | |
| `name` | VARCHAR(100) | Rotationsname |
| `ward_tenant_id` | VARCHAR(255) | Mandant der Station, die diese Zeile sieht |
| `timeslots_enabled` | TINYINT(1) DEFAULT 0 | Ob Timeslots aktiv sind |
| `sort_order` | INT DEFAULT 0 | Sortierung |
| `created_at` | TIMESTAMP | |
| `updated_at` | TIMESTAMP | |

### `rotation_timeslot`
Timeslot einer Rotation (z. B. Frühdienst 07:00–15:00).

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `workplace_id` | INT FK → `rotation_workplace.id` | |
| `label` | VARCHAR(50) | Anzeigelabel |
| `start_time` | TIME NULL | Startzeit |
| `end_time` | TIME NULL | Endzeit |
| `sort_order` | INT DEFAULT 0 | |
| `created_at` | TIMESTAMP | |

### `rotation_assignment`
Zuweisung eines Springers zu einer Rotationszelle (Workplace + Datum + Timeslot).

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `group_id` | INT FK → `rotation_group.id` | |
| `rotation_workplace_id` | INT FK → `rotation_workplace.id` | |
| `employee_id` | INT | Mitarbeiter-ID |
| `employee_name` | VARCHAR(255) | Name (denormalisiert für Anzeige) |
| `date` | DATE | Datum der Schicht |
| `timeslot_id` | INT NULL FK → `rotation_timeslot.id` | NULL = keinem Zeitfenster zugeordnet (z. B. Rotation ohne Timeslots) |
| `start_time` | TIME NULL | Abweichender Beginn **dieser** Zuweisung (Override) |
| `end_time` | TIME NULL | Abweichendes Ende **dieser** Zuweisung (Override) |
| `released_at` | DATETIME(3) NULL | Gesetzt = von einer Station übernommen, aus dem geteilten Pool genommen |
| `released_tenant_id` | VARCHAR(36) NULL | Mandant, der freigegeben hat (für den automatischen Rückweg) |
| `note` | TEXT NULL | Notiz |

Freigegebene Einteilungen werden über `GET /visible-rotations` **nicht** mehr als
Pool-Chip geliefert (`assignments` filtert sie aus), aber zusätzlich als
`releasedAssignments` mitgegeben: der Dienst-Eintrag der Station verweist auf
denselben Mitarbeiter und braucht den Namen/das Kürzel zur Anzeige. Ohne diese
separate Liste würde der Eintrag im Stationsplan verschwinden.
| `created_by` | INT NULL | User-ID des Erstellers |
| `created_at` | TIMESTAMP | |
| `updated_at` | TIMESTAMP | |

### `rotation_demand`
Bedarfsanmeldung einer Station für eine Rotationszelle.

| Spalte | Typ | Beschreibung |
|--------|-----|--------------|
| `id` | INT AUTO_INCREMENT PK | |
| `group_id` | INT FK → `rotation_group.id` | |
| `rotation_workplace_id` | INT FK → `rotation_workplace.id` | |
| `ward_tenant_id` | VARCHAR(255) | Mandant der anfordernden Station |
| `date` | DATE | Datum |
| `timeslot_id` | INT NULL | Timeslot (NULL = ganzer Tag) |
| `status` | ENUM('open','fulfilled','cancelled') DEFAULT 'open' | Status |
| `note` | TEXT NULL | Notiz der Station |
| `fulfilled_by_assignment_id` | INT NULL FK → `rotation_assignment.id` | Welche Zuweisung erfüllt hat |
| `created_by` | INT NULL | User-ID der Station |
| `created_at` | TIMESTAMP | |
| `updated_at` | TIMESTAMP | |

## API-Endpunkte

Alle Endpunkte unter `/api/rotations`, alle mit `authMiddleware`.

### Rotationsgruppen

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/` | auth | Eigene Gruppen auflisten |
| POST | `/` | admin | Gruppe erstellen |
| GET | `/:groupId` | read access | Gruppendetails |
| PATCH | `/:groupId` | write access | Gruppe aktualisieren |
| DELETE | `/:groupId` | write access | Gruppe löschen |

### Mitglieder

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/:groupId/members` | read access | Mitglieder auflisten |
| POST | `/:groupId/members` | write access | Mitglied hinzufügen (role: pool/ward) |
| DELETE | `/:groupId/members/:userId` | write access | Mitglied entfernen |

### Rotationen (Workplaces)

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/:groupId/workplaces` | read access | Rotationen auflisten |
| POST | `/:groupId/workplaces` | write access | Rotation erstellen (mit `ward_tenant_id`) |
| PATCH | `/:groupId/workplaces/:workplaceId` | write access | Rotation aktualisieren |
| DELETE | `/:groupId/workplaces/:workplaceId` | write access | Rotation löschen |

### Timeslots

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/:groupId/workplaces/:workplaceId/timeslots` | read access | Timeslots auflisten |
| POST | `/:groupId/workplaces/:workplaceId/timeslots` | write access | Timeslot erstellen |
| PATCH | `/:groupId/workplaces/:workplaceId/timeslots/:timeslotId` | write access | Timeslot aktualisieren |
| DELETE | `/:groupId/workplaces/:workplaceId/timeslots/:timeslotId` | write access | Timeslot löschen |

### Sichtbarkeit & Zuweisungen

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/visible-rotations` | auth | Pool sieht alle, Ward sieht nur eigene Zeile |
| POST | `/:groupId/assignments` | write access | Springer zuweisen (erfüllt automatisch offenen Bedarf; erbt Pool-Qualifikationen in den Ward-Mandanten). Optional `start_time`/`end_time` (`HH:MM`) als Zeit-Override — nur gemeinsam gültig |
| PATCH | `/:groupId/assignments/:assignmentId` | write access | Zuweisung aktualisieren (bei Mitarbeiterwechsel: Qualifikations-Vererbung erneut). `start_time`/`end_time` mit `null` entfernt den Override |
| POST | `/:groupId/assignments/:assignmentId/release` | ward (eigener Arbeitsplatz) oder write access | Springer sofort aus dem Pool freigeben (Station, die ihn in einen eigenen Dienst übernommen hat) |
| DELETE | `/:groupId/assignments/:assignmentId` | write access | Zuweisung löschen (öffnet Bedarf wieder) |

### Zeit-Transfer (bestehende Arbeitszeit übernehmen)

Zieht der Pool-Planer eine bestehende Schicht aus dem Mandantenplan (z. B.
`Gyn 1`, 08:00–15:00) auf eine Pool-Rotation mit Zeitfenstern, erscheint im
„Zeitfenster wählen"-Dialog ein Vorschlag:

```
┌──────────────────────────────────────────────────┐
│ Bestehende Arbeitszeit übernehmen?                │
│ Der Mitarbeiter ist aktuell für Gyn 1 08:00–15:00 │
│ eingeplant.        [ 08:00–15:00 übernehmen ]     │
└──────────────────────────────────────────────────┘
```

- Ein Klick übernimmt die Zeiten in die Editor-Zeile; der Planner bestätigt
  anschließend mit „Übernehmen" (oder passt weiter an).
- Der **Slot bleibt referenziert**, die Zeiten werden zum Override — der
  Stationsbedarf gilt also weiterhin als erfüllt.
- Die angebotene Zeit ist die **effektive** Arbeitszeit des Mitarbeiters,
  aufgelöst über `getShiftTimeWindow`:
  1. explizite `start_time`/`end_time` der Schicht (individuell angepasst),
  2. sonst das Zeitfenster der Schicht (`timeslot_id`, inkl. Teilzeit-Skalierung),
  3. sonst das Standard-Zeitfenster des Arbeitsplatzes.
  Damit kommt der Vorschlag **auch bei Standardzeiten** (z. B. 08:00–16:00),
  die nicht in der Schicht gespeichert sind.
- Der Vorschlag erscheint nur, wenn er sich vom aktuell gewählten Zeitfenster
  unterscheidet. Wählt der Planner ein Fenster mit genau diesen Zeiten,
  verschwindet er (nichts zu übertragen).
- Quelle ist die gezogene Schicht; ohne auflösbares Zeitfenster (z. B. Drag aus
  der Seitenleiste oder ein Springer-Chip) gibt es keinen Vorschlag.
- Sichtbar nur mit `allowCustomEditing`.

### Springer aus dem Pool in einen eigenen Dienst übernehmen

Der Pool ist ein **geteilter Verfügbarkeits-Container**: er wird zwischen dem
Springerpool-Mandanten und dem Ziel-Mandanten geteilt. Wird der Mitarbeiter auf
einer der beiden Seiten aus dem Pool genommen, steht er der anderen nicht mehr
zur Verfügung.

Auf der Empfängerseite (Station) ist der Springer-Chip in der Pool-Rotation
**ziehbar** (`pool-springer-<assignmentId>`). Wird er auf einen eigenen Dienst
gezogen:

1. Es öffnet sich der „Zeitfenster wählen"-Dialog des Dienstes mit dem Vorschlag
   **„Bestehende Arbeitszeit übernehmen?"** und dem Pool-Zeitfenster
   (z. B. `08:00–15:00`) — auch wenn der Dienst nur ein einziges Zeitfenster hat.
2. Nach „Übernehmen" entsteht der Dienst-Eintrag im Stations-Mandanten mit den
   übernommenen (oder angepassten) Zeiten.
3. Die Pool-Einteilung wird **sofort freigegeben**
   (`POST /:groupId/assignments/:assignmentId/release`). Kein Bestätigungsschritt
   durch den Pool-Planer: der Mitarbeiter verschwindet unmittelbar aus der
   Pool-Planung, damit er der anderen Seite nicht mehr angeboten wird.

Die Freigabe ist ein **Soft-Release**: die `rotation_assignment`-Zeile bleibt
erhalten (`released_at`, `released_tenant_id`), wird aber aus
`visible-rotations` ausgefiltert — also aus dem geteilten Container genommen.
Dadurch ist der Rückweg möglich:

**Automatischer Rückweg:** Wird der Dienst-Eintrag im Stations-Mandanten wieder
gelöscht, holt `returnReleasedPoolAssignment` die passende freigegebene Einteilung
zurück in den Pool (`released_at = NULL`). Das passiert serverseitig im
Löschpfad der `ShiftEntry` (`repos/shiftEntryRepo.ts`) und damit unabhängig davon,
über welchen Weg gelöscht wird (Drag in den Papierkorb, Kontextmenü, Bulk).
Der Treffer wird über Mitarbeiter + Datum + freigebenden Mandanten gebildet.

| Aktion | Wirkung |
|--------|---------|
| Station zieht aus der Pool-Zeile in einen Dienst | Dienst-Eintrag entsteht, Pool-Einteilung wird freigegeben (unsichtbar) |
| Station löscht den Dienst-Eintrag | Pool-Einteilung wird wieder sichtbar |

Zur Freigabe-Berechtigung (`canReleaseRotationAssignment`):

| Akteur | Darf freigeben |
|--------|----------------|
| Station, deren `ward_tenant_id` zum Arbeitsplatz passt | ✅ |
| Rotations-Admin des Verbunds | ✅ |
| Master-Admin | ✅ |
| andere Station | ❌ |

Die Freigabe räumt auf wie ein normales Löschen der Einteilung: offene Bedarfe
werden wieder geöffnet und offene Rückgabe-Anforderungen storniert. Die
Pool-Seite wird per Realtime-Event informiert und lädt neu.

Chips mit bereits offener Rückgabe-Anforderung sind **statisch** (ein zweiter
Request würde mit 409 scheitern). Alternativ bleibt der Weg über die
Verfügbar-Reihe: dort ist der Chip ebenfalls ziehbar, überträgt aber keine
Zeiten aus der Pool-Zuweisung.

### Zeitfenster: anpassbare Slot-Zeiten

Beim Ziehen eines Mitarbeiters auf eine Pool-Rotationszelle öffnet sich der Dialog
„Zeitfenster wählen". Er zeigt die `rotation_timeslot`-Einträge der Rotation als
kompakte Auswahlliste (eine Zeile pro Slot, Zeit je einmal); das ausgewählte
Fenster hat genau eine Editor-Zeile, in der Start und Ende angepasst werden:

```
( ) Mittelschicht                    12:00–20:00
(•) Frühdienst          Aktuell       07:00–15:00
( ) Spätdienst                       15:00–23:00
    ─────────────────────────────────────────────
    START [08:00]   ENDE [16:30]   Zurücksetzen
    Abweichend von 07:00–15:00 – der Bedarf gilt weiterhin als erfüllt.
```

Die Stationszeile fasst das zusammen:

```
Frühdienst      SP4         ← Standard: Zeit nur in der Zeilenbeschriftung
(7–14)

Frühdienst      SP4  8–12   ← Abweichler: Zeit rot am Chip
(7–14)
```

Der Planner kann die Zeiten für **diesen einen** Mitarbeiter anpassen, z. B.
`07:00–15:00 → 08:00–16:30`, wenn der Springer später kommt. Ein einziger
Button „Übernehmen" wendet den Slot unverändert an oder übernimmt die Anpassung.

- **`timeslot_id` bleibt gesetzt.** Deshalb gilt der Bedarf der Station für
  diesen Slot weiterhin als erfüllt (`markDemandFulfilledForCell`) — obwohl die
  Zeiten abweichen. Eine Verspätung ist kein offener Bedarf mehr.
- Der Override steht in `rotation_assignment.start_time`/`end_time`.
  Unveränderte Zeiten werden als `null` gespeichert, damit der Timeslot die
  einzige Quelle der Wahrheit bleibt und spätere Slot-Änderungen greifen.
- Nachträglich änderbar: Doppelklick auf den Chip im Wochenplan. „Zurücksetzen"
  bzw. ein anderer Slot entfernt den Override wieder.
- Chips zeigen den abweichenden Zeitraum **rot fett** (mit Tooltip „Abweichung
  von 7–14"), damit die Abweichung im Wochenplan sofort auffällt. Bei
  Einzel- und Mehrfachbelegung identisch.
- **Stations-Ansicht**: Die Standardzeit steht **einmal pro Zeile** unter dem
  Dienstnamen (`Frühdienst` / `(7–14)`); nur abweichende Chips zeigen zusätzlich
  ihre Zeit rot dahinter. Das spart Platz, weil die Zeit nicht mehr auf jedem
  Chip wiederholt wird. Der Chip selbst zeigt das **Kürzel** (aus
  `Doctor.initials` des Pool-Mandanten, geliefert als `employee_initials`); der
  vollständige Name steht im Tooltip. Die Chips sind ziehbar (siehe
  „Springer aus dem Pool in einen eigenen Dienst übernehmen").
- **Namensauflösung**: Die Employee-ID einer Pool-Zuweisung ist eine
  `Doctor.id` des **Pool-Mandanten**, die ein Stations-Mandant nicht kennt.
  `visible-rotations` löst solche Namen deshalb serverseitig über die
  Pool-Mandanten-DB auf (`Doctor.name` + `Doctor.initials`). Bleibt ein Name
  unauflösbar, versucht das Frontend lokale Zuordnungen, bevor es `#<id>`
  anzeigt.
- Ein Override verlängert oder verkürzt nur den Einsatz; er verschiebt **nicht**
  die Zeiten des Slots selbst (andere Zuweisungen bleiben unberührt).
- Hat eine Rotation keine Timeslots (`timeslots_enabled = false`), gibt es
  keine Zeitauswahl — wie zuvor.
- Der Dialog ist als `src/components/schedule/TimeslotSelectionDialog.tsx`
  gekapselt und wird von der Mandanten-Rotation mitgenutzt (dort steuert
  `allowCustomEditing`, ob editiert werden darf).
- Zuweisungen **ohne** `timeslot_id` (z. B. angelegt, bevor Timeslots aktiviert
  wurden) erscheinen in der Stations-Ansicht in einer Zeile „Ohne Zeitfenster",
  damit die Station sie nicht übersieht.

### Qualifikations-Vererbung (Pool → Ward)

Bei jeder Springer-Zuweisung (`POST`/`PATCH` Assignment) kopiert das Backend passende Qualifikationen aus dem **Pool-Mandanten** in den **Ward-Mandanten** der Rotation:

1. Qualifikationsnamen des Springers im Pool-Tenant lesen (`DoctorQualification` → `Qualification.name`).
2. Im Ward-Tenant Qualifikationen **gleichen Namens** (case-insensitive) finden.
3. Fehlende `DoctorQualification`-Zeilen anlegen für:
   - die `employee_id` der Zuweisung (wird im Ward oft als `ShiftEntry.doctor_id` / Springer-Chip-ID genutzt),
   - verknüpfte lokale `Doctor`-Datensätze (`central_employee_id` / `EmployeeTenantAssignment`).

Es werden **keine** neuen Qualifikations-Definitionen im Ward angelegt — nur Zuordnungen zu bereits existierenden Qualifikationen mit gleichem Namen. Implementierung: `server/utils/rotationQualificationSync.js`.

### Bedarf

| Methode | Pfad | Berechtigung | Beschreibung |
|---------|------|--------------|--------------|
| GET | `/demands` | auth | Bedarf auflisten (Pool: alle, Ward: eigene) |
| POST | `/demands` | ward member | Bedarf anmelden (broadcastet an Admins via SSE) |
| PATCH | `/demands/:demandId` | ward member | Bedarf aktualisieren (z. B. stornieren) |

## Berechtigungssystem

### App-User-Spalten (idempotent migriert)

- `app_users.allowed_rotation_groups`: JSON-Array von Gruppen-IDs, die der User sehen darf.
- `app_users.rotation_admin_groups`: JSON-Array von Gruppen-IDs, für die der User Admin-Rechte hat.

### Helper (`server/utils/rotationGroups.js`)

- `parseAllowedRotationGroups(user)` → `number[]`
- `parseRotationAdminGroups(user)` → `number[]`
- `loadUserRotationContext(req)` → hängt `req.rotationGroups` und `req.rotationAdminGroups` an
- `canReadRotationGroup(req, groupId)` → `boolean`
- `canWriteRotationGroup(req, groupId)` → `boolean`
- `requireRotationGroupReadAccess` / `requireRotationGroupWriteAccess` → Middleware
- `listUserRotationGroups(req)` → sichtbare Gruppen
- `loadVisibleRotationGroupIdsForTenant(req)` → Gruppen-IDs für Mandanten-Scoping
- `resolvePoolTenantId(groupId)` → `pool_tenant_id` der Gruppe
- `getRotationAdminUserIds(groupId)` → User-IDs für SSE-Broadcast

### Bedarf-spezifisch (`server/routes/rotations.js`)

`canReadRotationGroupForDemand` ist **bewusst permisiver** als `canReadRotationGroup`: Wenn `allowed_rotation_groups` leer/null ist, reicht die **Mitgliedschaft** in der Gruppe (Rolle `ward`) für den Lesezugriff auf den eigenen Bedarf. So können Ward-User Bedarf anmelden, ohne explizit in `allowed_rotation_groups` eingetragen zu sein.

## Frontend

### Admin-UI (`src/components/admin/RotationGroupManagement.jsx`)

Separater Tab "Rotationsverbünde" in der Admin-Seite. Bietet:
- Gruppen-CRUD
- Mitgliederverwaltung mit Rollen `pool`/`ward`
- Rotationen-CRUD mit `ward_tenant_id`-Auswahl
- Inline-Timeslot-Editor pro Rotation

### Planungsboard (`src/components/schedule/ScheduleBoard.jsx`)

Neue Sektion **"Pool-Rotationen"** (teal-Farbschema):
- Pool-Mandant sieht alle Rotationen als Zeilen.
- Ward-Mandant sieht nur seine eigene Zeile (über `/visible-rotations`-Scoping).
- Jede Zelle zeigt Timeslot-Sub-Zellen mit:
  - Bedarfs-Badges (orange = offen, grün = erfüllt)
  - Zuweisungs-Chips (Mitarbeitername)
- **Monatsansicht:** Eine Tagesspalte ist dort nur ~38 px breit. Die Sub-Zeile
  kürzt deshalb das Zeitfenster-Kürzel (`Frühdienst` → `Frühdi…`, voller Text im
  Hover der Zeile), zeigt den offenen Bedarf als `+` statt `+Bedarf` und den
  Status nur als Punkt; die Zelle ist `overflow-hidden`, damit nichts über den
  Zellrand läuft. Die Wochenansicht bleibt unverändert.
- Klick auf Zelle öffnet `RotationDemandDialog` (Ward) oder `RotationAssignmentDialog` (Pool).

### Dialoge

- **`RotationDemandDialog.jsx`**: Ward-Staff meldet Bedarf an, zieht ihn zurück oder sieht Erfüllung-Status. Null-Guard nach allen Hooks (Lesson aus V1-Crash).
- **`RotationAssignmentDialog.jsx`**: Pool-Planer weist Springer zu. Nutzt `db.Doctor.list()` für Mitarbeiterauswahl.

### Planungsboard: übernommene Einsätze (`src/components/schedule/releasedRotationBoard.ts`)

Nimmt eine Station einen Springer in einen eigenen Dienst, wird die Zuweisung
freigegeben (`released_at` gesetzt). Auf dem Desktop bleibt der Chip für den
Pool-Planer in der Pool-Zeile sichtbar — nur die Farbe ändert sich (grün, statisch
statt ziehbar). Damit sieht er, dass der Mitarbeiter übernommen/verplant ist,
ohne dass eine zusätzliche Zeile die Übersicht füllt. Ein Hover-Tooltip nennt das
Ziel.

- `GET /visible-rotations` liefert `releasedAssignments` jetzt auch an
  Pool-Mandanten (inkl. `isPoolTenant`-Flag) und reichert jede freigegebene
  Zeile an: `released_tenant_name` (Station aus `db_tokens`) und
  `released_position` (Dienst/Arbeitsplatz aus dem `ShiftEntry` des Station,
  best-effort über `rotationReleasedDestinations.ts`).
- **Pool-Planer** (`canWrite = true`, Desktop): freigegebene Chips werden über
  `visiblePoolReleasedAssignments` in die Zellen gemischt. Sie sind nicht
  ziehbar (`isDragDisabled`), nicht doppelklickbar, und tragen den Tooltip
  „… · übernommen: <Dienst> · <Station>“ (`data-released="true"`).
- **Regulärer Pool-Mitarbeiter/Station**: zeigt den Chip unverändert über den
  Ward-Renderer (gestrichelt grün, Tooltip ebenso).
- **Eigene Einsätze des angemeldeten Mitarbeiters**: weiterhin über
  `/api/rotations/my-assignments` (nur Desktop-Zusatz `releasedRotationBoard`),
  damit der Tag auch dann sichtbar bleibt, wenn die Rotation im eigenen
  Mandanten gar nicht sichtbar ist (z. B. Joker von außerhalb). Bereits über
  `visible-rotations` sichtbare IDs werden ausgefiltert (keine Doppel-Chips/
  Extra-Zeilen).
- Kein Bedarf/Dialog: synthetische Zeilen setzen `canDemand: false`;
  `RotationDemandDialog` öffnet nicht.
- **Telefonansicht** (siehe unten): kein Hover — dort trägt der übernommene Chip
  die Farbe plus das Ziel und Zeitfenster sichtbar im Text. Freigegebene
  Pool-Einsätze werden auch für Pool-Mandanten in die mobilen Rotationszeilen
  gemischt (`mobileRotationAssignments`).
- Das Dashboard („Nächste Dienste“) zeigt denselben Einsatz als Zeile mit Badge
  („Gyn 1“), Zeitfenster und „Übernommen · <Station>“.

### Telefonansicht (`src/components/schedule/MobileScheduleView.tsx`)

Der Plan auf dem Handy baut aus `ShiftEntry`-Zeilen des Mandanten — Pool-Zuweisungen
liegen aber in der Master-DB und waren dort deshalb **überhaupt nicht sichtbar**
(Regression behoben 2026-12-12).

- `ScheduleBoard` gibt `rotationWorkplaces` + `rotationAssignments` an
  `MobileScheduleView` weiter; die Aufbereitung liegt in
  `src/components/schedule/mobileRotationEntries.ts`. Für Pool-Mandanten
  enthält `rotationAssignments` auch die freigegebenen Einsätze
  (`visiblePoolReleasedAssignments`), damit der Pool-Planer sie auf dem Telefon
  weiterhin in der Pool-Zeile sieht.
- **Tagesansicht:** eigener Block, aufgeteilt wie im Desktop-Board — Zeilen des
  Pool-Planers (`canWrite = true`) stehen in **„Rotationen"**, Zeilen der Station
  bzw. des normalen Pool-Mitarbeiters in **„Pool-Rotationen"**. Jede Zelle zeigt
  Name/Kürzel, Zeitfenster (bzw. Override) und bei Abweichung „statt 7–15".
- Der Block erscheint auch an Tagen **ohne** lokale Dienste (statt „Keine
  Einträge für diesen Tag").
- **Woche/Monat** (eine Person): Pool-Einsätze dieser Person erscheinen als Chip
  neben den Dienst-Chips. Der Chip nennt das **Ziel** — die Rotation
  („Gyn 1 7–15") —, nicht den eigenen Namen; der Tooltip ergänzt Slot und
  Abweichung („Gyn 1 · Frühdienst · (8–16:30) – abweichend von 7–15").
  Personen-Zuordnung über `Doctor.id` **und** `Doctor.central_employee_id`,
  damit sowohl reguläre Springer als auch als Joker übergebene
  Stations-Mitarbeiter getroffen werden.
- **Übernommene Einsätze (Release):** Nimmt eine Station den Springer in einen
  eigenen Dienst, wird die Pool-Zuweisung freigegeben und ist damit aus den
  aktiven `visible-rotations.assignments` ausgefiltert — der übernehmende
  Mandant ist für den Mitarbeiter unsichtbar, der Tag wäre im Wochenplan
  ersatzlos verschwunden. Deshalb:
  - **Pool-Planer (Telefon):** `releasedAssignments` aus `visible-rotations`
    werden in die mobilen Rotationen gemischt. Der Chip bleibt in der Pool-Zeile,
    hat die übernommene Farbe (gestrichelt grün) und nennt sichtbar **wo + wann**
    (z. B. „Notaufnahme 7–15“, Karte: „Frühdienst · Notaufnahme · Station Gyn ·
    von der Station übernommen“). Kein Tooltip nötig.
  - **Eigene Einsätze (Mitarbeiter):** `ScheduleBoard` lädt zusätzlich
    `/api/rotations/my-assignments` (`released = true`) und gibt sie als
    `ownReleasedRotationAssignments` an die Telefonansicht (und auf dem Desktop
    über `releasedRotationBoard.ts`, siehe oben). Angezeigt werden sie nur,
    solange die Person der Aufrufer selbst ist (`currentUserDoctorId`) —
    `/my-assignments` ist personenbezogen, eine Teamansicht darf damit nichts
    über Kollegen aussagen. `/my-assignments` liefert dafür ebenfalls
    `released_position` (gleiche Best-effort-Anreicherung wie oben).
  - **Tag:** eigene Zeile in **„Pool-Rotationen“**, Überschrift ist das Ziel
    („Gyn 1“), Untertitel Slot + Ziel/Dienst + „von der Station übernommen“,
    rechts das Zeitfenster.
  - **Woche/Monat:** eigener Chip mit **gestricheltem** Rahmen; Text nennt Ziel
    und Zeit („Notaufnahme 7–15“, sonst Rotationsname „Gyn 1 7–15“), da auf dem
    Telefon kein Hover verfügbar ist.
  - Quelle ist bewusst der persönliche Pfad: Released-Zeilen enthalten fremde
    Mandantendaten und gehören nicht auf das Board des Pool-Planers.
  - `releasedRotationEntriesForDate` nimmt optional bereits sichtbare IDs
    (`excludeIds`), damit ein Chip nicht doppelt erscheint;
    `mergeRotationGroupsByName` hängt den Einsatz in eine bestehende Zeile
    gleichen Namens, statt eine zweite „Gyn 1“-Zeile anzulegen.
  - Realtime: die Freigabe sendet `rotation-demand` zusätzlich an die Accounts
    des betroffenen Mitarbeiters (`resolveEmployeeUserIds`, aufgelöst über
    `app_users.doctor_id` bzw. `EmployeeTenantAssignment` für Joker-IDs);
    `PlanUpdateListener` invalidiert daraufhin auch `['rotations',
    'my-assignments']`.
- Zuweisungen zu nicht sichtbaren Rotationen werden verworfen (kein Leak fremder
  Stationszeilen).

### Realtime (`src/components/PlanUpdateListener.jsx`)

Lauscht auf `rotation-demand`-Events und invalidiert die Rotations-Queries, sodass der Pool-Planer sofort neuen Bedarf sieht.

## Setup-Anleitung

1. **Migrationen ausführen**: Beim Start des Backends werden die Tabellen idempotent erstellt (`masterMigrations.js`).
2. **Rotationsgruppe anlegen** (Admin → "Rotationsverbünde"):
   - Name: z. B. "Gynäkologie Springerpool"
   - Pool-Mandant auswählen
3. **Mitglieder hinzufügen**:
   - Pool-Planer mit Rolle `pool`
   - Stations-Personal mit Rolle `ward`
4. **Rotationen (Workplaces) anlegen**:
   - "Gyn 1" mit `ward_tenant_id` = Mandant der Gyn-1-Station
   - "Gyn 2" mit `ward_tenant_id` = Mandant der Gyn-2-Station
   - "Gyn 3" mit `ward_tenant_id` = Mandant der Gyn-3-Station
5. **Timeslots pro Rotation aktivieren** (falls gewünscht):
   - `timeslots_enabled = true`
   - Timeslots: Früh (07:00–15:00), Mittel (09:00–17:00), Spät (15:00–23:00)
   - Im Planungsboard sind die Zeiten jedes Slots beim Zuweisen editierbar
     (z. B. Früh 07:00–14:00 → 08:00–15:00 bei späterem Beginn).
6. **Bedarf anmelden**: Station öffnet das Planungsboard, klickt auf ihre Zeile → "Springer-Bedarf anmelden".
7. **Bedarf erfüllen**: Pool-Planer sieht den Bedarf (orange Badge), klickt auf die Zelle → Springer zuweisen. Bedarf wird automatisch auf `fulfilled` gesetzt.

## Tests

| Datei | Tests | Beschreibung |
|-------|-------|--------------|
| `server/__tests__/rotationDemand.test.js` | 12 | Whitelist, assertNoOpenDemandForCell, markDemandFulfilledForCell, reopenDemandOnAssignmentDelete, SQL-Injection-Prävention |
| `server/__tests__/rotationGroups.test.js` | 15 | parseAllowedRotationGroups, parseRotationAdminGroups, canReadRotationGroup, canWriteRotationGroup |
| `server/__tests__/timeOfDay.test.js` | 8 | Validierung/Normalisierung von `HH:MM`-Werten für `start_time`/`end_time` |
| `server/__tests__/rotationRelease.test.js` | 8 | Soft-Release und automatischer Rückweg (Mandanten-Scope, fehlende Eingaben) |
| `src/components/schedule/__tests__/poolTimeslotOptions.test.ts` | 6 | Timeslot-Optionen (anpassbar, kein „Individuell"), Grenzen, Nacht-Slots |
| `src/components/schedule/__component_tests__/RotationAssignmentDialog.test.tsx` | 8 | Verfügbarkeits-Markierung, Zeit-Override speichern/zurücksetzen |
| `src/components/schedule/__component_tests__/TimeslotSelectionDialog.test.tsx` | 18 | Kompakte Slot-Liste (keine Doppel-Anzeige), Editor nur für die Auswahl, Override speichern/zurücksetzen, Ende über Slot-Ende, Zeit-Transfer |
| `src/components/schedule/__tests__/rotationTimeDisplay.test.ts` | 12 | Zeit-Rendering und Abweichungserkennung (verkürzt, verschoben, Nacht-Slot, ohne Slot) |
| `src/components/schedule/__tests__/scheduleBoardHelpers.test.ts` | 45 | u. a. `getShiftTimeWindow`: individuelle Zeit, Standard-Zeitfenster, Arbeitsplatz-Default, Nacht-Slot, Teilzeit-Skalierung |
| `src/components/schedule/__tests__/RotationDemandDialog.test.jsx` | 6 | Null-Guard, Create/Cancel/Fulfilled-Modi, Notiz-Textarea, Timeslot-Label |
| `src/components/schedule/__tests__/mobileRotationEntries.test.ts` | 27 | Pool-Zeilen fürs Telefon: Gruppierung, Zeitfenster/Abweichung, Chip-Beschriftung, übernommene (released) Einsätze, Zusammenführen in bestehende Zeilen |
| `src/components/schedule/__component_tests__/MobileScheduleRotations.test.tsx` | 10 | Tages-/Wochenansicht: Pool-Zellen ohne lokale Dienste, Planer- vs. Stationsblock, eigener übernommener Einsatz (Karte + Chip), Sichtbarkeit nur für den Aufrufer |
| `server/__tests__/rotationReleaseNotify.test.ts` | 4 | Auflösung der Mitarbeiter-Accounts beim Release (Doctor-Id, Joker-/Central-Id, Dedupe, Fehlertoleranz) |
| `src/components/schedule/__tests__/releasedRotationBoard.test.ts` | 7 | Desktop-Zeilen für übernommene Einsätze: Wiederverwendung sichtbarer Zeile/Timeslot, synthetische Zeile, Planer-Zeilen ausgeschlossen |
| `src/components/schedule/__tests__/releasedChipDisplay.test.ts` | 5 | Ziel-Label und Tooltip-Text für übernommene Chips |
| `server/__tests__/rotationReleasedDestinations.test.ts` | 5 | Anreicherung von Station/Dienst für freigegebene Einsätze (Best-effort, Fehlertoleranz) |

## Designentscheidungen

1. **Separates System**: Rotationen nutzen eigene `rotation_*`-Tabellen, komplett isoliert von `shared_*`-Tabellen. Keine Beeinträchtigung bestehender Cross-Tenant-Dienste.
2. **Ward sieht nur eigene Zeile**: `/visible-rotations` filtert nach `ward_tenant_id` des anfragenden Mandanten. Pool sieht alle.
3. **Auto-Erfüllung**: Beim Erstellen einer Zuweisung wird offener Bedarf für dieselbe Zelle automatisch auf `fulfilled` gesetzt (`markDemandFulfilledForCell`). Beim Löschen einer Zuweisung wird der Bedarf wieder geöffnet (`reopenDemandOnAssignmentDelete`).
4. **Permissive Bedarfs-Leserechte**: Ward-Mitglieder können Bedarf für ihre Gruppe sehen/anmelden, auch ohne expliziten `allowed_rotation_groups`-Eintrag — Mitgliedschaft reicht.
