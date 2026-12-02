-- Migration: Billing modes for a Dienst (Pauschale / individuelle Abrechnung)
-- Created: 2026-11-26
-- Feature: Two flags per Workplace. When either is set, the Arbeitszeit-Anteil
-- (`work_time_percentage`) no longer counts as working time — the effective
-- share becomes 0 %. The percentage itself is kept so clearing a flag restores
-- the previous value.

ALTER TABLE Workplace
    ADD COLUMN IF NOT EXISTS flat_rate TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS individual_billing TINYINT(1) NOT NULL DEFAULT 0;
