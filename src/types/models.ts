// ---------------------------------------------------------------------------
// Core domain model types — derived from the MySQL schema.
// All id fields are UUID strings (VARCHAR(36)).
// All date/datetime fields are ISO strings from the DB (dateStrings: true).
// ---------------------------------------------------------------------------

// ── Audit / common fields ──────────────────────────────────────────────────

export interface Auditable {
  created_by?: string | null;
  created_date: string;
  updated_date: string;
}

// ── Doctor / staff ─────────────────────────────────────────────────────────

export interface Doctor extends Auditable {
  id: string;
  name: string;
  initials?: string | null;
  role?: string | null;
  color?: string | null;
  email?: string | null;
  google_email?: string | null;
  fte: number;
  target_weekly_hours?: number | null;
  contract_start_date?: string | null;
  contract_end_date?: string | null;
  exclude_from_staffing_plan: boolean;
  receive_email_notifications?: boolean;
  central_employee_id?: string | null;
  work_time_model_id?: string | null;
  part_time_model?: string | null;
  order: number;
  is_active: boolean;
}

// ── Workplace ──────────────────────────────────────────────────────────────

export type ConsecutiveDaysMode = 'forbidden' | 'allowed' | 'preferred';

export interface Workplace extends Auditable {
  id: string;
  name: string;
  /** Optional 1–4 character label used by the Mitarbeiterplan matrix. */
  short_name?: string | null;
  category: string;
  color?: string | null;
  active_days?: number[] | null;
  time?: string | null;
  allows_multiple: boolean;
  timeslots_enabled: boolean;
  default_overlap_tolerance_minutes: number;
  /** Share of the Dienst that counts as working time. */
  work_time_percentage: number;
  /** Settled as a lump sum — overrides `work_time_percentage` with 0. */
  flat_rate?: boolean;
  /** Billed individually outside the plan — overrides `work_time_percentage` with 0. */
  individual_billing?: boolean;
  affects_availability: boolean;
  allows_rotation_concurrently?: boolean;
  allows_consecutive_days?: boolean;
  min_staff: number;
  optimal_staff: number;
  service_type?: number | null;
  allows_absence_overlap?: boolean;
  consecutive_days_mode: ConsecutiveDaysMode;
  order: number;
  is_active: boolean;
  auto_off: boolean;
}

// ── Shift ──────────────────────────────────────────────────────────────────

export interface ShiftEntry extends Auditable {
  id: string;
  doctor_id?: string | null;
  date: string;
  position: string;
  section?: string | null;
  timeslot_id?: string | null;
  note?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  break_minutes?: number | null;
  is_free_text: boolean;
  free_text_value?: string | null;
  /** Optional plan marker (emoji) for this employee in this cell. */
  marker?: string | null;
  /**
   * The planner set the chip order of this cell by hand (in-cell drag) instead
   * of following the shift start. Non-null/true disables the chronological
   * sort for the whole cell.
   */
  order_manual?: boolean | number | null;
  /**
   * Mirror mode: this row was materialized from a training rotation
   * (Weiterbildungs-Rotationsplaner). Set by the rotation-mirror sync; the
   * planner can displace it by manual placement or remove it (which records an
   * override so the mirror does not come back).
   */
  rotation_mirror?: boolean | number | null;
  isPreview?: boolean;
  order: number;
  /** Set on central-absence entries imported from Tisoware or other tenants. Absent on local-only entries. */
  source_tenant_id?: string | null;
  /** Internal use only, set on central-absence entries. */
  source_tenant_doctor_id?: string | null;
}

// ── Wish ───────────────────────────────────────────────────────────────────

export type WishType = 'service' | 'avoid_service' | 'no_service' | 'absence' | string;
export type WishPriority = 'low' | 'medium' | 'high';
/**
 * `pending`   – waiting for a planner decision
 * `noted`     – acknowledged for planning, deliberately not decided yet; the
 *               planner wants to keep it in sight but nothing is placed
 * `approved`  – decided positively (a service wish becomes a ShiftEntry)
 * `rejected`  – decided negatively
 * `cancellation_requested` – the employee withdrew an approved wish
 */
export type WishStatus = 'pending' | 'noted' | 'approved' | 'rejected' | 'cancellation_requested';

export interface WishRequest extends Auditable {
  id: string;
  doctor_id: string;
  date: string;
  type: WishType;
  position?: string | null;
  priority: WishPriority;
  reason?: string | null;
  status: WishStatus;
  admin_comment?: string | null;
  range_start?: string | null;
  range_end?: string | null;
  /** Optional custom time window requested by the employee (HH:MM:SS). NULL = standard. */
  requested_time_window_start?: string | null;
  requested_time_window_end?: string | null;
  user_viewed: boolean;
}

// ── Qualification ──────────────────────────────────────────────────────────

export interface Qualification extends Auditable {
  id: string;
  name: string;
  short_label?: string | null;
  description?: string | null;
  color_bg: string;
  color_text: string;
  category: string;
  is_active: boolean;
  order: number;
  requires_certificate?: boolean;
  certificate_validity_months?: number | null;
}

export interface DoctorQualification extends Auditable {
  id: string;
  doctor_id: string;
  qualification_id: string;
  granted_date?: string | null;
  expiry_date?: string | null;
  notes?: string | null;
}

export interface WorkplaceQualification extends Auditable {
  id: string;
  workplace_id: string;
  qualification_id: string;
  is_mandatory: boolean;
  is_excluded: boolean;
}

// ── Team role ──────────────────────────────────────────────────────────────

export interface TeamRole {
  id: string;
  name: string;
  priority: number;
  is_specialist: boolean;
  can_do_foreground_duty: boolean;
  can_do_background_duty: boolean;
  excluded_from_statistics: boolean;
  description?: string | null;
  created_date: string;
  updated_date: string;
}

// ── Workplace timeslot ─────────────────────────────────────────────────────

export interface WorkplaceTimeslot extends Auditable {
  id: string;
  workplace_id: string;
  label: string;
  /**
   * Day set: comma-separated `0`–`6` (Montag–Sonntag) plus `holiday`.
   * `null`/empty = every day including public holidays.
   */
  days?: string | null;
  /** Legacy single weekday (0 = Montag … 6 = Sonntag); read only when `days` is empty. */
  weekday?: number | null;
  start_time: string;
  end_time: string;
  order: number;
  overlap_tolerance_minutes: number;
  spans_midnight: boolean;
}

// ── System setting ─────────────────────────────────────────────────────────

export interface SystemSetting extends Auditable {
  id: string;
  key: string;
  value?: string | null;
}

// ── Schedule block ─────────────────────────────────────────────────────────

export interface ScheduleBlock extends Auditable {
  id: string;
  date: string;
  position: string;
  timeslot_id?: string | null;
  type?: 'block' | 'info';
  reason?: string | null;
}

// ── Schedule note ──────────────────────────────────────────────────────────

export interface ScheduleNote extends Auditable {
  id: string;
  date: string;
  position: string;
  content: string;
}

// ── Staffing plan ──────────────────────────────────────────────────────────

export interface StaffingPlanEntry extends Auditable {
  id: string;
  doctor_id: string;
  year: number;
  month: number;
  value: string;
  status_start_day?: number | null;
  status_end_day?: number | null;
  reason?: string | null;
  note?: string | null;
}

export interface StaffingPlanNote extends Auditable {
  id: string;
  doctor_id: string;
  year: number;
  note: string;
}

// ── Mitarbeiterplan cell note ──────────────────────────────────────────────

/**
 * Free-text note for one employee on one day, shared by the plan views.
 *
 * Deliberately separate from `ShiftEntry` (it is not a Dienst and takes no part
 * in validation or staffing) and from `ScheduleNote` (which is keyed by
 * date + position and has no employee). Keyed by employee + day, not by view.
 */
export interface StaffPlanCellNote extends Auditable {
  id: string;
  doctor_id: string;
  /** ISO day, `yyyy-MM-dd`. */
  date: string;
  content: string;
}

// ── Shift time rule ────────────────────────────────────────────────────────

export interface ShiftTimeRule {
  id: string;
  workplace_id: string;
  work_time_model_id: string;
  start_time: string;
  end_time: string;
  break_minutes: number;
  label?: string | null;
  short_code?: string | null;
  spans_midnight: boolean;
  created_at: string;
  updated_at: string;
}

// ── Work time model ────────────────────────────────────────────────────────

export interface WorkTimeModel {
  id: string;
  name: string;
  hours_per_week: number;
  hours_per_day: number;
  is_default: boolean;
  description?: string | null;
  created_at: string;
  updated_at: string;
}

// ── Color setting ──────────────────────────────────────────────────────────

export interface ColorSetting extends Auditable {
  id: string;
  name: string;
  category: string;
  bg_color?: string | null;
  text_color?: string | null;
}

// ── Training rotation ──────────────────────────────────────────────────────

export interface TrainingRotation extends Auditable {
  id: string;
  doctor_id: string;
  title?: string | null;
  workplace_id?: string | null;
  modality?: string | null;
  start_date: string;
  end_date: string;
  status: string;
  notes?: string | null;
}

// ── Custom holiday ─────────────────────────────────────────────────────────

export interface CustomHoliday extends Auditable {
  id: string;
  date: string;
  name: string;
  state_code?: string | null;
}

// ── Schedule rule ──────────────────────────────────────────────────────────

export interface ScheduleRule extends Auditable {
  id: string;
  name: string;
  rule_type?: string | null;
  rule_config?: unknown;
  is_active: boolean;
}
