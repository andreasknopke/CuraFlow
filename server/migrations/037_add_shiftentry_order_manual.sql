-- Migration: Let the planner override the chip order of one cell by hand
-- Created: 2026-11-26
-- Feature: A Dienst with several employees orders its chips by shift start
-- (Früh → Spät → Nacht). Dragging a chip inside its cell now overrides that:
-- the entries of the cell carry order_manual = 1 and are rendered by `order`
-- until the planner resets the order.

ALTER TABLE ShiftEntry
    ADD COLUMN IF NOT EXISTS order_manual TINYINT(1) NOT NULL DEFAULT 0;
