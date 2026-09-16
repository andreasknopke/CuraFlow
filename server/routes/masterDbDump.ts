/**
 * MasterDB Dump Route
 *
 * Provides a download endpoint for a SQL dump of all non-empty tables
 * in the CuraFlow MasterDB. Used for comparison with external databases
 * (e.g., Tisoware) as part of data synchronization efforts.
 *
 * GET /api/master/database/dump — SQL dump download
 */

import express, { Request, Response, NextFunction } from 'express';
import { db } from '../index.js';
import { authMiddleware } from './auth.js';
import { requireSuperAdmin } from '../utils/permissions.js';
import { generateMasterDbDump } from '../utils/masterDbDump.js';
import { logDataExport } from '../utils/auditEvents.js';

const router = express.Router();

// All dump routes require master auth, restricted to super-admins: a dump
// exposes the entire master database, so can_manage_system alone is too broad.
router.use(authMiddleware);
router.use(requireSuperAdmin());

/**
 * GET /api/master/database/dump
 * Generates a SQL dump of all non-empty MasterDB tables with up to 300
 * representative rows per table (latest rows) and downloads it as a .sql file.
 */
router.get('/dump', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const sql = await generateMasterDbDump(db);

    const filename = `curaflow_masterdb_dump_${new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19)}.sql`;

    // P4: a full master database dump is the largest possible export of
    // personal data and must be provable.
    await logDataExport(db, {
      actorId: (req as Request & { user?: { sub?: string } }).user?.sub ?? '',
      exportType: 'master_db_dump',
      format: 'sql',
    });

    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', Buffer.byteLength(sql, 'utf-8'));
    res.send(sql);
  } catch (err) {
    console.error('[MasterDB Dump] Error generating dump:', (err as Error).message);
    next(err);
  }
});

export default router;
