-- Migration: Mirror mode for training rotations (Weiterbildungs-Rotationsplaner)
-- Created: 2026-12-17
-- Feature: When the tenant-wide "Spiegelmodus" (SystemSetting
-- `training_rotation_mirror`) is on, the scheduler shows the workplaces from
-- the training rotation planner as materialized ShiftEntry rows flagged
-- `rotation_mirror = 1`. Manual placements and absences displace them; an
-- explicit removal of a mirror chip is remembered in
-- `TrainingRotationMirrorOverride` so the mirror does not come back.

ALTER TABLE ShiftEntry
    ADD COLUMN IF NOT EXISTS rotation_mirror TINYINT(1) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_shiftentry_rotation_mirror
    ON ShiftEntry(rotation_mirror);

CREATE TABLE IF NOT EXISTS TrainingRotationMirrorOverride (
    id VARCHAR(36) PRIMARY KEY,
    doctor_id VARCHAR(36) NOT NULL,
    date DATE NOT NULL,
    position VARCHAR(255) NOT NULL,
    created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    created_by VARCHAR(255) DEFAULT 'seed',
    UNIQUE KEY uk_rotation_mirror_override (doctor_id, date, position),
    INDEX idx_rotation_mirror_override_date (date)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
