-- Add optional requested time-window columns for service wishes.
-- NULL = use the workplace's standard time window (Workplace.start_time/end_time).
-- Idempotent: ADD COLUMN IF NOT EXISTS. Mirrors 013_add_wishrequest_range_columns.sql.
ALTER TABLE WishRequest
  ADD COLUMN IF NOT EXISTS requested_time_window_start TIME DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS requested_time_window_end TIME DEFAULT NULL;
