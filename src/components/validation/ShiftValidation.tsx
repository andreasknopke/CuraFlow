import { format, addDays, isWeekend, parseISO } from 'date-fns';
import type { Doctor, ShiftEntry, Workplace, WishRequest, SystemSetting, StaffingPlanEntry, WorkplaceTimeslot, WorkplaceQualification } from '@/types';
import { timeslotsOverlap, createFullDayTimeslot } from '@/utils/timeslotUtils';
import type { TimeslotLike } from '@/utils/timeslotUtils';
import { getAutoFreiDate } from '@/utils/autoFrei';
import { categoryAllowsMultiple, getWorkplaceCategoriesFromSettings, workplaceAllowsMultiple } from '@/utils/workplaceCategoryUtils';
import { computeVacationBalance } from '@/components/vacation/vacationBalance';
import { RULES } from './rules';
import type { RuleContext, RuleViolation } from './rules';
import { isUnavailableShiftPosition } from '@/utils/shiftPositionUtils';
import {
    parseAbsenceBlockingRules,
    parseServiceLimits,
    parseStaffingMinimums,
} from './placement/placementSettings';

// ── Types ──────────────────────────────────────────────────────────────────

/**
 * A qualified colleague is already assigned to the same workplace/day, so an
 * otherwise-unqualified placement is allowed under training mode. The override
 * dialog names this colleague so the user confirms the supervision explicitly.
 */
export interface SupervisorOverride {
    supervisorDoctorId: string;
    supervisorName?: string;
}

/**
 * A blocking "Nicht verfügbar" absence on the target day that the user may
 * remove to proceed with the placement.
 */
export interface RemovableAbsence {
    shiftId: string;
    position: string;
}

/**
 * Structured result of a placement validation.
 *
 * `violations` is the authoritative, machine-readable verdict (ruleId + shiftIds).
 * `blockers`/`warnings` are derived string views kept for the override dialog and
 * existing call sites — they are computed from `violations`, never authored separately.
 * `supervisorOverride`/`removableAbsence` are decision facets so call sites no longer
 * parse German message text or re-derive the blocking shift themselves.
 */
export interface ValidationResult {
    canProceed: boolean;
    violations: RuleViolation[];
    supervisorOverride?: SupervisorOverride;
    removableAbsence?: RemovableAbsence;
    blockers: string[];
    warnings: string[];
}

interface CheckResult {
    blocker?: string;
    warning?: string;
}

export interface SharedShift {
    employee_id: string;
    date: string;
    workplace_name?: string;
    workplace_category?: string;
    affects_availability?: boolean;
    allows_rotation_concurrently?: boolean;
}

interface ShiftValidatorOptions {
    doctors?: Doctor[];
    shifts?: ShiftEntry[];
    workplaces?: Workplace[];
    wishes?: WishRequest[];
    systemSettings?: SystemSetting[];
    staffingEntries?: StaffingPlanEntry[];
    specialistRoles?: string[];
    timeslots?: WorkplaceTimeslot[];
    qualificationMap?: Record<string, { id: string; name: string }>;
    getDoctorQualIds?: (doctorId: string) => string[];
    wpQualsByWorkplace?: Record<string, WorkplaceQualification[]>;
    sharedShifts?: SharedShift[];
    getPublicHolidayDatesForYear?: (year: number) => string[] | null;
    employeeRelationships?: Map<string, string[]>;
}

// Hilfsfunktion für Fehlermeldungen
function formatTimeRange(slot: TimeslotLike | null | undefined): string {
    if (!slot) return '';
    const start = slot.start_time?.substring(0, 5) || '00:00';
    const end = slot.end_time?.substring(0, 5) || '23:59';
    return `${start}-${end}`;
}

// Standard Facharzt-Rollen (Fallback wenn nicht aus DB geladen)
export const DEFAULT_SPECIALIST_ROLES: string[] = ["Chefarzt", "Oberarzt", "Facharzt"];
export const DEFAULT_ASSISTANT_ROLES: string[] = ["Assistenzarzt"];

/**
 * Zentrale Validierungsschicht für alle ShiftEntry-Operationen
 * Wird von ScheduleBoard, ServiceStaffing und Wish-Genehmigung verwendet
 */

export class ShiftValidator {
    doctors: Doctor[];
    shifts: ShiftEntry[];
    sharedShifts: SharedShift[];
    workplaces: Workplace[];
    wishes: WishRequest[];
    systemSettings: SystemSetting[];
    staffingEntries: StaffingPlanEntry[];
    specialistRoles: string[];
    assistantRoles: string[];
    timeslots: WorkplaceTimeslot[];
    qualificationMap: Record<string, { id: string; name: string }>;
    getDoctorQualIds: (doctorId: string) => string[];
    wpQualsByWorkplace: Record<string, WorkplaceQualification[]>;
    getPublicHolidayDatesForYear: (year: number) => string[] | null;
    employeeRelationships: Map<string, string[]>;

    private _customCategories: ReturnType<typeof getWorkplaceCategoriesFromSettings>;
    absenceBlockingRules: Record<string, boolean>;
    limits: { foreground: number; background: number; weekend: number };
    staffingMinimums: Array<{ qualificationId: string; qualificationName?: string; min: number }>;

    constructor(options: ShiftValidatorOptions) {
        const {
            doctors, shifts, workplaces, wishes, systemSettings, staffingEntries,
            specialistRoles, timeslots, qualificationMap, getDoctorQualIds,
            wpQualsByWorkplace, sharedShifts, getPublicHolidayDatesForYear,
            employeeRelationships
        } = options;

        this.doctors = doctors || [];
        this.shifts = shifts || [];
        this.sharedShifts = sharedShifts || [];
        this.workplaces = workplaces || [];
        this.wishes = wishes || [];
        this.systemSettings = systemSettings || [];
        this.staffingEntries = staffingEntries || [];
        // Dynamische Facharzt-Rollen aus DB, mit Fallback
        this.specialistRoles = specialistRoles || DEFAULT_SPECIALIST_ROLES;
        this.assistantRoles = DEFAULT_ASSISTANT_ROLES;
        // Timeslots für Überlappungsprüfung
        this.timeslots = timeslots || [];
        // Qualifikationsdaten
        this.qualificationMap = qualificationMap || {};
        this.getDoctorQualIds = getDoctorQualIds || (() => []);
        this.wpQualsByWorkplace = wpQualsByWorkplace || {};
        // Optional holiday hook for vacation-overshoot rule
        this.getPublicHolidayDatesForYear = getPublicHolidayDatesForYear || (() => null);
        // Mitarbeiterbeziehungen mit Dienstkonflikt (employee_id → [related_employee_id, ...])
        this.employeeRelationships = employeeRelationships || new Map();

        // Custom-Kategorien parsen für Mehrfachbesetzungs-Prüfung
        this._customCategories = getWorkplaceCategoriesFromSettings(this.systemSettings);

        // Parse settings
        this.absenceBlockingRules = this._parseAbsenceRules();
        this.limits = this._parseLimits();
        this.staffingMinimums = this._parseStaffingMinimums();
    }

    /**
     * Prüft ob eine Kategorie Mehrfachbesetzung erlaubt
     */
    _categoryAllowsMultiple(categoryName: string): boolean {
        return categoryAllowsMultiple(categoryName, this._customCategories);
    }

    /**
     * Prüft ob ein Arbeitsplatz Mehrfachbesetzung erlaubt.
     * Nutzt workplace.allows_multiple wenn gesetzt, sonst Kategorie-Default.
     */
    _workplaceAllowsMultiple(workplace: Workplace): boolean {
        return workplaceAllowsMultiple(workplace, this._customCategories);
    }

    _parseAbsenceRules(): Record<string, boolean> {
        return parseAbsenceBlockingRules(this.systemSettings);
    }

    _parseLimits(): { foreground: number; background: number; weekend: number } {
        return parseServiceLimits(this.systemSettings);
    }

    _parseStaffingMinimums(): Array<{ qualificationId: string; qualificationName?: string; min: number }> {
        return parseStaffingMinimums(this.systemSettings, this.qualificationMap);
    }

    _getDoctorFte(doctorId: string, date: Date): number {
        const year = date.getFullYear();
        const month = date.getMonth() + 1;
        
        const entry = this.staffingEntries.find(e => 
            e.doctor_id === doctorId && e.year === year && e.month === month
        );

        if (entry) {
            const val = String(entry.value).replace(',', '.');
            const num = parseFloat(val);
            if (isNaN(num)) return 0;
            return num;
        }

        const doctor = this.doctors.find(d => d.id === doctorId);
        return doctor?.fte ?? 1.0;
    }

    /**
     * Hauptvalidierungsmethode — iteriert über alle registrierten Regeln.
     * Neue Regeln im RULES-Array werden automatisch berücksichtigt.
     *
     * @param options.ruleProfile Optional map ruleId → enabled. When provided,
     *   only rules explicitly enabled in the profile run. Used by reduced
     *   consumers (e.g. the auto-fill engine) that intentionally apply a subset
     *   of the full rule set. Undefined = run every registered rule.
     */
    validate(doctorId: string, dateStr: string, position: string, options: { excludeShiftId?: string | null; silent?: boolean; skipLimits?: boolean; timeslotId?: string | null; ruleProfile?: Record<string, boolean> } = {}): ValidationResult {
        const { 
            excludeShiftId = null,
            skipLimits = false,
            timeslotId = null,
            ruleProfile,
        } = options;

        const doctor = this.doctors.find(d => d.id === doctorId);
        if (!doctor) {
            const missing: RuleViolation = {
                ruleId: 'doctor_not_found',
                severity: 'blocker',
                message: 'Person nicht gefunden',
                shiftIds: [],
            };
            return {
                canProceed: false,
                violations: [missing],
                blockers: [missing.message],
                warnings: [],
            };
        }

        // Build the rule context once
        const ctx: RuleContext = {
            doctorId,
            dateStr,
            position,
            excludeShiftId,
            timeslotId,
            skipLimits,
            validator: this,
        };

        // Iterate over all registered rules in order, collecting structured violations
        const violations: RuleViolation[] = [];
        for (const rule of RULES) {
            if (ruleProfile && !ruleProfile[rule.id]) continue;
            if (!rule.applies(ctx)) continue;

            const ruleViolations = rule.check(ctx);
            if (!ruleViolations || ruleViolations.length === 0) continue;
            violations.push(...ruleViolations);
        }

        const blockers = violations.filter(v => v.severity === 'blocker').map(v => v.message);
        const warnings = violations.filter(v => v.severity === 'warning').map(v => v.message);

        return {
            canProceed: blockers.length === 0,
            violations,
            blockers,
            warnings,
            supervisorOverride: this._deriveSupervisorOverride(violations, doctorId, dateStr, position, excludeShiftId),
            removableAbsence: this._deriveRemovableAbsence(blockers.length, doctorId, dateStr, excludeShiftId),
        };
    }

    /**
     * When a mandatory-qualification blocker is present but a qualified colleague
     * is already assigned to the same workplace/day, training mode allows the
     * placement under supervision. Names that colleague so the override dialog can
     * ask for explicit confirmation — replacing the old inline re-derivation in
     * ScheduleBoard that parsed the German blocker text.
     */
    private _deriveSupervisorOverride(
        violations: RuleViolation[],
        doctorId: string,
        dateStr: string,
        position: string,
        excludeShiftId: string | null,
    ): SupervisorOverride | undefined {
        const hasQualBlocker = violations.some(
            v => v.ruleId === 'qualification_requirements' && v.severity === 'blocker',
        );
        if (!hasQualBlocker || !dateStr) return undefined;

        const workplace = this.workplaces.find(w => w.name === position);
        if (!workplace) return undefined;
        const wpQuals = this.wpQualsByWorkplace[workplace.id] || [];
        const mandatoryQualIds = wpQuals
            .filter(wq => wq.is_mandatory && !wq.is_excluded)
            .map(wq => wq.qualification_id);
        if (mandatoryQualIds.length === 0) return undefined;

        const supervisorShift = this.shifts.find(s =>
            s.position === position &&
            s.date === dateStr &&
            s.doctor_id !== doctorId &&
            s.id !== excludeShiftId &&
            mandatoryQualIds.every(qid => this.getDoctorQualIds(s.doctor_id || '').includes(qid)),
        );
        if (!supervisorShift) return undefined;

        const supervisorName = this.doctors.find(d => d.id === supervisorShift.doctor_id)?.name;
        return { supervisorDoctorId: supervisorShift.doctor_id || '', supervisorName };
    }

    /**
     * When placement is blocked and the doctor has a "Nicht verfügbar" absence on
     * the target day, surface that shift so the override dialog can offer to remove
     * it — replacing the old inline `currentWeekShifts.find(isUnavailableShiftPosition)`
     * lookups in ScheduleBoard and useDragHandlers.
     */
    private _deriveRemovableAbsence(
        blockerCount: number,
        doctorId: string,
        dateStr: string,
        excludeShiftId: string | null,
    ): RemovableAbsence | undefined {
        if (blockerCount === 0) return undefined;
        const unavailableShift = this.shifts.find(s =>
            s.doctor_id === doctorId &&
            String(s.date).slice(0, 10) === dateStr &&
            s.id !== excludeShiftId &&
            isUnavailableShiftPosition(s.position),
        );
        if (!unavailableShift) return undefined;
        return { shiftId: unavailableShift.id, position: unavailableShift.position };
    }

    /**
     * Prüft ob ein Arbeitsplatz Timeslots aktiviert hat
     */
    _workplaceHasTimeslots(position: string): boolean {
        const workplace = this.workplaces.find(w => w.name === position);
        return workplace?.timeslots_enabled === true;
    }

    /**
     * Prüft, ob das Eintragen eines weiteren "Urlaub"-Shifts das
     * Jahreskontingent des Mitarbeiters überschreiten würde.
     *
     * - Nur aktiv für position === 'Urlaub'.
     * - Verwendet denselben Pure-Helper wie das DoctorYearView-Resturlaub-Widget
     *   und das Master-Backend, damit Tenant- und Master-Sicht niemals
     *   auseinanderlaufen.
     * - Wenn die bereits vorhandene Schicht am Tag ein Duplikat ist
     *   (excludeShiftId), zählt `candidateDate` sie nicht doppelt.
     * - Feiertage werden über den optionalen `getPublicHolidayDatesForYear`
     *   bezogen. Ohne diesen Hook werden Wochenenden + Feiertage ignoriert
     *   und alle "Urlaub"-Tage gezählt — strenger als mit Hook, aber nie
     *   falsch-negativ (kein stilles Übersehen).
     */
    _checkVacationOvershoot(doctorId: string, dateStr: string, excludeShiftId: string | null): CheckResult {
        const doctor = this.doctors.find(d => d.id === doctorId);
        if (!doctor) return {};

        const year = Number(String(dateStr).slice(0, 4));
        const holidays = this.getPublicHolidayDatesForYear(year) || null;

        // Filter to the doctor's existing Urlaub shifts, excluding the one
        // currently being edited (so updates don't count the row twice).
        const existingUrlaub = this.shifts.filter((s) =>
            s.doctor_id === doctorId
            && s.position === 'Urlaub'
            && s.id !== excludeShiftId
        );

        const balance = computeVacationBalance({
            shifts: existingUrlaub,
            year,
            annualVacationDays: (doctor as Doctor & { vacation_days?: number }).vacation_days,
            publicHolidayDates: holidays,
            candidateDate: dateStr,
            // Past/today rows count only when Tisoware-confirmed, so the
            // validation agrees with the balance box / calendar display.
            tisowareConfirmedOnly: true,
        });

        if (!balance.overshoot) return {};

        const days = Math.abs(balance.remaining);
        return {
            warning: `Urlaubskontingent überschritten: ${days} Tag${days === 1 ? '' : 'e'} über dem Jahresanspruch (${balance.total} Tage).`,
        };
    }

    /**
     * Prüft ob ein Mitarbeiter in überlappenden Zeitfenstern eingeteilt ist
     */
    _checkTimeslotOverlaps(doctorId: string, dateStr: string, newPosition: string, newTimeslotId: string | null, excludeShiftId: string | null): CheckResult {
        // Alle ShiftEntries des Mitarbeiters am Tag laden
        const doctorShifts = this.shifts.filter(s => 
            s.doctor_id === doctorId && 
            s.date === dateStr &&
            s.id !== excludeShiftId
        );

        if (doctorShifts.length === 0) {
            return {}; // Keine anderen Schichten an diesem Tag
        }

        // Neues Timeslot laden
        const newTimeslot = newTimeslotId 
            ? this.timeslots.find(t => t.id === newTimeslotId)
            : null;

        // Wenn kein Timeslot angegeben und Position hat keine Timeslots, ist es ganztägig
        const newWorkplace = this.workplaces.find(w => w.name === newPosition);
        const newEffectiveSlot = newTimeslot || 
            (newWorkplace?.timeslots_enabled ? null : createFullDayTimeslot());

        if (!newEffectiveSlot) {
            // Timeslot-Position ohne konkreten Timeslot - das ist ein Problem
            return { warning: 'Bitte wählen Sie ein Zeitfenster aus.' };
        }

        // Toleranz ermitteln
        const tolerance = newTimeslot?.overlap_tolerance_minutes || 
            newWorkplace?.default_overlap_tolerance_minutes || 0;

        // Prüfe gegen alle anderen Schichten des Mitarbeiters
        for (const existingShift of doctorShifts) {
            const existingTimeslot = existingShift.timeslot_id
                ? this.timeslots.find(t => t.id === existingShift.timeslot_id)
                : null;

            const existingWorkplace = this.workplaces.find(w => w.name === existingShift.position);
            const existingEffectiveSlot = existingTimeslot || 
                (existingWorkplace?.timeslots_enabled ? null : createFullDayTimeslot());

            if (!existingEffectiveSlot) {
                continue; // Existierender Eintrag hat keinen gültigen Slot
            }

            // Überlappung prüfen
            if (timeslotsOverlap(newEffectiveSlot, existingEffectiveSlot, tolerance)) {
                const existingLabel = existingTimeslot?.label || existingShift.position;
                const newLabel = newTimeslot?.label || newPosition;
                return { 
                    blocker: `Zeitkonflikt: "${existingLabel}" überlappt mit "${newLabel}" um ${formatTimeRange(existingEffectiveSlot)}.`
                };
            }
        }

        return {};
    }

    _checkAbsenceConflicts(doctorId: string, dateStr: string, newPosition: string, excludeShiftId: string | null): CheckResult {
        const newWorkplace = this.workplaces.find(w => w.name === newPosition);
        if (newWorkplace?.allows_absence_overlap === true) {
            return {};
        }

        const doctorShifts = this.shifts.filter(s => 
            s.doctor_id === doctorId && 
            s.date === dateStr &&
            s.id !== excludeShiftId
        );

        for (const shift of doctorShifts) {
            const isBlocking = this.absenceBlockingRules[shift.position];
            
            if (typeof isBlocking === 'boolean') {
                if (isBlocking) {
                    return { blocker: `Mitarbeiter ist bereits als "${shift.position}" eingetragen (blockiert).` };
                } else {
                    return { warning: `Konflikt: Mitarbeiter ist "${shift.position}".` };
                }
            }
        }

        return {};
    }

    _getDoctorSharedShifts(doctorId: string, dateStr: string): SharedShift[] {
        const doctor = this.doctors.find((entry) => entry.id === doctorId);
        const centralEmployeeId = doctor?.central_employee_id;
        if (!centralEmployeeId) {
            return [];
        }

        return this.sharedShifts.filter((shift) =>
            String(shift.employee_id) === String(centralEmployeeId)
            && String(shift.date).slice(0, 10) === dateStr
        );
    }

    _checkServiceRotationConflicts(doctorId: string, dateStr: string, newPosition: string, excludeShiftId: string | null): CheckResult {
        const doctorShifts = this.shifts.filter(s => 
            s.doctor_id === doctorId && 
            s.date === dateStr &&
            s.id !== excludeShiftId
        );
        const doctorSharedShifts = this._getDoctorSharedShifts(doctorId, dateStr);

        // Check if new position is a non-availability-affecting workplace
        const newWorkplace = this.workplaces.find(w => w.name === newPosition);
        
        // If the NEW position doesn't affect availability, only check for absences (handled elsewhere)
        // Skip rotation/service conflict checks
        if (newWorkplace?.affects_availability === false) {
            return {};
        }

        const isAvailabilityBlockingNonService = (workplace: Workplace | undefined): boolean => (
            !!workplace
            && workplace.category !== 'Dienste'
            && workplace.affects_availability !== false
        );

        const rotationPositions = this.workplaces.filter(w => w.category === 'Rotationen').map(w => w.name);
        const exclusiveServices = this.workplaces
            .filter(w => w.category === 'Dienste' && (w as Workplace & { allows_rotation_concurrently?: boolean }).allows_rotation_concurrently === false)
            .map(w => w.name);

        const isNewRotation = rotationPositions.includes(newPosition);
        const isNewAvailabilityBlockingNonService = isAvailabilityBlockingNonService(newWorkplace);
        const newServiceWorkplace = this.workplaces.find(w => w.name === newPosition && w.category === 'Dienste');
        const isNewService = !!newServiceWorkplace;

        // Neuer availability-relevanter Nicht-Dienst-Bereich + existierender exklusiver Dienst
        if (isNewAvailabilityBlockingNonService) {
            const conflict = doctorShifts.find(s => exclusiveServices.includes(s.position));
            if (conflict) {
                return {
                    blocker: isNewRotation
                        ? `Konflikt: "${conflict.position}" blockiert Rotation.`
                        : `Konflikt: "${conflict.position}" blockiert diesen Bereich.`
                };
            }

            const sharedConflict = doctorSharedShifts.find((shift) =>
                shift.workplace_category === 'Dienste'
                && shift.affects_availability !== false
                && shift.allows_rotation_concurrently === false
            );
            if (sharedConflict) {
                return {
                    blocker: isNewRotation
                        ? `Konflikt: "${sharedConflict.workplace_name}" blockiert Rotation.`
                        : `Konflikt: "${sharedConflict.workplace_name}" blockiert diesen Bereich.`
                };
            }
        }

        // Neuer exklusiver Dienst + existierender availability-relevanter Nicht-Dienst-Bereich
        if (isNewService && (newServiceWorkplace as Workplace & { allows_rotation_concurrently?: boolean }).allows_rotation_concurrently === false) {
            const conflict = doctorShifts.find(s => {
                const existingWorkplace = this.workplaces.find(w => w.name === s.position);
                return isAvailabilityBlockingNonService(existingWorkplace);
            });
            if (conflict) {
                const existingWorkplace = this.workplaces.find(w => w.name === conflict.position);
                return {
                    blocker: existingWorkplace?.category === 'Rotationen'
                        ? `Mitarbeiter ist bereits in Rotation "${conflict.position}" eingetragen.`
                        : `Konflikt: Bereich "${conflict.position}" ist nicht mit diesem Dienst kombinierbar.`
                };
            }
        }

        return {};
    }

    _checkConsecutiveDays(doctorId: string, dateStr: string, newPosition: string, excludeShiftId: string | null): CheckResult {
        // Check if this position allows consecutive days (from workplace config)
        const workplace = this.workplaces.find(w => w.name === newPosition);
        
        // Only apply consecutive days check for "Dienste" category
        // Rotations, Demos, and other categories should not have this restriction
        if (!workplace || workplace.category !== 'Dienste') {
            return {};
        }
        
        // Determine consecutive mode: 'forbidden' | 'allowed' | 'preferred'
        // Backward compat: old boolean false → 'forbidden', true/undefined → 'allowed'
        const mode = workplace.consecutive_days_mode
            || ((workplace as Workplace & { allows_consecutive_days?: boolean }).allows_consecutive_days === false ? 'forbidden' : 'allowed');
        
        // Only block if mode is 'forbidden'
        if (mode !== 'forbidden') {
            return {};
        }

        const currentDate = new Date(dateStr);
        const prevDateStr = format(addDays(currentDate, -1), 'yyyy-MM-dd');
        const nextDateStr = format(addDays(currentDate, 1), 'yyyy-MM-dd');

        const hasConsecutive = this.shifts.some(s => 
            s.doctor_id === doctorId && 
            s.position === newPosition && 
            s.id !== excludeShiftId &&
            (s.date === prevDateStr || s.date === nextDateStr)
        );

        if (hasConsecutive) {
            return { blocker: `"${newPosition}" ist nicht an aufeinanderfolgenden Tagen erlaubt.` };
        }

        return {};
    }

    _checkServiceLimits(doctorId: string, dateStr: string, newPosition: string, excludeShiftId: string | null): CheckResult {
        const workplace = this.workplaces.find(w => w.name === newPosition);
        if (!workplace || workplace.category !== 'Dienste') return {};

        // Get all service workplaces to identify foreground/background by service_type
        const serviceWorkplaces = this.workplaces.filter(w => w.category === 'Dienste');
        const sortedServices = [...serviceWorkplaces].sort((a, b) => (a.order || 0) - (b.order || 0));
        
        // Build sets of position names by service_type
        const foregroundPositions = new Set(serviceWorkplaces.filter(w => w.service_type === 1).map(w => w.name));
        const backgroundPositions = new Set(serviceWorkplaces.filter(w => w.service_type === 2).map(w => w.name));
        
        // Legacy fallback: if no service_type set, use old convention
        if (foregroundPositions.size === 0 && backgroundPositions.size === 0 && sortedServices.length > 0) {
            foregroundPositions.add(sortedServices[0].name);
            sortedServices.slice(1).forEach(w => backgroundPositions.add(w.name));
        }

        const date = new Date(dateStr);
        const isFG = foregroundPositions.has(newPosition);
        const isBG = backgroundPositions.has(newPosition);
        const isWknd = isWeekend(date) && isFG;

        let countFG = 0, countBG = 0, countWknd = 0;
        const monthStr = format(date, 'yyyy-MM');

        this.shifts.forEach(s => {
            if (s.doctor_id !== doctorId) return;
            if (!s.date.startsWith(monthStr)) return;
            if (s.id === excludeShiftId) return;

            if (foregroundPositions.has(s.position)) {
                countFG++;
                const sDate = parseISO(s.date);
                if (isWeekend(sDate)) countWknd++;
            }
            if (backgroundPositions.has(s.position)) countBG++;
        });

        if (isFG) countFG++;
        if (isBG) countBG++;
        if (isWknd) countWknd++;

        const fte = this._getDoctorFte(doctorId, date);
        const adjFG = Math.round(this.limits.foreground * fte);
        const adjBG = Math.round(this.limits.background * fte);

        const warnings: string[] = [];
        if (isFG && countFG > adjFG) warnings.push(`${countFG}. Bereitschaftsdienst (Limit: ${adjFG})`);
        if (isBG && countBG > adjBG) warnings.push(`${countBG}. Rufbereitschaftsdienst (Limit: ${adjBG})`);
        if (isWknd && countWknd > this.limits.weekend) warnings.push(`${countWknd}. Wochenenddienst (Limit: ${this.limits.weekend})`);

        if (warnings.length > 0) {
            return { warning: `Dienstlimit überschritten: ${warnings.join(', ')}` };
        }

        return {};
    }

    _checkStaffingMinimums(doctorId: string, dateStr: string, excludeShiftId: string | null): CheckResult {
        const doctor = this.doctors.find(d => d.id === doctorId);
        if (!doctor) return {};
        if (!this.staffingMinimums || this.staffingMinimums.length === 0) return {};

        const ABSENCE_POSITIONS = ["Frei", "Krank", "Urlaub", "Schichturlaub", "Dienstreise", "Nicht verfügbar"];

        // Zähle aktuelle Abwesenheiten (ohne diese neue)
        const absentOnDate = this.shifts.filter(s => 
            s.date === dateStr && 
            ABSENCE_POSITIONS.includes(s.position) &&
            s.id !== excludeShiftId
        ).map(s => s.doctor_id || '');

        // Füge den neuen Abwesenden hinzu
        const allAbsent = new Set([...absentOnDate, doctorId]);

        const warnings: string[] = [];

        this.staffingMinimums.forEach(threshold => {
            const qId = threshold.qualificationId;
            const qualName = threshold.qualificationName || this.qualificationMap[qId]?.name || qId;
            const minCount = threshold.min;

            // Ärzte mit dieser Qualifikation
            const docsWithQual = this.doctors.filter(d => {
                const qualIds = this.getDoctorQualIds(d.id);
                return qualIds.includes(qId);
            });

            const total = docsWithQual.length;
            const absent = docsWithQual.filter(d => allAbsent.has(d.id)).length;
            const present = total - absent;

            if (present < minCount) {
                warnings.push(`Nur ${present} ${qualName} anwesend (Min: ${minCount})`);
            }
        });

        if (warnings.length > 0) {
            return { warning: `Mindestbesetzung unterschritten: ${warnings.join(', ')}` };
        }

        return {};
    }

    /**
     * Prüft ob Auto-Frei am direkten Folgetag erstellt werden soll.
     * Samstage, Sonntage und Feiertage lösen kein verschobenes Auto-Frei aus.
     * @returns {string|null} - Datum für Auto-Frei oder null
     */
    shouldCreateAutoFrei(position: string, dateStr: string, isPublicHoliday?: (date: Date) => unknown): string | null {
        const workplace = this.workplaces.find(w => w.name === position);
        if (!(workplace as Workplace & { auto_off?: boolean }).auto_off) return null;

        // Pass the holiday callback through unchanged. Wrapping it (e.g.
        // `() => isPublicHoliday`) makes getAutoFreiDate treat every day as a
        // holiday because the resolved value is a function (truthy) — auto-frei
        // silently stops (regression 2026-08).
        return getAutoFreiDate(dateStr, isPublicHoliday);
    }

    /**
     * Findet Auto-Frei-Einträge die gelöscht werden sollten wenn ein Dienst entfernt wird
     * @returns {object|null} - Der zu löschende Shift oder null
     */
    findAutoFreiToCleanup(doctorId: string, dateStr: string, position: string): ShiftEntry | null {
        const workplace = this.workplaces.find(w => w.name === position);
        if (!(workplace as Workplace & { auto_off?: boolean }).auto_off) return null;

        const nextDay = addDays(parseISO(dateStr), 1);
        const nextDayStr = format(nextDay, 'yyyy-MM-dd');

        const autoFreiShift = this.shifts.find(s => 
            s.date === nextDayStr && 
            s.doctor_id === doctorId && 
            s.position === 'Frei' &&
            (s.note?.includes('Autom.') || s.note?.includes('Freizeitausgleich'))
        );

        return autoFreiShift || null;
    }

    /**
     * Prüft ob eine Position Auto-Off auslöst
     */
    isAutoOffPosition(position: string): boolean {
        const workplace = this.workplaces.find(w => w.name === position);
        return workplace ? !!(workplace as Workplace & { auto_off?: boolean }).auto_off : false;
    }

    /**
     * Prüft Mitarbeiterbeziehungen mit aktiviertem Dienstkonflikt.
     * Wenn zwei Mitarbeiter, die in einer Beziehung mit shift_conflict=true stehen,
     * am selben Tag für einen echten Dienst (keine Routine wie Rotationen/Konsile)
     * eingeteilt werden, wird eine Warnung ausgegeben.
     * 
     * Die Prüfung ist auf "echte Dienste" beschränkt:
     * - Freizeit/Abwesenheits-Positionen (Frei, Urlaub, Krank, etc.) werden ignoriert
     * - Routine-Kategorien (Rotationen, Konsile, etc.) werden ignoriert
     */
    _checkRelationshipConflicts(doctorId: string, dateStr: string, position: string, excludeShiftId: string | null): CheckResult {
        // Nur prüfen wenn Beziehungsdaten vorhanden sind
        if (!this.employeeRelationships || this.employeeRelationships.size === 0) {
            return {};
        }

        // Nur echte Dienste prüfen – keine Abwesenheiten
        const absencePositions = ["Frei", "Krank", "Urlaub", "Schichturlaub", "Dienstreise", "Nicht verfügbar",
                                  "Fortbildung", "Kongress", "Elternzeit", "Mutterschutz", "Verfügbar"];
        if (absencePositions.includes(position)) return {};

        // Nur Dienste-Kategorie prüfen – keine Routine (Rotationen, Konsile etc.)
        const workplace = this.workplaces.find(w => w.name === position);
        if (workplace && workplace.category !== 'Dienste') {
            return {};
        }

        const doctor = this.doctors.find(d => d.id === doctorId);
        if (!doctor || !doctor.central_employee_id) return {};

        const centralId = String(doctor.central_employee_id);

        // Alle related employees mit shift_conflict für diesen Mitarbeiter finden
        const relatedEmployeeIds = this.employeeRelationships.get(centralId);
        if (!relatedEmployeeIds || relatedEmployeeIds.length === 0) return {};

        // Prüfen, ob einer der related employees am selben Tag einen echten Dienst hat
        const conflictingDoctorNames: string[] = [];

        for (const relCentralId of relatedEmployeeIds) {
            // Finde alle lokalen Doctors die zu diesem central employee gehören
            const doctorsWithRelation = this.doctors.filter(
                d => String(d.central_employee_id) === relCentralId
            );

            for (const relDoctor of doctorsWithRelation) {
                const hasRealShift = this.shifts.some(s =>
                    s.doctor_id === relDoctor.id
                    && s.date === dateStr
                    && s.id !== excludeShiftId
                    && !absencePositions.includes(s.position)
                );

                // Auch sharedShifts (Gruppendienste) prüfen
                const hasSharedShift = this.sharedShifts.some(s =>
                    String(s.employee_id) === relCentralId
                    && String(s.date).slice(0, 10) === dateStr
                );

                if (hasRealShift || hasSharedShift) {
                    const docName = relDoctor.name || `${(relDoctor as Doctor & { first_name?: string; last_name?: string }).first_name || ''} ${(relDoctor as Doctor & { first_name?: string; last_name?: string }).last_name || ''}`.trim() || 'Unbekannt';
                    conflictingDoctorNames.push(docName);
                }
            }
        }

        if (conflictingDoctorNames.length > 0) {
            const names = [...new Set(conflictingDoctorNames)].join(', ');
            return {
                warning: `Dienstkonflikt: „${names}" hat eine Beziehung mit aktiviertem Dienstkonflikt und ist am selben Tag ebenfalls für einen Dienst eingeteilt.`
            };
        }

        return {};
    }
}

/**
 * Hook-artige Factory-Funktion für einfache Integration
 */
export function createShiftValidator(data: ShiftValidatorOptions): ShiftValidator {
    return new ShiftValidator(data);
}
