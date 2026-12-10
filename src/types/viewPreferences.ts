// ---------------------------------------------------------------------------
// Per-user view state.
//
// Each page remembers how the user left it (Wochenplan granularity, the
// Wunschkiste person/filter, the Dienstplan view mode, …). The values live on
// the account (`app_users.view_preferences`), keyed by page, so they follow the
// user to another device.
//
// Keep the page keys in sync with `server/utils/viewPreferences.ts`.
// ---------------------------------------------------------------------------

export const VIEW_PREFERENCE_PAGES = [
  'staffPlan',
  'schedule',
  'scheduleMobile',
  'wishList',
  'serviceStaffing',
  'vacation',
  'statistics',
  'admin',
] as const;

export type ViewPageKey = (typeof VIEW_PREFERENCE_PAGES)[number];

/** Flat, JSON-serialisable view state of a single page. */
export type ViewPageState = Record<string, string | number | boolean | null | string[]>;

export type ViewPreferences = Partial<Record<ViewPageKey, ViewPageState>>;

/** Wochenplan (StaffPlan): column granularity and the visible period. */
export interface StaffPlanViewState extends ViewPageState {
  granularity: 'day' | 'week' | 'month';
  /** First visible day as `yyyy-MM-dd`. */
  anchor: string;
  /**
   * Whether rotations are offered in the cell picker.
   *
   * Off by default: the plan is a service roster, and most planners never
   * assign a rotation from here. Turning it on adds the "Rotationen" group to
   * every cell's selection.
   *
   * Required (not optional) because `ViewPageState` does not admit `undefined`;
   * the seed still tolerates a stored value without the key.
   */
  showRotations: boolean;
  /**
   * Offene Dienstwünsche (vermerkt/ausstehend) als Vorschlag in der Zelle
   * anzeigen. Nur ein Hinweis: der Planer entscheidet per Klick.
   */
  showWishSuggestions: boolean;
}

/**
 * Dienstplan (ScheduleBoard): view mode and section tab.
 *
 * The visible day/week (`anchor`) is deliberately NOT stored here: it is
 * session-scoped (see `utils/scheduleAnchor.ts`) so a new session starts on
 * today instead of a period left over from an earlier visit.
 */
export interface ScheduleViewState extends ViewPageState {
  viewMode: 'day' | 'week' | 'month';
  sectionTab: string;
  /** Offene Dienstwünsche als Vorschlag in der Dienstzelle anzeigen. */
  showWishSuggestions: boolean;
}

/**
 * Dienstplan auf dem Telefon: eigene Lesarten (Tag/Woche/Monat) und die
 * betrachtete Person. Getrennt vom Desktop-Zustand, weil dort die Matrix gilt.
 */
export interface ScheduleMobileViewState extends ViewPageState {
  viewMode: 'day' | 'week' | 'month';
  doctorId: string;
}

/** Wunschkiste: year/month view, person, filter and visible year. */
export interface WishListViewState extends ViewPageState {
  viewMode: 'year' | 'month';
  year: number;
  month: number;
  doctorId: string;
  serviceFilters: string[];
}

/** Dienstbesetzung: reference day and the chosen display columns. */
export interface ServiceStaffingViewState extends ViewPageState {
  anchor: string;
  nameMode: string;
  detailMode: string;
  /** Offene Dienstwünsche als Vorschlag in der Dienstzelle anzeigen. */
  showWishSuggestions: boolean;
}

/** Urlaubsplanung: year, person, mode and the selected category. */
export interface VacationViewState extends ViewPageState {
  year: number;
  doctorId: string;
  viewMode: 'single' | 'overview';
  category: string;
}

/** Statistik: year, month filter and tab. */
export interface StatisticsViewState extends ViewPageState {
  year: string;
  month: string;
  tab: string;
}

/** Administration: the last opened tab. */
export interface AdminViewState extends ViewPageState {
  tab: string;
}
