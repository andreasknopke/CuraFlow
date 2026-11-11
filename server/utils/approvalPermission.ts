/**
 * CuraFlow — Approval permission decision
 *
 * Pure decision logic for whether a WishRequest / AbsenceRequest write is an
 * approval-affecting change that must be gated by can_approve_wishes /
 * can_approve_absence. Extracted from server/routes/dbProxy.ts so the rule can
 * be unit-tested without importing the route (which pulls in MySQL config).
 *
 * @module utils/approvalPermission
 */

// Only a decided record — approved, rejected or merely noted for planning —
// requires the approval permission. Creating, editing, or deleting your own
// *pending* request is a normal user action and must stay open, otherwise no
// non-admin can submit wishes or absence requests at all.
//
// `noted` is a planner decision too: it removes the wish from the approval
// queue and tells the employee it was seen, so a plain user must not be able to
// set it on their own request.
export const APPROVAL_DECISION_STATUSES = ['approved', 'rejected', 'noted'];

// Fields that are UI bookkeeping rather than a change to the request itself.
// The dashboard flips `user_viewed` to true for the user's own requests on
// every visit — including already-decided ones. Gating that behind
// can_approve_wishes would 403 a normal user on their own approved/rejected
// request, so an update touching ONLY these fields is never approval-affecting.
export const BOOKKEEPING_UPDATE_FIELDS = ['user_viewed'];

interface ApprovalWriteInput {
  action: string;
  data?: unknown;
  existingStatus?: unknown;
  noServiceRequiresApproval?: boolean;
}

/**
 * True when the update payload contains at least one field and none of them is
 * anything but bookkeeping (`user_viewed`). An empty/absent payload is NOT
 * bookkeeping — we cannot tell what the update does, so the guard must apply.
 */
function isBookkeepingOnlyUpdate(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const keys = Object.keys(data as Record<string, unknown>);
  return keys.length > 0 && keys.every((key) => BOOKKEEPING_UPDATE_FIELDS.includes(key));
}

// Decide whether a WishRequest/AbsenceRequest write is an approval-affecting
// change that must be gated by can_approve_wishes / can_approve_absence.
export function approvalWriteRequiresPermission({
  action,
  data,
  existingStatus,
  noServiceRequiresApproval = true,
}: ApprovalWriteInput): boolean {
  const newDataStatus = typeof (data as any)?.status === 'string'
    ? (data as any).status.toLowerCase()
    : null;
  if (action === 'create') {
    // Creating an already-decided record (e.g. directly approved) needs the perm;
    // a plain pending submission does not.
    // Exception: if no_service wishes don't require approval, users may create
    // them with status 'approved' directly (auto-approve).
    if (!noServiceRequiresApproval && (data as any)?.type === 'no_service' && newDataStatus === 'approved') {
      return false;
    }
    return APPROVAL_DECISION_STATUSES.includes(newDataStatus as string);
  }
  if (action === 'update') {
    // Marking a request as read (dashboard bookkeeping) is not a decision.
    if (isBookkeepingOnlyUpdate(data)) return false;
    // Promoting to a decision, or editing a record that is already decided.
    if (APPROVAL_DECISION_STATUSES.includes(newDataStatus as string)) return true;
    return APPROVAL_DECISION_STATUSES.includes(existingStatus as string);
  }
  if (action === 'delete') {
    // Users may cancel their own pending requests; only decided records are protected.
    return APPROVAL_DECISION_STATUSES.includes(existingStatus as string);
  }
  if (action === 'bulkCreate') {
    return (Array.isArray(data) ? data : []).some((d: any) =>
      APPROVAL_DECISION_STATUSES.includes(
        typeof d?.status === 'string' ? d.status.toLowerCase() : null as unknown as string,
      ),
    );
  }
  return true;
}
