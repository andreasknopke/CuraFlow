# Integration Reviewer

- Ticket: #42a1dd2c-3981-4755-b711-0faf88e03caa — Wunsch mit Zeitfenster
- Stage: `integration`
- Status: `done`
- Bearbeiter: Integration-Bot (ai)
- Provider/Modell: `openai_local` / `local`
- Gestartet: 2026-09-24 13:19:53
- Beendet: 2026-09-24 13:27:39
- Dauer: 106855 ms

## Bericht

> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow

**Verdict:** `approve_with_changes`
**Empfohlener Coding-Level:** `medium`
_Nach Korrektur von Schritt 4b (Streichung der Shift-Erstellung) reduziert sich die Aufgabe auf klare Pattern-Following-Arbeit: Migration + Whitelist-Eintrag + UI-Felder + optionales Durchreichen. Die eigentliche Komplexität (Shift-Erstellung, Cross-Tenant) wird in Folge-Tickets ausgelagert._

Der Plan folgt korrekt dem dbProxy/entityDescriptor-Pattern und dem Migrations-Muster (013). Zwei Punkte erfordern zwingende Anpassung: (1) Schritt 4b ist architektonisch falsch — getServiceWishStatus ist eine PURE HELPER-FUNKTION ohne Side-Effects, die nur einen Status-String zurückgibt. Shift-Erstellung findet dort NICHT statt. Die automatische Wochenplan-Übernahme kann nicht an dieser Stelle implementiert werden. (2) Das WishEntry-Interface ist lokal in WishRequestDialog.tsx definiert und wird nicht exportiert — WishMonthOverview.tsx verwendet vermutlich eine andere Datenstruktur, die über Props/Fetch kommt. Der Datenfluss muss dort separat erweitert werden.

**MUST FOLLOW:**
- Migration-Syntax: ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL (Muster aus 013, mit IF NOT EXISTS für Idempotenz)
- entityDescriptors.ts: Nur die Whitelist-Einträge für WishRequest erweitern, keine bestehenden Keys oder Exports ändern
- Neue Felder im Frontend als optional (?: string | undefined) deklarieren — NULL/undefined bedeutet 'Standard verwenden'
- WorkplaceTimeslot-Lookup im Dialog über db.WorkplaceTimeslot.list({ workplace_id: ... }) via useQuery, KEIN neuer dedizierter API-Endpoint
- Nur senden wenn Wert vom Default abweicht — sonst undefined im Submit-Payload
- Kein Breaking Change an bestehenden Exports (WishSubmissionTarget, ExistingWishLike, getServiceWishStatus-Signatur)

**MUST AVOID:**
- Shift-/Schedule-Erstellung in getServiceWishStatus implementieren (ist pure helper, darf keine Side-Effects bekommen)
- requested_time_window_start/end als VARCHAR definieren (muss TIME sein)
- Hartkodierten Default-Zeitwert im Frontend — muss dynamisch aus WorkplaceTimeslot kommen
- CentralWishRequest/crossTenant-Sync in diesem Ticket anpassen (Folge-Ticket)
- Neue API-Routes für Timeslot-Lookup erstellen (dbProxy generischer Pfad genügt)
- WishEntry-Interface aus WishRequestDialog.tsx exportieren ohne Refactoring (könnte Breaking Changes in Consumer-Code verursachen)

**Regelverletzungen:**
- Schritt 4b des Plans beschreibt eine Shift-Erstellung in getServiceWishStatus — verstösst gegen das Architektur-Pattern (pure helper → side-effect-free). Die Shift-Erstellung findet an anderer Stelle statt oder existiert noch nicht.
- Plan behandelt requested_time_window_start/end als TIME(Sekunden) im Frontend — HTML <input type='time'> liefert standardmässig nur HH:MM. MySQL TIME erwartet ggf. HH:MM:SS. Implizite Konvention klären.

**Integrations-Risiken:**
- WorkplaceTimeslot-List-Call im Dialog könnte durch TENANT_BASE_TABLES-Guard blockiert werden (medium confidence — nicht sicher ob Tabelle im allowlist-Pfad durchläuft). Fallback: Tabelle explizit zu TENANT_BASE_TABLES hinzufügen.
- WishMonthOverview.tsx empfängt Daten vermutlich über einen separaten Query/Props-Pfad — neue Spalten könnten im Fetch nicht enthalten sein, wenn der Query SELECT * nutzt aber das Interface nicht aktualisiert wurde.
- Cross-Tenant-Sync (centralWishes.ts): Bei zentralem Wunschwechsel geht requested_time_window verloren, da centralWishes.ts das Feld nicht mappen kann. Nutzer-sichtbarer Datenverlust bei Cross-Tenant-Szenarien.
- Approval-Flow: Falls auto_create_shift_on_approval existiert und in entityDescriptors.ts verankert ist, muss dort ebenfalls die Zeitfenster-Logik ergänzt werden — Plan adressiert das NICHT und es ist unklar ob/wie das passiert.

**Empfohlene Aenderungen:**
- SCHRITT 4B STREICHEN/UMSCHREIBEN: Entferne die Annahme dass getServiceWishStatus Shifts erstellt. Formuliere um zu: 'requested_time_window_start/end werden im WishRequest persistiert. Die manuelle Übernahme durch den Planner erfolgt auf Basis der angezeigten Abweichung (Schritt 5). Automatische Shift-Erstellung aus Zeitfenster = Folge-Ticket.'
- SCHRITT 3b VERFEINERN: Kläre ob WishRequestDialog bereits Workplace-Kontext hat (z.B. über Props oder Context). Falls nicht, muss ein useQuery für db.WorkplaceTimeslot.list({ workplace_id: selectedWorkplaceId }) ergänzt werden mit Loading-State für die Inputs.
- SCHRITT 5: Prüfe wie WishMonthOverview seine Daten empfängt (Props-Typ, Query, Context). Falls WishEntry dort separat definiert ist, muss das dortige Interface um requested_time_window_start/end?: string erweitert werden — NICHT das aus WishRequestDialog exportieren.
- FOLGE-TICKET ERSTELLEN: (a) Cross-Tenant-Sync für requested_time_window, (b) Automatische Shift-Erstellung bei Approval mit custom time window (Ort: entityDescriptors.ts oder dedizierter Approval-Service).
- MIGRATION: Nutze EXAKT das Muster von 013: `ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL, ADD COLUMN IF NOT EXISTS requested_time_window_end TIME DEFAULT NULL;`

## Vollstaendiges Output-Payload

```json
{
  "verdict": "approve_with_changes",
  "rationale": "Der Plan folgt korrekt dem dbProxy/entityDescriptor-Pattern und dem Migrations-Muster (013). Zwei Punkte erfordern zwingende Anpassung: (1) Schritt 4b ist architektonisch falsch — getServiceWishStatus ist eine PURE HELPER-FUNKTION ohne Side-Effects, die nur einen Status-String zurückgibt. Shift-Erstellung findet dort NICHT statt. Die automatische Wochenplan-Übernahme kann nicht an dieser Stelle implementiert werden. (2) Das WishEntry-Interface ist lokal in WishRequestDialog.tsx definiert und wird nicht exportiert — WishMonthOverview.tsx verwendet vermutlich eine andere Datenstruktur, die über Props/Fetch kommt. Der Datenfluss muss dort separat erweitert werden.",
  "must_follow": [
    "Migration-Syntax: ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL (Muster aus 013, mit IF NOT EXISTS für Idempotenz)",
    "entityDescriptors.ts: Nur die Whitelist-Einträge für WishRequest erweitern, keine bestehenden Keys oder Exports ändern",
    "Neue Felder im Frontend als optional (?: string | undefined) deklarieren — NULL/undefined bedeutet 'Standard verwenden'",
    "WorkplaceTimeslot-Lookup im Dialog über db.WorkplaceTimeslot.list({ workplace_id: ... }) via useQuery, KEIN neuer dedizierter API-Endpoint",
    "Nur senden wenn Wert vom Default abweicht — sonst undefined im Submit-Payload",
    "Kein Breaking Change an bestehenden Exports (WishSubmissionTarget, ExistingWishLike, getServiceWishStatus-Signatur)"
  ],
  "must_avoid": [
    "Shift-/Schedule-Erstellung in getServiceWishStatus implementieren (ist pure helper, darf keine Side-Effects bekommen)",
    "requested_time_window_start/end als VARCHAR definieren (muss TIME sein)",
    "Hartkodierten Default-Zeitwert im Frontend — muss dynamisch aus WorkplaceTimeslot kommen",
    "CentralWishRequest/crossTenant-Sync in diesem Ticket anpassen (Folge-Ticket)",
    "Neue API-Routes für Timeslot-Lookup erstellen (dbProxy generischer Pfad genügt)",
    "WishEntry-Interface aus WishRequestDialog.tsx exportieren ohne Refactoring (könnte Breaking Changes in Consumer-Code verursachen)"
  ],
  "doc_references": [
    "server/migrations/013_add_wishrequest_range_columns.sql",
    "server/repos/entityDescriptors.ts",
    "server/routes/dbProxy.ts",
    "src/components/wishlist/wishSubmission.ts",
    "src/components/wishlist/WishRequestDialog.tsx",
    "src/components/wishlist/WishMonthOverview.tsx",
    "server/utils/centralWishes.ts"
  ],
  "rule_violations": [
    "Schritt 4b des Plans beschreibt eine Shift-Erstellung in getServiceWishStatus — verstösst gegen das Architektur-Pattern (pure helper → side-effect-free). Die Shift-Erstellung findet an anderer Stelle statt oder existiert noch nicht.",
    "Plan behandelt requested_time_window_start/end als TIME(Sekunden) im Frontend — HTML <input type='time'> liefert standardmässig nur HH:MM. MySQL TIME erwartet ggf. HH:MM:SS. Implizite Konvention klären."
  ],
  "integration_risks": [
    "WorkplaceTimeslot-List-Call im Dialog könnte durch TENANT_BASE_TABLES-Guard blockiert werden (medium confidence — nicht sicher ob Tabelle im allowlist-Pfad durchläuft). Fallback: Tabelle explizit zu TENANT_BASE_TABLES hinzufügen.",
    "WishMonthOverview.tsx empfängt Daten vermutlich über einen separaten Query/Props-Pfad — neue Spalten könnten im Fetch nicht enthalten sein, wenn der Query SELECT * nutzt aber das Interface nicht aktualisiert wurde.",
    "Cross-Tenant-Sync (centralWishes.ts): Bei zentralem Wunschwechsel geht requested_time_window verloren, da centralWishes.ts das Feld nicht mappen kann. Nutzer-sichtbarer Datenverlust bei Cross-Tenant-Szenarien.",
    "Approval-Flow: Falls auto_create_shift_on_approval existiert und in entityDescriptors.ts verankert ist, muss dort ebenfalls die Zeitfenster-Logik ergänzt werden — Plan adressiert das NICHT und es ist unklar ob/wie das passiert."
  ],
  "recommended_changes": [
    "SCHRITT 4B STREICHEN/UMSCHREIBEN: Entferne die Annahme dass getServiceWishStatus Shifts erstellt. Formuliere um zu: 'requested_time_window_start/end werden im WishRequest persistiert. Die manuelle Übernahme durch den Planner erfolgt auf Basis der angezeigten Abweichung (Schritt 5). Automatische Shift-Erstellung aus Zeitfenster = Folge-Ticket.'",
    "SCHRITT 3b VERFEINERN: Kläre ob WishRequestDialog bereits Workplace-Kontext hat (z.B. über Props oder Context). Falls nicht, muss ein useQuery für db.WorkplaceTimeslot.list({ workplace_id: selectedWorkplaceId }) ergänzt werden mit Loading-State für die Inputs.",
    "SCHRITT 5: Prüfe wie WishMonthOverview seine Daten empfängt (Props-Typ, Query, Context). Falls WishEntry dort separat definiert ist, muss das dortige Interface um requested_time_window_start/end?: string erweitert werden — NICHT das aus WishRequestDialog exportieren.",
    "FOLGE-TICKET ERSTELLEN: (a) Cross-Tenant-Sync für requested_time_window, (b) Automatische Shift-Erstellung bei Approval mit custom time window (Ort: entityDescriptors.ts oder dedizierter Approval-Service).",
    "MIGRATION: Nutze EXAKT das Muster von 013: `ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL, ADD COLUMN IF NOT EXISTS requested_time_window_end TIME DEFAULT NULL;`"
  ],
  "recommended_complexity": "medium",
  "complexity_rationale": "Nach Korrektur von Schritt 4b (Streichung der Shift-Erstellung) reduziert sich die Aufgabe auf klare Pattern-Following-Arbeit: Migration + Whitelist-Eintrag + UI-Felder + optionales Durchreichen. Die eigentliche Komplexität (Shift-Erstellung, Cross-Tenant) wird in Folge-Tickets ausgelagert.",
  "open_questions": [],
  "markdown": "> System: CuraFlow (ID 1) · Repo: andreasknopke/CuraFlow\n\n**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `medium`\n_Nach Korrektur von Schritt 4b (Streichung der Shift-Erstellung) reduziert sich die Aufgabe auf klare Pattern-Following-Arbeit: Migration + Whitelist-Eintrag + UI-Felder + optionales Durchreichen. Die eigentliche Komplexität (Shift-Erstellung, Cross-Tenant) wird in Folge-Tickets ausgelagert._\n\nDer Plan folgt korrekt dem dbProxy/entityDescriptor-Pattern und dem Migrations-Muster (013). Zwei Punkte erfordern zwingende Anpassung: (1) Schritt 4b ist architektonisch falsch — getServiceWishStatus ist eine PURE HELPER-FUNKTION ohne Side-Effects, die nur einen Status-String zurückgibt. Shift-Erstellung findet dort NICHT statt. Die automatische Wochenplan-Übernahme kann nicht an dieser Stelle implementiert werden. (2) Das WishEntry-Interface ist lokal in WishRequestDialog.tsx definiert und wird nicht exportiert — WishMonthOverview.tsx verwendet vermutlich eine andere Datenstruktur, die über Props/Fetch kommt. Der Datenfluss muss dort separat erweitert werden.\n\n**MUST FOLLOW:**\n- Migration-Syntax: ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL (Muster aus 013, mit IF NOT EXISTS für Idempotenz)\n- entityDescriptors.ts: Nur die Whitelist-Einträge für WishRequest erweitern, keine bestehenden Keys oder Exports ändern\n- Neue Felder im Frontend als optional (?: string | undefined) deklarieren — NULL/undefined bedeutet 'Standard verwenden'\n- WorkplaceTimeslot-Lookup im Dialog über db.WorkplaceTimeslot.list({ workplace_id: ... }) via useQuery, KEIN neuer dedizierter API-Endpoint\n- Nur senden wenn Wert vom Default abweicht — sonst undefined im Submit-Payload\n- Kein Breaking Change an bestehenden Exports (WishSubmissionTarget, ExistingWishLike, getServiceWishStatus-Signatur)\n\n**MUST AVOID:**\n- Shift-/Schedule-Erstellung in getServiceWishStatus implementieren (ist pure helper, darf keine Side-Effects bekommen)\n- requested_time_window_start/end als VARCHAR definieren (muss TIME sein)\n- Hartkodierten Default-Zeitwert im Frontend — muss dynamisch aus WorkplaceTimeslot kommen\n- CentralWishRequest/crossTenant-Sync in diesem Ticket anpassen (Folge-Ticket)\n- Neue API-Routes für Timeslot-Lookup erstellen (dbProxy generischer Pfad genügt)\n- WishEntry-Interface aus WishRequestDialog.tsx exportieren ohne Refactoring (könnte Breaking Changes in Consumer-Code verursachen)\n\n**Regelverletzungen:**\n- Schritt 4b des Plans beschreibt eine Shift-Erstellung in getServiceWishStatus — verstösst gegen das Architektur-Pattern (pure helper → side-effect-free). Die Shift-Erstellung findet an anderer Stelle statt oder existiert noch nicht.\n- Plan behandelt requested_time_window_start/end als TIME(Sekunden) im Frontend — HTML <input type='time'> liefert standardmässig nur HH:MM. MySQL TIME erwartet ggf. HH:MM:SS. Implizite Konvention klären.\n\n**Integrations-Risiken:**\n- WorkplaceTimeslot-List-Call im Dialog könnte durch TENANT_BASE_TABLES-Guard blockiert werden (medium confidence — nicht sicher ob Tabelle im allowlist-Pfad durchläuft). Fallback: Tabelle explizit zu TENANT_BASE_TABLES hinzufügen.\n- WishMonthOverview.tsx empfängt Daten vermutlich über einen separaten Query/Props-Pfad — neue Spalten könnten im Fetch nicht enthalten sein, wenn der Query SELECT * nutzt aber das Interface nicht aktualisiert wurde.\n- Cross-Tenant-Sync (centralWishes.ts): Bei zentralem Wunschwechsel geht requested_time_window verloren, da centralWishes.ts das Feld nicht mappen kann. Nutzer-sichtbarer Datenverlust bei Cross-Tenant-Szenarien.\n- Approval-Flow: Falls auto_create_shift_on_approval existiert und in entityDescriptors.ts verankert ist, muss dort ebenfalls die Zeitfenster-Logik ergänzt werden — Plan adressiert das NICHT und es ist unklar ob/wie das passiert.\n\n**Empfohlene Aenderungen:**\n- SCHRITT 4B STREICHEN/UMSCHREIBEN: Entferne die Annahme dass getServiceWishStatus Shifts erstellt. Formuliere um zu: 'requested_time_window_start/end werden im WishRequest persistiert. Die manuelle Übernahme durch den Planner erfolgt auf Basis der angezeigten Abweichung (Schritt 5). Automatische Shift-Erstellung aus Zeitfenster = Folge-Ticket.'\n- SCHRITT 3b VERFEINERN: Kläre ob WishRequestDialog bereits Workplace-Kontext hat (z.B. über Props oder Context). Falls nicht, muss ein useQuery für db.WorkplaceTimeslot.list({ workplace_id: selectedWorkplaceId }) ergänzt werden mit Loading-State für die Inputs.\n- SCHRITT 5: Prüfe wie WishMonthOverview seine Daten empfängt (Props-Typ, Query, Context). Falls WishEntry dort separat definiert ist, muss das dortige Interface um requested_time_window_start/end?: string erweitert werden — NICHT das aus WishRequestDialog exportieren.\n- FOLGE-TICKET ERSTELLEN: (a) Cross-Tenant-Sync für requested_time_window, (b) Automatische Shift-Erstellung bei Approval mit custom time window (Ort: entityDescriptors.ts oder dedizierter Approval-Service).\n- MIGRATION: Nutze EXAKT das Muster von 013: `ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL, ADD COLUMN IF NOT EXISTS requested_time_window_end TIME DEFAULT NULL;`",
  "_artifacts": [
    {
      "kind": "integration_assessment",
      "filename": "integration_assessment.md",
      "content": "**Verdict:** `approve_with_changes`\n**Empfohlener Coding-Level:** `medium`\n_Nach Korrektur von Schritt 4b (Streichung der Shift-Erstellung) reduziert sich die Aufgabe auf klare Pattern-Following-Arbeit: Migration + Whitelist-Eintrag + UI-Felder + optionales Durchreichen. Die eigentliche Komplexität (Shift-Erstellung, Cross-Tenant) wird in Folge-Tickets ausgelagert._\n\nDer Plan folgt korrekt dem dbProxy/entityDescriptor-Pattern und dem Migrations-Muster (013). Zwei Punkte erfordern zwingende Anpassung: (1) Schritt 4b ist architektonisch falsch — getServiceWishStatus ist eine PURE HELPER-FUNKTION ohne Side-Effects, die nur einen Status-String zurückgibt. Shift-Erstellung findet dort NICHT statt. Die automatische Wochenplan-Übernahme kann nicht an dieser Stelle implementiert werden. (2) Das WishEntry-Interface ist lokal in WishRequestDialog.tsx definiert und wird nicht exportiert — WishMonthOverview.tsx verwendet vermutlich eine andere Datenstruktur, die über Props/Fetch kommt. Der Datenfluss muss dort separat erweitert werden.\n\n**MUST FOLLOW:**\n- Migration-Syntax: ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL (Muster aus 013, mit IF NOT EXISTS für Idempotenz)\n- entityDescriptors.ts: Nur die Whitelist-Einträge für WishRequest erweitern, keine bestehenden Keys oder Exports ändern\n- Neue Felder im Frontend als optional (?: string | undefined) deklarieren — NULL/undefined bedeutet 'Standard verwenden'\n- WorkplaceTimeslot-Lookup im Dialog über db.WorkplaceTimeslot.list({ workplace_id: ... }) via useQuery, KEIN neuer dedizierter API-Endpoint\n- Nur senden wenn Wert vom Default abweicht — sonst undefined im Submit-Payload\n- Kein Breaking Change an bestehenden Exports (WishSubmissionTarget, ExistingWishLike, getServiceWishStatus-Signatur)\n\n**MUST AVOID:**\n- Shift-/Schedule-Erstellung in getServiceWishStatus implementieren (ist pure helper, darf keine Side-Effects bekommen)\n- requested_time_window_start/end als VARCHAR definieren (muss TIME sein)\n- Hartkodierten Default-Zeitwert im Frontend — muss dynamisch aus WorkplaceTimeslot kommen\n- CentralWishRequest/crossTenant-Sync in diesem Ticket anpassen (Folge-Ticket)\n- Neue API-Routes für Timeslot-Lookup erstellen (dbProxy generischer Pfad genügt)\n- WishEntry-Interface aus WishRequestDialog.tsx exportieren ohne Refactoring (könnte Breaking Changes in Consumer-Code verursachen)\n\n**Regelverletzungen:**\n- Schritt 4b des Plans beschreibt eine Shift-Erstellung in getServiceWishStatus — verstösst gegen das Architektur-Pattern (pure helper → side-effect-free). Die Shift-Erstellung findet an anderer Stelle statt oder existiert noch nicht.\n- Plan behandelt requested_time_window_start/end als TIME(Sekunden) im Frontend — HTML <input type='time'> liefert standardmässig nur HH:MM. MySQL TIME erwartet ggf. HH:MM:SS. Implizite Konvention klären.\n\n**Integrations-Risiken:**\n- WorkplaceTimeslot-List-Call im Dialog könnte durch TENANT_BASE_TABLES-Guard blockiert werden (medium confidence — nicht sicher ob Tabelle im allowlist-Pfad durchläuft). Fallback: Tabelle explizit zu TENANT_BASE_TABLES hinzufügen.\n- WishMonthOverview.tsx empfängt Daten vermutlich über einen separaten Query/Props-Pfad — neue Spalten könnten im Fetch nicht enthalten sein, wenn der Query SELECT * nutzt aber das Interface nicht aktualisiert wurde.\n- Cross-Tenant-Sync (centralWishes.ts): Bei zentralem Wunschwechsel geht requested_time_window verloren, da centralWishes.ts das Feld nicht mappen kann. Nutzer-sichtbarer Datenverlust bei Cross-Tenant-Szenarien.\n- Approval-Flow: Falls auto_create_shift_on_approval existiert und in entityDescriptors.ts verankert ist, muss dort ebenfalls die Zeitfenster-Logik ergänzt werden — Plan adressiert das NICHT und es ist unklar ob/wie das passiert.\n\n**Empfohlene Aenderungen:**\n- SCHRITT 4B STREICHEN/UMSCHREIBEN: Entferne die Annahme dass getServiceWishStatus Shifts erstellt. Formuliere um zu: 'requested_time_window_start/end werden im WishRequest persistiert. Die manuelle Übernahme durch den Planner erfolgt auf Basis der angezeigten Abweichung (Schritt 5). Automatische Shift-Erstellung aus Zeitfenster = Folge-Ticket.'\n- SCHRITT 3b VERFEINERN: Kläre ob WishRequestDialog bereits Workplace-Kontext hat (z.B. über Props oder Context). Falls nicht, muss ein useQuery für db.WorkplaceTimeslot.list({ workplace_id: selectedWorkplaceId }) ergänzt werden mit Loading-State für die Inputs.\n- SCHRITT 5: Prüfe wie WishMonthOverview seine Daten empfängt (Props-Typ, Query, Context). Falls WishEntry dort separat definiert ist, muss das dortige Interface um requested_time_window_start/end?: string erweitert werden — NICHT das aus WishRequestDialog exportieren.\n- FOLGE-TICKET ERSTELLEN: (a) Cross-Tenant-Sync für requested_time_window, (b) Automatische Shift-Erstellung bei Approval mit custom time window (Ort: entityDescriptors.ts oder dedizierter Approval-Service).\n- MIGRATION: Nutze EXAKT das Muster von 013: `ALTER TABLE WishRequest ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL, ADD COLUMN IF NOT EXISTS requested_time_window_end TIME DEFAULT NULL;`"
    }
  ]
}
```
