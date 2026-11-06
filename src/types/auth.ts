// ---------------------------------------------------------------------------
// Auth & user types — derived from app_users table and API responses.
// ---------------------------------------------------------------------------

import type { DoctorSortMode, ScheduleNameMode, ScheduleTimeDisplayMode, StaffPlanChipLabelMode } from './schedule';
import type { PushPreferences } from './api';
import type { ViewPreferences } from './viewPreferences';

export interface AppUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  doctor_id?: string | null;
  theme: string;
  is_active: boolean;

  // UI preferences (stored per-user)
  section_config?: unknown;
  collapsed_sections?: string[];
  schedule_hidden_rows?: string[];
  schedule_show_sidebar: boolean;
  schedule_initials_only: boolean;
  schedule_sort_doctors_alphabetically: boolean;
  schedule_doctor_sort_mode?: DoctorSortMode;
  schedule_name_mode_week?: ScheduleNameMode;
  schedule_name_mode_day?: ScheduleNameMode;
  /** Zeitangabe in Plan-Zellen; NULL = noch nicht gewählt (Legacy-Boolean gilt). */
  schedule_time_display_mode?: ScheduleTimeDisplayMode | null;
  /** Beschriftung der Chips im Mitarbeiterplan; NULL = noch nicht gewählt. */
  staff_plan_chip_label_mode?: StaffPlanChipLabelMode | null;
  schedule_show_time_account?: boolean;
  highlight_my_name: boolean;
  grid_font_size?: string | null;
  wish_hidden_doctors?: string[];
  wish_show_occupied: boolean;
  wish_show_absences: boolean;
  wish_default_position?: string | null;
  /** Wunschkiste hours summary settings (JSON string), see wishlistHours.ts. */
  wish_hours_display?: string | null;

  // Push notifications
  /** Which push message categories this account wants to receive. */
  push_preferences?: PushPreferences | null;

  /** Per-page view state (granularity, selected month, filters), see viewPreferences.ts. */
  view_preferences?: ViewPreferences | null;

  // Auto-logout (Automatisches Abmelden)
  auto_logout_minutes?: number | null;
  auto_logout_disabled_until?: string | null;

  // Multi-tenant
  allowed_tenants?: string[] | null;

  // Security
  must_change_password: boolean;
  email_verified: boolean;
  email_verified_date?: string | null;
  last_login?: string | null;
  last_seen_at?: string | null;

  created_date: string;
  updated_date: string;
}

/** Subset of AppUser returned by /api/auth/me */
export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  doctor_id?: string | null;
  theme: string;
  is_active: boolean;
  must_change_password: boolean;
  email_verified: boolean;
  allowed_tenants?: string[] | null;

  // UI preferences
  section_config?: unknown;
  collapsed_sections?: string[];
  schedule_name_mode_week?: ScheduleNameMode;
  schedule_name_mode_day?: ScheduleNameMode;
  schedule_hidden_rows?: string[];
  schedule_show_sidebar: boolean;
  schedule_initials_only: boolean;
  schedule_sort_doctors_alphabetically: boolean;
  schedule_doctor_sort_mode?: DoctorSortMode;
  /** Zeitangabe in Plan-Zellen; NULL = noch nicht gewählt (Legacy-Boolean gilt). */
  schedule_time_display_mode?: ScheduleTimeDisplayMode | null;
  /** Beschriftung der Chips im Mitarbeiterplan; NULL = noch nicht gewählt. */
  staff_plan_chip_label_mode?: StaffPlanChipLabelMode | null;
  schedule_show_time_account?: boolean;
  highlight_my_name: boolean;
  grid_font_size?: string | null;
  wish_hidden_doctors?: string[];
  wish_show_occupied: boolean;
  wish_show_absences: boolean;
  wish_default_position?: string | null;
  /** Wunschkiste hours summary settings (JSON string), see wishlistHours.ts. */
  wish_hours_display?: string | null;

  // Push notifications
  /** Which push message categories this account wants to receive. */
  push_preferences?: PushPreferences | null;

  /** Per-page view state (granularity, selected month, filters), see viewPreferences.ts. */
  view_preferences?: ViewPreferences | null;

  // Auto-logout (Automatisches Abmelden)
  auto_logout_minutes?: number | null;
  auto_logout_disabled_until?: string | null;
}

/** JWT token payload */
export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
  iat?: number;
  exp?: number;
}

/** Login request body */
export interface LoginRequest {
  email: string;
  password: string;
}

/** Login response */
export interface LoginResponse {
  token: string;
  refreshToken: string;
  must_change_password?: boolean;
  user: AuthUser;
}
