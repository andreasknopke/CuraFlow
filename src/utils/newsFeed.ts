/**
 * CuraFlow — News feed aggregation
 *
 * Turns the raw "what changed for me" sources into one grouped list so the
 * dashboard can show *what* is new instead of a single red dot. Pure and
 * framework-free, so the grouping/rules are unit-testable.
 *
 * Sources (all carry their own read flag):
 *  - `ShiftNotification.acknowledged` — shift/plan changes
 *  - `WishRequest.user_viewed`        — wish decisions
 *  - `AbsenceRequest.user_viewed`     — absence decisions
 *
 * @module utils/newsFeed
 */

/** The kinds of items that can appear in the feed. */
export type NewsCategory = 'shift_changes' | 'wish_decisions' | 'absence_decisions';

export interface NewsCategoryMeta {
  label: string;
  /** In-app route the category links to. */
  href: string;
}

export const NEWS_CATEGORY_META: Record<NewsCategory, NewsCategoryMeta> = {
  shift_changes: { label: 'Dienstplan', href: '/schedule' },
  wish_decisions: { label: 'Dienstwünsche', href: '/wishlist' },
  absence_decisions: { label: 'Abwesenheiten', href: '/vacation' },
};

/** Minimal shapes the aggregator accepts (keeps it decoupled from the DB rows). */
export interface ShiftNotificationLike {
  id: string;
  date?: string | null;
  message?: string | null;
  type?: string | null;
}

export interface WishRequestLike {
  id: string;
  status?: string | null;
  type?: string | null;
  position?: string | null;
  date?: string | null;
  range_start?: string | null;
  range_end?: string | null;
}

export interface AbsenceRequestLike {
  id: string;
  status?: string | null;
  position?: string | null;
  date?: string | null;
  /** Read flag of the requester; false means the decision is still unseen. */
  user_viewed?: boolean | number | null;
}

export interface NewsItem {
  id: string;
  category: NewsCategory;
  /** Short headline, e.g. "Dienstwunsch genehmigt". */
  title: string;
  /** Optional plain-text detail; never contains health or absence reasons. */
  detail: string | null;
  /** ISO date the item refers to (plan date), if known. */
  date: string | null;
  href: string;
}

export interface NewsGroup {
  category: NewsCategory;
  label: string;
  href: string;
  items: NewsItem[];
}

export interface NewsSources {
  shiftNotifications?: ShiftNotificationLike[];
  wishes?: WishRequestLike[];
  absenceRequests?: AbsenceRequestLike[];
}

const DECIDED_WISH_STATUSES = new Set(['approved', 'rejected', 'noted']);
const DECIDED_ABSENCE_STATUSES = new Set(['approved', 'rejected']);

function wishTitle(status: string, type?: string | null): string {
  const label = type === 'avoid_service' ? 'Vermeidungswunsch' : 'Dienstwunsch';
  if (status === 'noted') return `${label} vermerkt`;
  return status === 'approved' ? `${label} genehmigt` : `${label} abgelehnt`;
}

/** The employee must know that "vermerkt" is not yet a decision. */
const NOTED_WISH_HINT =
  'Für die Planung vorgemerkt. Sobald eine Entscheidung getroffen wurde, wirst du benachrichtigt.';

function absenceTitle(status: string): string {
  return status === 'approved' ? 'Abwesenheit genehmigt' : 'Abwesenheit abgelehnt';
}

/** Describe a wish compactly: position if present, otherwise the wish type. */
function wishDetail(wish: WishRequestLike): string | null {
  const parts: string[] = [];
  if (wish.type === 'avoid_service') parts.push(`Dienst vermeiden: ${wish.position || 'Dienst'}`);
  else if (wish.position) parts.push(wish.position);
  else if (wish.type) parts.push(wish.type === 'service' ? 'Diensteintrag' : 'Kein Dienst');
  if (wish.status === 'noted') parts.push(NOTED_WISH_HINT);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Build a single item per decided wish, keyed by id. */
export function buildWishItems(wishes: WishRequestLike[]): NewsItem[] {
  return wishes
    .filter((wish) => typeof wish.status === 'string' && DECIDED_WISH_STATUSES.has(wish.status))
    .map((wish) => ({
      id: wish.id,
      category: 'wish_decisions' as const,
      title: wishTitle(wish.status as string, wish.type),
      detail: wishDetail(wish),
      date: wish.date ?? wish.range_start ?? null,
      href: NEWS_CATEGORY_META.wish_decisions.href,
    }));
}

export function buildAbsenceItems(requests: AbsenceRequestLike[]): NewsItem[] {
  return requests
    .filter((request) => typeof request.status === 'string' && DECIDED_ABSENCE_STATUSES.has(request.status))
    .map((request) => ({
      id: request.id,
      category: 'absence_decisions' as const,
      title: absenceTitle(request.status as string),
      detail: request.position ?? null,
      date: request.date ?? null,
      href: NEWS_CATEGORY_META.absence_decisions.href,
    }));
}

export function buildShiftItems(notifications: ShiftNotificationLike[]): NewsItem[] {
  return notifications.map((notification) => ({
    id: notification.id,
    category: 'shift_changes' as const,
    title: notification.message?.trim() || 'Dienstplan geändert',
    detail: null,
    date: notification.date ?? null,
    href: NEWS_CATEGORY_META.shift_changes.href,
  }));
}

/** Newest first; items without a date sort last. */
function byDateDesc(a: NewsItem, b: NewsItem): number {
  const aTime = a.date ? Date.parse(a.date) : Number.NaN;
  const bTime = b.date ? Date.parse(b.date) : Number.NaN;
  const aValid = Number.isFinite(aTime);
  const bValid = Number.isFinite(bTime);
  if (aValid && bValid) return bTime - aTime;
  if (aValid) return -1;
  if (bValid) return 1;
  return 0;
}

/**
 * Group the three sources into ordered, empty-filtered feed groups.
 * Category order matches the push categories so the feed reads the same way.
 */
export function buildNewsGroups(sources: NewsSources): NewsGroup[] {
  const byCategory: Record<NewsCategory, NewsItem[]> = {
    shift_changes: buildShiftItems(sources.shiftNotifications ?? []),
    wish_decisions: buildWishItems(sources.wishes ?? []),
    absence_decisions: buildAbsenceItems(sources.absenceRequests ?? []),
  };

  return (Object.keys(NEWS_CATEGORY_META) as NewsCategory[])
    .map((category) => ({
      category,
      label: NEWS_CATEGORY_META[category].label,
      href: NEWS_CATEGORY_META[category].href,
      items: byCategory[category].sort(byDateDesc),
    }))
    .filter((group) => group.items.length > 0);
}

/** Total number of unread items across all sources (for badges and the dot). */
export function countUnreadNews(sources: NewsSources): number {
  return (sources.shiftNotifications?.length ?? 0)
    + buildWishItems(sources.wishes ?? []).length
    + buildAbsenceItems(sources.absenceRequests ?? []).length;
}
