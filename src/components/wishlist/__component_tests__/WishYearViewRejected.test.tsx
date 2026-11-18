import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import WishYearView from '@/components/wishlist/WishYearView';
import { renderWithProviders } from '@/test-utils/renderWithProviders';
import type { WishRequest } from '@/types';

const mocks = vi.hoisted(() => ({
  me: vi.fn(),
  updateMe: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: {
    me: mocks.me,
    updateMe: mocks.updateMe,
  },
  db: {},
}));

const DOCTOR = { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', role: 'Facharzt' };

function wish(overrides: Partial<WishRequest>): WishRequest {
  return {
    id: 'w-1',
    doctor_id: 'doc-1',
    date: '2026-03-10',
    type: 'no_service',
    priority: 'medium',
    status: 'pending',
    user_viewed: true,
    created_date: '',
    updated_date: '',
    ...overrides,
  } as WishRequest;
}

function renderYear(wishes: WishRequest[]) {
  return renderWithProviders(
    <WishYearView
      doctor={DOCTOR as never}
      year={2026}
      wishes={wishes}
      shifts={[]}
    />,
    { withAuthProvider: false, withToaster: false },
  );
}

/**
 * A rejected wish stays in the year plan — the planner is supposed to see
 * where they said no — but it has to be recognisable as rejected. Before this,
 * it was only faded, which read like "still pending".
 */
describe('WishYearView rejected wishes', () => {
  beforeEach(() => {
    mocks.me.mockResolvedValue({});
    mocks.updateMe.mockResolvedValue({});
  });

  it('keeps a rejected wish visible and marks it as rejected', () => {
    renderYear([wish({ id: 'w-rejected', status: 'rejected' })]);

    const cell = screen.getByTestId('wishlist-day-2026-03-10');
    expect(cell).toHaveAttribute('data-wish-status', 'rejected');
    expect(screen.getByTestId('wishlist-day-rejected-marker')).toBeInTheDocument();
    expect(cell).toHaveClass('line-through');
    expect(cell).toHaveAttribute('title', expect.stringContaining('Abgelehnt'));
  });

  it('marks an open wish as pending and shows no rejection marker', () => {
    renderYear([wish({ id: 'w-open', status: 'pending' })]);

    const cell = screen.getByTestId('wishlist-day-2026-03-10');
    expect(cell).toHaveAttribute('data-wish-status', 'pending');
    expect(screen.queryByTestId('wishlist-day-rejected-marker')).not.toBeInTheDocument();
  });

  it('lets an open wish win over a rejected one on the same day', () => {
    renderYear([
      wish({ id: 'w-rejected', status: 'rejected' }),
      wish({ id: 'w-open', type: 'service', position: 'CT', status: 'pending' }),
    ]);

    const cell = screen.getByTestId('wishlist-day-2026-03-10');
    expect(cell).toHaveAttribute('data-wish-status', 'pending');
    expect(screen.queryByTestId('wishlist-day-rejected-marker')).not.toBeInTheDocument();
  });

  it('still shows the rejected wish when it is the only one of the day', () => {
    renderYear([
      wish({ id: 'w-rejected', status: 'rejected' }),
      wish({ id: 'w-other-day', date: '2026-03-11', status: 'pending' }),
    ]);

    expect(screen.getByTestId('wishlist-day-2026-03-10')).toHaveAttribute('data-wish-status', 'rejected');
    expect(screen.getByTestId('wishlist-day-2026-03-11')).toHaveAttribute('data-wish-status', 'pending');
  });
});
