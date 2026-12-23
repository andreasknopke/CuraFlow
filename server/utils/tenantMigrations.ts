/**
 * Run all tenant-side migrations on a given database pool.
 * Idempotent — safe to call multiple times, skips already-applied migrations.
 * Used by:
 *  - POST /api/admin/run-timeslot-migrations (manual trigger)
 *  - tenantDbMiddleware (auto-trigger on first tenant access)
 */
import { clearColumnsCache } from './schema.js';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import {
  DEFAULT_TIMESLOT_LABEL,
  LEGACY_DEFAULT_TIMESLOT_LABEL,
  ensureDefaultWorkplaceTimeslots,
} from './ensureDefaultWorkplaceTimeslots.js';

interface MigrationError extends Error {
  code?: string;
  sqlMessage?: string;
}

interface MigrationResult {
  migration: string;
  status: string;
  reason?: string;
  error?: string;
  message?: string;
}

/**
 * Product decision: "Nicht verfügbar" blocks like "Frei" (blocker, overridable).
 * Historical workaround: it was a soft (warning-only) absence so employees with
 * variable part-time/full days could still be scheduled flexibly.
 *
 * Updates a stored absence_blocking_rules setting so the "Nicht verfügbar" key
 * is true. Idempotent — leaves the rest of the stored rules untouched. Throws
 * on fatal pool errors; returns { updated: false, skipped } otherwise.
 */
export async function setUnavailableAbsenceBlocking(dbPool: Pool): Promise<{ updated: boolean; skipped?: string }> {
  let rows: RowDataPacket[];
  try {
    [rows] = await dbPool.execute<RowDataPacket[]>(
      `SELECT id, \`value\` FROM SystemSetting WHERE \`key\` = 'absence_blocking_rules' LIMIT 1`
    );
  } catch (error) {
    const err = error as MigrationError;
    if (isFatalTenantMigrationError(err)) throw err;
    // SystemSetting-Tabelle existiert ggf. noch nicht → nichts zu migrieren
    return { updated: false, skipped: 'SystemSetting not available' };
  }
  if (rows.length === 0) {
    // Kein gespeichertes Setting → der Code-Default (blockierend) greift bereits
    return { updated: false, skipped: 'No stored setting' };
  }
  let rules: Record<string, unknown> = {};
  try {
    rules = JSON.parse(String(rows[0].value ?? '{}')) as Record<string, unknown>;
  } catch {
    rules = {};
  }
  if (rules['Nicht verfügbar'] === true) {
    return { updated: false, skipped: 'Already blocking' };
  }
  rules['Nicht verfügbar'] = true;
  await dbPool.execute(
    `UPDATE SystemSetting SET \`value\` = ? WHERE id = ?`,
    [JSON.stringify(rules), rows[0].id]
  );
  return { updated: true };
}

const FATAL_TENANT_MIGRATION_ERROR_CODES = new Set([
  'ER_ACCESS_DENIED_ERROR',
  'ER_DBACCESS_DENIED_ERROR',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_ENQUEUE_AFTER_QUIT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
]);

const FATAL_TENANT_MIGRATION_ERROR_PATTERNS = [
  /pool is closed/i,
  /closed state/i,
  /can't add new command when connection is in closed state/i,
  /can't add new command when connection is closed/i,
  /the client was disconnected by the server/i,
];

function isFatalTenantMigrationError(error: MigrationError | null | undefined): boolean {
  if (!error) return false;
  if (error.code && FATAL_TENANT_MIGRATION_ERROR_CODES.has(error.code)) {
    return true;
  }

  const message = `${error.message || ''} ${error.sqlMessage || ''}`.trim();
  return FATAL_TENANT_MIGRATION_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

export async function runTenantMigrations(dbPool: Pool, cacheKey = 'default'): Promise<MigrationResult[]> {
  const results: MigrationResult[] = [];

  const addCol = async (name: string, sql: string): Promise<void> => {
    try {
      await dbPool.execute(sql);
      results.push({ migration: name, status: 'success' });
    } catch (err) {
      const error = err as MigrationError;
      if (error.code === 'ER_DUP_FIELDNAME') {
        results.push({ migration: name, status: 'skipped', reason: 'Column already exists' });
      } else if (isFatalTenantMigrationError(error)) {
        throw error;
      } else {
        results.push({ migration: name, status: 'error', error: error.message });
      }
    }
  };

  const createTbl = async (name: string, sql: string): Promise<void> => {
    try {
      await dbPool.execute(sql);
      results.push({ migration: name, status: 'success' });
    } catch (err) {
      const error = err as MigrationError;
      if (error.code === 'ER_TABLE_EXISTS_ERROR') {
        results.push({ migration: name, status: 'skipped', reason: 'Table already exists' });
      } else if (isFatalTenantMigrationError(error)) {
        throw error;
      } else {
        results.push({ migration: name, status: 'error', error: error.message });
      }
    }
  };

  const createIdx = async (name: string, sql: string): Promise<void> => {
    try {
      await dbPool.execute(sql);
      results.push({ migration: name, status: 'success' });
    } catch (err) {
      const error = err as MigrationError;
      if (error.code === 'ER_DUP_KEYNAME') {
        results.push({ migration: name, status: 'skipped', reason: 'Index already exists' });
      } else if (isFatalTenantMigrationError(error)) {
        throw error;
      } else {
        results.push({ migration: name, status: 'error', error: error.message });
      }
    }
  };

  const run = async (name: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (err) {
      const error = err as MigrationError;
      if (isFatalTenantMigrationError(error)) {
        throw error;
      } else {
        results.push({ migration: name, status: 'error', error: error.message });
      }
    }
  };

  // ── 1. WorkplaceTimeslot table ──
  await createTbl('create_workplace_timeslot_table', `
    CREATE TABLE IF NOT EXISTS WorkplaceTimeslot (
      id VARCHAR(255) PRIMARY KEY,
      workplace_id VARCHAR(255) NOT NULL,
      label VARCHAR(100) NOT NULL,
      weekday TINYINT UNSIGNED DEFAULT NULL,
      days VARCHAR(32) DEFAULT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      \`order\` INT DEFAULT 0,
      overlap_tolerance_minutes INT DEFAULT 0,
      spans_midnight BOOLEAN DEFAULT FALSE,
      created_date DATETIME(3),
      updated_date DATETIME(3),
      created_by VARCHAR(255),
      INDEX idx_timeslot_workplace (workplace_id)
    )
  `);

  // 1b. Weekday-specific timeslots: 0 = Montag … 6 = Sonntag, NULL = all days.
  // Existing rows keep NULL and therefore apply every day, as before.
  await addCol('add_workplace_timeslot_weekday',
    `ALTER TABLE WorkplaceTimeslot ADD COLUMN weekday TINYINT UNSIGNED DEFAULT NULL AFTER label`);

  // 1c. Day set (multi-select): "0,1,2,3,4" / "5,6,holiday"; NULL = every day.
  await addCol('add_workplace_timeslot_days',
    `ALTER TABLE WorkplaceTimeslot ADD COLUMN days VARCHAR(32) DEFAULT NULL AFTER weekday`);

  // ── 2-3. Workplace columns ──
  await addCol('add_workplace_timeslots_enabled',
    `ALTER TABLE Workplace ADD COLUMN timeslots_enabled BOOLEAN DEFAULT FALSE`);
  await addCol('add_workplace_overlap_tolerance',
    `ALTER TABLE Workplace ADD COLUMN default_overlap_tolerance_minutes INT DEFAULT 15`);

  // ── 4-5. ShiftEntry timeslot ──
  await addCol('add_shiftentry_timeslot_id',
    `ALTER TABLE ShiftEntry ADD COLUMN timeslot_id VARCHAR(255) DEFAULT NULL`);
  await createIdx('add_shiftentry_timeslot_index',
    `CREATE INDEX idx_shiftentry_timeslot ON ShiftEntry(timeslot_id)`);

  // ── 6. TimeslotTemplate ──
  await createTbl('create_timeslot_template_table', `
    CREATE TABLE IF NOT EXISTS TimeslotTemplate (
      id VARCHAR(255) PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      slots_json TEXT NOT NULL,
      created_date DATETIME(3),
      updated_date DATETIME(3),
      created_by VARCHAR(255)
    )
  `);

  // ── 7. Workplace work_time_percentage ──
  await addCol('add_workplace_work_time_percentage',
    `ALTER TABLE Workplace ADD COLUMN work_time_percentage DECIMAL(5,2) DEFAULT 100.00`);

  // ── 7b. Workplace billing modes (Pauschale / individuelle Abrechnung) ──
  // Both set the effective Arbeitszeit-Anteil to 0 % without touching the
  // stored percentage, so clearing a flag restores the previous value.
  await addCol('add_workplace_flat_rate',
    `ALTER TABLE Workplace ADD COLUMN flat_rate TINYINT(1) NOT NULL DEFAULT 0`);
  await addCol('add_workplace_individual_billing',
    `ALTER TABLE Workplace ADD COLUMN individual_billing TINYINT(1) NOT NULL DEFAULT 0`);

  // ── 8. TeamRole permissions ──
  try {
    const alterStatements = [
      `ALTER TABLE TeamRole ADD COLUMN can_do_foreground_duty BOOLEAN NOT NULL DEFAULT TRUE`,
      `ALTER TABLE TeamRole ADD COLUMN can_do_background_duty BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE TeamRole ADD COLUMN excluded_from_statistics BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE TeamRole ADD COLUMN description VARCHAR(255) DEFAULT NULL`
    ];
    let addedColumns = 0;
    for (const stmt of alterStatements) {
      try { await dbPool.execute(stmt); addedColumns++; } catch { /* column exists */ }
    }
    if (addedColumns > 0) {
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = FALSE, can_do_background_duty = TRUE, description = 'Oberste Führungsebene' WHERE name = 'Chefarzt' AND description IS NULL`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = FALSE, can_do_background_duty = TRUE, description = 'Kann Hintergrunddienste übernehmen' WHERE name = 'Oberarzt' AND description IS NULL`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = TRUE, can_do_background_duty = TRUE, description = 'Kann alle Dienste übernehmen' WHERE name = 'Facharzt' AND description IS NULL`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = TRUE, can_do_background_duty = FALSE, description = 'Kann Vordergrunddienste übernehmen' WHERE name = 'Assistenzarzt' AND description IS NULL`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = FALSE, can_do_background_duty = FALSE, excluded_from_statistics = TRUE, description = 'Wird in Statistiken nicht gezählt' WHERE name = 'Nicht-Radiologe' AND description IS NULL`);
      results.push({ migration: 'add_team_role_permissions', status: 'success', message: `${addedColumns} columns added` });
    } else {
      results.push({ migration: 'add_team_role_permissions', status: 'skipped', reason: 'Columns already exist' });
    }
  } catch (err) {
    const error = err as MigrationError;
    results.push({ migration: 'add_team_role_permissions', status: 'error', error: error.message });
  }

  // ── 9. Workplace affects_availability ──
  await addCol('add_workplace_affects_availability',
    `ALTER TABLE Workplace ADD COLUMN affects_availability BOOLEAN DEFAULT TRUE`);

  // ── 9b. Workplace allows_absence_overlap ──
  await addCol('add_workplace_allows_absence_overlap',
    `ALTER TABLE Workplace ADD COLUMN allows_absence_overlap BOOLEAN DEFAULT FALSE`);

  // ── 9c. Workplace short_name (Mitarbeiterplan abbreviations) ──
  await addCol('add_workplace_short_name',
    `ALTER TABLE Workplace ADD COLUMN short_name VARCHAR(10) DEFAULT NULL AFTER name`);

  // ── 10. Workplace staffing ──
  await addCol('add_workplace_min_staff',
    `ALTER TABLE Workplace ADD COLUMN min_staff INT DEFAULT 1`);
  await addCol('add_workplace_optimal_staff',
    `ALTER TABLE Workplace ADD COLUMN optimal_staff INT DEFAULT 1`);

  // ── 11. WorkplaceQualification is_excluded ──
  await addCol('add_workplace_qualification_is_excluded',
    `ALTER TABLE WorkplaceQualification ADD COLUMN is_excluded BOOLEAN NOT NULL DEFAULT FALSE`);

  // ── 11b. Qualification requires_certificate ──
  await addCol('add_qualification_requires_certificate',
    `ALTER TABLE Qualification ADD COLUMN requires_certificate BOOLEAN NOT NULL DEFAULT FALSE`);
  await addCol('add_qualification_certificate_requirement_mode',
    `ALTER TABLE Qualification ADD COLUMN certificate_requirement_mode VARCHAR(32) DEFAULT 'single_document'`);
  await addCol('add_qualification_certificate_validity_months',
    `ALTER TABLE Qualification ADD COLUMN certificate_validity_months INT DEFAULT NULL`);
  await addCol('add_qualification_certificate_refresh_validity_months',
    `ALTER TABLE Qualification ADD COLUMN certificate_refresh_validity_months INT DEFAULT NULL`);
  await addCol('add_qualification_certificate_base_label',
    `ALTER TABLE Qualification ADD COLUMN certificate_base_label VARCHAR(100) DEFAULT 'Grundnachweis'`);
  await addCol('add_qualification_certificate_refresh_label',
    `ALTER TABLE Qualification ADD COLUMN certificate_refresh_label VARCHAR(100) DEFAULT 'Verlängerung / Auffrischung'`);
  await addCol('add_doctorqualification_certificate_status',
    `ALTER TABLE DoctorQualification ADD COLUMN certificate_status VARCHAR(32) DEFAULT NULL`);
  await addCol('add_doctorqualification_certificate_valid_from',
    `ALTER TABLE DoctorQualification ADD COLUMN certificate_valid_from DATE DEFAULT NULL`);
  await addCol('add_doctorqualification_certificate_valid_until',
    `ALTER TABLE DoctorQualification ADD COLUMN certificate_valid_until DATE DEFAULT NULL`);
  await addCol('add_doctorqualification_certificate_status_reason',
    `ALTER TABLE DoctorQualification ADD COLUMN certificate_status_reason VARCHAR(500) DEFAULT NULL`);

  // ── 12. Workplace service_type ──
  try {
    await dbPool.execute(`ALTER TABLE Workplace ADD COLUMN service_type INT DEFAULT NULL`);
    results.push({ migration: 'add_workplace_service_type', status: 'success' });
    try {
      const [serviceWps] = await dbPool.execute<RowDataPacket[]>(
        `SELECT id, \`order\` FROM Workplace WHERE category = 'Dienste' ORDER BY COALESCE(\`order\`, 0) ASC`
      );
      if (serviceWps.length > 0) {
        await dbPool.execute(`UPDATE Workplace SET service_type = 1 WHERE id = ?`, [serviceWps[0].id]);
        if (serviceWps.length > 1) {
          const otherIds = serviceWps.slice(1).map((w) => w.id);
          await dbPool.execute(
            `UPDATE Workplace SET service_type = 2 WHERE id IN (${otherIds.map(() => '?').join(',')})`,
            otherIds
          );
        }
      }
    } catch { /* data migration optional */ }
  } catch (err) {
    const error = err as MigrationError;
    if (error.code === 'ER_DUP_FIELDNAME') {
      results.push({ migration: 'add_workplace_service_type', status: 'skipped', reason: 'Column already exists' });
    } else if (isFatalTenantMigrationError(error)) {
      throw error;
    } else {
      results.push({ migration: 'add_workplace_service_type', status: 'error', error: error.message });
    }
  }

  // ── PHASE 0: Central Employee Management ──
  await addCol('add_doctor_central_employee_id',
    `ALTER TABLE Doctor ADD COLUMN central_employee_id VARCHAR(36) DEFAULT NULL`);
  await createIdx('add_doctor_central_employee_index',
    `CREATE INDEX idx_doctor_central_employee ON Doctor(central_employee_id)`);

  // ── Doctor: Vertragsdaten (gespiegelt aus der zentralen Employee-Tabelle) ──
  //   contract_end_date existed in the legacy tenant schema; contract_start_date
  //   is new. Both are maintained by the central→tenant sync only.
  await addCol('add_doctor_contract_start_date',
    `ALTER TABLE Doctor ADD COLUMN contract_start_date DATE DEFAULT NULL`);
  await addCol('add_doctor_contract_end_date',
    `ALTER TABLE Doctor ADD COLUMN contract_end_date DATE DEFAULT NULL`);

  // ── PHASE 1: Work Time Models ──
  await addCol('add_doctor_work_time_model_id',
    `ALTER TABLE Doctor ADD COLUMN work_time_model_id VARCHAR(36) DEFAULT NULL`);

  await createTbl('create_shift_time_rule_table', `
    CREATE TABLE IF NOT EXISTS ShiftTimeRule (
      id VARCHAR(36) PRIMARY KEY,
      workplace_id VARCHAR(255) NOT NULL,
      work_time_model_id VARCHAR(36) NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      break_minutes INT DEFAULT 0,
      label VARCHAR(100),
      spans_midnight BOOLEAN DEFAULT FALSE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uk_workplace_model (workplace_id, work_time_model_id),
      INDEX idx_workplace (workplace_id),
      INDEX idx_model (work_time_model_id)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  // ── PHASE 2: ShiftEntry time fields ──
  await addCol('add_shiftentry_start_time',
    `ALTER TABLE ShiftEntry ADD COLUMN start_time TIME DEFAULT NULL`);
  await addCol('add_shiftentry_end_time',
    `ALTER TABLE ShiftEntry ADD COLUMN end_time TIME DEFAULT NULL`);
  await addCol('add_shiftentry_break_minutes',
    `ALTER TABLE ShiftEntry ADD COLUMN break_minutes INT DEFAULT NULL`);
  // Optional emoji marker on one employee chip (Wochenplan/Dienstbesetzung).
  await addCol('add_shiftentry_marker',
    `ALTER TABLE ShiftEntry ADD COLUMN marker VARCHAR(16) DEFAULT NULL`);
  // Planner overrode the chip order of one cell by hand (in-cell drag).
  await addCol('add_shiftentry_order_manual',
    `ALTER TABLE ShiftEntry ADD COLUMN order_manual TINYINT(1) NOT NULL DEFAULT 0`);

  // Mirror mode: this ShiftEntry was materialized from a training rotation.
  // Set by the rotation-mirror sync; cleared when the planner edits the row.
  await addCol('add_shiftentry_rotation_mirror',
    `ALTER TABLE ShiftEntry ADD COLUMN rotation_mirror TINYINT(1) NOT NULL DEFAULT 0`);
  await createIdx('add_shiftentry_rotation_mirror_index',
    `CREATE INDEX idx_shiftentry_rotation_mirror ON ShiftEntry(rotation_mirror)`);

  // ── Doctor: Vertragliche Wochenstunden (Wochen-h wie in Excel) ──
  await addCol('add_doctor_target_weekly_hours',
    `ALTER TABLE Doctor ADD COLUMN target_weekly_hours DECIMAL(4,1) DEFAULT NULL`);

  // ── Doctor: Arbeitszeitmodell für Teilzeit ──
  //   reduced_daily  → täglich reduzierte Arbeitszeit (Standard, FTE < 1.0)
  //   full_days_off  → volle Arbeitstage + ganze freie Tage
  await addCol('add_doctor_part_time_model',
    `ALTER TABLE Doctor ADD COLUMN part_time_model ENUM('reduced_daily','full_days_off') DEFAULT 'reduced_daily'`);

  // ── ShiftTimeRule: Kürzel (short_code) für Dienstmodelle ──
  await addCol('add_shift_time_rule_short_code',
    `ALTER TABLE ShiftTimeRule ADD COLUMN short_code VARCHAR(20) DEFAULT NULL`);

  // ── ShiftTimeRule: Unique Key ändern für multi-Modell pro Workplace ──
  try {
    const [keys] = await dbPool.execute<RowDataPacket[]>(
      `SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ShiftTimeRule'
       AND CONSTRAINT_NAME = 'uk_workplace_model' AND CONSTRAINT_TYPE = 'UNIQUE'`
    );
    if (keys.length > 0) {
      await dbPool.execute(`ALTER TABLE ShiftTimeRule DROP INDEX uk_workplace_model`);
      results.push({ migration: 'drop_uk_workplace_model', status: 'applied' });
    }
  } catch (e) {
    // Already dropped or doesn't exist
  }
  try {
    await dbPool.execute(
      `ALTER TABLE ShiftTimeRule ADD UNIQUE KEY uk_shortcode_model (short_code, work_time_model_id)`
    );
    results.push({ migration: 'add_uk_shortcode_model', status: 'applied' });
  } catch (e) {
    const error = e as MigrationError;
    if (error.code === 'ER_DUP_KEYNAME') {
      results.push({ migration: 'add_uk_shortcode_model', status: 'skipped', reason: 'Unique key already exists' });
    } else if (isFatalTenantMigrationError(error)) {
      throw error;
    } else {
      results.push({ migration: 'add_uk_shortcode_model', status: 'error', error: error.message });
    }
  }

  await addCol('add_staffing_status_start_day', `ALTER TABLE StaffingPlanEntry ADD COLUMN status_start_day INT DEFAULT NULL`);
  await addCol('add_staffing_status_end_day', `ALTER TABLE StaffingPlanEntry ADD COLUMN status_end_day INT DEFAULT NULL`);

  // ── ShiftNotification: Bezugstag und Text ──
  // Die Tabelle war ursprünglich nur ein technisches Signal (acknowledged).
  // Die Neuigkeiten im Dashboard zeigen aber einen Satz je Änderung, deshalb
  // braucht die Zeile den Tag und den Text. Beides nullable: alte Zeilen
  // bleiben gültig und die Ansicht hat einen Fallback-Text.
  await addCol('add_shiftnotification_date', `ALTER TABLE ShiftNotification ADD COLUMN \`date\` DATE DEFAULT NULL`);
  await addCol('add_shiftnotification_message', `ALTER TABLE ShiftNotification ADD COLUMN message TEXT DEFAULT NULL`);

  // ── PHASE N+1: Ensure default WorkplaceTimeslots for Rotation/Custom workplaces ──
  await run('ensure_default_workplace_timeslots', async () => {
    const { ensureDefaultWorkplaceTimeslots: ensureFn } = await import('./ensureDefaultWorkplaceTimeslots.js') as {
      ensureDefaultWorkplaceTimeslots: typeof ensureDefaultWorkplaceTimeslots;
    };

    // Custom-Kategorien aus SystemSetting lesen
    const customCategoryNames: string[] = [];
    try {
      const [rows] = await dbPool.execute<RowDataPacket[]>(
        `SELECT value FROM SystemSetting WHERE \`key\` = 'workplace_categories' LIMIT 1`
      );
      if (rows.length > 0) {
        const rawValue = rows[0].value;
        if (rawValue) {
          const parsed = JSON.parse(rawValue as string) as unknown;
          if (Array.isArray(parsed)) {
            customCategoryNames.push(...parsed
              .map((cat: unknown) => {
                if (typeof cat === 'string') return cat.trim();
                if (cat && typeof cat === 'object' && typeof (cat as Record<string, unknown>).name === 'string') {
                  return String((cat as Record<string, unknown>).name).trim();
                }
                return null;
              })
              .filter((cat: string | null): cat is string => Boolean(cat)));
          }
        }
      }
    } catch {
      // SystemSetting-Tabelle existiert ggf. nicht → leer lassen
    }

    const stats = await ensureFn(dbPool, customCategoryNames);
    if (stats.created > 0 || stats.enabledFlagSet > 0) {
      results.push({
        migration: 'ensure_default_workplace_timeslots',
        status: 'success',
        message: `${stats.created} Timeslots erstellt, ${stats.enabledFlagSet} Workplaces aktiviert (${stats.skipped} übersprungen)`,
      });
    } else {
      results.push({
        migration: 'ensure_default_workplace_timeslots',
        status: 'skipped',
        reason: `${stats.processed} geprüft, alle bereits mit Timeslot`,
      });
    }
  });

  // ── PHASE N+1: Default-Timeslot umbenennen „Standard" → „F1" ──
  // Der Name erscheint als Beschriftung in schmalen Spalten; ausgeschrieben ist
  // er dort unbrauchbar lang. Die Bedeutung (Standard-Dienstzeit, 07:00–15:30)
  // erklärt die Legende der Ansichten.
  await run('rename_default_workplace_timeslot_label', async () => {
    const [result] = await dbPool.execute<ResultSetHeader>(
      `UPDATE WorkplaceTimeslot SET label = ? WHERE label = ?`,
      [DEFAULT_TIMESLOT_LABEL, LEGACY_DEFAULT_TIMESLOT_LABEL]
    );
    results.push({
      migration: 'rename_default_workplace_timeslot_label',
      status: 'success',
      message: `${result.affectedRows ?? 0} Zeitfenster umbenannt`,
    });
  });

  // ── PHASE N+1: Acknowledged absence/assignment conflicts ("beibehalten") ──
  await createTbl('create_absence_conflict_ack_table', `
    CREATE TABLE IF NOT EXISTS AbsenceConflictAck (
      id VARCHAR(36) PRIMARY KEY,
      doctor_id VARCHAR(255) NOT NULL,
      date DATE NOT NULL,
      absence_position VARCHAR(100) NOT NULL,
      workplace VARCHAR(255) NOT NULL,
      created_date DATETIME(3),
      created_by VARCHAR(255),
      UNIQUE KEY uk_absence_conflict_ack (doctor_id, date, absence_position, workplace),
      INDEX idx_absence_conflict_ack_date (date)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  // ── PHASE N+1: Training-rotation mirror overrides ("manuell entfernt") ──
  // Remembers the (doctor, date, position) tuples where a planner explicitly
  // removed a mirror chip, so the rotation-mirror sync does not re-create it.
  await createTbl('create_training_rotation_mirror_override_table', `
    CREATE TABLE IF NOT EXISTS TrainingRotationMirrorOverride (
      id VARCHAR(36) PRIMARY KEY,
      doctor_id VARCHAR(36) NOT NULL,
      date DATE NOT NULL,
      position VARCHAR(255) NOT NULL,
      created_date DATETIME(3),
      created_by VARCHAR(255),
      UNIQUE KEY uk_rotation_mirror_override (doctor_id, date, position),
      INDEX idx_rotation_mirror_override_date (date)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  // ── PHASE N+2: Plan release status and post-release change history ──
  await createTbl('create_plan_release_table', `
    CREATE TABLE IF NOT EXISTS PlanRelease (
      id VARCHAR(36) PRIMARY KEY,
      plan_type VARCHAR(32) NOT NULL,
      period VARCHAR(16) NOT NULL,
      start_date DATE NOT NULL,
      end_date DATE NOT NULL,
      status VARCHAR(16) NOT NULL,
      version INT NOT NULL DEFAULT 0,
      released_at DATETIME(3) DEFAULT NULL,
      created_by VARCHAR(255) DEFAULT NULL,
      updated_by VARCHAR(255) DEFAULT NULL,
      created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
      updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
      UNIQUE KEY uq_plan_release_period (plan_type, period, start_date),
      INDEX idx_plan_release_date (plan_type, start_date, end_date)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await createTbl('create_plan_release_change_table', `
    CREATE TABLE IF NOT EXISTS PlanReleaseChange (
      id VARCHAR(36) PRIMARY KEY,
      plan_type VARCHAR(32) NOT NULL,
      shift_id VARCHAR(36) NOT NULL,
      doctor_id VARCHAR(36) DEFAULT NULL,
      date DATE NOT NULL,
      action VARCHAR(16) NOT NULL,
      actor_id VARCHAR(255) DEFAULT NULL,
      position VARCHAR(255) DEFAULT NULL,
      doctor_name VARCHAR(255) DEFAULT NULL,
      created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
      INDEX idx_plan_release_change_date (plan_type, date),
      INDEX idx_plan_release_change_shift (shift_id)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);
  await createTbl('create_plan_release_setting_table', `
    CREATE TABLE IF NOT EXISTS PlanReleaseSetting (
      id VARCHAR(36) PRIMARY KEY,
      status VARCHAR(16) NOT NULL,
      updated_by VARCHAR(255) DEFAULT NULL,
      updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
    ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
  `);

  await addCol('add_plan_release_version',
    'ALTER TABLE PlanRelease ADD COLUMN version INT NOT NULL DEFAULT 0 AFTER status');
  await addCol('add_plan_release_released_at',
    'ALTER TABLE PlanRelease ADD COLUMN released_at DATETIME(3) DEFAULT NULL AFTER version');
  await run('backfill_plan_release_versions', async () => {
    const [result] = await dbPool.execute<ResultSetHeader>(
      "UPDATE PlanRelease SET version = 1 WHERE status = 'released' AND version = 0",
    );
    results.push({
      migration: 'backfill_plan_release_versions',
      status: 'success',
      message: `${result.affectedRows ?? 0} bestehende Freigaben versioniert`,
    });
  });

  // ── PHASE N+2: "Nicht verfügbar" blockiert wie "Frei" (absence_blocking_rules) ──
  await run('set_absence_blocking_rules_unavailable_blocking', async () => {
    const result = await setUnavailableAbsenceBlocking(dbPool);
    if (result.updated) {
      results.push({ migration: 'set_absence_blocking_rules_unavailable_blocking', status: 'success' });
    } else {
      results.push({ migration: 'set_absence_blocking_rules_unavailable_blocking', status: 'skipped', reason: result.skipped });
    }
  });

  // Clear column cache so new columns are recognized immediately when running inside the server.
  try {
    clearColumnsCache([
      'Workplace', 'WorkplaceTimeslot', 'ShiftEntry', 'TimeslotTemplate',
      'TeamRole', 'WorkplaceQualification', 'Qualification', 'DoctorQualification', 'Doctor', 'ShiftTimeRule',
      'StaffingPlanEntry', 'Wish', 'Absence', 'Shift', 'AbsenceConflictAck'
    ], cacheKey);
  } catch (error) {
    const err = error as MigrationError;
    results.push({ migration: 'clear_columns_cache', status: 'error', error: err.message });
  }

  return results;
}
