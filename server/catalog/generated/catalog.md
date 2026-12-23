# CuraFlow capability catalog (v1)

Generated from `server/catalog/capabilities.ts`. Do not edit.

## `staff.qualify` — Record that a doctor holds a qualification for a position.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Qualifikation erteilen, Qualifikation zuweisen, Mitarbeiter qualifizieren
- **Params:** `doctor`, `position`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor does not hold the qualification already.

**Effects:** add qualified(doctor, position)

## `qualification.list` — Open the qualification manager and browse the qualifications defined for the tenant.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Qualifikations-Manager finden, Qualifikationen verwalten, Qualifikationsliste anzeigen, Qualifikationen einsehen
- **Params:** 
- **Endpoints:** `POST /api/db`

**Effects:** 

## `qualification.create` — Define a new qualification with name, short label, category and badge colour.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Neue Qualifikation anlegen, Qualifikation erstellen, Qualifikation hinzufügen, Qualifikation definieren
- **Params:** `qualification`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No qualification with that name exists yet.

**Effects:** add qualification(qualification)

## `qualification.update` — Edit a qualification, including whether it requires a certificate and how long that certificate is valid.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Qualifikation bearbeiten, Zertifikatspflicht festlegen, Gültigkeit von Zertifikaten festlegen, Zertifikat nur für einen bestimmten Zeitraum, Zertifikatslaufzeit festlegen, Zertifikat für Qualifikation erforderlich, Qualifikation ändern
- **Params:** `qualification`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The qualification exists.

**Effects:** 

## `qualification.delete` — Delete a qualification together with its assignments to employees and workplaces.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Qualifikation löschen, Qualifikation entfernen, Qualifikation streichen
- **Params:** `qualification`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The qualification exists.

**Effects:** remove qualification(qualification)

## `shift.assign` — Place a doctor into a position on a date.

- **Status:** verified
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst eintragen, Mitarbeiter einteilen, Mitarbeiter auf Arbeitsplatz ziehen, Dienst zuweisen, Besetzung
- **Params:** `doctor`, `date`, `position`
- **Endpoints:** `POST /api/db`

**Rules that must pass:**
- Doctor holds the mandatory qualification for this position. — `qualification_requirements` (blocker)
- Doctor is not marked absent (Frei / Nicht verfügbar) that day. — `absence_conflict` (blocker)
- Doctor has no overlapping shift on the same timeslot. Demo and Konsil workplaces are workplace-neutral and never count as an overlap. — `timeslot_overlap` (blocker)

**Also applies, not expressible as a predicate:** `consecutive_days`, `service_limits`, `staffing_minimums`, `vacation_overshoot`, `service_rotation_conflict`, `relationship_conflict`

**Effects:** add shift(doctor, date, position)

## `shift.move` — Move a doctor's existing shift from one date to another.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst verschieben, Dienst umbuchen, Eintrag umtragen
- **Params:** `doctor`, `fromDate`, `toDate`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor holds a shift on the origin date.

**Rules that must pass:**
- Doctor is not marked absent on the destination date. — `absence_conflict` (blocker)
- Doctor has no overlapping shift on the destination date. — `timeslot_overlap` (blocker)

**Also applies, not expressible as a predicate:** `consecutive_days`, `service_limits`, `staffing_minimums`, `vacation_overshoot`, `service_rotation_conflict`, `relationship_conflict`

**Effects:** remove shift(doctor, fromDate); add shift(doctor, toDate)

## `shift.delete` — Remove a doctor's shift from a date.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienst löschen, Dienst entfernen, Eintrag austragen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- Doctor holds a shift on that date.

**Effects:** remove shift(doctor, date)

## `rotation.apply` — Apply a recurring rotation, placing the doctor into a position.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Training`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Rotation anwenden, Rotation eintragen, Turnus übernehmen
- **Params:** `doctor`, `date`, `position`
- **Endpoints:** `POST /api/rotations`

**Rules that must pass:**
- Doctor holds the mandatory qualification for this position. — `qualification_requirements` (blocker)
- Doctor is not marked absent that day. — `absence_conflict` (blocker)

**Also applies, not expressible as a predicate:** `service_rotation_conflict`, `timeslot_overlap`, `consecutive_days`

**Effects:** add shift(doctor, date, position)

## `absence.create` — Record that a doctor is absent on a date.

- **Status:** draft
- **Module:** absence
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Abwesenheit eintragen, Krankmeldung erfassen, Frei eintragen, Urlaub eintragen, krankschreiben, krankmelden
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/absence-requests`

**Requires (structural):**
- Doctor is not already marked absent that day.

**Effects:** add absent(doctor, date)

## `absence.cancel` — Clear a recorded absence for a doctor on a date.

- **Status:** draft
- **Module:** absence
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Abwesenheit stornieren, Krankmeldung zurücknehmen, Frei austragen
- **Params:** `doctor`, `date`
- **Endpoints:** `DELETE /api/absence-requests/:id`

**Requires (structural):**
- Doctor is in fact absent that day.

**Effects:** remove absent(doctor, date)

## `absence.approve` — Approve or reject an absence request.

- **Status:** draft
- **Module:** absence
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_approve_absence`
- **Also called:** Abwesenheit genehmigen, Krankmeldung genehmigen, Urlaubsantrag genehmigen, Abwesenheit ablehnen
- **Params:** `absenceRequest`
- **Endpoints:** `PATCH /api/absence-requests/:id`

**Requires (structural):**
- An absence request is waiting for a decision.

**Effects:** add absent(absenceRequest)

## `wish.create` — Record a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **UI:** `/WishList`
- **Tenant scope:** tenant
- **Also called:** Wunsch eintragen, Wunsch erfassen, Wunschkiste befüllen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No wish is recorded for that date yet.

**Effects:** add wish(doctor, date)

## `wish.approve` — Approve a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **UI:** `/WishList`
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch genehmigen, Wunsch bestätigen, Wunsch zusagen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.
- The wish is not approved already.

**Effects:** add wishApproved(doctor, date)

## `wish.deny` — Discard a doctor's wish for a date.

- **Status:** draft
- **Module:** wish
- **UI:** `/WishList`
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch ablehnen, Wunsch verwerfen, Wunsch absagen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.

**Effects:** remove wish(doctor, date); remove wishApproved(doctor, date)

## `staff.create` — Create a new employee record.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Mitarbeiter anlegen, Mitarbeiter hinzufügen, Neuen Mitarbeiter erfassen, Teammitglied hinzufügen
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No employee with that identity exists yet.

**Effects:** add doctor(doctor)

## `staff.bulk_login` — Create user accounts for employees that have an email address but no login yet.

- **Status:** draft
- **Module:** auth
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_users`
- **Also called:** Logins anlegen, Login anlegen, Zugänge für Mitarbeiter anlegen, Teammitglied einladen
- **Params:** `doctor`, `password`
- **Endpoints:** `POST /api/auth/register`

**Effects:** 

## `staff.update` — Change an employee's stored details.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Mitarbeiter bearbeiten, Mitarbeiterdaten ändern, Stammdaten pflegen, Teammitglied bearbeiten
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The employee exists.

**Effects:** add doctor(doctor)

## `staff.staffing_plan` — Set an employee's monthly staffing share (FTE) or a status code in the Stellenplan.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Stellenplan bearbeiten, Stellenanteil eintragen, Stellenanteil ändern, Teilzeitstelle eintragen, Teilzeit im Stellenplan, Halbe Stelle eintragen, Vollzeitstelle eintragen, FTE eintragen, Stellenanteil pro Monat
- **Params:** `doctor`, `year`, `month`, `value`
- **Endpoints:** `POST /api/atomic`

**Requires (structural):**
- The employee exists and is shown in the Stellenplan.

**Effects:** 

## `staff.role_settings` — Define the team roles (Funktionen) and which permissions each one carries.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Funktionen verwalten, Team-Funktionen verwalten, Rollen verwalten, Rolle anlegen, Berechtigungen je Rolle festlegen
- **Params:** `role`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `staff.link_central` — Link a local employee to their central employee record.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** cross-tenant
- **Permission:** `can_link_employees`
- **Also called:** Mitarbeiter verknüpfen, Zentrale Verknüpfung herstellen, Mitarbeiter zuordnen
- **Params:** `doctor`, `centralEmployee`
- **Endpoints:** `POST /api/staff/central-link`

**Requires (structural):**
- The local employee exists.

**Effects:** add doctor(doctor, centralEmployee)

## `certificate.upload` — Upload a qualification certificate for an employee.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Zertifikat hochladen, Qualifikationsnachweis hochladen, Nachweis erfassen
- **Params:** `doctor`, `certificate`
- **Endpoints:** `POST /api/certificates/upload`

**Requires (structural):**
- The employee exists.

**Effects:** add certificate(doctor, certificate)

## `certificate.expiring` — List qualification certificates that expire soon.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Ablaufende Zertifikate, Qualifikationen laufen ab, Nachweise prüfen
- **Params:** 
- **Endpoints:** `GET /api/certificates/expiring`

**Effects:** 

## `schedule.export` — Export the duty roster as a file.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Dienstplan exportieren, Plan herunterladen, Dienstplan als Datei
- **Params:** `fromDate`, `toDate`
- **Endpoints:** `POST /api/schedule/export`

**Requires (structural):**
- The exported period contains at least one shift.

**Effects:** 

## `schedule.email_roster` — Email each employee their assigned duties for a month.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Permission:** `can_send_schedule_emails`
- **Also called:** Dienstplan versenden, Dienstplan per E-Mail senden, Plan per E-Mail schicken, E-Mails senden
- **Params:** `year`, `month`
- **Endpoints:** `POST /api/staff/schedule-notifications`

**Requires (structural):**
- The month contains at least one assigned duty.

**Effects:** 

## `workplace.create` — Create a workplace that shifts can be assigned to.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Arbeitsplatz anlegen, Dienst anlegen, Position erstellen, Demonstrationen und Konsile definieren, Demonstrationen und Konsile konfigurieren, Dienste definieren und konfigurieren, Dienste konfigurieren
- **Params:** `workplace`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No workplace with that name exists yet.

**Effects:** add workplace(workplace)

## `workplace.update` — Edit a workplace or duty, including the short name the staff plan shows.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Kürzel ändern, Kürzel festlegen, Arbeitsplatz bearbeiten, Dienst bearbeiten, Diensteinstellungen ändern, Arbeitszeit-Anteil ändern, Pauschale setzen
- **Params:** `workplace`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The workplace exists.

**Effects:** add workplace(workplace)

## `schedule.autofill` — Generate filling suggestions for the open duties of a period.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Auto-Fill, Vorschläge generieren, Plan automatisch füllen, Dienste vorschlagen lassen
- **Params:** `date`, `category`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The period has at least one duty that is not filled yet.

**Effects:** 

## `schedule.preview_confirm` — Accept or discard the generated filling suggestions.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Vorschläge übernehmen, Vorschläge verwerfen, Auto-Fill bestätigen, Vorschläge annehmen
- **Params:** `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A preview with suggestions is showing.

**Effects:** add shift(date)

## `schedule.undo` — Undo the last change to the board.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Rückgängig, Letzte Änderung zurücknehmen, Rückgängig machen, Undo
- **Params:** 
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The session has at least one undoable change.

**Effects:** 

## `schedule.block_cell` — Lock a cell so no one can be planned into it, with a reason.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Zelle sperren, Arbeitsplatz sperren, Zelle blockieren, Sperrung eintragen
- **Params:** `date`, `position`, `reason`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.unblock_cell` — Remove a lock from a cell.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Sperrung aufheben, Zelle entsperren, Sperre entfernen, Blockierung lösen
- **Params:** `date`, `position`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The cell is locked.

**Effects:** 

## `schedule.info_add` — Attach a short informational note to a cell.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Info hinterlegen, Zellinfo eintragen, Hinweis in Zelle, Info an Zelle
- **Params:** `date`, `position`, `text`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.clear_day` — Remove every entry of one day in a row.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Tag leeren, Tag freiräumen, Alle Einträge des Tages löschen, Tag zurücksetzen
- **Params:** `date`, `position`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The day holds at least one entry in that row.

**Effects:** remove shift(date)

## `schedule.clear_row` — Remove every entry of one row across the visible period.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Zeile leeren, Arbeitsplatz leeren, Ganze Zeile freiräumen, Zeile zurücksetzen
- **Params:** `position`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The row holds at least one entry.

**Effects:** remove shift(position)

## `schedule.clear_week` — Remove every entry of the displayed week.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Woche leeren, Wochenplan leeren, Ganze Woche freiräumen, Woche zurücksetzen
- **Params:** `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The week holds at least one entry.

**Effects:** remove shift(date)

## `schedule.note` — Write a free-text note into a cell of the "Sonstiges" row.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Notiz erfassen, Freitext eintragen, Bemerkung erfassen, Hinweis in Sonstiges
- **Params:** `date`, `text`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.conflict_check` — Check the visible period against the validation rules.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Regelprüfung, Regelkonformität prüfen, Konflikte prüfen, Plan auf Fehler prüfen
- **Params:** 
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.view_switch` — Switch the board between day, week and month view.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Ansicht wechseln, Tagesansicht, Wochenansicht, Monatsansicht, Ansicht ändern
- **Params:** `view`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.time_display` — Choose whether a plan cell shows no time, the exact time or the timeslot name.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Zeitkonten-Information, Arbeitszeit anzeigen, Uhrzeit im Plan anzeigen, Zeitfenster anzeigen, Ansicht anpassen im Wochenplan
- **Params:** `mode`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.doctor_sort` — Order the staff list of the Wochenplan by team order, name or surname.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Sortierung im Wochenplan ändern, Mitarbeiter im Wochenplan sortieren, Wochenplan nach Nachname sortieren
- **Params:** `mode`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `staff.doctor_sort` — Order the employee list of the Team page by team order, name or surname.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Sortierung im Team ändern, Mitarbeiter im Team sortieren, Team nach Nachname sortieren, Reihenfolge der Mitarbeiter im Team ändern, Ansicht anpassen im Team
- **Params:** `mode`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `staff_plan.doctor_sort` — Order the employee rows of the Mitarbeiterplan by team order, name or surname.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Also called:** Sortierung im Mitarbeiterplan ändern, Mitarbeiter im Mitarbeiterplan sortieren, Mitarbeiterplan nach Nachname sortieren
- **Params:** `mode`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `service_staffing.doctor_sort` — Order the employee list of the Dienstbesetzung by team order, name or surname.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Also called:** Sortierung in der Dienstbesetzung ändern, Mitarbeiter in der Dienstbesetzung sortieren, Dienstbesetzung nach Nachname sortieren
- **Params:** `mode`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `staff_plan.view_options` — Choose which entries the Mitarbeiterplan cells offer, such as rotations next to services.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Also called:** Ansicht anpassen im Mitarbeiterplan, Einstellungen im Mitarbeiterplan, Rotationen im Mitarbeiterplan anzeigen
- **Params:** `option`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `service_staffing.view_options` — Choose how the Dienstbesetzung shows working times and names.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Also called:** Ansicht anpassen in der Dienstbesetzung, Namensdarstellung in der Dienstbesetzung, Arbeitszeiten in der Dienstbesetzung anzeigen
- **Params:** `option`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `service_staffing.workplace_config` — Create and edit duties and workplaces from the Dienstbesetzung toolbar.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Also called:** Dienst anlegen in der Dienstbesetzung, Arbeitsplatz anlegen in der Dienstbesetzung, Dienste konfigurieren in der Dienstbesetzung, Zahnrad in der Dienstbesetzung
- **Params:** `workplace`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `service_staffing.colors` — Recolour roles and duties from the Dienstbesetzung toolbar.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Farben anpassen in der Dienstbesetzung, Farbeinstellungen in der Dienstbesetzung, Farben in der Dienstbesetzung ändern
- **Params:** `category`, `name`, `color`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `service_staffing.export` — Export or print the Dienstbesetzung for the shown month.

- **Status:** draft
- **Module:** schedule
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Also called:** Dienstbesetzung exportieren, Dienstbesetzung drucken, Exportieren in der Dienstbesetzung, Dienstbesetzung als Datei
- **Params:** `fromDate`, `toDate`
- **Endpoints:** `POST /api/schedule/export`

**Effects:** 

## `staff_plan.workplace_config` — Create and edit duties and workplaces from the Mitarbeiterplan toolbar.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Also called:** Dienst anlegen im Mitarbeiterplan, Arbeitsplatz anlegen im Mitarbeiterplan, Dienste konfigurieren im Mitarbeiterplan, Zahnrad im Mitarbeiterplan
- **Params:** `workplace`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `staff_plan.colors` — Recolour roles and duties from the Mitarbeiterplan toolbar.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Farben anpassen im Mitarbeiterplan, Farbeinstellungen im Mitarbeiterplan, Farben im Mitarbeiterplan ändern
- **Params:** `category`, `name`, `color`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.colors` — Recolour roles, workplaces, rotations, absences and sections for the whole tenant.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Farben anpassen, Farbeinstellungen, Farben ändern, Farben zuweisen, Farbe für Arbeitsplatz
- **Params:** `category`, `name`, `color`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.sections` — Rename, reorder and show or hide the panel sections of the board.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Panel-Konfiguration, Bereiche anpassen, Abschnitte sortieren, Bereiche umbenennen, Bereiche ausblenden
- **Params:** `section`, `order`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.entries_read` — Read visible schedule and service staffing entries for a date range.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Plan anzeigen, Planeinträge anzeigen, Einsatzplan anzeigen
- **Params:** `planType`, `startDate`, `endDate`
- **Endpoints:** `GET /api/plan-entries/:planType`

**Effects:** 

## `schedule.entries_write` — Create, update, move or delete schedule and service staffing entries.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Planeintrag ändern, Dienst ändern, Einsatzplan ändern, Mehrere Dienste ändern
- **Params:** `planType`, `id`, `data`, `ids`
- **Endpoints:** `POST /api/plan-entries/:planType`, `POST /api/plan-entries/:planType/bulk`, `PUT /api/plan-entries/:planType/:id`, `DELETE /api/plan-entries/:planType/:id`, `DELETE /api/plan-entries/:planType/bulk`

**Effects:** 

## `schedule.release_read` — Read plan release statuses, the tenant minimum status and post-release changes.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Freigabestatus anzeigen, Planänderungen anzeigen, Änderungen nach Freigabe, Mindeststatus anzeigen
- **Params:** `planType`, `date`, `startDate`, `endDate`
- **Endpoints:** `GET /api/plan-release/:planType/:date`, `GET /api/plan-release/:planType/:startDate/:endDate`, `GET /api/plan-release/minimum-status`

**Effects:** 

## `schedule.release_set` — Set the release status of a day, week or month plan.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_release_plans`
- **Also called:** Plan freigeben, Freigabestatus ändern, Einsatzplan freigeben
- **Params:** `planType`, `period`, `startDate`, `endDate`, `status`
- **Endpoints:** `PUT /api/plan-release/:planType/:startDate/:endDate`

**Effects:** 

## `schedule.release_minimum` — Set the tenant-wide minimum release status required for non-admin plan visibility.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Admin`
- **Tenant scope:** tenant
- **Permission:** `can_release_plans`
- **Also called:** Mindeststatus festlegen, Sichtbarkeit für Nicht-Admins, Planfreigaben einstellen
- **Params:** `status`
- **Endpoints:** `PUT /api/plan-release/minimum-status`

**Effects:** 

## `vacation.export` — Export or print the absence plan as Excel, PDF or paper.

- **Status:** draft
- **Module:** absence
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Abwesenheiten exportieren, Abwesenheitsplan exportieren, Abwesenheiten drucken, Abwesenheiten als PDF, Abwesenheiten als Excel, Jahresübersicht Abwesenheiten exportieren, Exportieren und Drucken bei den Abwesenheiten
- **Params:** `year`, `doctorIds`
- **Endpoints:** `POST /api/vacation/export`

**Effects:** 

## `vacation.settings` — Open the general settings of the absences page, including conflict rules and display options.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Einstellungen der Abwesenheiten, Allgemeine Einstellungen, Abwesenheits-Einstellungen ändern, Schulferien anzeigen einstellen
- **Params:** `key`, `value`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `vacation.entitlement.set` — Set the vacation entitlement of an employee for a year.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_manage_shift_vacation`
- **Also called:** Urlaubsanspruch setzen, Urlaubstage festlegen, Anspruch pflegen
- **Params:** `doctor`, `year`
- **Endpoints:** `PUT /api/vacation/shift-entitlement`

**Requires (structural):**
- The employee exists.

**Effects:** add vacationEntitlement(doctor, year)

## `auth.login` — Sign in with email address and password.

- **Status:** draft
- **Module:** auth
- **UI:** `/AuthLogin`
- **Tenant scope:** global
- **Also called:** Anmelden, Einloggen, Login, Anmeldung
- **Params:** `email`, `password`
- **Endpoints:** `POST /api/auth/login`

**Effects:** 

## `auth.logout` — End the current session and return to the login screen.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Abmelden, Ausloggen, Logout
- **Params:** 
- **Endpoints:** `POST /api/auth/logout`

**Effects:** 

## `auth.change_password` — Change your own account password.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Passwort ändern, Passwort wechseln, Passwort erneuern
- **Params:** `currentPassword`, `newPassword`
- **Endpoints:** `POST /api/auth/change-password`

**Effects:** 

## `auth.setup_2fa` — Enable two-factor authentication for your account.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Zwei-Faktor einrichten, 2FA aktivieren, Zwei-Faktor-Authentifizierung
- **Params:** 
- **Endpoints:** `POST /api/auth/2fa/setup`

**Effects:** 

## `data.issue_report` — Report incorrect personal data to the current tenant's administrators.

- **Status:** draft
- **Module:** privacy
- **UI:** `/Home`
- **Tenant scope:** tenant
- **Also called:** Datenfehler melden, Datenproblem melden, Fehlerhafte Daten melden
- **Params:** `description`
- **Endpoints:** `POST /api/auth/report-data-issue`

**Effects:** 

## `admin.list_users` — List the application users and their roles.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Benutzer verwalten, Benutzer anzeigen, Benutzer & Rollen
- **Params:** 
- **Endpoints:** `GET /api/auth/users`

**Effects:** 

## `admin.reset_password` — Reset another user's password.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_users`
- **Also called:** Passwort zurücksetzen, Benutzerpasswort zurücksetzen, Passwort neu setzen
- **Params:** `userId`
- **Endpoints:** `POST /api/auth/users/:userId/reset-password`

**Effects:** 

## `admin.db_backup` — Create a backup of the database.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Backup erstellen, Datenbank sichern, Datenbank-Backup
- **Params:** 
- **Endpoints:** `POST /api/admin/database/backup`

**Effects:** 

## `admin.run_migrations` — Apply pending database migrations.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Migrationen ausführen, Datenbank aktualisieren, Schema aktualisieren
- **Params:** 
- **Endpoints:** `POST /api/admin/run-migrations`

**Effects:** 

## `admin.db_token` — Create an access token for a tenant database.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** DB-Token erstellen, Datenbank-Zugang anlegen, Datenbank-Token
- **Params:** `tenant`
- **Endpoints:** `POST /api/admin/db-tokens`

**Effects:** 

## `admin.settings` — Change central system settings.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Einstellungen ändern, Systemeinstellungen, Einstellungen speichern
- **Params:** `key`, `value`
- **Endpoints:** `POST /api/admin/settings`

**Effects:** 

## `certificate.analyze` — Extract the validity period and metadata from an uploaded certificate.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikat analysieren, Laufzeit erkennen, Zertifikat auswerten
- **Params:** `certificate`
- **Endpoints:** `POST /api/certificates/:id/analyze`

**Requires (structural):**
- The certificate has been uploaded.

**Effects:** 

## `certificate.remind` — Send expiry reminders for certificates that run out soon.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikats-Erinnerung senden, Ablauf erinnern, Erinnerungen versenden
- **Params:** 
- **Endpoints:** `POST /api/certificates/reminders/send`

**Effects:** 

## `vacation.carry_over` — Carry leftover vacation days over into the next year.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_manage_shift_vacation`
- **Also called:** Urlaub übertragen, Resturlaub übertragen, Urlaubstage übernehmen
- **Params:** `doctor`, `year`
- **Endpoints:** `POST /api/vacation/shift-entitlement/carry-over`

**Requires (structural):**
- The employee has vacation entitlement for the year.

**Effects:** add vacationEntitlement(doctor, nextYear)

## `vacation.record_shift_days` — Mark a day as shift vacation, consuming shift-vacation entitlement.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_manage_shift_vacation`
- **Also called:** Schichturlaub eintragen, Schichttag markieren, Schichturlaub erfassen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/vacation/shift-days`

**Effects:** 

## `group.create` — Create a cross-department pool (Verbund) of tenants, dienst or rotation.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Verbund anlegen, Verbund erstellen, Rotationsverbund anlegen, Rotationsverbund erstellen, Turnus definieren, Gruppe anlegen, Pool erstellen
- **Params:** `group`
- **Endpoints:** `POST /api/groups`, `POST /api/rotations`

**Effects:** 

## `group.assign_pool_shift` — Assign a pool shift to an employee across tenants.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Permission:** `can_assign_pool_shifts`
- **Also called:** Pool-Dienst eintragen, Verbund-Dienst zuweisen, Gruppendienst zuweisen
- **Params:** `doctor`, `date`, `position`
- **Endpoints:** `POST /api/groups/:groupId/shifts`

**Effects:** add shift(doctor, date, position)

## `workplace.link` — Link a workplace between two tenants so they share one position.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz verknüpfen, Arbeitsplatz-Link erstellen, Arbeitsplätze verknüpfen
- **Params:** `workplace`, `tenant`
- **Endpoints:** `POST /api/workplace-links`

**Requires (structural):**
- The workplace is not linked already.

**Effects:** add workplace(workplace, tenant)

## `staff.unlink_central` — Unlink a local employee from their central employee record.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** cross-tenant
- **Permission:** `can_link_employees`
- **Also called:** Verknüpfung aufheben, Mitarbeiter-Verknüpfung lösen, Zentrale Verknüpfung trennen
- **Params:** `doctor`
- **Endpoints:** `POST /api/staff/central-unlink`

**Requires (structural):**
- The local employee is linked to a central record.

**Effects:** remove doctor(doctor, centralEmployee)

## `schedule.export_staff_plan` — Export the staff plan (Mitarbeiterplan) as a file.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Also called:** Mitarbeiterplan exportieren, Personalplan herunterladen, Mitarbeiterplan als Datei, Exportieren und Drucken im Mitarbeiterplan, Mitarbeiterplan drucken
- **Params:** `fromDate`, `toDate`
- **Endpoints:** `POST /api/schedule/export-staff-plan`

**Requires (structural):**
- The exported period contains at least one entry.

**Effects:** 

## `schedule.staff_plan_period` — Choose whether the staff plan's columns span a day, a week or a month.

- **Status:** draft
- **Module:** schedule
- **UI:** `/StaffPlan`
- **Tenant scope:** tenant
- **Also called:** Mitarbeiterplan Ansicht wechseln, Zeitraum im Mitarbeiterplan wechseln, Monat im Mitarbeiterplan anzeigen, Mitarbeiterplan Monatsansicht, Mitarbeiterplan Tag Woche Monat
- **Params:** `granularity`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `holiday.list` — List the public and school holidays of a year.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** global
- **Also called:** Feiertage anzeigen, Ferien anzeigen, Feiertagskalender
- **Params:** `year`
- **Endpoints:** `GET /api/holidays`

**Effects:** 

## `absence.conflict_scan` — List hard conflicts between a central absence and an existing assignment.

- **Status:** draft
- **Module:** absence
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Abwesenheitskonflikte anzeigen, Abwesenheitskonflikte scannen, Krank trotz Dienst
- **Params:** 
- **Endpoints:** `GET /api/absence-conflicts`

**Effects:** 

## `absence.conflict_acknowledge` — Keep an assignment despite the conflicting central absence.

- **Status:** draft
- **Module:** absence
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Konflikt beibehalten, Dienst trotz Krankheit behalten, Konflikt bestätigen
- **Params:** `doctor`, `date`, `position`, `workplace`
- **Endpoints:** `POST /api/absence-conflicts/acknowledge`

**Requires (structural):**
- The doctor is assigned that day, conflicting with a central absence.

**Effects:** 

## `push.config` — Read whether web push is configured and whether the account is staff-linked.

- **Status:** draft
- **Module:** notifications
- **UI:** `/Home`
- **Tenant scope:** tenant
- **Also called:** Benachrichtigungskonfiguration, Push-Einstellungen prüfen, Benachrichtigungen einrichten
- **Params:** 
- **Endpoints:** `GET /api/push/config`

**Effects:** 

## `push.subscribe` — Register this device to receive web push notifications.

- **Status:** draft
- **Module:** notifications
- **UI:** `/Home`
- **Tenant scope:** tenant
- **Also called:** Push aktivieren, Benachrichtigungen aktivieren, Gerät anmelden
- **Params:** `subscription`
- **Endpoints:** `POST /api/push/subscriptions`

**Effects:** 

## `push.unsubscribe` — Remove this device from web push notifications.

- **Status:** draft
- **Module:** notifications
- **UI:** `/Home`
- **Tenant scope:** tenant
- **Also called:** Push deaktivieren, Benachrichtigungen deaktivieren, Push für dieses Gerät abschalten
- **Params:** `endpoint`
- **Endpoints:** `DELETE /api/push/subscriptions`

**Effects:** 

## `group.edit` — Rename or reconfigure a cross-department pool (Verbund).

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Verbund bearbeiten, Verbund umbenennen, Rotationsverbund umbenennen, Rotationsverbund bearbeiten, Gruppe bearbeiten
- **Params:** `group`
- **Endpoints:** `PATCH /api/groups/:groupId`, `PATCH /api/rotations/:groupId`

**Effects:** 

## `group.delete` — Delete a cross-department pool (Verbund).

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Verbund löschen, Verbund entfernen, Rotationsverbund löschen, Gruppe löschen
- **Params:** `group`
- **Endpoints:** `DELETE /api/groups/:groupId`, `DELETE /api/rotations/:groupId`

**Effects:** 

## `group.central_wishes_create` — Record a wish for a cross-tenant pool service.

- **Status:** draft
- **Module:** groups
- **UI:** `/WishList`
- **Tenant scope:** cross-tenant
- **Also called:** Verbund-Wunsch eintragen, Pool-Wunsch erfassen, Zentralen Wunsch erstellen
- **Params:** `employee`, `date`, `type`
- **Endpoints:** `POST /api/groups/central-wishes`

**Effects:** 

## `group.central_wishes_approve` — Approve or reject a cross-tenant pool wish.

- **Status:** draft
- **Module:** groups
- **UI:** `/WishList`
- **Tenant scope:** cross-tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Verbund-Wunsch genehmigen, Pool-Wunsch entscheiden, Zentralen Wunsch bearbeiten
- **Params:** `wish`
- **Endpoints:** `PATCH /api/groups/central-wishes/:id`

**Effects:** 

## `vacation.central_absences` — Read the central absence rows of an employee for a year.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Zentrale Abwesenheiten anzeigen, Abwesenheiten einsehen, Zentralen Urlaub anzeigen
- **Params:** `doctor`, `year`
- **Endpoints:** `GET /api/vacation/central-absences`

**Effects:** 

## `staff.list` — List every employee of the current tenant.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Mitarbeiterliste, Mitarbeiter anzeigen, Personalübersicht
- **Params:** 
- **Endpoints:** `GET /api/staff`

**Effects:** 

## `staff.central_employees` — Browse the central employee directory to link a local employee.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** cross-tenant
- **Also called:** Zentrale Mitarbeiter durchsuchen, Zentrale Mitarbeiterliste anzeigen, Zentrale Stammdaten anzeigen
- **Params:** `costCenter`
- **Endpoints:** `GET /api/staff/central-employees`

**Effects:** 

## `certificate.check` — Validate a certificate file before it is uploaded.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikat prüfen, Nachweis validieren, Zertifikatsprüfung
- **Params:** `certificate`
- **Endpoints:** `POST /api/certificates/check`

**Effects:** 

## `certificate.list` — List the qualification certificates of the current tenant.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikate anzeigen, Nachweise auflisten, Zertifikatsübersicht
- **Params:** `doctor`
- **Endpoints:** `GET /api/certificates`

**Effects:** 

## `auth.register_user` — Create a new application user.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_users`
- **Also called:** Benutzer anlegen, Benutzerkonto erstellen, Neuen Benutzer erfassen
- **Params:** `email`, `role`
- **Endpoints:** `POST /api/auth/register`

**Effects:** 

## `auth.trusted_devices` — List the devices trusted for the current account.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Vertrauenswürdige Geräte, Geräte anzeigen, Angemeldete Geräte
- **Params:** 
- **Endpoints:** `GET /api/auth/trusted-devices`

**Effects:** 

## `auth.disable_2fa` — Turn off two-factor authentication for your account.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Zwei-Faktor deaktivieren, 2FA deaktivieren, Zwei-Faktor-Authentifizierung ausschalten
- **Params:** 
- **Endpoints:** `POST /api/auth/2fa/disable`

**Effects:** 

## `auth.view_profile` — Read your own account profile.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Eigenes Profil anzeigen, Mein Profil, Kontodaten anzeigen
- **Params:** 
- **Endpoints:** `GET /api/auth/me`

**Effects:** 

## `auth.update_profile` — Change your own account profile.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Eigenes Profil bearbeiten, Profil ändern, Kontodaten ändern
- **Params:** `fields`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `auth.read_personal_data` — Export the personal data stored about you.

- **Status:** draft
- **Module:** privacy
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Eigene Daten einsehen, Persönliche Daten anzeigen, Datenauskunft
- **Params:** 
- **Endpoints:** `GET /api/auth/my-personal-data`

**Effects:** 

## `auth.remove_trusted_device` — Remove a device trusted for your account.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Gerät entfernen, Vertrauenswürdiges Gerät löschen, Gerät abmelden
- **Params:** `device`
- **Endpoints:** `DELETE /api/auth/trusted-devices/:deviceId`

**Effects:** 

## `auth.update_user` — Change another user's details or role.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_users`
- **Also called:** Benutzer bearbeiten, Benutzerdaten ändern, Rolle zuweisen
- **Params:** `userId`
- **Endpoints:** `PATCH /api/auth/users/:userId`

**Effects:** 

## `auth.delete_user` — Delete an application user.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_users`
- **Also called:** Benutzer löschen, Benutzerkonto entfernen, Benutzer deaktivieren
- **Params:** `userId`
- **Endpoints:** `DELETE /api/auth/users/:userId`

**Effects:** 

## `admin.read_settings` — Read the central system settings.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Einstellungen anzeigen, Systemeinstellungen lesen, Konfiguration anzeigen
- **Params:** 
- **Endpoints:** `GET /api/admin/settings`

**Effects:** 

## `admin.database_stats` — Read the size and usage statistics of the database.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbankstatistik, Datenbankgröße anzeigen, Datenbank-Auslastung
- **Params:** 
- **Endpoints:** `GET /api/admin/database/stats`

**Effects:** 

## `admin.view_logs` — Read the master-database audit log.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Protokolle anzeigen, Logs einsehen, Aktivitäten prüfen
- **Params:** 
- **Endpoints:** `GET /api/admin/logs`

**Effects:** 

## `vacation.read_central_entitlement` — Read the central annual vacation entitlement of every linked employee of the tenant.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Jahresurlaubsanspruch anzeigen, Zentralen Urlaubsanspruch einsehen, Urlaubsanspruch aus Tisoware
- **Params:** 
- **Endpoints:** `GET /api/vacation/entitlements`

**Effects:** 

## `vacation.read_entitlement` — Read the shift-vacation entitlement of an employee for a year.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Schichturlaubsanspruch anzeigen, Urlaubskonto einsehen, Anspruch abfragen
- **Params:** `doctor`, `year`
- **Endpoints:** `GET /api/vacation/shift-entitlement`

**Effects:** 

## `vacation.remove_shift_day` — Clear a marked shift-vacation day.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Permission:** `can_manage_shift_vacation`
- **Also called:** Schichturlaubstag entfernen, Schichttag austragen, Schichturlaub zurücknehmen
- **Params:** `doctor`, `date`
- **Endpoints:** `DELETE /api/vacation/shift-days`

**Effects:** 

## `vacation.tisoware_refresh` — Trigger an on-demand refresh of central absences from Tisoware.

- **Status:** draft
- **Module:** vacation
- **UI:** `/Vacation`
- **Tenant scope:** tenant
- **Also called:** Tisoware-Abgleich anstoßen, Abwesenheiten aktualisieren, Import erneut ausführen, Tisoware-Import starten, Abwesenheiten manuell importieren
- **Params:** `doctorIds`, `dateFrom`, `dateTo`
- **Endpoints:** `POST /api/vacation/tisoware-refresh`

**Effects:** 

## `staff.notify` — Send a notification to selected employees.

- **Status:** draft
- **Module:** staff
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Permission:** `can_send_schedule_emails`
- **Also called:** Mitarbeiter benachrichtigen, Mitteilung senden, Nachricht an Mitarbeiter
- **Params:** `staffIds`, `message`
- **Endpoints:** `POST /api/staff/notify`

**Effects:** 

## `staff.send_email` — Send a free-form email to a recipient.

- **Status:** draft
- **Module:** staff
- **UI:** `/ServiceStaffing`
- **Tenant scope:** tenant
- **Permission:** `can_send_schedule_emails`
- **Also called:** E-Mail senden, Nachricht versenden, E-Mail verfassen
- **Params:** `to`, `subject`
- **Endpoints:** `POST /api/staff/send-email`

**Effects:** 

## `certificate.download` — Download an uploaded qualification certificate.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikat herunterladen, Nachweis öffnen, Zertifikat anzeigen
- **Params:** `certificate`
- **Endpoints:** `GET /api/certificates/:id/download`

**Requires (structural):**
- The certificate has been uploaded.

**Effects:** 

## `certificate.delete` — Delete an uploaded qualification certificate.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikat löschen, Nachweis entfernen, Zertifikat entfernen
- **Params:** `certificate`
- **Endpoints:** `DELETE /api/certificates/:id`

**Requires (structural):**
- The certificate has been uploaded.

**Effects:** remove certificate(certificate)

## `certificate.update` — Change the dates, note or evidence role of an uploaded certificate.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Also called:** Zertifikat bearbeiten, Nachweis anpassen, Laufzeit korrigieren
- **Params:** `certificate`
- **Endpoints:** `PATCH /api/certificates/:id`

**Requires (structural):**
- The certificate has been uploaded.

**Effects:** 

## `group.list` — List the cross-department pools (Verbünde) you can access.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Verbünde anzeigen, Rotationen anzeigen, Rotationsverbünde anzeigen, Turnusse anzeigen, Gruppen auflisten, Pools anzeigen
- **Params:** 
- **Endpoints:** `GET /api/groups`, `GET /api/rotations`

**Effects:** 

## `group.central_absences` — List central absences across all tenants of your pools.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Also called:** Verbund-Abwesenheiten anzeigen, Pool-Abwesenheiten, Zentrale Abwesenheiten des Verbunds
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/groups/central-absences`

**Effects:** 

## `group.central_wishes_list` — List the cross-tenant pool wishes.

- **Status:** draft
- **Module:** groups
- **UI:** `/WishList`
- **Tenant scope:** cross-tenant
- **Also called:** Verbund-Wünsche anzeigen, Pool-Wünsche anzeigen, Zentrale Wünsche anzeigen
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/groups/central-wishes`

**Effects:** 

## `workplace.links_list` — List the workplace links between tenants.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz-Links anzeigen, Verknüpfungen anzeigen, Arbeitsplatz-Verknüpfungen auflisten
- **Params:** 
- **Endpoints:** `GET /api/workplace-links`

**Effects:** 

## `absence_request.list` — List absence requests for the current tenant.

- **Status:** draft
- **Module:** absence
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Also called:** Abwesenheitsanträge anzeigen, Eingegangene Abwesenheitsanträge, Urlaubsanträge einsehen
- **Params:** `year`
- **Endpoints:** `GET /api/absence-requests`

**Effects:** 

## `absence_request.mark_viewed` — Mark an absence request as viewed.

- **Status:** draft
- **Module:** absence
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Also called:** Antrag als gesehen markieren, Antrag gelesen, Antrag als erledigt markieren
- **Params:** `request`
- **Endpoints:** `PATCH /api/absence-requests/:id/viewed`

**Effects:** 

## `dashboard.wish_decision` — Decide a pending wish from the task list: enter it, note it or reject it.

- **Status:** draft
- **Module:** wish
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch im Dashboard entscheiden, Wunsch im Dashboard eintragen, Wunsch merken im Dashboard, Wunsch im Dashboard ablehnen, Alle Wünsche eines Mitarbeiters entscheiden, Storno-Anfrage ablehnen, Dienst am gewünschten Tag eintragen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.

**Effects:** 

## `dashboard.wish_delete` — Delete a wish from the dashboard without notifying the employee.

- **Status:** draft
- **Module:** wish
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Wunsch im Dashboard löschen, Ohne Benachrichtigung löschen, Storno-Anfrage bestätigen
- **Params:** `doctor`, `date`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A wish is recorded for that date.

**Effects:** 

## `dashboard.notifications_ack` — Acknowledge plan changes, one at a time or all at once.

- **Status:** draft
- **Module:** notification
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Also called:** Benachrichtigungen im Dashboard abhaken, Alles abhaken, Planänderungen abhaken
- **Params:** `notification`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `dashboard.email_alerts` — Switch the notification emails for the selected employee on or off.

- **Status:** draft
- **Module:** staff
- **UI:** `/MyDashboard`
- **Tenant scope:** tenant
- **Also called:** E-Mail Alerts im Dashboard, E-Mail Benachrichtigungen einschalten, Benachrichtigungs-E-Mails abschalten
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The employee has an email address on record.

**Effects:** 

## `group.members_list` — List the tenants of a pool group together with their role.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Verbund-Mitglieder anzeigen, Mandanten des Verbunds auflisten, Verbund-Teilnehmer einsehen
- **Params:** `group`
- **Endpoints:** `GET /api/groups/:groupId/members`, `GET /api/rotations/:groupId/members`

**Effects:** 

## `group.member_add` — Add a tenant to a pool group as member or observer.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Mandant zum Verbund hinzufügen, Verbund erweitern, Rotationsteilnehmer hinzufügen, Mandanten zur Rotation hinzufügen, Tenant aufnehmen
- **Params:** `group`, `tenant`, `role`
- **Endpoints:** `POST /api/groups/:groupId/members`, `POST /api/rotations/:groupId/members`

**Effects:** 

## `group.member_remove` — Remove a tenant from a pool group.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Mandant aus Verbund entfernen, Verbund verkleinern, Rotationsteilnehmer entfernen, Mandanten aus Rotation entfernen, Tenant austragen
- **Params:** `group`, `tenant`
- **Endpoints:** `DELETE /api/groups/:groupId/members/:tenantId`, `DELETE /api/rotations/:groupId/members/:tenantId`

**Effects:** 

## `group.shared_workplace_create` — Create a shared workplace inside a pool group.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Gemeinsamen Arbeitsplatz anlegen, Verbund-Arbeitsplatz erstellen, Pool-Arbeitsplatz hinzufügen
- **Params:** `group`, `workplace`
- **Endpoints:** `POST /api/groups/:groupId/workplaces`

**Effects:** 

## `group.shared_workplace_edit` — Rename or reconfigure a shared workplace of a pool group.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Gemeinsamen Arbeitsplatz ändern, Verbund-Arbeitsplatz bearbeiten, Pool-Arbeitsplatz umbenennen
- **Params:** `group`, `workplace`
- **Endpoints:** `PATCH /api/groups/:groupId/workplaces/:workplaceId`

**Effects:** 

## `group.shared_workplace_delete` — Delete a shared workplace from a pool group.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Gemeinsamen Arbeitsplatz löschen, Verbund-Arbeitsplatz entfernen, Pool-Arbeitsplatz streichen
- **Params:** `group`, `workplace`
- **Endpoints:** `DELETE /api/groups/:groupId/workplaces/:workplaceId`

**Effects:** 

## `group.shared_workplace_qualifications` — Require or exclude qualification names on a shared workplace.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Qualifikationen für Arbeitsplatz festlegen, Pflichtqualifikationen im Verbund, Ausschlussqualifikationen pflegen
- **Params:** `group`, `workplace`
- **Endpoints:** `GET /api/groups/:groupId/workplaces/:workplaceId/qualifications`, `PUT /api/groups/:groupId/workplaces/:workplaceId/qualifications`

**Effects:** 

## `group.shared_workplace_quotas` — Read and replace the staffing quotas of a shared workplace.

- **Status:** draft
- **Module:** groups
- **Tenant scope:** cross-tenant
- **Also called:** Stellenplan für Arbeitsplatz pflegen, Sollbesetzung im Verbund, Quoten setzen
- **Params:** `group`, `workplace`
- **Endpoints:** `GET /api/groups/:groupId/workplaces/:workplaceId/quotas`, `PUT /api/groups/:groupId/workplaces/:workplaceId/quotas`

**Effects:** 

## `group.shared_workplace_timeslots` — Manage the timeslots a shared workplace offers.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Zeitfenster im Verbund pflegen, Arbeitsplatz-Zeiten festlegen, Dienstzeiten hinzufügen
- **Params:** `group`, `workplace`, `timeslot`
- **Endpoints:** `GET /api/groups/:groupId/workplaces/:workplaceId/timeslots`, `POST /api/groups/:groupId/workplaces/:workplaceId/timeslots`, `PATCH /api/groups/:groupId/workplaces/:workplaceId/timeslots/:timeslotId`, `DELETE /api/groups/:groupId/workplaces/:workplaceId/timeslots/:timeslotId`

**Effects:** 

## `group.eligible_staff` — List the group employees whose qualifications satisfy a shared workplace.

- **Status:** draft
- **Module:** groups
- **Tenant scope:** cross-tenant
- **Also called:** Geeignete Mitarbeiter anzeigen, Qualifizierte Besetzung im Verbund, Passende Mitarbeiter suchen
- **Params:** `group`, `workplace`
- **Endpoints:** `GET /api/groups/:groupId/workplaces/:workplaceId/eligible-staff`

**Effects:** 

## `group.qualification_names` — List the qualification names used across the tenants of a pool group.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Qualifikationsnamen des Verbunds, Qualifikationen auflisten, Qualifikationsauswahl anzeigen
- **Params:** `group`
- **Endpoints:** `GET /api/groups/:groupId/qualifications`

**Effects:** 

## `group.schedule` — Read the pool shifts a group shares for a date range.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Also called:** Verbund-Dienstplan anzeigen, Pool-Dienste lesen, Geteilte Dienste einsehen
- **Params:** `group`, `from`, `to`
- **Endpoints:** `GET /api/groups/:groupId/schedule`

**Effects:** 

## `group.visible_shifts` — Read the shared shift entries that belong on the active tenant schedule.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Also called:** Geteilte Dienste anzeigen, Pool-Dienste im Plan, Verbund-Dienste einblenden
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/groups/visible-shifts`

**Effects:** 

## `group.pool_shift_create` — Create a pool shift for one day and workplace in a group.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Permission:** `can_assign_pool_shifts`
- **Also called:** Pool-Dienst anlegen, Geteilten Dienst anlegen, Verbund-Dienst erstellen
- **Params:** `group`, `date`, `workplace`
- **Endpoints:** `POST /api/groups/:groupId/shifts`

**Effects:** 

## `group.pool_shift_edit` — Change a pool shift in a group, such as its timeslot or note.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Permission:** `can_assign_pool_shifts`
- **Also called:** Pool-Dienst ändern, Geteilten Dienst umtragen, Verbund-Dienst bearbeiten
- **Params:** `group`, `shift`
- **Endpoints:** `PATCH /api/groups/:groupId/shifts/:shiftId`

**Effects:** 

## `group.pool_shift_delete` — Delete a pool shift from a group.

- **Status:** draft
- **Module:** groups
- **UI:** `/ServiceStaffing`
- **Tenant scope:** cross-tenant
- **Permission:** `can_assign_pool_shifts`
- **Also called:** Pool-Dienst löschen, Geteilten Dienst entfernen, Verbund-Dienst streichen
- **Params:** `group`, `shift`
- **Endpoints:** `DELETE /api/groups/:groupId/shifts/:shiftId`

**Effects:** 

## `group.central_wish_delete` — Delete a cross-tenant wish of the group.

- **Status:** draft
- **Module:** groups
- **UI:** `/WishList`
- **Tenant scope:** cross-tenant
- **Permission:** `can_approve_wishes`
- **Also called:** Zentralen Wunsch löschen, Verbund-Wunsch entfernen, Wunsch im Verbund streichen
- **Params:** `wish`
- **Endpoints:** `DELETE /api/groups/central-wishes/:id`

**Effects:** 

## `rotation.workplace_list` — List the rotation workplaces of a group.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Rotationsplätze anzeigen, Rotationszeilen auflisten, Rotationen des Verbunds
- **Params:** `group`
- **Endpoints:** `GET /api/rotations/:groupId/workplaces`

**Effects:** 

## `rotation.workplace_create` — Add a rotation workplace (a station row such as "Gyn 1") to a rotation group.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Rotationsplatz anlegen, Rotationszeile erstellen
- **Params:** `group`, `workplace`
- **Endpoints:** `POST /api/rotations/:groupId/workplaces`

**Effects:** 

## `rotation.workplace_edit` — Rename a rotation workplace or point it at another ward tenant.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Rotationsplatz ändern, Rotationszeile bearbeiten, Zielmandant der Rotation setzen
- **Params:** `group`, `workplace`
- **Endpoints:** `PATCH /api/rotations/:groupId/workplaces/:workplaceId`

**Effects:** 

## `rotation.workplace_delete` — Delete a rotation workplace from a group.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Rotationsplatz löschen, Rotationszeile streichen
- **Params:** `group`, `workplace`
- **Endpoints:** `DELETE /api/rotations/:groupId/workplaces/:workplaceId`

**Effects:** 

## `rotation.workplace_timeslots` — Manage the Früh-, Mittel- and Spätdienst timeslots of a rotation workplace.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Rotationsdienste pflegen, Frühdienst-Zeiten der Rotation, Zeitfenster der Rotation
- **Params:** `group`, `workplace`, `timeslot`
- **Endpoints:** `GET /api/rotations/:groupId/workplaces/:workplaceId/timeslots`, `POST /api/rotations/:groupId/workplaces/:workplaceId/timeslots`, `PATCH /api/rotations/:groupId/workplaces/:workplaceId/timeslots/:timeslotId`, `DELETE /api/rotations/:groupId/workplaces/:workplaceId/timeslots/:timeslotId`

**Effects:** 

## `rotation.timeslot_templates` — List, create and delete reusable timeslot sets (Zeitfenster-Sets) for rotation workplaces.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Zeitfenster-Sets anzeigen, Zeitfenster-Set speichern, Zeitfenster-Set löschen
- **Params:** `group`, `template`
- **Endpoints:** `GET /api/rotations/:groupId/timeslot-templates`, `POST /api/rotations/:groupId/timeslot-templates`, `DELETE /api/rotations/:groupId/timeslot-templates/:templateId`

**Effects:** 

## `rotation.workplace_apply_template` — Replace a rotation workplace's timeslots with a stored timeslot set.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Also called:** Zeitfenster-Set anwenden, Zeitfenster der Rotation übernehmen
- **Params:** `group`, `workplace`, `template`
- **Endpoints:** `POST /api/rotations/:groupId/workplaces/:workplaceId/timeslots/apply-template`

**Effects:** 

## `rotation.mirror_sync` — Reconcile the materialized mirror rows of training rotations in the scheduler for a date window.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Rotationsspiegel synchronisieren, Spiegelmodus aktualisieren
- **Params:** `dateFrom`, `dateTo`, `doctor`
- **Endpoints:** `POST /api/rotation-mirror/sync`

**Effects:** 

## `rotation.demand_create` — Request a Springer for a rotation workplace on a date.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Springer anfordern, Bedarfsanmeldung stellen, Rotation besetzen anfragen
- **Params:** `workplace`, `date`, `timeslot`
- **Endpoints:** `POST /api/rotations/demands`

**Effects:** 

## `rotation.demand_list` — List rotation demands for a date range and status.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Bedarfsanmeldungen anzeigen, Springer-Anfragen auflisten, Rotation-Bedarf einsehen
- **Params:** `from`, `to`, `status`
- **Endpoints:** `GET /api/rotations/demands`

**Effects:** 

## `rotation.demand_cancel` — Cancel or reject a rotation demand.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Bedarfsanmeldung zurückziehen, Springer-Anfrage ablehnen, Rotation-Bedarf stornieren
- **Params:** `demand`
- **Endpoints:** `PATCH /api/rotations/demands/:id`

**Effects:** 

## `rotation.visible` — Read the rotation workplaces, assignments and demands visible to the active tenant.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Sichtbare Rotationen anzeigen, Rotationsplan lesen, Springer-Einsätze einsehen
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/rotations/visible-rotations`

**Effects:** 

## `rotation.my_assignments` — Read the rotation assignments (Springerpool stints) the signed-in employee owns.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Eigene Einsätze sehen, Meine Springer-Einsätze
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/rotations/my-assignments`

**Effects:** 

## `rotation.assignment_release` — Release a Springer assignment from the ward side so the pool stops offering it.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Springer freigeben, Einsatz freimelden, Rotationseinsatz zurückgeben
- **Params:** `group`, `assignment`
- **Endpoints:** `POST /api/rotations/:groupId/assignments/:assignmentId/release`

**Effects:** 

## `rotation.assignment_create` — Assign a Springer to a rotation workplace on a date.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Springer einteilen, Rotationseinsatz vergeben, Springer zuordnen
- **Params:** `group`, `workplace`, `date`, `employee`
- **Endpoints:** `POST /api/rotations/:groupId/assignments`

**Effects:** 

## `rotation.assignment_edit` — Change a Springer assignment, such as its timeslot, note or time window.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Springer umplanen, Einsatz ändern, Springer-Einteilung bearbeiten
- **Params:** `group`, `assignment`
- **Endpoints:** `PATCH /api/rotations/:groupId/assignments/:assignmentId`

**Effects:** 

## `rotation.assignment_delete` — Remove a Springer assignment from a rotation workplace.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Springer entfernen, Einsatz streichen, Einteilung aufheben
- **Params:** `group`, `assignment`
- **Endpoints:** `DELETE /api/rotations/:groupId/assignments/:assignmentId`

**Effects:** 

## `workplace.link_edit` — Change a workplace link between two tenant workplaces.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz-Link ändern, Verknüpfung bearbeiten, Partner-Arbeitsplatz anpassen
- **Params:** `link`
- **Endpoints:** `PATCH /api/workplace-links/:groupId`

**Effects:** 

## `workplace.link_delete` — Delete a workplace link.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz-Link löschen, Verknüpfung entfernen, Partner-Arbeitsplatz trennen
- **Params:** `link`
- **Endpoints:** `DELETE /api/workplace-links/:groupId`

**Effects:** 

## `workplace.link_member_add` — Add a tenant workplace as a participating side of a link.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz als Link-Seite hinzufügen, Seite zum Link hinzufügen, Partner-Arbeitsplatz aufnehmen
- **Params:** `link`, `workplace`
- **Endpoints:** `POST /api/workplace-links/:groupId/members`

**Effects:** 

## `workplace.link_member_remove` — Remove a workplace from a link.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplatz aus Link entfernen, Arbeitsplatz aus Link lösen, Partner-Arbeitsplatz austragen
- **Params:** `link`, `workplace`
- **Endpoints:** `DELETE /api/workplace-links/:groupId/members/:memberId`

**Effects:** 

## `workplace.tenant_workplaces` — List the workplaces of a tenant for the link dropdown.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_workplace_links`
- **Also called:** Arbeitsplätze eines Mandanten anzeigen, Arbeitsplatz-Auswahl laden, Mandanten-Arbeitsplätze auflisten
- **Params:** `tenant`
- **Endpoints:** `GET /api/workplace-links/tenant-workplaces/:tenantId`

**Effects:** 

## `workplace.visible_links` — Read the staffing of linked partner workplaces for a date range.

- **Status:** draft
- **Module:** workplace
- **UI:** `/Schedule`
- **Tenant scope:** cross-tenant
- **Also called:** Partner-Besetzung anzeigen, Verknüpfte Arbeitsplätze einsehen, Link-Besetzung lesen
- **Params:** `from`, `to`
- **Endpoints:** `GET /api/workplace-links/visible-links`

**Effects:** 

## `auth.verify_session` — Check whether the current session token is still valid.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Sitzung prüfen, Anmeldung verifizieren, Sitzung verifizieren
- **Params:** 
- **Endpoints:** `GET /api/auth/verify`

**Effects:** 

## `auth.my_tenants` — List the tenants the current user may access.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Meine Mandanten anzeigen, Mandantenauswahl laden, Zugängliche Mandanten
- **Params:** 
- **Endpoints:** `GET /api/auth/my-tenants`

**Effects:** 

## `auth.activate_tenant` — Activate one of the user tenants and receive a tenant token.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Mandant aktivieren, Mandant wechseln, Mandanten-Token holen
- **Params:** `tenant`
- **Endpoints:** `POST /api/auth/activate-tenant/:tokenId`

**Effects:** 

## `auth.my_groups` — List the pool groups the current user may view.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Verbünde des Benutzers, Gruppen des Benutzers, Verbund-Auswahl laden
- **Params:** 
- **Endpoints:** `GET /api/auth/my-groups`

**Effects:** 

## `auth.verify_2fa_login` — Exchange a pending two-factor token plus a valid second factor for a session.

- **Status:** draft
- **Module:** auth
- **UI:** `/AuthLogin`
- **Tenant scope:** global
- **Also called:** Zweiten Faktor bestätigen, 2FA-Anmeldung abschließen, Einmalcode eingeben
- **Params:** `code`
- **Endpoints:** `POST /api/auth/2fa/verify-login`

**Effects:** 

## `auth.send_2fa_email_code` — Send a one-time login code to the user email address.

- **Status:** draft
- **Module:** auth
- **UI:** `/AuthLogin`
- **Tenant scope:** global
- **Also called:** Einmalcode per E-Mail senden, 2FA-Code zusenden, Bestätigungscode anfordern
- **Params:** 
- **Endpoints:** `POST /api/auth/2fa/send-email-code`

**Effects:** 

## `auth.confirm_2fa_setup` — Confirm the scanned TOTP secret and switch two-factor authentication on.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** 2FA-Einrichtung abschließen, Authenticator bestätigen, Zwei-Faktor aktivieren
- **Params:** `code`
- **Endpoints:** `POST /api/auth/2fa/verify-setup`

**Effects:** 

## `auth.force_change_password` — Set a new password when the account is flagged as must-change.

- **Status:** draft
- **Module:** auth
- **UI:** `/Home`
- **Tenant scope:** global
- **Also called:** Passwortwechsel erzwingen, Neues Passwort setzen, Pflicht-Passwortänderung
- **Params:** `password`
- **Endpoints:** `POST /api/auth/force-change-password`

**Effects:** 

## `admin.db_token_list` — Read the stored tenant database tokens, including the active one.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbank-Token anzeigen, Mandanten-Token auflisten, Aktives Token einsehen
- **Params:** `token`
- **Endpoints:** `GET /api/admin/db-tokens`, `GET /api/admin/db-tokens/:id`, `GET /api/admin/db-tokens/active/current`

**Effects:** 

## `admin.db_token_update` — Update the connection details stored in a database token.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbank-Token ändern, Mandanten-Verbindung bearbeiten, Token aktualisieren
- **Params:** `token`
- **Endpoints:** `PUT /api/admin/db-tokens/:id`

**Effects:** 

## `admin.db_token_delete` — Delete a stored database token.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbank-Token löschen, Mandanten-Verbindung entfernen, Token streichen
- **Params:** `token`
- **Endpoints:** `DELETE /api/admin/db-tokens/:id`

**Effects:** 

## `admin.db_token_activate` — Switch the application to a stored database token, or back to the default database.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Token aktivieren, Auf Mandanten-Datenbank wechseln, Zur Standarddatenbank zurück
- **Params:** `token`
- **Endpoints:** `POST /api/admin/db-tokens/:id/activate`, `POST /api/admin/db-tokens/deactivate-all`

**Effects:** 

## `admin.db_token_test` — Test a database token connection and whether its database exists and is empty.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbank-Verbindung testen, Token prüfen, Datenbank-Status abfragen
- **Params:** `token`
- **Endpoints:** `POST /api/admin/db-tokens/test`, `POST /api/admin/db-tokens/check-database`

**Effects:** 

## `admin.database_create` — Create the database behind a database token.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Datenbank anlegen, Mandanten-Datenbank erstellen, Neue Datenbank einrichten
- **Params:** `token`
- **Endpoints:** `POST /api/admin/db-tokens/create-database`

**Effects:** 

## `admin.migration_status` — Read the pending and applied migrations of the master and the active tenant database.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Migrationsstatus anzeigen, Ausstehende Migrationen prüfen, Datenbank-Version einsehen
- **Params:** 
- **Endpoints:** `GET /api/admin/migration-status`, `GET /api/admin/timeslot-migration-status`

**Effects:** 

## `admin.rename_position` — Rename a workplace or position across the shifts and rotations of the active tenant.

- **Status:** draft
- **Module:** admin
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_manage_system`
- **Also called:** Arbeitsplatz umbenennen, Position umbenennen, Dienstbezeichnung ändern
- **Params:** `oldName`, `newName`
- **Endpoints:** `POST /api/admin/rename-position`

**Effects:** 

## `admin.resolve_log_names` — Resolve the opaque ids of the audit log to employee names, super-admins only.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** global
- **Permission:** `can_manage_system`
- **Also called:** Namen in Logs auflösen, Log-IDs zuordnen, Beteiligte ermitteln
- **Params:** `ids`
- **Endpoints:** `POST /api/admin/logs/resolve-names`

**Effects:** 

## `admin.tisoware_import_policy` — Switch the tenant Tisoware absence import between daily and never.

- **Status:** draft
- **Module:** admin
- **UI:** `/Admin`
- **Tenant scope:** tenant
- **Permission:** `can_manage_system`
- **Also called:** Tisoware-Import abschalten, Import deaktivieren, Tisoware-Import täglich, Abwesenheitsimport stoppen
- **Params:** `mode`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `theme.select` — Switch the interface between light, dark and system, dim the day palette, or pick a colour theme from the profile.

- **Status:** draft
- **Module:** theme
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Design wählen, Design auswählen, Farbschema wählen, Farbpalette wählen, Theme wechseln, Dunkelmodus einschalten, Hellen Modus, Helligkeit anpassen, Nachtmodus
- **Params:** `mode`, `brightness`, `theme`
- **Endpoints:** `PATCH /api/auth/me`

**Effects:** 

## `statistics.absence_history` — Open a doctor's five-year Krank/Dienstreise history chart from the Fehlzeiten report.

- **Status:** draft
- **Module:** statistics
- **UI:** `/Statistics`
- **Tenant scope:** tenant
- **Also called:** Fehlzeiten-Verlauf, Krankheitsverlauf anzeigen, 5-Jahres-Verlauf, Abwesenheitshistorie
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `shift.marker` — Attach an emoji marker (sick leave, holiday, congress, …) to a shift chip.

- **Status:** draft
- **Module:** shift
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Marker setzen, Emoji an den Dienst, Dienst markieren, Dienst-Marker
- **Params:** `doctor`, `date`, `position`, `marker`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- A shift chip exists in the cell.

**Effects:** 

## `schedule.planner_note` — Write a planner note for one employee and day; the note is shared by all three plan views.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Permission:** `can_edit_schedule`
- **Also called:** Vermerk hinzufügen, Vermerk bearbeiten, Planungsnotiz, Vermerk für den Mitarbeiter
- **Params:** `doctor`, `date`, `text`
- **Endpoints:** `POST /api/db`

**Effects:** 

## `schedule.highlight_employee` — Highlight every chip of one employee with a red ring by double-clicking their name.

- **Status:** draft
- **Module:** schedule
- **UI:** `/Schedule`
- **Tenant scope:** tenant
- **Also called:** Mitarbeiter hervorheben, Mitarbeiter im Plan hervorheben, Chips hervorheben, Mitarbeiter markieren
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Effects:** 
