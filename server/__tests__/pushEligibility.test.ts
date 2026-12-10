/**
 * Push eligibility: a staff link is one way to qualify, an approval permission
 * is the other. Planning accounts are usually not staff, so requiring
 * `app_users.doctor_id` blocked push from exactly those who receive the
 * approval queues.
 */
import { describe, expect, it } from 'vitest';
import { isPushAccountEligible } from '../utils/pushEligibility.js';

describe('isPushAccountEligible', () => {
  it('accepts a staff-linked account', () => {
    expect(isPushAccountEligible({ linkedToStaff: true, canReceiveApprovals: false })).toBe(true);
  });

  it('accepts an approval-only account without a staff link', () => {
    expect(isPushAccountEligible({ linkedToStaff: false, canReceiveApprovals: true })).toBe(true);
  });

  it('rejects an account with neither', () => {
    expect(isPushAccountEligible({ linkedToStaff: false, canReceiveApprovals: false })).toBe(false);
  });
});
