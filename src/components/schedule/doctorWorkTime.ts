import type { CentralEmployee } from '@/types';

interface Doctor {
    fte?: number;
    central_employee_id?: string | null;
    part_time_model?: string | null;
    target_weekly_hours?: number | null;
}

interface WorkTimeModel {
    hours_per_week?: number;
    hours_per_day?: number;
}

/**
 * The two central-employee fields the weekly-hours rule reads. Narrow on purpose
 * so callers that only have a partial employee record (e.g. the read-only
 * personal-data view) can reuse {@link resolveDoctorTargetWeeklyHours} instead of
 * re-implementing the FTE rule and drifting from the planner.
 */
export type WeeklyHoursSource = Pick<CentralEmployee, 'target_hours_per_week' | 'model_hours_per_week'>;

const DEFAULT_FULLTIME_HOURS = 38.5;
const DEFAULT_FULLTIME_DAILY_HOURS = 7.7;

function parsePositiveNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function scaleByFte(hours: number | null, doctor: Doctor | null | undefined): number | null {
  if (hours === null) return null;
  const parsedHours = parsePositiveNumber(hours);
  if (parsedHours === null) {
    return null;
  }

  const doctorFte = parsePositiveNumber(doctor?.fte);
  if (doctorFte === null) {
    return parsedHours;
  }

  return Math.round(parsedHours * doctorFte * 10) / 10;
}

export function isFullDaysOffModel(doctor: Doctor | null | undefined): boolean {
  return Boolean(doctor) && doctor!.part_time_model === 'full_days_off';
}

/**
 * True when the employee actually works part-time (FTE < 1.0).
 *
 * The part-time work models ("täglich reduziert" / "volle Tage mit freien
 * Tagen") only apply to part-time employees. For full-time staff the daily
 * target must not shorten or extend a Dienst — e.g. the default 38.5 h target
 * (7.7 h/day) is slightly below an 8 h Dienst and must stay irrelevant.
 */
export function isPartTimeDoctor(doctor: Doctor | null | undefined): boolean {
  const fte = parsePositiveNumber(doctor?.fte);
  return fte !== null && fte < 1;
}

export function resolveDoctorTargetWeeklyHours(
    doctor: Doctor | null | undefined,
    workTimeModel: WorkTimeModel | null = null,
    centralEmployee: WeeklyHoursSource | null = null,
): number {
  const isCentralLinked = Boolean(doctor?.central_employee_id);
  const localWeeklyHours = parsePositiveNumber(doctor?.target_weekly_hours);
  if (localWeeklyHours !== null && !isCentralLinked) {
    return localWeeklyHours;
  }

  const centralWeeklyHours = parsePositiveNumber(centralEmployee?.target_hours_per_week);
  if (centralWeeklyHours !== null) {
    return scaleByFte(centralWeeklyHours, doctor) ?? centralWeeklyHours;
  }

  if (localWeeklyHours !== null) {
    return scaleByFte(localWeeklyHours, doctor) ?? localWeeklyHours;
  }

  const modelWeeklyHours = parsePositiveNumber(workTimeModel?.hours_per_week);
  if (modelWeeklyHours !== null) {
    return scaleByFte(modelWeeklyHours, doctor) ?? modelWeeklyHours;
  }

  const centralModelWeeklyHours = parsePositiveNumber(centralEmployee?.model_hours_per_week);
  if (centralModelWeeklyHours !== null) {
    return scaleByFte(centralModelWeeklyHours, doctor) ?? centralModelWeeklyHours;
  }

  return scaleByFte(DEFAULT_FULLTIME_HOURS, doctor) ?? DEFAULT_FULLTIME_HOURS;
}

export function resolveDoctorTargetHoursForWeekdays(
    doctor: Doctor | null | undefined,
    weekdayCount: number,
    workTimeModel: WorkTimeModel | null = null,
    centralEmployee: CentralEmployee | null = null,
): number {
  const safeWeekdayCount = Math.max(0, Math.round(Number(weekdayCount) || 0));
  if (safeWeekdayCount === 0) {
    return 0;
  }

  const weeklyTargetHours = resolveDoctorTargetWeeklyHours(doctor, workTimeModel, centralEmployee);
  return Math.round(((weeklyTargetHours / 5) * safeWeekdayCount) * 10) / 10;
}

export function resolveDoctorTargetDailyHours(
    doctor: Doctor | null | undefined,
    workTimeModel: WorkTimeModel | null = null,
    centralEmployee: CentralEmployee | null = null,
): number {
  // Im Modell "volle Tage mit freien Tagen" wird an Arbeitstagen die volle
  // Tagesstundenzahl angesetzt – die FTE-Reduktion erfolgt über freie Tage,
  // nicht über kürzere Schichten.
  if (isFullDaysOffModel(doctor)) {
    const isCentralLinked = Boolean(doctor?.central_employee_id);
    const localWeeklyHours = parsePositiveNumber(doctor?.target_weekly_hours);
    if (localWeeklyHours !== null && !isCentralLinked) {
      return localWeeklyHours / 5;
    }

    const centralWeeklyHours = parsePositiveNumber(centralEmployee?.target_hours_per_week);
    if (centralWeeklyHours !== null) {
      return centralWeeklyHours / 5;
    }

    if (localWeeklyHours !== null) {
      return localWeeklyHours / 5;
    }

    const modelDailyHours = parsePositiveNumber(workTimeModel?.hours_per_day);
    if (modelDailyHours !== null) {
      return modelDailyHours;
    }

    const modelWeeklyHours = parsePositiveNumber(workTimeModel?.hours_per_week);
    if (modelWeeklyHours !== null) {
      return modelWeeklyHours / 5;
    }

    const centralModelWeeklyHours = parsePositiveNumber(centralEmployee?.model_hours_per_week);
    if (centralModelWeeklyHours !== null) {
      return centralModelWeeklyHours / 5;
    }

    return DEFAULT_FULLTIME_DAILY_HOURS;
  }

  const isCentralLinked = Boolean(doctor?.central_employee_id);
  const localWeeklyHours = parsePositiveNumber(doctor?.target_weekly_hours);
  if (localWeeklyHours !== null && !isCentralLinked) {
    return localWeeklyHours / 5;
  }

  const centralWeeklyHours = parsePositiveNumber(centralEmployee?.target_hours_per_week);
  if (centralWeeklyHours !== null) {
    return scaleByFte(centralWeeklyHours / 5, doctor) ?? centralWeeklyHours / 5;
  }

  if (localWeeklyHours !== null) {
    return scaleByFte(localWeeklyHours / 5, doctor) ?? localWeeklyHours / 5;
  }

  const modelDailyHours = parsePositiveNumber(workTimeModel?.hours_per_day);
  if (modelDailyHours !== null) {
    return scaleByFte(modelDailyHours, doctor) ?? modelDailyHours;
  }

  const modelWeeklyHours = parsePositiveNumber(workTimeModel?.hours_per_week);
  if (modelWeeklyHours !== null) {
    return scaleByFte(modelWeeklyHours / 5, doctor) ?? modelWeeklyHours / 5;
  }

  const centralModelWeeklyHours = parsePositiveNumber(centralEmployee?.model_hours_per_week);
  if (centralModelWeeklyHours !== null) {
    return scaleByFte(centralModelWeeklyHours / 5, doctor) ?? centralModelWeeklyHours / 5;
  }

  return scaleByFte(DEFAULT_FULLTIME_DAILY_HOURS, doctor) ?? DEFAULT_FULLTIME_DAILY_HOURS;
}

/**
 * Anzahl fester Arbeitstage pro Woche für ein FTE < 1.0.
 * Beispiel: 0.8 → 4 Tage, 0.6 → 3 Tage, 0.2 → 1 Tag.
 * Bei FTE >= 1.0 wird 5 zurückgegeben (volle Woche).
 */
export function getPartTimeWorkDaysPerWeek(doctor: Doctor | null | undefined): number {
  const fte = parsePositiveNumber(doctor?.fte);
  if (fte === null || fte >= 1) return 5;
  return Math.max(0, Math.min(5, Math.round(fte * 5)));
}
