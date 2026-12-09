-- Migration: Create StaffPlanCellNote for free-text notes in the Mitarbeiterplan
-- Created: 2026-11-24
-- Feature: A planner writes a short note into an employee/day cell of the
-- Mitarbeiterplan. The note is planner information only — it is not a Dienst,
-- does not take part in validation and is shown in the Mitarbeiterplan export.

CREATE TABLE IF NOT EXISTS StaffPlanCellNote (
    id VARCHAR(36) PRIMARY KEY,
    doctor_id VARCHAR(36) NOT NULL,
    date DATE NOT NULL,
    content TEXT DEFAULT NULL,
    created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    created_by VARCHAR(255) DEFAULT 'seed',

    UNIQUE KEY uq_staff_plan_cell_note (doctor_id, date),
    INDEX idx_staff_plan_cell_note_date (date)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
