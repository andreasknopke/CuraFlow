-- Release versions and the start of the current release cycle.

SET @plan_release_version_count = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'PlanRelease'
      AND column_name = 'version'
);
SET @plan_release_version_sql = IF(
    @plan_release_version_count = 0,
    'ALTER TABLE PlanRelease ADD COLUMN version INT NOT NULL DEFAULT 0 AFTER status',
    'SELECT 1'
);
PREPARE plan_release_version_stmt FROM @plan_release_version_sql;
EXECUTE plan_release_version_stmt;
DEALLOCATE PREPARE plan_release_version_stmt;

SET @plan_release_released_at_count = (
    SELECT COUNT(*) FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'PlanRelease'
      AND column_name = 'released_at'
);
SET @plan_release_released_at_sql = IF(
    @plan_release_released_at_count = 0,
    'ALTER TABLE PlanRelease ADD COLUMN released_at DATETIME(3) DEFAULT NULL AFTER version',
    'SELECT 1'
);
PREPARE plan_release_released_at_stmt FROM @plan_release_released_at_sql;
EXECUTE plan_release_released_at_stmt;
DEALLOCATE PREPARE plan_release_released_at_stmt;

UPDATE PlanRelease SET version = 1 WHERE status = 'released' AND version = 0;
