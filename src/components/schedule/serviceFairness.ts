/**
 * Service fairness — the single owner of the 4-week foreground/background/
 * weekend service counting used to balance AutoFill and to preview its effect.
 *
 * This counting was previously triplicated and had silently diverged:
 *  - autoFillEngine classified FG/BG by `service_type` (with a legacy
 *    order-based fallback) and counted weekends only for FG services;
 *  - the ScheduleBoard preview used the legacy "first=FG, second=BG by order"
 *    convention and counted weekends for both FG and BG.
 * So the preview could show different numbers than the engine actually decided.
 *
 * These functions are the one definition. The engine and the preview both call
 * them, so the preview mirrors the engine's real decision.
 */

/** Minimal shape of a workplace needed for service classification. */
export interface ServiceWorkplace {
    name: string;
    category?: string;
    order?: number | null;
    /** 1 = Vordergrund (Bereitschaft), 2 = Hintergrund (Rufbereitschaft), 3/4 = other. */
    service_type?: number | null;
}

/** Minimal shape of a shift needed for service counting. */
export interface ServiceShift {
    doctor_id?: string | null;
    position: string;
    date: string;
    isPreview?: boolean;
}

export type ServiceType = 'fg' | 'bg' | 'other';

/** Result of classifying a tenant's service workplaces into FG/BG. */
export interface ServiceClassification {
    foregroundPositions: Set<string>;
    backgroundPositions: Set<string>;
    /** Single representative names (first of each set), for legacy consumers. */
    foregroundPosition: string | null;
    backgroundPosition: string | null;
    getServiceType: (positionName: string) => ServiceType;
}

/** Per-doctor service counts within the 4-week window. */
export type ServiceHistory = Record<string, { fg: number; bg: number; weekend: number }>;

/** Format a Date as a local `yyyy-MM-dd` string (no timezone drift). */
function toDateString(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Classify a tenant's `Dienste` workplaces into foreground/background position
 * name sets. Authoritative source is `service_type` (1 = FG, 2 = BG); when no
 * workplace carries a service_type, fall back to the legacy convention (first
 * by order = FG, the rest = BG).
 */
export function classifyServicePositions(
    workplaces: ServiceWorkplace[],
): ServiceClassification {
    const serviceWorkplaces = workplaces.filter(w => w.category === 'Dienste');
    const sortedServices = [...serviceWorkplaces].sort((a, b) => (a.order || 0) - (b.order || 0));

    const foregroundPositions = new Set(
        serviceWorkplaces.filter(w => w.service_type === 1).map(w => w.name),
    );
    const backgroundPositions = new Set(
        serviceWorkplaces.filter(w => w.service_type === 2).map(w => w.name),
    );

    // Legacy fallback: no service_type set anywhere → first = FG, rest = BG.
    if (foregroundPositions.size === 0 && backgroundPositions.size === 0 && sortedServices.length > 0) {
        foregroundPositions.add(sortedServices[0].name);
        sortedServices.slice(1).forEach(w => backgroundPositions.add(w.name));
    }

    const getServiceType = (positionName: string): ServiceType => {
        if (foregroundPositions.has(positionName)) return 'fg';
        if (backgroundPositions.has(positionName)) return 'bg';
        return 'other';
    };

    return {
        foregroundPositions,
        backgroundPositions,
        foregroundPosition: [...foregroundPositions][0] || null,
        backgroundPosition: [...backgroundPositions][0] || null,
        getServiceType,
    };
}

/**
 * Count each doctor's foreground/background/weekend services within an inclusive
 * `[windowStartStr, windowEndStr]` date window (yyyy-MM-dd). Weekend counts only
 * foreground services (the engine's rule). Preview shifts are ignored.
 */
export function computeServiceHistory(
    shifts: ServiceShift[],
    classification: ServiceClassification,
    windowStartStr: string,
    windowEndStr: string,
): ServiceHistory {
    const history: ServiceHistory = {};
    const get = (docId: string) => {
        if (!history[docId]) history[docId] = { fg: 0, bg: 0, weekend: 0 };
        return history[docId];
    };

    for (const s of shifts) {
        if (s.date < windowStartStr || s.date > windowEndStr) continue;
        if (s.isPreview) continue;
        if (!s.doctor_id) continue;
        const h = get(s.doctor_id);
        const svcType = classification.getServiceType(s.position);
        if (svcType === 'fg') {
            h.fg++;
            const day = new Date(s.date + 'T00:00:00').getDay();
            if (day === 0 || day === 6) h.weekend++;
        } else if (svcType === 'bg') {
            h.bg++;
        }
    }
    return history;
}

/**
 * Compute the inclusive 4-week window for a set of planning dates: three weeks
 * before the earliest date through the latest date. Returns formatted strings.
 */
export function computeFourWeekWindow(
    planningDates: string[],
): { windowStartStr: string; windowEndStr: string } {
    const sorted = [...planningDates].sort();
    const first = new Date(sorted[0] + 'T00:00:00');
    first.setDate(first.getDate() - 21); // 3 weeks back
    return {
        windowStartStr: toDateString(first),
        windowEndStr: sorted[sorted.length - 1],
    };
}
