/**
 * Plain-text columns for the linked workplaces' staffing, used by the
 * client-side PDF export in day view. Mirrors the inline split panel
 * (see useCellRenderers.renderLinkedWorkplacesPanel) and the server-side
 * column logic used by the Excel export: each partner workplace becomes an
 * extra column whose header is the partner workplace name.
 */

export interface LinkedExportShift {
  date: string | null;
  doctor_name: string;
  start_time: string | null;
  end_time: string | null;
}

export interface LinkedExportPartner {
  tenant_id: string;
  tenant_name?: string;
  workplace_name: string;
  shifts: LinkedExportShift[];
}

export interface LinkedExportColumn {
  tenant_id: string;
  workplace_name: string;
  /** Column header: workplace name, tenant-qualified when names collide. */
  header: string;
}

/**
 * Derive the stable set of linked-workplace PDF columns from the
 * per-workplace partner map (day view): one column per distinct
 * (tenant, workplace) partner from OTHER tenants, sorted by header.
 * Workplace names used by more than one tenant are disambiguated with
 * the tenant name.
 */
export function buildLinkedExportColumns(
  linksByOwnName: Record<string, LinkedExportPartner[]>,
  activeTenantId: string | null
): LinkedExportColumn[] {
  const seen = new Map<string, LinkedExportColumn>();
  const nameCounts = new Map<string, number>();
  const tenantNames = new Map<string, string>();
  for (const partners of Object.values(linksByOwnName)) {
    for (const partner of partners || []) {
      if (activeTenantId && String(partner.tenant_id) === String(activeTenantId)) continue;
      const key = `${partner.tenant_id}|${partner.workplace_name}`;
      if (!seen.has(key)) {
        seen.set(key, { tenant_id: partner.tenant_id, workplace_name: partner.workplace_name, header: partner.workplace_name });
        nameCounts.set(partner.workplace_name, (nameCounts.get(partner.workplace_name) || 0) + 1);
        if (partner.tenant_name) tenantNames.set(key, partner.tenant_name);
      }
    }
  }
  const columns = [...seen.values()];
  for (const column of columns) {
    if ((nameCounts.get(column.workplace_name) || 0) > 1) {
      const tenantName = tenantNames.get(`${column.tenant_id}|${column.workplace_name}`);
      column.header = tenantName ? `${column.workplace_name} (${tenantName})` : column.workplace_name;
    }
  }
  return columns.sort((a, b) => a.header.localeCompare(b.header));
}

/**
 * Format one partner workplace's shifts for one date as plain text lines
 * for an export cell, e.g. `Dr. X (07:00–15:00)` or `nicht besetzt`.
 * The partner workplace name is NOT included — it is the column header,
 * mirroring the day view's split panel.
 */
export function buildLinkedWorkplaceShiftLines(
  partner: LinkedExportPartner | undefined,
  dateStr: string
): string[] {
  if (!partner) return [];
  const shifts = (partner.shifts || []).filter((s) => s.date === dateStr);
  if (shifts.length === 0) return ['nicht besetzt'];
  return shifts.map((s) => {
    let timePart = '';
    if (s.start_time && s.end_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)}–${String(s.end_time).slice(0, 5)})`;
    } else if (s.start_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)})`;
    }
    return `${s.doctor_name}${timePart}`;
  });
}
