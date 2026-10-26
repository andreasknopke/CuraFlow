/**
 * Plain-text lines for the linked workplaces' staffing, used by the
 * client-side PDF export in day view. Mirrors the inline split panel
 * (see useCellRenderers.renderLinkedWorkplacesPanel) and the server-side
 * buildLinkedWorkplaceCellLines used by the Excel export.
 */

export interface LinkedExportShift {
  date: string | null;
  doctor_name: string;
  start_time: string | null;
  end_time: string | null;
}

export interface LinkedExportPartner {
  tenant_id: string;
  workplace_name: string;
  shifts: LinkedExportShift[];
}

/**
 * Format one partner workplace's shifts for a date as `Name (HH:MM–HH:MM)`
 * fragments (comma-joined when multiple staff share the workplace).
 */
function formatPartnerEntry(partner: LinkedExportPartner, dateStr: string): string {
  const shifts = (partner.shifts || []).filter((s) => s.date === dateStr);
  if (shifts.length === 0) return `${partner.workplace_name}: nicht besetzt`;
  const entries = shifts.map((s) => {
    let timePart = '';
    if (s.start_time && s.end_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)}–${String(s.end_time).slice(0, 5)})`;
    } else if (s.start_time) {
      timePart = ` (${String(s.start_time).slice(0, 5)})`;
    }
    return `${s.doctor_name}${timePart}`;
  });
  return `${partner.workplace_name}: ${entries.join(', ')}`;
}

/**
 * Build the linked-workplace lines appended to a PDF cell in day view.
 * Only partners from OTHER tenants are included (own-tenant partners are
 * already regular rows in the plan), matching the panel's filtering.
 * Returns [] when there is nothing to show.
 */
export function buildLinkedWorkplacePdfLines(
  partners: LinkedExportPartner[] | undefined,
  dateStr: string,
  activeTenantId: string | null
): string[] {
  if (!partners || partners.length === 0) return [];
  const visible = activeTenantId
    ? partners.filter((p) => String(p.tenant_id) !== String(activeTenantId))
    : partners;
  return visible.map((partner) => formatPartnerEntry(partner, dateStr));
}
