-- Plan release status and post-release admin change history.

CREATE TABLE IF NOT EXISTS PlanRelease (
    id VARCHAR(36) PRIMARY KEY,
    plan_type VARCHAR(32) NOT NULL,
    period VARCHAR(16) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(16) NOT NULL,
    created_by VARCHAR(255) DEFAULT NULL,
    updated_by VARCHAR(255) DEFAULT NULL,
    created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uq_plan_release_period (plan_type, period, start_date),
    INDEX idx_plan_release_date (plan_type, start_date, end_date)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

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
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Add the detail columns when an earlier draft already created the table.
SET @plan_release_change_position_count = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'PlanReleaseChange'
      AND column_name = 'position'
);
SET @plan_release_change_position_sql = IF(
    @plan_release_change_position_count = 0,
    'ALTER TABLE PlanReleaseChange ADD COLUMN position VARCHAR(255) DEFAULT NULL',
    'SELECT 1'
);
PREPARE plan_release_change_position_stmt FROM @plan_release_change_position_sql;
EXECUTE plan_release_change_position_stmt;
DEALLOCATE PREPARE plan_release_change_position_stmt;
SET @plan_release_change_doctor_count = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'PlanReleaseChange'
      AND column_name = 'doctor_name'
);
SET @plan_release_change_doctor_sql = IF(
    @plan_release_change_doctor_count = 0,
    'ALTER TABLE PlanReleaseChange ADD COLUMN doctor_name VARCHAR(255) DEFAULT NULL',
    'SELECT 1'
);
PREPARE plan_release_change_doctor_stmt FROM @plan_release_change_doctor_sql;
EXECUTE plan_release_change_doctor_stmt;
DEALLOCATE PREPARE plan_release_change_doctor_stmt;

CREATE TABLE IF NOT EXISTS PlanReleaseSetting (
    id VARCHAR(36) PRIMARY KEY,
    status VARCHAR(16) NOT NULL,
    updated_by VARCHAR(255) DEFAULT NULL,
    updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Repair the unique key used by an earlier draft of this migration.
-- The prepared statement makes this safe to run on both new and existing tenants.
SET @plan_release_index_count = (
    SELECT COUNT(DISTINCT index_name)
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'PlanRelease'
      AND index_name = 'uq_plan_release_period'
);
SET @plan_release_start_date_count = (
    SELECT COUNT(*)
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'PlanRelease'
      AND index_name = 'uq_plan_release_period'
      AND column_name = 'start_date'
);
SET @plan_release_period_count = (
    SELECT COUNT(*)
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'PlanRelease'
      AND index_name = 'uq_plan_release_period'
      AND column_name = 'period'
);
SET @plan_release_index_sql = IF(
    @plan_release_index_count = 0,
    'ALTER TABLE PlanRelease ADD UNIQUE KEY uq_plan_release_period (plan_type, period, start_date)',
    IF(
        @plan_release_start_date_count = 0 OR @plan_release_period_count = 0,
        'ALTER TABLE PlanRelease DROP INDEX uq_plan_release_period, ADD UNIQUE KEY uq_plan_release_period (plan_type, period, start_date)',
        'SELECT 1'
    )
);
PREPARE plan_release_index_stmt FROM @plan_release_index_sql;
EXECUTE plan_release_index_stmt;
DEALLOCATE PREPARE plan_release_index_stmt;
