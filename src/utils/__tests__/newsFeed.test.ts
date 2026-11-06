import { describe, expect, it } from 'vitest';
import {
  buildAbsenceItems,
  buildNewsGroups,
  buildShiftItems,
  buildWishItems,
  countUnreadNews,
  NEWS_CATEGORY_META,
} from '../newsFeed';

describe('buildWishItems', () => {
  it('turns decided wishes into items and skips pending ones', () => {
    const items = buildWishItems([
      { id: 'w1', status: 'approved', position: 'CT', date: '2026-03-12' },
      { id: 'w2', status: 'rejected', type: 'no_service', date: '2026-03-13' },
      { id: 'w3', status: 'pending', position: 'CT', date: '2026-03-14' },
    ]);

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ title: 'Dienstwunsch genehmigt', detail: 'CT', date: '2026-03-12' });
    expect(items[1]).toMatchObject({ title: 'Dienstwunsch abgelehnt', detail: 'Kein Dienst' });
  });

  it('falls back to the range start when there is no single date', () => {
    const items = buildWishItems([{ id: 'w1', status: 'approved', range_start: '2026-04-01' }]);
    expect(items[0].date).toBe('2026-04-01');
  });

  it('labels negative service decisions as avoidance wishes', () => {
    const items = buildWishItems([{
      id: 'w-avoid',
      type: 'avoid_service',
      status: 'approved',
      position: 'Nachtdienst',
      date: '2026-04-02',
    }]);

    expect(items[0]).toMatchObject({
      title: 'Vermeidungswunsch genehmigt',
      detail: 'Dienst vermeiden: Nachtdienst',
    });
  });

  it('reports a noted wish as such and says that a decision is still pending', () => {
    const items = buildWishItems([{
      id: 'w-noted',
      status: 'noted',
      position: 'CT',
      date: '2026-04-03',
    }]);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Dienstwunsch vermerkt');
    expect(items[0].detail).toContain('CT');
    expect(items[0].detail).toContain('Sobald eine Entscheidung getroffen wurde');
  });
});

describe('buildAbsenceItems', () => {
  it('only includes decided requests and never exposes a reason', () => {
    const items = buildAbsenceItems([
      { id: 'a1', status: 'approved', position: 'Urlaub', date: '2026-05-01' },
      { id: 'a2', status: 'pending', position: 'Frei', date: '2026-05-02' },
    ]);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Abwesenheit genehmigt', detail: 'Urlaub' });
    expect(Object.keys(items[0])).not.toContain('reason');
  });
});

describe('buildShiftItems', () => {
  it('uses the stored message and provides a fallback when missing', () => {
    expect(buildShiftItems([{ id: 's1', message: 'Neuer Dienst: CT', date: '2026-06-01' }])[0])
      .toMatchObject({ title: 'Neuer Dienst: CT', date: '2026-06-01' });
    expect(buildShiftItems([{ id: 's2' }])[0].title).toBe('Dienstplan geändert');
  });
});

describe('buildNewsGroups', () => {
  it('returns empty groups filtered out and keeps the push category order', () => {
    const groups = buildNewsGroups({
      shiftNotifications: [{ id: 's1', message: 'Dienst geändert' }],
      wishes: [{ id: 'w1', status: 'approved', date: '2026-03-12' }],
    });

    expect(groups.map((g) => g.category)).toEqual(['shift_changes', 'wish_decisions']);
    expect(groups[0].label).toBe(NEWS_CATEGORY_META.shift_changes.label);
    expect(groups[0].href).toBe('/schedule');
  });

  it('sorts items newest first, undated last', () => {
    const groups = buildNewsGroups({
      wishes: [
        { id: 'old', status: 'approved', date: '2026-01-01' },
        { id: 'new', status: 'approved', date: '2026-06-01' },
        { id: 'none', status: 'approved' },
      ],
    });

    expect(groups[0].items.map((i) => i.id)).toEqual(['new', 'old', 'none']);
  });

  it('returns no groups when nothing is unread', () => {
    expect(buildNewsGroups({})).toEqual([]);
    expect(buildNewsGroups({ wishes: [{ id: 'w', status: 'pending' }] })).toEqual([]);
  });
});

describe('countUnreadNews', () => {
  it('counts unread shifts plus decided wishes and absences', () => {
    expect(countUnreadNews({
      shiftNotifications: [{ id: 's1' }, { id: 's2' }],
      wishes: [{ id: 'w1', status: 'approved' }, { id: 'w2', status: 'pending' }],
      absenceRequests: [{ id: 'a1', status: 'rejected' }],
    })).toBe(4);
  });

  it('is zero for an empty feed', () => {
    expect(countUnreadNews({})).toBe(0);
  });
});
