/**
 * Pure helpers for multi-service wish submissions ("Dienstwünsche für mehrere
 * Dienste"). Kept free of React/API code so the submission logic is unit
 * testable.
 */

export interface WishPositionOption {
  /** Tab key: local workplace name or `ct:<shared_workplace_id>`. */
  value: string;
  /** Display label (already stripped of the "Dienst " prefix for ct: tabs). */
  label: string;
}

export interface WishApprovalRules {
  service_requires_approval?: boolean;
  no_service_requires_approval?: boolean;
  /** position → requires approval override (by position name / tab key). */
  position_overrides?: Record<string, boolean>;
  auto_create_shift_on_approval?: boolean;
}

export interface ApprovalSettingLike {
  key: string;
  value?: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Parse the `wish_approval_rules` system setting; undefined when absent/invalid. */
export const parseApprovalRules = (
  settings: ApprovalSettingLike[],
): WishApprovalRules | undefined => {
  const raw = settings.find((s) => s.key === 'wish_approval_rules')?.value;
  if (!raw) return undefined;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;

    const overrides = parsed.position_overrides;
    const positionOverrides: Record<string, boolean> | undefined = (() => {
      if (!isRecord(overrides)) return undefined;
      const result: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(overrides)) {
        if (typeof value === 'boolean') result[key] = value;
      }
      return Object.keys(result).length > 0 ? result : undefined;
    })();

    return {
      service_requires_approval:
        typeof parsed.service_requires_approval === 'boolean'
          ? parsed.service_requires_approval
          : undefined,
      no_service_requires_approval:
        typeof parsed.no_service_requires_approval === 'boolean'
          ? parsed.no_service_requires_approval
          : undefined,
      position_overrides: positionOverrides,
      auto_create_shift_on_approval:
        typeof parsed.auto_create_shift_on_approval === 'boolean'
          ? parsed.auto_create_shift_on_approval
          : undefined,
    };
  } catch {
    return undefined;
  }
};

/**
 * Effective status for a NEW service wish (non-admin submit). Admins always
 * decide explicitly in the dialog.
 */
export const getServiceWishStatus = (
  position: string,
  rules: WishApprovalRules | undefined,
  isAdmin: boolean,
): 'pending' | 'approved' => {
  if (isAdmin) return 'pending';
  if (!rules) return 'pending'; // default: approval required
  const override = rules.position_overrides?.[position];
  if (override !== undefined) return override ? 'pending' : 'approved';
  return rules.service_requires_approval === false ? 'approved' : 'pending';
};

/** Effective status for a NEW "Kein Dienst" wish (non-admin submit). */
export const getNoServiceWishStatus = (
  rules: WishApprovalRules | undefined,
  isAdmin: boolean,
): 'pending' | 'approved' => {
  if (isAdmin) return 'pending';
  if (!rules) return 'pending';
  return rules.no_service_requires_approval === false ? 'approved' : 'pending';
};

/** One desired WishRequest row: date × (position | no_service). */
export interface WishSubmissionTarget {
  date: string; // 'yyyy-MM-dd'
  position: string | null; // null for no_service
  type: 'service' | 'no_service';
}

export interface ExistingWishLike {
  id: string;
  date: string;
  type: string;
  position?: string | null;
}

export interface WishSubmissionDiff {
  create: WishSubmissionTarget[];
  update: Array<WishSubmissionTarget & { id: string }>;
  delete: Array<{ id: string }>;
}

/** Identity key: date + position (null position for no_service). */
const wishKey = (date: string, position: string | null) => `${date}|${position ?? ''}`;

/**
 * Compute the diff between the currently stored wishes (for the relevant
 * doctor/dates) and the desired target set.
 *
 * Semantics (per-day wish-set replacement):
 * - A target matching an existing wish (same date + position) becomes an
 *   UPDATE (row keeps its id).
 * - A target without a match becomes a CREATE.
 * - Existing wishes of the affected dates that are no longer desired are
 *   DELETEd — including the opposite type: selecting services removes an
 *   existing no_service wish of those days and vice versa.
 * - `orphanIds` are always deleted unless they were updated (used for the
 *   dialog's previously-open wish whose date fell outside the chosen range).
 */
export const buildSubmissionDiff = (
  existingWishes: ExistingWishLike[],
  targets: WishSubmissionTarget[],
  orphanIds: string[] = [],
): WishSubmissionDiff => {
  const diff: WishSubmissionDiff = { create: [], update: [], delete: [] };

  const existingByKey = new Map<string, ExistingWishLike>();
  for (const w of existingWishes) {
    const pos = w.type === 'no_service' ? null : (w.position ?? null);
    existingByKey.set(wishKey(w.date, pos), w);
  }

  for (const target of targets) {
    const key = wishKey(target.date, target.position);
    const existing = existingByKey.get(key);
    if (existing) {
      diff.update.push({ ...target, id: existing.id });
      existingByKey.delete(key);
    } else {
      diff.create.push(target);
    }
  }

  const targetDates = new Set(targets.map((t) => t.date));
  const orphanSet = new Set(orphanIds);
  for (const w of existingByKey.values()) {
    if (targetDates.has(w.date) || orphanSet.has(w.id)) {
      diff.delete.push({ id: w.id });
    }
  }

  return diff;
};
