# Arbeitsplatz-Verknüpfungen (Workplace Links)

> **Stand:** Juli 2026
> **Status:** Implementiert
> **Bezug:** [TENANT_GROUPS.md](TENANT_GROUPS.md), [SPRINGERPOOL_ROTATION.md](SPRINGERPOOL_ROTATION.md)

## 1. Ziel

CuraFlow verwaltet ärztliche und pflegerische/MTR-Einsatzplanung typischerweise in **getrennten
Mandanten** (Tenants) — z.B. "Radiologie" (ärztlich) und "MTR" (Röntgenassistenz). Beide Seiten
planen denselben physischen Raum, aber mit unterschiedlichen Arbeitsplatz-Namen:

- Radiologie-Tenant: Arbeitsplatz **"CT"**
- MTR-Tenant: Arbeitsplätze **"CT1"** und **"CT2"**

Bislang musste die MTR-Besetzung papierbasiert kommuniziert werden ("früh ausgedruckt vorgelesen").
Mit **Workplace Links** kann ein Master-Admin diese Arbeitsplätze verknüpfen. In der **Tagesansicht**
zeigt CuraFlow dann direkt am Zeilenkopf des ärztlichen "CT" die aktuelle Besetzung von "CT1"/"CT2"
(und umgekehrt) an — **rein lesend**, ohne Mandantengrenzen aufzuweichen.

## 2. Nicht-Ziele

- **Kein** gemeinsamer Schreibzugriff — es wird nichts in eine fremde Tenant-DB geschrieben.
- **Keine** Übertragung von Benutzerrechten zwischen Tenants.
- **Keine** Anzeige in Wochen-/Monatsansicht (bewusst auf die Tagesansicht beschränkt, um die
  Übersicht nicht zu überladen — siehe Entscheidung in der Anforderungsklärung).
- **Keine** Wiederverwendung von `tenant_group`/`shared_workplace` (das ist für *gepoolte*, gemeinsam
  besetzte Dienste gedacht — hier plant jede Seite unabhängig weiter, es wird nur gegenseitig
  angezeigt).

## 3. Datenmodell (Master-DB)

```sql
CREATE TABLE workplace_link_group (
  id INT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(255) NOT NULL,           -- z.B. "CT – ärztlich/MTR"
  description TEXT DEFAULT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE workplace_link_member (
  id VARCHAR(36) PRIMARY KEY,
  link_group_id INT NOT NULL,
  tenant_id VARCHAR(36) NOT NULL,       -- db_tokens.id
  workplace_name VARCHAR(255) NOT NULL, -- exact match against Workplace.name
  created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_wlm_group_tenant_wp (link_group_id, tenant_id, workplace_name),
  FOREIGN KEY (link_group_id) REFERENCES workplace_link_group(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id) REFERENCES db_tokens(id) ON DELETE CASCADE
);
```

Ein `workplace_link_group` kann **beliebig viele** Mitglieder aus **beliebig vielen Tenants**
enthalten (z.B. "CT" ↔ "CT1" ↔ "CT2"). Es gibt **keine** Tabelle für gemeinsame Schichten — die
Besetzung wird bei jedem Request live aus der jeweiligen Tenant-DB gelesen.

## 4. Berechtigungen

- **Verwaltung** (Verknüpfung anlegen/ändern/löschen, Mitglieder hinzufügen/entfernen): **nur
  Master-Admin** (`adminMiddleware`), analog zu `tenant_group`.
- **Lesen der Partner-Besetzung** (`GET /api/workplace-links/visible-links`): jeder authentifizierte
  Nutzer des aktiven Tenants — es gibt bewusst **keine** zusätzliche Allow-List pro Nutzer, weil die
  Sichtbarkeit bereits vollständig durch die Admin-Konfiguration (welche Arbeitsplätze verknüpft
  sind) begrenzt ist, und nur Name + Zeitraum der eingeplanten Person offengelegt werden (keine
  sonstigen Personaldaten).

## 5. Backend

- **Migration**: `server/utils/masterMigrations.js` (Abschnitt "Workplace Links")
- **Util**: `server/utils/workplaceLinks.js`
  - `listWorkplaceLinkGroups(masterDb)` — Admin-Übersicht mit Mitgliedern
  - `loadLinkedWorkplacesForTenant(masterDb, tenantId)` — Map `ownWorkplaceName -> partner[]` für
    den kompletten Tenant in einer Query (vermeidet N+1)
- **Routen**: `server/routes/workplaceLinks.js` (gemountet unter `/api/workplace-links`)
  - `GET /visible-links?from=&to=` — read-only Feed für die Tagesansicht
  - `GET|POST|PATCH|DELETE /` und `/:groupId/members` — Admin-CRUD
  - `GET /tenant-workplaces/:tenantId` — Convenience-Lookup für die Admin-UI-Dropdown

### Ablauf `GET /visible-links`

1. Aktiven Tenant aus `x-db-token` Header auflösen.
2. `loadLinkedWorkplacesForTenant` → welche eigenen Arbeitsplätze haben Partner, und in welchem
   Partner-Tenant?
3. Für jeden Partner-Tenant: kurzlebiger `mysql2`-Pool via `parseDbToken` + `createPool` (wie im
   bestehenden `withTenantDb`-Muster in `groups.ts`/`master.ts`), `SELECT date, position, start_time,
   end_time, Doctor.name, Doctor.role FROM ShiftEntry ... WHERE position IN (...)`. Zusätzlich liest
   `loadPartnerRoleColors` die `role`-Zeilen des Partner-Tenants aus dessen `ColorSetting`-Tabelle
   (fehlende Tabelle = leeres Array).
4. Antwort: `{ linkedWorkplaces: { "<eigener Name>": [{ tenant_name, workplace_name, shifts: [...], doctor_role pro Schicht }] }, partnerRoleColors: { "<partnerTenantId>": [{ name, bg_color, text_color }] } }`.

Es werden **nur** `position`, `start_time`, `end_time`, `date`, `Doctor.name` und `Doctor.role`
gelesen sowie die konfigurierten Rollen-Farben (`name`, `bg_color`, `text_color`) — keine
`doctor_id`, keine sonstigen Personaldaten. Die Rolle wird ausschließlich für die Chip-Farbgebung
verwendet (siehe unten) und ist kein sensibler Zusatz gegenüber dem Namen selbst.

## 6. Frontend

- **Admin-UI**: `src/components/admin/WorkplaceLinkManagement.jsx`, eingebunden als neuer Tab
  "Arbeitsplatz-Links" in `src/pages/Admin.jsx`.
- **Tagesansicht**: `src/components/schedule/ScheduleBoard.tsx` + `useCellRenderers.tsx`
  - Query `['workplace-links', 'visible-links', ...]` — nur aktiv wenn `viewMode === 'day'` oder `'week'`.
  - `renderLinkedWorkplacesPanel(rowName, dateStr)` rendert die Besetzung der Partner-Arbeitsplätze
    **inline neben der eigenen Zelle**: In der Tagesansicht wird die Zelle 50/50 geteilt — links die
    eigene (beschreibbare) Zelle, rechts ein read-only-Panel pro Partner-Arbeitsplatz mit
    eigener Namensspalte (gestaltet wie der Zeilenkopf inkl. Abschnittsfarben) und den
    Namens-Chips der Mitarbeiter je Schicht (oder "nicht besetzt"); Chip-Schriftgröße
    entspricht der Grid-Schriftgröße der eigenen Zellen. Eingebunden in Haupt-Matrix und
    Split-View.
  - **Chip-Farbgebung nach Partner-Tenant:** Jeder Chip trägt die Rolle des Mitarbeiters im
    *Partner*-Tenant (`doctor_role`). Der Renderer löst daraus über `partnerRoleColors` (aus dem
    `/visible-links`-Feed) exakt dieselbe Farbe auf, die dieser Tenant für seine Person-Chips nutzt:
    zuerst die dort konfigurierte Rollenfarbe ("Farben anpassen"), dann die eingebaute Standardpalette
    (`DEFAULT_COLORS.roles`, z.B. blau für Azubis), sonst neutral grau. So sieht man z.B. einen Azubi
    aus dem MTR-Tenant sofort wiedererkennbar blau — ohne dass der eigene Tenant etwas konfigurieren muss.
  - **Wochenansicht**: `renderLinkedWorkplaceCellButton(rowName, dateStr)` zeigt weiterhin einen
    Link2-Button mit Popover in der Zelle (bei Hover). Monatsansicht: keine Anzeige.
  - **Export (nur Tagesansicht)**: Excel und PDF enthalten die Besetzung der
    verknüpften Arbeitsplätze in **eigenen Spalten** nach den Tagesspalten —
    analog zum Inline-Split-Panel, wo jeder Partner eine eigene Namensspalte hat.
    Spaltenkopf ist der Name des Partner-Arbeitsplatzes (bei Namensgleichheit
    über Mandanten ergänzt, z. B. `CT1 (MTR)`); die Zellen enthalten die
    Mitarbeiter je Schicht (z. B. `Dr. X (07:00–15:00)`) oder `nicht besetzt`.
    Nicht verknüpfte Zeilen bleiben in den Partner-Spalten leer.
    - Excel: Der Client sendet `includeLinkedWorkplaces: true` im Body von `POST /api/schedule/export`;
      das Backend lädt die Partner-Schichten über `loadLinkedWorkplaceShiftsForTenant`
      (`server/utils/workplaceLinks.ts`) und baut die Spalten über
      `buildLinkedExportColumns` / `buildLinkedWorkplaceShiftLines`.
      Ein nicht erreichbarer Partner-Tenant bricht den Export nicht ab.
    - PDF: `buildLinkedExportColumns` / `buildLinkedWorkplaceShiftLines`
      (`src/components/schedule/linkedWorkplaceExport.ts`) ergänzen das
      clientseitige PDF-Modell um die zusätzlichen Spalten.
    - Druck: unverändert — das Inline-Panel ist Teil des DOM und wird über die Print-CSS
      (`print:max-h-none print:overflow-visible`) mit ausgedruckt.
- **API-Client**: `src/api/client.ts` — `getVisibleWorkplaceLinks`, `listWorkplaceLinkGroups`,
  `createWorkplaceLinkGroup`, `updateWorkplaceLinkGroup`, `deleteWorkplaceLinkGroup`,
  `addWorkplaceLinkMember`, `removeWorkplaceLinkMember`, `getTenantWorkplaceNames`.

## 7. Sicherheitsaspekte

- Kein `x-db-token` der Gegenseite wird an den Client weitergegeben — Backend baut eigene
  kurzlebige Pools serverseitig aus dem verschlüsselten `db_tokens.token`.
- Verknüpfungen sind rein deklarativ (Name-Matching); ein Tenant kann nicht "erraten", welche
  Arbeitsplätze verknüpft sind, ohne dass ein Master-Admin dies explizit konfiguriert hat.
- Antwortdaten sind auf das Minimum reduziert (Name, Zeitraum, Rolle + deren Farbdefinitionen) —
  siehe Abschnitt 5. Die Rolle ist eine Berufsbezeichnung wie im eigenen Plan sichtbar und dient
  ausschließlich der Chip-Farbgebung; es werden keine weiteren Personaldaten übertragen.
