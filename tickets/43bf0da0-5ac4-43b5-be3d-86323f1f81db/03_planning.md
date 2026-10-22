# Solution Architect (Planning)

- Ticket: #43bf0da0-5ac4-43b5-be3d-86323f1f81db — Andere Zeiten am Wochenende
- Stage: `planning`
- Status: `done`
- Bearbeiter: Architect-Bot (ai)
- Provider/Modell: `deepseek` / `deepseek-v4-pro`
- Gestartet: 2026-08-13 10:37:05
- Beendet: 2026-08-13 10:42:24
- Dauer: 405 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Zusammenfassung:** Erweitert das WorkplaceTimeslot-Datenmodell um eine weekday-Spalte (0–6, NULL=alle Tage) und passt den TimeslotEditor an, um wochentagsspezifische Zeitfenster zu erfassen.

**Aufgabe:**
Füge eine neue Migration hinzu, die die Tabelle workplace_timeslots um die Spalte weekday (TINYINT UNSIGNED NULL) erweitert. Aktualisiere das Schema-Registry, damit der generische EntityClient die neue Spalte akzeptiert. Erweitere die TimeslotEditor-Komponente um ein Auswahlfeld für den Wochentag (Montag bis Sonntag, Option 'Alle Tage' = NULL) und sorge dafür, dass der weekday-Wert beim Erstellen/Bearbeiten im Payload enthalten ist und in der Liste angezeigt wird. Bestehende Zeilen behalten NULL und gelten weiterhin für alle Tage; neue Einträge können pro Wochentag angelegt werden.

**Change-Kind:** `extend`

**Allowed Files:**
- `server/utils/schema.ts`
- `src/components/admin/TimeslotEditor.tsx`

**Schritte:**
1. **Migration für weekday-Spalte anlegen**
   - Erstelle die Datei server/migrations/029_add_workplace_timeslot_weekday.sql mit folgendem Inhalt: ALTER TABLE workplace_timeslots ADD COLUMN weekday TINYINT UNSIGNED NULL COMMENT '0=Montag, ..., 6=Sonntag, NULL=alle Tage' AFTER label;
   - Dateien: server/migrations/029_add_workplace_timeslot_weekday.sql
2. **Schema-Registry aktualisieren**
   - In server/utils/schema.ts die Spaltendefinition für workplace_timeslots um das Feld weekday ergänzen (Typ: tinyint, nullable: true, Kommentar wie in der Migration). Bestehende Spalten und Exporte unverändert lassen.
   - Dateien: server/utils/schema.ts
3. **TimeslotEditor um Wochentag-Auswahl erweitern**
   - In src/components/admin/TimeslotEditor.tsx die Interfaces Timeslot und EditForm um weekday?: number | null erweitern. Ein Select-Feld mit Optionen 'Alle Tage' (null) sowie Montag (0) bis Sonntag (6) hinzufügen. Beim Absenden den weekday-Wert in den create/update-Payload aufnehmen. In der Listenansicht den Wochentag als Kürzel (z.B. Mo, Di, …) oder 'Alle Tage' anzeigen. Bestehende Template-Logik (DEFAULT_TEMPLATES) unverändert lassen.
   - Dateien: src/components/admin/TimeslotEditor.tsx

**Constraints:**
- Keine Änderungen an bestehenden Migrationsdateien; neue Migration mit eindeutiger Nummer anlegen.
- weekday als TINYINT UNSIGNED NULL definieren; NULL bedeutet 'alle Tage'.
- Alle bestehenden Spalten und Verhaltensweisen beibehalten.
- Weiterhin den generischen EntityClient verwenden; keine neuen API-Endpunkte einführen.
- Keine Änderungen an der Scheduling-Logik in diesem Ticket.
- SharedTimeslotEditor nicht anpassen – die Erweiterung betrifft ausschließlich WorkplaceTimeslot.
- HALLUZINIERTE DATEI ENTFERNT: "server/migrations/029_add_workplace_timeslot_weekday.sql" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.

**Symbols to preserve:**
- `src/components/admin/TimeslotEditor.tsx` :: `Timeslot`
- `src/components/admin/TimeslotEditor.tsx` :: `EditForm`
- `src/components/admin/TimeslotEditor.tsx` :: `TemplateSlot`
- `src/components/admin/TimeslotEditor.tsx` :: `DEFAULT_TEMPLATES`

**Risiken:**
- Die Scheduling-Logik, die workplace_timeslots liest, filtert derzeit möglicherweise nicht nach Wochentag; dadurch könnten mehrere weekday-Zeilen fälschlich als gleichzeitig gültig interpretiert werden. Dies ist bewusst nicht Teil dieses Tickets und muss separat ergänzt werden.
- Bestehende Zeilen ohne weekday (NULL) verhalten sich weiterhin wie bisher; die Umstellung auf ausschließlich wochentagsspezifische Einträge ist optional.
- Auf einen Unique-Constraint über (workplace_id, weekday) wird verzichtet, da bestehende NULL-Werte und mehrfache Alt-Einträge dies erschweren.
- KONSISTENZ-WARNUNG: Plan erwaehnt "weekday-spalte" obwohl der Architect zuvor verifiziert hatte: "Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).". Reviewer/Approver bitte pruefen.
- HALLUZINATION-VERDACHT: "server/migrations/029_add_workplace_timeslot_weekday.sql" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.

**Aufwand:** M

**Verifizierte Fakten (Architect-Tools):**
- WorkplaceTimeslot-Tabelle (Migration 004) enthält Spalten: id, workplace_id, label, start_time, end_time, order, overlap_tolerance_minutes, spans_midnight, created_date, updated_date, created_by; keine weekday-Spalte.
- grep 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} lieferte Treffer nur in aiAutofill/staff/masterEmployeeWorkSettings (z.B. weekDays, weekly hours), aber keine in timeslot-bezogenen Tabellen/Dateien.
- TimeslotEditor.tsx (Zeilen 1-200) definiert Interfaces Timeslot, EditForm, TemplateSlot etc. und DEFAULT_TEMPLATES; Formular bearbeitet label/start/end/overlap_tolerance_minutes, kein weekday.
- API-Client nutzt generischen EntityClient für WorkplaceTimeslot (db.WorkplaceTimeslot.create/update/filter).
- Es gibt eine SharedTimeslotEditor.tsx, die API-Endpunkte für sharedWorkplaceTimeslots verwendet (list/create/update/delete).

_Basierend auf 6 Tool-Call(s)._

**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**
- Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).
- grep nach 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} ergab keine Treffer in timeslot-spezifischen Dateien.

**⚠ Konsistenz-Warnungen:**
- Plan erwaehnt `weekday-spalte` trotz Verifizierung: _Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL)._

## Architect-Tool-Trace

**Verifizierte Fakten:**
- WorkplaceTimeslot-Tabelle (Migration 004) enthält Spalten: id, workplace_id, label, start_time, end_time, order, overlap_tolerance_minutes, spans_midnight, created_date, updated_date, created_by; keine weekday-Spalte.
- grep 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} lieferte Treffer nur in aiAutofill/staff/masterEmployeeWorkSettings (z.B. weekDays, weekly hours), aber keine in timeslot-bezogenen Tabellen/Dateien.
- TimeslotEditor.tsx (Zeilen 1-200) definiert Interfaces Timeslot, EditForm, TemplateSlot etc. und DEFAULT_TEMPLATES; Formular bearbeitet label/start/end/overlap_tolerance_minutes, kein weekday.
- API-Client nutzt generischen EntityClient für WorkplaceTimeslot (db.WorkplaceTimeslot.create/update/filter).
- Es gibt eine SharedTimeslotEditor.tsx, die API-Endpunkte für sharedWorkplaceTimeslots verwendet (list/create/update/delete).

**Verbotene Annahmen** (per Tool geprueft, NICHT vorhanden — nicht im Plan verwenden):
- Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).
- grep nach 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} ergab keine Treffer in timeslot-spezifischen Dateien.

**⚠ Konsistenz-Warnungen** (Plan widerspricht eigenen Findings):
- Tokens `weekday-spalte` im Plan, obwohl: _Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL)._

**Tool-Calls (6):**

### #1 — `read_file`
_Verifiziere das bestehende Datenmodell für Zeitfenster/Dienstzeiten, um zu sehen, ob es bereits eine Tabelle/Spalten für Wochentage gibt._

Args:
```json
{
  "path": "server/utils/schema.ts",
  "start_line": 1,
  "end_line": 200
}
```
Result (gekuerzt):
```
# server/utils/schema.ts (Zeilen 1-113)
    1: import type { Pool } from 'mysql2/promise';
    2: 
    3: /** Shared column-list cache (keyed by `${cacheKey}:${tableName}`). */
    4: // eslint-disable-next-line @typescript-eslint/no-explicit-any
    5: export const COLUMNS_CACHE: Record<string, any> = {};
    6: 
    7: const IDENTIFIER_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
    8: 
    9: /**
   10:  * Validate a SQL identifier (table or column name) before interpolating it
   11:  * into a backtick-quoted identifier context.
   12:  *
   13:  * Returns the cleaned name (string) when valid, `false` for non-strings, or
   14:  * `null` for empty/invalid input.
   15:  */
   16: export function isValidIdentifier(name: unknown): string | false | null {
   17:   if (typeof name !== 'string') return false;
   18:   const cleaned = name.trim();
   19:   if (!cleaned) return null;
   20:   const segments = cleaned.split('.');
   21:   if (segments.length === 0 || segments.length > 2) return null;
   22:   for (const segment of segments) {
   23:     if (!IDENTIFIER_SEGMENT.test(segment)) return null;
   24:   }
   25:   return cleaned;
   26: }
   27: 
   28: /**
   29:  * Assert a table/identifier is valid; throw an HTTP-shaped 400 error if not.
   30:  */
   31: export function assertValidIdentifier(name: unknown, label = 'Table'): string {
   32:   const valid = isValidIdentifier(name);
   33:   if (!valid) {
   34:     const err = new Error(`Ungültiger ${label}-Bezeichner`
```

### #2 — `read_file`
_Ich lese jetzt die Migration, die die workplace_timeslot-Tabelle erstellt, um das bestehende Datenmodell für Zeitfenster zu verstehen._

Args:
```json
{
  "path": "server/migrations/004_create_workplace_timeslot_table.sql",
  "start_line": 1,
  "end_line": 100
}
```
Result (gekuerzt):
```
# server/migrations/004_create_workplace_timeslot_table.sql (Zeilen 1-26)
    1: -- Migration: Create WorkplaceTimeslot table for timeslot-based scheduling
    2: -- Created: 2026-01-30
    3: -- Feature: Zeitfenster-Besetzung (Timeslots) für Arbeitsplätze
    4: 
    5: CREATE TABLE IF NOT EXISTS WorkplaceTimeslot (
    6:     id VARCHAR(255) PRIMARY KEY,
    7:     workplace_id VARCHAR(255) NOT NULL,
    8:     label VARCHAR(100) NOT NULL,
    9:     start_time TIME NOT NULL,
   10:     end_time TIME NOT NULL,
   11:     `order` INT DEFAULT 0,
   12:     overlap_tolerance_minutes INT DEFAULT 0,
   13:     spans_midnight BOOLEAN DEFAULT FALSE,
   14:     created_date DATETIME(3),
   15:     updated_date DATETIME(3),
   16:     created_by VARCHAR(255),
   17:     
   18:     INDEX idx_timeslot_workplace (workplace_id)
   19: );
   20: 
   21: -- Note: Foreign key constraint is optional and might fail if Workplace table structure differs
   22: -- If you need referential integrity, uncomment the following:
   23: -- ALTER TABLE WorkplaceTimeslot 
   24: --     ADD CONSTRAINT fk_timeslot_workplace 
   25: --     FOREIGN KEY (workplace_id) REFERENCES Workplace(id) ON DELETE CASCADE;
   26: 
```

### #3 — `grep`
_Suche nach bestehenden Wochentags-Spalten oder Zeitfenster-Modellen, um das aktuelle Datenmodell und UI-Bezug zu verifizieren._

Args:
```json
{
  "pattern": "weekday|day_of_week|Wochentag|weekly|weekday",
  "glob": "server/**/*.{ts,js,sql}"
}
```
Result (gekuerzt):
```
server/routes/aiAutofill.ts:1: [code-search] existingShifts: ShiftEntry[], weekDays: string[], holidays: string[],
server/routes/aiAutofill.ts:1: [code-search] const { weekDays, doctors, workplaces, existingShifts, trainingRotations, qualifications, wishes, systemSettings,
server/routes/staff.ts:1: [code-search] const formatter = new Intl.DateTimeFormat('de-DE', { weekday: 'long', year: 'numeric',
server/routes/staff.ts:1: [code-search] import type { Employee } from '../utils/masterEmployeeWorkSettings.js'; import { resolveEmployeeTargetWeeklyHours } from '../utils/masterEmployeeWorkSettings.js'; import {
server/routes/staff.ts:1: [code-search] await dbPool.execute( 'UPDATE Doctor SET central_employee_id = ?, target_weekly_hours = ?, work_time_model_id = ? WHERE id = ?', [employee_id, resolvedWeeklyHours, employee.work_time_model_id || null, doctor_id]
server/utils/masterEmployeeWorkSettings.ts:1: [code-search] AND TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('target_weekly_hours', 'work_time_model_id', 'vacation_days')` );
server/utils/masterEmployeeWorkSettings.ts:1: [code-search] if (doctorColumns.has('target_weekly_hours')) { updates.push('target_weekly_hours = ?');
server/routes/aiAutofill.ts:511: const data = { weekDays, doctors, workplaces, existingShifts, trainingRotations, qualifications, wishes, systemSettings, holidays, scheduleRules };
server/routes/aiAutofill.ts:328: weekDays: string[],
server/routes/aiAutofill.ts:484: weekDays, doctors, workplaces, existingShif
```

### #4 — `grep`
_I need to locate the UI and API code that manages WorkplaceTimeslot entries, so I can see what changes are needed for weekdays. I'll grep for WorkplaceTimeslot across server and src._

Args:
```json
{
  "pattern": "WorkplaceTimeslot",
  "glob": "{server,src}/**/*.{ts,tsx,js,jsx}"
}
```
Result (gekuerzt):
```
src/components/validation/useShiftValidation.tsx:1: [code-search] import { useMemo, useCallback } from 'react'; import type { ShiftEntry, Doctor, SystemSetting, Workplace, StaffingPlanEntry, WorkplaceTimeslot } from '@/types'; import type { SharedShift } from './ShiftValidation';
src/components/validation/useShiftValidation.tsx:1: [code-search] // Timeslots für Zeitfenster-Validierung const { data: timeslotsData = [] as WorkplaceTimeslot[] } = useQuery({ queryKey: ['workplaceTimeslots'],
server/utils/ensureDefaultWorkplaceTimeslots.ts:1: [code-search] * "Rotationen" und benutzerdefinierte Kategorien mindestens einen * WorkplaceTimeslot-Eintrag (07:00–15:30) besitzen. Für Arbeitsplätze ohne * Timeslot wird einer angelegt und timeslots_enabled = TRUE gesetzt.
server/utils/ensureDefaultWorkplaceTimeslots.ts:1: [code-search] const [existingSlots] = await dbPool.execute<CountRow[]>( `SELECT COUNT(*) AS cnt FROM WorkplaceTimeslot WHERE workplace_id = ?`, [wp.id]
server/utils/tenantMigrations.ts:1: [code-search] } }; // ── 1. WorkplaceTimeslot table ── await createTbl('create_workplace_timeslot_table', ` CREATE TABLE IF NOT EXISTS WorkplaceTimeslot ( id VARCHAR(255) PRIMARY KEY,
src/api/client.ts:1: [code-search] Workplace, WorkplaceTimeslot, Qualification,
src/api/client.ts:1: [code-search] Workplace: new EntityClient<Workplace>('Workplace'), WorkplaceTimeslot: new EntityClient<WorkplaceTimeslot>('WorkplaceTimeslot'), // Untyped entities — `unknown` until types are added to src/typ
```

### #5 — `read_file`
_Ich lese zuerst den TimeslotEditor, um die UI-/Formularstruktur für Zeitfenster-Definitionen zu verstehen, und danach die Model-Definitionen, um das bestehende TypeScript-Interface für WorkplaceTimeslot (und ggf. SharedWorkplaceTimeslot) zu verifizieren._

Args:
```json
{
  "path": "src/components/admin/TimeslotEditor.tsx",
  "start_line": 1,
  "end_line": 200
}
```
Result (gekuerzt):
```
# src/components/admin/TimeslotEditor.tsx (Zeilen 1-200)
    1: import { useState } from 'react';
    2: import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
    3: import type { DropResult, DraggableProvided, DroppableProvided } from '@hello-pangea/dnd';
    4: import { db } from "@/api/client";
    5: import { Button } from '@/components/ui/button';
    6: import { Input } from '@/components/ui/input';
    7: import { Label } from '@/components/ui/label';
    8: import { Plus, Trash2, GripVertical, Clock, AlertCircle, Copy, Save, Star } from 'lucide-react';
    9: import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
   10: import { Badge } from "@/components/ui/badge";
   11: import { cn } from "@/lib/utils";
   12: import { toast } from "sonner";
   13: import {
   14:     Select,
   15:     SelectContent,
   16:     SelectItem,
   17:     SelectTrigger,
   18:     SelectValue,
   19: } from "@/components/ui/select";
   20: import {
   21:     Tooltip,
   22:     TooltipContent,
   23:     TooltipProvider,
   24:     TooltipTrigger,
   25: } from "@/components/ui/tooltip";
   26: 
   27: // ——— local interfaces ———
   28: 
   29: interface TimeslotEditorProps {
   30:     workplaceId: string;
   31:     defaultTolerance?: number;
   32: }
   33: 
   34: interface TemplateSlot {
   35:     label: string;
   36:     start_time: string;
   37:     end_time: string;
   38:     overlap_tolerance_minutes?: number;
   39: }
   40: 

```

### #6 — `read_file`
_Ich lese src/types/models.ts, um die bestehenden TypeScript-Interfaces für WorkplaceTimeslot und ggf. SharedWorkplaceTimeslot zu verifizieren und zu prüfen, ob bereits ein weekday-Feld existiert._

Args:
```json
{
  "path": "src/types/models.ts",
  "start_line": 1,
  "end_line": 120
}
```
Result (gekuerzt):
```
# src/types/models.ts (Zeilen 1-120)
    1: // ---------------------------------------------------------------------------
    2: // Core domain model types — derived from the MySQL schema.
    3: // All id fields are UUID strings (VARCHAR(36)).
    4: // All date/datetime fields are ISO strings from the DB (dateStrings: true).
    5: // ---------------------------------------------------------------------------
    6: 
    7: // ── Audit / common fields ──────────────────────────────────────────────────
    8: 
    9: export interface Auditable {
   10:   created_by?: string | null;
   11:   created_date: string;
   12:   updated_date: string;
   13: }
   14: 
   15: // ── Doctor / staff ─────────────────────────────────────────────────────────
   16: 
   17: export interface Doctor extends Auditable {
   18:   id: string;
   19:   name: string;
   20:   initials?: string | null;
   21:   role?: string | null;
   22:   color?: string | null;
   23:   email?: string | null;
   24:   google_email?: string | null;
   25:   fte: number;
   26:   target_weekly_hours?: number | null;
   27:   contract_end_date?: string | null;
   28:   exclude_from_staffing_plan: boolean;
   29:   receive_email_notifications?: boolean;
   30:   central_employee_id?: string | null;
   31:   work_time_model_id?: string | null;
   32:   part_time_model?: string | null;
   33:   order: number;
   34:   is_active: boolean;
   35: }
   36: 
   37: // ── Workplace ────────────────────────────────────────
```

_Tokens: prompt=51750, completion=13957_

## Vollstaendiges Output-Payload

```json
{
  "summary": "Erweitert das WorkplaceTimeslot-Datenmodell um eine weekday-Spalte (0–6, NULL=alle Tage) und passt den TimeslotEditor an, um wochentagsspezifische Zeitfenster zu erfassen.",
  "task": "Füge eine neue Migration hinzu, die die Tabelle workplace_timeslots um die Spalte weekday (TINYINT UNSIGNED NULL) erweitert. Aktualisiere das Schema-Registry, damit der generische EntityClient die neue Spalte akzeptiert. Erweitere die TimeslotEditor-Komponente um ein Auswahlfeld für den Wochentag (Montag bis Sonntag, Option 'Alle Tage' = NULL) und sorge dafür, dass der weekday-Wert beim Erstellen/Bearbeiten im Payload enthalten ist und in der Liste angezeigt wird. Bestehende Zeilen behalten NULL und gelten weiterhin für alle Tage; neue Einträge können pro Wochentag angelegt werden.",
  "affected_areas": [
    "server/migrations",
    "server/utils/schema.ts",
    "src/components/admin/TimeslotEditor.tsx"
  ],
  "allowed_files": [
    "server/utils/schema.ts",
    "src/components/admin/TimeslotEditor.tsx"
  ],
  "change_kind": "extend",
  "steps": [
    {
      "title": "Migration für weekday-Spalte anlegen",
      "details": "Erstelle die Datei server/migrations/029_add_workplace_timeslot_weekday.sql mit folgendem Inhalt: ALTER TABLE workplace_timeslots ADD COLUMN weekday TINYINT UNSIGNED NULL COMMENT '0=Montag, ..., 6=Sonntag, NULL=alle Tage' AFTER label;",
      "files": [
        "server/migrations/029_add_workplace_timeslot_weekday.sql"
      ]
    },
    {
      "title": "Schema-Registry aktualisieren",
      "details": "In server/utils/schema.ts die Spaltendefinition für workplace_timeslots um das Feld weekday ergänzen (Typ: tinyint, nullable: true, Kommentar wie in der Migration). Bestehende Spalten und Exporte unverändert lassen.",
      "files": [
        "server/utils/schema.ts"
      ]
    },
    {
      "title": "TimeslotEditor um Wochentag-Auswahl erweitern",
      "details": "In src/components/admin/TimeslotEditor.tsx die Interfaces Timeslot und EditForm um weekday?: number | null erweitern. Ein Select-Feld mit Optionen 'Alle Tage' (null) sowie Montag (0) bis Sonntag (6) hinzufügen. Beim Absenden den weekday-Wert in den create/update-Payload aufnehmen. In der Listenansicht den Wochentag als Kürzel (z.B. Mo, Di, …) oder 'Alle Tage' anzeigen. Bestehende Template-Logik (DEFAULT_TEMPLATES) unverändert lassen.",
      "files": [
        "src/components/admin/TimeslotEditor.tsx"
      ]
    }
  ],
  "symbols_to_preserve": [
    {
      "path": "src/components/admin/TimeslotEditor.tsx",
      "symbol": "Timeslot"
    },
    {
      "path": "src/components/admin/TimeslotEditor.tsx",
      "symbol": "EditForm"
    },
    {
      "path": "src/components/admin/TimeslotEditor.tsx",
      "symbol": "TemplateSlot"
    },
    {
      "path": "src/components/admin/TimeslotEditor.tsx",
      "symbol": "DEFAULT_TEMPLATES"
    }
  ],
  "constraints": [
    "Keine Änderungen an bestehenden Migrationsdateien; neue Migration mit eindeutiger Nummer anlegen.",
    "weekday als TINYINT UNSIGNED NULL definieren; NULL bedeutet 'alle Tage'.",
    "Alle bestehenden Spalten und Verhaltensweisen beibehalten.",
    "Weiterhin den generischen EntityClient verwenden; keine neuen API-Endpunkte einführen.",
    "Keine Änderungen an der Scheduling-Logik in diesem Ticket.",
    "SharedTimeslotEditor nicht anpassen – die Erweiterung betrifft ausschließlich WorkplaceTimeslot.",
    "HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert."
  ],
  "risks": [
    "Die Scheduling-Logik, die workplace_timeslots liest, filtert derzeit möglicherweise nicht nach Wochentag; dadurch könnten mehrere weekday-Zeilen fälschlich als gleichzeitig gültig interpretiert werden. Dies ist bewusst nicht Teil dieses Tickets und muss separat ergänzt werden.",
    "Bestehende Zeilen ohne weekday (NULL) verhalten sich weiterhin wie bisher; die Umstellung auf ausschließlich wochentagsspezifische Einträge ist optional.",
    "Auf einen Unique-Constraint über (workplace_id, weekday) wird verzichtet, da bestehende NULL-Werte und mehrfache Alt-Einträge dies erschweren.",
    "KONSISTENZ-WARNUNG: Plan erwaehnt \"weekday-spalte\" obwohl der Architect zuvor verifiziert hatte: \"Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).\". Reviewer/Approver bitte pruefen.",
    "HALLUZINATION-VERDACHT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden."
  ],
  "estimated_effort": "M",
  "open_questions": [],
  "architect_explore": {
    "findings": [
      "WorkplaceTimeslot-Tabelle (Migration 004) enthält Spalten: id, workplace_id, label, start_time, end_time, order, overlap_tolerance_minutes, spans_midnight, created_date, updated_date, created_by; keine weekday-Spalte.",
      "grep 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} lieferte Treffer nur in aiAutofill/staff/masterEmployeeWorkSettings (z.B. weekDays, weekly hours), aber keine in timeslot-bezogenen Tabellen/Dateien.",
      "TimeslotEditor.tsx (Zeilen 1-200) definiert Interfaces Timeslot, EditForm, TemplateSlot etc. und DEFAULT_TEMPLATES; Formular bearbeitet label/start/end/overlap_tolerance_minutes, kein weekday.",
      "API-Client nutzt generischen EntityClient für WorkplaceTimeslot (db.WorkplaceTimeslot.create/update/filter).",
      "Es gibt eine SharedTimeslotEditor.tsx, die API-Endpunkte für sharedWorkplaceTimeslots verwendet (list/create/update/delete)."
    ],
    "non_existent": [
      "Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).",
      "grep nach 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} ergab keine Treffer in timeslot-spezifischen Dateien."
    ],
    "consistency_violations": [
      {
        "entry": "Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).",
        "hit_tokens": [
          "weekday-spalte"
        ]
      }
    ],
    "tree_validation_warnings": [
      "HALLUZINATION-VERDACHT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden."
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
        "thought": "Verifiziere das bestehende Datenmodell für Zeitfenster/Dienstzeiten, um zu sehen, ob es bereits eine Tabelle/Spalten für Wochentage gibt.",
        "tool": "read_file",
        "args": {
          "path": "server/utils/schema.ts",
          "start_line": 1,
          "end_line": 200
        },
        "result": "# server/utils/schema.ts (Zeilen 1-113)\n    1: import type { Pool } from 'mysql2/promise';\n    2: \n    3: /** Shared column-list cache (keyed by `${cacheKey}:${tableName}`). */\n    4: // eslint-disable-next-line @typescript-eslint/no-explicit-any\n    5: export const COLUMNS_CACHE: Record<string, any> = {};\n    6: \n    7: const IDENTIFIER_SEGMENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;\n    8: \n    9: /**\n   10:  * Validate a SQL identifier (table or column name) before interpolating it\n   11:  * into a backtick-quoted identifier context.\n   12:  *\n   13:  * Returns the cleaned name (string) when valid, `false` for non-strings, or\n   14:  * `null` for empty/invalid input.\n   15:  */\n   16: export function isValidIdentifier(name: unknown): string | false | null {\n   17:   if (typeof name !== 'string') return false;\n   18:   const cleaned = name.trim();\n   19:   if (!cleaned) return null;\n   20:   const segments = cleaned.split('.');\n   21:   if (segments.length === 0 || segments.length > 2) return null;\n   22:   for (const segment of segments) {\n   23:     if (!IDENTIFIER_SEGMENT.test(segment)) return null;\n   24:   }\n   25:   return cleaned;\n   26: }\n   27: \n   28: /**\n   29:  * Assert a table/identifier is valid; throw an HTTP-shaped 400 error if not.\n   30:  */\n   31: export function assertValidIdentifier(name: unknown, label = 'Table'): string {\n   32:   const valid = isValidIdentifier(name);\n   33:   if (!valid) {\n   34:     const err = new Error(`Ungültiger ${label}-Bezeichner`);\n   35:     (err as Error & { status: number }).status = 400;\n   36:     throw err;\n   37:   }\n   38:   return valid;\n   39: }\n   40: \n   41: export function clearColumnsCache(tableNames: string[] | null = null, cacheKey: string | null = null): void {\n   42:   if (!tableNames) {\n   43:     for (const key in COLUMNS_CACHE) {\n   44:       delete COLUMNS_CACHE[key];\n   45:     }\n   46:     console.log('[dbProxy] Cleared entire columns cache');\n   47:     return;\n   48:   }\n   49: \n   50:   for (const key in COLUMNS_CACHE) {\n   51:     const matchesTable = tableNames.some((tableName) => key.endsWith(`:${tableName}`));\n   52:     const matchesCacheKey = !cacheKey || key.startsWith(`${cacheKey}:`);\n   53:     if (matchesTable && matchesCacheKey) {\n   54:       delete COLUMNS_CACHE[key];\n   55:       console.log(`[dbProxy] Cleared cache for: ${key}`);\n   56:     }\n   57:   }\n   58: }\n   59: \n   60: export async function hasTable(dbPool: Pool, tableName: string): Promise<boolean> {\n   61:   const [rows] = await dbPool.execute(\n   62:     `SELECT COUNT(*) AS cnt\n   63:      FROM information_schema.TABLES\n   64:      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,\n   65:     [tableName]\n   66:   );\n   67: \n   68:   return Number((rows as Record<string, unknown>[])[0]?.cnt || 0) > 0;\n   69: }\n   70: \n   71: export async function hasColumn(dbPool: Pool, tableName: string, columnName: string): Promise<boolean> {\n   72:   const [rows] = await dbPool.execute(\n   73:     `SELECT COUNT(*) AS cnt\n   74:      FROM information_schema.COLUMNS\n   75:      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,\n   76:     [tableName, columnName]\n   77:   );\n   78: \n   79:   return Number((rows as Record<string, unknown>[])[0]?.cnt || 0) > 0;\n   80: }\n   81: \n   82: export async function addColumnIfMissing(\n   83:   dbPool: Pool,\n   84:   tableName: string,\n   85:   columnName: string,\n   86:   definition: string,\n   87: ): Promise<boolean> {\n   88:   if (await hasColumn(dbPool, tableName, columnName)) {\n   89:     return false;\n   90:   }\n   91: \n   92:   assertValidIdentifier(tableName, 'Tabelle');\n   93:   assertValidIdentifier(columnName, 'Spalte');\n   94:   await dbPool.execute(`ALTER TABLE \\`${tableName}\\` ADD COLUMN \\`${columnName}\\` ${definition}`);\n   95:   return true;\n   96: }\n   97: \n   98: export async function ensureColumns(\n   99:   dbPool: Pool,\n  100:   tableName: string,\n  101:   columnDefinitions: [string, string][],\n  102: ): Promise<bo",
        "error": null
      },
      {
        "iteration": 2,
        "thought": "Ich lese jetzt die Migration, die die workplace_timeslot-Tabelle erstellt, um das bestehende Datenmodell für Zeitfenster zu verstehen.",
        "tool": "read_file",
        "args": {
          "path": "server/migrations/004_create_workplace_timeslot_table.sql",
          "start_line": 1,
          "end_line": 100
        },
        "result": "# server/migrations/004_create_workplace_timeslot_table.sql (Zeilen 1-26)\n    1: -- Migration: Create WorkplaceTimeslot table for timeslot-based scheduling\n    2: -- Created: 2026-01-30\n    3: -- Feature: Zeitfenster-Besetzung (Timeslots) für Arbeitsplätze\n    4: \n    5: CREATE TABLE IF NOT EXISTS WorkplaceTimeslot (\n    6:     id VARCHAR(255) PRIMARY KEY,\n    7:     workplace_id VARCHAR(255) NOT NULL,\n    8:     label VARCHAR(100) NOT NULL,\n    9:     start_time TIME NOT NULL,\n   10:     end_time TIME NOT NULL,\n   11:     `order` INT DEFAULT 0,\n   12:     overlap_tolerance_minutes INT DEFAULT 0,\n   13:     spans_midnight BOOLEAN DEFAULT FALSE,\n   14:     created_date DATETIME(3),\n   15:     updated_date DATETIME(3),\n   16:     created_by VARCHAR(255),\n   17:     \n   18:     INDEX idx_timeslot_workplace (workplace_id)\n   19: );\n   20: \n   21: -- Note: Foreign key constraint is optional and might fail if Workplace table structure differs\n   22: -- If you need referential integrity, uncomment the following:\n   23: -- ALTER TABLE WorkplaceTimeslot \n   24: --     ADD CONSTRAINT fk_timeslot_workplace \n   25: --     FOREIGN KEY (workplace_id) REFERENCES Workplace(id) ON DELETE CASCADE;\n   26: ",
        "error": null
      },
      {
        "iteration": 3,
        "thought": "Suche nach bestehenden Wochentags-Spalten oder Zeitfenster-Modellen, um das aktuelle Datenmodell und UI-Bezug zu verifizieren.",
        "tool": "grep",
        "args": {
          "pattern": "weekday|day_of_week|Wochentag|weekly|weekday",
          "glob": "server/**/*.{ts,js,sql}"
        },
        "result": "server/routes/aiAutofill.ts:1: [code-search] existingShifts: ShiftEntry[], weekDays: string[], holidays: string[],\nserver/routes/aiAutofill.ts:1: [code-search] const { weekDays, doctors, workplaces, existingShifts, trainingRotations, qualifications, wishes, systemSettings,\nserver/routes/staff.ts:1: [code-search] const formatter = new Intl.DateTimeFormat('de-DE', { weekday: 'long', year: 'numeric',\nserver/routes/staff.ts:1: [code-search] import type { Employee } from '../utils/masterEmployeeWorkSettings.js'; import { resolveEmployeeTargetWeeklyHours } from '../utils/masterEmployeeWorkSettings.js'; import {\nserver/routes/staff.ts:1: [code-search] await dbPool.execute( 'UPDATE Doctor SET central_employee_id = ?, target_weekly_hours = ?, work_time_model_id = ? WHERE id = ?', [employee_id, resolvedWeeklyHours, employee.work_time_model_id || null, doctor_id]\nserver/utils/masterEmployeeWorkSettings.ts:1: [code-search] AND TABLE_SCHEMA = DATABASE() AND COLUMN_NAME IN ('target_weekly_hours', 'work_time_model_id', 'vacation_days')` );\nserver/utils/masterEmployeeWorkSettings.ts:1: [code-search] if (doctorColumns.has('target_weekly_hours')) { updates.push('target_weekly_hours = ?');\nserver/routes/aiAutofill.ts:511: const data = { weekDays, doctors, workplaces, existingShifts, trainingRotations, qualifications, wishes, systemSettings, holidays, scheduleRules };\nserver/routes/aiAutofill.ts:328: weekDays: string[],\nserver/routes/aiAutofill.ts:484: weekDays, doctors, workplaces, existingShifts, trainingRotations,\nserver/routes/aiAutofill.ts:491: hasWeekDays: Boolean(weekDays?.length),\nserver/routes/aiAutofill.ts:500: if (!weekDays?.length || !doctors?.length || !workplaces?.length) {\nserver/routes/aiAutofill.ts:502: weekDays: weekDays?.length || 0,\nserver/routes/aiAutofill.ts:518: const autoFrei = generateAutoFreiEntries(suggestions, workplaces, existingShifts, weekDays, holidays || []);\nserver/routes/aiAutofill.ts:550: const autoFrei = generateAutoFreiEntries(suggestions, workplaces, existingShifts, weekDays, holidays || []);\nserver/routes/aiAutofill.ts:567: console.log(`[AI AutoFill v3] ${provider} (${model}), ${clientVariants.length} variants, ${doctors.length} docs, ${weekDays.length} days`);\nserver/routes/aiAutofill.ts:573: days: weekDays.length,\nserver/routes/aiAutofill.ts:687: const autoFrei = generateAutoFreiEntries(optimizedPlan, workplaces, existingShifts, weekDays, holidays || []);\nserver/routes/master.ts:23: resolveEmployeeTargetWeeklyHours,\nserver/routes/master.ts:181: const weeklyHours = Number(targetHoursPerWeek);\nserver/routes/master.ts:182: if (!Number.isFinite(weeklyHours) || weeklyHours <= 0) return 0;\nserver/routes/master.ts:193: const fullDailyHours = weeklyHours / 5;\nserver/routes/master.ts:199: return Math.round((daysInMonth * weeklyHours / 7) * 60);\nserver/routes/master.ts:427: resolveEmployeeTargetWeeklyHours(employee) ?? 38.5,\nserver/routes/master.ts:1516: pst.name as tariff_name, pst.short_name as tariff_short_name, pst.default_weekly_hours as tariff_default_weekly_hours,\nserver/routes/master.ts:1716: pst.name as tariff_name, pst.short_name as tariff_short_name, pst.default_weekly_hours as tariff_default_weekly_hours,\nserver/routes/master.ts:3157: const { name, short_name, default_weekly_hours, default_vacation_days, description } = req.body;\nserver/routes/master.ts:3165: `INSERT INTO PayScaleTariff (id, name, short_name, default_weekly_hours, default_vacation_days, description)\nserver/routes/master.ts:3167: [id, name.trim(), short_name.trim(), default_weekly_hours ?? null, default_vacation_days ?? null, description?.trim() || null]\nserver/routes/master.ts:3185: const { name, short_name, default_weekly_hours, default_vacation_days, description, is_active, sort_order } = req.body;\nserver/routes/master.ts:3193: 'name', 'short_name', 'default_weekly_hours', 'default_vacation_days',\nserver/routes/staff.ts:100: target_hours_per_week: resolveEmployeeTargetWeeklyHours(row as unknown as Employee),\nserver/routes/staff.ts:140",
        "error": null
      },
      {
        "iteration": 4,
        "thought": "I need to locate the UI and API code that manages WorkplaceTimeslot entries, so I can see what changes are needed for weekdays. I'll grep for WorkplaceTimeslot across server and src.",
        "tool": "grep",
        "args": {
          "pattern": "WorkplaceTimeslot",
          "glob": "{server,src}/**/*.{ts,tsx,js,jsx}"
        },
        "result": "src/components/validation/useShiftValidation.tsx:1: [code-search] import { useMemo, useCallback } from 'react'; import type { ShiftEntry, Doctor, SystemSetting, Workplace, StaffingPlanEntry, WorkplaceTimeslot } from '@/types'; import type { SharedShift } from './ShiftValidation';\nsrc/components/validation/useShiftValidation.tsx:1: [code-search] // Timeslots für Zeitfenster-Validierung const { data: timeslotsData = [] as WorkplaceTimeslot[] } = useQuery({ queryKey: ['workplaceTimeslots'],\nserver/utils/ensureDefaultWorkplaceTimeslots.ts:1: [code-search] * \"Rotationen\" und benutzerdefinierte Kategorien mindestens einen * WorkplaceTimeslot-Eintrag (07:00–15:30) besitzen. Für Arbeitsplätze ohne * Timeslot wird einer angelegt und timeslots_enabled = TRUE gesetzt.\nserver/utils/ensureDefaultWorkplaceTimeslots.ts:1: [code-search] const [existingSlots] = await dbPool.execute<CountRow[]>( `SELECT COUNT(*) AS cnt FROM WorkplaceTimeslot WHERE workplace_id = ?`, [wp.id]\nserver/utils/tenantMigrations.ts:1: [code-search] } }; // ── 1. WorkplaceTimeslot table ── await createTbl('create_workplace_timeslot_table', ` CREATE TABLE IF NOT EXISTS WorkplaceTimeslot ( id VARCHAR(255) PRIMARY KEY,\nsrc/api/client.ts:1: [code-search] Workplace, WorkplaceTimeslot, Qualification,\nsrc/api/client.ts:1: [code-search] Workplace: new EntityClient<Workplace>('Workplace'), WorkplaceTimeslot: new EntityClient<WorkplaceTimeslot>('WorkplaceTimeslot'), // Untyped entities — `unknown` until types are added to src/types/models.ts\nsrc/components/schedule/ScheduleBoardContext.ts:1: [code-search] import { createContext, useContext } from 'react'; import type { Doctor, ShiftEntry, Workplace, WorkplaceTimeslot, WorkTimeModel, SystemSetting } from '@/types'; import type { CentralEmployee } from '@/types/master';\nsrc/components/schedule/ScheduleBoardContext.ts:1: [code-search] workplaces?: Workplace[]; workplaceTimeslots?: WorkplaceTimeslot[]; systemSettings?: SystemSetting[];\nsrc/types/models.ts:1: [code-search] // ── Workplace timeslot ───────────────────────────────────────────────────── export interface WorkplaceTimeslot extends Auditable { id: string; workplace_id: string; label: string;\nsrc/components/admin/SharedTimeslotEditor.tsx:77: mutationFn: (payload: Record<string, unknown>) => api.createSharedWorkplaceTimeslot(String(groupId!), workplaceId!, payload),\nsrc/components/admin/SharedTimeslotEditor.tsx:83: mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) => api.updateSharedWorkplaceTimeslot(String(groupId!), workplaceId!, id, payload),\nsrc/components/admin/SharedTimeslotEditor.tsx:89: mutationFn: (id: string) => api.deleteSharedWorkplaceTimeslot(String(groupId!), workplaceId!, id),\nsrc/components/admin/TimeslotEditor.tsx:156: mutationFn: (data: Record<string, unknown>) => db.WorkplaceTimeslot.create(data),\nsrc/components/admin/TimeslotEditor.tsx:166: mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => db.WorkplaceTimeslot.update(id, data),\nsrc/components/admin/TimeslotEditor.tsx:173: mutationFn: (id: string) => db.WorkplaceTimeslot.delete(id),\nsrc/components/admin/SharedTimeslotEditor.tsx:62: const queryKey = ['sharedWorkplaceTimeslots', groupId, workplaceId];\nsrc/components/admin/SharedTimeslotEditor.tsx:67: const response = await api.listSharedWorkplaceTimeslots(String(groupId!), workplaceId!);\nsrc/components/admin/TimeslotEditor.tsx:141: queryKey: ['workplaceTimeslots', workplaceId],\nsrc/components/admin/TimeslotEditor.tsx:143: const result = await db.WorkplaceTimeslot.filter({ workplace_id: workplaceId });\nsrc/components/admin/TimeslotEditor.tsx:158: queryClient.invalidateQueries({ queryKey: ['workplaceTimeslots', workplaceId] });\nsrc/components/admin/TimeslotEditor.tsx:168: queryClient.invalidateQueries({ queryKey: ['workplaceTimeslots', workplaceId] });\nsrc/components/admin/TimeslotEditor.tsx:175: queryClient.invalidateQueries({ queryKey: ['workplaceTimeslots', workplaceId] });",
        "error": null
      },
      {
        "iteration": 5,
        "thought": "Ich lese zuerst den TimeslotEditor, um die UI-/Formularstruktur für Zeitfenster-Definitionen zu verstehen, und danach die Model-Definitionen, um das bestehende TypeScript-Interface für WorkplaceTimeslot (und ggf. SharedWorkplaceTimeslot) zu verifizieren.",
        "tool": "read_file",
        "args": {
          "path": "src/components/admin/TimeslotEditor.tsx",
          "start_line": 1,
          "end_line": 200
        },
        "result": "# src/components/admin/TimeslotEditor.tsx (Zeilen 1-200)\n    1: import { useState } from 'react';\n    2: import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';\n    3: import type { DropResult, DraggableProvided, DroppableProvided } from '@hello-pangea/dnd';\n    4: import { db } from \"@/api/client\";\n    5: import { Button } from '@/components/ui/button';\n    6: import { Input } from '@/components/ui/input';\n    7: import { Label } from '@/components/ui/label';\n    8: import { Plus, Trash2, GripVertical, Clock, AlertCircle, Copy, Save, Star } from 'lucide-react';\n    9: import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';\n   10: import { Badge } from \"@/components/ui/badge\";\n   11: import { cn } from \"@/lib/utils\";\n   12: import { toast } from \"sonner\";\n   13: import {\n   14:     Select,\n   15:     SelectContent,\n   16:     SelectItem,\n   17:     SelectTrigger,\n   18:     SelectValue,\n   19: } from \"@/components/ui/select\";\n   20: import {\n   21:     Tooltip,\n   22:     TooltipContent,\n   23:     TooltipProvider,\n   24:     TooltipTrigger,\n   25: } from \"@/components/ui/tooltip\";\n   26: \n   27: // ——— local interfaces ———\n   28: \n   29: interface TimeslotEditorProps {\n   30:     workplaceId: string;\n   31:     defaultTolerance?: number;\n   32: }\n   33: \n   34: interface TemplateSlot {\n   35:     label: string;\n   36:     start_time: string;\n   37:     end_time: string;\n   38:     overlap_tolerance_minutes?: number;\n   39: }\n   40: \n   41: interface Template {\n   42:     name: string;\n   43:     slots: TemplateSlot[];\n   44: }\n   45: \n   46: interface Timeslot {\n   47:     id: string;\n   48:     label: string;\n   49:     start_time: string;\n   50:     end_time: string;\n   51:     order?: number;\n   52:     overlap_tolerance_minutes: number;\n   53:     spans_midnight?: boolean;\n   54:     workplace_id?: string;\n   55:     [key: string]: unknown;\n   56: }\n   57: \n   58: interface CustomTemplate {\n   59:     id: string;\n   60:     name: string;\n   61:     slots_json?: string;\n   62:     [key: string]: unknown;\n   63: }\n   64: \n   65: interface EditForm {\n   66:     label: string;\n   67:     start_time: string;\n   68:     end_time: string;\n   69:     overlap_tolerance_minutes: number;\n   70: }\n   71: \n   72: // Vordefinierte Standard-Templates\n   73: const DEFAULT_TEMPLATES: Record<string, Template> = {\n   74:     EARLY_LATE: {\n   75:         name: \"Früh / Spät\",\n   76:         slots: [\n   77:             { label: \"Früh\", start_time: \"07:00\", end_time: \"13:00\" },\n   78:             { label: \"Spät\", start_time: \"13:00\", end_time: \"20:00\" }\n   79:         ]\n   80:     },\n   81:     THREE_SHIFT: {\n   82:         name: \"Drei-Schicht\",\n   83:         slots: [\n   84:             { label: \"Früh\", start_time: \"06:00\", end_time: \"14:00\" },\n   85:             { label: \"Spät\", start_time: \"14:00\", end_time: \"22:00\" },\n   86:             { label: \"Nacht\", start_time: \"22:00\", end_time: \"06:00\" }\n   87:         ]\n   88:     },\n   89:     HALF_DAY: {\n   90:         name: \"Halbtags\",\n   91:         slots: [\n   92:             { label: \"Vormittag\", start_time: \"08:00\", end_time: \"12:00\" },\n   93:             { label: \"Nachmittag\", start_time: \"12:00\", end_time: \"17:00\" }\n   94:         ]\n   95:     },\n   96:     MORNING_AFTERNOON_EVENING: {\n   97:         name: \"Morgen / Mittag / Abend\",\n   98:         slots: [\n   99:             { label: \"Morgen\", start_time: \"07:00\", end_time: \"12:00\" },\n  100:             { label: \"Nachmittag\", start_time: \"12:00\", end_time: \"17:00\" },\n  101:             { label: \"Abend\", start_time: \"17:00\", end_time: \"22:00\" }\n  102:         ]\n  103:     }\n  104: };\n  105: \n  106: /**\n  107:  * Prüft ob ein Zeitfenster über Mitternacht geht\n  108:  */\n  109: function spansMidnight(startTime: string, endTime: string): boolean {\n  110:     const [startH, startM] = startTime.split(':').map(Number);\n  111:     const [endH, endM] = endTime.split(':').map(Number);\n  112:     const startMi",
        "error": null
      },
      {
        "iteration": 6,
        "thought": "Ich lese src/types/models.ts, um die bestehenden TypeScript-Interfaces für WorkplaceTimeslot und ggf. SharedWorkplaceTimeslot zu verifizieren und zu prüfen, ob bereits ein weekday-Feld existiert.",
        "tool": "read_file",
        "args": {
          "path": "src/types/models.ts",
          "start_line": 1,
          "end_line": 120
        },
        "result": "# src/types/models.ts (Zeilen 1-120)\n    1: // ---------------------------------------------------------------------------\n    2: // Core domain model types — derived from the MySQL schema.\n    3: // All id fields are UUID strings (VARCHAR(36)).\n    4: // All date/datetime fields are ISO strings from the DB (dateStrings: true).\n    5: // ---------------------------------------------------------------------------\n    6: \n    7: // ── Audit / common fields ──────────────────────────────────────────────────\n    8: \n    9: export interface Auditable {\n   10:   created_by?: string | null;\n   11:   created_date: string;\n   12:   updated_date: string;\n   13: }\n   14: \n   15: // ── Doctor / staff ─────────────────────────────────────────────────────────\n   16: \n   17: export interface Doctor extends Auditable {\n   18:   id: string;\n   19:   name: string;\n   20:   initials?: string | null;\n   21:   role?: string | null;\n   22:   color?: string | null;\n   23:   email?: string | null;\n   24:   google_email?: string | null;\n   25:   fte: number;\n   26:   target_weekly_hours?: number | null;\n   27:   contract_end_date?: string | null;\n   28:   exclude_from_staffing_plan: boolean;\n   29:   receive_email_notifications?: boolean;\n   30:   central_employee_id?: string | null;\n   31:   work_time_model_id?: string | null;\n   32:   part_time_model?: string | null;\n   33:   order: number;\n   34:   is_active: boolean;\n   35: }\n   36: \n   37: // ── Workplace ──────────────────────────────────────────────────────────────\n   38: \n   39: export type ConsecutiveDaysMode = 'forbidden' | 'allowed' | 'preferred';\n   40: \n   41: export interface Workplace extends Auditable {\n   42:   id: string;\n   43:   name: string;\n   44:   category: string;\n   45:   color?: string | null;\n   46:   active_days?: number[] | null;\n   47:   time?: string | null;\n   48:   allows_multiple: boolean;\n   49:   timeslots_enabled: boolean;\n   50:   default_overlap_tolerance_minutes: number;\n   51:   work_time_percentage: number;\n   52:   affects_availability: boolean;\n   53:   allows_rotation_concurrently?: boolean;\n   54:   allows_consecutive_days?: boolean;\n   55:   min_staff: number;\n   56:   optimal_staff: number;\n   57:   service_type?: number | null;\n   58:   allows_absence_overlap?: boolean;\n   59:   consecutive_days_mode: ConsecutiveDaysMode;\n   60:   order: number;\n   61:   is_active: boolean;\n   62:   auto_off: boolean;\n   63: }\n   64: \n   65: // ── Shift ──────────────────────────────────────────────────────────────────\n   66: \n   67: export interface ShiftEntry extends Auditable {\n   68:   id: string;\n   69:   doctor_id?: string | null;\n   70:   date: string;\n   71:   position: string;\n   72:   section?: string | null;\n   73:   timeslot_id?: string | null;\n   74:   note?: string | null;\n   75:   start_time?: string | null;\n   76:   end_time?: string | null;\n   77:   break_minutes?: number | null;\n   78:   is_free_text: boolean;\n   79:   free_text_value?: string | null;\n   80:   isPreview?: boolean;\n   81:   order: number;\n   82:   /** Set on central-absence entries imported from Tisoware or other tenants. Absent on local-only entries. */\n   83:   source_tenant_id?: string | null;\n   84:   /** Internal use only, set on central-absence entries. */\n   85:   source_tenant_doctor_id?: string | null;\n   86: }\n   87: \n   88: // ── Wish ───────────────────────────────────────────────────────────────────\n   89: \n   90: export type WishType = 'service' | 'absence' | string;\n   91: export type WishPriority = 'low' | 'medium' | 'high';\n   92: export type WishStatus = 'pending' | 'approved' | 'rejected';\n   93: \n   94: export interface WishRequest extends Auditable {\n   95:   id: string;\n   96:   doctor_id: string;\n   97:   date: string;\n   98:   type: WishType;\n   99:   position?: string | null;\n  100:   priority: WishPriority;\n  101:   reason?: string | null;\n  102:   status: WishStatus;\n  103:   admin_comment?: string | null;\n  104:   range_start?: string | null;\n  105:   range_",
        "error": null
      }
    ],
    "tokens": {
      "prompt": 51750,
      "completion": 13957
    }
  },
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Zusammenfassung:** Erweitert das WorkplaceTimeslot-Datenmodell um eine weekday-Spalte (0–6, NULL=alle Tage) und passt den TimeslotEditor an, um wochentagsspezifische Zeitfenster zu erfassen.\n\n**Aufgabe:**\nFüge eine neue Migration hinzu, die die Tabelle workplace_timeslots um die Spalte weekday (TINYINT UNSIGNED NULL) erweitert. Aktualisiere das Schema-Registry, damit der generische EntityClient die neue Spalte akzeptiert. Erweitere die TimeslotEditor-Komponente um ein Auswahlfeld für den Wochentag (Montag bis Sonntag, Option 'Alle Tage' = NULL) und sorge dafür, dass der weekday-Wert beim Erstellen/Bearbeiten im Payload enthalten ist und in der Liste angezeigt wird. Bestehende Zeilen behalten NULL und gelten weiterhin für alle Tage; neue Einträge können pro Wochentag angelegt werden.\n\n**Change-Kind:** `extend`\n\n**Allowed Files:**\n- `server/utils/schema.ts`\n- `src/components/admin/TimeslotEditor.tsx`\n\n**Schritte:**\n1. **Migration für weekday-Spalte anlegen**\n   - Erstelle die Datei server/migrations/029_add_workplace_timeslot_weekday.sql mit folgendem Inhalt: ALTER TABLE workplace_timeslots ADD COLUMN weekday TINYINT UNSIGNED NULL COMMENT '0=Montag, ..., 6=Sonntag, NULL=alle Tage' AFTER label;\n   - Dateien: server/migrations/029_add_workplace_timeslot_weekday.sql\n2. **Schema-Registry aktualisieren**\n   - In server/utils/schema.ts die Spaltendefinition für workplace_timeslots um das Feld weekday ergänzen (Typ: tinyint, nullable: true, Kommentar wie in der Migration). Bestehende Spalten und Exporte unverändert lassen.\n   - Dateien: server/utils/schema.ts\n3. **TimeslotEditor um Wochentag-Auswahl erweitern**\n   - In src/components/admin/TimeslotEditor.tsx die Interfaces Timeslot und EditForm um weekday?: number | null erweitern. Ein Select-Feld mit Optionen 'Alle Tage' (null) sowie Montag (0) bis Sonntag (6) hinzufügen. Beim Absenden den weekday-Wert in den create/update-Payload aufnehmen. In der Listenansicht den Wochentag als Kürzel (z.B. Mo, Di, …) oder 'Alle Tage' anzeigen. Bestehende Template-Logik (DEFAULT_TEMPLATES) unverändert lassen.\n   - Dateien: src/components/admin/TimeslotEditor.tsx\n\n**Constraints:**\n- Keine Änderungen an bestehenden Migrationsdateien; neue Migration mit eindeutiger Nummer anlegen.\n- weekday als TINYINT UNSIGNED NULL definieren; NULL bedeutet 'alle Tage'.\n- Alle bestehenden Spalten und Verhaltensweisen beibehalten.\n- Weiterhin den generischen EntityClient verwenden; keine neuen API-Endpunkte einführen.\n- Keine Änderungen an der Scheduling-Logik in diesem Ticket.\n- SharedTimeslotEditor nicht anpassen – die Erweiterung betrifft ausschließlich WorkplaceTimeslot.\n- HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n\n**Symbols to preserve:**\n- `src/components/admin/TimeslotEditor.tsx` :: `Timeslot`\n- `src/components/admin/TimeslotEditor.tsx` :: `EditForm`\n- `src/components/admin/TimeslotEditor.tsx` :: `TemplateSlot`\n- `src/components/admin/TimeslotEditor.tsx` :: `DEFAULT_TEMPLATES`\n\n**Risiken:**\n- Die Scheduling-Logik, die workplace_timeslots liest, filtert derzeit möglicherweise nicht nach Wochentag; dadurch könnten mehrere weekday-Zeilen fälschlich als gleichzeitig gültig interpretiert werden. Dies ist bewusst nicht Teil dieses Tickets und muss separat ergänzt werden.\n- Bestehende Zeilen ohne weekday (NULL) verhalten sich weiterhin wie bisher; die Umstellung auf ausschließlich wochentagsspezifische Einträge ist optional.\n- Auf einen Unique-Constraint über (workplace_id, weekday) wird verzichtet, da bestehende NULL-Werte und mehrfache Alt-Einträge dies erschweren.\n- KONSISTENZ-WARNUNG: Plan erwaehnt \"weekday-spalte\" obwohl der Architect zuvor verifiziert hatte: \"Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).\". Reviewer/Approver bitte pruefen.\n- HALLUZINATION-VERDACHT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n\n**Aufwand:** M\n\n**Verifizierte Fakten (Architect-Tools):**\n- WorkplaceTimeslot-Tabelle (Migration 004) enthält Spalten: id, workplace_id, label, start_time, end_time, order, overlap_tolerance_minutes, spans_midnight, created_date, updated_date, created_by; keine weekday-Spalte.\n- grep 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} lieferte Treffer nur in aiAutofill/staff/masterEmployeeWorkSettings (z.B. weekDays, weekly hours), aber keine in timeslot-bezogenen Tabellen/Dateien.\n- TimeslotEditor.tsx (Zeilen 1-200) definiert Interfaces Timeslot, EditForm, TemplateSlot etc. und DEFAULT_TEMPLATES; Formular bearbeitet label/start/end/overlap_tolerance_minutes, kein weekday.\n- API-Client nutzt generischen EntityClient für WorkplaceTimeslot (db.WorkplaceTimeslot.create/update/filter).\n- Es gibt eine SharedTimeslotEditor.tsx, die API-Endpunkte für sharedWorkplaceTimeslots verwendet (list/create/update/delete).\n\n_Basierend auf 6 Tool-Call(s)._\n\n**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**\n- Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).\n- grep nach 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} ergab keine Treffer in timeslot-spezifischen Dateien.\n\n**⚠ Konsistenz-Warnungen:**\n- Plan erwaehnt `weekday-spalte` trotz Verifizierung: _Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL)._",
  "_artifacts": [
    {
      "kind": "implementation_plan",
      "filename": "implementation_plan.md",
      "content": "**Zusammenfassung:** Erweitert das WorkplaceTimeslot-Datenmodell um eine weekday-Spalte (0–6, NULL=alle Tage) und passt den TimeslotEditor an, um wochentagsspezifische Zeitfenster zu erfassen.\n\n**Aufgabe:**\nFüge eine neue Migration hinzu, die die Tabelle workplace_timeslots um die Spalte weekday (TINYINT UNSIGNED NULL) erweitert. Aktualisiere das Schema-Registry, damit der generische EntityClient die neue Spalte akzeptiert. Erweitere die TimeslotEditor-Komponente um ein Auswahlfeld für den Wochentag (Montag bis Sonntag, Option 'Alle Tage' = NULL) und sorge dafür, dass der weekday-Wert beim Erstellen/Bearbeiten im Payload enthalten ist und in der Liste angezeigt wird. Bestehende Zeilen behalten NULL und gelten weiterhin für alle Tage; neue Einträge können pro Wochentag angelegt werden.\n\n**Change-Kind:** `extend`\n\n**Allowed Files:**\n- `server/utils/schema.ts`\n- `src/components/admin/TimeslotEditor.tsx`\n\n**Schritte:**\n1. **Migration für weekday-Spalte anlegen**\n   - Erstelle die Datei server/migrations/029_add_workplace_timeslot_weekday.sql mit folgendem Inhalt: ALTER TABLE workplace_timeslots ADD COLUMN weekday TINYINT UNSIGNED NULL COMMENT '0=Montag, ..., 6=Sonntag, NULL=alle Tage' AFTER label;\n   - Dateien: server/migrations/029_add_workplace_timeslot_weekday.sql\n2. **Schema-Registry aktualisieren**\n   - In server/utils/schema.ts die Spaltendefinition für workplace_timeslots um das Feld weekday ergänzen (Typ: tinyint, nullable: true, Kommentar wie in der Migration). Bestehende Spalten und Exporte unverändert lassen.\n   - Dateien: server/utils/schema.ts\n3. **TimeslotEditor um Wochentag-Auswahl erweitern**\n   - In src/components/admin/TimeslotEditor.tsx die Interfaces Timeslot und EditForm um weekday?: number | null erweitern. Ein Select-Feld mit Optionen 'Alle Tage' (null) sowie Montag (0) bis Sonntag (6) hinzufügen. Beim Absenden den weekday-Wert in den create/update-Payload aufnehmen. In der Listenansicht den Wochentag als Kürzel (z.B. Mo, Di, …) oder 'Alle Tage' anzeigen. Bestehende Template-Logik (DEFAULT_TEMPLATES) unverändert lassen.\n   - Dateien: src/components/admin/TimeslotEditor.tsx\n\n**Constraints:**\n- Keine Änderungen an bestehenden Migrationsdateien; neue Migration mit eindeutiger Nummer anlegen.\n- weekday als TINYINT UNSIGNED NULL definieren; NULL bedeutet 'alle Tage'.\n- Alle bestehenden Spalten und Verhaltensweisen beibehalten.\n- Weiterhin den generischen EntityClient verwenden; keine neuen API-Endpunkte einführen.\n- Keine Änderungen an der Scheduling-Logik in diesem Ticket.\n- SharedTimeslotEditor nicht anpassen – die Erweiterung betrifft ausschließlich WorkplaceTimeslot.\n- HALLUZINIERTE DATEI ENTFERNT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" — diese Datei existiert nicht im Repo und wurde vom Coding-Bot ignoriert.\n\n**Symbols to preserve:**\n- `src/components/admin/TimeslotEditor.tsx` :: `Timeslot`\n- `src/components/admin/TimeslotEditor.tsx` :: `EditForm`\n- `src/components/admin/TimeslotEditor.tsx` :: `TemplateSlot`\n- `src/components/admin/TimeslotEditor.tsx` :: `DEFAULT_TEMPLATES`\n\n**Risiken:**\n- Die Scheduling-Logik, die workplace_timeslots liest, filtert derzeit möglicherweise nicht nach Wochentag; dadurch könnten mehrere weekday-Zeilen fälschlich als gleichzeitig gültig interpretiert werden. Dies ist bewusst nicht Teil dieses Tickets und muss separat ergänzt werden.\n- Bestehende Zeilen ohne weekday (NULL) verhalten sich weiterhin wie bisher; die Umstellung auf ausschließlich wochentagsspezifische Einträge ist optional.\n- Auf einen Unique-Constraint über (workplace_id, weekday) wird verzichtet, da bestehende NULL-Werte und mehrfache Alt-Einträge dies erschweren.\n- KONSISTENZ-WARNUNG: Plan erwaehnt \"weekday-spalte\" obwohl der Architect zuvor verifiziert hatte: \"Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).\". Reviewer/Approver bitte pruefen.\n- HALLUZINATION-VERDACHT: \"server/migrations/029_add_workplace_timeslot_weekday.sql\" existiert nicht im Repo-Tree und keine aehnlich benannte Datei gefunden. Wahrscheinlich vom Modell erfunden.\n\n**Aufwand:** M\n\n**Verifizierte Fakten (Architect-Tools):**\n- WorkplaceTimeslot-Tabelle (Migration 004) enthält Spalten: id, workplace_id, label, start_time, end_time, order, overlap_tolerance_minutes, spans_midnight, created_date, updated_date, created_by; keine weekday-Spalte.\n- grep 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} lieferte Treffer nur in aiAutofill/staff/masterEmployeeWorkSettings (z.B. weekDays, weekly hours), aber keine in timeslot-bezogenen Tabellen/Dateien.\n- TimeslotEditor.tsx (Zeilen 1-200) definiert Interfaces Timeslot, EditForm, TemplateSlot etc. und DEFAULT_TEMPLATES; Formular bearbeitet label/start/end/overlap_tolerance_minutes, kein weekday.\n- API-Client nutzt generischen EntityClient für WorkplaceTimeslot (db.WorkplaceTimeslot.create/update/filter).\n- Es gibt eine SharedTimeslotEditor.tsx, die API-Endpunkte für sharedWorkplaceTimeslots verwendet (list/create/update/delete).\n\n_Basierend auf 6 Tool-Call(s)._\n\n**Verbotene Annahmen (per Tool als nicht-existent verifiziert):**\n- Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL).\n- grep nach 'weekday|day_of_week|Wochentag' in server/**/*.{ts,js,sql} ergab keine Treffer in timeslot-spezifischen Dateien.\n\n**⚠ Konsistenz-Warnungen:**\n- Plan erwaehnt `weekday-spalte` trotz Verifizierung: _Es gibt keine weekday-Spalte in der WorkplaceTimeslot-Migration 004 (bestätigt durch Lesen der SQL)._"
    }
  ]
}
```
