import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NewsFeed from '@/components/news/NewsFeed';
import type { NewsGroup } from '@/utils/newsFeed';

const groups: NewsGroup[] = [
  {
    category: 'shift_changes',
    label: 'Dienstplan',
    href: '/schedule',
    items: [
      { id: 's1', category: 'shift_changes', title: 'Neuer Dienst: CT', detail: null, date: '2026-03-12', href: '/schedule' },
    ],
  },
  {
    category: 'wish_decisions',
    label: 'Dienstwünsche',
    href: '/wishlist',
    items: [
      { id: 'w1', category: 'wish_decisions', title: 'Dienstwunsch genehmigt', detail: 'CT', date: '2026-03-10', href: '/wishlist' },
    ],
  },
];

function renderFeed(overrides: Partial<React.ComponentProps<typeof NewsFeed>> = {}) {
  const props = {
    groups,
    unreadCount: 2,
    isLoading: false,
    isMarking: false,
    onMarkGroupRead: vi.fn(),
    onMarkAllRead: vi.fn(),
    onMarkItemRead: vi.fn(),
    ...overrides,
  };
  render(
    <MemoryRouter>
      <NewsFeed {...props} />
    </MemoryRouter>,
  );
  return props;
}

describe('NewsFeed', () => {
  it('renders nothing when there is no news', () => {
    renderFeed({ groups: [], unreadCount: 0 });

    expect(screen.queryByTestId('news-feed')).not.toBeInTheDocument();
  });

  it('shows a loading state without the groups', () => {
    renderFeed({ isLoading: true });

    expect(screen.getByTestId('news-feed')).toBeInTheDocument();
    expect(screen.queryByText('Neujahrsgruß')).not.toBeInTheDocument();
    expect(screen.queryByTestId('news-group-shift_changes')).not.toBeInTheDocument();
  });

  it('groups items by category with the unread count', () => {
    renderFeed();

    expect(screen.getByText('Neuigkeiten')).toBeInTheDocument();
    expect(screen.getByTestId('news-group-shift_changes')).toBeInTheDocument();
    expect(screen.getByTestId('news-group-wish_decisions')).toBeInTheDocument();
    expect(screen.getByText('Dienstplan')).toBeInTheDocument();
    expect(screen.getByText('Neuer Dienst: CT')).toBeInTheDocument();
    expect(screen.getByText('12.03.2026')).toBeInTheDocument();
    expect(screen.getByText('10.03.2026 · CT')).toBeInTheDocument();
  });

  it('links each group to the affected page', () => {
    renderFeed();

    const links = screen.getAllByRole('link', { name: 'Ansehen' });
    expect(links[0]).toHaveAttribute('href', '/schedule');
    expect(links[1]).toHaveAttribute('href', '/wishlist');
  });

  it('reports a single item and its group as read', () => {
    const props = renderFeed();

    fireEvent.click(screen.getByRole('button', { name: 'Dienstwunsch genehmigt als gelesen markieren' }));
    expect(props.onMarkItemRead).toHaveBeenCalledWith(expect.objectContaining({ id: 'w1' }));

    fireEvent.click(screen.getAllByRole('button', { name: /Gruppe abhaken/ })[0]);
    expect(props.onMarkGroupRead).toHaveBeenCalledWith(expect.objectContaining({ category: 'shift_changes' }));
  });

  it('triggers mark-all-read', () => {
    const props = renderFeed();

    fireEvent.click(screen.getByTestId('news-mark-all'));

    expect(props.onMarkAllRead).toHaveBeenCalledTimes(1);
  });

  it('disables the actions while marking', () => {
    renderFeed({ isMarking: true });

    expect(screen.getByTestId('news-mark-all')).toBeDisabled();
  });
});
