# Solution Architect (Planning)

- Ticket: #42a1dd2c-3981-4755-b711-0faf88e03caa — Wunsch mit Zeitfenster
- Stage: `planning`
- Status: `done`
- Bearbeiter: Architect-Bot (ai)
- Provider/Modell: `openai_local` / `local`
- Gestartet: 2026-09-24 13:05:17
- Beendet: 2026-09-24 13:19:53
- Dauer: 210454 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Zusammenfassung:** Neues editierbares Arbeitszeitfenster-Feld im Dienstwunsch-Dialog, das dynamisch aus dem WorkplaceTimeslot vorausgefüllt wird, optional überschreibbar ist, in der WishRequest-Tabelle persistiert wird und bei Freigabe in den Wochenplan übernommen wird.

**Aufgabe:**
1. Erstelle eine neue SQL-Migration (029) die requested_time_window_start (TIME, nullable) und requested_time_window_end (TIME, nullable) zur WishRequest-Tabelle hinzufügt.
2. In entityDescriptors.ts: Registriere die beiden neuen Spalten in der WishRequest-Descriptor-Whitelist (erlaubte Schreibspalten), damit dbProxy sie akzeptiert.
3. In WishRequestDialog.tsx: Ergänze WishFormData um optionalen Feld request_time_window_start/end (string, 'HH:MM'). Beim Öffnen des Dialogs hole den WorkplaceTimeslot des gewählten Arbeitsplatzes und setze start_time/end_time als Default-Placeholder. Füge zwei <input type='time'> Felder ein, die nur bei aktiver Änderung an den Submit übergeben werden (leer = Standard verwenden).
4. In wishSubmission.ts: Beim Submit-Call (dbProxy POST für WishRequest) request_time_window_start/end als optionale Felder mitschicken (nur wenn geändert, sonst undefined). In der Approval-Logik (getServiceWishStatus-Flow): Wenn requested_time_window_start/end gesetzt ist, leite daraus die Start-/End-Zeit für die resultierende Shift-Erstellung ab statt den Standard-Timeslot zu verwenden.
5. In WishMonthOverview.tsx: Wenn ein Wunsch ein requested_time_window hat, zeige es zusätzlich an (z.B. als Badge oder Tooltip 'Abweichung: 08:00–16:00 statt 07:00–15:30').

**Change-Kind:** `extend`

**Allowed Files:**
- `server/repos/entityDescriptors.ts`

**Schritte:**
1. **SQL-Migration für neue Spalten**
   - Neue Datei server/migrations/029_add_wishrequest_time_window.sql mit ALTER TABLE WishRequest ADD COLUMN requested_time_window_start TIME NULL, ADD COLUMN requested_time_window_end TIME NULL. Die Spalten sind nullable – NULL bedeutet 'Standard verwenden'.
   - Dateien: server/migrations/029_add_wishrequest_time_window.sql
2. **Entity-Descriptor Whitelist erweitern**
   - In entityDescriptors.ts den WishRequest-Descriptor (vermutlich unter key 'WishRequest' oder 'wishRequest') finden und in der erlaubten Schreibspalten-Liste (fields/allowedFields/whitelist) die Einträge 'requested_time_window_start' und 'requested_time_window_end' ergänzen, damit der dbProxy-POST diese Werte annimmt und persistiert.
   - Dateien: server/repos/entityDescriptors.ts
3. **Dialog-UI: Zeitfenster-Felder + Default-Pre-fill**
   - In WishRequestDialog.tsx: (a) WishFormData um request_time_window_start?: string und request_time_window_end?: string erweitern. (b) Beim Dialog-Open bzw. bei Arbeitsplatz-Wechsel den WorkplaceTimeslot des gewählten Arbeitsplatzes laden (API-Call oder aus bereits geladenem Kontext) und als Default in die time-inputs schreiben. (c) Zwei <input type='time'> mit Label 'Gewünschtes Zeitfenster' einfügen. (d) Beim Submit: Nur senden wenn Werte vom Default abweichen, sonst undefined.
   - Dateien: src/components/wishlist/WishRequestDialog.tsx
4. **Submission + Approval-Logik**
   - In wishSubmission.ts: (a) Beim Erstellen eines Wunsches (dbProxy action=create, entity='WishRequest') request_time_window_start/end als optionale Felder im Payload mitgeben. (b) In der Approval-Logik (getServiceWishStatus): Wenn der Wunsch requested_time_window_start/end gesetzt hat, soll bei der automatischen Wochenplan-Erstellung (sofern vorhanden) diese Zeit statt des Default-Timeslots verwendet werden. Falls die Shift-Erstellung hier nicht direkt passiert, mindestens den Wert an die Freigabe-Struktur durchreichen.
   - Dateien: src/components/wishlist/wishSubmission.ts
5. **Dashboard-Anzeige der Abweichung**
   - In WishMonthOverview.tsx: Beim Rendern eines WishEntry prüfen ob requested_time_window_start und requested_time_window_end gesetzt sind. Falls ja, ein visuelles Indiz anzeigen (z.B. ein kleiner Hinweis/Badge '⏰ 08:00–16:00' neben dem Wunsch oder ein Tooltip 'Abweichung vom Standard'). Stil: dezenter Hinweis, nicht überladen.
   - Dateien: src/components/wishlist/WishMonthOverview.tsx

**Constraints:**
- requested_time_window_start/end sind TIME-Spalten (HH:MM:SS), keine VARCHAR
- Die Spalten sind nullable: NULL = Standard-Arbeitszeit verwenden
- Es existiert KEIN dedizierter Wish-API-Route – alles läuft über dbProxy mit Entity-Descriptor-Pattern
- Cross-Tenant-Wünsche (CentralWishRequest) werden in dieser Iteration NICHT angepasst – Risiko notiert
- Der Default-Wert kommt dynamisch aus WorkplaceTimeslot (nicht hartkodiert)
- Kein Breaking Change an bestehenden Exports von entityDescriptors.ts, wishSubmission.ts, WishRequestDialog.tsx
- HALLUZINIERTE DATEI ENTFERNT: "server/migrations/029_add_wishrequest_time_window.sql" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.
- HALLUZINIERTE DATEI ENTFERNT: "src/components/wishlist/WishRequestDialog.tsx" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.
- HALLUZINIERTE DATEI ENTFERNT: "src/components/wishlist/wishSubmission.ts" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.
- HALLUZINIERTE DATEI ENTFERNT: "src/components/wishlist/WishMonthOverview.tsx" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.

**Symbols to preserve:**
- `server/repos/entityDescriptors.ts` :: `WishRequest (oder wishRequest Descriptor-Key)`
- `src/components/wishlist/WishRequestDialog.tsx` :: `WishFormData`
- `src/components/wishlist/wishSubmission.ts` :: `getServiceWishStatus`
- `src/components/wishlist/wishSubmission.ts` :: `getNoServiceWishStatus`

**Risiken:**
- Cross-Tenant-Wunsch-Sync (centralWishes.ts) wird nicht aktualisiert – bei zentralem Wunschwechsel geht das Zeitfenster evtl. verloren. Muss in Folge-Ticket adressiert werden.
- Die automatische Wochenplan-Übernahme (Anforderung 5) hängt davon ab, ob die Approval-Logik in wishSubmission.ts tatsächlich Shift-Einträge erzeugt oder nur den Status setzt. Falls nur Status: muss der Planer manuell die Abweichung sehen (Anforderung 4) und den Timeslot anpassen – Anforderung 5 dann als 'angezeigt zur manuellen Übernahme' erfüllt.
- WishMonthOverview.tsx könnte das Zeitfenster-Feld im WishEntry-Interface nicht kennen – ggf. Interface-Erweiterung nötig (WishEntry.requested_time_window_start/end?: string).
- Der WorkplaceTimeslot-Lookup im Dialog erfordert ggf. einen zusätzlichen API-Call (GET auf Timeslot-Tabelle) – prüfen ob der bereits im Dialog-Kontext vorhanden ist.
- KONSISTENZ-WARNUNG: Plan erwaehnt "requested_time_window" obwohl der Architect zuvor verifiziert hatte: "requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)". Reviewer/Approver bitte pruefen.
- HALLUZINATION-VERDACHT: "server/migrations/029_add_wishrequest_time_window.sql" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.
- HALLUZINATION-VERDACHT: "src/components/wishlist/WishRequestDialog.tsx" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.
- HALLUZINATION-VERDACHT: "src/components/wishlist/wishSubmission.ts" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.
- HALLUZINATION-VERDACHT: "src/components/wishlist/WishMonthOverview.tsx" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.

**Aufwand:** L

**Verifizierte Fakten (Architect-Tools):**
- WishRequestDialog.tsx existiert mit WishFormData (type, positions, priority, reason, status, admin_comment, range_enabled, range_start, range_end) — KEIN time_window Feld
- WishEntry Interface hat: id, date, type, position, priority, reason, status, admin_comment, range_start, range_end — KEIN time_window
- wishSubmission.ts enthält Approval-Logik (getServiceWishStatus, getNoServiceWishStatus) aber keine time_window-Logik
- Migration 013_add_wishrequest_range_columns.sql existiert (Range-Spalten für Wünsche), aber KEINE requested_time_window Spalte
- Wunsch-UI-Hauptseite ist src/pages/WishList.tsx (Dienstwunsch-Erstellung, Positionen, Tabs)
- src/components/wishlist/ enthält: WishRequestDialog, WishMonthOverview, WishReminderStatus, WishYearView + Helper (wishCellResolution, wishPreferences, wishQualificationFilter, wishSubmission)

_Basierend auf 6 Tool-Call(s)._

**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**
- requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)

**⚠ Konsistenz-Warnungen:**
- Plan erwaehnt `requested_time_window` trotz Verifizierung: _requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)_

## Architect-Tool-Trace

**Verifizierte Fakten:**
- WishRequestDialog.tsx existiert mit WishFormData (type, positions, priority, reason, status, admin_comment, range_enabled, range_start, range_end) — KEIN time_window Feld
- WishEntry Interface hat: id, date, type, position, priority, reason, status, admin_comment, range_start, range_end — KEIN time_window
- wishSubmission.ts enthält Approval-Logik (getServiceWishStatus, getNoServiceWishStatus) aber keine time_window-Logik
- Migration 013_add_wishrequest_range_columns.sql existiert (Range-Spalten für Wünsche), aber KEINE requested_time_window Spalte
- Wunsch-UI-Hauptseite ist src/pages/WishList.tsx (Dienstwunsch-Erstellung, Positionen, Tabs)
- src/components/wishlist/ enthält: WishRequestDialog, WishMonthOverview, WishReminderStatus, WishYearView + Helper (wishCellResolution, wishPreferences, wishQualificationFilter, wishSubmission)

**Verbotene Annahmen** (per Tool geprueft, NICHT vorhanden — nicht im Plan verwenden):
- requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)

**⚠ Konsistenz-Warnungen** (Plan widerspricht eigenen Findings):
- Tokens `requested_time_window` im Plan, obwohl: _requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)_

**Tool-Calls (6):**

### #1 — `grep`
_Ich muss den Dienstwunsch-Dialog (Wishlist/WishRequest) im Frontend finden. Im Repo-Tree sehe ich keine explizite 'wish' Komponente in src/components/. Ich suche per grep nach 'wish' in den src-Pfaden, um die relevante UI-Komponente zu lokalisieren._

Args:
```json
{
  "pattern": "wish|WishRequest|Dienstwunsch",
  "glob": "src/**/*.tsx"
}
```
Result (gekuerzt):
```
src/components/wishlist/WishYearView.tsx:1: [code-search] occupiedWishDates?: Set<string>; onToggle?: (date: Date, wish: WishRequest | null, dateKeys?: string[]) => void; onRangeSelect?: (start: Date, end: Date) => void;
src/components/wishlist/WishYearView.tsx:1: [code-search] // Wait, `getDayStatus` is defined inside `WishYearView` component in the same file. // I need to update `getDayStatus` in `WishYearView` to return the full wish object.
src/pages/DataImport.tsx:1: [code-search] setProgress(85); // Import WishRequest if (data.data.WishRequest && data.data.WishRequest.length > 0) { const entries = data.data.WishRequest.filter((w: any) => w.date && oldToNewDoctorId[w.doctor_id]); addLog(`${entries.length} gültige Wis…
src/pages/Help.tsx:1: [code-search] <p className="text-sm text-slate-600"> Personen mit einem <strong>Dienstwunsch</strong> für diesen Tag werden hervorgehoben. Bei Zuweisung wird der Wunsch automatisch genehmigt. </p>
src/pages/Help.tsx:1: [code-search] <CheckCircle2 className="w-4 h-4" /> Dienstwunsch </h4>
src/pages/WishList.tsx:1: [code-search] } else { // Dienstwunsch: pro gewählter Position — lokal oder Verbund (ct:). const localPositions = positions.filter(p => !isCrossTenantTab(p));
src/pages/WishList.tsx:1: [code-search] <div className="w-3 h-3 bg-green-100 border border-green-500 rounded shrink-0"></div> <span>Dienstwunsch</span> </div>
src/components/admin/AdminSettings.tsx:47: const wishDeadlineMonths: string = settings.find((s: SystemSetting) =
```

### #2 — `list_dir`
_Ich muss den Dienstwunsch-Dialog finden. Es gibt src/pages/WishList.tsx und src/components/wishlist/WishYearView.tsx. Ich brauche den actual Dialog, der zum Erstellen/Bearbeiten eines Wunsches geöffnet wird. Lass mich das Verzeichnis src/components/wishlist/ auflisten._

Args:
```json
{
  "path": "src/components/wishlist"
}
```
Result (gekuerzt):
```
src/components/wishlist/WishMonthOverview.tsx
src/components/wishlist/WishReminderStatus.tsx
src/components/wishlist/WishRequestDialog.tsx
src/components/wishlist/WishYearView.tsx
src/components/wishlist/__tests__/wishCellResolution.test.ts
src/components/wishlist/__tests__/wishPreferences.test.ts
src/components/wishlist/__tests__/wishQualificationFilter.test.ts
src/components/wishlist/__tests__/wishSubmission.test.ts
src/components/wishlist/wishCellResolution.ts
src/components/wishlist/wishPreferences.ts
src/components/wishlist/wishQualificationFilter.ts
src/components/wishlist/wishSubmission.ts
```

### #3 — `read_file`
_Ich habe den WishRequestDialog.tsx gefunden. Jetzt muss ich den Inhalt lesen, um die aktuelle Dialogstruktur, Felder und den Submit-Flow zu verstehen._

Args:
```json
{
  "path": "src/components/wishlist/WishRequestDialog.tsx",
  "start_line": 1,
  "end_line": 200
}
```
Result (gekuerzt):
```
# src/components/wishlist/WishRequestDialog.tsx (Zeilen 1-200)
    1: import { useEffect, useRef, useState } from "react";
    2: import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
    3: import { Button } from "@/components/ui/button";
    4: import { Label } from "@/components/ui/label";
    5: import { Textarea } from "@/components/ui/textarea";
    6: import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
    7: import { Checkbox } from "@/components/ui/checkbox";
    8: import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
    9: import { Input } from "@/components/ui/input";
   10: import { format, addMonths, isBefore, startOfDay, startOfMonth } from "date-fns";
   11: import { de } from "date-fns/locale";
   12: import { CheckCircle2, XCircle, Trash2, AlertCircle, AlertTriangle } from "lucide-react";
   13: import { useQuery } from "@tanstack/react-query";
   14: import { db } from "@/api/client";
   15: import { clampRangeToContract, isDateWithinContract } from '@/components/training/trainingContractUtils';
   16: import type { WishPositionOption } from '@/components/wishlist/wishSubmission';
   17: import type { SystemSetting } from '@/types';
   18: 
   19: interface WishFormData {
   20:     type: string;
   21:     positions: string[];
   22:     priority: string;
   23:     reason: string;
   24:     status: string;
   25:     admin_comment: 
```

### #4 — `read_file`
_Ich muss den Submit-Flow verstehen (wishSubmission.ts) und prüfen, ob 'requested_time_window' oder 'time_window' bereits irgendwo existiert. Das gibt mir Aufschluss über die API-Schnittstelle und das Datenmodell._

Args:
```json
{
  "path": "src/components/wishlist/wishSubmission.ts",
  "start_line": 1,
  "end_line": 150
}
```
Result (gekuerzt):
```
# src/components/wishlist/wishSubmission.ts (Zeilen 1-150)
    1: /**
    2:  * Pure helpers for multi-service wish submissions ("Dienstwünsche für mehrere
    3:  * Dienste"). Kept free of React/API code so the submission logic is unit
    4:  * testable.
    5:  */
    6: 
    7: export interface WishPositionOption {
    8:   /** Tab key: local workplace name or `ct:<shared_workplace_id>`. */
    9:   value: string;
   10:   /** Display label (already stripped of the "Dienst " prefix for ct: tabs). */
   11:   label: string;
   12: }
   13: 
   14: export interface WishApprovalRules {
   15:   service_requires_approval?: boolean;
   16:   no_service_requires_approval?: boolean;
   17:   /** position → requires approval override (by position name / tab key). */
   18:   position_overrides?: Record<string, boolean>;
   19:   auto_create_shift_on_approval?: boolean;
   20: }
   21: 
   22: export interface ApprovalSettingLike {
   23:   key: string;
   24:   value?: string | null;
   25: }
   26: 
   27: const isRecord = (value: unknown): value is Record<string, unknown> =>
   28:   typeof value === 'object' && value !== null && !Array.isArray(value);
   29: 
   30: /** Parse the `wish_approval_rules` system setting; undefined when absent/invalid. */
   31: export const parseApprovalRules = (
   32:   settings: ApprovalSettingLike[],
   33: ): WishApprovalRules | undefined => {
   34:   const raw = settings.find((s) => s.key === 'wish_approval_rules')?.value;
   35:   if (!raw
```

### #5 — `grep`
_Ich muss das Datenmodell der wish_request-Tabelle verifizieren und prüfen ob 'requested_time_window' bereits existiert. Auch der Planer-Dashboard-Abschnitt (wie Wünsche im WishList.tsx angezeigt werden) ist relevant._

Args:
```json
{
  "pattern": "requested_time_window|time_window|wish_request.*CREATE|wish_request.*TABLE|WishRequest.*table",
  "glob": "**/*.sql"
}
```
Result (gekuerzt):
```
server/migrations/004_create_workplace_timeslot_table.sql:1: [code-search] -- Migration: Create WorkplaceTimeslot table for timeslot-based scheduling -- Created: 2026-01-30 -- Feature: Zeitfenster-Besetzung (Timeslots) für Arbeitsplätze
server/migrations/004_create_workplace_timeslot_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS WorkplaceTimeslot ( id VARCHAR(255) PRIMARY KEY,
server/migrations/005_create_timeslot_template_table.sql:1: [code-search] -- Migration: Create TimeslotTemplate table -- Diese Tabelle speichert benutzerdefinierte Timeslot-Templates für Wiederverwendung
server/migrations/005_create_timeslot_template_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS TimeslotTemplate ( id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
server/migrations/011_create_qualification_tables.sql:1: [code-search] -- Table for qualification definitions CREATE TABLE IF NOT EXISTS Qualification ( id VARCHAR(255) PRIMARY KEY,
server/migrations/011_create_qualification_tables.sql:1: [code-search] -- Junction table: Doctor <-> Qualification (many-to-many) CREATE TABLE IF NOT EXISTS DoctorQualification ( id VARCHAR(255) PRIMARY KEY,
server/migrations/013_create_central_holidays.sql:1: [code-search] -- Zentrale Einstellungen für Feiertage/Ferien CREATE TABLE IF NOT EXISTS holiday_settings ( `key` VARCHAR(100) PRIMARY KEY,
server/migrations/013_create_central_holidays.sql:1: [code-search] -- Zentrale manuelle Korrekturen (Feiertage/Ferien hinzufügen oder entfernen) CREATE TABLE IF 
```

### #6 — `read_file`
_Ich muss den Backend-Logikfluss für Wunsch-Freigabe (Approval) prüfen. server/utils/centralWishes.ts ist wahrscheinlich die zentrale Datei für Wunsch-CRUD und Approval. Dort muss ich verstehen: 1) Welche Felder persistiert werden, 2) Was passiert bei Approval (Shift-Erstellung), um Req. 5 zu planen._

Args:
```json
{
  "path": "server/utils/centralWishes.ts",
  "start_line": 1,
  "end_line": 200
}
```
Result (gekuerzt):
```
# server/utils/centralWishes.ts (Zeilen 1-83)
    1: // Central wish storage for cross-tenant (Verbundsdienst) requests.
    2: //
    3: // Mirrors the CentralAbsenceEntry pattern: the data lives in the master DB
    4: // so wishes follow the central employee across tenants, but maintenance is
    5: // done from the tenant frontend (Wunschbox) just like tenant-internal wishes.
    6: //
    7: // See Migration 023 for the canonical schema. This helper is a safety net
    8: // for fresh deploys and is idempotent (CREATE TABLE IF NOT EXISTS).
    9: 
   10: import type { Pool } from 'mysql2/promise';
   11: 
   12: let centralWishTableEnsured = false;
   13: 
   14: /**
   15:  * Ensure the CentralWishRequest table exists in the master DB.
   16:  * Safe to call repeatedly — it is idempotent.
   17:  */
   18: export async function ensureCentralWishTables(masterDb: Pool): Promise<void> {
   19:   if (centralWishTableEnsured) return;
   20:   await masterDb.execute(`
   21:     CREATE TABLE IF NOT EXISTS CentralWishRequest (
   22:       id VARCHAR(36) PRIMARY KEY,
   23:       employee_id VARCHAR(36) NOT NULL,
   24:       shared_workplace_id VARCHAR(36) DEFAULT NULL,
   25:       group_id INT DEFAULT NULL,
   26:       date DATE NOT NULL,
   27:       target_month VARCHAR(7) DEFAULT NULL,
   28:       start_date DATE DEFAULT NULL,
   29:       end_date DATE DEFAULT NULL,
   30:       range_start DATE DEFAULT NULL,
   31:       range_end DATE DEFAULT NULL,
   32:       \`po
```

_Tokens: prompt=47301, completion=2997_

## Vollstaendiges Output-Payload

```json
{
  "summary": "Neues editierbares Arbeitszeitfenster-Feld im Dienstwunsch-Dialog, das dynamisch aus dem WorkplaceTimeslot vorausgefüllt wird, optional überschreibbar ist, in der WishRequest-Tabelle persistiert wird und bei Freigabe in den Wochenplan übernommen wird.",
  "task": "1. Erstelle eine neue SQL-Migration (029) die requested_time_window_start (TIME, nullable) und requested_time_window_end (TIME, nullable) zur WishRequest-Tabelle hinzufügt.\n2. In entityDescriptors.ts: Registriere die beiden neuen Spalten in der WishRequest-Descriptor-Whitelist (erlaubte Schreibspalten), damit dbProxy sie akzeptiert.\n3. In WishRequestDialog.tsx: Ergänze WishFormData um optionalen Feld request_time_window_start/end (string, 'HH:MM'). Beim Öffnen des Dialogs hole den WorkplaceTimeslot des gewählten Arbeitsplatzes und setze start_time/end_time als Default-Placeholder. Füge zwei <input type='time'> Felder ein, die nur bei aktiver Änderung an den Submit übergeben werden (leer = Standard verwenden).\n4. In wishSubmission.ts: Beim Submit-Call (dbProxy POST für WishRequest) request_time_window_start/end als optionale Felder mitschicken (nur wenn geändert, sonst undefined). In der Approval-Logik (getServiceWishStatus-Flow): Wenn requested_time_window_start/end gesetzt ist, leite daraus die Start-/End-Zeit für die resultierende Shift-Erstellung ab statt den Standard-Timeslot zu verwenden.\n5. In WishMonthOverview.tsx: Wenn ein Wunsch ein requested_time_window hat, zeige es zusätzlich an (z.B. als Badge oder Tooltip 'Abweichung: 08:00–16:00 statt 07:00–15:30').",
  "affected_areas": [
    "server/migrations",
    "server/repos/entityDescriptors.ts",
    "src/components/wishlist/WishRequestDialog.tsx",
    "src/components/wishlist/wishSubmission.ts",
    "src/components/wishlist/WishMonthOverview.tsx"
  ],
  "allowed_files": [
    "server/repos/entityDescriptors.ts"
  ],
  "change_kind": "extend",
  "steps": [
    {
      "title": "SQL-Migration für neue Spalten",
      "details": "Neue Datei server/migrations/029_add_wishrequest_time_window.sql mit ALTER TABLE WishRequest ADD COLUMN requested_time_window_start TIME NULL, ADD COLUMN requested_time_window_end TIME NULL. Die Spalten sind nullable – NULL bedeutet 'Standard verwenden'.",
      "files": [
        "server/migrations/029_add_wishrequest_time_window.sql"
      ]
    },
    {
      "title": "Entity-Descriptor Whitelist erweitern",
      "details": "In entityDescriptors.ts den WishRequest-Descriptor (vermutlich unter key 'WishRequest' oder 'wishRequest') finden und in der erlaubten Schreibspalten-Liste (fields/allowedFields/whitelist) die Einträge 'requested_time_window_start' und 'requested_time_window_end' ergänzen, damit der dbProxy-POST diese Werte annimmt und persistiert.",
      "files": [
        "server/repos/entityDescriptors.ts"
      ]
    },
    {
      "title": "Dialog-UI: Zeitfenster-Felder + Default-Pre-fill",
      "details": "In WishRequestDialog.tsx: (a) WishFormData um request_time_window_start?: string und request_time_window_end?: string erweitern. (b) Beim Dialog-Open bzw. bei Arbeitsplatz-Wechsel den WorkplaceTimeslot des gewählten Arbeitsplatzes laden (API-Call oder aus bereits geladenem Kontext) und als Default in die time-inputs schreiben. (c) Zwei <input type='time'> mit Label 'Gewünschtes Zeitfenster' einfügen. (d) Beim Submit: Nur senden wenn Werte vom Default abweichen, sonst undefined.",
      "files": [
        "src/components/wishlist/WishRequestDialog.tsx"
      ]
    },
    {
      "title": "Submission + Approval-Logik",
      "details": "In wishSubmission.ts: (a) Beim Erstellen eines Wunsches (dbProxy action=create, entity='WishRequest') request_time_window_start/end als optionale Felder im Payload mitgeben. (b) In der Approval-Logik (getServiceWishStatus): Wenn der Wunsch requested_time_window_start/end gesetzt hat, soll bei der automatischen Wochenplan-Erstellung (sofern vorhanden) diese Zeit statt des Default-Timeslots verwendet werden. Falls die Shift-Erstellung hier nicht direkt passiert, mindestens den Wert an die Freigabe-Struktur durchreichen.",
      "files": [
        "src/components/wishlist/wishSubmission.ts"
      ]
    },
    {
      "title": "Dashboard-Anzeige der Abweichung",
      "details": "In WishMonthOverview.tsx: Beim Rendern eines WishEntry prüfen ob requested_time_window_start und requested_time_window_end gesetzt sind. Falls ja, ein visuelles Indiz anzeigen (z.B. ein kleiner Hinweis/Badge '⏰ 08:00–16:00' neben dem Wunsch oder ein Tooltip 'Abweichung vom Standard'). Stil: dezenter Hinweis, nicht überladen.",
      "files": [
        "src/components/wishlist/WishMonthOverview.tsx"
      ]
    }
  ],
  "symbols_to_preserve": [
    {
      "path": "server/repos/entityDescriptors.ts",
      "symbol": "WishRequest (oder wishRequest Descriptor-Key)"
    },
    {
      "path": "src/components/wishlist/WishRequestDialog.tsx",
      "symbol": "WishFormData"
    },
    {
      "path": "src/components/wishlist/wishSubmission.ts",
      "symbol": "getServiceWishStatus"
    },
    {
      "path": "src/components/wishlist/wishSubmission.ts",
      "symbol": "getNoServiceWishStatus"
    }
  ],
  "constraints": [
    "requested_time_window_start/end sind TIME-Spalten (HH:MM:SS), keine VARCHAR",
    "Die Spalten sind nullable: NULL = Standard-Arbeitszeit verwenden",
    "Es existiert KEIN dedizierter Wish-API-Route – alles läuft über dbProxy mit Entity-Descriptor-Pattern",
    "Cross-Tenant-Wünsche (CentralWishRequest) werden in dieser Iteration NICHT angepasst – Risiko notiert",
    "Der Default-Wert kommt dynamisch aus WorkplaceTimeslot (nicht hartkodiert)",
    "Kein Breaking Change an bestehenden Exports von entityDescriptors.ts, wishSubmission.ts, WishRequestDialog.tsx",
    "HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_wishrequest_time_window.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.",
    "HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishRequestDialog.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.",
    "HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/wishSubmission.ts\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.",
    "HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishMonthOverview.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert."
  ],
  "risks": [
    "Cross-Tenant-Wunsch-Sync (centralWishes.ts) wird nicht aktualisiert – bei zentralem Wunschwechsel geht das Zeitfenster evtl. verloren. Muss in Folge-Ticket adressiert werden.",
    "Die automatische Wochenplan-Übernahme (Anforderung 5) hängt davon ab, ob die Approval-Logik in wishSubmission.ts tatsächlich Shift-Einträge erzeugt oder nur den Status setzt. Falls nur Status: muss der Planer manuell die Abweichung sehen (Anforderung 4) und den Timeslot anpassen – Anforderung 5 dann als 'angezeigt zur manuellen Übernahme' erfüllt.",
    "WishMonthOverview.tsx könnte das Zeitfenster-Feld im WishEntry-Interface nicht kennen – ggf. Interface-Erweiterung nötig (WishEntry.requested_time_window_start/end?: string).",
    "Der WorkplaceTimeslot-Lookup im Dialog erfordert ggf. einen zusätzlichen API-Call (GET auf Timeslot-Tabelle) – prüfen ob der bereits im Dialog-Kontext vorhanden ist.",
    "KONSISTENZ-WARNUNG: Plan erwaehnt \"requested_time_window\" obwohl der Architect zuvor verifiziert hatte: \"requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)\". Reviewer/Approver bitte pruefen.",
    "HALLUZINATION-VERDACHT: \"server/migrations/029_add_wishrequest_time_window.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
    "HALLUZINATION-VERDACHT: \"src/components/wishlist/WishRequestDialog.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
    "HALLUZINATION-VERDACHT: \"src/components/wishlist/wishSubmission.ts\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
    "HALLUZINATION-VERDACHT: \"src/components/wishlist/WishMonthOverview.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden."
  ],
  "estimated_effort": "L",
  "open_questions": [],
  "architect_explore": {
    "findings": [
      "WishRequestDialog.tsx existiert mit WishFormData (type, positions, priority, reason, status, admin_comment, range_enabled, range_start, range_end) — KEIN time_window Feld",
      "WishEntry Interface hat: id, date, type, position, priority, reason, status, admin_comment, range_start, range_end — KEIN time_window",
      "wishSubmission.ts enthält Approval-Logik (getServiceWishStatus, getNoServiceWishStatus) aber keine time_window-Logik",
      "Migration 013_add_wishrequest_range_columns.sql existiert (Range-Spalten für Wünsche), aber KEINE requested_time_window Spalte",
      "Wunsch-UI-Hauptseite ist src/pages/WishList.tsx (Dienstwunsch-Erstellung, Positionen, Tabs)",
      "src/components/wishlist/ enthält: WishRequestDialog, WishMonthOverview, WishReminderStatus, WishYearView + Helper (wishCellResolution, wishPreferences, wishQualificationFilter, wishSubmission)"
    ],
    "non_existent": [
      "requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)"
    ],
    "consistency_violations": [
      {
        "entry": "requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)",
        "hit_tokens": [
          "requested_time_window"
        ]
      }
    ],
    "tree_validation_warnings": [
      "HALLUZINATION-VERDACHT: \"server/migrations/029_add_wishrequest_time_window.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
      "HALLUZINATION-VERDACHT: \"src/components/wishlist/WishRequestDialog.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
      "HALLUZINATION-VERDACHT: \"src/components/wishlist/wishSubmission.ts\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.",
      "HALLUZINATION-VERDACHT: \"src/components/wishlist/WishMonthOverview.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden."
    ],
    "evidence_probe": {
      "required": false,
      "found": false,
      "terms": [],
      "paths": [],
      "findings": [],
      "trace": []
    },
    "evidence_violations": [],
    "tool_calls": [
      {
        "iteration": 1,
        "thought": "Ich muss den Dienstwunsch-Dialog (Wishlist/WishRequest) im Frontend finden. Im Repo-Tree sehe ich keine explizite 'wish' Komponente in src/components/. Ich suche per grep nach 'wish' in den src-Pfaden, um die relevante UI-Komponente zu lokalisieren.",
        "tool": "grep",
        "args": {
          "pattern": "wish|WishRequest|Dienstwunsch",
          "glob": "src/**/*.tsx"
        },
        "result": "src/components/wishlist/WishYearView.tsx:1: [code-search] occupiedWishDates?: Set<string>; onToggle?: (date: Date, wish: WishRequest | null, dateKeys?: string[]) => void; onRangeSelect?: (start: Date, end: Date) => void;\nsrc/components/wishlist/WishYearView.tsx:1: [code-search] // Wait, `getDayStatus` is defined inside `WishYearView` component in the same file. // I need to update `getDayStatus` in `WishYearView` to return the full wish object.\nsrc/pages/DataImport.tsx:1: [code-search] setProgress(85); // Import WishRequest if (data.data.WishRequest && data.data.WishRequest.length > 0) { const entries = data.data.WishRequest.filter((w: any) => w.date && oldToNewDoctorId[w.doctor_id]); addLog(`${entries.length} gültige Wis…\nsrc/pages/Help.tsx:1: [code-search] <p className=\"text-sm text-slate-600\"> Personen mit einem <strong>Dienstwunsch</strong> für diesen Tag werden hervorgehoben. Bei Zuweisung wird der Wunsch automatisch genehmigt. </p>\nsrc/pages/Help.tsx:1: [code-search] <CheckCircle2 className=\"w-4 h-4\" /> Dienstwunsch </h4>\nsrc/pages/WishList.tsx:1: [code-search] } else { // Dienstwunsch: pro gewählter Position — lokal oder Verbund (ct:). const localPositions = positions.filter(p => !isCrossTenantTab(p));\nsrc/pages/WishList.tsx:1: [code-search] <div className=\"w-3 h-3 bg-green-100 border border-green-500 rounded shrink-0\"></div> <span>Dienstwunsch</span> </div>\nsrc/components/admin/AdminSettings.tsx:47: const wishDeadlineMonths: string = settings.find((s: SystemSetting) => s.key === 'wish_deadline_months')?.value || '';\nsrc/components/admin/AdminSettings.tsx:48: const wishReminderEnabled: boolean = settings.find((s: SystemSetting) => s.key === 'wish_reminder_email_enabled')?.value === 'true';\nsrc/components/admin/AdminSettings.tsx:51: const approvalSettingRaw: string | undefined = settings.find((s: SystemSetting) => s.key === 'wish_approval_rules')?.value ?? undefined;\nsrc/components/admin/AdminSettings.tsx:98: onChange={(e: React.ChangeEvent<HTMLInputElement>) => { updateSettingMutation.mutate({ key: 'wish_deadline_months', value: e.target.value }); }}\nsrc/components/admin/AdminSettings.tsx:117: <Label htmlFor=\"wish-reminder-email\" className=\"cursor-pointer flex items-center gap-2 text-slate-900\">\nsrc/components/admin/SystemLogs.tsx:274: <SelectItem value=\"wish_request\">Dienstwünsche</SelectItem>\nsrc/components/admin/__component_tests__/AdminSmoke.test.tsx:127: { id: 1, key: 'wish_deadline_months', value: '2' },\nsrc/components/admin/__component_tests__/AdminSmoke.test.tsx:128: { id: 2, key: 'wish_approval_rules', value: JSON.stringify({ service_requires_approval: true, no_service_requires_approval: false, position_overrides: {}, auto_create_shift_on_approval: false }) },\nsrc/components/admin/__component_tests__/AdminSmoke.test.tsx:200: expect(screen.getByTestId('admin-settings-wish-deadline-months')).toBeInTheDocument();\nsrc/components/admin/AdminSettings.tsx:56: auto_create_shift_on_approval: false // If true, automatically create shift entry when wish is approved\nsrc/components/admin/AdminSettings.tsx:61: key: 'wish_approval_rules',\nsrc/components/admin/AdminSettings.tsx:95: data-testid=\"admin-settings-wish-deadline-months\"\nsrc/components/admin/AdminSettings.tsx:97: value={wishDeadlineMonths}\nsrc/components/admin/AdminSettings.tsx:104: {wishDeadlineMonths && parseInt(wishDeadlineMonths) > 0 && (\nsrc/components/admin/AdminSettings.tsx:107: id=\"wish-reminder-email\"\nsrc/components/admin/AdminSettings.tsx:108: data-testid=\"admin-settings-wish-reminder-email\"\nsrc/components/admin/AdminSettings.tsx:109: checked={wishReminderEnabled}\nsrc/components/admin/AdminSettings.tsx:111: key: 'wish_reminder_email_enabled',\nsrc/components/admin/AdminSettings.tsx:178: <p className=\"font-medium text-slate-900\">Dienstwunsch</p>\nsrc/components/admin/AdminSettings.tsx:228: Überschreibt die allgemeine Regel für \"Dienstwunsch\". Deaktiviert = keine Genehmigung nötig für diese Position.\nsrc/components/admin/DatabaseManagement.tsx:248: Folgende Tab",
        "error": null
      },
      {
        "iteration": 2,
        "thought": "Ich muss den Dienstwunsch-Dialog finden. Es gibt src/pages/WishList.tsx und src/components/wishlist/WishYearView.tsx. Ich brauche den actual Dialog, der zum Erstellen/Bearbeiten eines Wunsches geöffnet wird. Lass mich das Verzeichnis src/components/wishlist/ auflisten.",
        "tool": "list_dir",
        "args": {
          "path": "src/components/wishlist"
        },
        "result": "src/components/wishlist/WishMonthOverview.tsx\nsrc/components/wishlist/WishReminderStatus.tsx\nsrc/components/wishlist/WishRequestDialog.tsx\nsrc/components/wishlist/WishYearView.tsx\nsrc/components/wishlist/__tests__/wishCellResolution.test.ts\nsrc/components/wishlist/__tests__/wishPreferences.test.ts\nsrc/components/wishlist/__tests__/wishQualificationFilter.test.ts\nsrc/components/wishlist/__tests__/wishSubmission.test.ts\nsrc/components/wishlist/wishCellResolution.ts\nsrc/components/wishlist/wishPreferences.ts\nsrc/components/wishlist/wishQualificationFilter.ts\nsrc/components/wishlist/wishSubmission.ts",
        "error": null
      },
      {
        "iteration": 3,
        "thought": "Ich habe den WishRequestDialog.tsx gefunden. Jetzt muss ich den Inhalt lesen, um die aktuelle Dialogstruktur, Felder und den Submit-Flow zu verstehen.",
        "tool": "read_file",
        "args": {
          "path": "src/components/wishlist/WishRequestDialog.tsx",
          "start_line": 1,
          "end_line": 200
        },
        "result": "# src/components/wishlist/WishRequestDialog.tsx (Zeilen 1-200)\n    1: import { useEffect, useRef, useState } from \"react\";\n    2: import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from \"@/components/ui/dialog\";\n    3: import { Button } from \"@/components/ui/button\";\n    4: import { Label } from \"@/components/ui/label\";\n    5: import { Textarea } from \"@/components/ui/textarea\";\n    6: import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from \"@/components/ui/select\";\n    7: import { Checkbox } from \"@/components/ui/checkbox\";\n    8: import { RadioGroup, RadioGroupItem } from \"@/components/ui/radio-group\";\n    9: import { Input } from \"@/components/ui/input\";\n   10: import { format, addMonths, isBefore, startOfDay, startOfMonth } from \"date-fns\";\n   11: import { de } from \"date-fns/locale\";\n   12: import { CheckCircle2, XCircle, Trash2, AlertCircle, AlertTriangle } from \"lucide-react\";\n   13: import { useQuery } from \"@tanstack/react-query\";\n   14: import { db } from \"@/api/client\";\n   15: import { clampRangeToContract, isDateWithinContract } from '@/components/training/trainingContractUtils';\n   16: import type { WishPositionOption } from '@/components/wishlist/wishSubmission';\n   17: import type { SystemSetting } from '@/types';\n   18: \n   19: interface WishFormData {\n   20:     type: string;\n   21:     positions: string[];\n   22:     priority: string;\n   23:     reason: string;\n   24:     status: string;\n   25:     admin_comment: string;\n   26:     range_enabled: boolean;\n   27:     range_start: string;\n   28:     range_end: string;\n   29: }\n   30: \n   31: interface WishEntry {\n   32:     id?: string;\n   33:     date?: string;\n   34:     type?: string;\n   35:     position?: string;\n   36:     priority?: string;\n   37:     reason?: string;\n   38:     status?: string;\n   39:     admin_comment?: string;\n   40:     range_start?: string;\n   41:     range_end?: string;\n   42: }\n   43: \n   44: interface ContractInfo {\n   45:     contractStart?: string | Date;\n   46:     contractEnd?: string | Date;\n   47:     contractRangeLabel?: string;\n   48: }\n   49: \n   50: interface WishRequestDialogProps {\n   51:     isOpen: boolean;\n   52:     onClose: () => void;\n   53:     wish?: WishEntry;\n   54:     date?: Date | string;\n   55:     doctorName?: string;\n   56:     contractInfo?: ContractInfo;\n   57:     isReadOnly?: boolean;\n   58:     isAdmin?: boolean;\n   59:     canApprove?: boolean;\n   60:     onSave: (data: WishFormData) => void;\n   61:     onDelete: () => void;\n   62:     activePosition?: string;\n   63:     positions?: WishPositionOption[];\n   64:     initialDraft?: Partial<WishFormData>;\n   65:     rangeWishes?: WishEntry[];\n   66: }\n   67: \n   68: export default function WishRequestDialog({ \n   69:     isOpen, \n   70:     onClose, \n   71:     wish, \n   72:     date, \n   73:     doctorName, \n   74:     contractInfo,\n   75:     isReadOnly, \n   76:     isAdmin, \n   77:     canApprove = false,\n   78:     onSave, \n   79:     onDelete,\n   80:     activePosition,\n   81:     positions = [],\n   82:     initialDraft,\n   83:     rangeWishes\n   84: }: WishRequestDialogProps) {\n   85:     const dialogContentRef = useRef<HTMLDivElement | null>(null);\n   86:     const [formData, setFormData] = useState<WishFormData>({\n   87:         type: 'service',\n   88:         positions: [],\n   89:         priority: 'medium',\n   90:         reason: '',\n   91:         status: 'pending',\n   92:         admin_comment: '',\n   93:         range_enabled: false,\n   94:         range_start: '',\n   95:         range_end: ''\n   96:     });\n   97: \n   98:     const { data: settings = [] } = useQuery({\n   99:         queryKey: ['systemSettings'],\n  100:         queryFn: () => db.SystemSetting.list(),\n  101:     });\n  102: \n  103:     const deadlineMonths = (settings).find((s: SystemSetting) => s.key === 'wish_deadline_months')?.value;\n  104:     const isDeadlineRestricted = !isAdmin && deadlineMonths && !isNaN(parseInt(deadlin",
        "error": null
      },
      {
        "iteration": 4,
        "thought": "Ich muss den Submit-Flow verstehen (wishSubmission.ts) und prüfen, ob 'requested_time_window' oder 'time_window' bereits irgendwo existiert. Das gibt mir Aufschluss über die API-Schnittstelle und das Datenmodell.",
        "tool": "read_file",
        "args": {
          "path": "src/components/wishlist/wishSubmission.ts",
          "start_line": 1,
          "end_line": 150
        },
        "result": "# src/components/wishlist/wishSubmission.ts (Zeilen 1-150)\n    1: /**\n    2:  * Pure helpers for multi-service wish submissions (\"Dienstwünsche für mehrere\n    3:  * Dienste\"). Kept free of React/API code so the submission logic is unit\n    4:  * testable.\n    5:  */\n    6: \n    7: export interface WishPositionOption {\n    8:   /** Tab key: local workplace name or `ct:<shared_workplace_id>`. */\n    9:   value: string;\n   10:   /** Display label (already stripped of the \"Dienst \" prefix for ct: tabs). */\n   11:   label: string;\n   12: }\n   13: \n   14: export interface WishApprovalRules {\n   15:   service_requires_approval?: boolean;\n   16:   no_service_requires_approval?: boolean;\n   17:   /** position → requires approval override (by position name / tab key). */\n   18:   position_overrides?: Record<string, boolean>;\n   19:   auto_create_shift_on_approval?: boolean;\n   20: }\n   21: \n   22: export interface ApprovalSettingLike {\n   23:   key: string;\n   24:   value?: string | null;\n   25: }\n   26: \n   27: const isRecord = (value: unknown): value is Record<string, unknown> =>\n   28:   typeof value === 'object' && value !== null && !Array.isArray(value);\n   29: \n   30: /** Parse the `wish_approval_rules` system setting; undefined when absent/invalid. */\n   31: export const parseApprovalRules = (\n   32:   settings: ApprovalSettingLike[],\n   33: ): WishApprovalRules | undefined => {\n   34:   const raw = settings.find((s) => s.key === 'wish_approval_rules')?.value;\n   35:   if (!raw) return undefined;\n   36: \n   37:   try {\n   38:     const parsed: unknown = JSON.parse(raw);\n   39:     if (!isRecord(parsed)) return undefined;\n   40: \n   41:     const overrides = parsed.position_overrides;\n   42:     const positionOverrides: Record<string, boolean> | undefined = (() => {\n   43:       if (!isRecord(overrides)) return undefined;\n   44:       const result: Record<string, boolean> = {};\n   45:       for (const [key, value] of Object.entries(overrides)) {\n   46:         if (typeof value === 'boolean') result[key] = value;\n   47:       }\n   48:       return Object.keys(result).length > 0 ? result : undefined;\n   49:     })();\n   50: \n   51:     return {\n   52:       service_requires_approval:\n   53:         typeof parsed.service_requires_approval === 'boolean'\n   54:           ? parsed.service_requires_approval\n   55:           : undefined,\n   56:       no_service_requires_approval:\n   57:         typeof parsed.no_service_requires_approval === 'boolean'\n   58:           ? parsed.no_service_requires_approval\n   59:           : undefined,\n   60:       position_overrides: positionOverrides,\n   61:       auto_create_shift_on_approval:\n   62:         typeof parsed.auto_create_shift_on_approval === 'boolean'\n   63:           ? parsed.auto_create_shift_on_approval\n   64:           : undefined,\n   65:     };\n   66:   } catch {\n   67:     return undefined;\n   68:   }\n   69: };\n   70: \n   71: /**\n   72:  * Effective status for a NEW service wish (non-admin submit). Admins always\n   73:  * decide explicitly in the dialog.\n   74:  */\n   75: export const getServiceWishStatus = (\n   76:   position: string,\n   77:   rules: WishApprovalRules | undefined,\n   78:   isAdmin: boolean,\n   79: ): 'pending' | 'approved' => {\n   80:   if (isAdmin) return 'pending';\n   81:   if (!rules) return 'pending'; // default: approval required\n   82:   const override = rules.position_overrides?.[position];\n   83:   if (override !== undefined) return override ? 'pending' : 'approved';\n   84:   return rules.service_requires_approval === false ? 'approved' : 'pending';\n   85: };\n   86: \n   87: /** Effective status for a NEW \"Kein Dienst\" wish (non-admin submit). */\n   88: export const getNoServiceWishStatus = (\n   89:   rules: WishApprovalRules | undefined,\n   90:   isAdmin: boolean,\n   91: ): 'pending' | 'approved' => {\n   92:   if (isAdmin) return 'pending';\n   93:   if (!rules) return 'pending';\n   94:   return rules.no_service_requires_approval === false ? 'approved' : 'pen",
        "error": null
      },
      {
        "iteration": 5,
        "thought": "Ich muss das Datenmodell der wish_request-Tabelle verifizieren und prüfen ob 'requested_time_window' bereits existiert. Auch der Planer-Dashboard-Abschnitt (wie Wünsche im WishList.tsx angezeigt werden) ist relevant.",
        "tool": "grep",
        "args": {
          "pattern": "requested_time_window|time_window|wish_request.*CREATE|wish_request.*TABLE|WishRequest.*table",
          "glob": "**/*.sql"
        },
        "result": "server/migrations/004_create_workplace_timeslot_table.sql:1: [code-search] -- Migration: Create WorkplaceTimeslot table for timeslot-based scheduling -- Created: 2026-01-30 -- Feature: Zeitfenster-Besetzung (Timeslots) für Arbeitsplätze\nserver/migrations/004_create_workplace_timeslot_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS WorkplaceTimeslot ( id VARCHAR(255) PRIMARY KEY,\nserver/migrations/005_create_timeslot_template_table.sql:1: [code-search] -- Migration: Create TimeslotTemplate table -- Diese Tabelle speichert benutzerdefinierte Timeslot-Templates für Wiederverwendung\nserver/migrations/005_create_timeslot_template_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS TimeslotTemplate ( id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),\nserver/migrations/011_create_qualification_tables.sql:1: [code-search] -- Table for qualification definitions CREATE TABLE IF NOT EXISTS Qualification ( id VARCHAR(255) PRIMARY KEY,\nserver/migrations/011_create_qualification_tables.sql:1: [code-search] -- Junction table: Doctor <-> Qualification (many-to-many) CREATE TABLE IF NOT EXISTS DoctorQualification ( id VARCHAR(255) PRIMARY KEY,\nserver/migrations/013_create_central_holidays.sql:1: [code-search] -- Zentrale Einstellungen für Feiertage/Ferien CREATE TABLE IF NOT EXISTS holiday_settings ( `key` VARCHAR(100) PRIMARY KEY,\nserver/migrations/013_create_central_holidays.sql:1: [code-search] -- Zentrale manuelle Korrekturen (Feiertage/Ferien hinzufügen oder entfernen) CREATE TABLE IF NOT EXISTS custom_holidays ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/015_create_cowork_invite_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS CoWorkInvite ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/015_create_cowork_invite_table.sql:1: [code-search] expires_date TIMESTAMP NULL, created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,\nserver/migrations/015_create_cowork_invite_table.sql:1: [code-search] ALTER TABLE app_users ADD COLUMN IF NOT EXISTS last_seen_at DATETIME DEFAULT NULL; CREATE TABLE IF NOT EXISTS CoWorkInvite ( id VARCHAR(36) PRIMARY KEY, room_name VARCHAR(128) NOT NULL, tenant_slug VARCHAR(64) NOT NULL, inviter_user_id VARC…\nserver/migrations/016_create_schedule_block_table.sql:1: [code-search] -- type = 'block' (gesperrt, kein Drag & Drop) oder 'info' (nur Information, kein Lock) CREATE TABLE IF NOT EXISTS ScheduleBlock ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/016_create_schedule_block_table.sql:1: [code-search] type VARCHAR(10) DEFAULT 'block', created_by VARCHAR(255) DEFAULT NULL, created_date DATETIME DEFAULT CURRENT_TIMESTAMP,\nserver/migrations/016_create_schedule_block_table.sql:1: [code-search] -- ScheduleBlock: Zellen im Wochenplan sperren (z.B. Wartung, Defekt) -- type = 'block' (gesperrt, kein Drag & Drop) oder 'info' (nur Information, kein Lock) CREATE TABLE IF NOT EXISTS ScheduleBlock ( id VARCHAR(36) PRIMARY KEY, date DATE N…\nserver/migrations/023_create_central_wish_request.sql:1: [code-search] CREATE TABLE IF NOT EXISTS CentralWishRequest ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/023_create_central_wish_request.sql:1: [code-search] approved_date DATETIME DEFAULT NULL, created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3), updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),\nserver/migrations/024_create_staffing_plan_note_table.sql:1: [code-search] -- Migration: Create StaffingPlanNote table for yearly employee notes in staffing plan -- Created: 2026-06-25 -- Feature: Freifeld für Notizen pro Mitarbeiter im Stellenplan (z.B. \"Plant in Elternzeit zu gehen\")\nserver/migrations/024_create_staffing_plan_note_table.sql:1: [code-search] CREATE TABLE IF NOT EXISTS StaffingPlanNote ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/028_create_absence_request.sql:1: [code-search] CREATE TABLE IF NOT EXISTS AbsenceRequest ( id VARCHAR(36) PRIMARY KEY,\nserver/migrations/028_create_absence_request.sql:1: [code-s",
        "error": null
      },
      {
        "iteration": 6,
        "thought": "Ich muss den Backend-Logikfluss für Wunsch-Freigabe (Approval) prüfen. server/utils/centralWishes.ts ist wahrscheinlich die zentrale Datei für Wunsch-CRUD und Approval. Dort muss ich verstehen: 1) Welche Felder persistiert werden, 2) Was passiert bei Approval (Shift-Erstellung), um Req. 5 zu planen.",
        "tool": "read_file",
        "args": {
          "path": "server/utils/centralWishes.ts",
          "start_line": 1,
          "end_line": 200
        },
        "result": "# server/utils/centralWishes.ts (Zeilen 1-83)\n    1: // Central wish storage for cross-tenant (Verbundsdienst) requests.\n    2: //\n    3: // Mirrors the CentralAbsenceEntry pattern: the data lives in the master DB\n    4: // so wishes follow the central employee across tenants, but maintenance is\n    5: // done from the tenant frontend (Wunschbox) just like tenant-internal wishes.\n    6: //\n    7: // See Migration 023 for the canonical schema. This helper is a safety net\n    8: // for fresh deploys and is idempotent (CREATE TABLE IF NOT EXISTS).\n    9: \n   10: import type { Pool } from 'mysql2/promise';\n   11: \n   12: let centralWishTableEnsured = false;\n   13: \n   14: /**\n   15:  * Ensure the CentralWishRequest table exists in the master DB.\n   16:  * Safe to call repeatedly — it is idempotent.\n   17:  */\n   18: export async function ensureCentralWishTables(masterDb: Pool): Promise<void> {\n   19:   if (centralWishTableEnsured) return;\n   20:   await masterDb.execute(`\n   21:     CREATE TABLE IF NOT EXISTS CentralWishRequest (\n   22:       id VARCHAR(36) PRIMARY KEY,\n   23:       employee_id VARCHAR(36) NOT NULL,\n   24:       shared_workplace_id VARCHAR(36) DEFAULT NULL,\n   25:       group_id INT DEFAULT NULL,\n   26:       date DATE NOT NULL,\n   27:       target_month VARCHAR(7) DEFAULT NULL,\n   28:       start_date DATE DEFAULT NULL,\n   29:       end_date DATE DEFAULT NULL,\n   30:       range_start DATE DEFAULT NULL,\n   31:       range_end DATE DEFAULT NULL,\n   32:       \\`position\\` VARCHAR(255) DEFAULT NULL,\n   33:       type VARCHAR(50) DEFAULT 'service',\n   34:       status VARCHAR(32) DEFAULT 'pending',\n   35:       priority VARCHAR(32) DEFAULT 'medium',\n   36:       reason TEXT DEFAULT NULL,\n   37:       admin_comment TEXT DEFAULT NULL,\n   38:       comment TEXT DEFAULT NULL,\n   39:       user_viewed TINYINT(1) DEFAULT 0,\n   40:       approved_by VARCHAR(255) DEFAULT NULL,\n   41:       approved_date DATETIME DEFAULT NULL,\n   42:       created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),\n   43:       updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),\n   44:       created_by VARCHAR(255) DEFAULT NULL,\n   45:       source_tenant_id VARCHAR(36) DEFAULT NULL,\n   46:       source_tenant_doctor_id VARCHAR(255) DEFAULT NULL,\n   47:       UNIQUE KEY uk_central_wish_employee_wp_date (employee_id, shared_workplace_id, date),\n   48:       INDEX idx_central_wish_employee (employee_id),\n   49:       INDEX idx_central_wish_workplace (shared_workplace_id),\n   50:       INDEX idx_central_wish_date (date),\n   51:       INDEX idx_central_wish_status (status)\n   52:     ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci\n   53:   `);\n   54:   centralWishTableEnsured = true;\n   55: }\n   56: \n   57: // Whitelist of columns the API is allowed to write. Anything outside this\n   58: // set is rejected — never spread req.body straight into an INSERT/UPDATE.\n   59: export const CENTRAL_WISH_WRITABLE_COLUMNS = new Set([\n   60:   'employee_id',\n   61:   'shared_workplace_id',\n   62:   'group_id',\n   63:   'date',\n   64:   'target_month',\n   65:   'start_date',\n   66:   'end_date',\n   67:   'range_start',\n   68:   'range_end',\n   69:   'position',\n   70:   'type',\n   71:   'status',\n   72:   'priority',\n   73:   'reason',\n   74:   'admin_comment',\n   75:   'comment',\n   76:   'user_viewed',\n   77:   'approved_by',\n   78:   'approved_date',\n   79:   'source_tenant_id',\n   80:   'source_tenant_doctor_id',\n   81:   'created_by',\n   82: ]);\n   83: ",
        "error": null
      }
    ],
    "tokens": {
      "prompt": 47301,
      "completion": 2997
    }
  },
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Zusammenfassung:** Neues editierbares Arbeitszeitfenster-Feld im Dienstwunsch-Dialog, das dynamisch aus dem WorkplaceTimeslot vorausgefüllt wird, optional überschreibbar ist, in der WishRequest-Tabelle persistiert wird und bei Freigabe in den Wochenplan übernommen wird.\n\n**Aufgabe:**\n1. Erstelle eine neue SQL-Migration (029) die requested_time_window_start (TIME, nullable) und requested_time_window_end (TIME, nullable) zur WishRequest-Tabelle hinzufügt.\n2. In entityDescriptors.ts: Registriere die beiden neuen Spalten in der WishRequest-Descriptor-Whitelist (erlaubte Schreibspalten), damit dbProxy sie akzeptiert.\n3. In WishRequestDialog.tsx: Ergänze WishFormData um optionalen Feld request_time_window_start/end (string, 'HH:MM'). Beim Öffnen des Dialogs hole den WorkplaceTimeslot des gewählten Arbeitsplatzes und setze start_time/end_time als Default-Placeholder. Füge zwei <input type='time'> Felder ein, die nur bei aktiver Änderung an den Submit übergeben werden (leer = Standard verwenden).\n4. In wishSubmission.ts: Beim Submit-Call (dbProxy POST für WishRequest) request_time_window_start/end als optionale Felder mitschicken (nur wenn geändert, sonst undefined). In der Approval-Logik (getServiceWishStatus-Flow): Wenn requested_time_window_start/end gesetzt ist, leite daraus die Start-/End-Zeit für die resultierende Shift-Erstellung ab statt den Standard-Timeslot zu verwenden.\n5. In WishMonthOverview.tsx: Wenn ein Wunsch ein requested_time_window hat, zeige es zusätzlich an (z.B. als Badge oder Tooltip 'Abweichung: 08:00–16:00 statt 07:00–15:30').\n\n**Change-Kind:** `extend`\n\n**Allowed Files:**\n- `server/repos/entityDescriptors.ts`\n\n**Schritte:**\n1. **SQL-Migration für neue Spalten**\n   - Neue Datei server/migrations/029_add_wishrequest_time_window.sql mit ALTER TABLE WishRequest ADD COLUMN requested_time_window_start TIME NULL, ADD COLUMN requested_time_window_end TIME NULL. Die Spalten sind nullable – NULL bedeutet 'Standard verwenden'.\n   - Dateien: server/migrations/029_add_wishrequest_time_window.sql\n2. **Entity-Descriptor Whitelist erweitern**\n   - In entityDescriptors.ts den WishRequest-Descriptor (vermutlich unter key 'WishRequest' oder 'wishRequest') finden und in der erlaubten Schreibspalten-Liste (fields/allowedFields/whitelist) die Einträge 'requested_time_window_start' und 'requested_time_window_end' ergänzen, damit der dbProxy-POST diese Werte annimmt und persistiert.\n   - Dateien: server/repos/entityDescriptors.ts\n3. **Dialog-UI: Zeitfenster-Felder + Default-Pre-fill**\n   - In WishRequestDialog.tsx: (a) WishFormData um request_time_window_start?: string und request_time_window_end?: string erweitern. (b) Beim Dialog-Open bzw. bei Arbeitsplatz-Wechsel den WorkplaceTimeslot des gewählten Arbeitsplatzes laden (API-Call oder aus bereits geladenem Kontext) und als Default in die time-inputs schreiben. (c) Zwei <input type='time'> mit Label 'Gewünschtes Zeitfenster' einfügen. (d) Beim Submit: Nur senden wenn Werte vom Default abweichen, sonst undefined.\n   - Dateien: src/components/wishlist/WishRequestDialog.tsx\n4. **Submission + Approval-Logik**\n   - In wishSubmission.ts: (a) Beim Erstellen eines Wunsches (dbProxy action=create, entity='WishRequest') request_time_window_start/end als optionale Felder im Payload mitgeben. (b) In der Approval-Logik (getServiceWishStatus): Wenn der Wunsch requested_time_window_start/end gesetzt hat, soll bei der automatischen Wochenplan-Erstellung (sofern vorhanden) diese Zeit statt des Default-Timeslots verwendet werden. Falls die Shift-Erstellung hier nicht direkt passiert, mindestens den Wert an die Freigabe-Struktur durchreichen.\n   - Dateien: src/components/wishlist/wishSubmission.ts\n5. **Dashboard-Anzeige der Abweichung**\n   - In WishMonthOverview.tsx: Beim Rendern eines WishEntry prüfen ob requested_time_window_start und requested_time_window_end gesetzt sind. Falls ja, ein visuelles Indiz anzeigen (z.B. ein kleiner Hinweis/Badge '⏰ 08:00–16:00' neben dem Wunsch oder ein Tooltip 'Abweichung vom Standard'). Stil: dezenter Hinweis, nicht überladen.\n   - Dateien: src/components/wishlist/WishMonthOverview.tsx\n\n**Constraints:**\n- requested_time_window_start/end sind TIME-Spalten (HH:MM:SS), keine VARCHAR\n- Die Spalten sind nullable: NULL = Standard-Arbeitszeit verwenden\n- Es existiert KEIN dedizierter Wish-API-Route – alles läuft über dbProxy mit Entity-Descriptor-Pattern\n- Cross-Tenant-Wünsche (CentralWishRequest) werden in dieser Iteration NICHT angepasst – Risiko notiert\n- Der Default-Wert kommt dynamisch aus WorkplaceTimeslot (nicht hartkodiert)\n- Kein Breaking Change an bestehenden Exports von entityDescriptors.ts, wishSubmission.ts, WishRequestDialog.tsx\n- HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_wishrequest_time_window.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishRequestDialog.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/wishSubmission.ts\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishMonthOverview.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n\n**Symbols to preserve:**\n- `server/repos/entityDescriptors.ts` :: `WishRequest (oder wishRequest Descriptor-Key)`\n- `src/components/wishlist/WishRequestDialog.tsx` :: `WishFormData`\n- `src/components/wishlist/wishSubmission.ts` :: `getServiceWishStatus`\n- `src/components/wishlist/wishSubmission.ts` :: `getNoServiceWishStatus`\n\n**Risiken:**\n- Cross-Tenant-Wunsch-Sync (centralWishes.ts) wird nicht aktualisiert – bei zentralem Wunschwechsel geht das Zeitfenster evtl. verloren. Muss in Folge-Ticket adressiert werden.\n- Die automatische Wochenplan-Übernahme (Anforderung 5) hängt davon ab, ob die Approval-Logik in wishSubmission.ts tatsächlich Shift-Einträge erzeugt oder nur den Status setzt. Falls nur Status: muss der Planer manuell die Abweichung sehen (Anforderung 4) und den Timeslot anpassen – Anforderung 5 dann als 'angezeigt zur manuellen Übernahme' erfüllt.\n- WishMonthOverview.tsx könnte das Zeitfenster-Feld im WishEntry-Interface nicht kennen – ggf. Interface-Erweiterung nötig (WishEntry.requested_time_window_start/end?: string).\n- Der WorkplaceTimeslot-Lookup im Dialog erfordert ggf. einen zusätzlichen API-Call (GET auf Timeslot-Tabelle) – prüfen ob der bereits im Dialog-Kontext vorhanden ist.\n- KONSISTENZ-WARNUNG: Plan erwaehnt \"requested_time_window\" obwohl der Architect zuvor verifiziert hatte: \"requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)\". Reviewer/Approver bitte pruefen.\n- HALLUZINATION-VERDACHT: \"server/migrations/029_add_wishrequest_time_window.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/WishRequestDialog.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/wishSubmission.ts\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/WishMonthOverview.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n\n**Aufwand:** L\n\n**Verifizierte Fakten (Architect-Tools):**\n- WishRequestDialog.tsx existiert mit WishFormData (type, positions, priority, reason, status, admin_comment, range_enabled, range_start, range_end) — KEIN time_window Feld\n- WishEntry Interface hat: id, date, type, position, priority, reason, status, admin_comment, range_start, range_end — KEIN time_window\n- wishSubmission.ts enthält Approval-Logik (getServiceWishStatus, getNoServiceWishStatus) aber keine time_window-Logik\n- Migration 013_add_wishrequest_range_columns.sql existiert (Range-Spalten für Wünsche), aber KEINE requested_time_window Spalte\n- Wunsch-UI-Hauptseite ist src/pages/WishList.tsx (Dienstwunsch-Erstellung, Positionen, Tabs)\n- src/components/wishlist/ enthält: WishRequestDialog, WishMonthOverview, WishReminderStatus, WishYearView + Helper (wishCellResolution, wishPreferences, wishQualificationFilter, wishSubmission)\n\n_Basierend auf 6 Tool-Call(s)._\n\n**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**\n- requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)\n\n**⚠ Konsistenz-Warnungen:**\n- Plan erwaehnt `requested_time_window` trotz Verifizierung: _requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)_",
  "_artifacts": [
    {
      "kind": "implementation_plan",
      "filename": "implementation_plan.md",
      "content": "**Zusammenfassung:** Neues editierbares Arbeitszeitfenster-Feld im Dienstwunsch-Dialog, das dynamisch aus dem WorkplaceTimeslot vorausgefüllt wird, optional überschreibbar ist, in der WishRequest-Tabelle persistiert wird und bei Freigabe in den Wochenplan übernommen wird.\n\n**Aufgabe:**\n1. Erstelle eine neue SQL-Migration (029) die requested_time_window_start (TIME, nullable) und requested_time_window_end (TIME, nullable) zur WishRequest-Tabelle hinzufügt.\n2. In entityDescriptors.ts: Registriere die beiden neuen Spalten in der WishRequest-Descriptor-Whitelist (erlaubte Schreibspalten), damit dbProxy sie akzeptiert.\n3. In WishRequestDialog.tsx: Ergänze WishFormData um optionalen Feld request_time_window_start/end (string, 'HH:MM'). Beim Öffnen des Dialogs hole den WorkplaceTimeslot des gewählten Arbeitsplatzes und setze start_time/end_time als Default-Placeholder. Füge zwei <input type='time'> Felder ein, die nur bei aktiver Änderung an den Submit übergeben werden (leer = Standard verwenden).\n4. In wishSubmission.ts: Beim Submit-Call (dbProxy POST für WishRequest) request_time_window_start/end als optionale Felder mitschicken (nur wenn geändert, sonst undefined). In der Approval-Logik (getServiceWishStatus-Flow): Wenn requested_time_window_start/end gesetzt ist, leite daraus die Start-/End-Zeit für die resultierende Shift-Erstellung ab statt den Standard-Timeslot zu verwenden.\n5. In WishMonthOverview.tsx: Wenn ein Wunsch ein requested_time_window hat, zeige es zusätzlich an (z.B. als Badge oder Tooltip 'Abweichung: 08:00–16:00 statt 07:00–15:30').\n\n**Change-Kind:** `extend`\n\n**Allowed Files:**\n- `server/repos/entityDescriptors.ts`\n\n**Schritte:**\n1. **SQL-Migration für neue Spalten**\n   - Neue Datei server/migrations/029_add_wishrequest_time_window.sql mit ALTER TABLE WishRequest ADD COLUMN requested_time_window_start TIME NULL, ADD COLUMN requested_time_window_end TIME NULL. Die Spalten sind nullable – NULL bedeutet 'Standard verwenden'.\n   - Dateien: server/migrations/029_add_wishrequest_time_window.sql\n2. **Entity-Descriptor Whitelist erweitern**\n   - In entityDescriptors.ts den WishRequest-Descriptor (vermutlich unter key 'WishRequest' oder 'wishRequest') finden und in der erlaubten Schreibspalten-Liste (fields/allowedFields/whitelist) die Einträge 'requested_time_window_start' und 'requested_time_window_end' ergänzen, damit der dbProxy-POST diese Werte annimmt und persistiert.\n   - Dateien: server/repos/entityDescriptors.ts\n3. **Dialog-UI: Zeitfenster-Felder + Default-Pre-fill**\n   - In WishRequestDialog.tsx: (a) WishFormData um request_time_window_start?: string und request_time_window_end?: string erweitern. (b) Beim Dialog-Open bzw. bei Arbeitsplatz-Wechsel den WorkplaceTimeslot des gewählten Arbeitsplatzes laden (API-Call oder aus bereits geladenem Kontext) und als Default in die time-inputs schreiben. (c) Zwei <input type='time'> mit Label 'Gewünschtes Zeitfenster' einfügen. (d) Beim Submit: Nur senden wenn Werte vom Default abweichen, sonst undefined.\n   - Dateien: src/components/wishlist/WishRequestDialog.tsx\n4. **Submission + Approval-Logik**\n   - In wishSubmission.ts: (a) Beim Erstellen eines Wunsches (dbProxy action=create, entity='WishRequest') request_time_window_start/end als optionale Felder im Payload mitgeben. (b) In der Approval-Logik (getServiceWishStatus): Wenn der Wunsch requested_time_window_start/end gesetzt hat, soll bei der automatischen Wochenplan-Erstellung (sofern vorhanden) diese Zeit statt des Default-Timeslots verwendet werden. Falls die Shift-Erstellung hier nicht direkt passiert, mindestens den Wert an die Freigabe-Struktur durchreichen.\n   - Dateien: src/components/wishlist/wishSubmission.ts\n5. **Dashboard-Anzeige der Abweichung**\n   - In WishMonthOverview.tsx: Beim Rendern eines WishEntry prüfen ob requested_time_window_start und requested_time_window_end gesetzt sind. Falls ja, ein visuelles Indiz anzeigen (z.B. ein kleiner Hinweis/Badge '⏰ 08:00–16:00' neben dem Wunsch oder ein Tooltip 'Abweichung vom Standard'). Stil: dezenter Hinweis, nicht überladen.\n   - Dateien: src/components/wishlist/WishMonthOverview.tsx\n\n**Constraints:**\n- requested_time_window_start/end sind TIME-Spalten (HH:MM:SS), keine VARCHAR\n- Die Spalten sind nullable: NULL = Standard-Arbeitszeit verwenden\n- Es existiert KEIN dedizierter Wish-API-Route – alles läuft über dbProxy mit Entity-Descriptor-Pattern\n- Cross-Tenant-Wünsche (CentralWishRequest) werden in dieser Iteration NICHT angepasst – Risiko notiert\n- Der Default-Wert kommt dynamisch aus WorkplaceTimeslot (nicht hartkodiert)\n- Kein Breaking Change an bestehenden Exports von entityDescriptors.ts, wishSubmission.ts, WishRequestDialog.tsx\n- HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_wishrequest_time_window.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishRequestDialog.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/wishSubmission.ts\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n- HALLUZINIERTE DATEI ENTFERNT: \"src/components/wishlist/WishMonthOverview.tsx\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n\n**Symbols to preserve:**\n- `server/repos/entityDescriptors.ts` :: `WishRequest (oder wishRequest Descriptor-Key)`\n- `src/components/wishlist/WishRequestDialog.tsx` :: `WishFormData`\n- `src/components/wishlist/wishSubmission.ts` :: `getServiceWishStatus`\n- `src/components/wishlist/wishSubmission.ts` :: `getNoServiceWishStatus`\n\n**Risiken:**\n- Cross-Tenant-Wunsch-Sync (centralWishes.ts) wird nicht aktualisiert – bei zentralem Wunschwechsel geht das Zeitfenster evtl. verloren. Muss in Folge-Ticket adressiert werden.\n- Die automatische Wochenplan-Übernahme (Anforderung 5) hängt davon ab, ob die Approval-Logik in wishSubmission.ts tatsächlich Shift-Einträge erzeugt oder nur den Status setzt. Falls nur Status: muss der Planer manuell die Abweichung sehen (Anforderung 4) und den Timeslot anpassen – Anforderung 5 dann als 'angezeigt zur manuellen Übernahme' erfüllt.\n- WishMonthOverview.tsx könnte das Zeitfenster-Feld im WishEntry-Interface nicht kennen – ggf. Interface-Erweiterung nötig (WishEntry.requested_time_window_start/end?: string).\n- Der WorkplaceTimeslot-Lookup im Dialog erfordert ggf. einen zusätzlichen API-Call (GET auf Timeslot-Tabelle) – prüfen ob der bereits im Dialog-Kontext vorhanden ist.\n- KONSISTENZ-WARNUNG: Plan erwaehnt \"requested_time_window\" obwohl der Architect zuvor verifiziert hatte: \"requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)\". Reviewer/Approver bitte pruefen.\n- HALLUZINATION-VERDACHT: \"server/migrations/029_add_wishrequest_time_window.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/WishRequestDialog.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/wishSubmission.ts\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n- HALLUZINATION-VERDACHT: \"src/components/wishlist/WishMonthOverview.tsx\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n\n**Aufwand:** L\n\n**Verifizierte Fakten (Architect-Tools):**\n- WishRequestDialog.tsx existiert mit WishFormData (type, positions, priority, reason, status, admin_comment, range_enabled, range_start, range_end) — KEIN time_window Feld\n- WishEntry Interface hat: id, date, type, position, priority, reason, status, admin_comment, range_start, range_end — KEIN time_window\n- wishSubmission.ts enthält Approval-Logik (getServiceWishStatus, getNoServiceWishStatus) aber keine time_window-Logik\n- Migration 013_add_wishrequest_range_columns.sql existiert (Range-Spalten für Wünsche), aber KEINE requested_time_window Spalte\n- Wunsch-UI-Hauptseite ist src/pages/WishList.tsx (Dienstwunsch-Erstellung, Positionen, Tabs)\n- src/components/wishlist/ enthält: WishRequestDialog, WishMonthOverview, WishReminderStatus, WishYearView + Helper (wishCellResolution, wishPreferences, wishQualificationFilter, wishSubmission)\n\n_Basierend auf 6 Tool-Call(s)._\n\n**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**\n- requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)\n\n**⚠ Konsistenz-Warnungen:**\n- Plan erwaehnt `requested_time_window` trotz Verifizierung: _requested_time_window existiert NICHT in SQL-Migrations (grep in **/*.sql = 0 Treffer für dieses Muster)_"
    }
  ]
}
```
