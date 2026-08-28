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

// Only a decided record — approved or rejected — require the approval
// permission. Creating, editing, or deleting your own *pending* request is a
// normal user action and must stay open, otherwise no non-admin can submit
// wishes or absence requests at all.
export const APPROVAL_DECISION_STATUSES = ['approved', 'rejected'];

interface ApprovalWriteInput {
  action: string;
  data?: unknown;
  existingStatus?: unknown;
  noServiceRequiresApproval?: boolean;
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
