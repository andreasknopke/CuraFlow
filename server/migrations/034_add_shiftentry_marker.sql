-- Migration: Add an optional plan marker (emoji) to a single ShiftEntry
-- Created: 2026-11-24
-- Feature: Planners can attach one emoji (sun, moon, …) to an employee chip
-- in Wochenplan/Dienstbesetzung. The marker belongs to the entry — moving the
-- chip to another cell drops it (the move clears the column).

ALTER TABLE ShiftEntry
    ADD COLUMN IF NOT EXISTS marker VARCHAR(16) DEFAULT NULL;
