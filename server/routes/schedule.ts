import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { Request, Response, NextFunction } from 'express';
import express from 'express';
import ExcelJS from 'exceljs';
import { db } from '../index.js';
import { authMiddleware } from './auth.js';
import { format, addDays, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { listShiftEntriesWithCentralAbsences } from '../utils/centralAbsences.js';
import {
  getScheduleNameLabel,
  isScheduleNameMode,
  getShiftTimeLabel,
  getShiftStartTime,
  compareShiftsByStartTime,
  getDemoTimeLabel,
  SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY,
  SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY,
  SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY,
  SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY,
  DEFAULT_SCHEDULE_EXPORT_NAME_MODE,
  DEFAULT_SCHEDULE_EXPORT_INCLUDE_TIMESLOTS,
  DEFAULT_SCHEDULE_EXPORT_NAME_LAYOUT,
  DEFAULT_SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES,
  resolveScheduleExportNameMode,
  resolveScheduleExportIncludeTimeslots,
  resolveScheduleExportNameLayout,
  resolveScheduleExportIncludeDemoTimes,
} from '../utils/scheduleNameLabels.js';
import { buildScheduleSections, filterSectionsByPositions, parseWorkplaceCategories, parseSectionOrder, calculateScheduleRowHeight, EXPORT_DAY_COLUMN_WIDTH, normalizeScheduleRowPosition, DEMO_CONSULT_CATEGORY } from '../utils/scheduleExportSections.js';
import { buildStaffPlanMatrix, parseLegend, parsePositionLabels } from '../utils/staffPlanExport.js';
import { loadLinkedWorkplaceShiftsForTenant, buildLinkedWorkplaceShiftLines, buildLinkedExportColumns, type LinkedWorkplacePartnerShifts } from '../utils/workplaceLinks.js';
import { resolveTenantIdFromToken } from '../utils/tenantAccess.js';
import { logDataExport } from '../utils/auditEvents.js';
import { loadScheduleVisibility } from '../utils/permissions.js';
import { filterShiftEntriesByReleaseVisibility } from '../utils/planReleaseService.js';

const router = express.Router();
router.use(authMiddleware);

type ExtendedRequest = Request & {
  user?: { sub?: string; role?: string; doctor_id?: string; [key: string]: unknown };
  db?: Pool;
  isCustomDb?: boolean;
};

interface ShiftRow {
  date: string | Date;
  position: string;
  doctor_id: string | number;
  order?: number;
  start_time?: string;
  end_time?: string;
  timeslot_id?: string;
  [key: string]: unknown;
}

async function filterExportShiftRows(
  req: ExtendedRequest,
  dbPool: Pool,
  rows: ShiftRow[],
): Promise<ShiftRow[]> {
  if (!req.db || !req.isCustomDb) return [];
  const visibility = await loadScheduleVisibility(db, String(req.user?.sub ?? ''));
  const scopedRows = visibility.isAdmin === true || visibility.allowed
    ? rows
    : visibility.doctorId == null
      ? []
      : rows.filter((row) => String(row.doctor_id) === String(visibility.doctorId));
  return filterShiftEntriesByReleaseVisibility(dbPool, scopedRows, visibility.isAdmin === true);
}

interface DoctorRow {
  id: string | number;
  name?: string;
  initials?: string;
  [key: string]: unknown;
}

interface WorkplaceRow {
  name: string;
  order?: number;
  category?: string;
  time?: string | null;
  [key: string]: unknown;
}

interface NoteRow {
  date: string | Date;
  position: string;
  content?: string;
  [key: string]: unknown;
}

interface BlockRow {
  date: string | Date;
  position: string;
  type?: string;
  reason?: string;
  [key: string]: unknown;
}

interface ColorRow {
  name: string;
  category: string;
  bg_color?: string;
  text_color?: string;
  [key: string]: unknown;
}

// Default colors for sections and positions
const DEFAULT_COLORS: Record<string, Record<string, { bg: string; text: string }>> = {
  sections: {
    "Abwesenheiten": { bg: "#e2e8f0", text: "#1e293b" },
    "Dienste": { bg: "#dbeafe", text: "#1e3a8a" },
    "Rotationen": { bg: "#d1fae5", text: "#064e3b" },
    "Demonstrationen & Konsile": { bg: "#fef3c7", text: "#78350f" },
    "Sonstiges": { bg: "#f3e8ff", text: "#581c87" },
  },
  positions: {
    "Frei": { bg: "#64748b", text: "#ffffff" },
    "Krank": { bg: "#ef4444", text: "#ffffff" },
    "Urlaub": { bg: "#22c55e", text: "#ffffff" },
    "Dienstreise": { bg: "#3b82f6", text: "#ffffff" },
    "Nicht verfügbar": { bg: "#f97316", text: "#ffffff" },
  }
};

// Helper: Convert hex color to ARGB format for Excel
const getArgb = (hex: string | undefined | null): string | null => {
  if (!hex) return null;
  const clean = hex.replace('#', '');
  return 'FF' + clean.toUpperCase();
};

// Helper: Format date for Excel header (German locale)
const formatDateHeader = (date: Date): string => {
  const dayNames = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const day = date.getDate().toString().padStart(2, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const year = date.getFullYear();
  const dayName = dayNames[date.getDay()];
  return `${day}.${month}.${year} (${dayName})`;
};

// ===== LOG A CLIENT-RENDERED EXPORT (PDF) =====
// The PDF is drawn in the browser, so the server never sees the file. The
// export itself is still person-related planning data, which makes it part of
// the accountability record (Art. 15) — the client reports it here so the
// audit trail stays complete next to the Excel export.
router.post('/export-log', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const extReq = req as ExtendedRequest;
    const dbPool = extReq.db || db;
    const body = req.body as Record<string, unknown>;
    const exportType = typeof body.exportType === 'string' ? body.exportType : 'schedule_pdf';
    const format = typeof body.format === 'string' ? body.format : 'pdf';
    const scope = (body.scope && typeof body.scope === 'object') ? body.scope as Record<string, unknown> : null;

    // Only the client-rendered plan exports are accepted, so the endpoint
    // cannot be used to write arbitrary audit entries.
    const allowedTypes = ['schedule_pdf', 'service_staffing_pdf', 'staff_plan_pdf', 'vacation_pdf'];
    if (!allowedTypes.includes(exportType)) {
      res.status(400).json({ error: 'Unbekannter Exporttyp' });
      return;
    }

    await logDataExport(dbPool, {
      actorId: extReq.user?.sub as string,
      exportType,
      format,
      scope,
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// ===== EXPORT SCHEDULE TO EXCEL =====
router.post('/export', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const extReq = req as ExtendedRequest;
    if (!extReq.db || !extReq.isCustomDb) {
      res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const { startDate, endDate, hiddenRows = [], nameMode, positions, includeLinkedWorkplaces } = body;

    if (!startDate || !endDate) {
      res.status(400).json({ error: 'Missing required parameters: startDate and endDate' });
      return;
    }

    const start = parseISO(String(startDate));
    const end = parseISO(String(endDate));
    const dbPool = extReq.db || db;

    // Which staff-name representation should appear in the exported cells?
    // Priority: explicit request override → tenant-wide SystemSetting →
    // legacy default ("Kürzel").
    let tenantNameMode: string | null = null;
    let tenantIncludeTimeslots: boolean = DEFAULT_SCHEDULE_EXPORT_INCLUDE_TIMESLOTS;
    let tenantNameLayout: string = DEFAULT_SCHEDULE_EXPORT_NAME_LAYOUT;
    let tenantIncludeDemoTimes: boolean = DEFAULT_SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES;
    try {
      const [settingRows] = await dbPool.execute(
        `SELECT \`key\`, value FROM SystemSetting WHERE \`key\` IN (?, ?, ?, ?)`,
        [SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY, SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY, SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY, SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY]
      ) as [Array<{ key?: string; value?: string | null }>, unknown];
      for (const row of settingRows) {
        if (row.key === SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY) {
          tenantNameMode = resolveScheduleExportNameMode(row.value);
        } else if (row.key === SCHEDULE_EXPORT_INCLUDE_TIMESLOTS_SETTING_KEY) {
          const parsed = resolveScheduleExportIncludeTimeslots(row.value);
          if (parsed !== null) tenantIncludeTimeslots = parsed;
        } else if (row.key === SCHEDULE_EXPORT_NAME_LAYOUT_SETTING_KEY) {
          const layout = resolveScheduleExportNameLayout(row.value);
          if (layout !== null) tenantNameLayout = layout;
        } else if (row.key === SCHEDULE_EXPORT_INCLUDE_DEMO_TIMES_SETTING_KEY) {
          const parsed = resolveScheduleExportIncludeDemoTimes(row.value);
          if (parsed !== null) tenantIncludeDemoTimes = parsed;
        }
      }
    } catch (e) {
      // SystemSetting table may not exist in all setups — keep defaults.
    }
    const effectiveNameMode = isScheduleNameMode(nameMode)
      ? String(nameMode)
      : (tenantNameMode ?? DEFAULT_SCHEDULE_EXPORT_NAME_MODE);

    // Fetch all required data from database
    let shiftRows = (extReq.db
      ? await listShiftEntriesWithCentralAbsences({
          tenantDb: dbPool,
          masterDb: db,
          filters: {
            date: {
              $gte: String(startDate),
              $lte: String(endDate),
            },
          },
          sort: 'date',
        })
      : (await dbPool.execute(
          `SELECT * FROM ShiftEntry WHERE date >= ? AND date <= ? ORDER BY date, \`order\``,
          [String(startDate), String(endDate)]
        ) as [ShiftRow[], unknown])[0]) as ShiftRow[];
    shiftRows = await filterExportShiftRows(extReq, dbPool, shiftRows);

    const [doctorRows] = await dbPool.execute(`SELECT * FROM Doctor`) as [DoctorRow[], unknown];
    const [workplaceRows] = await dbPool.execute(`SELECT * FROM Workplace ORDER BY \`order\``) as [WorkplaceRow[], unknown];

    // Timeslots — used to export the shift time under the staff name
    // (mirrors the week-plan time display). Table may not exist in old setups.
    let timeslotRows: Array<{ id: string; workplace_id?: string; start_time?: string; end_time?: string }> = [];
    try {
      const [rows] = await dbPool.execute(
        `SELECT id, workplace_id, start_time, end_time FROM WorkplaceTimeslot`
      ) as [Array<Record<string, unknown>>, unknown];
      timeslotRows = rows as unknown as Array<{ id: string; workplace_id?: string; start_time?: string; end_time?: string }>;
    } catch (e) {
      // WorkplaceTimeslot table may not exist in all setups
    }
    const timeslotById = new Map<string, { workplace_id?: string; start_time?: string; end_time?: string }>();
    for (const timeslot of timeslotRows) {
      if (timeslot.id) timeslotById.set(String(timeslot.id), timeslot);
    }

    const [noteRows] = await dbPool.execute(
      `SELECT * FROM ScheduleNote WHERE date >= ? AND date <= ?`,
      [String(startDate), String(endDate)]
    ) as [NoteRow[], unknown];

    // Try to get color settings (may not exist in all setups)
    let colorSettings: ColorRow[] = [];
    try {
      const [colorRows] = await dbPool.execute(`SELECT * FROM ColorSetting`) as [ColorRow[], unknown];
      colorSettings = colorRows;
    } catch (e) {
      console.log('ColorSetting table not available, using defaults');
    }

    // Fetch schedule blocks (locked cells)
    let blockRows: BlockRow[] = [];
    try {
      const [rows] = await dbPool.execute(
        `SELECT * FROM ScheduleBlock WHERE date >= ? AND date <= ?`,
        [String(startDate), String(endDate)]
      ) as [BlockRow[], unknown];
      blockRows = rows;
    } catch (e) {
      // ScheduleBlock table may not exist yet
    }

    // Separate blocks (locked cells) from infos (informational notes)
    // type='block' = cell is locked, type='info' = cell has a note
    const blockEntries = blockRows.filter(b => b.type !== 'info');
    const infoEntries = blockRows.filter(b => b.type === 'info');

    // Build block lookup map: "date|position" → reason (only locked cells)
    const blockMap = new Map<string, string>();
    for (const block of blockEntries) {
      const dateStr = block.date instanceof Date ? format(block.date, 'yyyy-MM-dd') : String(block.date).substring(0, 10);
      const key = `${dateStr}|${block.position}`;
      blockMap.set(key, block.reason || 'Gesperrt');
    }

    // Build info lookup map: "date|position" → reason (informational notes)
    const infoMap = new Map<string, string>();
    for (const info of infoEntries) {
      const dateStr = info.date instanceof Date ? format(info.date, 'yyyy-MM-dd') : String(info.date).substring(0, 10);
      const key = `${dateStr}|${info.position}`;
      infoMap.set(key, info.reason || '');
    }

    // Helper: Get color for a name and category
    const getColor = (name: string, category: string): { bg: string | null; text: string | null } => {
      // 1. Check custom setting
      const setting = colorSettings.find(s => s.name === name && s.category === category);
      if (setting) {
        return { bg: getArgb(setting.bg_color), text: getArgb(setting.text_color) };
      }
      // 2. Check defaults
      let def: { bg: string; text: string } | null = null;
      if (category === 'section') def = DEFAULT_COLORS.sections[name] as { bg: string; text: string } | undefined ?? null;
      if (category === 'position') def = DEFAULT_COLORS.positions[name] as { bg: string; text: string } | undefined ?? null;

      if (def) {
        return { bg: getArgb(def.bg), text: getArgb(def.text) };
      }
      // 3. Fallback
      return { bg: 'FFFFFFFF', text: 'FF000000' };
    };

    // Setup Rows - static absences and workplaces by category
    const sortedWorkplaces = workplaceRows.sort((a, b) => (a.order || 0) - (b.order || 0));
    const workplaceByName = new Map<string, WorkplaceRow>();
    for (const wp of sortedWorkplaces) {
      if (wp.name) workplaceByName.set(String(wp.name), wp);
    }

    // User-defined workplace categories from the workplace_categories SystemSetting
    let customCategoryNames: string[] = [];
    // Panel order configured in the Wochenplan (Panel-Konfiguration).
    let sectionOrder: string[] = [];
    try {
      const [settingRows] = await dbPool.execute(
        `SELECT \`key\`, value FROM SystemSetting WHERE \`key\` IN ('workplace_categories', 'section_config')`
      ) as [Array<{ key?: string; value?: string | null }>, unknown];
      for (const row of settingRows) {
        if (row.key === 'workplace_categories') {
          customCategoryNames = parseWorkplaceCategories(row.value);
        } else if (row.key === 'section_config') {
          sectionOrder = parseSectionOrder(row.value);
        }
      }
    } catch (e) {
      // SystemSetting table may not exist in all setups
    }

    // Build sections dynamically so user-defined categories and orphaned
    // positions are exported too (mirrors the frontend section logic).
    const sections = buildScheduleSections({
      workplaces: sortedWorkplaces,
      customCategoryNames,
      shiftPositions: shiftRows.map((s) => normalizeScheduleRowPosition(s.position)),
      sectionOrder,
    });

    // Prepare Days array
    const days: Date[] = [];
    let curr = new Date(start);
    while (curr <= end) {
      days.push(new Date(curr));
      curr = addDays(curr, 1);
    }

    // The Dienstbesetzung shows a subset of positions (the Dienste columns).
    // An explicit list keeps the exported file in sync with what that page
    // displays instead of dumping every section of the week plan.
    const exportSections = filterSectionsByPositions(sections, Array.isArray(positions) ? positions as string[] : null);

    // Linked workplaces (day view split panel): when the client asks for it,
    // each partner workplace gets its own column after the day columns —
    // mirroring the inline split panel in the day view, where every partner
    // has a name column beside the own cell.
    let linkedShiftsByOwnName = new Map<string, LinkedWorkplacePartnerShifts[]>();
    if (includeLinkedWorkplaces) {
      try {
        const activeTenantId = await resolveTenantIdFromToken(db, req.headers['x-db-token'] as string | undefined);
        const visibility = await loadScheduleVisibility(db, String(extReq.user?.sub ?? ''));
        if (visibility.isAdmin === true || visibility.allowed) {
          linkedShiftsByOwnName = await loadLinkedWorkplaceShiftsForTenant(
            db,
            activeTenantId,
            String(startDate),
            String(endDate),
            visibility.isAdmin === true
          );
        }
      } catch (e) {
        // Linked workplaces are an additive enhancement — never fail the
        // whole export because a partner tenant could not be reached.
        console.error('[schedule-export] Failed to load linked workplace shifts:', (e as Error).message);
      }
    }
    const linkedColumns = buildLinkedExportColumns(linkedShiftsByOwnName);

    // Create Workbook
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Wochenplan');

    // Setup Columns
    sheet.columns = [
      { header: 'Position / Datum', key: 'pos', width: 35 },
      ...days.map((d, i) => ({ header: formatDateHeader(d), key: `day_${i}`, width: EXPORT_DAY_COLUMN_WIDTH })),
      ...linkedColumns.map((col, i) => ({ header: col.header, key: `linked_${i}`, width: EXPORT_DAY_COLUMN_WIDTH }))
    ];

    // Style Header Row
    const headerRow = sheet.getRow(1);
    headerRow.height = 25;
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
      };
    });

    // Helper: Normalize date to string format yyyy-MM-dd
    const normalizeDate = (date: string | Date | null | undefined): string => {
      if (!date) return '';
      if (typeof date === 'string') return date.substring(0, 10);
      if (date instanceof Date) return format(date, 'yyyy-MM-dd');
      return String(date).substring(0, 10);
    };

    // Helper: Get content for a position and date
    const findContent = (posName: string, dateStr: string): string => {
      if (posName === "Sonstiges") {
        const note = noteRows.find(n => normalizeDate(n.date) === dateStr && n.position === posName);
        return note ? (note.content || '') : "";
      }
      // Staff of one position/day in shift order (Früh → Spät → Nacht), the
      // same order the week plan shows — otherwise the file would contradict
      // the screen it was created from. A cell the planner ordered by hand
      // (`order_manual`) keeps that order instead.
      const exportWorkplace = workplaceByName.get(posName);
      const orderByStart = compareShiftsByStartTime(
        (shift) => getShiftStartTime(shift, timeslotById, exportWorkplace),
      );
      const cellShiftsRaw = shiftRows
        .filter(s => normalizeDate(s.date) === dateStr && normalizeScheduleRowPosition(s.position) === posName);
      const manualOrder = cellShiftsRaw.some(s => Number(s.order_manual) === 1);
      const cellShifts = [...cellShiftsRaw].sort(
        manualOrder ? (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) : orderByStart,
      );

      // Entry text per staff member: the name, and — when the tenant-wide
      // export setting enables it — the shift time (von-bis) from the
      // week plan's timeslot display.
      const workplace = exportWorkplace;
      const isInline = tenantNameLayout === 'inline';
      const cellLines: string[] = [];
      for (const s of cellShifts) {
        const doc = doctorRows.find(d => String(d.id) === String(s.doctor_id));
        // Shifts whose staff record no longer exists (deleted doctor / orphaned
        // doctor_id) are skipped entirely — mirroring the schedule board, which
        // renders nothing for an unresolvable staff instead of a placeholder.
        if (!doc) continue;
        const nameLabel = getScheduleNameLabel(doc, effectiveNameMode);
        const timeLabel = tenantIncludeTimeslots ? getShiftTimeLabel(s, timeslotById, workplace) : null;
        if (isInline) {
          // "nebeneinander": all staff share one line.
          cellLines.push(timeLabel ? `${nameLabel} ${timeLabel}` : nameLabel);
        } else {
          // "untereinander" (legacy default): name on its own line,
          // the time below it.
          cellLines.push(nameLabel);
          if (timeLabel) cellLines.push(timeLabel);
        }
      }
      const ownText = cellLines.join(isInline ? ", " : "\n");
      return ownText;
    };

    // Add Rows for each section
    exportSections.forEach(section => {
      if (section.rows.length === 0) return;

      // Section Header Row
      const sectionRow = sheet.addRow([section.title]);
      const secColors = getColor(section.title, 'section');

      sectionRow.height = 25;
      sectionRow.font = { bold: true, color: { argb: secColors.text || 'FF000000' } };
      sectionRow.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: secColors.bg || 'FFFFFFFF' } };
      sectionRow.getCell(1).alignment = { vertical: 'middle' };

      // Merge section header across all columns
      try {
        sheet.mergeCells(sectionRow.number, 1, sectionRow.number, days.length + 1 + linkedColumns.length);
      } catch (e) {} // ignore if fail

      // Apply border/fill to the merged cell
      sectionRow.eachCell(cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: secColors.bg || 'FFFFFFFF' } };
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      });

      // Data Rows for each position in section
      section.rows.forEach((rowName: string) => {
        if ((hiddenRows as string[]).includes(rowName)) return;

        // Demonstrationen & Konsile keep their time as free text on the
        // workplace instead of a timeslot, and the week plan shows it next to
        // the row name — mirror that hint in the export when enabled.
        const rowWorkplace = workplaceByName.get(rowName);
        const demoTimeLabel = tenantIncludeDemoTimes && rowWorkplace?.category === DEMO_CONSULT_CATEGORY
          ? getDemoTimeLabel(rowWorkplace)
          : null;

        const rowData: Record<string, string> = {
          pos: demoTimeLabel ? `${rowName} (${demoTimeLabel})` : rowName
        };
        days.forEach((day, i) => {
          const dateStr = format(day, 'yyyy-MM-dd');
          rowData[`day_${i}`] = findContent(rowName, dateStr);
        });
        // Linked workplace columns: the partner's staffing for the exported
        // day(s), or empty when this row is not linked to that partner
        // (mirrors the day view, where only linked rows show a partner cell).
        if (linkedColumns.length > 0) {
          const partners = linkedShiftsByOwnName.get(rowName) || [];
          linkedColumns.forEach((col, i) => {
            const partner = partners.find((p) => String(p.tenant_id) === String(col.tenant_id) && p.workplace_name === col.workplace_name);
            if (!partner) return;
            const lines = days.flatMap((day) =>
              buildLinkedWorkplaceShiftLines(partner, format(day, 'yyyy-MM-dd'), tenantIncludeTimeslots)
            );
            if (lines.length > 0) rowData[`linked_${i}`] = lines.join('\n');
          });
        }

        const r = sheet.addRow(rowData);
        if (rowName !== "Sonstiges") {
          r.height = 20;
        }

        // Style first cell (Row Label)
        const firstCell = r.getCell(1);

        // Determine color for position
        let posColors = { bg: secColors.bg || 'FFFFFFFF', text: secColors.text || 'FF000000' };

        // Check specific position color settings
        const posSetting = colorSettings.find(s => s.name === rowName && s.category === 'position');
        if (posSetting) {
          posColors = { bg: getArgb(posSetting.bg_color) || 'FFFFFFFF', text: getArgb(posSetting.text_color) || 'FF000000' };
        } else if (DEFAULT_COLORS.positions[rowName]) {
          const def = DEFAULT_COLORS.positions[rowName];
          posColors = { bg: getArgb(def.bg) || 'FFFFFFFF', text: getArgb(def.text) || 'FF000000' };
        }

        firstCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: posColors.bg } };
        firstCell.font = { color: { argb: posColors.text }, bold: true };
        firstCell.alignment = { vertical: 'middle', wrapText: false };

        // Style Data Cells
        const cellValues: string[] = [];
        r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = {
            top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' }
          };
          if (colNumber > 1) {
            cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
            if (typeof cell.value === 'string') cellValues.push(cell.value);
            const dayIndex = colNumber - 2;
            if (dayIndex >= 0 && dayIndex < days.length) {
              const dateStr = format(days[dayIndex], 'yyyy-MM-dd');
              const blockKey = `${dateStr}|${rowName}`;
              // Blocked cell — overwrite content with lock indicator
              const blockReason = blockMap.get(blockKey);
              if (blockReason) {
                cell.value = `🔒 ${blockReason}`;
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                cell.font = { color: { argb: 'FF991B1B' }, italic: true };
              }
              // Info note — add as Excel comment without overwriting content
              const infoReason = infoMap.get(blockKey);
              if (infoReason) {
                cell.note = infoReason;
              }
            }
          }
        });

        // Auto-fit the row height so stacked names and wrapped long names
        // (one line per entry) stay fully visible instead of being clipped.
        const rowHeight = calculateScheduleRowHeight(cellValues, Number(r.height) || undefined);
        if (rowHeight !== undefined) {
          r.height = rowHeight;
        }
      });
    });

    // Generate buffer and convert to base64
    const buffer = await workbook.xlsx.writeBuffer();
    const base64 = Buffer.from(buffer).toString('base64');

    // P4: an export of person-related planning data is part of the
    // accountability record (Art. 15). Logged only once the file was built.
    await logDataExport(dbPool, {
      actorId: extReq.user?.sub as string,
      exportType: 'schedule_excel',
      format: 'xlsx',
      scope: { from: String(startDate), to: String(endDate) },
    });

    // Return as JSON with base64 file (matching old Base44 format)
    res.json({ file: base64 });

  } catch (error) {
    console.error('Export error:', error);
    next(error);
  }
});

// ===== EXPORT MITARBEITERPLAN TO EXCEL =====
// Rows are employees, columns are days — the Mitarbeiterplan reads the same
// shift table as the Wochenplan but with the axes swapped, so it cannot use
// the position-major export above.
router.post('/export-staff-plan', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const extReq = req as ExtendedRequest;
    if (!extReq.db || !extReq.isCustomDb) {
      res.status(403).json({ error: 'Mandant konnte nicht aufgelöst werden.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const { startDate, endDate, nameMode, labelMode, positionLabels, legend } = body;

    if (!startDate || !endDate) {
      res.status(400).json({ error: 'Missing required parameters: startDate and endDate' });
      return;
    }

    const start = parseISO(String(startDate));
    const end = parseISO(String(endDate));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      res.status(400).json({ error: 'Ungültiges Datumsformat' });
      return;
    }

    // Cell labels: "full" writes the position name, "abbreviation" writes the
    // planner's short label. The abbreviation rules live in the frontend
    // (`utils/shiftAbbreviation`), so the client sends the resolved map — the
    // server only applies it. Anything malformed falls back to the full name.
    const labelModeValue = labelMode === 'abbreviation' ? 'abbreviation' : 'full';
    const labelMap = labelModeValue === 'abbreviation'
      ? parsePositionLabels(positionLabels)
      : new Map<string, string>();

    // The legend only makes sense for abbreviations — in "ausgeschrieben" mode
    // the cells already carry the full service name.
    const legendEntries = labelModeValue === 'abbreviation' ? parseLegend(legend) : [];
    const dbPool = extReq.db || db;

    let shiftRows = (extReq.db
      ? await listShiftEntriesWithCentralAbsences({
          tenantDb: dbPool,
          masterDb: db,
          filters: { date: { $gte: String(startDate), $lte: String(endDate) } },
          sort: 'date',
        })
      : (await dbPool.execute(
          `SELECT * FROM ShiftEntry WHERE date >= ? AND date <= ? ORDER BY date, \`order\``,
          [String(startDate), String(endDate)]
        ) as [ShiftRow[], unknown])[0]) as ShiftRow[];
    shiftRows = await filterExportShiftRows(extReq, dbPool, shiftRows);

    const [doctorRows] = await dbPool.execute(
      `SELECT * FROM Doctor ORDER BY \`order\``
    ) as [DoctorRow[], unknown];
    const exportVisibility = await loadScheduleVisibility(db, String(extReq.user?.sub ?? ''));
    const canViewOtherDoctors = exportVisibility.isAdmin === true || exportVisibility.allowed;
    const visibleDoctorRows = canViewOtherDoctors
      ? doctorRows
      : exportVisibility.doctorId == null
        ? []
        : doctorRows.filter((doctor) => String(doctor.id) === String(exportVisibility.doctorId));

    // Planner notes of the exported range. The table is created by the tenant
    // base schema; a tenant that has not run it yet must still get its plan, so
    // a missing table only drops the notes instead of failing the export.
    let noteRows: Array<Record<string, unknown>> = [];
    try {
      [noteRows] = await dbPool.execute(
        `SELECT doctor_id, date, content FROM StaffPlanCellNote WHERE date >= ? AND date <= ?`,
        [String(startDate), String(endDate)]
      ) as unknown as [Array<Record<string, unknown>>, unknown];
    } catch (error) {
      console.warn('[staff-plan export] StaffPlanCellNote unavailable:', (error as Error).message);
    }
    const visibleNoteRows = canViewOtherDoctors
      ? noteRows
      : exportVisibility.doctorId == null
        ? []
        : noteRows.filter((note) => String(note.doctor_id) === String(exportVisibility.doctorId));

    // Staff-name representation: the request may override the tenant default,
    // exactly like the Wochenplan export does.
    let tenantNameMode: string | null = null;
    try {
      const [settingRows] = await dbPool.execute(
        `SELECT \`key\`, value FROM SystemSetting WHERE \`key\` = ?`,
        [SCHEDULE_EXPORT_NAME_MODE_SETTING_KEY]
      ) as [Array<{ key?: string; value?: string | null }>, unknown];
      tenantNameMode = resolveScheduleExportNameMode(settingRows[0]?.value);
    } catch (e) {
      // SystemSetting table may not exist in all setups — keep defaults.
    }
    const effectiveNameMode = isScheduleNameMode(nameMode)
      ? String(nameMode)
      : (tenantNameMode ?? DEFAULT_SCHEDULE_EXPORT_NAME_MODE);

    // Day columns
    const dates: string[] = [];
    const dayLabels: string[] = [];
    let cursor = new Date(start);
    while (cursor <= end) {
      dates.push(format(cursor, 'yyyy-MM-dd'));
      dayLabels.push(formatDateHeader(cursor));
      cursor = addDays(cursor, 1);
    }

    const rows = buildStaffPlanMatrix({
      doctors: visibleDoctorRows,
      dates,
      shifts: shiftRows,
      notes: visibleNoteRows as Array<{ doctor_id?: string | number | null; date: string; content?: string | null }>,
      labelFor: (doctor) => getScheduleNameLabel(
        { name: doctor.name ?? undefined, initials: doctor.initials ?? undefined },
        effectiveNameMode,
      ),
      labelForPosition: (position) => labelMap.get(position) ?? position,
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Mitarbeiterplan');

    sheet.columns = [
      { header: 'Mitarbeiter', key: 'staff', width: 28 },
      ...dates.map((_, index) => ({ header: dayLabels[index], key: `day_${index}`, width: EXPORT_DAY_COLUMN_WIDTH })),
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
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      });

      const wrappedHeight = calculateScheduleRowHeight(
        row.cells.filter((value) => value.length > 0),
        undefined,
      );
      if (wrappedHeight !== undefined) {
        excelRow.height = wrappedHeight;
      }
    }

    // Legend below the matrix: the cells carry abbreviations, so the reader
    // needs the mapping in the same file. One entry per row — a single
    // concatenated line would overflow the 20-character day columns.
    if (legendEntries.length > 0) {
      sheet.addRow([]);

      const legendHeader = sheet.addRow(['Legende']);
      legendHeader.font = { bold: true };
      legendHeader.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

      for (const entry of legendEntries) {
        sheet.addRow([entry]);
      }
    }

    // Freeze the name column so long ranges stay readable when scrolling.
    sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();
    const base64 = Buffer.from(buffer).toString('base64');

    await logDataExport(dbPool, {
      actorId: extReq.user?.sub as string,
      exportType: 'staff_plan_excel',
      format: 'xlsx',
      scope: { from: String(startDate), to: String(endDate) },
    });

    res.json({ file: base64 });
  } catch (error) {
    console.error('Staff plan export error:', error);
    next(error);
  }
});

// ===== SEND SCHEDULE NOTIFICATIONS =====
router.post('/notify', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const { scheduleId, type } = body;

    // Placeholder - implement actual notification logic
    // Could use email service, push notifications, etc.

    res.json({ success: true, message: 'Notifications sent' });
  } catch (error) {
    next(error);
  }
});

export default router;
