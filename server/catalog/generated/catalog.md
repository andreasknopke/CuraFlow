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
- Doctor has no overlapping shift on the same timeslot. — `timeslot_overlap` (blocker)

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
- **Also called:** Mitarbeiter anlegen, Mitarbeiter hinzufügen, Neuen Mitarbeiter erfassen
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No employee with that identity exists yet.

**Effects:** add doctor(doctor)

## `staff.update` — Change an employee's stored details.

- **Status:** draft
- **Module:** staff
- **UI:** `/Staff`
- **Tenant scope:** tenant
- **Permission:** `can_manage_master_data`
- **Also called:** Mitarbeiter bearbeiten, Mitarbeiterdaten ändern, Stammdaten pflegen
- **Params:** `doctor`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- The employee exists.

**Effects:** add doctor(doctor)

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
- **Also called:** Dienstplan versenden, Mitarbeiter benachrichtigen, Plan per E-Mail schicken, E-Mails senden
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
- **Also called:** Arbeitsplatz anlegen, Dienst anlegen, Position erstellen
- **Params:** `workplace`
- **Endpoints:** `POST /api/db`

**Requires (structural):**
- No workplace with that name exists yet.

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
- **Also called:** Zeitkonten-Information, Arbeitszeit anzeigen, Uhrzeit im Plan anzeigen, Zeitfenster anzeigen
- **Params:** `mode`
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

## `rotation.define` — Define a rotation group with its workplaces and members.

- **Status:** draft
- **Module:** rotation
- **UI:** `/Training`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Rotation anlegen, Turnus definieren, Rotationsgruppe erstellen
- **Params:** `rotation`
- **Endpoints:** `POST /api/rotations`

**Requires (structural):**
- No rotation group with that name exists yet.

**Effects:** add rotation(rotation)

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
- **Endpoints:** `GET /api/admin/users`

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

## `group.create` — Create a cross-department pool (Verbund) of tenants.

- **Status:** draft
- **Module:** groups
- **UI:** `/Admin`
- **Tenant scope:** cross-tenant
- **Permission:** `can_manage_groups`
- **Also called:** Verbund anlegen, Verbund erstellen, Gruppe anlegen, Pool erstellen
- **Params:** `group`
- **Endpoints:** `POST /api/groups`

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
- **Also called:** Mitarbeiterplan exportieren, Personalplan herunterladen, Mitarbeiterplan als Datei
- **Params:** `fromDate`, `toDate`
- **Endpoints:** `POST /api/schedule/export-staff-plan`

**Requires (structural):**
- The exported period contains at least one entry.

**Effects:** 
