/**
 * Direct unit tests for the pure approval-permission decision.
 *
 * Unlike wishApprovalPermission.test.js (which must mock eight modules just to
 * import the route), this imports utils/approvalPermission directly — proving
 * the rule is testable without MySQL config or the Express router.
 */
import { describe, it, expect } from 'vitest';
import {
  approvalWriteRequiresPermission,
  APPROVAL_DECISION_STATUSES,
  BOOKKEEPING_UPDATE_FIELDS,
} from '../utils/approvalPermission.js';

describe('approvalWriteRequiresPermission (pure module)', () => {
  it('exposes the decision statuses', () => {
    expect(APPROVAL_DECISION_STATUSES).toEqual(['approved', 'rejected', 'noted']);
  });

  it('exposes the bookkeeping update fields', () => {
    expect(BOOKKEEPING_UPDATE_FIELDS).toEqual(['user_viewed']);
  });

  describe('create', () => {
    it('does not require permission for a pending wish', () => {
      expect(approvalWriteRequiresPermission({
        action: 'create',
        data: { type: 'no_service', status: 'pending' },
        existingStatus: null,
      })).toBe(false);
    });

    it('requires permission when creating an already-approved record', () => {
      expect(approvalWriteRequiresPermission({
        action: 'create',
        data: { type: 'vacation', status: 'approved' },
        existingStatus: null,
      })).toBe(true);
    });

    it('allows auto-approve of a no_service wish when approval is not required', () => {
      expect(approvalWriteRequiresPermission({
        action: 'create',
        data: { type: 'no_service', status: 'approved' },
        existingStatus: null,
        noServiceRequiresApproval: false,
      })).toBe(false);
    });

    it('still gates a no_service auto-approve when approval is required', () => {
      expect(approvalWriteRequiresPermission({
        action: 'create',
        data: { type: 'no_service', status: 'approved' },
        existingStatus: null,
        noServiceRequiresApproval: true,
      })).toBe(true);
    });
  });

  describe('update', () => {
    it('requires permission when promoting to a decision', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { status: 'rejected' },
        existingStatus: 'pending',
      })).toBe(true);
    });

    it('requires permission when a planner only notes the wish for planning', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { status: 'noted' },
        existingStatus: 'pending',
      })).toBe(true);
    });

    it('does not treat a pending edit as a decision', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { status: 'pending', reason: 'geändert' },
        existingStatus: 'pending',
      })).toBe(false);
    });

    it('requires permission when editing an already-decided record', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { status: 'pending' },
        existingStatus: 'approved',
      })).toBe(true);
    });

    it('does not require permission for editing a pending record', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { status: 'pending' },
        existingStatus: 'pending',
      })).toBe(false);
    });

    it('does not require permission when only marking an approved record as viewed', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { user_viewed: true },
        existingStatus: 'approved',
      })).toBe(false);
    });

    it('does not require permission when only marking a rejected record as viewed', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { user_viewed: false },
        existingStatus: 'rejected',
      })).toBe(false);
    });

    it('still requires permission when a bookkeeping update is bundled with other fields', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: { user_viewed: true, reason: 'changed' },
        existingStatus: 'approved',
      })).toBe(true);
    });

    it('still requires permission for an empty update payload on a decided record', () => {
      expect(approvalWriteRequiresPermission({
        action: 'update',
        data: {},
        existingStatus: 'approved',
      })).toBe(true);
    });
  });

  describe('delete', () => {
    it('requires permission only for decided records', () => {
      expect(approvalWriteRequiresPermission({
        action: 'delete', data: null, existingStatus: 'approved',
      })).toBe(true);
      expect(approvalWriteRequiresPermission({
        action: 'delete', data: null, existingStatus: 'pending',
      })).toBe(false);
    });
  });

  describe('bulkCreate', () => {
    it('requires permission if any row is decided', () => {
      expect(approvalWriteRequiresPermission({
        action: 'bulkCreate',
        data: [{ status: 'pending' }, { status: 'approved' }],
      })).toBe(true);
    });

    it('does not require permission when all rows are pending', () => {
      expect(approvalWriteRequiresPermission({
        action: 'bulkCreate',
        data: [{ status: 'pending' }],
      })).toBe(false);
    });

    it('treats a non-array payload as empty', () => {
      expect(approvalWriteRequiresPermission({
        action: 'bulkCreate', data: null,
      })).toBe(false);
    });
  });

  it('defaults to requiring permission for an unknown action', () => {
    expect(approvalWriteRequiresPermission({ action: 'patch', data: {} })).toBe(true);
  });
});
