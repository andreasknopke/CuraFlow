import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import WishMonthOverview from '@/components/wishlist/WishMonthOverview';
import WishYearView from '@/components/wishlist/WishYearView';
import { renderWithProviders } from '@/test-utils/renderWithProviders';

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

const DOCTORS = [
  { id: 'doc-1', name: 'Dr. Anna Adler', initials: 'AA', role: 'Facharzt' },
  { id: 'doc-2', name: 'Dr. Ben Braun', initials: 'BB', role: 'Facharzt' },
];

const WORKPLACES = [
  { id: 'wp-1', name: 'Notaufnahme', category: 'Dienste', timeslots_enabled: true },
];

const TIMESLOTS = [
  { id: 'ts-frueh', workplace_id: 'wp-1', label: 'Früh', start_time: '08:00:00', end_time: '15:00:00', order: 0 },
];

// October 2026: 2026-10-05 is a Monday in KW 41.
const SHIFTS = [
  { id: 's-1', doctor_id: 'doc-1', date: '2026-10-05', position: 'Notaufnahme', timeslot_id: 'ts-frueh' },
  { id: 's-2', doctor_id: 'doc-1', date: '2026-10-06', position: 'Notaufnahme', timeslot_id: 'ts-frueh' },
];

function renderOverview(overrides: Record<string, unknown> = {}) {
  return renderWithProviders(
    <WishMonthOverview
      year={2026}
      month={9}
      doctors={DOCTORS as never}
      wishes={[]}
      shifts={SHIFTS as never}
      onDateChange={() => {}}
      workplaces={WORKPLACES as never}
      workplaceTimeslots={TIMESLOTS as never}
      {...overrides}
    />,
  );
}

function renderYearView(overrides: Record<string, unknown> = {}) {
  return renderWithProviders(
    <WishYearView
      doctor={DOCTORS[0] as never}
      year={2026}
      wishes={[]}
      shifts={SHIFTS as never}
      workplaces={WORKPLACES as never}
      workplaceTimeslots={TIMESLOTS as never}
      {...overrides}
    />,
  );
}

describe('WishMonthOverview hours summary', () => {
  beforeEach(() => {
    // Pin "today" so worked/planned do not drift with the real clock.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-10-20T12:00:00'));
    mocks.me.mockResolvedValue({});
    mocks.updateMe.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is hidden by default', async () => {
    renderOverview();

    await screen.findByText('Monatsübersicht');
    expect(screen.queryByTestId('wishlist-hours-summary')).toBeNull();
  });

  it('shows the month totals for every doctor when enabled', async () => {
    mocks.me.mockResolvedValue({
      wish_hours_display: JSON.stringify({
        enabled: true,
        period: 'month',
        metrics: { worked: true, planned: true, wished: true, weekends: false },
      }),
    });

    renderOverview();

    const summary = await screen.findByTestId('wishlist-hours-summary');
    expect(summary).toBeInTheDocument();

    // Oct 5 + 6 are in the past for "today", so they count as worked → 7 h each.
    await waitFor(() => {
      expect(screen.getByTestId('wishlist-hours-2026-10-worked-doc-1')).toHaveTextContent('14 h');
    });
    expect(screen.getByTestId('wishlist-hours-2026-10-planned-doc-1')).toHaveTextContent('0 h');
    expect(screen.getByTestId('wishlist-hours-2026-10-worked-doc-2')).toHaveTextContent('0 h');
  });

  it('renders one block per week when the period is "week"', async () => {
    mocks.me.mockResolvedValue({
      wish_hours_display: JSON.stringify({
        enabled: true,
        period: 'week',
        metrics: { worked: true, planned: false, wished: false, weekends: false },
      }),
    });

    renderOverview();

    await screen.findByTestId('wishlist-hours-summary');

    // No month block in week mode …
    expect(screen.queryByTestId('wishlist-hours-2026-10-worked-doc-1')).toBeNull();
    // … but the week containing the 5th/6th.
    expect(screen.getByTestId('wishlist-hours-2026-W41-worked-doc-1')).toHaveTextContent('14 h');
  });

  it('renders both blocks when the period is "both"', async () => {
    mocks.me.mockResolvedValue({
      wish_hours_display: JSON.stringify({
        enabled: true,
        period: 'both',
        metrics: { worked: true, planned: false, wished: false, weekends: false },
      }),
    });

    renderOverview();

    await screen.findByTestId('wishlist-hours-summary');
    expect(screen.getByTestId('wishlist-hours-2026-10-worked-doc-1')).toBeInTheDocument();
    expect(screen.getByTestId('wishlist-hours-2026-W41-worked-doc-1')).toBeInTheDocument();
  });

  it('only renders the enabled metrics', async () => {
    mocks.me.mockResolvedValue({
      wish_hours_display: JSON.stringify({
        enabled: true,
        period: 'month',
        metrics: { worked: false, planned: false, wished: true, weekends: true },
      }),
    });

    renderOverview();

    await screen.findByTestId('wishlist-hours-summary');
    expect(screen.queryByTestId('wishlist-hours-2026-10-worked-doc-1')).toBeNull();
    expect(screen.getByTestId('wishlist-hours-2026-10-wished-doc-1')).toBeInTheDocument();
    // Weekend counter renders a bare number, without the "h" suffix.
    expect(screen.getByTestId('wishlist-hours-2026-10-weekends-doc-1')).toHaveTextContent('0');
  });

  it('shows the contractual target per month and per week when enabled', async () => {
    mocks.me.mockResolvedValue({
      wish_hours_display: JSON.stringify({
        enabled: true,
        period: 'both',
        metrics: { worked: false, planned: false, wished: false, weekends: false, target: true },
      }),
    });

    renderOverview({ targetWeeklyHoursByDoctorId: { 'doc-1': 35, 'doc-2': null } });

    await screen.findByTestId('wishlist-hours-summary');
    // October has 31 days: 35 h/week × 31/7 = 155 h.
    expect(screen.getByTestId('wishlist-hours-2026-10-target-doc-1')).toHaveTextContent('155 h');
    // Full calendar week KW 41 (5th–11th) is exactly the weekly target.
    expect(screen.getByTestId('wishlist-hours-2026-W41-target-doc-1')).toHaveTextContent('35 h');
    // A doctor without a contract source shows a dash, not "– h".
    expect(screen.getByTestId('wishlist-hours-2026-10-target-doc-2')).toHaveTextContent(/^–$/);
  });

  it('enables the summary from the settings popover and persists it', async () => {
    const user = userEvent.setup();
    renderOverview();

    await screen.findByText('Monatsübersicht');
    await user.click(screen.getByTestId('wishlist-hours-settings-trigger'));
    await user.click(await screen.findByTestId('wishlist-hours-enabled'));

    await waitFor(() => {
      expect(mocks.updateMe).toHaveBeenCalledWith({
        data: { wish_hours_display: expect.stringContaining('"enabled":true') },
      });
    });
    expect(await screen.findByTestId('wishlist-hours-summary')).toBeInTheDocument();
  });

  describe('year view', () => {
    it('shows the contractual target in the year summary and the month header', async () => {
      mocks.me.mockResolvedValue({
        wish_hours_display: JSON.stringify({
          enabled: true,
          period: 'both',
          metrics: { worked: false, planned: false, wished: false, weekends: false, target: true },
        }),
      });

      renderYearView({ targetWeeklyHours: 35 });

      await screen.findByTestId('wishlist-hours-summary');
      // 35 h/week × 365 / 7 = 1825 h in 2026.
      expect(screen.getByTestId('wishlist-year-hours-target')).toHaveTextContent('1825 h');
      expect(screen.getByTestId('wishlist-year-month-hours-2026-10')).toHaveTextContent('(0h/155h)');

      // The week gutter stacks the ratio instead of wrapping it: no
      // parentheses, no slash — numerator over a rule over the target.
      const weekLabel = screen.getByTestId('wishlist-year-week-hours-2026-W41');
      expect(weekLabel).not.toHaveTextContent('(');
      expect(weekLabel).not.toHaveTextContent('/');
      expect(weekLabel.querySelector('[data-tone="worked"]')).toHaveTextContent('0h');
      expect(weekLabel.querySelector('[data-tone="target"]')).toHaveTextContent('35h');
      expect(weekLabel.querySelector('.border-t')).toBeInTheDocument();
    });

    it('offers the gear and stays hidden by default', async () => {
      renderYearView();

      expect(await screen.findByTestId('wishlist-hours-settings-trigger')).toBeInTheDocument();
      expect(screen.queryByTestId('wishlist-hours-summary')).toBeNull();
    });

    it('shows the year totals for the displayed employee', async () => {
      mocks.me.mockResolvedValue({
        wish_hours_display: JSON.stringify({
          enabled: true,
          period: 'month',
          metrics: { worked: true, planned: true, wished: false, weekends: true },
        }),
      });

      renderYearView();

      const summary = await screen.findByTestId('wishlist-hours-summary');
      expect(summary).toBeInTheDocument();

      // Two 7 h shifts in the year, both in the past for the pinned date.
      await waitFor(() => {
        expect(screen.getByTestId('wishlist-year-hours-worked')).toHaveTextContent('14 h');
      });
      expect(screen.getByTestId('wishlist-year-hours-planned')).toHaveTextContent('0 h');
      // Weekends render as a bare count.
      expect(screen.getByTestId('wishlist-year-hours-weekends')).toHaveTextContent('0');
      // Disabled metric is not rendered at all.
      expect(screen.queryByTestId('wishlist-year-hours-wished')).toBeNull();
    });

    it('prints the month total next to the month name', async () => {
      mocks.me.mockResolvedValue({
        wish_hours_display: JSON.stringify({
          enabled: true,
          period: 'month',
          metrics: { worked: true, planned: true, wished: true, weekends: false },
        }),
      });

      renderYearView();

      // October carries both shifts → 14 h worked, nothing upcoming.
      await waitFor(() => {
        expect(screen.getByTestId('wishlist-year-month-hours-2026-10')).toHaveTextContent('(14h)');
      });
      // A month without data shows a zero.
      expect(screen.getByTestId('wishlist-year-month-hours-2026-06')).toHaveTextContent('(0h)');
    });

    it('lists the calendar weeks of a month when the week period is on', async () => {
      mocks.me.mockResolvedValue({
        wish_hours_display: JSON.stringify({
          enabled: true,
          period: 'week',
          metrics: { worked: true, planned: true, wished: true, weekends: false },
        }),
      });

      renderYearView();

      // The 5th/6th of October 2026 fall in KW 41; the week is clipped to the month.
      await waitFor(() => {
        expect(screen.getByTestId('wishlist-year-week-hours-2026-W41')).toHaveTextContent('14h');
      });
      // The narrow gutter renders bare hours, without parentheses.
      expect(screen.getByTestId('wishlist-year-week-hours-2026-W41')).not.toHaveTextContent('(');
      // Worked hours stay grey, planned dark green.
      expect(
        screen.getByTestId('wishlist-year-week-hours-2026-W41').querySelector('[data-tone="worked"]'),
      ).toHaveClass('text-slate-500');
      // The hours sit in the same grid row as the days of that calendar week.
      const weekRow = screen.getByTestId('wishlist-year-week-hours-2026-W41').parentElement!;
      expect(weekRow.className).toContain('contents');
      expect(weekRow.contains(screen.getByTestId('wishlist-day-2026-10-05'))).toBe(true);
      expect(weekRow.parentElement!.style.gridTemplateColumns).toBe('2.9rem repeat(7, minmax(0, 1fr))');
      // Weeks-only mode leaves the month name bare.
      expect(screen.getByText('Oktober')).toBeInTheDocument();
      expect(screen.queryByTestId('wishlist-year-month-hours-2026-10')).toBeNull();
    });

    it('lists weeks under the month when both periods are on', async () => {
      mocks.me.mockResolvedValue({
        wish_hours_display: JSON.stringify({
          enabled: true,
          period: 'both',
          metrics: { worked: true, planned: true, wished: true, weekends: false },
        }),
      });

      renderYearView();

      await waitFor(() => {
        expect(screen.getByTestId('wishlist-year-month-hours-2026-10')).toHaveTextContent('(14h)');
      });
      expect(screen.getByTestId('wishlist-year-week-hours-2026-W41')).toHaveTextContent('14h');
    });

    it('can be enabled from the year view', async () => {
      const user = userEvent.setup();
      renderYearView();

      await screen.findByTestId('wishlist-hours-settings-trigger');
      await user.click(screen.getByTestId('wishlist-hours-settings-trigger'));
      await user.click(await screen.findByTestId('wishlist-hours-enabled'));

      expect(await screen.findByTestId('wishlist-hours-summary')).toBeInTheDocument();
      expect(screen.getByTestId('wishlist-year-hours-worked')).toBeInTheDocument();
    });
  });
});
