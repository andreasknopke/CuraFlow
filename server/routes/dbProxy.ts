import express from 'express';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';

interface CuraDbError extends Error {
  code?: string;
  errno?: number;
  sqlState?: string;
  sqlMessage?: string;
  status?: number;
  body?: Record<string, unknown>;
}

interface CuraRequest extends Request {
  db: Pool;
  dbToken?: string;
  isCustomDb?: boolean;
  user?: {
    sub?: string;
    email?: string;
    role?: string;
    permissions?: Record<string, boolean>;
    [key: string]: unknown;
  };
}

import { db, removeTenantPool } from '../index.js';
import { authenticateSession } from './auth.js';
import crypto from 'crypto';
import { buildRealtimeScope } from '../utils/realtime.js';
import { COLUMNS_CACHE, clearColumnsCache, ensureColumns, assertValidIdentifier } from '../utils/schema.js';
import { approvalWriteRequiresPermission } from '../utils/approvalPermission.js';
import { ensureTenantBaseTables } from '../scripts/seed-runtime-shared.js';
import { writeAuditLog, enrichAuditDetails } from '../utils/auditLog.js';
import { dispatchEntityAction, type EntityContext } from '../repos/registry.js';
import { registerAllEntityDescriptors, ensureScheduleBlockTable } from '../repos/entityDescriptors.js';
import { dbProxyDenialReason } from '../utils/dbAccessGuard.js';
import { loadScheduleVisibility } from '../utils/permissions.js';
import { filterShiftEntriesByReleaseVisibility } from '../utils/planReleaseService.js';

// Per-entity descriptors (Workplace, Qualification, WishRequest, Doctor,
// ShiftEntry) and the write-permission guards live in repos/entityDescriptors.ts
// (Phase 2, PR 5). Extracting them there — which imports NO route and NO
// server/index.ts — makes them unit-testable through dispatchEntityAction with
// a fake pool, exactly like the default adapter. The route stays the only
// module that touches server/index.ts.
registerAllEntityDescriptors();

const router = express.Router();

// Tables that can be read without authentication
const PUBLIC_READ_TABLES = [
  'SystemSetting',
  'ColorSetting',
  'Workplace',
  'DemoSetting',
  'TeamRole',
  'Qualification',
  'DoctorQualification',
  'WorkplaceQualification'
];

const TENANT_BASE_TABLES = [
  'Doctor',
  'Workplace',
  'ShiftEntry',
  'WishRequest',
  'TrainingRotation',
  'ScheduleRule',
  'ColorSetting',
  'ScheduleNote',
  'StaffPlanCellNote',
  'SystemSetting',
  'CustomHoliday',
  'StaffingPlanEntry',
  'StaffingPlanNote',
  'ShiftNotification',
  'DemoSetting',
  'BackupLog',
  'SystemLog',
  'VoiceAlias',
  'TeamRole',
  'Qualification',
  'DoctorQualification',
  'WorkplaceQualification',
  'ScheduleBlock',
];
const TENANT_BASE_TABLE_SET = new Set(TENANT_BASE_TABLES);

// approvalWriteRequiresPermission lives in utils/approvalPermission.ts (pure,
// unit-testable without importing this route); re-exported here for callers
// that imported it from the route.
export { approvalWriteRequiresPermission };

// getValidColumns moved to utils/schema.ts (PR 2.6) — imported above.
// WORKPLACE_CACHE / WORKPLACE_CACHE_TTL moved to repos/entityDescriptors.ts
// (PR 5) — the ShiftEntry adapter owns them now.

// checkShiftConflict (ShiftEntry sentinel) and loadDoctorLink moved to
// shiftEntryRepo.ts (PR 2.5/PR 4) — the registry adapter calls them there.

const ensureTenantBaseSchema = async (dbPool: any, cacheKey: any) => {
  const tableCheckKey = `${cacheKey}:tenant-base-schema:checked`;
  if (COLUMNS_CACHE[tableCheckKey]) return;

  try {
    await ensureTenantBaseTables(dbPool);
    const doctorChanged = await ensureColumns(dbPool, 'Doctor', [
      ['central_employee_id', 'VARCHAR(36) DEFAULT NULL'],
    ]);
    if (doctorChanged) {
      try {
        await dbPool.execute('CREATE INDEX idx_doctor_central_employee ON Doctor(central_employee_id)');
      } catch (err) {
        if ((err as CuraDbError).code !== 'ER_DUP_KEYNAME') {
          console.warn('[dbProxy] ensureTenantBaseSchema doctor link index:', (err as Error).message);
        }
      }
    }
    clearColumnsCache(TENANT_BASE_TABLES, cacheKey);
  } catch (err) {
    console.error('Failed to ensure tenant base schema:', (err as Error).message);
    throw err;
  }

  COLUMNS_CACHE[tableCheckKey] = true;
};

// Handle GET requests with helpful error
router.get('/', (req: Request, res: Response) => {
  res.status(405).json({ 
    error: 'Method not allowed. Use POST with { action, entity, ... }',
    hint: 'GET requests are not supported on /api/db'
  });
});

// ensureScheduleBlockTable lives in repos/entityDescriptors.ts (PR 5) —
// imported above; shared with the ShiftEntry create adapter.

// Auto-create TeamRole table if it doesn't exist (for multi-tenant support)
const ensureTeamRoleTable = async (dbPool: any, cacheKey: any) => {
  const tableCheckKey = `${cacheKey}:TeamRole:checked`;
  if (COLUMNS_CACHE[tableCheckKey]) return; // Already checked this session
  
  try {
    await dbPool.execute(`
      CREATE TABLE IF NOT EXISTS TeamRole (
        id VARCHAR(36) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        priority INT NOT NULL DEFAULT 99,
        is_specialist BOOLEAN NOT NULL DEFAULT FALSE,
        can_do_foreground_duty BOOLEAN NOT NULL DEFAULT TRUE,
        can_do_background_duty BOOLEAN NOT NULL DEFAULT FALSE,
        excluded_from_statistics BOOLEAN NOT NULL DEFAULT FALSE,
        description VARCHAR(255) DEFAULT NULL,
        created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
    
    // Add new columns if table exists but lacks them (migration)
    try {
      await ensureColumns(dbPool, 'TeamRole', [
        ['can_do_foreground_duty', 'BOOLEAN NOT NULL DEFAULT TRUE'],
        ['can_do_background_duty', 'BOOLEAN NOT NULL DEFAULT FALSE'],
        ['excluded_from_statistics', 'BOOLEAN NOT NULL DEFAULT FALSE'],
        ['description', 'VARCHAR(255) DEFAULT NULL'],
      ]);
    } catch (alterErr) {
      // Columns might already exist
    }

    // Fix for existing tenants: ALTER TABLE sets can_do_background_duty=FALSE for all rows.
    // Update known roles to correct values if they still have the wrong defaults.
    try {
      await dbPool.execute(`UPDATE TeamRole SET can_do_background_duty = TRUE WHERE name IN ('Chefarzt', 'Oberarzt', 'Facharzt') AND can_do_background_duty = FALSE`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = FALSE WHERE name IN ('Chefarzt', 'Oberarzt', 'Nicht-Radiologe') AND can_do_foreground_duty = TRUE AND is_specialist = TRUE`);
      await dbPool.execute(`UPDATE TeamRole SET can_do_foreground_duty = FALSE WHERE name = 'Nicht-Radiologe' AND can_do_foreground_duty = TRUE`);
      await dbPool.execute(`UPDATE TeamRole SET excluded_from_statistics = TRUE WHERE name = 'Nicht-Radiologe' AND excluded_from_statistics = FALSE`);
    } catch (updateErr) {
      console.warn('TeamRole defaults migration update skipped:', (updateErr as Error).message);
    }

    // Seed defaults if empty
    const [existing] = await dbPool.execute('SELECT COUNT(*) as cnt FROM TeamRole') as unknown as [RowDataPacket[], RowDataPacket[]];
    if (existing[0].cnt === 0) {
      const defaultRoles = [
        { name: 'Chefarzt', priority: 0, is_specialist: true, can_do_foreground_duty: false, can_do_background_duty: true, excluded_from_statistics: false, description: 'Oberste Führungsebene' },
        { name: 'Oberarzt', priority: 1, is_specialist: true, can_do_foreground_duty: false, can_do_background_duty: true, excluded_from_statistics: false, description: 'Kann Hintergrunddienste übernehmen' },
        { name: 'Facharzt', priority: 2, is_specialist: true, can_do_foreground_duty: true, can_do_background_duty: true, excluded_from_statistics: false, description: 'Kann alle Dienste übernehmen' },
        { name: 'Assistenzarzt', priority: 3, is_specialist: false, can_do_foreground_duty: true, can_do_background_duty: false, excluded_from_statistics: false, description: 'Kann Vordergrunddienste übernehmen' },
        { name: 'Nicht-Radiologe', priority: 4, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: true, description: 'Wird in Statistiken nicht gezählt' },
        { name: 'MFA', priority: 13, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: false, description: 'Medizinische Fachangestellte' },
        { name: 'Pflegefachkraft', priority: 14, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: false, description: 'Pflegerische Betreuung der Patienten' },
        { name: 'KAPH', priority: 15, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: false, description: 'Krankenpflegehilfe' },
        // "Azubi …" roles intentionally NOT seeded as defaults — names clash
        // with trainee positions imported from the central employee management.
        { name: 'Studentische Hilfskraft', priority: 25, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: false, description: 'Studentische Unterstützung im Praxisalltag' },
        { name: 'Pflegerische Hilfskraft', priority: 26, is_specialist: false, can_do_foreground_duty: false, can_do_background_duty: false, excluded_from_statistics: false, description: 'Unterstützung in der Pflege' },
      ];
      for (const role of defaultRoles) {
        const id = crypto.randomUUID();
        await dbPool.execute(
          'INSERT IGNORE INTO TeamRole (id, name, priority, is_specialist, can_do_foreground_duty, can_do_background_duty, excluded_from_statistics, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [id, role.name, role.priority, role.is_specialist, role.can_do_foreground_duty, role.can_do_background_duty, role.excluded_from_statistics, role.description]
        );
      }
      console.log('✅ TeamRole table created and seeded for tenant');
    }
    COLUMNS_CACHE[tableCheckKey] = true;
  } catch (err) {
    console.error('Failed to ensure TeamRole table:', (err as Error).message);
    COLUMNS_CACHE[tableCheckKey] = true; // Don't retry on error
  }
};

// Auto-create Qualification tables if they don't exist (for multi-tenant support)
const ensureQualificationTables = async (dbPool: any, cacheKey: any) => {
  const tableCheckKey = `${cacheKey}:Qualification:checked`;
  if (COLUMNS_CACHE[tableCheckKey]) return;
  
  try {
    await dbPool.execute(`
      CREATE TABLE IF NOT EXISTS Qualification (
        id VARCHAR(255) PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        short_label VARCHAR(10) DEFAULT NULL,
        description VARCHAR(255) DEFAULT NULL,
        color_bg VARCHAR(20) DEFAULT '#e0e7ff',
        color_text VARCHAR(20) DEFAULT '#3730a3',
        category VARCHAR(50) DEFAULT 'Allgemein',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        requires_certificate BOOLEAN NOT NULL DEFAULT FALSE,
        certificate_requirement_mode VARCHAR(32) DEFAULT 'single_document',
        certificate_validity_months INT DEFAULT NULL,
        certificate_refresh_validity_months INT DEFAULT NULL,
        certificate_base_label VARCHAR(100) DEFAULT 'Grundnachweis',
        certificate_refresh_label VARCHAR(100) DEFAULT 'Verlängerung / Auffrischung',
        \`order\` INT NOT NULL DEFAULT 99,
        created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
        updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        created_by VARCHAR(255) DEFAULT 'system'
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    
    await dbPool.execute(`
      CREATE TABLE IF NOT EXISTS DoctorQualification (
        id VARCHAR(255) PRIMARY KEY,
        doctor_id VARCHAR(255) NOT NULL,
        qualification_id VARCHAR(255) NOT NULL,
        granted_date DATE DEFAULT NULL,
        expiry_date DATE DEFAULT NULL,
        notes VARCHAR(255) DEFAULT NULL,
        certificate_status VARCHAR(32) DEFAULT NULL,
        certificate_valid_from DATE DEFAULT NULL,
        certificate_valid_until DATE DEFAULT NULL,
        certificate_status_reason VARCHAR(500) DEFAULT NULL,
        created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
        updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        created_by VARCHAR(255) DEFAULT 'system',
        UNIQUE KEY uq_doctor_qual (doctor_id, qualification_id),
        INDEX idx_dq_doctor (doctor_id),
        INDEX idx_dq_qualification (qualification_id)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    
    await dbPool.execute(`
      CREATE TABLE IF NOT EXISTS WorkplaceQualification (
        id VARCHAR(255) PRIMARY KEY,
        workplace_id VARCHAR(255) NOT NULL,
        qualification_id VARCHAR(255) NOT NULL,
        is_mandatory BOOLEAN NOT NULL DEFAULT TRUE,
        is_excluded BOOLEAN NOT NULL DEFAULT FALSE,
        created_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
        updated_date DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        created_by VARCHAR(255) DEFAULT 'system',
        UNIQUE KEY uq_workplace_qual (workplace_id, qualification_id),
        INDEX idx_wq_workplace (workplace_id),
        INDEX idx_wq_qualification (qualification_id)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    // Add is_excluded column if table already existed without it
    try {
      const changed = await Promise.all([
        ensureColumns(dbPool, 'WorkplaceQualification', [
          ['is_excluded', 'BOOLEAN NOT NULL DEFAULT FALSE'],
        ]),
        ensureColumns(dbPool, 'Qualification', [
          ['requires_certificate', 'BOOLEAN NOT NULL DEFAULT FALSE'],
          ['certificate_requirement_mode', "VARCHAR(32) DEFAULT 'single_document'"],
          ['certificate_validity_months', 'INT DEFAULT NULL'],
          ['certificate_refresh_validity_months', 'INT DEFAULT NULL'],
          ['certificate_base_label', "VARCHAR(100) DEFAULT 'Grundnachweis'"],
          ['certificate_refresh_label', "VARCHAR(100) DEFAULT 'Verlängerung / Auffrischung'"],
        ]),
        ensureColumns(dbPool, 'DoctorQualification', [
          ['certificate_status', 'VARCHAR(32) DEFAULT NULL'],
          ['certificate_valid_from', 'DATE DEFAULT NULL'],
          ['certificate_valid_until', 'DATE DEFAULT NULL'],
          ['certificate_status_reason', 'VARCHAR(500) DEFAULT NULL'],
        ]),
      ]);

      if (changed.some(Boolean)) {
        clearColumnsCache(['WorkplaceQualification', 'Qualification', 'DoctorQualification'], cacheKey);
      }
    } catch (alterErr) {
      // Column might already exist
    }
    
    COLUMNS_CACHE[tableCheckKey] = true;
    console.log('✅ Qualification tables ensured for tenant');
  } catch (err) {
    console.error('Failed to ensure Qualification tables:', (err as Error).message);
    COLUMNS_CACHE[tableCheckKey] = true;
  }
};

// Auto-add min_staff and optimal_staff columns to Workplace if missing (for auto-fill engine)
const ensureWorkplaceStaffColumns = async (dbPool: any, cacheKey: any) => {
  const checkKey = `${cacheKey}:Workplace:staff_cols_checked`;
  if (COLUMNS_CACHE[checkKey]) return;

  try {
    const changed = await ensureColumns(dbPool, 'Workplace', [
      ['min_staff', 'INT DEFAULT 1'],
      ['optimal_staff', 'INT DEFAULT 1'],
      ['consecutive_days_mode', "VARCHAR(20) DEFAULT 'allowed'"],
      // Billing modes: Pauschale / individuelle Abrechnung. Both set the
      // effective Arbeitszeit-Anteil to 0 % without touching the stored value.
      ['flat_rate', 'TINYINT(1) NOT NULL DEFAULT 0'],
      ['individual_billing', 'TINYINT(1) NOT NULL DEFAULT 0'],
    ]);

    // Migrate legacy boolean values if the new column was just added
    await dbPool.execute(`UPDATE Workplace SET consecutive_days_mode = 'forbidden' WHERE consecutive_days_mode = 'allowed' AND allows_consecutive_days = 0`).catch(() => {});
    if (changed) {
      clearColumnsCache(['Workplace'], cacheKey);
    }
  } catch (err) {
    // Columns might already exist or table might not exist yet — both are fine
    if ((err as CuraDbError).code !== 'ER_DUP_FIELDNAME') {
      console.warn('[dbProxy] ensureWorkplaceStaffColumns:', (err as Error).message);
    }
  }
  COLUMNS_CACHE[checkKey] = true;
};

// ============ AUDIT LOG HELPERS ============
// writeAuditLog / enrichAuditDetails moved to utils/auditLog.ts (PR 2.6) so
// admin.ts, atomic.ts and the entity registry share one audit path without
// importing this route. Re-exported here for callers that imported them from
// the route. The per-entity repo dispatch blocks below still call writeAuditLog
// directly; they move behind the registry in PRs 2.7+.
export { writeAuditLog, enrichAuditDetails };

// The ShiftEntry/WishRequest write-permission guards (isServicePosition,
// resolveShiftEntryPositionsForGuard, guardShiftEntry, guardApproval and their
// helpers) moved to repos/entityDescriptors.ts (PR 5) with the descriptors that
// use them, so the descriptors are unit-testable without importing this route.

// ============ UNIFIED DB PROXY ENDPOINT ============
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  const creq = req as unknown as CuraRequest;
  try {
    const { action, operation, entity, table, data, id, ids, query, sort, limit, skip } = req.body;
    const effectiveAction = action || operation; // Support both 'action' and 'operation' keys
    const tableName = entity || table;
    const isShiftWrite = tableName === 'ShiftEntry'
      && ['create', 'update', 'delete', 'bulkCreate', 'bulkDelete'].includes(effectiveAction);
    
    // Get the database pool (set by tenantDbMiddleware)
    const dbPool = creq.db || db;
    const cacheKey = String(req.headers['x-db-token'] || '') || 'default';
    const realtimeScope = buildRealtimeScope(creq.dbToken);

    if (creq.isCustomDb && tableName && TENANT_BASE_TABLE_SET.has(tableName)) {
      await ensureTenantBaseSchema(dbPool, cacheKey);
    }
    
    // Auto-create TeamRole table for tenants if needed
    if (tableName === 'TeamRole') {
      await ensureTeamRoleTable(dbPool, cacheKey);
    }
    
    // Auto-create Qualification tables for tenants if needed
    if (['Qualification', 'DoctorQualification', 'WorkplaceQualification'].includes(tableName)) {
      await ensureQualificationTables(dbPool, cacheKey);
    }
    
    // Auto-add min_staff/optimal_staff columns to Workplace if needed
    if (tableName === 'Workplace') {
      await ensureWorkplaceStaffColumns(dbPool, cacheKey);
    }

    // Auto-create ScheduleBlock table for tenants if needed
    if (tableName === 'ScheduleBlock') {
      await ensureScheduleBlockTable(dbPool, cacheKey);
    }
    
    if (!tableName) {
      return res.status(400).json({ error: 'Entity/table required' });
    }

    // Validate the table identifier BEFORE any SQL construction. The table name
    // is interpolated into backtick-quoted identifier contexts (SHOW COLUMNS,
    // SELECT/INSERT/UPDATE/DELETE FROM `...`); a backtick in the name breaks
    // out and enables SQL injection. Prepared statements parameterize values,
    // not identifiers, so this validation is mandatory for any user-supplied
    // table name. assertValidIdentifier throws a 400 on an invalid name; the
    // surrounding try/catch forwards it via next(error).
    assertValidIdentifier(tableName, 'Tabellenname');

    // Security: the generic DB proxy must never reach the master (account/auth)
    // database. Without a tenant token, req.db is the master pool, which would
    // let any authenticated user escalate via app_users or read db_tokens.
    // Reject master-pool requests and hard-block account/auth tables by name.
    const denial = dbProxyDenialReason(tableName, creq.isCustomDb, data);
    if (denial) {
      return res.status(403).json({ error: denial });
    }

    if (!effectiveAction) {
      return res.status(400).json({ error: 'Action/operation required' });
    }
    
    // Check if this is a public read operation
    const isPublicRead = PUBLIC_READ_TABLES.includes(tableName) && 
                         (effectiveAction === 'list' || effectiveAction === 'filter' || effectiveAction === 'get');
    
    // Require auth for non-public operations.
    // Uses the shared session check instead of a bare signature verify: a
    // pending-2FA token, a deactivated account, or a token issued before a
    // password change is not a session and must not reach data here.
    if (!isPublicRead) {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Nicht autorisiert' });
      }

      const session = await authenticateSession(authHeader.substring(7));
      if (!session.ok) {
        return res.status(session.status).json({ error: session.error });
      }
      creq.user = session.payload as CuraRequest['user'];
    }
    
    // Write-permission guards (ShiftEntry can_edit_schedule, WishRequest
    // can_approve_wishes) now live behind the registry seam as per-entity
    // `guard` descriptors (Phase 2, PR 3): dispatchEntityAction runs them for
    // every write action — create/update/delete and (since PR 4) bulkCreate.
    // AbsenceRequest is rejected for every action before the dispatch (below),
    // so its former can_approve_absence guard is no longer reachable here —
    // the dedicated /api/absence-requests route owns that check.

    // Qualification (Phase 2, PR 2.7) is served by the entity registry below:
    // `registerEntity('Qualification', { audit: 'plain' })` near the top of
    // this file. Sibling tables (DoctorQualification, WorkplaceQualification)
    // remain on the generic dispatch.

    // AbsenceRequest is a MASTER-DB entity with a dedicated route
    // (/api/absence-requests) + util (utils/absenceRequests.js) that enforces
    // future-date validation, position whitelist, employee-link resolution,
    // pending-only enforcement, and the approve→CentralAbsenceEntry transaction.
    // The generic /api/db path cannot serve it correctly: it resolves dbPool to
    // the TENANT pool (creq.db) when a token is present → ER_NO_SUCH_TABLE, and
    // to master without a token → bypasses all that validation. Reject it here
    // so the dedicated route is the only surface. (Phase 2, PR 2.2.)
    if (tableName === 'AbsenceRequest') {
      return res.status(400).json({
        error: 'AbsenceRequest wird über /api/absence-requests verwaltet, nicht über /api/db.',
      });
    }

    // WishRequest (Phase 2, PR 2.8) is served by the entity registry below:
    // `registerEntity('WishRequest', ...)` near the top of this file. The
    // approval-permission guard (can_approve_wishes) runs as the descriptor
    // `guard` (PR 3) for every write action including bulkCreate (PR 4).

    // Doctor (Phase 2, PR 2.9) is served by the entity registry below:
    // `registerEntity('Doctor', ...)` near the top of this file (conflict
    // handling in the adapter, plain delete audit). Direct-SQL sites in
    // staff.js/master.js/etc (central_employee_id link management + read
    // projections) are a different layer — untouched.

    // ===== ShiftEntry (Phase 2, PR 2.10) is served by the entity registry
    // above: `registerEntity('ShiftEntry', ...)` near the top of this file.
    // The repo logic (central-absence routing, sentinels, auto-time,
    // central/tenant transitions) lives in shiftEntryRepo.ts; the adapter
    // wires it to the registry context. The can_edit_schedule permission
    // guard runs as the descriptor `guard` (PR 3). bulkCreate (PR 4) is served
    // by the adapter's `bulkCreate` (central-absence split / sentinel + auto-time).

    // ===== GENERIC DISPATCH → entity registry (Phase 2, PR 2.6) =====
    // list/filter/get/create/update/delete/bulkCreate for every table now run
    // through the entity registry: one dispatch path owns column filtering,
    // audit logging and realtime broadcast. The per-entity repo short-circuits
    // that used to live here moved behind the registry in PRs 2.7+ and PR 4.
    // The registry is HTTP-free; the router only serialises the
    // result and lets ProxyError/status errors fall through to next(error).
    if (
      effectiveAction === 'list' || effectiveAction === 'filter' ||
      effectiveAction === 'get' || effectiveAction === 'create' ||
      effectiveAction === 'update' || effectiveAction === 'delete' ||
      effectiveAction === 'bulkCreate' || effectiveAction === 'bulkDelete'
    ) {
      // Regular users see only their own Dienstplan when an admin revoked
      // `can_view_other_schedules` (the right is granted by default). Enforced
      // server-side so the rule cannot be bypassed by calling the API directly.
      let effectiveFilters: Record<string, unknown> = query || req.body.filters || {};
      let shiftVisibility: Awaited<ReturnType<typeof loadScheduleVisibility>> | undefined;
      const isShiftEntryRead = tableName === 'ShiftEntry'
        && (effectiveAction === 'list' || effectiveAction === 'filter' || effectiveAction === 'get');
      if (isShiftEntryRead) {
        shiftVisibility = await loadScheduleVisibility(db, String(creq.user?.sub ?? ''));
        const visibility = shiftVisibility;
        if (!visibility.allowed) {
          const ownDoctorId = visibility.doctorId
            || (typeof creq.user?.doctor_id === 'string' ? creq.user.doctor_id : null);
          effectiveFilters = {
            ...effectiveFilters,
            doctor_id: ownDoctorId || '__no_schedule_scope__',
          };
        }
      }
      const ctx: EntityContext = {
        tableName,
        action: effectiveAction,
        dbPool,
        masterDb: db,
        isTenantDb: Boolean(creq.db),
        dbToken: creq.dbToken,
        cacheKey,
        scope: realtimeScope,
        actor: {
          id: creq.user?.sub ?? undefined,
          email: creq.user?.email || 'system',
        },
        userEmail: creq.user?.email,
        originClientId: req.headers['x-realtime-client-id'] as string | undefined,
        data,
        bulkData: effectiveAction === 'bulkCreate' && Array.isArray(data) ? data : undefined,
        bulkIds: effectiveAction === 'bulkDelete' && Array.isArray(ids) ? (ids as unknown[]).map(String) : undefined,
        recordPlanReleaseChanges: isShiftWrite,
        id,
        filters: effectiveFilters as EntityContext['filters'],
        sort,
        limit,
        skip,
      };
      const result = await dispatchEntityAction(ctx);
      if (isShiftEntryRead) {
        const rows = effectiveAction === 'get'
          ? (result ? [result] : [])
          : (Array.isArray(result) ? result : []);
        const visibility = shiftVisibility ?? await loadScheduleVisibility(db, String(creq.user?.sub ?? ''));
        const visibleRows = await filterShiftEntriesByReleaseVisibility(
          dbPool,
          rows,
          visibility.isAdmin === true,
        );
        return res.json(effectiveAction === 'get' ? (visibleRows[0] ?? null) : visibleRows);
      }
      return res.json(result);
    }

    return res.status(400).json({ error: 'Unknown action' });
    
  } catch (error) {
    console.error("DB Proxy Error:", (error as Error).message, "Stack:", (error as Error).stack);
    // Kein Request-Body im Log: er kann personenbezogene Daten enthalten
    // (Mitarbeiternamen, E-Mail-Adressen). Tabelle und Aktion genügen zur
    // Diagnose und sind selbst keine personenbezogenen Daten.
    const bodyContext = (req.body ?? {}) as Record<string, unknown>;
    console.error("DB Proxy Error context:", {
      table: bodyContext.entity || bodyContext.table || null,
      action: bodyContext.action || bodyContext.operation || null,
    });
    
    // If this is an access denied error and we have a custom DB token, remove it from cache
    if (((error as CuraDbError).code === 'ER_ACCESS_DENIED_ERROR' || (error as CuraDbError).code === 'ER_DBACCESS_DENIED_ERROR') && creq.dbToken) {
      console.log("Removing invalid tenant pool from cache due to access denied error");
      removeTenantPool(creq.dbToken);
    }
    
    next(error);
  }
});

export default router;
