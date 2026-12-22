import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { addDays, format, parseISO } from 'date-fns';
/**
 * Tenant-side vacation endpoints.
 *
 * Surfaces the central `CentralAbsenceEntry` table to the tenant frontend
 * (e.g. DoctorYearView) without depending on the ShiftEntry merge path
 * inside `dbProxy`. This is the authoritative source for absences of
 * employees that have been linked to the central Employee database and
 * migrated to the central absence table.
 *
 * Without this endpoint the tenant-frontend would only see absence rows
 * that still exist in the local `ShiftEntry` table — once the
 * "Migrate linked absences" job runs, the local rows are removed and
 * only the central rows remain.
 *
 * Authentication:
 *   - `authMiddleware` (JWT in Authorization header) is required.
 *   - Tenant resolution uses the `x-db-token` header, exactly like
 *     `/api/groups`. Users without a tenant token get a 400.
 *
 * The endpoint never exposes data from other tenants: the link is
 * resolved strictly from `EmployeeTenantAssignment` rows for the
 * active tenant.
 */
import express from 'express';
import { authMiddleware } from './auth.js';
import { requirePermission } from '../utils/permissions.js';
import { db, getTenantDb } from '../index.js';
import { resolveTenantIdFromToken } from '../utils/tenantGroups.js';
import { listShiftEntriesWithCentralAbsences } from '../utils/centralAbsences.js';
import { buildAbsenceExport } from '../utils/absenceExport.js';
import type { StaffPlanExportDoctor, StaffPlanExportShift } from '../utils/staffPlanExport.js';
import { EXPORT_DAY_COLUMN_WIDTH } from '../utils/scheduleExportSections.js';
import { logDataExport } from '../utils/auditEvents.js';
import {
  fetchCentralAbsencesForDoctor,
  fetchCentralEntitlementsForTenant,
  VACATION_ABSENCE_POSITIONS,
  VACATION_ABSENCE_POSITIONS_SET,
} from '../utils/vacationCentralAbsences.js';
import {
  getShiftVacationEntitlement,
  setShiftVacationEntitlement,
  carryOverShiftVacation,
  listShiftVacationDays,
  setShiftVacationDay,
  removeShiftVacationDay,
} from '../utils/shiftVacationEntitlement.js';
import {
  refreshTenantTisowareAbsences,
  createTisowareRefreshStore,
} from '../utils/tisowareTenantRefresh.js';

const router = express.Router();
router.use(authMiddleware);

// Cooldown store for the on-demand Tisoware refresh (per server process).
const tisowareRefreshStore = createTisowareRefreshStore();

/** Upper bound for the manual import dialog — a department, not the whole DB. */
const MAX_MANUAL_IMPORT_DOCTORS = 500;

/**
 * Validate an optional `YYYY-MM-DD` body field.
 *
 * @returns the date, `undefined` when absent, `null` when malformed
 */
function parseOptionalIsoDate(raw: unknown): string | null | undefined {
  if (raw == null || raw === '') return undefined;
  const value = String(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  // Reject rolled-over dates such as 2026-02-31.
  return parsed.toISOString().slice(0, 10) === value ? value : null;
}

type ExtendedRequest = Request & {
  user?: { sub?: string; role?: string; doctor_id?: string; [key: string]: unknown };
  db?: Pool;
};

/** Absence positions a read-only user sees on the Abwesenheiten page. */
const READ_ONLY_EXPORT_POSITIONS = new Set(['Urlaub', 'Frei', 'Dienstreise']);

/** Upper bound for the client-supplied doctor list. */
const MAX_EXPORT_DOCTORS = 2000;

const EXPORT_DAY_NAMES = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

const formatExportDateHeader = (date: Date): string => {
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const weekday = EXPORT_DAY_NAMES[date.getDay()];
  return `${day}.${month}.${date.getFullYear()} (${weekday})`;
};

/**
 * GET /api/vacation/central-absences
 *   ?year=2026          (required)
 *   &doctorId=123       (required, tenant-local Doctor.id)
 *
 * Returns the central absence rows for the given tenant doctor in the
 * given year. The rows are normalised to the same `date/position/note`
 * shape the tenant `ShiftEntry` uses, so the frontend can merge both
 * sources transparently.
 */
router.get('/central-absences', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const year = parseInt(String(req.query.year), 10);
    const doctorId = req.query.doctorId;

    if (!Number.isFinite(year) || year < 1970 || year > 2999) {
      res.status(400).json({ error: 'Parameter "year" ist erforderlich (z.B. 2026).' });
      return;
    }
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Parameter "doctorId" ist erforderlich.' });
      return;
    }

    const dbToken = (req.headers['x-db-token'] as string | undefined);
    const tenantId = await resolveTenantIdFromToken(db, dbToken);
    if (!tenantId) {
      res.status(400).json({
        error: 'Mandanten-Token fehlt. Bitte mit aktivem Mandanten verbinden.',
      });
      return;
    }

    const { employee_id, absences, vacation_days_annual, shift_vacation_dates } = await fetchCentralAbsencesForDoctor({
      db,
      tenantId,
      doctorId: String(doctorId),
      year,
    });

    res.json({
      year,
      doctorId: String(doctorId),
      employee_id,
      absences,
      vacation_days_annual,
      shift_vacation_dates,
    });
    return;
  } catch (error) {
    console.error('[vacation] central-absences failed', {
      year: req.query.year,
      doctorId: req.query.doctorId,
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

// Re-export so consumers can introspect the supported positions without
// pulling in the utils module directly.
export { VACATION_ABSENCE_POSITIONS, VACATION_ABSENCE_POSITIONS_SET };

/**
 * GET /api/vacation/entitlements
 *
 * Returns the central annual vacation entitlement (`Employee.vacation_days_annual`,
 * synced from Tisoware) for every doctor of the active tenant that is linked
 * to a central Employee, keyed by tenant-local doctor id:
 * `{ entitlements: { [doctorId]: number | null } }`.
 *
 * The vacation overview previously read the entitlement via
 * `/api/master/employees`, which requires `can_manage_master_data`. Users
 * without that permission silently got an empty list and the UI fell back
 * to the tenant `Doctor.vacation_days` (often NULL → fallback 30), so they
 * saw 30 while master-data users saw the correct central value (e.g. 31).
 * This endpoint is tenant-scoped (only this tenant's assignments) and uses
 * the same auth surface as `GET /central-absences`.
 */
router.get('/entitlements', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const dbToken = (req.headers['x-db-token'] as string | undefined);
    const tenantId = await resolveTenantIdFromToken(db, dbToken);
    if (!tenantId) {
      res.status(400).json({
        error: 'Mandanten-Token fehlt. Bitte mit aktivem Mandanten verbinden.',
      });
      return;
    }

    const entitlements = await fetchCentralEntitlementsForTenant({ db, tenantId });
    res.json({ entitlements });
    return;
  } catch (error) {
    console.error('[vacation] entitlements failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

/**
 * Resolves the central `employee_id` for a tenant doctor. Returns `null`
 * if the doctor has no central link. Used by the shift-entitlement
 * endpoints below so they don't need to repeat the assignment lookup.
 */
async function resolveEmployeeIdForDoctor(tenantId: unknown, doctorId: unknown): Promise<string | null> {
  if (!tenantId) return null;
  const [rows] = await db.execute(
    `SELECT employee_id
       FROM EmployeeTenantAssignment
      WHERE tenant_id = ?
        AND tenant_doctor_id = ?
      LIMIT 1`,
    [tenantId, String(doctorId)]
  ) as [RowDataPacket[], unknown];
  return rows.length > 0 ? String(rows[0].employee_id) : null;
}

/**
 * GET /api/vacation/shift-entitlement
 *   ?year=2026          (required)
 *   &doctorId=123       (required, tenant-local Doctor.id)
 *
 * Reads the year-specific shift-/Sonderurlaubs-Anspruch for a linked
 * doctor. Returns `{ employee_id: null, shift_vacation_days: 0, ... }`
 * when the doctor is not linked or has no row yet (default 0).
 */
router.get('/shift-entitlement', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const year = parseInt(String(req.query.year), 10);
    const doctorId = req.query.doctorId;
    if (!Number.isFinite(year) || year < 1970 || year > 2999) {
      res.status(400).json({ error: 'Parameter "year" ist erforderlich (z.B. 2026).' });
      return;
    }
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Parameter "doctorId" ist erforderlich.' });
      return;
    }

    const tenantId = await resolveTenantIdFromToken(db, (req.headers['x-db-token'] as string | undefined));
    if (!tenantId) {
      res.status(400).json({ error: 'Mandanten-Token fehlt.' });
      return;
    }

    const employeeId = await resolveEmployeeIdForDoctor(tenantId, doctorId);
    if (!employeeId) {
      // Unlinked doctor — no central entitlement yet.
      res.json({
        year,
        doctorId: String(doctorId),
        employee_id: null,
        shift_vacation_days: 0,
        carried_over: false,
        carried_over_from_year: null,
        note: null,
      });
      return;
    }

    const entitlement = await getShiftVacationEntitlement(db, employeeId, year);
    res.json({
      year,
      doctorId: String(doctorId),
      employee_id: employeeId,
      ...entitlement,
    });
    return;
  } catch (error) {
    console.error('[vacation] shift-entitlement GET failed', {
      year: req.query.year,
      doctorId: req.query.doctorId,
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

/**
 * PUT /api/vacation/shift-entitlement
 *   body: { year, doctorId, shift_vacation_days, note? }
 *
 * Writes the manually-entered shift/Sonderurlaub value for a year.
 * Resets `carried_over` to false and `carried_over_from_year` to null,
 * because a manual edit overwrites a previous carry-over.
 */
router.put('/shift-entitlement', requirePermission('can_manage_shift_vacation'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { year, doctorId, shift_vacation_days, note } = body;
    if (!Number.isFinite(year as number) || (year as number) < 1970 || (year as number) > 2999) {
      res.status(400).json({ error: 'Body-Feld "year" ist erforderlich.' });
      return;
    }
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Body-Feld "doctorId" ist erforderlich.' });
      return;
    }
    const days = Number(shift_vacation_days);
    if (!Number.isFinite(days) || days < 0 || !Number.isInteger(days)) {
      res.status(422).json({ error: '"shift_vacation_days" muss eine nicht-negative Ganzzahl sein.' });
      return;
    }

    const tenantId = await resolveTenantIdFromToken(db, (req.headers['x-db-token'] as string | undefined));
    if (!tenantId) {
      res.status(400).json({ error: 'Mandanten-Token fehlt.' });
      return;
    }

    const employeeId = await resolveEmployeeIdForDoctor(tenantId, doctorId);
    if (!employeeId) {
      res.status(404).json({
        error: 'Mitarbeiter ist nicht zentral verknüpft. Schichturlaub kann nur für verknüpfte Mitarbeiter gepflegt werden.',
      });
      return;
    }

    const extReq = req as ExtendedRequest;
    const entitlement = await setShiftVacationEntitlement(db, employeeId, year as number, {
      shift_vacation_days: days,
      note: note ? String(note) : null,
      carried_over: false,
      carried_over_from_year: null,
      updatedBy: String(extReq.user?.sub || ''),
    });

    res.json({
      year,
      doctorId: String(doctorId),
      employee_id: employeeId,
      ...entitlement,
    });
    return;
  } catch (error) {
    console.error('[vacation] shift-entitlement PUT failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

/**
 * POST /api/vacation/shift-entitlement/carry-over
 *   body: { fromYear, toYear, doctorId }
 *
 * Transfers the remaining shift-vacation days of `fromYear` into the
 * `toYear` row by setting `shift_vacation_days = remaining` and flagging
 * the row as carried_over. Regular 'Urlaub' is intentionally NOT
 * transferred — only Schichturlaub is eligible per tariff rule.
 *
 * Re-running the carry-over is idempotent only insofar as it overwrites
 * the existing factor row. The endpoint refuses to overwrite a target
 * year that is itself already carried_over (to avoid chaining), and
 * refuses a non-positive remainder (no days to carry).
 */
router.post('/shift-entitlement/carry-over', requirePermission('can_manage_shift_vacation'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { fromYear, toYear, doctorId } = body;
    if (!Number.isFinite(fromYear as number) || !Number.isFinite(toYear as number)) {
      res.status(400).json({ error: 'Body-Felder "fromYear" und "toYear" sind erforderlich.' });
      return;
    }
    if ((toYear as number) !== (fromYear as number) + 1) {
      res.status(422).json({ error: 'Übertrag ist nur in das unmittelbare Folgejahr erlaubt.' });
      return;
    }
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Body-Feld "doctorId" ist erforderlich.' });
      return;
    }

    const tenantId = await resolveTenantIdFromToken(db, (req.headers['x-db-token'] as string | undefined));
    if (!tenantId) {
      res.status(400).json({ error: 'Mandanten-Token fehlt.' });
      return;
    }

    const employeeId = await resolveEmployeeIdForDoctor(tenantId, doctorId);
    if (!employeeId) {
      res.status(404).json({ error: 'Mitarbeiter ist nicht zentral verknüpft.' });
      return;
    }

    const extReq = req as ExtendedRequest;
    const result = await carryOverShiftVacation(db, employeeId, {
      fromYear: fromYear as number,
      toYear: toYear as number,
      updatedBy: String(extReq.user?.sub || ''),
    });

    if ((result as { error?: string }).error) {
      // 422 for business-rule violations (no days to carry, already carried).
      res.status(422).json({ error: (result as { error: string }).error });
      return;
    }
    res.json({
      fromYear,
      toYear,
      doctorId: String(doctorId),
      employee_id: employeeId,
      ...result,
    });
    return;
  } catch (error) {
    console.error('[vacation] shift-entitlement carry-over failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/vacation/shift-days
 *   body: { doctorId, date }   (date = yyyy-MM-dd)
 *
 * Marks a single Urlaub day as Schichturlaub in the `ShiftVacationDay` side
 * table. The absence itself is NOT touched — it stays 'Urlaub', so the
 * Tisoware sync keeps transferring it (Tisoware has no Schichturlaub code).
 * Only the Abwesenheiten planner differentiates the day. Idempotent.
 */
router.post('/shift-days', requirePermission('can_manage_shift_vacation'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { doctorId, date } = req.body as Record<string, unknown>;
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Body-Feld "doctorId" ist erforderlich.' });
      return;
    }
    if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) {
      res.status(422).json({ error: 'Body-Feld "date" muss das Format yyyy-MM-dd haben.' });
      return;
    }

    const tenantId = await resolveTenantIdFromToken(db, (req.headers['x-db-token'] as string | undefined));
    if (!tenantId) {
      res.status(400).json({ error: 'Mandanten-Token fehlt.' });
      return;
    }
    const employeeId = await resolveEmployeeIdForDoctor(tenantId, doctorId);
    if (!employeeId) {
      res.status(404).json({ error: 'Mitarbeiter ist nicht zentral verknüpft. Schichturlaub kann nur für verknüpfte Mitarbeiter gepflegt werden.' });
      return;
    }

    const extReq = req as ExtendedRequest;
    await setShiftVacationDay(db, employeeId, date, { createdBy: String(extReq.user?.sub || '') });
    const days = await listShiftVacationDays(db, employeeId, Number(date.slice(0, 4)));

    res.json({ employee_id: employeeId, date, shift_vacation_dates: days });
    return;
  } catch (error) {
    console.error('[vacation] shift-days POST failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

/**
 * DELETE /api/vacation/shift-days
 *   body: { doctorId, date }
 *
 * Removes the Schichturlaub marking of a single day (the Urlaub absence
 * stays). Idempotent.
 */
router.delete('/shift-days', requirePermission('can_manage_shift_vacation'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { doctorId, date } = req.body as Record<string, unknown>;
    if (doctorId == null || doctorId === '') {
      res.status(400).json({ error: 'Body-Feld "doctorId" ist erforderlich.' });
      return;
    }
    if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) {
      res.status(422).json({ error: 'Body-Feld "date" muss das Format yyyy-MM-dd haben.' });
      return;
    }

    const tenantId = await resolveTenantIdFromToken(db, (req.headers['x-db-token'] as string | undefined));
    if (!tenantId) {
      res.status(400).json({ error: 'Mandanten-Token fehlt.' });
      return;
    }
    const employeeId = await resolveEmployeeIdForDoctor(tenantId, doctorId);
    if (!employeeId) {
      res.status(404).json({ error: 'Mitarbeiter ist nicht zentral verknüpft.' });
      return;
    }

    await removeShiftVacationDay(db, employeeId, date);
    const days = await listShiftVacationDays(db, employeeId, Number(date.slice(0, 4)));

    res.json({ employee_id: employeeId, date, shift_vacation_dates: days });
    return;
  } catch (error) {
    console.error('[vacation] shift-days DELETE failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

/**
 * POST /api/vacation/tisoware-refresh
 *   body: { doctorId?: string }
 *
 * On-demand Tisoware absence refresh scoped to the calling tenant:
 *   - with `doctorId` → refresh ONLY that employee (absence module open /
 *     employee switch via dropdown)
 *   - without          → refresh ALL linked tenant employees (yearly overview)
 *
 * The refresh resolves the tenant's own employees via
 * `EmployeeTenantAssignment` and imports their Tisoware ABWKAL absences
 * into the central `CentralAbsenceEntry` table (conflict resolution on).
 * It is a data sync, not a user edit, so it only requires a valid JWT +
 * tenant token — same auth surface as `GET /central-absences`. A short
 * cooldown per scope prevents hammering the Tisoware SQL server. A tenant that
 * switched the automatic import off does not refresh on demand either.
 *
 * Response: `{ skipped: false, imported, ... }` on success or
 * `{ skipped: true, reason: 'cooldown' | 'no_payroll_id' |
 *   'no_linked_employees' | 'tisoware_unavailable' | 'import_disabled' }` —
 * the frontend ignores skips silently (the nightly cron is the safety net).
 *
 * Manual import (planner dialog): `doctorIds` selects an explicit set of
 * employees and `dateFrom`/`dateTo` limit the period (ISO `YYYY-MM-DD`, both
 * ends inclusive). Both are optional and validated here, the tenant scope is
 * unchanged — selected IDs are resolved through `EmployeeTenantAssignment`, so
 * a foreign id simply yields no payroll row.
 */
router.post('/tisoware-refresh', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = (req.body as Record<string, unknown>) || {};
    const doctorId = body.doctorId == null || body.doctorId === ''
      ? null
      : String(body.doctorId);

    const rawDoctorIds = Array.isArray(body.doctorIds) ? body.doctorIds : [];
    const doctorIds = [...new Set(rawDoctorIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
    if (doctorIds.length > MAX_MANUAL_IMPORT_DOCTORS) {
      res.status(422).json({
        error: `Zu viele Mitarbeiter ausgewählt (max. ${MAX_MANUAL_IMPORT_DOCTORS}).`,
      });
      return;
    }

    const dateFrom = parseOptionalIsoDate(body.dateFrom);
    const dateTo = parseOptionalIsoDate(body.dateTo);
    if (dateFrom === null || dateTo === null) {
      res.status(422).json({ error: 'Ungültiges Datum. Erwartet wird JJJJ-MM-TT.' });
      return;
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      res.status(422).json({ error: 'Der Zeitraum beginnt nach seinem Ende.' });
      return;
    }

    const dbToken = (req.headers['x-db-token'] as string | undefined);
    const tenantId = await resolveTenantIdFromToken(db, dbToken);
    if (!tenantId) {
      res.status(400).json({
        error: 'Mandanten-Token fehlt. Bitte mit aktivem Mandanten verbinden.',
      });
      return;
    }

    const extReq = req as ExtendedRequest;
    const createdBy = String(extReq.user?.sub || '');

    const result = await refreshTenantTisowareAbsences({
      db,
      tenantId,
      tenantDb: dbToken ? getTenantDb(dbToken) : null,
      doctorId,
      doctorIds,
      dateFrom,
      dateTo,
      createdBy: createdBy || null,
      store: tisowareRefreshStore,
    });

    if (!result.skipped) {
      console.log(
        `[Tisoware refresh] tenant=${tenantId} scope=${result.scope}` +
        `${result.doctorId ? ` doctor=${result.doctorId}` : ''} by ${createdBy || 'unknown'}: ` +
        `imported=${result.imported} skipped=${result.skipped_existing} ` +
        `resolved=${result.resolved_conflicts} unresolved=${result.unresolved_conflicts} ` +
        `errors=${result.errors_count}`
      );
    }

    res.json(result);
    return;
  } catch (error) {
    console.error('[vacation] tisoware-refresh failed', {
      message: (error as Error).message,
      code: (error as { code?: string }).code,
    });
    return next(error);
  }
});

// ===== EXPORT ABWESENHEITEN TO EXCEL =====
// Mirrors the Mitarbeiterplan export: employees are the rows, the days of the
// selected year are the columns and the cells carry the fixed absence codes
// (U, SU, K, …) with a legend below. Only absence rows are exported — the
// Abwesenheiten page never shows services. Non-admins are scoped to their own
// employee record and to the positions their view offers.
router.post('/export', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = (req.body as Record<string, unknown>) || {};
    const year = Number(body.year);
    if (!Number.isInteger(year) || year < 1970 || year > 2999) {
      res.status(400).json({ error: 'Parameter "year" ist erforderlich (z.B. 2026).' });
      return;
    }

    const extReq = req as ExtendedRequest;
    const dbPool = extReq.db || db;
    const isAdmin = extReq.user?.role === 'admin';
    const ownDoctorId = typeof extReq.user?.doctor_id === 'string' ? extReq.user.doctor_id : null;

    const rawDoctorIds = Array.isArray(body.doctorIds) ? body.doctorIds : [];
    const requestedIds = [...new Set(
      rawDoctorIds.map((id) => String(id ?? '').trim()).filter(Boolean),
    )];
    if (requestedIds.length > MAX_EXPORT_DOCTORS) {
      res.status(422).json({
        error: `Zu viele Mitarbeiter ausgewählt (max. ${MAX_EXPORT_DOCTORS}).`,
      });
      return;
    }

    if (!isAdmin && !ownDoctorId) {
      res.status(403).json({ error: 'Kein Mitarbeiterprofil verknüpft.' });
      return;
    }

    const scopeIds = isAdmin
      ? (requestedIds.length > 0 ? new Set(requestedIds) : null)
      : new Set([ownDoctorId as string]);
    const allowedPositions = isAdmin ? undefined : READ_ONLY_EXPORT_POSITIONS;

    const [doctorRows] = await dbPool.execute(
      `SELECT id, name, initials, \`order\`, is_active FROM Doctor ORDER BY \`order\``
    ) as [Array<Record<string, unknown>>, unknown];

    const doctors = (doctorRows as unknown as StaffPlanExportDoctor[])
      .filter((doctor) => !scopeIds || scopeIds.has(String(doctor.id)));
    if (doctors.length === 0) {
      res.status(404).json({ error: 'Keine Mitarbeiter für den Export gefunden.' });
      return;
    }

    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;
    const shiftRows = extReq.db
      ? await listShiftEntriesWithCentralAbsences({
          tenantDb: dbPool,
          masterDb: db,
          filters: { date: { $gte: startDate, $lte: endDate } },
          sort: 'date',
        })
      : (await dbPool.execute(
          'SELECT * FROM ShiftEntry WHERE date >= ? AND date <= ? ORDER BY date',
          [startDate, endDate],
        ) as [Array<Record<string, unknown>>, unknown])[0];

    const dates: string[] = [];
    const dayLabels: string[] = [];
    let cursor = parseISO(startDate);
    const lastDay = parseISO(endDate);
    while (cursor <= lastDay) {
      dates.push(format(cursor, 'yyyy-MM-dd'));
      dayLabels.push(formatExportDateHeader(cursor));
      cursor = addDays(cursor, 1);
    }

    const { rows, legend } = buildAbsenceExport({
      doctors,
      dates,
      shifts: shiftRows as unknown as StaffPlanExportShift[],
      allowedPositions,
      labelFor: (doctor) => String(doctor.name ?? doctor.initials ?? ''),
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Abwesenheiten');

    sheet.columns = [
      { header: 'Mitarbeiter', key: 'staff', width: 28 },
      ...dates.map((_, index) => ({
        header: dayLabels[index],
        key: `day_${index}`,
        width: EXPORT_DAY_COLUMN_WIDTH,
      })),
    ];

    const headerRow = sheet.getRow(1);
    headerRow.height = 25;
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' },
      };
    });

    for (const row of rows) {
      const data: Record<string, string> = { staff: row.label };
      row.cells.forEach((value, index) => { data[`day_${index}`] = value; });
      const excelRow = sheet.addRow(data);

      excelRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        cell.border = {
          top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' },
        };
        if (columnNumber === 1) {
          cell.font = { bold: true };
          cell.alignment = { vertical: 'middle', wrapText: true };
          return;
        }
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
    }

    if (legend.length > 0) {
      sheet.addRow([]);
      const legendHeader = sheet.addRow(['Legende']);
      legendHeader.font = { bold: true };
      legendHeader.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      for (const entry of legend) {
        sheet.addRow([entry]);
      }
    }

    sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const base64 = Buffer.from(buffer).toString('base64');

    await logDataExport(dbPool, {
      actorId: extReq.user?.sub as string,
      exportType: 'vacation_excel',
      format: 'xlsx',
      scope: { year, doctorIds: doctors.map((doctor) => String(doctor.id)) },
    });

    res.json({ file: base64 });
  } catch (error) {
    console.error('Vacation export error:', error);
    next(error);
  }
});

export default router;
