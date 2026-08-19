import { describe, expect, it } from 'vitest';
import {
  buildSubmissionDiff,
  getNoServiceWishStatus,
  getServiceWishStatus,
  parseApprovalRules,
  type ExistingWishLike,
  type WishApprovalRules,
} from '@/components/wishlist/wishSubmission';

const makeWish = (id: string, date: string, type: string, position?: string | null): ExistingWishLike => ({
  id,
  date,
  type,
  position: position === undefined ? null : position,
});

const noApproval = (): WishApprovalRules | undefined => undefined;

describe('parseApprovalRules', () => {
  it('parses valid rules', () => {
    const rules = parseApprovalRules([
      {
        key: 'wish_approval_rules',
        value: JSON.stringify({
          service_requires_approval: false,
          no_service_requires_approval: true,
          position_overrides: { 'Dienst Vordergrund': false },
          auto_create_shift_on_approval: true,
        }),
      },
    ]);

    expect(rules).toEqual({
      service_requires_approval: false,
      no_service_requires_approval: true,
      position_overrides: { 'Dienst Vordergrund': false },
      auto_create_shift_on_approval: true,
    });
  });

  it('returns undefined when the setting is missing', () => {
    expect(parseApprovalRules([{ key: 'other', value: 'x' }])).toBeUndefined();
  });

  it('returns undefined for invalid JSON', () => {
    expect(parseApprovalRules([{ key: 'wish_approval_rules', value: '{not json' }])).toBeUndefined();
  });
});

describe('getServiceWishStatus', () => {
  it('returns pending for admins (explicit decision)', () => {
    expect(getServiceWishStatus('Dienst Früh', noApproval(), true)).toBe('pending');
  });

  it('defaults to pending without rules', () => {
    expect(getServiceWishStatus('Dienst Früh', noApproval(), false)).toBe('pending');
  });

  it('approves when service_requires_approval is false', () => {
    expect(
      getServiceWishStatus('Dienst Früh', { service_requires_approval: false }, false),
    ).toBe('approved');
  });

  it('position override wins over the global default', () => {
    const rules: WishApprovalRules = {
      service_requires_approval: true,
      position_overrides: { 'Dienst Nacht': false },
    };
    expect(getServiceWishStatus('Dienst Nacht', rules, false)).toBe('approved');
    expect(getServiceWishStatus('Dienst Früh', rules, false)).toBe('pending');
  });
});

describe('getNoServiceWishStatus', () => {
  it('returns pending for admins', () => {
    expect(getNoServiceWishStatus(noApproval(), true)).toBe('pending');
  });

  it('defaults to pending without rules', () => {
    expect(getNoServiceWishStatus(noApproval(), false)).toBe('pending');
  });

  it('approves when no_service_requires_approval is false', () => {
    expect(getNoServiceWishStatus({ no_service_requires_approval: false }, false)).toBe('approved');
  });
});

describe('buildSubmissionDiff', () => {
  it('creates wishes that do not exist yet', () => {
    const diff = buildSubmissionDiff(
      [],
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
    );

    expect(diff.create).toEqual([{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }]);
    expect(diff.update).toEqual([]);
    expect(diff.delete).toEqual([]);
  });

  it('updates wishes that already exist for the same date+position', () => {
    const existing = [makeWish('w1', '2027-01-06', 'service', 'Dienst Früh')];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
    );

    expect(diff.update).toEqual([{ id: 'w1', date: '2027-01-06', position: 'Dienst Früh', type: 'service' }]);
    expect(diff.create).toEqual([]);
    expect(diff.delete).toEqual([]);
  });

  it('deletes deselected positions of the affected days', () => {
    const existing = [
      makeWish('w1', '2027-01-06', 'service', 'Dienst Früh'),
      makeWish('w2', '2027-01-06', 'service', 'Dienst Spät'),
    ];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
    );

    expect(diff.update.map((u) => u.id)).toEqual(['w1']);
    expect(diff.delete).toEqual([{ id: 'w2' }]);
  });

  it('removes existing no_service wishes when selecting services on the same days', () => {
    const existing = [makeWish('w1', '2027-01-06', 'no_service', null)];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
    );

    expect(diff.delete).toEqual([{ id: 'w1' }]);
  });

  it('removes existing service wishes when selecting no_service on the same days', () => {
    const existing = [makeWish('w1', '2027-01-06', 'service', 'Dienst Früh')];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: null, type: 'no_service' }],
    );

    expect(diff.delete).toEqual([{ id: 'w1' }]);
  });

  it('builds the full cross product for range × multi positions', () => {
    const diff = buildSubmissionDiff(
      [],
      [
        { date: '2027-01-06', position: 'Dienst Früh', type: 'service' },
        { date: '2027-01-06', position: 'Dienst Spät', type: 'service' },
        { date: '2027-01-07', position: 'Dienst Früh', type: 'service' },
        { date: '2027-01-07', position: 'Dienst Spät', type: 'service' },
      ],
    );

    expect(diff.create).toHaveLength(4);
    expect(diff.update).toEqual([]);
    expect(diff.delete).toEqual([]);
  });

  it('leaves wishes of unaffected days untouched', () => {
    const existing = [makeWish('w1', '2027-02-01', 'service', 'Dienst Früh')];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
    );

    expect(diff.delete).toEqual([]);
    expect(diff.create).toHaveLength(1);
  });

  it('deletes orphan wishes that were not part of the new target set', () => {
    const existing = [makeWish('w1', '2027-01-15', 'service', 'Dienst Früh')];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
      ['w1'],
    );

    expect(diff.delete).toEqual([{ id: 'w1' }]);
  });

  it('does not delete an orphan that was updated', () => {
    const existing = [makeWish('w1', '2027-01-06', 'service', 'Dienst Früh')];
    const diff = buildSubmissionDiff(
      existing,
      [{ date: '2027-01-06', position: 'Dienst Früh', type: 'service' }],
      ['w1'],
    );

    expect(diff.update.map((u) => u.id)).toEqual(['w1']);
    expect(diff.delete).toEqual([]);
  });
});
