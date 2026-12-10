/**
 * Push eligibility — who may receive push notifications at all.
 *
 * Two kinds of accounts qualify:
 * - staff-linked accounts (`app_users.doctor_id`) receive the personal
 *   categories (own shift changes, wish/absence decisions, reminders);
 * - admins holding an approval permission receive the approval queues, even
 *   without a staff link. Planning accounts usually are not staff, so
 *   requiring `doctor_id` hid push from exactly the users who need approvals.
 *
 * Kept pure so the rule is testable without Express or MySQL.
 */

/** What the push routes know about an account. */
export interface PushAccountFacts {
  /** `app_users.doctor_id` is set. */
  linkedToStaff: boolean;
  /** Holds `can_approve_wishes` or `can_approve_absence` in the current tenant. */
  canReceiveApprovals: boolean;
}

/** Whether the account can receive at least one kind of push. */
export function isPushAccountEligible(facts: PushAccountFacts): boolean {
  return facts.linkedToStaff || facts.canReceiveApprovals;
}
