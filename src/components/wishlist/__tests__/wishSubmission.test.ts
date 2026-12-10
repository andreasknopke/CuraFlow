import { describe, expect, it } from 'vitest';
import {
  buildSubmissionDiff,
  describeRequestedWindow,
  describeServiceWindows,
  formatServiceWindows,
  getNoServiceWishStatus,
  getServiceWishStatus,
  normalizeTimeValue,
  parseApprovalRules,
  resolveDefaultTimeWindow,
  resolvePrecheckedPositions,
  resolveRequestedTimeWindow,
  type ExistingWishLike,
  type WishApprovalRules,
  type WishPositionOption,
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
  it('updates an existing service wish to a negative wish without changing its identity', () => {
    const diff = buildSubmissionDiff(
      [makeWish('wish-1', '2026-03-10', 'service', 'Nachtdienst')],
      [{ date: '2026-03-10', position: 'Nachtdienst', type: 'avoid_service' }],
    );

    expect(diff.update).toEqual([{
      id: 'wish-1',
      date: '2026-03-10',
      position: 'Nachtdienst',
      type: 'avoid_service',
    }]);
    expect(diff.create).toEqual([]);
    expect(diff.delete).toEqual([]);
  });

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

describe('normalizeTimeValue', () => {
  it('accepts HH:MM and HH:MM:SS and pads the hour', () => {
    expect(normalizeTimeValue('08:00')).toBe('08:00');
    expect(normalizeTimeValue('8:00')).toBe('08:00');
    expect(normalizeTimeValue('08:00:00')).toBe('08:00');
  });

  it('returns an empty string for missing or invalid input', () => {
    expect(normalizeTimeValue(undefined)).toBe('');
    expect(normalizeTimeValue(null)).toBe('');
    expect(normalizeTimeValue('')).toBe('');
    expect(normalizeTimeValue('not-a-time')).toBe('');
  });
});

describe('resolveDefaultTimeWindow', () => {
  const options: WishPositionOption[] = [
    { value: 'CT', label: 'CT', windows: [{ label: 'Früh', start: '07:00:00', end: '15:00:00' }] },
    { value: 'MRT', label: 'MRT', windows: [] },
  ];

  it('returns the standard window of the first selected position that has one', () => {
    expect(resolveDefaultTimeWindow(['MRT', 'CT'], options)).toEqual({ start: '07:00', end: '15:00' });
  });

  it('returns undefined when no selected position carries a window', () => {
    expect(resolveDefaultTimeWindow(['MRT'], options)).toBeUndefined();
    expect(resolveDefaultTimeWindow([], options)).toBeUndefined();
    expect(resolveDefaultTimeWindow(['unknown'], options)).toBeUndefined();
  });
});

describe('formatServiceWindows / describeServiceWindows', () => {
  const windows = [
    { label: 'Früh', start: '07:00:00', end: '15:00:00' },
    { label: 'Spät', start: '13:00:00', end: '21:00:00' },
  ];

  it('joins the time ranges', () => {
    expect(formatServiceWindows(windows)).toBe('7-15 · 13-21');
    expect(formatServiceWindows([])).toBe('');
    expect(formatServiceWindows(undefined)).toBe('');
  });

  it('includes the labels in the description', () => {
    expect(describeServiceWindows(windows)).toBe('Früh 07:00–15:00 · Spät 13:00–21:00');
  });
});

describe('describeRequestedWindow', () => {
  it('returns null when the requested window is incomplete', () => {
    expect(describeRequestedWindow({ start: '08:00', end: '' })).toBeNull();
    expect(describeRequestedWindow({ start: '', end: '' })).toBeNull();
    expect(describeRequestedWindow(undefined)).toBeNull();
  });

  it('returns the window without a standard when none is known', () => {
    expect(describeRequestedWindow({ start: '08:00:00', end: '16:00:00' })).toEqual({
      window: '08:00–16:00',
      standard: null,
    });
  });

  it('includes the standard when it differs', () => {
    expect(
      describeRequestedWindow({ start: '08:00', end: '16:00' }, { start: '07:00', end: '15:00' }),
    ).toEqual({ window: '08:00–16:00', standard: '07:00–15:00' });
  });

  it('omits the standard when it is identical', () => {
    expect(
      describeRequestedWindow({ start: '07:00', end: '15:00' }, { start: '07:00:00', end: '15:00:00' }),
    ).toEqual({ window: '07:00–15:00', standard: null });
  });
});

describe('resolvePrecheckedPositions', () => {
  it('keeps the filter/default pre-selection on a day without wishes', () => {
    expect(resolvePrecheckedPositions([], ['NB'], true)).toEqual(['NB']);
  });

  it('checks only the stored services when the day already has wishes', () => {
    const dayWishes = [
      { type: 'service', position: 'Frueh' },
      { type: 'no_service', position: null },
    ];

    // Der Standarddienst NB darf nicht zusätzlich vorausgewählt werden.
    expect(resolvePrecheckedPositions(dayWishes, ['NB'], true)).toEqual(['Frueh']);
  });

  it('deduplicates stored services', () => {
    const dayWishes = [
      { type: 'service', position: 'Frueh' },
      { type: 'avoid_service', position: 'Frueh' },
    ];

    expect(resolvePrecheckedPositions(dayWishes, [], true)).toEqual(['Frueh']);
  });

  it('ignores wishes without a position', () => {
    expect(resolvePrecheckedPositions([{ type: 'no_service', position: null }], ['NB'], true)).toEqual(['NB']);
  });

  it('keeps the filter pre-selection for a multi-day drag', () => {
    const dayWishes = [{ type: 'service', position: 'Frueh' }];

    expect(resolvePrecheckedPositions(dayWishes, ['NB'], false)).toEqual(['NB']);
  });
});

describe('resolveRequestedTimeWindow', () => {
  const fallback = { start: '07:00', end: '15:00' };

  it('returns the window when it differs from the standard', () => {
    expect(resolveRequestedTimeWindow({ start: '08:00', end: '16:00' }, fallback)).toEqual({
      start: '08:00',
      end: '16:00',
    });
  });

  it('returns null when the window equals the standard (NULL = standard)', () => {
    expect(resolveRequestedTimeWindow({ start: '07:00', end: '15:00' }, fallback)).toBeNull();
    expect(resolveRequestedTimeWindow({ start: '07:00:00', end: '15:00:00' }, fallback)).toBeNull();
  });

  it('returns null when the window is incomplete', () => {
    expect(resolveRequestedTimeWindow({ start: '08:00', end: '' }, fallback)).toBeNull();
    expect(resolveRequestedTimeWindow({ start: '', end: '' }, fallback)).toBeNull();
    expect(resolveRequestedTimeWindow(undefined, fallback)).toBeNull();
  });

  it('returns the window when no standard is known', () => {
    expect(resolveRequestedTimeWindow({ start: '08:00', end: '16:00' }, undefined)).toEqual({
      start: '08:00',
      end: '16:00',
    });
  });
});
