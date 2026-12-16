// ---------------------------------------------------------------------------
// API layer types — request/response shapes for the client.
// ---------------------------------------------------------------------------

/** Standard API error response */
export interface ApiError {
  error: string;
  databaseError?: boolean;
  retryable?: boolean;
  code?: string | null;
  details?: string;
  stack?: string;
}

/** Generic DB proxy response (used by the table-based API) */
export interface DbListResponse<T> {
  data: T[];
  total?: number;
}

/** Generic mutation response */
export interface MutationResponse {
  success: boolean;
  message?: string;
  id?: string;
}

/** Web push configuration for the current user and tenant */
export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
  /** The account has an `app_users.doctor_id` staff link. */
  linkedToStaff: boolean;
  /**
   * The account receives at least one push category: a staff link for personal
   * messages, or an approval permission for the planning queues.
   */
  availableForAccount: boolean;
}

/** Subscription body accepted by POST /api/push/subscriptions (no extra fields allowed) */
export interface PushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Diagnostic snapshot of the push setup for the current account and tenant */
export interface PushStatusInfo {
  enabled: boolean;
  linkedToStaff: boolean;
  availableForAccount: boolean;
  subscriptions: number;
}

/**
 * Kinds of push messages a user can switch on/off.
 * Keep in sync with `server/utils/pushPreferences.ts`.
 */
export type PushCategory =
  | 'shift_changes'
  | 'wish_decisions'
  | 'absence_decisions'
  | 'wish_reminder'
  | 'wish_approvals'
  | 'absence_approvals';

/** Per-account choice of which push messages to receive. */
export type PushPreferences = Record<PushCategory, boolean>;

/** Delivery counts reported by a test push */
export interface PushTestResult {
  subscriptions: number;
  delivered: number;
  removed: number;
  failed: number;
}

/** Health check response */
export interface HealthResponse {
  status: 'ok';
  timestamp: string;
  environment: string;
  version: string;
}

/**
 * One Springerpool stint of the signed-in employee.
 * Mirrors `server/utils/rotationMyAssignments.ts` (`GET /api/rotations/my-assignments`).
 */
export interface MyRotationAssignment {
  id: string;
  /** `YYYY-MM-DD`. */
  date: string;
  group_id: number | null;
  group_name: string | null;
  workplace_id: string;
  workplace_name: string;
  /** Receiving organisational unit, when resolvable. */
  ward_tenant_name: string | null;
  timeslot_label: string | null;
  /** The slot's own window — the reference for a deviation. */
  slot_start_time: string | null;
  slot_end_time: string | null;
  /** Per-assignment override from the Zeitfenster dialog. */
  start_time: string | null;
  end_time: string | null;
  /** A ward took the Springer into one of its own Dienste. */
  released: boolean;
  /** Dienst in the receiving station, when resolvable. */
  released_position?: string | null;
}/** Request options for the API client */
export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  params?: Record<string, string | number | boolean>;
  signal?: AbortSignal;
  skipAuth?: boolean;
}
